// Workflow execution engine: dependency-ordered execution with branching, retries,
// timeouts, approvals, pause/cancel, persistent step state and restart recovery.
import fs from 'node:fs';
import path from 'node:path';
import {
  type WorkflowDefinition, type WorkflowNode, NODE_SPEC_BY_TYPE, nodeOutputs, splitList,
  renderTemplate, evaluateCondition, topologicalOrder, validateWorkflow, parseJsonLoose, getPath, stringify,
} from '@aero/shared';
import { config } from './config.js';
import { db, boundUserId } from './session.js';
import { complete } from './claude.js';
import { createAgentTask, executeAgentTask } from './agents.js';
import { claudeCodeVersion, runClaudeCode } from './claudecode.js';
import * as mcp from './mcp.js';
import { readText, writeText, resolveSafe } from './workspace.js';
import { track, untrack, sleep, requestApproval, throwIfAborted, isHalted } from './control.js';
import { logActivity, notify } from './activity.js';

interface RunRow {
  id: string; workflow_id: string; status: string; trigger: string; input: Record<string, unknown>;
  definition_snapshot: WorkflowDefinition; output: Record<string, unknown> | null;
}
interface StepRow { node_id: string; status: string; output: unknown; attempt: number }

const pausedRuns = new Set<string>();
const activeRuns = new Set<string>();
export const isRunActive = (id: string) => activeRuns.has(id);

export async function startRun(workflowId: string, input: Record<string, unknown>, trigger = 'manual'): Promise<string> {
  const { data: wf, error } = await db().from('workflows').select('*').eq('id', workflowId).single();
  if (error || !wf) throw new Error('Workflow not found');
  if (!wf.enabled && trigger !== 'manual') throw new Error('Workflow is disabled');
  const def = wf.definition as WorkflowDefinition;
  const problems = validateWorkflow(def);
  if (problems.length) throw new Error(`Workflow is not valid: ${problems.join('; ')}`);
  const { data: run, error: e2 } = await db().from('workflow_runs').insert({
    workflow_id: workflowId, trigger, input, definition_snapshot: def, status: 'queued',
  }).select('id').single();
  if (e2) throw new Error(e2.message);
  void executeRun(run.id);
  return run.id;
}

export function pauseRun(id: string) { pausedRuns.add(id); return db().from('workflow_runs').update({ status: 'paused' }).eq('id', id); }
export function resumeRun(id: string) { pausedRuns.delete(id); return db().from('workflow_runs').update({ status: 'running' }).eq('id', id); }

async function upsertStep(runId: string, node: WorkflowNode, patch: Record<string, unknown>) {
  await db().from('workflow_run_steps').upsert({ run_id: runId, node_id: node.id, node_type: node.data.type, ...patch }, { onConflict: 'run_id,node_id' });
}

