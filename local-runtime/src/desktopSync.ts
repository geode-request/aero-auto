// Desktop session sync: mirrors Claude Code sessions on this PC (Claude Desktop's Code tab,
// the `claude` CLI) into Aero conversations, so they can be read - and continued - from the
// website or a phone. Claude Code stores each session as a JSONL transcript in
// ~/.claude/projects/<folder>/<session-id>.jsonl; we follow those files by byte offset.
//
// Off unless AERO_SYNC_CLAUDE_SESSIONS=on. Transcripts can contain anything you showed
// Claude, and they are copied into your Supabase project (your rows only, under RLS).
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db, boundUserId } from './session.js';
import { isHalted } from './control.js';
import { logActivity } from './activity.js';

const STATE_FILE = path.join(config.dataDir, 'desktop-sync.json');
const MAX_SESSIONS = 25; // most recently active
const MAX_AGE_MS = 14 * 24 * 3600_000;
const FIRST_IMPORT_MESSAGES = 80; // older history stays on the PC
const TOOL_OUTPUT_CHARS = 2000;

type Block = Record<string, unknown>;
interface Group { externalId: string; createdAt: string; blocks: Block[] }
interface FileState { file: string; offset: number; conversationId: string; title?: string; group: Group | null }
type State = Record<string, FileState>;

let state: State = {};
try { state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { /* first run */ }
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state));
const busy = new Set<string>();

// ---- transcript parsing --------------------------------------------------------------
interface Line {
  type?: string; uuid?: string; timestamp?: string; cwd?: string; sessionId?: string; isSidechain?: boolean; isMeta?: boolean;
  isCompactSummary?: boolean; customTitle?: string; message?: { role?: string; content?: unknown };
}

