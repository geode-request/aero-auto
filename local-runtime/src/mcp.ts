// MCP client manager built on the official @modelcontextprotocol/sdk.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { db } from './session.js';
import { logActivity } from './activity.js';
import path from 'node:path';
import { config, RUNTIME_ROOT, childNodeEnv, inDesktopApp } from './config.js';
import { onEmergencyStop } from './control.js';

export interface McpServerRow {
  id: string; name: string; transport: 'stdio' | 'http'; command: string | null; args: string[];
  env: Record<string, string>; url: string | null; cwd: string | null; enabled: boolean;
}

export interface McpToolRow {
  id: string; server_id: string; name: string; description: string;
  input_schema: Record<string, unknown>; enabled: boolean; requires_approval: boolean;
}

interface Conn { client: Client; transport: Transport; server: McpServerRow; logs: string[] }
const conns = new Map<string, Conn>();
const logBuffers = new Map<string, string[]>();

function pushLog(serverId: string, line: string) {
  const buf = logBuffers.get(serverId) ?? [];
  buf.push(`${new Date().toISOString()} ${line}`);
  if (buf.length > 500) buf.splice(0, buf.length - 500);
  logBuffers.set(serverId, buf);
}

export function serverLogs(serverId: string) { return logBuffers.get(serverId) ?? []; }
export function isConnected(serverId: string) { return conns.has(serverId); }
export function connectedIds() { return [...conns.keys()]; }

/** Replace ${VAR} references with values from the runtime's own environment. */
function resolveEnv(env: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env ?? {})) {
    out[k] = String(v).replace(/\$\{([A-Z0-9_]+)\}/gi, (_, name: string) => process.env[name] ?? '');
  }
  return out;
}

async function setStatus(id: string, status: string, last_error: string | null = null) {
  const patch: Record<string, unknown> = { status, last_error };
  if (status === 'connected') patch.last_connected_at = new Date().toISOString();
  await db().from('mcp_servers').update(patch).eq('id', id);
}

export async function getServer(id: string): Promise<McpServerRow> {
  const { data, error } = await db().from('mcp_servers').select('*').eq('id', id).single();
  if (error || !data) throw new Error(`MCP server not found: ${id}`);
  return data as McpServerRow;
}

export async function connect(serverId: string): Promise<{ tools: number; resources: number }> {
  await disconnect(serverId, false);
  const server = await getServer(serverId);
  if (!server.enabled) throw new Error('Server is disabled');
  await setStatus(serverId, 'connecting');
  pushLog(serverId, `connecting via ${server.transport}`);
  let transport: Transport;
  try {
    if (server.transport === 'stdio') {
      // Inside the desktop app there may be no Node on PATH: run "node" servers with the app's own Node.
      const nodeCmd = server.command === 'node' || server.command === process.execPath;
      const t = new StdioClientTransport({
        command: nodeCmd && inDesktopApp ? process.execPath : server.command!,
        args: server.args ?? [],
        env: { ...getDefaultEnvironment(), ...(nodeCmd ? childNodeEnv : {}), ...resolveEnv(server.env) },
        cwd: server.cwd ? path.resolve(RUNTIME_ROOT, server.cwd) : RUNTIME_ROOT,
        stderr: 'pipe',
      });
      t.stderr?.on('data', (d: Buffer) => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => pushLog(serverId, `[stderr] ${l}`)));
      transport = t;
    } else {
      const headers = resolveEnv(server.env);
      transport = new StreamableHTTPClientTransport(new URL(server.url!), { requestInit: { headers } });
    }
    const client = new Client({ name: 'aero-auto', version: config.version });
    transport.onclose = () => {
      if (conns.get(serverId)?.transport === transport) {
        conns.delete(serverId);
        pushLog(serverId, 'connection closed');
        void setStatus(serverId, 'disconnected').catch(() => {});
      }
    };
    await client.connect(transport);
    conns.set(serverId, { client, transport, server, logs: [] });
    pushLog(serverId, `connected (${client.getServerVersion()?.name ?? 'unknown'} ${client.getServerVersion()?.version ?? ''})`);
    const counts = await syncTools(serverId);
    await setStatus(serverId, 'connected');
    await logActivity('mcp', 'connected', `Connected to MCP server "${server.name}"`, { server_id: serverId, ...counts });
    return counts;
  } catch (e) {
    const msg = (e as Error).message;
    pushLog(serverId, `error: ${msg}`);
    conns.delete(serverId);
    await setStatus(serverId, 'error', msg);
    await logActivity('mcp', 'connect_failed', `MCP server "${server.name}" failed: ${msg}`, { server_id: serverId }, 'error');
    throw e;
  }
}

