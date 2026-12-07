import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowUp, Check, ChevronRight, Copy, Paperclip, Plus, Square, Trash2, Wrench, X, ShieldAlert, AlertTriangle, Loader2,
  MessageSquare, TerminalSquare, PanelLeft, SlidersHorizontal, FileText, FolderOpen, Monitor,
} from 'lucide-react';
import { toast } from 'sonner';
import { MODELS, EFFORTS, type StreamEvent } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { rtStream } from '@/lib/runtime';
import { useRuntime, useTable } from '@/lib/hooks';
import { cn, errMsg, timeAgo } from '@/lib/utils';
import { Button, Select, Switch, Badge, Note, Code } from '@/components/ui';
import { Markdown } from '@/components/Markdown';

type Engine = 'claude_code' | 'chat';
interface Conversation { id: string; title: string; model: string; agent_id: string | null; project_id: string | null; updated_at: string; engine: Engine; claude_cwd: string | null; source: 'aero' | 'desktop' }
interface Block { type: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown; is_error?: boolean; output?: string; source?: { media_type?: string } }
interface Msg { id: string; role: 'user' | 'assistant'; content: Block[]; text: string; model: string | null; created_at: string }
interface Agent { id: string; name: string; model: string }
interface PendingApproval { id: string; title: string; kind: string; detail: Record<string, unknown> }

interface ToolView { id: string; name: string; input: unknown; output?: string; is_error?: boolean }
interface LiveTurn { text: string; thinking: string; tools: ToolView[]; error?: string; usage?: { input_tokens: number; output_tokens: number }; turn: number; status?: string; startedAt: string }

interface Attachment { name: string; block: Record<string, unknown> }

const ENGINES: Record<Engine, { label: string; icon: typeof MessageSquare; blurb: string; examples: string[] }> = {
  chat: {
    label: 'Chat', icon: MessageSquare,
    blurb: 'A normal conversation with Claude. It can\'t touch your files or run anything.',
    examples: ['Explain how webhooks work, simply', 'Help me write a friendly reminder email', 'Give me 5 ideas for automations to set up', 'Compare SQLite and Postgres for a small app'],
  },
  claude_code: {
    label: 'Claude Code', icon: TerminalSquare,
    blurb: 'A Claude Code session on your PC. It can read your workspace and asks you before it edits a file or runs a command.',
    examples: ['List the files in my workspace and what they do', 'Write a Python script that renames photos by date', 'Make a workflow that pings a URL every hour', 'Find and fix the bug in my latest script'],
  },
};

