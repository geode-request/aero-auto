// MCP bridge API: lets Claude Desktop / Claude Code (signed in with your Claude plan,
// no API key) operate Aero Auto through the stdio MCP server in mcp-bridge.ts.
//
// Security: loopback Host guard (global), no browser Origin allowed, a dedicated
// token (.aero/mcp-token), and the runtime must already be paired - every call acts
// as that user under RLS. Writes, commands and gated MCP tools still need a human
// approval in the Aero app; the MCP client can never approve its own requests.
import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { validateWorkflow, type WorkflowDefinition } from '@aero/shared';
import { config, mcpBridgeToken } from './config.js';
import { db, boundUserId } from './session.js';
import { buildTools } from './tools.js';
import type { RuntimeTool } from './claude.js';
import { startRun } from './workflows.js';
import { computeNext } from './scheduler.js';
import { isHalted, rateLimit } from './control.js';
import { logActivity } from './activity.js';

export const bridge = express.Router();

bridge.use((req: Request, res: Response, next: NextFunction) => {
  if (req.headers.origin) return res.status(403).json({ error: 'The MCP bridge is not available to browsers' });
  const t = req.header('x-aero-mcp-token') ?? '';
  if (t.length !== mcpBridgeToken.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(mcpBridgeToken))) {
    return res.status(401).json({ error: 'Invalid MCP bridge token' });
  }
  if (!boundUserId()) return res.status(409).json({ error: 'Aero Auto is not paired yet. Open the app, sign in, and pair the runtime in Settings.' });
  if (!rateLimit('bridge', 240, 60_000)) return res.status(429).json({ error: 'Rate limit: 240 calls per minute' });
  next();
});