/** Execute (or resume) a run. Completed steps from earlier attempts are reused. */
export async function executeRun(runId: string): Promise<void> {
  if (activeRuns.has(runId)) return;
  activeRuns.add(runId);
  const controller = track(`run:${runId}`, `Workflow run ${runId}`);
  const signal = controller.signal;
  const { data: run } = await db().from('workflow_runs').select('*').eq('id', runId).single() as { data: RunRow | null };
  if (!run) { activeRuns.delete(runId); untrack(`run:${runId}`); return; }
  const def = run.definition_snapshot;
  const nodes = new Map(def.nodes.map((n) => [n.id, n]));
  const { data: prior } = await db().from('workflow_run_steps').select('node_id, status, output, attempt').eq('run_id', runId) as { data: StepRow[] | null };
  const done = new Map((prior ?? []).filter((s) => s.status === 'completed' || s.status === 'skipped').map((s) => [s.node_id, s]));

  const outputs: Record<string, unknown> = {};
  const branches: Record<string, string | null> = {}; // node -> chosen handle (null = all)
  const skipped = new Set<string>();
  const runOutput: Record<string, unknown> = { ...(run.output ?? {}) };
  const { data: wf } = await db().from('workflows').select('name').eq('id', run.workflow_id).single();
  const wfName = wf?.name ?? 'Workflow';

  await db().from('workflow_runs').update({ status: 'running', started_at: new Date().toISOString(), error: null }).eq('id', runId);
  await logActivity('workflow', 'run_started', `${wfName} started (${run.trigger})`, { run_id: runId, workflow_id: run.workflow_id });

  try {
    const order = topologicalOrder(def);
    for (const nodeId of order) {
      throwIfAborted(signal);
      while (pausedRuns.has(runId)) { await sleep(1000, signal); }
      const node = nodes.get(nodeId)!;
      const incoming = def.edges.filter((e) => e.target === nodeId);

      // A node runs if it has no inputs (trigger) or at least one active incoming edge.
      const active = incoming.filter((e) => {
        if (skipped.has(e.source)) return false;
        const chosen = branches[e.source];
        return chosen == null || (e.sourceHandle ?? 'out') === chosen || (chosen === 'out');
      });
      const isTrigger = node.data.type.startsWith('trigger.');
      if (!isTrigger && incoming.length && !active.length) {
        skipped.add(nodeId);
        await upsertStep(runId, node, { status: 'skipped', finished_at: new Date().toISOString() });
        continue;
      }
      if (!isTrigger && !incoming.length) {
        // disconnected node: skip so stray nodes don't run
        skipped.add(nodeId);
        await upsertStep(runId, node, { status: 'skipped', error: 'Not connected to a trigger' });
        continue;
      }
      if (isTrigger && run.trigger !== 'manual' && !triggerMatches(node.data.type, run.trigger)) {
        skipped.add(nodeId);
        await upsertStep(runId, node, { status: 'skipped', error: `Not the active trigger (${run.trigger})` });
        continue;
      }

      const prev = active.length ? outputs[active[0].source] : run.input;
      const ctx = { input: run.input, nodes: Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, { output: v }])), previous: prev, run: { id: runId } };

      const reused = done.get(nodeId);
      if (reused) {
        if (reused.status === 'skipped') { skipped.add(nodeId); continue; }
        const o = reused.output as { value: unknown; branch?: string | null } | null;
        outputs[nodeId] = o?.value;
        branches[nodeId] = o?.branch ?? null;
        continue;
      }

      const retries = Math.min(Number(node.data.retries ?? 0), 5);
      const timeoutMs = Math.min(Number(node.data.timeoutSeconds ?? 300), 3600) * 1000;
      let attempt = 0;
      const logs: string[] = [];
      while (true) {
        attempt++;
        const config = renderTemplate(node.data.config ?? {}, ctx) as Record<string, unknown>;
        await upsertStep(runId, node, { status: 'running', attempt, input: config, started_at: new Date().toISOString(), error: null, logs });
        const nodeCtl = new AbortController();
        const onParent = () => nodeCtl.abort(signal.reason);
        signal.addEventListener('abort', onParent, { once: true });
        const timer = setTimeout(() => nodeCtl.abort(new Error(`Timed out after ${timeoutMs / 1000}s`)), timeoutMs);
        try {
          const res = await runNode(node, config, { runId, signal: nodeCtl.signal, prev, runOutput, log: (s) => logs.push(`${new Date().toISOString()} ${s}`), wfName });
          clearTimeout(timer);
          signal.removeEventListener('abort', onParent);
          outputs[nodeId] = res.value;
          branches[nodeId] = res.branch ?? null;
          await upsertStep(runId, node, { status: 'completed', output: { value: res.value, branch: res.branch ?? null }, logs, finished_at: new Date().toISOString() });
          break;
        } catch (e) {
          clearTimeout(timer);
          signal.removeEventListener('abort', onParent);
          const msg = (e as Error).message;
          logs.push(`${new Date().toISOString()} attempt ${attempt} failed: ${msg}`);
          if (signal.aborted) {
            await upsertStep(runId, node, { status: 'cancelled', error: msg, logs, finished_at: new Date().toISOString() });
            throw e;
          }
          if (attempt > retries) {
            await upsertStep(runId, node, { status: 'failed', error: msg, logs, finished_at: new Date().toISOString() });
            throw new Error(`Node "${node.data.label}" failed: ${msg}`, { cause: e });
          }
          await upsertStep(runId, node, { status: 'running', error: msg, logs });
          await sleep(Math.min(1000 * 2 ** attempt, 30_000), signal);
        }
      }
    }
    const finalOutput = Object.keys(runOutput).length ? runOutput : { result: outputs[order[order.length - 1]] ?? null };
    await db().from('workflow_runs').update({ status: 'completed', output: finalOutput, finished_at: new Date().toISOString() }).eq('id', runId);
    await logActivity('workflow', 'run_completed', `${wfName} completed`, { run_id: runId });
  } catch (e) {
    const cancelled = signal.aborted;
    const msg = (e as Error).message;
    await db().from('workflow_runs').update({ status: cancelled ? 'cancelled' : 'failed', error: msg, output: runOutput, finished_at: new Date().toISOString() }).eq('id', runId);
    await logActivity('workflow', cancelled ? 'run_cancelled' : 'run_failed', `${wfName}: ${msg}`, { run_id: runId }, cancelled ? 'warn' : 'error');
    if (!cancelled) await notify(`${wfName} failed`, msg, 'error', `/executions?run=${runId}`);
  } finally {
    activeRuns.delete(runId);
    pausedRuns.delete(runId);
    untrack(`run:${runId}`);
  }
}