async function fileToBlock(file: File): Promise<Attachment> {
  const b64 = async () => {
    const buf = new Uint8Array(await file.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  };
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name} is larger than 20 MB`);
  if (/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return { name: file.name, block: { type: 'image', source: { type: 'base64', media_type: file.type, data: await b64() } } };
  if (file.type === 'application/pdf') return { name: file.name, block: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await b64() }, title: file.name } };
  const text = await file.text();
  return { name: file.name, block: { type: 'text', text: `<attachment name="${file.name}">\n${text}\n</attachment>` } };
}

async function decideApproval(id: string, status: 'approved' | 'rejected') {
  const { error } = await supabase.from('approvals').update({ status, decided_at: new Date().toISOString() }).eq('id', id).eq('status', 'pending');
  if (error) { toast.error(error.message); return; }
  await supabase.from('activity_log').insert({ category: 'approval', event: status, message: `${status === 'approved' ? 'Approved' : 'Rejected'} approval ${id}`, data: { approval_id: id } });
}

export default function CommandCenter() {
  const { id } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const runtime = useRuntime();
  const { rows: conversations, reload: reloadConvs } = useTable<Conversation>('conversations', { order: ['updated_at', false], limit: 100 });
  const { rows: agents } = useTable<Agent>('agents', { select: 'id, name, model', order: ['name', true] });
  const { rows: projects } = useTable<{ id: string; name: string }>('projects', { select: 'id, name', order: ['name', true] });
  const conv = conversations.find((c) => c.id === id);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [model, setModel] = useState<string>(MODELS[0].id);
  const [effort, setEffort] = useState('medium');
  const [agentId, setAgentId] = useState('');
  const [useTools, setUseTools] = useState(true);
  const [newEngine, setNewEngine] = useState<Engine>(() => { try { return (localStorage.getItem('aero.engine') as Engine) || 'claude_code'; } catch { return 'claude_code'; } });
  const mode: Engine = conv?.engine ?? newEngine;
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [busy, setBusy] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const apiKey = Boolean(runtime.details?.anthropic_configured);
  const desktop = conv?.source === 'desktop';
  const canAttach = mode === 'chat' && apiKey;

  const setMode = async (e: Engine) => {
    try { localStorage.setItem('aero.engine', e); } catch { /* ignore */ }
    setNewEngine(e);
    if (!conv || conv.engine === e) return;
    const { error } = await supabase.from('conversations').update({ engine: e }).eq('id', conv.id);
    if (error) toast.error(error.message);
    else { void reloadConvs(); toast.success(`Switched to ${ENGINES[e].label}`, { description: 'Earlier messages come along as context.' }); }
  };

  const loadMessages = async (cid: string) => {
    const { data } = await supabase.from('messages').select('*').eq('conversation_id', cid).order('created_at');
    setMessages((data ?? []) as Msg[]);
  };
  useEffect(() => { if (id) void loadMessages(id); else setMessages([]); setLive(null); setListOpen(false); }, [id]);
  useEffect(() => { if (conv) { setModel(conv.model); setAgentId(conv.agent_id ?? ''); } }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [messages, live]);
  // A prompt typed on the Dashboard: fill it in and pick its mode (not sent automatically).
  useEffect(() => {
    const st = location.state as { prompt?: string; engine?: Engine } | null;
    if (!st || id) return;
    if (st.engine) setNewEngine(st.engine);
    if (st.prompt) setInput(st.prompt);
    textarea.current?.focus();
    nav(location.pathname, { replace: true, state: null });
  }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps

  // Grow the composer with its content, up to a limit.
  useLayoutEffect(() => {
    const t = textarea.current; if (!t) return;
    t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 200)}px`;
  }, [input]);

  // Approvals raised during the current turn, so they can be answered right in the chat.
  const [pending, setPending] = useState<PendingApproval[]>([]);
  const turnStart = live?.startedAt;
  useEffect(() => {
    if (!busy || !turnStart) { setPending([]); return; }
    let stop = false;
    const check = async () => {
      const { data } = await supabase.from('approvals').select('id, title, kind, detail').eq('status', 'pending').gte('created_at', turnStart).order('created_at');
      if (!stop) setPending((data ?? []) as PendingApproval[]);
    };
    void check();
    const t = setInterval(check, 2000);
    return () => { stop = true; clearInterval(t); };
  }, [busy, turnStart]);

  // Sessions synced from Claude Desktop keep changing on the PC: refresh while one is open.
  useEffect(() => {
    if (!desktop || busy || !id) return;
    const t = setInterval(() => { void loadMessages(id); }, 5000);
    return () => clearInterval(t);
  }, [desktop, busy, id]);

  // tool results keyed by tool_use_id for rendering under each call
  const results = useMemo(() => {
    const m = new Map<string, Block>();
    for (const msg of messages) if (msg.role === 'user') for (const b of msg.content) if (b.type === 'tool_result' && b.tool_use_id) m.set(b.tool_use_id, b);
    return m;
  }, [messages]);

  const newConversation = async () => {
    const { data, error } = await supabase.from('conversations').insert({ model, agent_id: agentId || null, engine: newEngine }).select('id').single();
    if (error) { toast.error(error.message); return null; }
    await reloadConvs();
    nav(`/command/${data.id}`);
    return data.id as string;
  };

  const send = async () => {
    const text = input.trim();
    if ((!text && !attachments.length) || busy) return;
    let cid = id;
    if (!cid) { cid = (await newConversation()) ?? undefined; if (!cid) return; }
    const content = [...attachments.map((a) => a.block), ...(text ? [{ type: 'text', text }] : [])];
    setInput(''); setAttachments([]); setBusy(true);
    setMessages((m) => [...m, { id: `tmp-${Date.now()}`, role: 'user', content: content as unknown as Block[], text, model: null, created_at: new Date().toISOString() }]);
    const turn: LiveTurn = { text: '', thinking: '', tools: [], turn: 1, startedAt: new Date(Date.now() - 5000).toISOString() };
    setLive({ ...turn });
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      if (runtime.mode === 'remote') {
        await sendRemote(cid, content, text, turn, ctl.signal);
      } else {
        await rtStream<StreamEvent>('/api/chat', { conversation_id: cid, content, model, effort, use_tools: useTools, agent_id: agentId || undefined }, (e) => apply(turn, e), ctl.signal);
      }
    } catch (e) {
      turn.error = ctl.signal.aborted ? 'Stopped' : errMsg(e);
      setLive({ ...turn });
    } finally {
      setBusy(false);
      abort.current = null;
      if (cid) await loadMessages(cid);
      await reloadConvs();
      setLive((l) => (l?.error ? l : null));
    }
  };

  // Phone / other device: the request goes through Supabase and the PC's runtime picks it up.
  const sendRemote = async (cid: string, content: unknown[], text: string, turn: LiveTurn, signal: AbortSignal) => {
    const { error: mErr } = await supabase.from('messages').insert({ conversation_id: cid, role: 'user', content, text });
    if (mErr) throw new Error(mErr.message);
    const { data: task, error } = await supabase.from('tasks').insert({
      name: `Chat: ${text.slice(0, 80) || 'attachment'}`, kind: 'chat', status: 'pending', conversation_id: cid,
      agent_id: agentId || null, project_id: conv?.project_id ?? null,
      input: { remote: true, model, effort, agent_id: agentId || undefined, use_tools: useTools },
    }).select('id').single();
    if (error) throw new Error(error.message);
    const label: Record<string, string> = {
      pending: runtime.pc?.online ? 'Sent to your PC…' : 'Queued until your PC is back online…',
      running: mode === 'claude_code' ? 'Claude Code is working on your PC…' : 'Claude is thinking…',
      waiting_approval: 'Waiting for your approval…',
    };
    for (;;) {
      if (signal.aborted) {
        await supabase.from('tasks').update({ status: 'cancelled', error: 'Cancelled', finished_at: new Date().toISOString() }).eq('id', task.id).in('status', ['pending', 'running', 'waiting_approval']);
        turn.error = 'Stopped'; break;
      }
      const { data: t } = await supabase.from('tasks').select('status, error').eq('id', task.id).single();
      const st = t?.status ?? 'pending';
      if (st === 'completed') break;
      if (st === 'failed' || st === 'cancelled') { turn.error = t?.error || st; break; }
      turn.status = label[st] ?? st;
      setLive({ ...turn });
      await new Promise((r) => setTimeout(r, 2000));
    }
  };

  const apply = (turn: LiveTurn, e: StreamEvent) => {
    switch (e.type) {
      case 'text': turn.text += e.text; break;
      case 'thinking': turn.thinking += e.text; break;
      case 'turn': turn.turn = e.turn; if (e.turn > 1) turn.text += '\n\n'; break;
      case 'tool_call': turn.tools.push({ id: e.id, name: e.name.replace(/^mcp__aero__/, 'aero.'), input: e.input }); break;
      case 'tool_result': { const t = turn.tools.find((x) => x.id === e.id); if (t) { t.output = e.output; t.is_error = e.is_error; } break; }
      case 'usage': turn.usage = e; break;
      case 'error': turn.error = e.message; break;
    }
    setLive({ ...turn, tools: [...turn.tools] });
  };

  const stop = () => abort.current?.abort();
  const removeConversation = async (cid: string) => {
    if (!confirm('Delete this conversation and its messages?')) return;
    await supabase.from('conversations').delete().eq('id', cid);
    await reloadConvs();
    if (cid === id) nav('/command');
  };
  const onFiles = async (files: FileList | null) => {
    try { const list = await Promise.all([...(files ?? [])].map(fileToBlock)); setAttachments((a) => [...a, ...list]); }
    catch (e) { toast.error(errMsg(e)); }
  };

  const info = ENGINES[mode];
  const showIntro = messages.length === 0 && !live;

  const list = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border p-2.5">
        <span className="px-1 text-xs font-semibold">Conversations</span>
        <Button size="sm" variant="secondary" onClick={() => { nav('/command'); setListOpen(false); }}><Plus />New</Button>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5">
        {conversations.length === 0 && <div className="px-2 py-6 text-center text-xs text-muted">No conversations yet.</div>}
        {conversations.map((c) => {
          const Icon = c.source === 'desktop' ? Monitor : ENGINES[c.engine]?.icon ?? MessageSquare;
          return (
            <div key={c.id} onClick={() => nav(`/command/${c.id}`)}
              className={cn('group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-sunken', c.id === id && 'bg-sunken')}>
              <Icon className={cn('size-3.5 shrink-0', c.id === id ? 'text-accent' : 'text-subtle')} />
              <div className="min-w-0 flex-1"><div className="truncate">{c.title}</div><div className="text-[11px] text-subtle">{c.source === 'desktop' ? 'Claude Desktop · ' : ''}{timeAgo(c.updated_at)}</div></div>
              <button className="text-subtle opacity-60 hover:text-danger lg:opacity-0 lg:group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); void removeConversation(c.id); }} aria-label="Delete conversation"><Trash2 className="size-3.5" /></button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="flex h-full">
      {/* conversation list: a column on wide screens, a drawer on phones */}
      <div className="hidden w-64 shrink-0 border-r border-border bg-elev lg:block">{list}</div>
      {listOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setListOpen(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-border bg-elev" onClick={(e) => e.stopPropagation()}>{list}</div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-border bg-elev px-3 py-2">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={() => setListOpen(true)} aria-label="Conversations"><PanelLeft /></Button>
          <div className="min-w-0 flex-1 truncate text-[13px] font-medium">{conv?.title ?? 'New conversation'}</div>
          {runtime.mode === 'remote' && <Badge tone={runtime.pc?.online ? 'success' : 'warn'} dot className="max-sm:hidden">{runtime.pc?.online ? 'PC online' : 'PC offline'}</Badge>}
          {desktop
            ? <Badge className="gap-1.5"><Monitor className="size-3" /><span className="max-[400px]:hidden">Claude Desktop</span></Badge>
            : <ModeSwitch mode={mode} onChange={(e) => void setMode(e)} disabled={busy} />}
          <div className="relative">
            <Button variant="ghost" size="icon-sm" onClick={() => setSettingsOpen(!settingsOpen)} aria-label="Conversation settings" title="Model, agent and project"><SlidersHorizontal /></Button>
            {settingsOpen && (<>
              <div className="fixed inset-0 z-30" onClick={() => setSettingsOpen(false)} />
              <div className="absolute right-0 top-9 z-40 w-72 space-y-3 rounded-lg border border-border bg-elev p-3 shadow-xl animate-in">
                <Labeled label="Model"><Select value={model} onChange={(e) => setModel(e.target.value)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></Labeled>
                <Labeled label="Agent (custom instructions)"><Select value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">None</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Labeled>
                {conv && (
                  <Labeled label="Project">
                    <Select value={conv.project_id ?? ''} onChange={async (e) => { await supabase.from('conversations').update({ project_id: e.target.value || null }).eq('id', conv.id); void reloadConvs(); }}>
                      <option value="">None</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </Select>
                  </Labeled>
                )}
                {mode === 'chat' && apiKey && (<>
                  <Labeled label="Effort"><Select value={effort} onChange={(e) => setEffort(e.target.value)}>{EFFORTS.map((x) => <option key={x} value={x}>{x}</option>)}</Select></Labeled>
                  <label className="flex items-center justify-between text-xs text-muted">Workspace and MCP tools<Switch checked={useTools} onCheckedChange={setUseTools} /></label>
                </>)}
                {mode === 'claude_code' && conv?.claude_cwd && <div className="flex items-center gap-1.5 text-[11px] text-subtle"><FolderOpen className="size-3.5 shrink-0" /><span className="truncate" title={conv.claude_cwd}>{conv.claude_cwd}</span></div>}
              </div>
            </>)}
          </div>
        </div>

        <div ref={scroller} className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-6">
            {runtime.mode === 'none' && <Note className="mb-4">Your PC isn't connected. Conversations are saved, but Claude runs on your PC. Finish the <a className="text-accent" href={`${import.meta.env.BASE_URL}setup`}>setup guide</a> to connect it.</Note>}
            {runtime.mode === 'remote' && !runtime.pc?.online && <Note className="mb-4">Your PC is offline. Messages you send now will run as soon as Aero is running on it again.</Note>}
            {desktop && (
              <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-border bg-elev p-3 text-[12.5px] text-muted">
                <Monitor className="mt-0.5 size-4 shrink-0 text-accent" />
                <div>
                  Synced from Claude Desktop on your PC{conv?.claude_cwd ? <> · <span className="font-mono text-[11.5px]">{conv.claude_cwd}</span></> : null}. New messages there show up here within a few seconds.
                  Anything you send here continues the same session on your PC; if it's open in Claude Desktop, reopen it there to see the new messages.
                </div>
              </div>
            )}
            {showIntro && !desktop && <Intro mode={mode} onPick={(e) => void setMode(e)} onExample={(t) => { setInput(t); textarea.current?.focus(); }} />}
            {messages.map((m) => <MessageView key={m.id} m={m} results={results} />)}
            {live && <LiveView live={live} pending={pending} />}
          </div>
        </div>

        <div className="border-t border-border bg-elev p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-3xl">
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachments.map((a, i) => <Badge key={i} className="gap-1.5"><FileText className="size-3" />{a.name}<button onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))} aria-label="Remove attachment"><X className="size-3" /></button></Badge>)}
              </div>
            )}
            <div className="flex items-end gap-2 rounded-xl border border-border bg-sunken p-2 transition-colors focus-within:border-accent">
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} />
              {canAttach && <Button variant="ghost" size="icon-sm" onClick={() => fileInput.current?.click()} aria-label="Attach files"><Paperclip /></Button>}
              <textarea ref={textarea} value={input} onChange={(e) => setInput(e.target.value)} rows={1}
                placeholder={desktop ? 'Continue this Claude Code session…' : mode === 'claude_code' ? 'Ask Claude Code to do something on your PC…' : 'Message Claude…'}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                className="min-h-8 flex-1 resize-none bg-transparent px-1.5 py-1.5 text-[14px] outline-none placeholder:text-subtle" />
              {busy ? <Button size="icon-sm" variant="secondary" onClick={stop} aria-label="Stop" title="Stop"><Square className="fill-current" /></Button>
                : <Button size="icon-sm" onClick={() => void send()} disabled={!input.trim() && !attachments.length} aria-label="Send"><ArrowUp /></Button>}
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-subtle">
              <span className="flex min-w-0 items-center gap-1 truncate"><info.icon className="size-3 shrink-0" />{desktop ? 'Claude Desktop session · edits and commands ask for your approval' : mode === 'claude_code' ? 'Claude Code · edits and commands ask for your approval' : apiKey ? 'Chat · Claude API' : 'Chat · no file or tool access'}</span>
              <span className="shrink-0 max-sm:hidden">{live?.usage ? `${live.usage.input_tokens.toLocaleString()} in · ${live.usage.output_tokens.toLocaleString()} out` : 'Enter to send · Shift+Enter for a new line'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1"><span className="text-[11px] font-medium text-subtle">{label}</span>{children}</label>;
}

function ModeSwitch({ mode, onChange, disabled }: { mode: Engine; onChange: (e: Engine) => void; disabled?: boolean }) {
  return (
    <div className="flex shrink-0 items-center rounded-lg border border-border bg-sunken p-0.5" role="radiogroup" aria-label="Mode">
      {(Object.keys(ENGINES) as Engine[]).map((e) => {
        const { label, icon: Icon, blurb } = ENGINES[e];
        return (
          <button key={e} role="radio" aria-checked={mode === e} disabled={disabled} onClick={() => onChange(e)} title={blurb}
            className={cn('flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60',
              mode === e ? 'bg-elev text-fg shadow-sm' : 'text-muted hover:text-fg')}>
            <Icon className={cn('size-3.5', mode === e && 'text-accent')} /><span className="max-[400px]:hidden">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Intro({ mode, onPick, onExample }: { mode: Engine; onPick: (e: Engine) => void; onExample: (t: string) => void }) {
  return (
    <div className="animate-in py-4 sm:py-10">
      <div className="mb-6 flex flex-col items-center text-center">
        <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="mb-3 size-14" />
        <h2 className="text-lg font-semibold">What would you like to do?</h2>
        <p className="mt-1 text-[13px] text-muted">Choose how Claude works in this conversation. You can switch at any time.</p>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {(Object.keys(ENGINES) as Engine[]).map((e) => {
          const { label, icon: Icon, blurb } = ENGINES[e];
          return (
            <button key={e} onClick={() => onPick(e)}
              className={cn('rounded-xl border p-3.5 text-left transition-colors', mode === e ? 'border-accent bg-accent-soft' : 'border-border bg-elev hover:border-border-strong')}>
              <div className="flex items-center gap-2 text-[13.5px] font-semibold"><Icon className={cn('size-4', mode === e ? 'text-accent' : 'text-subtle')} />{label}{mode === e && <Check className="ml-auto size-4 text-accent" />}</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{blurb}</p>
            </button>
          );
        })}
      </div>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {ENGINES[mode].examples.map((t) => (
          <button key={t} onClick={() => onExample(t)} className="rounded-full border border-border bg-elev px-3 py-1.5 text-[12.5px] text-muted hover:border-border-strong hover:text-fg">{t}</button>
        ))}
      </div>
    </div>
  );
}

function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return <button className="flex items-center gap-1 text-[11px] text-subtle hover:text-fg" onClick={() => { void navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200); }}>{ok ? <Check className="size-3" /> : <Copy className="size-3" />}{ok ? 'Copied' : 'Copy'}</button>;
}

/** Short summary of what a tool call did: the command, file, pattern or URL. */
function toolSummary(t: ToolView): string {
  const i = (t.input ?? {}) as Record<string, unknown>;
  if (typeof i.command === 'string') return i.command;
  const v = i.file_path ?? i.path ?? i.pattern ?? i.url ?? i.query ?? i.description;
  if (typeof v !== 'string') return '';
  const parts = v.split(/[\\/]/);
  return parts.length > 3 ? `…/${parts.slice(-2).join('/')}` : v;
}

function ToolCard({ t }: { t: ToolView }) {
  const [open, setOpen] = useState(false);
  const pending = t.output === undefined;
  const summary = toolSummary(t);
  return (
    <div className="my-1.5 rounded-lg border border-border bg-elev text-xs">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left">
        <ChevronRight className={cn('size-3.5 shrink-0 text-subtle transition-transform', open && 'rotate-90')} />
        <Wrench className="size-3.5 shrink-0 text-subtle" />
        <span className="shrink-0 font-mono font-medium">{t.name}</span>
        {summary && <span className="min-w-0 truncate font-mono text-subtle">{summary}</span>}
        <span className="ml-auto shrink-0">{pending ? <Loader2 className="size-3.5 animate-spin text-subtle" /> : t.is_error ? <Badge tone="danger">error</Badge> : <Check className="size-3.5 text-success" />}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-border p-3">
          <div><div className="mb-1 text-[11px] text-subtle">Input</div><Code className="max-h-48">{JSON.stringify(t.input, null, 2)}</Code></div>
          {!pending && <div><div className="mb-1 text-[11px] text-subtle">Result</div><Code className="max-h-64 whitespace-pre-wrap">{t.output}</Code></div>}
        </div>
      )}
    </div>
  );
}

function MessageView({ m, results }: { m: Msg; results: Map<string, Block> }) {
  if (m.role === 'user') {
    if (m.content.every((b) => b.type === 'tool_result')) return null;
    const files = m.content.filter((b) => b.type === 'image' || b.type === 'document').length + m.content.filter((b) => b.type === 'text' && b.text?.startsWith('<attachment')).length;
    return (
      <div className="mb-5 flex justify-end animate-in">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent-soft px-3.5 py-2 text-[14px] whitespace-pre-wrap">
          {m.text || m.content.filter((b) => b.type === 'text' && !b.text?.startsWith('<attachment')).map((b) => b.text).join('\n')}
          {files > 0 && <div className="mt-1 text-[11px] text-muted">{files} attachment{files > 1 ? 's' : ''}</div>}
        </div>
      </div>
    );
  }
  const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const parts = m.content.map((b, i) => {
    if (b.type === 'text' && b.text?.trim()) return <Markdown key={i}>{b.text}</Markdown>;
    if (b.type === 'cc_tool') return <ToolCard key={i} t={{ id: b.id ?? String(i), name: b.name ?? 'tool', input: b.input, output: b.output ?? '(no result recorded)', is_error: b.is_error }} />;
    if (b.type === 'tool_use') {
      const r = results.get(b.id!);
      const out = r ? (typeof r.content === 'string' ? r.content : JSON.stringify(r.content)) : undefined;
      return <ToolCard key={i} t={{ id: b.id!, name: b.name!, input: b.input, output: out ?? '(no result recorded)', is_error: r?.is_error }} />;
    }
    return null;
  });
  return (
    <div className="group mb-6 animate-in">
      {parts}
      {text && (
        <div className="mt-1 flex items-center gap-3 opacity-70 transition-opacity group-hover:opacity-100">
          <CopyBtn text={text} />
          {m.model && <span className="flex items-center gap-1 text-[11px] text-subtle">{m.model === 'claude-code' ? <><TerminalSquare className="size-3" />Claude Code</> : m.model}</span>}
        </div>
      )}
    </div>
  );
}

function ApprovalCard({ a }: { a: PendingApproval }) {
  const [busy, setBusy] = useState<'approved' | 'rejected' | null>(null);
  const input = (a.detail?.input ?? a.detail) as Record<string, unknown> | undefined;
  const pick = (k: string) => (typeof input?.[k] === 'string' ? String(input[k]).slice(0, 800) : null);
  const preview = pick('command') ?? pick('new_string') ?? pick('content');
  const decide = async (s: 'approved' | 'rejected') => { setBusy(s); await decideApproval(a.id, s); };
  return (
    <div className="my-2 rounded-xl border border-warn/50 bg-warn/5 p-3 animate-in">
      <div className="flex items-start gap-2 text-[13px]"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" /><span className="font-medium">{a.title}</span></div>
      {preview && <Code className="mt-2 max-h-40 whitespace-pre-wrap">{preview}</Code>}
      <div className="mt-2.5 flex gap-2">
        <Button size="sm" loading={busy === 'approved'} disabled={Boolean(busy)} onClick={() => void decide('approved')}><Check />Approve</Button>
        <Button size="sm" variant="outline" loading={busy === 'rejected'} disabled={Boolean(busy)} onClick={() => void decide('rejected')}><X />Reject</Button>
      </div>
    </div>
  );
}

function LiveView({ live, pending }: { live: LiveTurn; pending: PendingApproval[] }) {
  const working = !live.error;
  return (
    <div className="mb-5">
      {live.thinking && !live.text && <div className="mb-2 line-clamp-3 border-l-2 border-border pl-3 text-xs italic text-subtle">{live.thinking.slice(-400)}</div>}
      {live.text && <Markdown>{live.text}</Markdown>}
      {live.tools.map((t) => <ToolCard key={t.id} t={t} />)}
      {pending.map((a) => <ApprovalCard key={a.id} a={a} />)}
      {working && !pending.length && (
        <div className="mt-2 flex items-center gap-2 text-xs text-subtle">
          <span className="flex gap-1">
            <span className="size-1.5 animate-pulse rounded-full bg-accent" />
            <span className="size-1.5 animate-pulse rounded-full bg-accent [animation-delay:150ms]" />
            <span className="size-1.5 animate-pulse rounded-full bg-accent [animation-delay:300ms]" />
          </span>
          {live.status ?? (live.tools.some((t) => t.output === undefined) ? 'Working…' : live.text ? 'Writing…' : 'Thinking…')}
        </div>
      )}
      {live.error && <div className="my-2 flex items-center gap-2 rounded-lg border border-danger/40 px-3 py-2 text-xs text-danger"><AlertTriangle className="size-3.5 shrink-0" />{live.error}</div>}
    </div>
  );
}