interface ToolDef { name: string; description: string; input_schema: RuntimeTool['input_schema']; run: (i: Record<string, unknown>, signal: AbortSignal) => Promise<string> }
const obj = (properties: Record<string, unknown>, required: string[] = []): RuntimeTool['input_schema'] => ({ type: 'object', properties, required });
const j = (v: unknown) => JSON.stringify(v, null, 1);
/** Unwrap a Supabase result, turning query errors into tool errors instead of null. */
async function rows<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as NonNullable<T>;
}
async function count(q: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> {
  const { count: n, error } = await q;
  if (error) throw new Error(error.message);
  return n ?? 0;
}
const clip = (s: string, n = 4000) => (s.length > n ? `${s.slice(0, n)}… [truncated]` : s);

const platformTools: ToolDef[] = [
  {
    name: 'aero_status', description: 'Aero Auto status: paired account, workspace folders, connected MCP servers, running work and pending approvals.',
    input_schema: obj({}),
    run: async () => {
      const [tasks, runs, approvals] = await Promise.all([
        count(db().from('tasks').select('id', { count: 'exact', head: true }).in('status', ['running', 'waiting_approval'])),
        count(db().from('workflow_runs').select('id', { count: 'exact', head: true }).in('status', ['running', 'waiting_approval', 'queued', 'paused'])),
        count(db().from('approvals').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
      ]);
      return j({ halted: isHalted(), workspace_roots: config.workspaceRoots, running_tasks: tasks, active_workflow_runs: runs, pending_approvals: approvals });
    },
  },
  {
    name: 'list_workflows', description: 'List workflows with id, name, description, enabled flag and node types.',
    input_schema: obj({}),
    run: async () => {
      const data = await rows(db().from('workflows').select('id, name, description, enabled, definition, updated_at').order('updated_at', { ascending: false }));
      return j(data.map((w) => ({ id: w.id, name: w.name, description: w.description, enabled: w.enabled, nodes: (w.definition as WorkflowDefinition).nodes.map((n) => `${n.id}:${n.data.type}`) })));
    },
  },
  {
    name: 'get_workflow', description: 'Get one workflow including its full node/edge definition.',
    input_schema: obj({ workflow_id: { type: 'string' } }, ['workflow_id']),
    run: async (i) => j(await rows(db().from('workflows').select('id, name, description, enabled, definition').eq('id', String(i.workflow_id)).single())),
  },
  {
    name: 'create_workflow',
    description: 'Create a workflow. definition = {nodes:[{id, position:{x,y}, data:{type,label,config,retries?,timeoutSeconds?}}], edges:[{id,source,target,sourceHandle?}]}. Node types include trigger.manual, trigger.webhook, ai.prompt, ai.summarize, mcp.tool, logic.if (handles "true"/"false"), logic.delay, logic.transform, data.read_file, data.write_file, output.notify, output.return. Templates: {{input.x}}, {{previous}}, {{nodes.<id>.output}}. Call get_workflow on an existing workflow to see exact config fields.',
    input_schema: obj({ name: { type: 'string' }, description: { type: 'string' }, definition: { type: 'object' } }, ['name', 'definition']),
    run: async (i) => {
      const def = i.definition as WorkflowDefinition;
      if (!Array.isArray(def?.nodes) || !Array.isArray(def?.edges)) throw new Error('definition needs nodes and edges arrays');
      const problems = validateWorkflow(def);
      if (problems.length) throw new Error(`Invalid workflow: ${problems.join('; ')}`);
      const { data, error } = await db().from('workflows').insert({ name: String(i.name), description: String(i.description ?? ''), definition: def }).select('id').single();
      if (error) throw new Error(error.message);
      await logActivity('workflow', 'created', `Created workflow "${i.name}" from Claude (MCP)`, { workflow_id: data.id });
      return j({ workflow_id: data.id, note: 'Open Workflow Studio to view or edit it.' });
    },
  },
  {
    name: 'run_workflow', description: 'Start a workflow run. Returns run_id; poll get_run for progress.',
    input_schema: obj({ workflow_id: { type: 'string' }, input: { type: 'object' } }, ['workflow_id']),
    run: async (i) => j({ run_id: await startRun(String(i.workflow_id), (i.input as Record<string, unknown>) ?? {}, 'mcp') }),
  },
  {
    name: 'get_run', description: 'Status, output and per-step results of a workflow run.',
    input_schema: obj({ run_id: { type: 'string' } }, ['run_id']),
    run: async (i) => {
      const id = String(i.run_id);
      const [run, steps] = await Promise.all([
        rows(db().from('workflow_runs').select('id, status, trigger, output, error, created_at, finished_at').eq('id', id).single()),
        rows(db().from('workflow_run_steps').select('node_id, status, attempt, output, error').eq('run_id', id)),
      ]);
      return clip(j({ run, steps }), 12000);
    },
  },
  {
    name: 'list_agents', description: 'List configured agents (name, role, description). Use get_agent for full instructions.',
    input_schema: obj({}),
    run: async () => j(await rows(db().from('agents').select('id, name, role, description, status').order('name'))),
  },
  {
    name: 'get_agent', description: "Get an agent's full configuration, including its system prompt, so you can act as that agent using the other Aero tools.",
    input_schema: obj({ agent_id: { type: 'string' } }, ['agent_id']),
    run: async (i) => j(await rows(db().from('agents').select('id, name, role, description, system_prompt, allowed_tools, permissions').eq('id', String(i.agent_id)).single())),
  },
  {
    name: 'list_tasks', description: 'List recent tasks (agents, workflows, terminal, chat) optionally filtered by status.',
    input_schema: obj({ status: { type: 'string', enum: ['pending', 'running', 'waiting_approval', 'completed', 'failed', 'cancelled'] }, limit: { type: 'number' } }),
    run: async (i) => {
      let q = db().from('tasks').select('id, name, kind, status, error, created_at, finished_at').order('created_at', { ascending: false }).limit(Math.min(Number(i.limit ?? 20), 100));
      if (i.status) q = q.eq('status', String(i.status));
      return j(await rows(q));
    },
  },
  {
    name: 'create_schedule', description: 'Schedule a workflow. kind "cron" (cron like "0 9 * * 1-5"), "interval" (interval_seconds >= 60) or "once" (run_at ISO time).',
    input_schema: obj({ name: { type: 'string' }, workflow_id: { type: 'string' }, kind: { type: 'string', enum: ['cron', 'interval', 'once'] }, cron: { type: 'string' }, interval_seconds: { type: 'number' }, run_at: { type: 'string' }, timezone: { type: 'string' }, input: { type: 'object' } }, ['name', 'workflow_id', 'kind']),
    run: async (i) => {
      const s = { kind: i.kind as 'cron', cron: (i.cron as string) ?? null, run_at: (i.run_at as string) ?? null, interval_seconds: i.interval_seconds != null ? Number(i.interval_seconds) : null, timezone: String(i.timezone ?? 'UTC') };
      const next = computeNext(s);
      const { data, error } = await db().from('schedules').insert({ ...s, name: String(i.name), target_type: 'workflow', target_id: String(i.workflow_id), payload: i.input ?? {}, next_run_at: next?.toISOString() ?? null }).select('id').single();
      if (error) throw new Error(error.message);
      await logActivity('schedule', 'created', `Created schedule "${i.name}" from Claude (MCP)`, { schedule_id: data.id });
      return j({ schedule_id: data.id, next_run_at: next });
    },
  },
  {
    name: 'list_pending_approvals', description: 'Approval requests waiting for the user. Only the user can approve them, in the Aero app.',
    input_schema: obj({}),
    run: async () => j(await rows(db().from('approvals').select('id, kind, title, created_at, expires_at').eq('status', 'pending').order('created_at'))),
  },
  {
    name: 'recent_activity', description: 'Recent entries from the Aero audit log.',
    input_schema: obj({ category: { type: 'string' }, limit: { type: 'number' } }),
    run: async (i) => {
      let q = db().from('activity_log').select('category, event, level, message, created_at').order('created_at', { ascending: false }).limit(Math.min(Number(i.limit ?? 30), 200));
      if (i.category) q = q.eq('category', String(i.category));
      return j(await rows(q));
    },
  },
];

async function allTools(): Promise<ToolDef[]> {
  const source = { type: 'mcp_client', id: 'claude' };
  const runtime = await buildTools({ permissions: { file_read: true, auto_approve_reads: true, file_write: true, terminal: true }, source });
  return [
    ...platformTools,
    ...runtime.map((t): ToolDef => ({
      name: t.name, description: t.description, input_schema: t.input_schema,
      run: async (input, signal) => {
        const r = await t.run(input, { signal, emit: () => {} } as Parameters<RuntimeTool['run']>[1]);
        if (r.is_error) throw new Error(typeof r.output === 'string' ? r.output : j(r.output));
        return typeof r.output === 'string' ? r.output : j(r.output);
      },
    })),
  ];
}

// Calls that wait for a human (approvals) can outlast MCP client timeouts, so each call
// waits up to WAIT_MS and otherwise returns a job id that check_job can follow.
const WAIT_MS = 25_000;
interface Job { status: 'running' | 'done' | 'error'; result?: string; error?: string; tool: string; created: number; promise: Promise<void> }
const jobs = new Map<string, Job>();
setInterval(() => { for (const [id, jb] of jobs) if (jb.status !== 'running' && Date.now() - jb.created > 3_600_000) jobs.delete(id); }, 600_000).unref();

async function waitJob(id: string, jb: Job) {
  await Promise.race([jb.promise, new Promise((r) => setTimeout(r, WAIT_MS))]);
  if (jb.status === 'running') {
    const { data } = await db().from('approvals').select('title').eq('status', 'pending').eq('source_type', 'mcp_client').order('created_at', { ascending: false }).limit(1);
    return { status: 'running', job_id: id, message: data?.length ? `Waiting for the user to approve "${data[0].title}" in the Aero app. Call check_job with this job_id to get the result.` : 'Still running. Call check_job with this job_id.' };
  }
  return jb.status === 'done' ? { status: 'done', result: jb.result } : { status: 'error', error: jb.error };
}

bridge.get('/tools', async (_req, res) => {
  try { res.json({ tools: (await allTools()).map(({ name, description, input_schema }) => ({ name, description, input_schema })) }); }
  catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

bridge.post('/call', async (req, res) => {
  try {
    const name = String(req.body?.name ?? '');
    const input = (req.body?.arguments ?? {}) as Record<string, unknown>;
    if (isHalted()) return res.json({ status: 'error', error: 'Emergency stop is active. The user must resume operations in the Aero app.' });
    const tool = (await allTools()).find((t) => t.name === name);
    if (!tool) return res.json({ status: 'error', error: `Unknown tool ${name}` });
    await logActivity('mcp', 'bridge_call', `Claude (MCP) called ${name}`, { tool: name });
    const id = crypto.randomUUID();
    const ctl = new AbortController();
    const jb: Job = { status: 'running', tool: name, created: Date.now(), promise: Promise.resolve() };
    jb.promise = tool.run(input, ctl.signal)
      .then((r) => { jb.status = 'done'; jb.result = clip(r, 60000); })
      .catch((e: Error) => { jb.status = 'error'; jb.error = e.message; });
    jobs.set(id, jb);
    res.json(await waitJob(id, jb));
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

bridge.get('/jobs/:id', async (req, res) => {
  const jb = jobs.get(String(req.params.id));
  if (!jb) return res.json({ status: 'error', error: 'Unknown or expired job id' });
  res.json(await waitJob(String(req.params.id), jb));
});

// ---- Claude Code permission prompts -> Aero approvals --------------------------------
// A Claude Code session run by Aero (chat.ts) asks before using its own Edit, Write, Bash
// and similar tools. mcp-bridge.ts turns each ask into an approval here and polls it, so
// the user decides in the Aero app (on the PC or a phone). Nothing is auto-approved.
function describePermission(tool: string, input: Record<string, unknown>): string {
  const s = (v: unknown) => clip(String(v ?? ''), 160);
  if (tool === 'Bash' || tool === 'PowerShell') return `Claude Code wants to run: ${s(input.command)}`;
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) return `Claude Code wants to ${tool === 'Write' ? 'write' : 'edit'} ${s(input.file_path ?? input.notebook_path)}`;
  if (tool === 'WebFetch') return `Claude Code wants to fetch ${s(input.url)}`;
  if (tool === 'WebSearch') return `Claude Code wants to search the web: ${s(input.query)}`;
  return `Claude Code wants to use ${tool}`;
}

bridge.post('/permission', async (req, res) => {
  try {
    const tool = String(req.body?.tool_name ?? 'unknown');
    const input = (req.body?.input ?? {}) as Record<string, unknown>;
    const taskId = typeof req.body?.task_id === 'string' ? req.body.task_id : undefined;
    if (isHalted()) return res.json({ status: 'rejected', message: 'Emergency stop is active.' });
    const title = describePermission(tool, input);
    const { data, error } = await db().from('approvals').insert({
      kind: 'claude_code', title, detail: { tool, input: JSON.stringify(input).length > 20000 ? { preview: clip(JSON.stringify(input), 20000) } : input },
      source_type: 'claude_code', source_id: taskId ?? null,
    }).select('id').single();
    if (error) throw new Error(error.message);
    if (taskId) await db().from('tasks').update({ status: 'waiting_approval' }).eq('id', taskId);
    await logActivity('approval', 'requested', title, { approval_id: data.id, kind: 'claude_code', task_id: taskId });
    res.json({ approval_id: data.id });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});

bridge.get('/permission/:id', async (req, res) => {
  try {
    const { data, error } = await db().from('approvals').select('status, expires_at, source_id').eq('id', String(req.params.id)).single();
    if (error) throw new Error(error.message);
    let status = data.status as string;
    if (status === 'pending' && (isHalted() || new Date(data.expires_at).getTime() < Date.now())) {
      await db().from('approvals').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('id', String(req.params.id)).eq('status', 'pending');
      status = 'expired';
    }
    if (status !== 'pending' && data.source_id) await db().from('tasks').update({ status: 'running' }).eq('id', data.source_id).eq('status', 'waiting_approval');
    res.json({ status });
  } catch (e) { res.status(500).json({ error: (e as Error).message }); }
});
