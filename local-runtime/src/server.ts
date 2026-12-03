import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { RUNTIME_TOKEN_HEADER, type StreamEvent } from '@aero/shared';
import { config, runtimeToken, RUNTIME_ROOT, mcpBridgeTokenFile } from './config.js';
import { bindWithPassword, unbindSession, boundUserId, boundEmail, db, verifyAccessToken } from './session.js';
import { logActivity } from './activity.js';
import { activeOperations, cancel, emergencyStop, isHalted, rateLimit, resumeOperations, track, untrack } from './control.js';
import { runLoop, textOf, type MessageParam } from './claude.js';
import { buildTools } from './tools.js';
import * as mcp from './mcp.js';
import * as agents from './agents.js';
import * as wf from './workflows.js';
import * as files from './workspace.js';
import { execCommand, killCommand, classifyCommand } from './terminal.js';
import { claudeCodeVersion, runClaudeCode } from './claudecode.js';
import { createCustom, listCustom, saveTools } from './custommcp.js';
import { runScheduleNow, upcoming, type ScheduleRow } from './scheduler.js';
import { bridge } from './bridge.js';
import path from 'node:path';

export const app = express();
app.disable('x-powered-by');

// --- DNS-rebinding guard: only accept loopback Host headers --------------------
app.use((req, res, next) => {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) return res.status(403).json({ error: 'Forbidden host' });
  next();
});
// Chrome asks before a public site (e.g. GitHub Pages) may call a loopback address.
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network'] && config.allowedOrigins.includes(String(req.headers.origin))) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});
app.use(cors({ origin: config.allowedOrigins, credentials: false }));
app.use(express.json({ limit: '25mb' }));

// MCP bridge for Claude Desktop / Claude Code (own token; see bridge.ts)
app.use('/bridge', bridge);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'aero-auto-runtime', version: config.version, paired: Boolean(boundUserId()), halted: isHalted() });
});

// --- Auth: pairing token + verified Supabase session --------------------------
const verified = new Map<string, { uid: string; email: string; until: number }>();
const UNPAIRED_OK = new Set(['/api/session/bind', '/api/session/unpair']);
async function auth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.header(RUNTIME_TOKEN_HEADER);
    if (!token || token.length !== runtimeToken.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(runtimeToken))) {
      return res.status(401).json({ error: 'Invalid runtime token. Copy it from local-runtime/.aero/runtime-token into Settings.' });
    }
    const bearer = req.header('authorization')?.replace(/^Bearer\s+/i, '');
    if (!bearer) return res.status(401).json({ error: 'Missing Supabase session' });
    let entry = verified.get(bearer);
    if (!entry || entry.until < Date.now()) {
      const u = await verifyAccessToken(bearer);
      entry = { uid: u.id, email: u.email, until: Date.now() + 60_000 };
      verified.set(bearer, entry);
    }
    // req.path is relative to the /api mount here, so match on the full URL path.
    const fullPath = req.originalUrl.split('?')[0];
    if (!UNPAIRED_OK.has(fullPath) && boundUserId() !== entry.uid) {
      return res.status(409).json({ error: boundUserId() ? 'Runtime is paired with a different account' : 'Runtime is not paired yet. Enter your password in Settings to pair it.', code: 'NOT_PAIRED' });
    }
    (req as Request & { email: string }).email = entry.email;
    if (!rateLimit(`api:${entry.uid}`, 600, 60_000)) return res.status(429).json({ error: 'Rate limit exceeded' });
    (req as Request & { uid: string }).uid = entry.uid;
    next();
  } catch (e) {
    res.status(401).json({ error: (e as Error).message });
  }
}
app.use('/api', (req, res, next) => (req.path === '/health' ? next() : auth(req, res, next)));

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
  fn(req, res).then((r) => { if (!res.headersSent) res.json(r ?? { ok: true }); })
    .catch((e: Error) => { if (!res.headersSent) res.status(400).json({ error: e.message }); else res.end(); });
};