function triggerMatches(type: string, trigger: string) {
  return (trigger === 'schedule' && type === 'trigger.schedule') || (trigger === 'webhook' && type === 'trigger.webhook')
    || (trigger === 'file_created' && type === 'trigger.file_created') || (trigger === 'file_modified' && type === 'trigger.file_modified');
}

interface NodeCtx {
  runId: string; signal: AbortSignal; prev: unknown; runOutput: Record<string, unknown>;
  log: (s: string) => void; wfName: string;
}
interface NodeResult { value: unknown; branch?: string | null }

async function approveNode(node: WorkflowNode, detail: Record<string, unknown>, c: NodeCtx) {
  await db().from('workflow_runs').update({ status: 'waiting_approval' }).eq('id', c.runId);
  await upsertStep(c.runId, node, { status: 'waiting_approval' });
  const ok = await requestApproval('workflow_node', `${c.wfName}: ${node.data.label}`, detail, c.signal, { type: 'workflow_run', id: c.runId });
  await db().from('workflow_runs').update({ status: 'running' }).eq('id', c.runId);
  if (!ok) throw new Error('Not approved');
}

async function runNode(node: WorkflowNode, cfg: Record<string, unknown>, c: NodeCtx): Promise<NodeResult> {
  const t = node.data.type;
  const model = cfg.model ? String(cfg.model) : undefined;
  switch (t) {
    case 'trigger.manual': case 'trigger.schedule': case 'trigger.webhook':
    case 'trigger.file_created': case 'trigger.file_modified':
      return { value: c.prev ?? {} };

    case 'ai.prompt': {
      const r = await complete(stringify(cfg.prompt), { system: cfg.system ? String(cfg.system) : undefined, model, signal: c.signal });
      c.log(`tokens in/out ${r.usage.input_tokens}/${r.usage.output_tokens}`);
      return { value: r.text };
    }
    case 'ai.analyze': {
      const r = await complete(`Analyze the following data. Goal: ${stringify(cfg.goal) || 'identify the key findings'}.\nReturn concise findings as Markdown bullet points.\n\n<data>\n${stringify(cfg.data)}\n</data>`, { model, signal: c.signal });
      return { value: r.text };
    }
    case 'ai.summarize': {
      const len = { short: '2-3 sentences', medium: 'one paragraph', long: 'several paragraphs' }[String(cfg.length)] ?? '2-3 sentences';
      const r = await complete(`Summarize the following in ${len}. Output only the summary.\n\n<text>\n${stringify(cfg.text)}\n</text>`, { model, signal: c.signal });
      return { value: r.text };
    }
    case 'ai.classify': {
      const cats = splitList(cfg.categories);
      if (!cats.length) throw new Error('Add at least one category');
      const r = await complete(`Classify the text into exactly one of these categories: ${cats.join(', ')}.\nAnswer with the category name only.\n\n<text>\n${stringify(cfg.text)}\n</text>`, { model, signal: c.signal, maxTokens: 2000 });
      const answer = r.text.trim().toLowerCase();
      const hit = cats.find((x) => answer === x.toLowerCase()) ?? cats.find((x) => answer.includes(x.toLowerCase()));
      if (!hit) throw new Error(`Classifier returned an unknown category: ${r.text.slice(0, 80)}`);
      return { value: hit, branch: hit };
    }
    case 'ai.claude_code': {
      const task = stringify(cfg.task).trim();
      if (!task) throw new Error('Tell Claude Code what to do');
      if (!(await claudeCodeVersion())) throw new Error('Claude Code is not installed on this PC. Install it (npm install -g @anthropic-ai/claude-code) and run "claude" once to sign in.');
      const folder = resolveSafe(String(cfg.folder ?? '').trim() || config.workspaceRoots[0]);
      const ccModel = model && model !== 'default' ? model : undefined;
      const desktop = cfg.engine === 'claude_desktop';
      const system = `This task was started by the Aero Auto workflow "${c.wfName}". Edits, commands and other actions that need permission are sent to the user as approvals in the Aero app; if one is rejected, don't retry it, explain instead. Finish with a short summary of what you did.`;
      const runKey = `wf-${c.runId}-${node.id}`.replace(/[^\w-]/g, '');
      if (!desktop) {
        c.log(`Claude Code in ${folder}`);
        const text = await runClaudeCode(runKey, task, folder, () => {}, c.signal, { aeroTools: true, permissionPrompt: true, appendSystemPrompt: system, model: ccModel });
        return { value: text };
      }
      // Claude Code Desktop: a normal saved session in that folder, so it shows up in Claude Desktop's
      // Code tab (and `claude --resume`), plus an Aero conversation to continue it from the phone.
      const sessionId = crypto.randomUUID();
      const title = `${c.wfName}: ${task.replace(/\s+/g, ' ')}`.slice(0, 80);
      const { data: conv, error } = await db().from('conversations').insert({
        title, engine: 'claude_code', source: 'aero', claude_session_id: sessionId, claude_cwd: folder, model: 'claude-code',
      }).select('id').single();
      if (error) throw new Error(error.message);
      await db().from('messages').insert({ conversation_id: conv.id, role: 'user', content: [{ type: 'text', text: task }], text: task });
      c.log(`Claude Code Desktop session ${sessionId} in ${folder}`);
      const text = await runClaudeCode(runKey, task, folder, () => {}, c.signal, { aeroTools: true, permissionPrompt: true, appendSystemPrompt: system, model: ccModel, sessionId });
      await db().from('messages').insert({ conversation_id: conv.id, role: 'assistant', content: [{ type: 'text', text: text || '(no output)' }], text: text || '(no output)', model: 'claude-code' });
      c.log(`Open it in Claude Desktop (Code tab, folder ${folder}) or in Aero: /command/${conv.id}`);
      return { value: text };
    }
    case 'ai.agent': case 'ai.delegate': {
      const agentId = String(cfg.agent_id ?? '');
      if (!agentId) throw new Error('Choose an agent');
      const prompt = stringify(t === 'ai.agent' ? cfg.prompt : cfg.task);
      const taskId = await createAgentTask(agentId, { prompt, workflowRunId: c.runId, kind: 'workflow' });
      c.log(`agent task ${taskId}`);
      const text = await executeAgentTask(taskId, agentId, { prompt, workflowRunId: c.runId, kind: 'workflow', signal: c.signal });
      return { value: text };
    }

    case 'mcp.tool': {
      const serverId = String(cfg.server_id ?? ''); const tool = String(cfg.tool ?? '');
      if (!serverId || !tool) throw new Error('Choose a server and tool');
      if (!mcp.isConnected(serverId)) await mcp.connect(serverId);
      const { data: row } = await db().from('mcp_tools').select('enabled, requires_approval').eq('server_id', serverId).eq('name', tool).single();
      if (row && !row.enabled) throw new Error(`Tool ${tool} is disabled in MCP Hub`);
      const args = (typeof cfg.arguments === 'string' ? parseJsonLoose(cfg.arguments) : cfg.arguments ?? {}) as Record<string, unknown>;
      if (!row || row.requires_approval) await approveNode(node, { server_id: serverId, tool, arguments: args }, c);
      const r = await mcp.callTool(serverId, tool, args, c.signal);
      if (r.isError) throw new Error(r.text.slice(0, 500));
      let value: unknown = r.text;
      try { value = JSON.parse(r.text); } catch { /* text */ }
      return { value };
    }
    case 'mcp.resource': {
      const serverId = String(cfg.server_id ?? '');
      if (!mcp.isConnected(serverId)) await mcp.connect(serverId);
      return { value: await mcp.readResource(serverId, String(cfg.uri)) };
    }
    case 'mcp.list': {
      const serverId = String(cfg.server_id ?? '');
      if (!mcp.isConnected(serverId)) await mcp.connect(serverId);
      const [tools, resources] = await Promise.all([mcp.listToolsLive(serverId), mcp.listResources(serverId)]);
      return { value: { tools: tools.map((x) => ({ name: x.name, description: x.description })), resources: resources.map((r) => ({ uri: r.uri, name: r.name })) } };
    }

    case 'logic.if': {
      const ok = evaluateCondition(cfg.left, String(cfg.operator), cfg.right);
      return { value: c.prev, branch: ok ? 'true' : 'false' };
    }
    case 'logic.condition': {
      const ok = evaluateCondition(cfg.left, String(cfg.operator), cfg.right);
      if (!ok) return { value: c.prev, branch: '__none__' };
      return { value: c.prev };
    }
    case 'logic.switch': {
      const v = stringify(cfg.value).trim().toLowerCase();
      const hit = splitList(cfg.cases).find((x) => x.toLowerCase() === v);
      return { value: c.prev, branch: hit ?? 'default' };
    }
    case 'logic.loop': {
      let items = cfg.items;
      if (typeof items === 'string') { try { items = parseJsonLoose(items); } catch { items = (items as string).split('\n').filter(Boolean); } }
      if (!Array.isArray(items)) throw new Error('Loop items must be a list');
      const max = Math.min(Number(cfg.max_iterations ?? 25), 500);
      const template = node.data.config.template ?? '{{item}}';
      const results: unknown[] = [];
      for (const [index, item] of items.slice(0, max).entries()) {
        throwIfAborted(c.signal);
        let r = renderTemplate(template, { item, index, previous: c.prev });
        if (cfg.use_claude) r = (await complete(stringify(r), { model, signal: c.signal })).text;
        results.push(r);
      }
      if (items.length > max) c.log(`stopped at max_iterations=${max} (of ${items.length})`);
      return { value: results };
    }
    case 'logic.delay': {
      await sleep(Math.min(Number(cfg.seconds ?? 0), 86_400) * 1000, c.signal);
      return { value: c.prev };
    }
    case 'logic.transform': {
      let v: unknown = cfg.template;
      if (typeof v === 'string') { try { v = parseJsonLoose(v); } catch { /* keep text */ } }
      if (cfg.path) v = getPath(v, String(cfg.path));
      return { value: v };
    }

    case 'data.read_file': return { value: await readText(String(cfg.path)) };
    case 'data.write_file': {
      const p = resolveSafe(String(cfg.path));
      await approveNode(node, { path: p, mode: cfg.mode, preview: stringify(cfg.content).slice(0, 1500) }, c);
      await writeText(p, stringify(cfg.content), cfg.mode === 'append' ? 'append' : 'overwrite');
      await logActivity('file', 'write', p, { run_id: c.runId });
      return { value: { path: p } };
    }
    case 'data.create_document': return { value: await saveDocument(String(cfg.title || 'Document'), stringify(cfg.content)) };
    case 'data.parse_json': return { value: parseJsonLoose(cfg.text) };
    case 'data.database': {
      const table = String(cfg.table);
      if (!['tasks', 'notifications', 'projects', 'agents', 'workflows', 'workflow_runs', 'activity_log'].includes(table)) throw new Error('Table not allowed');
      const filter = (typeof cfg.filter === 'string' ? parseJsonLoose(cfg.filter) : cfg.filter ?? {}) as Record<string, unknown>;
      if (cfg.operation === 'insert') {
        if (!['tasks', 'notifications', 'activity_log'].includes(table)) throw new Error('Inserts are allowed into tasks, notifications and activity_log only');
        const { data, error } = await db().from(table).insert(filter).select().single();
        if (error) throw new Error(error.message);
        return { value: data };
      }
      let q = db().from(table).select('*').limit(Math.min(Number(cfg.limit ?? 20), 500));
      for (const [k, v] of Object.entries(filter)) q = q.eq(k, v as string);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return { value: data };
    }

    case 'output.save_result': c.runOutput[String(cfg.key || 'result')] = cfg.value; return { value: cfg.value };
    case 'output.return': c.runOutput.result = cfg.value; return { value: cfg.value };
    case 'output.notify': {
      await notify(String(cfg.title || c.wfName), stringify(cfg.body), (['info', 'success', 'warn', 'error'].includes(String(cfg.level)) ? cfg.level : 'info') as 'info');
      return { value: c.prev };
    }
    case 'output.report': {
      const r = await complete(`Write a well-structured Markdown report titled "${stringify(cfg.title)}" based on this data. Use headings, short paragraphs and tables where useful.\n\n<data>\n${stringify(cfg.data)}\n</data>`, { model, signal: c.signal, effort: 'medium' });
      const doc = await saveDocument(String(cfg.title || 'Report'), r.text);
      c.runOutput.report = doc;
      return { value: { ...doc, markdown: r.text } };
    }
    default:
      throw new Error(`Unsupported node type ${t}${NODE_SPEC_BY_TYPE[t] ? '' : ' (unknown)'}`);
  }
}

