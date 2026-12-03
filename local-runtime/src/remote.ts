// Remote control: use the website from another device (e.g. a phone) while this PC runs
// the work. Nothing listens on the network - the phone writes requests to Supabase
// (as the same user, under RLS) and this runtime polls for them:
//   - chat prompts: tasks rows {kind:'chat', status:'pending', input:{remote:true,...}}
//   - workflow runs: workflow_runs rows {status:'queued', trigger:'remote'} (see workflows.ts)
// Cancellation works by the phone setting the task's status to 'cancelled'.
// Off unless AERO_REMOTE_CONTROL=on in local-runtime/.env.
import { config } from './config.js';
import { db, boundUserId } from './session.js';
import { isHalted, track, untrack } from './control.js';
import { logActivity } from './activity.js';
import { chatTurn } from './chat.js';

const running = new Map<string, AbortController>();
let timer: NodeJS.Timeout | null = null;
let beat: NodeJS.Timeout | null = null;

interface RemoteInput { remote: true; model?: string; effort?: string; agent_id?: string; use_tools?: boolean }

async function heartbeat() {
  const uid = boundUserId();
  if (!uid) return;
  await db().from('user_preferences').update({ runtime_seen_at: new Date().toISOString(), runtime_remote: config.remoteControl }).eq('user_id', uid).then(() => {}, () => {});
}

export async function tick() {
  if (!config.remoteControl || isHalted() || !boundUserId()) return;
  // Cancellations requested from another device
  if (running.size) {
    const { data: cancelled } = await db().from('tasks').select('id').in('id', [...running.keys()]).eq('status', 'cancelled');
    for (const t of cancelled ?? []) running.get(t.id)?.abort(new Error('Cancelled from another device'));
  }
  if (running.size >= 2) return;
  const { data: pending } = await db().from('tasks').select('id, conversation_id, input')
    .eq('kind', 'chat').eq('status', 'pending').contains('input', { remote: true }).order('created_at').limit(2 - running.size);
  for (const t of pending ?? []) {
    // Claim it so a second runtime (or tick) can't run it too.
    const { data: claimed } = await db().from('tasks').update({ status: 'running', started_at: new Date().toISOString() })
      .eq('id', t.id).eq('status', 'pending').select('id');
    if (!claimed?.length || !t.conversation_id) continue;
    void runRemoteChat(t.id, t.conversation_id, t.input as RemoteInput);
  }
}

async function runRemoteChat(taskId: string, conversationId: string, input: RemoteInput) {
  let controller: AbortController;
  try { controller = track(`remote:${taskId}`, 'Remote prompt'); } catch (e) {
    await db().from('tasks').update({ status: 'failed', error: (e as Error).message, finished_at: new Date().toISOString() }).eq('id', taskId);
    return;
  }
  running.set(taskId, controller);
  await logActivity('chat', 'remote_prompt', 'Running a prompt sent from another device', { task_id: taskId, conversation_id: conversationId });
  try {
    await chatTurn({
      conversation_id: conversationId, model: input.model, effort: input.effort, agent_id: input.agent_id, use_tools: input.use_tools,
      saveUserMessage: false, taskId, signal: controller.signal, emit: () => {},
    });
  } catch (e) {
    await logActivity('chat', 'remote_prompt_failed', (e as Error).message, { task_id: taskId }, 'error');
  } finally {
    running.delete(taskId);
    untrack(`remote:${taskId}`);
  }
}

export function startRemote() {
  void heartbeat();
  beat ??= setInterval(() => void heartbeat(), 20_000);
  timer ??= setInterval(() => { void tick().catch(() => {}); }, 3000);
  if (config.remoteControl) console.log('  Remote control: ON (requests from your other devices run on this PC)');
}

/** Mark this PC offline for remote devices (called on shutdown). */
export async function remoteOffline() {
  const uid = boundUserId();
  if (uid) await db().from('user_preferences').update({ runtime_seen_at: null }).eq('user_id', uid).then(() => {}, () => {});
}
