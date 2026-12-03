// Persistent scheduler. All state lives in the schedules table, so schedules survive
// restarts: on each tick the runtime claims due rows, advances next_run_at, and dispatches.
import { CronExpressionParser } from 'cron-parser';
import { db, boundUserId } from './session.js';
import { startRun } from './workflows.js';
import { startAgentTask } from './agents.js';
import { logActivity } from './activity.js';
import { isHalted } from './control.js';

export interface ScheduleRow {
  id: string; name: string; kind: 'once' | 'cron' | 'interval'; cron: string | null; run_at: string | null;
  interval_seconds: number | null; timezone: string; target_type: 'workflow' | 'agent'; target_id: string;
  payload: Record<string, unknown>; enabled: boolean; next_run_at: string | null; run_count: number;
}

export function computeNext(s: Pick<ScheduleRow, 'kind' | 'cron' | 'run_at' | 'interval_seconds' | 'timezone'>, from = new Date()): Date | null {
  if (s.kind === 'once') return s.run_at ? new Date(s.run_at) : null;
  if (s.kind === 'interval') return new Date(from.getTime() + (s.interval_seconds ?? 3600) * 1000);
  const it = CronExpressionParser.parse(s.cron!, { currentDate: from, tz: s.timezone || 'UTC' });
  return it.next().toDate();
}

export function upcoming(s: ScheduleRow, count = 5): string[] {
  if (s.kind === 'once') return s.run_at ? [s.run_at] : [];
  const out: string[] = [];
  let from = new Date();
  for (let i = 0; i < count; i++) {
    const n = computeNext(s, from);
    if (!n) break;
    out.push(n.toISOString());
    from = n;
  }
  return out;
}

async function dispatch(s: ScheduleRow) {
  if (s.target_type === 'workflow') return startRun(s.target_id, { ...s.payload, schedule_id: s.id }, 'schedule');
  const prompt = String(s.payload.prompt ?? `Scheduled task: ${s.name}`);
  return startAgentTask(s.target_id, { prompt, projectId: (s.payload.project_id as string) ?? null });
}

export async function runScheduleNow(id: string) {
  const { data } = await db().from('schedules').select('*').eq('id', id).single();
  if (!data) throw new Error('Schedule not found');
  return dispatch(data as ScheduleRow);
}

let ticking = false;
async function tick() {
  if (ticking || isHalted() || !boundUserId()) return;
  ticking = true;
  try {
    // initialize schedules that have no next_run_at yet
    const { data: fresh } = await db().from('schedules').select('*').eq('enabled', true).is('next_run_at', null);
    for (const s of (fresh ?? []) as ScheduleRow[]) {
      try {
        const next = computeNext(s);
        await db().from('schedules').update({ next_run_at: next?.toISOString() ?? null, last_error: null }).eq('id', s.id);
      } catch (e) {
        await db().from('schedules').update({ enabled: false, last_error: `Invalid schedule: ${(e as Error).message}` }).eq('id', s.id);
      }
    }
    const now = new Date();
    const { data: due } = await db().from('schedules').select('*').eq('enabled', true).lte('next_run_at', now.toISOString());
    for (const s of (due ?? []) as ScheduleRow[]) {
      // claim: advance next_run_at first (optimistic on the previous value) so a crash never double-fires
      const next = s.kind === 'once' ? null : computeNext(s, now);
      const { data: claimed } = await db().from('schedules').update({
        next_run_at: next?.toISOString() ?? null, enabled: s.kind !== 'once', last_run_at: now.toISOString(), run_count: s.run_count + 1,
      }).eq('id', s.id).eq('next_run_at', s.next_run_at!).select('id');
      if (!claimed?.length) continue;
      try {
        const ref = await dispatch(s);
        await db().from('schedules').update({ last_status: 'dispatched', last_error: null }).eq('id', s.id);
        await logActivity('schedule', 'fired', `Schedule "${s.name}" fired`, { schedule_id: s.id, ref });
      } catch (e) {
        await db().from('schedules').update({ last_status: 'failed', last_error: (e as Error).message }).eq('id', s.id);
        await logActivity('schedule', 'failed', `Schedule "${s.name}": ${(e as Error).message}`, { schedule_id: s.id }, 'error');
      }
    }
  } catch (e) {
    console.error('[scheduler]', (e as Error).message);
  } finally {
    ticking = false;
  }
}

let timer: NodeJS.Timeout | null = null;
export function startScheduler() {
  timer ??= setInterval(tick, 15_000);
  void tick();
}
