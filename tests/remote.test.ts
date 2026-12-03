import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aero-remote-'));
process.env.AERO_DATA_DIR = path.join(tmp, 'data');
process.env.AERO_WORKSPACE_ROOTS = tmp;
process.env.AERO_REMOTE_CONTROL = 'on';

// Minimal in-memory stand-in for the Supabase query builder (tasks table only).
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = { tasks: [] };
function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null; let limit = Infinity;
  const q = {
    select: () => q,
    update: (p: Row) => { patch = p; return q; },
    insert: () => q,
    eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
    in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return q; },
    contains: (k: string, v: Row) => { filters.push((r) => Object.entries(v).every(([a, b]) => (r[k] as Row)?.[a] === b)); return q; },
    order: () => q,
    limit: (n: number) => { limit = n; return q; },
    then: (res: (v: { data: Row[]; error: null }) => unknown) => {
      const hit = (tables[table] ?? []).filter((r) => filters.every((f) => f(r))).slice(0, limit);
      if (patch) for (const r of hit) Object.assign(r, patch);
      return Promise.resolve({ data: hit.map((r) => ({ ...r })), error: null }).then(res);
    },
  };
  return q;
}
vi.mock('../local-runtime/src/session', () => ({ db: () => ({ from: query }), boundUserId: () => 'u1' }));
vi.mock('../local-runtime/src/activity', () => ({ logActivity: vi.fn(async () => {}) }));
const chatTurn = vi.fn();
vi.mock('../local-runtime/src/chat', () => ({ chatTurn }));

describe('remote control tick', () => {
  beforeEach(() => { tables.tasks = []; chatTurn.mockReset(); });

  it('claims pending remote chat tasks and runs them, ignoring local ones', async () => {
    tables.tasks.push(
      { id: 't1', kind: 'chat', status: 'pending', conversation_id: 'c1', input: { remote: true, model: 'm' } },
      { id: 't2', kind: 'chat', status: 'pending', conversation_id: 'c2', input: {} },
    );
    chatTurn.mockResolvedValue({ text: 'ok' });
    const { tick } = await import('../local-runtime/src/remote');
    await tick();
    expect(tables.tasks[0].status).toBe('running');
    expect(tables.tasks[1].status).toBe('pending');
    await vi.waitFor(() => expect(chatTurn).toHaveBeenCalledTimes(1));
    expect(chatTurn.mock.calls[0][0]).toMatchObject({ conversation_id: 'c1', taskId: 't1', model: 'm', saveUserMessage: false });
  });

  it('aborts a running task when the phone marks it cancelled', async () => {
    tables.tasks.push({ id: 't3', kind: 'chat', status: 'pending', conversation_id: 'c3', input: { remote: true } });
    let signal: AbortSignal | undefined;
    chatTurn.mockImplementation((o: { signal: AbortSignal }) => { signal = o.signal; return new Promise((_r, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))); });
    const { tick } = await import('../local-runtime/src/remote');
    await tick();
    await vi.waitFor(() => expect(signal).toBeDefined());
    tables.tasks[0].status = 'cancelled';
    await tick();
    expect(signal!.aborted).toBe(true);
  });
});
