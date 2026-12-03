// Assemble the tool set Claude may use in a given context (chat or agent task).
import type { AgentPermissions } from '@aero/shared';
import type { RuntimeTool, ToolContext } from './claude.js';
import { db } from './session.js';
import * as mcp from './mcp.js';
import { requestApproval } from './control.js';
import { listDir, readText, writeText } from './workspace.js';
import { execCommand } from './terminal.js';
import { logActivity } from './activity.js';
import crypto from 'node:crypto';

export interface ToolScope {
  /** restrict MCP tools to these servers; undefined = all connected servers */
  serverIds?: string[];
  /** restrict to these tool names (claude names or raw MCP names); empty = all */
  allowedTools?: string[];
  permissions: AgentPermissions;
  delegateTo?: string[];
  depth?: number;
  source: { type: string; id: string };
  /** used by delegation */
  runDelegate?: (agentId: string, task: string, ctx: ToolContext) => Promise<string>;
}

async function approve(kind: Parameters<typeof requestApproval>[0], title: string, detail: Record<string, unknown>, scope: ToolScope, ctx: ToolContext) {
  return requestApproval(kind, title, detail, ctx.signal, scope.source, (id) => ctx.emit({ type: 'approval', approval_id: id, title }));
}

export async function buildTools(scope: ToolScope): Promise<RuntimeTool[]> {
  const tools: RuntimeTool[] = [];
  const allow = (name: string, raw?: string) =>
    !scope.allowedTools?.length || scope.allowedTools.includes(name) || (raw != null && scope.allowedTools.includes(raw));

  // ---- MCP tools ----------------------------------------------------------
  const connected = mcp.connectedIds().filter((id) => !scope.serverIds || scope.serverIds.includes(id));
  if (connected.length) {
    const [{ data: servers }, { data: rows }] = await Promise.all([
      db().from('mcp_servers').select('id, name').in('id', connected),
      db().from('mcp_tools').select('*').in('server_id', connected).eq('enabled', true),
    ]);
    const nameOf = new Map((servers ?? []).map((s) => [s.id, s.name as string]));
    for (const row of (rows ?? []) as mcp.McpToolRow[]) {
      const cname = mcp.claudeToolName(nameOf.get(row.server_id) ?? 'server', row.name);
      if (!allow(cname, row.name)) continue;
      const schema = (row.input_schema && typeof row.input_schema === 'object' ? row.input_schema : {}) as RuntimeTool['input_schema'];
      tools.push({
        name: cname,
        description: `[MCP: ${nameOf.get(row.server_id)}] ${row.description}`.slice(0, 1024),
        input_schema: { ...schema, type: 'object' },
        run: async (input, ctx) => {
          if (row.requires_approval) {
            const ok = await approve('tool_call', `MCP tool ${row.name} on ${nameOf.get(row.server_id)}`, { server_id: row.server_id, tool: row.name, input }, scope, ctx);
            if (!ok) return { output: 'The user declined this tool call.', is_error: true };
          }
          await logActivity('mcp', 'tool_call', `${nameOf.get(row.server_id)}.${row.name}`, { server_id: row.server_id, tool: row.name, source: scope.source });
          const res = await mcp.callTool(row.server_id, row.name, input, ctx.signal);
          return { output: res.text, is_error: res.isError };
        },
      });
    }
  }

  // ---- Workspace tools ----------------------------------------------------
  const p = scope.permissions;
  if (p.file_read && allow('workspace_list')) {
    tools.push({
      name: 'workspace_list', description: 'List files and folders at a path inside the authorized workspaces. Use "." for the workspace root.',
      input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      run: async (i) => ({ output: JSON.stringify(await listDir(String(i.path)), null, 1) }),
    });
  }
  if (p.file_read && allow('workspace_read')) {
    tools.push({
      name: 'workspace_read', description: 'Read a UTF-8 text file inside the authorized workspaces (max 2 MB).',
      input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      run: async (i, ctx) => {
        if (!p.auto_approve_reads) {
          const ok = await approve('tool_call', `Read file ${i.path}`, { path: i.path }, scope, ctx);
          if (!ok) return { output: 'The user declined this read.', is_error: true };
        }
        return { output: await readText(String(i.path)) };
      },
    });
  }
  if (p.file_write && allow('workspace_write')) {
    tools.push({
      name: 'workspace_write', description: 'Create or overwrite a text file inside the authorized workspaces. The user must approve each write.',
      input_schema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' }, mode: { type: 'string', enum: ['overwrite', 'append'] } }, required: ['path', 'content'] },
      run: async (i, ctx) => {
        const ok = await approve('file_write', `Write file ${i.path}`, { path: i.path, bytes: String(i.content).length, preview: String(i.content).slice(0, 1500) }, scope, ctx);
        if (!ok) return { output: 'The user declined this write.', is_error: true };
        const abs = await writeText(String(i.path), String(i.content), i.mode === 'append' ? 'append' : 'overwrite');
        await logActivity('file', 'write', abs, { source: scope.source });
        return { output: `Wrote ${String(i.content).length} characters to ${abs}` };
      },
    });
  }
  if (p.terminal && allow('run_command')) {
    tools.push({
      name: 'run_command', description: 'Run a shell command in an authorized workspace folder (PowerShell on Windows, sh elsewhere). Every command requires user approval. Output is capped.',
      input_schema: { type: 'object', properties: { command: { type: 'string' }, cwd: { type: 'string', description: 'Folder inside the workspace; default is the workspace root' } }, required: ['command'] },
      run: async (i, ctx) => {
        const res = await execCommand({
          id: crypto.randomUUID(), command: String(i.command), cwd: i.cwd ? String(i.cwd) : undefined, signal: ctx.signal,
          requireApprovalForAll: true, source: scope.source, onOutput: () => {},
          onApproval: (id, reason) => ctx.emit({ type: 'approval', approval_id: id, title: `Run command (${reason})` }),
        });
        return { output: `exit code ${res.exitCode}\n${res.output.slice(-20000)}`, is_error: res.exitCode !== 0 };
      },
    });
  }

  // ---- Delegation ---------------------------------------------------------
  if (scope.delegateTo?.length && scope.runDelegate && (scope.depth ?? 0) < 3) {
    const { data: agents } = await db().from('agents').select('id, name, description').in('id', scope.delegateTo);
    if (agents?.length) {
      const runDelegate = scope.runDelegate;
      tools.push({
        name: 'delegate_to_agent',
        description: `Hand a self-contained sub-task to another agent and wait for its result. Available agents:\n${agents.map((a) => `- ${a.id}: ${a.name} - ${a.description}`).join('\n')}`,
        input_schema: { type: 'object', properties: { agent_id: { type: 'string', enum: agents.map((a) => a.id) }, task: { type: 'string' } }, required: ['agent_id', 'task'] },
        run: async (i, ctx) => ({ output: await runDelegate(String(i.agent_id), String(i.task), ctx) }),
      });
    }
  }
  return tools;
}