/** Discover tools and upsert them, keeping user-set enabled/approval flags. */
export async function syncTools(serverId: string) {
  const c = conn(serverId);
  const caps = c.client.getServerCapabilities() ?? {};
  const tools = caps.tools ? (await c.client.listTools()).tools : [];
  let resources = 0;
  if (caps.resources) {
    try { resources = (await c.client.listResources()).resources.length; } catch { /* optional */ }
  }
  const { data: existing } = await db().from('mcp_tools').select('name').eq('server_id', serverId);
  const known = new Set((existing ?? []).map((t) => t.name));
  const fresh = tools.filter((t) => !known.has(t.name)).map((t) => ({
    server_id: serverId, name: t.name, description: t.description ?? '',
    input_schema: t.inputSchema as Record<string, unknown>,
    // read-only hinted tools default to no approval; everything else asks
    requires_approval: !(t.annotations?.readOnlyHint === true),
  }));
  if (fresh.length) await db().from('mcp_tools').insert(fresh);
  for (const t of tools.filter((t) => known.has(t.name))) {
    await db().from('mcp_tools').update({ description: t.description ?? '', input_schema: t.inputSchema }).eq('server_id', serverId).eq('name', t.name);
  }
  const gone = [...known].filter((n) => !tools.some((t) => t.name === n));
  if (gone.length) await db().from('mcp_tools').delete().eq('server_id', serverId).in('name', gone);
  return { tools: tools.length, resources };
}

function conn(serverId: string): Conn {
  const c = conns.get(serverId);
  if (!c) throw new Error('MCP server is not connected');
  return c;
}

export async function disconnect(serverId: string, updateStatus = true) {
  const c = conns.get(serverId);
  conns.delete(serverId);
  if (c) {
    try { await c.client.close(); } catch { /* ignore */ }
    pushLog(serverId, 'disconnected');
  }
  if (updateStatus) await setStatus(serverId, 'disconnected');
}

export async function callTool(serverId: string, name: string, args: Record<string, unknown>, signal?: AbortSignal) {
  const c = conn(serverId);
  pushLog(serverId, `call ${name}`);
  const res = await c.client.callTool({ name, arguments: args }, undefined, { signal, timeout: 120_000 });
  const content = (res.content as Array<Record<string, unknown>> | undefined) ?? [];
  const text = content.map((b) => (b.type === 'text' ? String(b.text) : `[${b.type} content]`)).join('\n');
  return { text: text || JSON.stringify(res.structuredContent ?? res), isError: Boolean(res.isError), raw: res };
}

export async function listResources(serverId: string) {
  const c = conn(serverId);
  if (!c.client.getServerCapabilities()?.resources) return [];
  return (await c.client.listResources()).resources;
}

export async function readResource(serverId: string, uri: string) {
  const c = conn(serverId);
  const res = await c.client.readResource({ uri });
  return res.contents.map((x) => ('text' in x ? String(x.text) : `[binary ${x.mimeType ?? ''}]`)).join('\n');
}

export async function listToolsLive(serverId: string) {
  return (await conn(serverId).client.listTools()).tools;
}

export async function autoConnect() {
  const { data } = await db().from('mcp_servers').select('id, name').eq('enabled', true).eq('auto_connect', true);
  for (const s of data ?? []) {
    try { await connect(s.id); } catch { /* logged in connect */ }
  }
  // servers left as "connected" by a previous process are stale
  const stale = (await db().from('mcp_servers').select('id').in('status', ['connected', 'connecting'])).data ?? [];
  for (const s of stale) if (!conns.has(s.id)) await setStatus(s.id, 'disconnected');
}

onEmergencyStop(async () => { for (const id of [...conns.keys()]) await disconnect(id).catch(() => {}); });

/** Claude tool name for an MCP tool: must match ^[a-zA-Z0-9_-]{1,64}$ */
export function claudeToolName(serverName: string, tool: string) {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `mcp_${clean(serverName).slice(0, 16)}__${clean(tool)}`.slice(0, 64);
}
