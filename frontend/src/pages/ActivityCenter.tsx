import { useMemo, useState } from 'react';
import { Radio, Search, Pause, Play, Plug, ShieldCheck } from 'lucide-react';
import { useTable, useRuntime } from '@/lib/hooks';
import { cn, fmtDate } from '@/lib/utils';
import { Card, CardHeader, Input, Select, Empty, PageHeader, Badge, StatusBadge, Code, Button } from '@/components/ui';

interface Log { id: number; category: string; event: string; level: string; message: string; data: Record<string, unknown>; created_at: string }
const CATEGORIES = ['agent', 'workflow', 'mcp', 'system', 'approval', 'connection', 'terminal', 'file', 'task', 'chat', 'schedule'];

export default function ActivityCenter() {
  const [paused, setPaused] = useState(false);
  const { rows: logs, loading } = useTable<Log>('activity_log', { order: ['created_at', false], limit: 400, realtime: !paused });
  const { rows: approvals } = useTable<{ id: string; title: string; status: string; created_at: string }>('approvals', { order: ['created_at', false], limit: 10 });
  const { rows: running } = useTable<{ id: string; name: string; status: string }>('tasks', { select: 'id, name, status', filters: [['status', 'in', ['running', 'waiting_approval']]] });
  const { rows: runs } = useTable<{ id: string; status: string; workflow_id: string }>('workflow_runs', { select: 'id, status, workflow_id', filters: [['status', 'in', ['running', 'waiting_approval', 'paused', 'queued']]] });
  const { rows: servers } = useTable<{ id: string; name: string; status: string }>('mcp_servers', { select: 'id, name, status' });
  const runtime = useRuntime();
  const [cat, setCat] = useState('');
  const [level, setLevel] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const view = useMemo(() => logs.filter((l) => (!cat || l.category === cat) && (!level || l.level === level) && (!q || l.message.toLowerCase().includes(q.toLowerCase()))), [logs, cat, level, q]);

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Radio} title="Activity Center" description="A live log of everything Aero does: agents, workflows, tools, approvals, connections and errors. Click an entry for details." actions={
        <Button variant="secondary" onClick={() => setPaused(!paused)}>{paused ? <><Play />Resume live</> : <><Pause />Pause live</>}</Button>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Card>
          <div className="flex flex-wrap gap-2 border-b border-border p-3">
            <div className="relative min-w-48 flex-1"><Search className="absolute left-2.5 top-2 size-4 text-subtle" /><Input className="pl-8" placeholder="Filter messages…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <Select className="w-36" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Everything</option>{CATEGORIES.map((c) => <option key={c} value={c}>{c === 'mcp' ? 'MCP tools' : c[0].toUpperCase() + c.slice(1)}</option>)}</Select>
            <Select className="w-28" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">All levels</option><option value="info">Info</option><option value="warn">Warnings</option><option value="error">Errors</option></Select>
            <span className="flex items-center gap-1.5 text-xs text-muted"><span className={cn('size-1.5 rounded-full', paused ? 'bg-subtle' : 'bg-success pulse-dot')} />{paused ? 'Paused' : 'Live'}</span>
          </div>
          {!loading && view.length === 0 ? <Empty icon={Radio} title={q || cat || level ? 'Nothing matches' : 'No activity yet'} description={q || cat || level ? 'Try a different search or filter.' : 'As soon as Aero does something, it shows up here.'} /> : (
            <ul className="max-h-[70vh] divide-y divide-border overflow-y-auto">
              {view.map((l) => (
                <li key={l.id} className="cursor-pointer px-4 py-2 hover:bg-sunken animate-in" onClick={() => setOpen(open === l.id ? null : l.id)}>
                  <div className="flex items-center gap-3 text-[13px]">
                    <span className={cn('size-1.5 shrink-0 rounded-full', l.level === 'error' ? 'bg-danger' : l.level === 'warn' ? 'bg-warn' : 'bg-accent')} />
                    <Badge className="w-20 shrink-0 justify-center capitalize max-sm:hidden">{l.category}</Badge>
                    <span className="w-28 shrink-0 truncate font-mono text-[11px] text-subtle max-md:hidden">{l.event}</span>
                    <span className={cn('min-w-0 flex-1 truncate', l.level === 'error' && 'text-danger')}>{l.message}</span>
                    <span className="shrink-0 text-[11px] text-subtle">{fmtDate(l.created_at)}</span>
                  </div>
                  {open === l.id && <Code className="mt-2">{JSON.stringify(l.data, null, 2)}</Code>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-4">
          <Card><CardHeader title="Connections" icon={Plug} />
            <div className="space-y-2 p-3 text-xs">
              <div className="flex justify-between"><span className="text-muted">Your PC</span><StatusBadge status={runtime.online ? (runtime.halted ? 'paused' : 'connected') : 'disconnected'} /></div>
              {servers.map((s) => <div key={s.id} className="flex justify-between"><span className="truncate text-muted">MCP · {s.name}</span><StatusBadge status={s.status} /></div>)}
            </div>
          </Card>
          <Card><CardHeader title="Running now" icon={Play} />
            <div className="space-y-1.5 p-3 text-xs">
              {running.length + runs.length === 0 && <div className="text-muted">Nothing is running.</div>}
              {running.map((t) => <div key={t.id} className="flex items-center justify-between gap-2"><span className="truncate">{t.name}</span><StatusBadge status={t.status} /></div>)}
              {runs.map((r) => <div key={r.id} className="flex items-center justify-between gap-2"><span className="truncate">Workflow run {r.id.slice(0, 8)}</span><StatusBadge status={r.status} /></div>)}
            </div>
          </Card>
          <Card><CardHeader title="Recent approvals" icon={ShieldCheck} />
            <div className="space-y-1.5 p-3 text-xs">
              {approvals.length === 0 && <div className="text-muted">Nothing has asked for your OK yet.</div>}
              {approvals.map((a) => <div key={a.id} className="flex items-center justify-between gap-2"><span className="truncate">{a.title}</span><StatusBadge status={a.status} /></div>)}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
