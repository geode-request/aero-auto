import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Activity, ListTodo, Search, Pause, Play, X, ArrowUpDown } from 'lucide-react';
import { toast } from 'sonner';
import { TASK_STATUSES } from '@aero/shared';
import { rt } from '@/lib/runtime';
import { useTable } from '@/lib/hooks';
import { duration, errMsg, fmtDate, timeAgo } from '@/lib/utils';
import { Button, Card, Input, Select, StatusBadge, Empty, PageHeader, Table, Th, Td, Dialog, Code, Badge, statusLabel } from '@/components/ui';
import { Markdown } from '@/components/Markdown';

interface Task {
  id: string; name: string; description: string; kind: string; agent_id: string | null; project_id: string | null; parent_task_id: string | null;
  status: string; result: { text?: string } | null; error: string | null; progress: Array<Record<string, unknown>>;
  input_tokens: number; output_tokens: number; created_at: string; started_at: string | null; finished_at: string | null;
}

export default function AgentActivity() {
  const [params, setParams] = useSearchParams();
  const { rows: tasks, loading } = useTable<Task>('tasks', { order: ['created_at', false], limit: 500 });
  const { rows: agents } = useTable<{ id: string; name: string }>('agents', { select: 'id, name' });
  const { rows: projects } = useTable<{ id: string; name: string }>('projects', { select: 'id, name', realtime: false });
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [agent, setAgent] = useState('');
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState<'created_at' | 'status' | 'name'>('created_at');
  const [asc, setAsc] = useState(false);
  const selected = tasks.find((t) => t.id === params.get('id'));
  const agentName = (id: string | null) => agents.find((a) => a.id === id)?.name ?? '—';

  const view = useMemo(() => {
    const s = q.toLowerCase();
    const list = tasks.filter((t) => (!status || t.status === status) && (!agent || t.agent_id === agent) && (!kind || t.kind === kind)
      && (!s || t.name.toLowerCase().includes(s) || t.id.startsWith(s) || t.description.toLowerCase().includes(s)));
    return list.sort((a, b) => (asc ? 1 : -1) * String(a[sort]).localeCompare(String(b[sort])));
  }, [tasks, q, status, agent, kind, sort, asc]);

  const act = async (t: Task, a: 'cancel' | 'pause' | 'resume') => {
    try { await rt(`/api/tasks/${t.id}/${a}`, { body: {} }); toast.success(`Task ${a === 'cancel' ? 'cancelled' : a + 'd'}`); } catch (e) { toast.error(errMsg(e)); }
  };
  const counts = useMemo(() => Object.fromEntries(TASK_STATUSES.map((s) => [s, tasks.filter((t) => t.status === s).length])), [tasks]);
  const sortBy = (k: typeof sort) => { if (sort === k) setAsc(!asc); else { setSort(k); setAsc(k !== 'created_at'); } };

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Activity} title="Agent Activity" description="Everything your agents are doing or have done, updated live. Pause, resume or cancel any task." />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {TASK_STATUSES.map((s) => (
          <button key={s} onClick={() => setStatus(status === s ? '' : s)} className={`rounded-md border px-2 py-1 text-xs ${status === s ? 'border-accent text-accent' : 'border-border text-muted hover:border-border-strong'}`}>
            {statusLabel(s)} <span className="ml-1 tabular-nums text-subtle">{counts[s]}</span>
          </button>
        ))}
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <div className="relative min-w-52 flex-1"><Search className="absolute left-2.5 top-2 size-4 text-subtle" /><Input className="pl-8" placeholder="Search by name, description or ID…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select className="w-40" value={agent} onChange={(e) => setAgent(e.target.value)}><option value="">All agents</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
          <Select className="w-36" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option><option value="agent">Agent runs</option><option value="delegation">Handed to another agent</option><option value="chat">Chats</option><option value="workflow">Workflow steps</option></Select>
        </div>
        {!loading && view.length === 0 ? <Empty icon={ListTodo} title="Nothing here yet" description="Tasks show up here as soon as something starts working." tips={['Run an agent from Agent Studio.', 'Ask Claude something in the Command Center.', 'Start a workflow.']} /> : (
          <Table>
            <thead><tr>
              <Th><button className="flex items-center gap-1" onClick={() => sortBy('name')}>Task <ArrowUpDown className="size-3" /></button></Th>
              <Th>Agent</Th><Th>Project</Th>
              <Th><button className="flex items-center gap-1" onClick={() => sortBy('status')}>Status <ArrowUpDown className="size-3" /></button></Th>
              <Th><button className="flex items-center gap-1" onClick={() => sortBy('created_at')}>Created <ArrowUpDown className="size-3" /></button></Th>
              <Th>Duration</Th><Th className="text-right">Actions</Th>
            </tr></thead>
            <tbody>
              {view.map((t) => (
                <tr key={t.id} className="cursor-pointer hover:bg-sunken" onClick={() => setParams({ id: t.id })}>
                  <Td><div className="max-w-md truncate font-medium">{t.name}</div><div className="font-mono text-[11px] text-subtle">{t.id.slice(0, 8)} · {t.kind}{t.parent_task_id && ' · delegated'}</div></Td>
                  <Td className="text-muted">{agentName(t.agent_id)}</Td>
                  <Td className="text-muted">{projects.find((p) => p.id === t.project_id)?.name ?? '—'}</Td>
                  <Td><StatusBadge status={t.status} /></Td>
                  <Td className="whitespace-nowrap text-muted">{timeAgo(t.created_at)}</Td>
                  <Td className="text-muted tabular-nums">{duration(t.started_at, t.finished_at)}</Td>
                  <Td className="text-right" onClick={(e) => e.stopPropagation()}>
                    {['running', 'waiting_approval'].includes(t.status) && t.kind !== 'chat' && <Button size="icon-sm" variant="ghost" onClick={() => act(t, 'pause')} title="Pause after the current step"><Pause /></Button>}
                    {t.status === 'pending' && t.started_at && <Button size="icon-sm" variant="ghost" onClick={() => act(t, 'resume')} title="Resume"><Play /></Button>}
                    {['running', 'waiting_approval', 'pending'].includes(t.status) && <Button size="icon-sm" variant="ghost" onClick={() => act(t, 'cancel')} title="Cancel"><X /></Button>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setParams({})} title={selected?.name ?? ''} wide>
        {selected && (
          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Meta k="Status" v={<StatusBadge status={selected.status} />} />
              <Meta k="Agent" v={agentName(selected.agent_id)} />
              <Meta k="Started" v={fmtDate(selected.started_at)} />
              <Meta k="Duration" v={duration(selected.started_at, selected.finished_at)} />
              <Meta k="Task ID" v={<span className="font-mono text-xs">{selected.id}</span>} />
              <Meta k="Kind" v={selected.kind} />
              <Meta k="Tokens" v={`${selected.input_tokens.toLocaleString()} in / ${selected.output_tokens.toLocaleString()} out`} />
              <Meta k="Created" v={fmtDate(selected.created_at)} />
            </div>
            {selected.description && <div><div className="mb-1 text-xs text-subtle">Input</div><Code className="whitespace-pre-wrap">{selected.description}</Code></div>}
            {selected.error && <div><div className="mb-1 text-xs text-subtle">Error</div><Code className="whitespace-pre-wrap text-danger">{selected.error}</Code></div>}
            {selected.result?.text && <div><div className="mb-1 text-xs text-subtle">Result</div><div className="rounded-md border border-border p-3"><Markdown>{selected.result.text}</Markdown></div></div>}
            {selected.progress.length > 0 && (
              <div><div className="mb-1 text-xs text-subtle">Execution timeline</div>
                <ol className="space-y-1">
                  {selected.progress.map((p, i) => (
                    <li key={i} className="flex items-center gap-2 text-xs"><Badge>{String(p.type)}</Badge>
                      <span className="truncate text-muted">{p.type === 'tool_call' ? String(p.name) : p.type === 'approval' ? String(p.title) : p.type === 'turn' ? `turn ${p.turn}` : String(p.message ?? '')}</span>
                      <span className="ml-auto text-subtle">{timeAgo(String(p.at))}</span></li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Meta({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><div className="text-[11px] text-subtle">{k}</div><div className="mt-0.5 truncate">{v}</div></div>;
}