function sse(res: Response) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
  res.on('close', () => clearInterval(ping));
  return (e: StreamEvent | object) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(e)}\n\n`); };
}

// --- Session / status ---------------------------------------------------------
app.post('/api/session/bind', wrap(async (req) => {
  const uid = (req as Request & { uid: string }).uid;
  const email = (req as Request & { email: string }).email;
  if (!rateLimit(`bind:${uid}`, 5, 60_000)) throw new Error('Too many pairing attempts. Wait a minute.');
  const password = String(req.body?.password ?? '');
  if (!password) throw new Error('Enter your Aero Auto password to pair this runtime');
  await bindWithPassword(email, password, uid);
  await logActivity('connection', 'paired', 'Local runtime paired with this account');
  onPaired?.();
  return { ok: true, user_id: uid };
}));
app.post('/api/session/unpair', wrap(async (req) => {
  const uid = (req as Request & { uid: string }).uid;
  if (boundUserId() && boundUserId() !== uid) throw new Error('Runtime is paired with a different account');
  await logActivity('connection', 'unpaired', 'Local runtime unpaired');
  await unbindSession();
  return { ok: true };
}));

export let onPaired: (() => void) | null = null;
export function setOnPaired(fn: () => void) { onPaired = fn; }

app.get('/api/status', wrap(async () => ({
  version: config.version,
  paired_email: boundEmail(),
  anthropic_configured: config.anthropicConfigured,
  claude_code: await claudeCodeVersion(),
  workspace_roots: config.workspaceRoots,
  mcp_connected: mcp.connectedIds(),
  active_operations: activeOperations(),
  halted: isHalted(),
  platform: process.platform,
  mcp_bridge: {
    command: process.execPath,
    args: [`--env-file-if-exists=${path.join(RUNTIME_ROOT, '.env')}`, path.join(RUNTIME_ROOT, 'dist', 'mcp-bridge.js')],
    token_file: mcpBridgeTokenFile,
  },
})));

app.post('/api/emergency-stop', wrap(async () => {
  const n = await emergencyStop();
  await db().from('tasks').update({ status: 'cancelled', error: 'Emergency stop', finished_at: new Date().toISOString() }).in('status', ['running', 'waiting_approval', 'pending']);
  await db().from('workflow_runs').update({ status: 'cancelled', error: 'Emergency stop', finished_at: new Date().toISOString() }).in('status', ['running', 'waiting_approval', 'paused', 'queued']);
  await db().from('approvals').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('status', 'pending');
  return { aborted: n };
}));
app.post('/api/resume', wrap(async () => { await resumeOperations(); return { ok: true }; }));
app.post('/api/operations/:id/cancel', wrap(async (req) => ({ cancelled: cancel(String(req.params.id)) })));

// --- Chat (Command Center) ----------------------------------------------------
app.post('/api/chat', async (req, res) => {
  const { conversation_id, content, model, effort, use_tools = true, agent_id } = req.body ?? {};
  const emit = sse(res);
  const streamId = crypto.randomUUID();
  let controller: AbortController;
  try { controller = track(`chat:${streamId}`, 'Claude conversation'); } catch (e) { emit({ type: 'error', message: (e as Error).message }); return res.end(); }
  res.on('close', () => { if (!res.writableFinished) controller.abort(new Error('Client disconnected')); });
  try {
    if (!rateLimit(`chat:${boundUserId()}`, 30, 60_000)) throw new Error('Too many messages per minute');
    const { data: conv, error } = await db().from('conversations').select('*').eq('id', conversation_id).single();
    if (error || !conv) throw new Error('Conversation not found');
    const agent = agent_id || conv.agent_id ? await agents.getAgent(agent_id || conv.agent_id) : null;
    const useModel = model || agent?.model || conv.model;
    emit({ type: 'start', conversation_id, model: useModel, stream_id: streamId } as StreamEvent);

    const { data: history } = await db().from('messages').select('role, content').eq('conversation_id', conversation_id).order('created_at');
    const messages: MessageParam[] = (history ?? []).map((m) => ({ role: m.role, content: m.content }));
    const userContent = content as MessageParam['content'];
    messages.push({ role: 'user', content: userContent } as MessageParam);
    await db().from('messages').insert({ conversation_id, role: 'user', content: typeof userContent === 'string' ? [{ type: 'text', text: userContent }] : userContent, text: textOf(userContent) });
    if (!history?.length) {
      const title = textOf(userContent).slice(0, 60) || 'New conversation';
      await db().from('conversations').update({ title, model: useModel }).eq('id', conversation_id);
    }
    const { data: task } = await db().from('tasks').insert({ name: `Chat: ${textOf(userContent).slice(0, 80)}`, kind: 'chat', status: 'running', conversation_id, agent_id: agent?.id ?? null, project_id: conv.project_id, started_at: new Date().toISOString() }).select('id').single();

    const tools = use_tools ? await buildTools({
      serverIds: agent?.mcp_server_ids.length ? agent.mcp_server_ids : undefined,
      allowedTools: agent?.allowed_tools,
      permissions: agent?.permissions ?? { file_read: true, file_write: true, terminal: true, auto_approve_reads: true },
      source: { type: 'conversation', id: conversation_id },
    }) : [];

    let system = agent?.system_prompt || 'You are Claude, working inside AERO AUTO, an AI operations platform. Be direct and precise. Use tools when they help; tool calls that change things wait for the user\'s approval.';
    if (conv.project_id) {
      const { data: p } = await db().from('projects').select('name, instructions').eq('id', conv.project_id).single();
      if (p) system += `\n\nProject "${p.name}" instructions:\n${p.instructions}`;
    }
    const result = await runLoop({
      model: useModel, effort: effort || agent?.effort || 'medium', system, messages, tools,
      maxTurns: agent?.max_turns ?? 15, maxTokens: agent?.max_output_tokens ?? 32000, signal: controller.signal, emit: (e) => {
        emit(e);
        if (e.type === 'approval' && task) void db().from('tasks').update({ status: 'waiting_approval' }).eq('id', task.id);
        if (e.type === 'tool_call' && task) void db().from('tasks').update({ status: 'running' }).eq('id', task.id);
      },
      onMessage: async (m, meta) => {
        await db().from('messages').insert({ conversation_id, role: m.role, content: m.content, text: meta.text, model: meta.model, input_tokens: meta.usage?.input_tokens, output_tokens: meta.usage?.output_tokens, stop_reason: meta.stop_reason });
      },
    });
    await db().from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversation_id);
    if (task) await db().from('tasks').update({ status: 'completed', result: { text: result.text.slice(0, 4000) }, input_tokens: result.usage.input_tokens, output_tokens: result.usage.output_tokens, finished_at: new Date().toISOString() }).eq('id', task.id);
    emit({ type: 'done', stop_reason: result.stop_reason });
  } catch (e) {
    const msg = controller!.signal.aborted ? 'Cancelled' : (e as Error).message;
    emit({ type: 'error', message: msg });
    await db().from('tasks').update({ status: controller!.signal.aborted ? 'cancelled' : 'failed', error: msg, finished_at: new Date().toISOString() }).eq('conversation_id', conversation_id).eq('status', 'running').then(() => {}, () => {});
    emit({ type: 'done', stop_reason: null });
  } finally {
    untrack(`chat:${streamId}`);
    res.end();
  }
});

// Claude Code (CLI, headless print mode)
app.post('/api/claude-code', async (req, res) => {
  const emit = sse(res);
  const id = crypto.randomUUID();
  const ctl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctl.abort(new Error('Client disconnected')); });
  try {
    emit({ type: 'start', model: 'claude-code', stream_id: `cc:${id}` } as StreamEvent);
    await runClaudeCode(id, String(req.body?.prompt ?? ''), req.body?.cwd, emit, ctl.signal);
    emit({ type: 'done', stop_reason: 'end_turn' });
  } catch (e) {
    emit({ type: 'error', message: (e as Error).message });
    emit({ type: 'done', stop_reason: null });
  } finally { res.end(); }
});

// --- Agents & tasks -----------------------------------------------------------
app.post('/api/agents/:id/run', wrap(async (req) => {
  const taskId = await agents.startAgentTask(String(req.params.id), { prompt: String(req.body?.prompt ?? ''), projectId: req.body?.project_id ?? null });
  return { task_id: taskId };
}));
app.post('/api/tasks/:id/cancel', wrap(async (req) => {
  const id = String(req.params.id);
  const ok = cancel(`task:${id}`);
  if (!ok) await db().from('tasks').update({ status: 'cancelled', finished_at: new Date().toISOString() }).eq('id', id).in('status', ['pending', 'running', 'waiting_approval']);
  return { cancelled: true };
}));
app.post('/api/tasks/:id/pause', wrap(async (req) => { agents.pauseTask(String(req.params.id)); return { paused: true }; }));
app.post('/api/tasks/:id/resume', wrap(async (req) => {
  const id = String(req.params.id);
  agents.resumeTask(id);
  await db().from('tasks').update({ status: 'running' }).eq('id', id).eq('status', 'pending');
  return { resumed: true };
}));

// --- Workflows ----------------------------------------------------------------
app.post('/api/workflows/:id/run', wrap(async (req) => ({ run_id: await wf.startRun(String(req.params.id), req.body?.input ?? {}, 'manual') })));
app.post('/api/runs/:id/cancel', wrap(async (req) => {
  const id = String(req.params.id);
  if (!cancel(`run:${id}`)) await db().from('workflow_runs').update({ status: 'cancelled', finished_at: new Date().toISOString() }).eq('id', id).in('status', ['queued', 'running', 'paused', 'waiting_approval', 'interrupted']);
  return { cancelled: true };
}));
app.post('/api/runs/:id/pause', wrap(async (req) => { await wf.pauseRun(String(req.params.id)); return { paused: true }; }));
app.post('/api/runs/:id/resume', wrap(async (req) => {
  const id = String(req.params.id);
  if (wf.isRunActive(id)) await wf.resumeRun(id); else void wf.executeRun(id);
  return { resumed: true };
}));
app.post('/api/workflows/refresh-triggers', wrap(async () => { await wf.refreshFileTriggers(); return { ok: true }; }));

// --- Schedules ----------------------------------------------------------------
app.post('/api/schedules/:id/run', wrap(async (req) => ({ ref: await runScheduleNow(String(req.params.id)) })));
app.post('/api/schedules/preview', wrap(async (req) => ({ upcoming: upcoming(req.body as ScheduleRow, 5) })));

// --- MCP ----------------------------------------------------------------------
app.post('/api/mcp/:id/connect', wrap(async (req) => mcp.connect(String(req.params.id))));
app.post('/api/mcp/:id/disconnect', wrap(async (req) => { await mcp.disconnect(String(req.params.id)); return { ok: true }; }));
app.post('/api/mcp/:id/refresh', wrap(async (req) => mcp.syncTools(String(req.params.id))));
app.get('/api/mcp/:id/resources', wrap(async (req) => ({ resources: await mcp.listResources(String(req.params.id)) })));
app.post('/api/mcp/:id/resources/read', wrap(async (req) => ({ text: await mcp.readResource(String(req.params.id), String(req.body?.uri)) })));
app.get('/api/mcp/:id/logs', wrap(async (req) => ({ logs: mcp.serverLogs(String(req.params.id)), connected: mcp.isConnected(String(req.params.id)) })));
app.post('/api/mcp/:id/tools/:tool/test', wrap(async (req) => {
  const id = String(req.params.id); const tool = String(req.params.tool);
  await logActivity('mcp', 'tool_test', `Manual test of ${tool}`, { server_id: id, tool });
  const started = Date.now();
  const r = await mcp.callTool(id, tool, req.body?.arguments ?? {});
  return { ...r, raw: undefined, result: r.raw, ms: Date.now() - started };
}));
app.get('/api/mcp-custom', wrap(async () => ({ servers: await listCustom() })));
app.post('/api/mcp-custom', wrap(async (req) => createCustom(String(req.body?.name ?? ''), String(req.body?.description ?? ''))));
app.put('/api/mcp-custom/:slug/tools', wrap(async (req) => saveTools(String(req.params.slug), req.body?.tools ?? [])));

// --- Files --------------------------------------------------------------------
app.get('/api/files/roots', wrap(async () => ({ roots: config.workspaceRoots })));
app.get('/api/files/list', wrap(async (req) => ({ path: files.resolveSafe(String(req.query.path ?? config.workspaceRoots[0])), entries: await files.listDir(String(req.query.path ?? config.workspaceRoots[0])) })));
app.get('/api/files/read', wrap(async (req) => ({ content: await files.readText(String(req.query.path)) })));
app.post('/api/files/write', wrap(async (req) => {
  const abs = await files.writeText(String(req.body?.path), String(req.body?.content ?? ''));
  await logActivity('file', 'write', abs, { by: 'user' });
  return { path: abs };
}));
app.post('/api/files/mkdir', wrap(async (req) => ({ path: await files.makeDir(String(req.body?.path)) })));
app.post('/api/files/delete', wrap(async (req) => {
  // the UI asks for confirmation before calling this; record it in the audit log
  const abs = await files.removePath(String(req.body?.path));
  await logActivity('file', 'delete', abs, { by: 'user' }, 'warn');
  return { path: abs };
}));

// --- Terminal -----------------------------------------------------------------
app.post('/api/terminal/classify', wrap(async (req) => ({ sensitive: classifyCommand(String(req.body?.command ?? '')) })));
app.post('/api/terminal/exec', async (req, res) => {
  const emit = sse(res);
  const id = String(req.body?.id ?? crypto.randomUUID());
  const ctl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctl.abort(new Error('Client disconnected')); });
  try {
    emit({ type: 'start', id });
    const r = await execCommand({
      id, command: String(req.body?.command ?? ''), cwd: req.body?.cwd, signal: ctl.signal,
      onOutput: (stream, chunk) => emit({ type: 'output', stream, chunk }),
      onApproval: (approval_id, reason) => emit({ type: 'approval', approval_id, title: `Sensitive command (${reason})` }),
      source: { type: 'terminal', id },
    });
    emit({ type: 'exit', code: r.exitCode });
  } catch (e) {
    emit({ type: 'error', message: (e as Error).message });
  } finally { res.end(); }
});
app.post('/api/terminal/:id/kill', wrap(async (req) => ({ killed: killCommand(String(req.params.id)) })));