/** Text the user actually typed: drops injected system reminders and command wrappers. */
export function userText(content: unknown): string {
  const raw = typeof content === 'string' ? content
    : Array.isArray(content) ? (content as Block[]).map((b) => (b.type === 'text' ? String(b.text ?? '') : b.type === 'image' ? '[image]' : '')).join('\n')
      : '';
  const cleaned = raw
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<(local-command-stdout|local-command-stderr|command-message|command-args)>[\s\S]*?<\/\1>/g, '')
    .replace(/<command-name>([\s\S]*?)<\/command-name>/g, '$1')
    .trim();
  // Whole messages injected by the app (task notifications, hook output...) aren't the user's words.
  if (/^<([a-z][a-z0-9-]*)>[\s\S]*<\/\1>$/.test(cleaned)) return '';
  return cleaned;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}… [truncated]` : s);
function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return (content as Block[]).map((b) => (b.type === 'text' ? String(b.text ?? '') : `[${String(b.type)}]`)).join('\n');
  return JSON.stringify(content ?? '');
}

/** Output of parsing a run of transcript lines. */
interface Parsed {
  messages: { external_id: string; role: 'user' | 'assistant'; content: Block[]; text: string; created_at: string }[];
  title?: string; firstPrompt?: string; cwd?: string;
}

/**
 * Turns transcript lines into Aero messages, one line at a time. Claude Code writes each
 * assistant content block as its own line and tool results as user lines; consecutive
 * assistant output (with its tool calls and results) becomes one Aero message, keyed by its
 * first line's uuid. `keep` bounds memory for huge transcripts (only the newest are kept).
 */
export function createParser(open: Group | null, keep = Infinity) {
  const parsed: Parsed = { messages: [] };
  let group = open;
  const push = (m: Parsed['messages'][number]) => { parsed.messages.push(m); if (parsed.messages.length > keep) parsed.messages.shift(); };
  const groupMessage = (g: Group) => ({
    external_id: g.externalId, role: 'assistant' as const, content: g.blocks, created_at: g.createdAt,
    text: g.blocks.filter((b) => b.type === 'text').map((b) => String(b.text)).join('\n').trim(),
  });
  const feed = (d: Line) => {
    if (d.cwd && !parsed.cwd) parsed.cwd = d.cwd;
    if (d.type === 'custom-title' && d.customTitle) { parsed.title = d.customTitle; return; }
    if (d.isSidechain || d.isMeta || d.isCompactSummary || !d.message || !d.uuid) return;
    const ts = d.timestamp ?? new Date().toISOString();
    if (d.type === 'assistant' && Array.isArray(d.message.content)) {
      for (const b of d.message.content as Block[]) {
        if (b.type !== 'text' && b.type !== 'tool_use') continue;
        if (b.type === 'text' && !String(b.text ?? '').trim()) continue;
        group ??= { externalId: d.uuid, createdAt: ts, blocks: [] };
        if (b.type === 'text') group.blocks.push({ type: 'text', text: clip(String(b.text), 20000) });
        else {
          const input = JSON.stringify(b.input ?? {}).length > 4000 ? { preview: clip(JSON.stringify(b.input), 4000) } : b.input;
          group.blocks.push({ type: 'cc_tool', id: b.id, name: String(b.name).replace(/^mcp__(.+?)__/, '$1.'), input });
        }
      }
    } else if (d.type === 'user') {
      const content = d.message.content;
      const results = Array.isArray(content) ? (content as Block[]).filter((b) => b.type === 'tool_result') : [];
      if (results.length) {
        for (const r of results) {
          const t = group?.blocks.find((b) => b.type === 'cc_tool' && b.id === r.tool_use_id);
          if (t) { t.output = clip(resultText(r.content), TOOL_OUTPUT_CHARS); t.is_error = Boolean(r.is_error); }
        }
        return;
      }
      const text = userText(content);
      if (!text) return;
      if (group?.blocks.length) push(groupMessage(group));
      group = null;
      parsed.firstPrompt ??= text;
      push({ external_id: d.uuid, role: 'user', content: [{ type: 'text', text: clip(text, 20000) }], text: clip(text, 20000), created_at: ts });
    }
  };
  /** The open group is written too (it may still grow); later reads update the same row. */
  const finish = () => {
    if (group?.blocks.length) push(groupMessage(group));
    return { parsed, group };
  };
  return { feed, finish };
}

/** Read complete lines from `offset` (a partial last line waits for the next read). */
export async function readFrom(file: string, offset: number, onLine: (d: Line) => void): Promise<number> {
  const size = fs.statSync(file).size;
  if (size < offset) offset = 0; // file was rewritten
  if (size === offset) return offset;
  let pos = offset;
  let rest = Buffer.alloc(0);
  for await (const chunk of fs.createReadStream(file, { start: offset, end: size - 1 })) {
    let buf = rest.length ? Buffer.concat([rest, chunk as Buffer]) : (chunk as Buffer);
    let nl: number;
    while ((nl = buf.indexOf(10)) >= 0) {
      const line = buf.subarray(0, nl).toString('utf8').trim();
      pos += nl + 1;
      buf = buf.subarray(nl + 1);
      // Skip the bulky line types we don't use (API request logs etc.) without parsing them.
      if (!line || !(line.includes('"type":"user"') || line.includes('"type":"assistant"') || line.includes('"type":"custom-title"'))) continue;
      try { onLine(JSON.parse(line) as Line); } catch { /* skip */ }
    }
    rest = Buffer.from(buf);
  }
  return pos;
}

// ---- writing to Supabase ----------------------------------------------------------------
async function upsertMessages(conversationId: string, msgs: Parsed['messages']) {
  for (let i = 0; i < msgs.length; i += 50) {
    const rows = msgs.slice(i, i + 50).map((m) => ({ ...m, conversation_id: conversationId, model: m.role === 'assistant' ? 'claude-code' : null }));
    const { error } = await db().from('messages').upsert(rows, { onConflict: 'conversation_id,external_id' });
    if (error) throw new Error(error.message);
  }
}

async function syncFile(sessionId: string, file: string, mtime: Date) {
  if (busy.has(sessionId)) return;
  busy.add(sessionId);
  try {
    let st = state[sessionId];
    if (st) {
      // Conversation deleted on the site: stop following this session.
      const { data } = await db().from('conversations').select('id').eq('id', st.conversationId).maybeSingle();
      if (!data) { st.offset = fs.statSync(file).size; st.group = null; st.conversationId = ''; save(); return; }
    }
    if (st && !st.conversationId) return; // unfollowed
    const parser = createParser(st?.group ?? null, st ? Infinity : FIRST_IMPORT_MESSAGES);
    const offset = await readFrom(file, st?.offset ?? 0, parser.feed);
    const { parsed, group } = parser.finish();
    if (st && offset === st.offset) return;
    if (!st) {
      if (!parsed.messages.length) return; // nothing to show yet
      const title = (parsed.title ?? parsed.firstPrompt ?? 'Claude Code session').slice(0, 80);
      const { data, error } = await db().from('conversations').insert({
        title, engine: 'claude_code', source: 'desktop', claude_session_id: sessionId, claude_cwd: parsed.cwd ?? null,
        model: 'claude-code', updated_at: mtime.toISOString(),
      }).select('id').single();
      if (error) throw new Error(error.message);
      st = { file, offset: 0, conversationId: data.id, title, group: null };
      state[sessionId] = st;
      await logActivity('chat', 'desktop_session_synced', `Synced Claude Code session "${title}" from this PC`, { session_id: sessionId });
    }
    await upsertMessages(st.conversationId, parsed.messages);
    const patch: Record<string, unknown> = {};
    if (parsed.messages.length) patch.updated_at = new Date().toISOString();
    if (parsed.title && parsed.title !== st.title) { patch.title = parsed.title.slice(0, 80); st.title = parsed.title; }
    if (Object.keys(patch).length) await db().from('conversations').update(patch).eq('id', st.conversationId);
    st.offset = offset;
    st.group = group;
    save();
  } finally { busy.delete(sessionId); }
}

function sessionFiles(): { id: string; file: string; mtime: Date }[] {
  const out: { id: string; file: string; mtime: Date }[] = [];
  let dirs: string[];
  try { dirs = fs.readdirSync(config.claudeProjectsDir); } catch { return out; }
  const cutoff = Date.now() - MAX_AGE_MS;
  for (const d of dirs) {
    const dir = path.join(config.claudeProjectsDir, d);
    let names: string[];
    try { names = fs.readdirSync(dir).filter((n) => /^[0-9a-f-]{36}\.jsonl$/i.test(n)); } catch { continue; }
    for (const n of names) {
      const file = path.join(dir, n);
      try { const m = fs.statSync(file).mtime; if (m.getTime() >= cutoff) out.push({ id: n.slice(0, 36), file, mtime: m }); } catch { /* gone */ }
    }
  }
  return out.sort((a, b) => b.mtime.getTime() - a.mtime.getTime()).slice(0, MAX_SESSIONS);
}

async function tick() {
  if (!config.syncClaudeSessions || isHalted() || !boundUserId()) return;
  const files = sessionFiles();
  const fresh = files.filter((f) => !state[f.id]);
  // Sessions Aero itself started are already conversations; don't mirror them twice.
  const own = new Set<string>();
  if (fresh.length) {
    const { data } = await db().from('conversations').select('claude_session_id').eq('source', 'aero').in('claude_session_id', fresh.map((f) => f.id));
    for (const r of data ?? []) own.add(r.claude_session_id as string);
  }
  for (const f of files) {
    if (own.has(f.id)) continue;
    const st = state[f.id];
    if (st && st.offset === fs.statSync(f.file).size) continue;
    try { await syncFile(f.id, f.file, f.mtime); }
    catch (e) { console.warn(`[desktop-sync] ${f.id}: ${(e as Error).message}`); }
  }
}

/** Bring a synced session fully up to date (before Aero continues it). */
export async function syncSessionNow(sessionId: string) {
  const st = state[sessionId];
  if (!st || !fs.existsSync(st.file)) return;
  await syncFile(sessionId, st.file, fs.statSync(st.file).mtime);
}

/**
 * After Aero continued a synced session itself (and saved both messages), skip the lines
 * that run appended to the transcript so they aren't imported a second time.
 */
export function skipAppended(sessionId: string) {
  const st = state[sessionId];
  if (!st || !fs.existsSync(st.file)) return;
  st.offset = fs.statSync(st.file).size;
  st.group = null;
  save();
}

export function isSynced(sessionId: string) { return Boolean(state[sessionId]?.conversationId); }

let timer: NodeJS.Timeout | null = null;
export function startDesktopSync() {
  if (!config.syncClaudeSessions) return;
  console.log(`  Claude Code session sync: ON (${config.claudeProjectsDir})`);
  void tick().catch(() => {});
  timer ??= setInterval(() => { void tick().catch(() => {}); }, 10_000);
}
