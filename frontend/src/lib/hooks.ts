import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { health, rt } from './runtime';

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return { session, loading };
}

type Filter = [column: string, op: 'eq' | 'neq' | 'in' | 'is' | 'gte', value: unknown];

export interface TableQuery {
  select?: string;
  order?: [string, boolean?]; // column, ascending
  filters?: Filter[];
  limit?: number;
  realtime?: boolean;
  enabled?: boolean;
}

/** Query a table and keep it fresh with Supabase Realtime. */
export function useTable<T = Record<string, unknown>>(table: string, q: TableQuery = {}) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (q.enabled === false) { setLoading(false); return; }
    let query = supabase.from(table).select(q.select ?? '*');
    for (const [col, op, val] of q.filters ?? []) {
      if (op === 'in') query = query.in(col, val as unknown[]);
      else if (op === 'is') query = query.is(col, val as null);
      else query = query[op](col, val as string);
    }
    if (q.order) query = query.order(q.order[0], { ascending: q.order[1] ?? false });
    if (q.limit) query = query.limit(q.limit);
    const { data, error } = await query;
    if (error) setError(error.message); else { setRows((data ?? []) as T[]); setError(null); }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, key]);

  useEffect(() => {
    setLoading(true);
    void load();
    if (q.realtime === false || q.enabled === false) return;
    const channel = supabase.channel(`rt:${table}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void load(), 250);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  return { rows, loading, error, reload: load, setRows };
}

export function useCount(table: string, filters: Filter[] = [], realtime = true) {
  const [count, setCount] = useState<number | null>(null);
  const key = JSON.stringify(filters);
  const load = useCallback(async () => {
    let q = supabase.from(table).select('id', { count: 'exact', head: true });
    for (const [col, op, val] of filters) {
      if (op === 'in') q = q.in(col, val as unknown[]); else if (op === 'is') q = q.is(col, val as null); else q = q[op](col, val as string);
    }
    const { count } = await q;
    setCount(count ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, key]);
  useEffect(() => {
    void load();
    if (!realtime) return;
    const ch = supabase.channel(`cnt:${table}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, () => void load()).subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [load, table, realtime]);
  return count;
}

export interface RuntimeStatus {
  online: boolean;
  paired: boolean;
  halted: boolean;
  version?: string;
  details?: {
    anthropic_configured: boolean; claude_code: string | null; workspace_roots: string[];
    mcp_connected: string[]; active_operations: { id: string; label: string }[]; paired_email?: string; platform: string;
    mcp_bridge?: { command: string; args: string[]; env?: Record<string, string>; token_file: string };
    remote_control?: boolean;
    desktop_sync?: boolean;
  };
  authError?: string;
  /** How this device reaches the PC: directly (same computer), via Supabase (remote), or not at all. */
  mode: 'direct' | 'remote' | 'none';
  /** PC heartbeat as seen through Supabase (used when not reachable directly). */
  pc?: { online: boolean; remote: boolean; seenAt: string | null };
}

let shared: RuntimeStatus = { online: false, paired: false, halted: false, mode: 'none' };
const listeners = new Set<(s: RuntimeStatus) => void>();
let polling = false;

async function poll() {
  const h = await health();
  let next: RuntimeStatus = { online: Boolean(h), paired: Boolean(h?.paired), halted: Boolean(h?.halted), version: h?.version, mode: 'none' };
  if (h) {
    try { next.details = await rt('/api/status'); next.mode = 'direct'; }
    catch (e) { next = { ...next, authError: (e as Error).message }; }
  }
  if (next.mode !== 'direct') {
    // Not on the PC itself (e.g. a phone): read the PC's heartbeat from Supabase.
    const { data } = await supabase.from('user_preferences').select('runtime_seen_at, runtime_remote').maybeSingle();
    if (data) {
      const seenAt = data.runtime_seen_at as string | null;
      next.pc = { online: Boolean(seenAt && Date.now() - new Date(seenAt).getTime() < 60_000), remote: Boolean(data.runtime_remote), seenAt };
      if (next.pc.remote) next.mode = 'remote';
    }
  }
  shared = next;
  listeners.forEach((l) => l(shared));
}

export function refreshRuntime() { return poll(); }

export function useRuntime() {
  const [s, setS] = useState(shared);
  useEffect(() => {
    listeners.add(setS);
    if (!polling) { polling = true; void poll(); setInterval(poll, 5000); }
    return () => { listeners.delete(setS); };
  }, []);
  return s;
}