/** Save a Markdown document to Supabase Storage + project_files. */
async function saveDocument(title: string, content: string) {
  const uid = boundUserId();
  const safe = title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'document';
  const storagePath = `${uid}/documents/${Date.now()}-${safe}.md`;
  const { error } = await db().storage.from('project-files').upload(storagePath, new Blob([content], { type: 'text/markdown' }), { contentType: 'text/markdown' });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  const { data } = await db().from('project_files').insert({ name: `${safe}.md`, folder: '/documents', storage_path: storagePath, size_bytes: Buffer.byteLength(content), mime_type: 'text/markdown' }).select('id').single();
  return { file_id: data?.id, storage_path: storagePath };
}

export { nodeOutputs };

// ---------------------------------------------------------------------------
// Recovery, queued (webhook) runs and file triggers
// ---------------------------------------------------------------------------
export async function recoverRuns() {
  const { data } = await db().from('workflow_runs').select('id').in('status', ['running', 'waiting_approval', 'paused', 'queued']);
  for (const r of data ?? []) {
    await logActivity('workflow', 'run_resumed', `Resuming run ${r.id} after restart`, { run_id: r.id });
    void executeRun(r.id);
  }
}

let queueTimer: NodeJS.Timeout | null = null;
export function startQueuePoller() {
  queueTimer ??= setInterval(async () => {
    if (isHalted() || !boundUserId()) return;
    try {
      let q = db().from('workflow_runs').select('id').eq('status', 'queued').limit(10);
      if (!config.remoteControl) q = q.neq('trigger', 'remote'); // runs queued from the phone need remote control on
      const { data } = await q;
      for (const r of data ?? []) if (!activeRuns.has(r.id)) void executeRun(r.id);
    } catch { /* transient */ }
  }, 5000);
}

