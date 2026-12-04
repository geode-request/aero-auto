import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowUp, Bot, Check, ChevronRight, Copy, Paperclip, Plus, Square, Trash2, Wrench, X, ShieldAlert, AlertTriangle, Loader2, MessageSquare, TerminalSquare } from 'lucide-react';
import { toast } from 'sonner';
import { MODELS, EFFORTS, type StreamEvent } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { rtStream } from '@/lib/runtime';
import { useRuntime, useTable } from '@/lib/hooks';
import { cn, errMsg, timeAgo } from '@/lib/utils';
import { Button, Select, Switch, Badge, Empty, Note, Code } from '@/components/ui';
import { Markdown } from '@/components/Markdown';

type Engine = 'claude_code' | 'api';
interface Conversation { id: string; title: string; model: string; agent_id: string | null; project_id: string | null; updated_at: string; engine: Engine; claude_cwd: string | null }
interface Block { type: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown; is_error?: boolean; output?: string; source?: { media_type?: string } }
interface Msg { id: string; role: 'user' | 'assistant'; content: Block[]; text: string; model: string | null; created_at: string }
interface Agent { id: string; name: string; model: string }

interface ToolView { id: string; name: string; input: unknown; output?: string; is_error?: boolean }
interface LiveTurn { text: string; thinking: string; tools: ToolView[]; approvals: { id: string; title: string }[]; error?: string; usage?: { input_tokens: number; output_tokens: number }; turn: number; status?: string }

interface Attachment { name: string; block: Record<string, unknown> }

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

