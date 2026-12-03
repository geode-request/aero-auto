// Agent execution: each run is a persisted task with progress, approvals, pause/resume,
// cancellation, usage limits and controlled delegation to other agents.
import type { AgentPermissions, Effort, StreamEvent } from '@aero/shared';
import { db } from './session.js';
import { runLoop, type MessageParam } from './claude.js';
import { buildTools } from './tools.js';
import { track, untrack, sleep, throwIfAborted } from './control.js';
import { logActivity, notify } from './activity.js';

export interface AgentRow {
  id: string; name: string; role: string; description: string; system_prompt: string; model: string; effort: Effort;
  mcp_server_ids: string[]; allowed_tools: string[]; project_ids: string[]; can_delegate_to: string[];
  permissions: AgentPermissions; max_turns: number; max_output_tokens: number; daily_token_limit: number | null; status: string;
}

const paused = new Set<string>();
export function pauseTask(id: string) { paused.add(id); }
export function resumeTask(id: string) { paused.delete(id); }
export function isPaused(id: string) { return paused.has(id); }

export async function getAgent(id: string): Promise<AgentRow> {
  const { data, error } = await db().from('agents').select('*').eq('id', id).single();
  if (error || !data) throw new Error('Agent not found');
  return data as AgentRow;
}

async function tokensUsedToday(agentId: string) {
  const since = new Date(); since.setUTCHours(0, 0, 0, 0);
  const { data } = await db().from('tasks').select('input_tokens, output_tokens').eq('agent_id', agentId).gte('created_at', since.toISOString());
  return (data ?? []).reduce((s, t) => s + t.input_tokens + t.output_tokens, 0);
}

async function systemPromptFor(agent: AgentRow, projectId?: string | null) {
  const parts = [agent.system_prompt || `You are ${agent.name}.`];
  if (agent.role) parts.push(`Your role: ${agent.role}.`);
  if (projectId) {
    const { data: project } = await db().from('projects').select('name, description, instructions').eq('id', projectId).single();
    if (project) parts.push(`You are working on the project "${project.name}". ${project.description}\nProject instructions:\n${project.instructions}`);
  }
  parts.push('Tools that change files, run commands, or call external services may pause for the user\'s approval; if a call is declined, adapt instead of retrying it.');
  return parts.join('\n\n');
}

export interface RunAgentOptions {
  prompt: string;
  projectId?: string | null;
  parentTaskId?: string | null;
  workflowRunId?: string | null;
  kind?: 'agent' | 'delegation' | 'workflow';
  depth?: number;
  signal?: AbortSignal;
  emit?: (e: StreamEvent) => void;
}

