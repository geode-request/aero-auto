import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aero-pair-'));
process.env.AERO_DATA_DIR = path.join(tmp, 'data');
process.env.AERO_WORKSPACE_ROOTS = tmp;
process.env.AERO_RUNTIME_TOKEN = 'pair-test-token';

// Stand-in for Supabase: one user, starts unpaired.
const state = { bound: null as string | null };
const bindWithPassword = vi.fn(async (_email: string, password: string, uid: string) => {
  if (password !== 'right') throw new Error('Wrong password');
  state.bound = uid; return uid;
});
vi.mock('../local-runtime/src/session', () => ({
  verifyAccessToken: vi.fn(async (t: string) => { if (t !== 'jwt-u1') throw new Error('Invalid or expired Supabase session'); return { id: 'u1', email: 'u1@example.test' }; }),
  bindWithPassword,
  unbindSession: vi.fn(async () => { state.bound = null; }),
  boundUserId: () => state.bound,
  boundEmail: () => (state.bound ? 'u1@example.test' : undefined),
  restoreSession: vi.fn(),
  db: () => { throw new Error('db not available in tests'); },
}));

let server: Server; let base = '';
beforeAll(async () => {
  const { app } = await import('../local-runtime/src/server');
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server?.close());

const call = (p: string, body?: unknown) => fetch(`${base}${p}`, {
  method: body ? 'POST' : 'GET',
  headers: { 'content-type': 'application/json', 'x-aero-runtime-token': 'pair-test-token', authorization: 'Bearer jwt-u1' },
  body: body ? JSON.stringify(body) : undefined,
});

describe('runtime pairing', () => {
  it('refuses normal routes before pairing', async () => {
    const r = await call('/api/status');
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe('NOT_PAIRED');
  });
  it('lets the bind route through while unpaired and rejects a wrong password', async () => {
    const r = await call('/api/session/bind', { password: 'nope' });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe('Wrong password');
  });
  it('pairs with the signed-in user\'s email and password', async () => {
    const r = await call('/api/session/bind', { password: 'right' });
    expect(r.status).toBe(200);
    expect(bindWithPassword).toHaveBeenLastCalledWith('u1@example.test', 'right', 'u1');
    expect((await call('/api/health').then((x) => x.json())).paired).toBe(true);
  });
  it('unpairs', async () => {
    expect((await call('/api/session/unpair', {})).status).toBe(200);
    expect(state.bound).toBeNull();
  });
});
