#!/usr/bin/env node
// Aero Auto MCP server (stdio). Add it to Claude Desktop or Claude Code so Claude - using
// your Claude plan, no API key - can run workflows, manage schedules, use your workspace
// files, terminal and connected MCP tools through the local runtime.
//
// It holds no Supabase or Claude credentials: it forwards each call to the runtime on
// 127.0.0.1 with the bridge token from local-runtime/.aero/mcp-token. Nothing may be
// written to stdout except MCP protocol messages.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { config, mcpBridgeToken } from './config.js';

const base = process.env.AERO_RUNTIME_URL ?? `http://127.0.0.1:${config.port}`;

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: globalThis.Response;
  try {
    res = await fetch(`${base}/bridge${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', 'x-aero-mcp-token': mcpBridgeToken },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(`Aero Auto runtime is not running at ${base}. Start it with "npm run dev" in the aero-auto folder.`);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Runtime returned ${res.status}`);
  return data;
}

const CHECK_JOB = {
  name: 'check_job',
  description: 'Get the result of an Aero call that returned status "running" (for example one waiting for the user to approve it in the Aero app). Waits up to 25 seconds.',
  inputSchema: { type: 'object' as const, properties: { job_id: { type: 'string' } }, required: ['job_id'] },
};

type CallResult = { status: 'done' | 'running' | 'error'; result?: string; error?: string; job_id?: string; message?: string };
const toContent = (r: CallResult) => {
  if (r.status === 'done') return { content: [{ type: 'text' as const, text: r.result ?? '' }] };
  if (r.status === 'running') return { content: [{ type: 'text' as const, text: `${r.message} job_id: ${r.job_id}` }] };
  return { content: [{ type: 'text' as const, text: r.error ?? 'Failed' }], isError: true };
};

const server = new Server(
  { name: 'aero-auto', version: config.version },
  {
    capabilities: { tools: {} },
    instructions: 'Aero Auto is the user\'s local automation platform. File writes, shell commands and some MCP tools need the user\'s approval in the Aero app; when a call returns a job_id, tell the user what is waiting for approval, then call check_job. You cannot approve requests yourself.',
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  try {
    const { tools } = await call<{ tools: Array<{ name: string; description: string; input_schema: Record<string, unknown> }> }>('/tools');
    return { tools: [...tools.map((t) => ({ name: t.name, description: t.description, inputSchema: { ...t.input_schema, type: 'object' as const } })), CHECK_JOB] };
  } catch (e) {
    // Still expose a status tool so the client can surface why nothing else is available.
    return { tools: [{ name: 'aero_status', description: `Aero Auto is unavailable: ${(e as Error).message}`, inputSchema: { type: 'object' as const, properties: {} } }] };
  }
});

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  try {
    if (req.params.name === 'check_job') return toContent(await call<CallResult>(`/jobs/${encodeURIComponent(String(req.params.arguments?.job_id ?? ''))}`));
    return toContent(await call<CallResult>('/call', { name: req.params.name, arguments: req.params.arguments ?? {} }));
  } catch (e) {
    return { content: [{ type: 'text' as const, text: (e as Error).message }], isError: true };
  }
});

await server.connect(new StdioServerTransport());
