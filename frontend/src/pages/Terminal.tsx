import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X, Eraser, Square, SquareTerminal, ShieldAlert } from 'lucide-react';
import { rt, rtStream } from '@/lib/runtime';
import { useRuntime } from '@/lib/hooks';
import { cn, errMsg } from '@/lib/utils';
import { Button, Card, Empty, PageHeader, Badge, Select } from '@/components/ui';

interface Line { kind: 'cmd' | 'stdout' | 'stderr' | 'info' | 'error'; text: string }
interface Session { id: string; title: string; cwd: string; lines: Line[]; history: string[]; running: string | null; status: string }

const newSession = (n: number, cwd: string): Session => ({ id: crypto.randomUUID(), title: `Session ${n}`, cwd, lines: [], history: [], running: null, status: 'idle' });

export default function Terminal() {
  const runtime = useRuntime();
  const roots = useMemo(() => runtime.details?.workspace_roots ?? [], [runtime.details?.workspace_roots]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [active, setActive] = useState<string>('');
  const [input, setInput] = useState('');
  const [hIdx, setHIdx] = useState(-1);
  const out = useRef<HTMLDivElement>(null);
  const aborts = useRef(new Map<string, AbortController>());

  useEffect(() => { if (roots[0] && sessions.length === 0) { const s = newSession(1, roots[0]); setSessions([s]); setActive(s.id); } }, [roots, sessions.length]);
  useEffect(() => { out.current?.scrollTo({ top: out.current.scrollHeight }); });
  const cur = sessions.find((s) => s.id === active);
  const patch = (id: string, f: (s: Session) => Partial<Session>) => setSessions((ss) => ss.map((s) => (s.id === id ? { ...s, ...f(s) } : s)));
  const push = (id: string, line: Line) => patch(id, (s) => ({ lines: [...s.lines.slice(-3000), line] }));

  const run = async () => {
    if (!cur || !input.trim() || cur.running) return;
    const command = input.trim();
    const sid = cur.id;
    setInput(''); setHIdx(-1);
    if (command === 'clear' || command === 'cls') { patch(sid, () => ({ lines: [] })); return; }
    const cdMatch = command.match(/^cd\s+(.+)$/);
    if (cdMatch) {
      const target = cdMatch[1].replace(/^["']|["']$/g, '');
      const sep = cur.cwd.includes('\\') ? '\\' : '/';
      const next = /^([a-zA-Z]:|\/)/.test(target) ? target : target === '..' ? cur.cwd.slice(0, cur.cwd.lastIndexOf(sep)) : `${cur.cwd}${sep}${target}`;
      try { const r = await rt<{ path: string }>(`/api/files/list?path=${encodeURIComponent(next)}`); patch(sid, (s) => ({ cwd: r.path, history: [...s.history, command] })); }
      catch (e) { push(sid, { kind: 'error', text: errMsg(e) }); }
      return;
    }
    const execId = crypto.randomUUID();
    patch(sid, (s) => ({ running: execId, status: 'running', history: [...s.history, command], lines: [...s.lines, { kind: 'cmd', text: command }] }));
    const ctl = new AbortController();
    aborts.current.set(sid, ctl);
    try {
      await rtStream<{ type: string; stream?: string; chunk?: string; code?: number; message?: string; title?: string }>('/api/terminal/exec', { id: execId, command, cwd: cur.cwd }, (e) => {
        if (e.type === 'output') push(sid, { kind: e.stream === 'stderr' ? 'stderr' : 'stdout', text: e.chunk ?? '' });
        else if (e.type === 'approval') { patch(sid, () => ({ status: 'waiting_approval' })); push(sid, { kind: 'info', text: `⚠ ${e.title}: this needs your OK. Use the Approvals button at the top of the page.` }); }
        else if (e.type === 'exit') { push(sid, { kind: e.code === 0 ? 'info' : 'error', text: `[exit ${e.code}]` }); }
        else if (e.type === 'error') push(sid, { kind: 'error', text: e.message ?? 'error' });
        else if (e.type === 'start') patch(sid, () => ({ status: 'running' }));
      }, ctl.signal);
    } catch (e) { push(sid, { kind: 'error', text: errMsg(e) }); }
    finally { aborts.current.delete(sid); patch(sid, () => ({ running: null, status: 'idle' })); }
  };
  const kill = async () => {
    if (!cur?.running) return;
    await rt(`/api/terminal/${cur.running}/kill`, { body: {} }).catch(() => {});
    aborts.current.get(cur.id)?.abort();
    push(cur.id, { kind: 'info', text: '^C' });
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!cur) return;
    if (e.key === 'Enter') void run();
    else if (e.key === 'ArrowUp') { e.preventDefault(); const i = hIdx < 0 ? cur.history.length - 1 : Math.max(0, hIdx - 1); if (cur.history[i]) { setHIdx(i); setInput(cur.history[i]); } }
    else if (e.key === 'ArrowDown') { e.preventDefault(); const i = hIdx + 1; if (i >= cur.history.length) { setHIdx(-1); setInput(''); } else { setHIdx(i); setInput(cur.history[i]); } }
    else if (e.key === 'c' && e.ctrlKey && cur.running) { e.preventDefault(); void kill(); }
  };

  if (!runtime.online || runtime.authError) {
    return <div className="mx-auto max-w-5xl p-5 md:p-7"><PageHeader icon={SquareTerminal} title="Terminal" description="Run commands on your PC from here." /><Card><Empty icon={SquareTerminal} title="Your PC isn't connected" description="The terminal runs commands on your own PC, only inside the folders you allowed. Start Aero on your PC and connect it in Settings to use it." tips={['Only works on the PC running Aero, never from other devices.', 'Risky commands wait for your OK.', 'Every command is saved in the activity log.']} /></Card></div>;
  }
  return (
    <div className="flex h-full flex-col p-5 md:p-7">
      <PageHeader icon={SquareTerminal} title="Terminal" description={`Run commands on your PC (${runtime.details?.platform === 'win32' ? 'PowerShell' : 'shell'}). Risky commands wait for your OK, and every command is saved in the activity log.`} />
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center gap-1 border-b border-border bg-sunken px-2 py-1.5">
          {sessions.map((s) => (
            <button key={s.id} onClick={() => setActive(s.id)} className={cn('group flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs', s.id === active ? 'bg-elev text-fg' : 'text-muted hover:text-fg')}>
              {s.running && <span className="size-1.5 rounded-full bg-accent pulse-dot" />}{s.title}
              {sessions.length > 1 && <X className="size-3 opacity-0 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); setSessions((ss) => ss.filter((x) => x.id !== s.id)); if (active === s.id) setActive(sessions[0].id); }} />}
            </button>
          ))}
          <Button size="icon-sm" variant="ghost" onClick={() => { const s = newSession(sessions.length + 1, roots[0]); setSessions([...sessions, s]); setActive(s.id); }} aria-label="New session"><Plus /></Button>
          <div className="ml-auto flex items-center gap-1.5">
            {cur?.status === 'waiting_approval' && <Badge tone="warn"><ShieldAlert className="size-3" />Needs your OK</Badge>}
            {cur && <Select className="h-7 w-32 text-xs sm:w-56" title="Folder" value={roots.find((r) => cur.cwd.startsWith(r)) ?? ''} onChange={(e) => patch(cur.id, () => ({ cwd: e.target.value }))}>{roots.map((r) => <option key={r} value={r}>{r}</option>)}</Select>}
            <Button size="icon-sm" variant="ghost" onClick={() => cur && patch(cur.id, () => ({ lines: [] }))} title="Clear screen" aria-label="Clear screen"><Eraser /></Button>
            {cur?.running && <Button size="sm" variant="danger" onClick={kill}><Square />Stop</Button>}
          </div>
        </div>
        <div ref={out} className="min-h-0 flex-1 overflow-y-auto bg-[#07080b] p-3 font-mono text-[12.5px] leading-relaxed text-[#d7dbe3]" onClick={() => document.getElementById('term-input')?.focus()}>
          {cur?.lines.map((l, i) => (
            <div key={i} className={cn('whitespace-pre-wrap break-all', l.kind === 'cmd' && 'mt-2 text-[#7aa2ff]', l.kind === 'stderr' && 'text-[#ffb86b]', l.kind === 'error' && 'text-[#ff5d6c]', l.kind === 'info' && 'text-[#8a92a0]')}>
              {l.kind === 'cmd' ? `❯ ${l.text}` : l.text}
            </div>
          ))}
          <div className="mt-2 flex items-center gap-2">
            <span className="shrink-0 text-[#3ccf7e]">{cur?.cwd.split(/[\\/]/).pop()}</span><span className="text-[#7aa2ff]">❯</span>
            <input id="term-input" autoFocus value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} disabled={!!cur?.running} spellCheck={false}
              className="flex-1 bg-transparent text-[#e7eaf0] outline-none disabled:opacity-50" placeholder={cur?.running ? 'Running… (Ctrl+C to stop)' : 'Type a command and press Enter'} />
          </div>
        </div>
      </Card>
    </div>
  );
}