const watchers = new Map<string, fs.FSWatcher>();
export async function refreshFileTriggers() {
  for (const w of watchers.values()) w.close();
  watchers.clear();
  const { data } = await db().from('workflows').select('id, name, definition').eq('enabled', true);
  for (const wf of data ?? []) {
    for (const n of (wf.definition as WorkflowDefinition).nodes ?? []) {
      if (n.data.type !== 'trigger.file_created' && n.data.type !== 'trigger.file_modified') continue;
      try {
        const dir = resolveSafe(String(n.data.config.path ?? '.'));
        const pattern = String(n.data.config.pattern ?? '');
        const debounce = new Map<string, number>();
        const w = fs.watch(dir, (event, filename) => {
          if (!filename || (pattern && !filename.includes(pattern)) || isHalted()) return;
          const full = path.join(dir, filename);
          const exists = fs.existsSync(full);
          const kind = event === 'rename' ? (exists ? 'file_created' : null) : 'file_modified';
          if (!kind || `trigger.${kind}` !== n.data.type) return;
          const key = `${kind}:${filename}`;
          if (Date.now() - (debounce.get(key) ?? 0) < 2000) return;
          debounce.set(key, Date.now());
          startRun(wf.id, { path: full, filename, event: kind }, kind).catch((e) => logActivity('workflow', 'trigger_failed', (e as Error).message, { workflow_id: wf.id }, 'error'));
        });
        watchers.set(`${wf.id}:${n.id}`, w);
      } catch (e) {
        await logActivity('workflow', 'trigger_invalid', `${wf.name}: ${(e as Error).message}`, { workflow_id: wf.id }, 'warn');
      }
    }
  }
}