export default function CommandCenter() {
  const { id } = useParams();
  const nav = useNavigate();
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
  const [newEngine, setNewEngine] = useState<Engine>('claude_code');
  const mode: Engine = conv?.engine ?? newEngine;
  const setMode = async (e: Engine) => {
    if (!conv) { setNewEngine(e); return; }
    const { error } = await supabase.from('conversations').update({ engine: e }).eq('id', conv.id);
    if (error) toast.error(error.message); else void reloadConvs();
  };
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const remoteTask = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadMessages = async (cid: string) => {
    const { data } = await supabase.from('messages').select('*').eq('conversation_id', cid).order('created_at');
    setMessages((data ?? []) as Msg[]);
  };
  useEffect(() => { if (id) void loadMessages(id); else setMessages([]); setLive(null); }, [id]);
  useEffect(() => { if (conv) { setModel(conv.model); setAgentId(conv.agent_id ?? ''); } }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); }, [messages, live]);

  // tool results keyed by tool_use_id for rendering under each call
  const results = useMemo(() => {
    const m = new Map<string, Block>();
    for (const msg of messages) if (msg.role === 'user') for (const b of msg.content) if (b.type === 'tool_result' && b.tool_use_id) m.set(b.tool_use_id, b);
    return m;
  }, [messages]);

  const newConversation = async (projectId?: string) => {
    const { data, error } = await supabase.from('conversations').insert({ model, agent_id: agentId || null, project_id: projectId || null, engine: newEngine }).select('id').single();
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
    const turn: LiveTurn = { text: '', thinking: '', tools: [], approvals: [], turn: 1 };
    setLive({ ...turn });
    abort.current = new AbortController();
    try {
      if (runtime.mode === 'remote') {
        await sendRemote(cid, content, text, turn, abort.current.signal);
      } else {
        await rtStream<StreamEvent>('/api/chat', { conversation_id: cid, content, model, effort, use_tools: useTools, agent_id: agentId || undefined }, (e) => apply(turn, e), abort.current.signal);
      }
    } catch (e) {
      turn.error = errMsg(e);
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
    remoteTask.current = task.id;
    const label: Record<string, string> = {
      pending: runtime.pc?.online ? 'Sent. Waiting for your PC to pick it up…' : 'Queued. Your PC will run it when it is back online…',
      running: 'Your PC is working on it…',
      waiting_approval: 'Waiting for your approval (use the Approvals button at the top).',
    };
    try {
      for (;;) {
        if (signal.aborted) {
          await supabase.from('tasks').update({ status: 'cancelled', error: 'Cancelled', finished_at: new Date().toISOString() }).eq('id', task.id).in('status', ['pending', 'running', 'waiting_approval']);
          turn.error = 'Cancelled'; break;
        }
        const { data: t } = await supabase.from('tasks').select('status, error').eq('id', task.id).single();
        const st = t?.status ?? 'pending';
        if (st === 'completed') break;
        if (st === 'failed' || st === 'cancelled') { turn.error = t?.error || st; break; }
        turn.status = label[st] ?? st;
        setLive({ ...turn });
        await new Promise((r) => setTimeout(r, 2000));
      }
    } finally { remoteTask.current = null; }
  };

  const apply = (turn: LiveTurn, e: StreamEvent) => {
    switch (e.type) {
      case 'text': turn.text += e.text; break;
      case 'thinking': turn.thinking += e.text; break;
      case 'turn': turn.turn = e.turn; if (e.turn > 1) turn.text += '\n\n'; break;
      case 'tool_call': turn.tools.push({ id: e.id, name: e.name, input: e.input }); break;
      case 'tool_result': { const t = turn.tools.find((x) => x.id === e.id); if (t) { t.output = e.output; t.is_error = e.is_error; } break; }
      case 'approval': turn.approvals.push({ id: e.approval_id, title: e.title }); toast.warning('Approval needed', { description: e.title }); break;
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

  const runtimeReady = runtime.online && !runtime.authError;

  return (
    <div className="flex h-full">
      {/* conversation list */}
      <div className="hidden w-64 shrink-0 flex-col border-r border-border bg-elev lg:flex">
        <div className="flex items-center justify-between border-b border-border p-2.5">
          <span className="px-1 text-xs font-semibold">Conversations</span>
          <Button size="sm" variant="secondary" onClick={() => newConversation()}><Plus />New</Button>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {conversations.length === 0 && <div className="px-2 py-6 text-center text-xs text-muted">No conversations yet.</div>}
          {conversations.map((c) => (
            <div key={c.id} onClick={() => nav(`/command/${c.id}`)}
              className={cn('group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-sunken', c.id === id && 'bg-sunken')}>
              <MessageSquare className="size-3.5 shrink-0 text-subtle" />
              <div className="min-w-0 flex-1"><div className="truncate">{c.title}</div><div className="text-[11px] text-subtle">{timeAgo(c.updated_at)}</div></div>
              <button className="hidden text-subtle hover:text-danger group-hover:block" onClick={(e) => { e.stopPropagation(); void removeConversation(c.id); }} aria-label="Delete"><Trash2 className="size-3.5" /></button>
            </div>
          ))}
        </div>
      </div>

      {/* chat */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-elev px-4 py-2">
          <div className="mr-auto min-w-0 truncate text-[13px] font-medium">{conv?.title ?? 'New conversation'}</div>
          {runtime.mode === 'remote' && <Badge tone={runtime.pc?.online ? 'success' : 'default'}>{runtime.pc?.online ? 'Remote · PC online' : 'Remote · PC offline'}</Badge>}
          <div className="flex items-center gap-1 rounded-md border border-border p-0.5" title="Claude Code runs a real Claude Code session on your PC; Claude API uses your API key">
            <button onClick={() => void setMode('claude_code')} className={cn('flex items-center gap-1 rounded px-2 py-0.5 text-xs', mode === 'claude_code' ? 'bg-sunken text-fg' : 'text-muted')}><TerminalSquare className="size-3" />Claude Code</button>
            <button onClick={() => void setMode('api')} className={cn('rounded px-2 py-0.5 text-xs', mode === 'api' ? 'bg-sunken text-fg' : 'text-muted')}>Claude API</button>
          </div>
          <Select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="w-40"><option value="">No agent</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
          <Select value={model} onChange={(e) => setModel(e.target.value)} className="w-44">{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select>
          {mode === 'api' && (<>
            <Select value={effort} onChange={(e) => setEffort(e.target.value)} className="w-28" title="Effort">{EFFORTS.map((x) => <option key={x} value={x}>{x}</option>)}</Select>
            <label className="flex items-center gap-1.5 text-xs text-muted"><Switch checked={useTools} onCheckedChange={setUseTools} />Tools</label>
          </>)}
          {conv && (
            <Select value={conv.project_id ?? ''} onChange={async (e) => { await supabase.from('conversations').update({ project_id: e.target.value || null }).eq('id', conv.id); void reloadConvs(); }} className="w-36" title="Project">
              <option value="">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          )}
        </div>

        <div ref={scroller} className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-4 py-6">
            {runtime.mode === 'remote' && <Note className="mb-4">Remote mode: messages are sent to your PC, which runs Claude and writes the reply here. {runtime.pc?.online ? 'Your PC is online.' : 'Your PC is offline right now; messages wait until it is back.'}</Note>}
            {runtime.mode === 'none' && !runtimeReady && <Note className="mb-4">The local runtime is {runtime.online ? 'not paired' : 'offline'}. Conversations are saved in Supabase, but Claude runs through the runtime on your PC. Set it up in <a className="text-accent" href={`${import.meta.env.BASE_URL}settings`}>Settings</a>, or turn on remote control there to use this site from your phone.</Note>}
            {messages.length === 0 && !live && (
              <Empty icon={Bot} title="Start a conversation" description={mode === 'claude_code' ? `Each conversation is a real Claude Code session on your PC${conv?.claude_cwd ? ` in ${conv.claude_cwd}` : ''}. It remembers earlier messages, can read your files, and asks you in Approvals before it edits a file or runs a command.` : 'Messages go to the Claude API with your API key on your PC. Connected MCP tools and workspace tools are available; anything that changes files or runs commands waits for your approval.'} />
            )}
            {messages.map((m) => <MessageView key={m.id} m={m} results={results} />)}
            {live && <LiveView live={live} />}
          </div>
        </div>

        <div className="border-t border-border bg-elev p-3">
          <div className="mx-auto max-w-3xl">
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachments.map((a, i) => <Badge key={i} className="gap-1.5">{a.name}<button onClick={() => setAttachments((x) => x.filter((_, j) => j !== i))}><X className="size-3" /></button></Badge>)}
              </div>
            )}
            <div className="flex items-end gap-2 rounded-lg border border-border bg-sunken p-2 focus-within:border-accent">
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { void onFiles(e.target.files); e.target.value = ''; }} />
              {mode === 'api' && <Button variant="ghost" size="icon-sm" onClick={() => fileInput.current?.click()} aria-label="Attach files"><Paperclip /></Button>}
              <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={1} placeholder={mode === 'claude_code' ? 'Ask Claude Code…  (Enter to send, Shift+Enter for a new line)' : 'Message Claude…  (Enter to send, Shift+Enter for a new line)'}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
                className="max-h-48 min-h-8 flex-1 resize-none bg-transparent px-1 py-1.5 text-[13.5px] outline-none placeholder:text-subtle" />
              {busy ? <Button size="icon-sm" variant="secondary" onClick={stop} aria-label="Stop"><Square className="fill-current" /></Button>
                : <Button size="icon-sm" onClick={send} disabled={!input.trim() && !attachments.length} aria-label="Send"><ArrowUp /></Button>}
            </div>
            {live?.usage && <div className="mt-1.5 text-right text-[11px] text-subtle">{live.usage.input_tokens.toLocaleString()} in · {live.usage.output_tokens.toLocaleString()} out</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return <button className="flex items-center gap-1 text-[11px] text-subtle hover:text-fg" onClick={() => { void navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200); }}>{ok ? <Check className="size-3" /> : <Copy className="size-3" />}{ok ? 'Copied' : 'Copy'}</button>;
}

function ToolCard({ t }: { t: ToolView }) {
  const [open, setOpen] = useState(false);
  const pending = t.output === undefined;
  return (
    <div className="my-2 rounded-md border border-border bg-elev text-xs">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <ChevronRight className={cn('size-3.5 text-subtle transition-transform', open && 'rotate-90')} />
        <Wrench className="size-3.5 text-subtle" />
        <span className="font-mono">{t.name}</span>
        <span className="ml-auto">{pending ? <Loader2 className="size-3.5 animate-spin text-subtle" /> : t.is_error ? <Badge tone="danger">error</Badge> : <Badge tone="success">done</Badge>}</span>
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
        <div className="max-w-[85%] rounded-lg bg-accent-soft px-3.5 py-2 text-[13.5px] whitespace-pre-wrap">
          {m.text || m.content.filter((b) => b.type === 'text' && !b.text?.startsWith('<attachment')).map((b) => b.text).join('\n')}
          {files > 0 && <div className="mt-1 text-[11px] text-muted">{files} attachment{files > 1 ? 's' : ''}</div>}
        </div>
      </div>
    );
  }
  const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const parts = m.content.map((b, i) => {
    if (b.type === 'text' && b.text) return <Markdown key={i}>{b.text}</Markdown>;
    if (b.type === 'cc_tool') return <ToolCard key={i} t={{ id: b.id ?? String(i), name: b.name ?? 'tool', input: b.input, output: b.output ?? '(no result recorded)', is_error: b.is_error }} />;
    if (b.type === 'tool_use') {
      const r = results.get(b.id!);
      const out = r ? (typeof r.content === 'string' ? r.content : JSON.stringify(r.content)) : undefined;
      return <ToolCard key={i} t={{ id: b.id!, name: b.name!, input: b.input, output: out ?? '(no result recorded)', is_error: r?.is_error }} />;
    }
    return null;
  });
  return (
    <div className="mb-5 animate-in">
      {parts}
      {text && <div className="mt-1 flex items-center gap-3"><CopyBtn text={text} />{m.model && <span className="text-[11px] text-subtle">{m.model}</span>}</div>}
    </div>
  );
}

function LiveView({ live }: { live: LiveTurn }) {
  return (
    <div className="mb-5">
      {live.thinking && !live.text && <div className="mb-2 line-clamp-3 border-l-2 border-border pl-3 text-xs italic text-subtle">{live.thinking.slice(-400)}</div>}
      {live.text ? <Markdown>{live.text}</Markdown> : !live.error && <div className="flex items-center gap-2 text-xs text-subtle"><Loader2 className="size-3.5 animate-spin" />{live.status ?? (live.turn > 1 ? `Working (step ${live.turn})…` : 'Thinking…')}</div>}
      {live.tools.map((t) => <ToolCard key={t.id} t={t} />)}
      {live.approvals.map((a) => (
        <div key={a.id} className="my-2 flex items-center gap-2 rounded-md border border-warn/40 px-3 py-2 text-xs text-warn"><ShieldAlert className="size-3.5" />Waiting for approval: {a.title} — use the Approvals button in the top bar.</div>
      ))}
      {live.error && <div className="my-2 flex items-center gap-2 rounded-md border border-danger/40 px-3 py-2 text-xs text-danger"><AlertTriangle className="size-3.5" />{live.error}</div>}
    </div>
  );
}