/** Create the task row; returns its id. */
export async function createAgentTask(agentId: string, o: RunAgentOptions) {
  const agent = await getAgent(agentId);
  const { data, error } = await db().from('tasks').insert({
    name: `${agent.name}: ${o.prompt.slice(0, 80)}`, description: o.prompt, kind: o.kind ?? 'agent',
    agent_id: agentId, project_id: o.projectId ?? null, parent_task_id: o.parentTaskId ?? null,
    workflow_run_id: o.workflowRunId ?? null, input: { prompt: o.prompt },
  }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Execute an existing task. Resolves with the agent's final text. */
export async function executeAgentTask(taskId: string, agentId: string, o: RunAgentOptions): Promise<string> {
  const controller = track(`task:${taskId}`, `Agent task ${taskId}`, o.signal);
  const signal = controller.signal;
  const progress: unknown[] = [];
  const emit = (e: StreamEvent) => {
    o.emit?.(e);
    if (e.type === 'tool_call' || e.type === 'approval' || e.type === 'error' || e.type === 'turn') {
      progress.push({ ...e, at: new Date().toISOString() });
      void db().from('tasks').update({
        progress: progress.slice(-100),
        ...(e.type === 'approval' ? { status: 'waiting_approval' } : e.type === 'tool_call' || e.type === 'turn' ? { status: 'running' } : {}),
      }).eq('id', taskId);
    }
  };
  let agent: AgentRow | null = null;
  try {
    agent = await getAgent(agentId);
    if (agent.status === 'disabled') throw new Error('Agent is disabled');
    if (agent.daily_token_limit && (await tokensUsedToday(agentId)) >= agent.daily_token_limit) {
      throw new Error(`Daily token limit (${agent.daily_token_limit}) reached for ${agent.name}`);
    }
    if (o.projectId && agent.project_ids.length && !agent.project_ids.includes(o.projectId)) {
      throw new Error(`${agent.name} does not have access to this project`);
    }
    await db().from('tasks').update({ status: 'running', started_at: new Date().toISOString() }).eq('id', taskId);
    await db().from('agents').update({ status: 'running' }).eq('id', agentId);
    await logActivity('agent', 'started', `${agent.name} started a task`, { task_id: taskId, agent_id: agentId });

    const a = agent;
    const tools = await buildTools({
      serverIds: a.mcp_server_ids.length ? a.mcp_server_ids : [],
      allowedTools: a.allowed_tools,
      permissions: a.permissions,
      delegateTo: a.can_delegate_to,
      depth: o.depth ?? 0,
      source: { type: 'task', id: taskId },
      runDelegate: async (targetId, task, ctx) => {
        await logActivity('agent', 'delegated', `${a.name} delegated to agent ${targetId}`, { task_id: taskId, target: targetId });
        const childId = await createAgentTask(targetId, { prompt: task, parentTaskId: taskId, projectId: o.projectId, kind: 'delegation' });
        try {
          return await executeAgentTask(childId, targetId, { prompt: task, parentTaskId: taskId, projectId: o.projectId, depth: (o.depth ?? 0) + 1, signal: ctx.signal, kind: 'delegation' });
        } catch (e) {
          return `Delegated task failed: ${(e as Error).message}`;
        }
      },
    });

    const messages: MessageParam[] = [{ role: 'user', content: o.prompt }];
    const result = await runLoop({
      model: a.model, effort: a.effort, system: await systemPromptFor(a, o.projectId), messages, tools,
      maxTurns: a.max_turns, maxTokens: a.max_output_tokens, signal, emit,
      gate: async () => {
        while (paused.has(taskId)) {
          await db().from('tasks').update({ status: 'pending' }).eq('id', taskId);
          await sleep(1000, signal);
        }
        throwIfAborted(signal);
      },
    });
    await db().from('tasks').update({
      status: result.stop_reason === 'refusal' ? 'failed' : 'completed',
      result: { text: result.text, stop_reason: result.stop_reason },
      error: result.stop_reason === 'refusal' ? 'Claude declined the request' : null,
      input_tokens: result.usage.input_tokens, output_tokens: result.usage.output_tokens,
      progress: progress.slice(-100), finished_at: new Date().toISOString(),
    }).eq('id', taskId);
    await logActivity('agent', 'completed', `${a.name} completed a task`, { task_id: taskId, ...result.usage });
    if (!o.parentTaskId && !o.workflowRunId) await notify(`${a.name} finished`, result.text.slice(0, 300), 'success', `/tasks?id=${taskId}`);
    return result.text;
  } catch (e) {
    const cancelled = signal.aborted;
    const msg = (e as Error).message;
    await db().from('tasks').update({ status: cancelled ? 'cancelled' : 'failed', error: msg, progress: progress.slice(-100), finished_at: new Date().toISOString() }).eq('id', taskId);
    await logActivity('agent', cancelled ? 'cancelled' : 'failed', `${agent?.name ?? 'Agent'}: ${msg}`, { task_id: taskId }, cancelled ? 'warn' : 'error');
    throw e;
  } finally {
    paused.delete(taskId);
    untrack(`task:${taskId}`);
    if (agent) {
      const { count } = await db().from('tasks').select('id', { count: 'exact', head: true }).eq('agent_id', agentId).in('status', ['running', 'waiting_approval']);
      await db().from('agents').update({ status: count ? 'running' : 'idle' }).eq('id', agentId).neq('status', 'disabled');
    }
  }
}

/** Start an agent task in the background and return its id. */
export async function startAgentTask(agentId: string, o: RunAgentOptions) {
  const id = await createAgentTask(agentId, o);
  executeAgentTask(id, agentId, o).catch(() => { /* recorded on the task */ });
  return id;
}

/** On startup, tasks left running by a previous process are marked failed. */
export async function recoverTasks() {
  const interrupted = { status: 'failed', error: 'Interrupted: the local runtime restarted', finished_at: new Date().toISOString() };
  await db().from('tasks').update(interrupted).in('status', ['running', 'waiting_approval']).in('kind', ['agent', 'delegation', 'chat', 'terminal']);
  // Pending prompts queued from another device stay queued; other pending tasks were lost.
  await db().from('tasks').update(interrupted).eq('status', 'pending').in('kind', ['agent', 'delegation', 'chat', 'terminal']).not('input', 'cs', JSON.stringify({ remote: true }));
  await db().from('agents').update({ status: 'idle' }).eq('status', 'running');
}
