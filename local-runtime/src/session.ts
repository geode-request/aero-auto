// The runtime acts on behalf of exactly one signed-in user. The browser hands it a
// Supabase session once ("pairing"); the runtime keeps its own refreshed copy so the
// scheduler and workflow engine keep working (with RLS) when the browser is closed.
// No service-role key is ever needed.
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from './config.js';

const sessionFile = path.join(config.dataDir, 'session.json');

interface Stored { user_id: string; email?: string; refresh_token: string }

let client: SupabaseClient | null = null;
let userId: string | null = null;
let userEmail: string | undefined;

function save(s: Stored) {
  fs.writeFileSync(sessionFile, JSON.stringify(s), { mode: 0o600 });
}

function makeClient(): SupabaseClient {
  const c = createClient(config.supabaseUrl, config.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: true },
  });
  c.auth.onAuthStateChange((event, session) => {
    if (session && (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')) {
      save({ user_id: session.user.id, email: session.user.email, refresh_token: session.refresh_token });
    }
  });
  return c;
}

export async function restoreSession(): Promise<void> {
  if (!fs.existsSync(sessionFile) || !config.supabaseUrl) return;
  try {
    const stored = JSON.parse(fs.readFileSync(sessionFile, 'utf8')) as Stored;
    const c = makeClient();
    const { data, error } = await c.auth.refreshSession({ refresh_token: stored.refresh_token });
    if (error || !data.session) throw error ?? new Error('no session');
    client = c;
    userId = data.session.user.id;
    userEmail = data.session.user.email;
    console.log(`[session] restored runtime session for ${userEmail}`);
  } catch (e) {
    console.warn('[session] stored session could not be restored; pair again from the app:', (e as Error).message);
  }
}

/**
 * Pair by signing the runtime in with the user's own password. This creates a separate
 * Supabase session (its own refresh-token chain), so the runtime and the browser never
 * share - and invalidate - each other's tokens. The password is used once and not stored.
 */
export async function bindWithPassword(email: string, password: string, expectedUid: string): Promise<string> {
  if (userId && userId !== expectedUid) {
    throw new Error('This runtime is paired with a different account. Unpair it first.');
  }
  const c = makeClient();
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(error?.message === 'Invalid login credentials' ? 'Wrong password' : (error?.message ?? 'Sign-in failed'));
  if (data.session.user.id !== expectedUid) {
    await c.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error('Signed-in account does not match');
  }
  if (client) await client.auth.signOut({ scope: 'local' }).catch(() => {});
  client = c;
  userId = data.session.user.id;
  userEmail = data.session.user.email;
  save({ user_id: userId, email: userEmail, refresh_token: data.session.refresh_token });
  return userId;
}

/** Sign the runtime's own session out and forget it. */
export async function unbindSession(): Promise<void> {
  if (client) await client.auth.signOut({ scope: 'local' }).catch(() => {});
  client = null; userId = null; userEmail = undefined;
  fs.rmSync(sessionFile, { force: true });
}

export function boundUserId(): string | null { return userId; }
export function boundEmail(): string | undefined { return userEmail; }

/** Supabase client authenticated as the paired user (RLS applies). */
export function db(): SupabaseClient {
  if (!client) throw new Error('Runtime is not paired with an account yet');
  return client;
}

/** Verify a browser access token and return its user. */
export async function verifyAccessToken(token: string): Promise<{ id: string; email: string }> {
  const c = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } });
  const { data, error } = await c.auth.getUser(token);
  if (error || !data.user) throw new Error('Invalid or expired Supabase session');
  return { id: data.user.id, email: data.user.email ?? '' };
}
