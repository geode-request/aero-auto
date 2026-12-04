// Cancellation registry, emergency stop and approval checkpoints.
import { db } from './session.js';
import { logActivity } from './activity.js';

const controllers = new Map<string, { controller: AbortController; label: string }>();
const stopHooks: Array<() => void | Promise<void>> = [];
let halted = false;

export function track(id: string, label: string, parent?: AbortSignal): AbortController {
  if (halted) throw new Error('Emergency stop is active. Resume operations in the app first.');
  const controller = new AbortController();
  if (parent) {
    if (parent.aborted) controller.abort(parent.reason);
    else parent.addEventListener('abort', () => controller.abort(parent.reason), { once: true });
  }
  controllers.set(id, { controller, label });
  controller.signal.addEventListener('abort', () => controllers.delete(id), { once: true });
  return controller;
}

export function untrack(id: string) { controllers.delete(id); }

export function cancel(id: string, reason = 'Cancelled by user'): boolean {
  const c = controllers.get(id);
  if (!c) return false;
  c.controller.abort(new Error(reason));
  controllers.delete(id);
  return true;
}

export function activeOperations() {
  return [...controllers.entries()].map(([id, v]) => ({ id, label: v.label }));
}

export function onEmergencyStop(fn: () => void | Promise<void>) { stopHooks.push(fn); }
export function isHalted() { return halted; }

export async function emergencyStop() {
  halted = true;
  const n = controllers.size;
  for (const [, c] of controllers) c.controller.abort(new Error('Emergency stop'));
  controllers.clear();
  for (const fn of stopHooks) { try { await fn(); } catch { /* keep stopping */ } }
  await logActivity('system', 'emergency_stop', `Emergency stop: aborted ${n} operation(s)`, { aborted: n }, 'warn');
  return n;
}

export async function resumeOperations() {
  halted = false;
  await logActivity('system', 'resume', 'Operations resumed after emergency stop');
}

export function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error('Aborted');
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(signal.reason); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export type ApprovalKind = 'tool_call' | 'terminal' | 'file_write' | 'file_delete' | 'workflow_node' | 'delegation' | 'claude_code';

/**
 * Create an approval record and wait until the user decides in the app.
 * Never auto-approves. Resolves true on approval, false on rejection/expiry.
 */
export async function requestApproval(
  kind: ApprovalKind, title: string, detail: Record<string, unknown>, signal: AbortSignal,
  source?: { type: string; id: string }, onCreated?: (id: string) => void,
): Promise<boolean> {
  const { data, error } = await db().from('approvals').insert({
    kind, title, detail, source_type: source?.type, source_id: source?.id,
  }).select('id, expires_at').single();
  if (error) throw new Error(`Could not create approval: ${error.message}`);
  onCreated?.(data.id);
  await logActivity('approval', 'requested', title, { approval_id: data.id, kind, ...source });
  const expires = new Date(data.expires_at).getTime();
  try {
    while (Date.now() < expires) {
      await sleep(1500, signal);
      const { data: row } = await db().from('approvals').select('status').eq('id', data.id).single();
      if (row?.status === 'approved') return true;
      if (row?.status === 'rejected' || row?.status === 'expired') return false;
    }
    await db().from('approvals').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('id', data.id);
    return false;
  } catch (e) {
    await db().from('approvals').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('id', data.id).eq('status', 'pending');
    throw e;
  }
}

/** Simple fixed-window rate limiter keyed by bucket name. */
const windows = new Map<string, { start: number; count: number }>();
export function rateLimit(bucket: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const w = windows.get(bucket);
  if (!w || now - w.start > windowMs) { windows.set(bucket, { start: now, count: 1 }); return true; }
  w.count++;
  return w.count <= max;
}
