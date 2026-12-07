import { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { History, X, RotateCcw, Pause } from 'lucide-react';
import { toast } from 'sonner';
import { RUN_STATUSES } from '@aero/shared';
import { rt } from '@/lib/runtime';
import { useTable } from '@/lib/hooks';
import { duration, errMsg, fmtDate, timeAgo } from '@/lib/utils';
import { Button, Card, Select, StatusBadge, Empty, PageHeader, Table, Th, Td, Dialog, Code, Badge } from '@/components/ui';

interface Run { id: string; workflow_id: string; status: string; trigger: string; input: unknown; output: unknown; error: string | null; created_at: string; started_at: string | null; finished_at: string | null }
interface Step { id: string; node_id: string; node_type: string; status: string; attempt: number; input: unknown; output: { value?: unknown } | null; error: string | null; logs: string[]; started_at: string | null; finished_at: string | null }

export default function Executions() {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('');
  const [wf, setWf] = useState('');
  const filters: [string, 'eq', string][] = [];
  if (status) filters.push(['status', 'eq', status]);
  if (wf) filters.push(['workflow_id', 'eq', wf]);
  const { rows, loading } = useTable<Run>('workflow_runs', { filters, order: ['created_at', false], limit: 300 });
  const { rows: workflows } = useTable<{ id: string; name: string }>('workflows', { select: 'id, name', realtime: false });
  const sel = params.get('run');
  const { rows: steps } = useTable<Step>('workflow_run_steps', { filters: [['run_id', 'eq', sel]], order: ['started_at', true], enabled: Boolean(sel) });
  const run = rows.find((r) => r.id === sel);
  const name = (id: string) => workflows.find((w) => w.id === id)?.name ?? 'Deleted workflow';
  const act = async (id: string, a: string) => { try { await rt(`/api/runs/${id}/${a}`, { body: {} }); } catch (e) { toast.error(errMsg(e)); } };

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={History} title="Execution History" description="Every time a workflow ran: what each step did, what it produced, and where it stopped if something failed." />
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <Select className="w-48" value={wf} onChange={(e) => setWf(e.target.value)}><option value="">All workflows</option>{workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
          <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{RUN_STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
        </div>
        {!loading && rows.length === 0 ? <Empty icon={History} title="No runs yet" description="When a workflow runs, by hand, on a schedule, from a webhook or a file change, it shows up here." /> : (
          <Table>
            <thead><tr><Th>Workflow</Th><Th>Trigger</Th><Th>Status</Th><Th>Started</Th><Th>Duration</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-sunken" onClick={() => setParams({ run: r.id })}>
                <Td><div className="font-medium">{name(r.workflow_id)}</div><div className="font-mono text-[11px] text-subtle">{r.id.slice(0, 8)}</div></Td>
                <Td><Badge>{r.trigger}</Badge></Td>
                <Td><StatusBadge status={r.status} />{r.error && <div className="mt-0.5 max-w-xs truncate text-xs text-danger">{r.error}</div>}</Td>
                <Td className="whitespace-nowrap text-muted">{timeAgo(r.created_at)}</Td>
                <Td className="tabular-nums text-muted">{duration(r.started_at, r.finished_at)}</Td>
                <Td className="whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                  {['running', 'waiting_approval'].includes(r.status) && <Button size="icon-sm" variant="ghost" title="Pause" onClick={() => act(r.id, 'pause')}><Pause /></Button>}
                  {['paused', 'interrupted', 'failed'].includes(r.status) && <Button size="icon-sm" variant="ghost" title="Resume from last completed step" onClick={() => act(r.id, 'resume')}><RotateCcw /></Button>}
                  {['queued', 'running', 'waiting_approval', 'paused'].includes(r.status) && <Button size="icon-sm" variant="ghost" title="Cancel" onClick={() => act(r.id, 'cancel')}><X /></Button>}
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>

      <Dialog open={!!run} onOpenChange={(o) => !o && setParams({})} title={run ? `${name(run.workflow_id)} · ${run.id.slice(0, 8)}` : ''} wide>
        {run && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-3"><StatusBadge status={run.status} /><span>{fmtDate(run.started_at)}</span><span className="text-subtle">{duration(run.started_at, run.finished_at)}</span>
              <Link className="ml-auto text-accent" to={`/workflows/${run.workflow_id}`}>Open in editor</Link></div>
            {run.error && <Code className="whitespace-pre-wrap text-danger">{run.error}</Code>}
            <div className="grid gap-3 md:grid-cols-2">
              <div><div className="mb-1 text-subtle">Input</div><Code className="max-h-40">{JSON.stringify(run.input, null, 2)}</Code></div>
              <div><div className="mb-1 text-subtle">Output</div><Code className="max-h-40 whitespace-pre-wrap">{JSON.stringify(run.output, null, 2)}</Code></div>
            </div>
            <div>
              <div className="mb-1 text-subtle">Steps</div>
              <div className="space-y-2">
                {steps.map((s) => (
                  <details key={s.id} className="rounded-md border border-border">
                    <summary className="flex cursor-pointer items-center gap-2 px-3 py-2"><StatusBadge status={s.status} /><span className="font-medium">{s.node_id}</span><span className="text-subtle">{s.node_type}</span>
                      {s.attempt > 1 && <Badge tone="warn">attempt {s.attempt}</Badge>}<span className="ml-auto text-subtle">{duration(s.started_at, s.finished_at)}</span></summary>
                    <div className="space-y-2 border-t border-border p-3">
                      {s.error && <Code className="whitespace-pre-wrap text-danger">{s.error}</Code>}
                      <Code className="max-h-40">{JSON.stringify(s.input, null, 2)}</Code>
                      <Code className="max-h-56 whitespace-pre-wrap">{typeof s.output?.value === 'string' ? s.output.value : JSON.stringify(s.output?.value, null, 2)}</Code>
                      {s.logs?.length > 0 && <Code className="max-h-32">{s.logs.join('\n')}</Code>}
                    </div>
                  </details>
                ))}
                {steps.length === 0 && <div className="text-muted">No steps recorded yet.</div>}
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
