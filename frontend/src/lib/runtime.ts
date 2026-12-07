// Client for the local runtime (127.0.0.1). Every call carries the pairing token and
// the user's Supabase access token; the runtime verifies both.
import { RUNTIME_DEFAULT_URL, RUNTIME_TOKEN_HEADER } from '@aero/shared';
import { supabase } from './supabase';
import { desktop } from './desktop';

const LS_URL = 'aero.runtimeUrl';
const LS_TOKEN = 'aero.runtimeToken';

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

export const runtimeConfig = {
  get url() { return desktop?.runtimeUrl || safeGet(LS_URL) || (import.meta.env.VITE_RUNTIME_URL as string) || RUNTIME_DEFAULT_URL; },
  set url(v: string) { safeSet(LS_URL, v.replace(/\/$/, '')); },
  get token() { return desktop?.runtimeToken ?? safeGet(LS_TOKEN) ?? ''; },
  set token(v: string) { safeSet(LS_TOKEN, v.trim()); },
};

const OFFLINE_MESSAGE = desktop
  ? 'The Aero engine on this PC is not running. Right-click the Aero icon by the clock and choose "Restart Aero engine".'
  : 'Aero is not running on your PC. Open the Aero Auto app, or start it with "npm run dev:runtime".';

export class RuntimeError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

async function headers(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    [RUNTIME_TOKEN_HEADER]: runtimeConfig.token,
    Authorization: `Bearer ${data.session?.access_token ?? ''}`,
  };
}

export async function rt<T = unknown>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${runtimeConfig.url}${path}`, {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers: await headers(),
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  } catch {
    throw new RuntimeError(OFFLINE_MESSAGE, 0, 'OFFLINE');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new RuntimeError(json.error ?? res.statusText, res.status, json.code);
  return json as T;
}

export async function health(): Promise<{ ok: boolean; paired: boolean; halted: boolean; version: string } | null> {
  try {
    const res = await fetch(`${runtimeConfig.url}/api/health`, { signal: AbortSignal.timeout(2500) });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

/** POST and consume a Server-Sent Events stream. */
export async function rtStream<E = Record<string, unknown>>(path: string, body: unknown, onEvent: (e: E) => void, signal?: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(`${runtimeConfig.url}${path}`, { method: 'POST', headers: await headers(), body: JSON.stringify(body), signal });
  } catch (e) {
    if (signal?.aborted) return;
    throw new RuntimeError(OFFLINE_MESSAGE, 0, 'OFFLINE');
  }
  if (!res.ok || !res.body) {
    const json = await res.json().catch(() => ({}));
    throw new RuntimeError(json.error ?? res.statusText, res.status, json.code);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of chunk.split('\n')) {
          if (line.startsWith('data: ')) {
            try { onEvent(JSON.parse(line.slice(6)) as E); } catch { /* malformed */ }
          }
        }
      }
    }
  } catch (e) {
    if (!signal?.aborted) throw e;
  }
}

/**
 * Pair the runtime with this account. The runtime signs in with the password itself, so it
 * gets its own Supabase session instead of sharing (and invalidating) the browser's.
 */
export async function pairRuntime(password: string) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error('Sign in first');
  return rt('/api/session/bind', { body: { password } });
}

/**
 * Inside the Windows app: connect its built-in engine to the account that just signed in, using
 * the password the user typed a moment ago (sent once to the engine on 127.0.0.1, never stored).
 */
export async function autoPairDesktop(password: string) {
  if (!desktop) return;
  const h = await health();
  if (!h || h.paired) return;
  await pairRuntime(password);
}

export async function unpairRuntime() {
  return rt('/api/session/unpair', { body: {} });
}
