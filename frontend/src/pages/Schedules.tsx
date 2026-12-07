import { useEffect, useState } from 'react';
import { CalendarClock, Plus, Play, Trash2, Pencil } from 'lucide-react';
import { cronText, CRON_PRESETS } from '@/lib/cron';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { rt } from '@/lib/runtime';
import { useTable, useRuntime } from '@/lib/hooks';
import { errMsg, fmtDate, timeAgo } from '@/lib/utils';
import { Button, Card, Dialog, Field, Input, Textarea, Select, Switch, Empty, PageHeader, Table, Th, Td, Badge, Note, CardHeader } from '@/components/ui';

interface Schedule {
  id: string; name: string; kind: 'once' | 'cron' | 'interval'; cron: string | null; run_at: string | null; interval_seconds: number | null; timezone: string;
  target_type: 'workflow' | 'agent'; target_id: string; payload: Record<string, unknown>; enabled: boolean; next_run_at: string | null;
  last_run_at: string | null; last_status: string | null; last_error: string | null; run_count: number;
}
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const every = (sec: number | null) => { const m = Math.round((sec ?? 0) / 60); return m % 60 === 0 && m >= 60 ? `Every ${m / 60 === 1 ? 'hour' : `${m / 60} hours`}` : `Every ${m} min`; };
/** ISO string -> value for <input type="datetime-local"> in the visitor's own time zone. */
const toLocalInput = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const blank = (): Partial<Schedule> => ({ name: '', kind: 'cron', cron: '0 9 * * 1-5', interval_seconds: 3600, run_at: null, timezone: tz, target_type: 'workflow', target_id: '', payload: {}, enabled: true });

export default function Schedules() {
  const { rows, loading } = useTable<Schedule>('schedules', { order: ['next_run_at', true] });
  const { rows: workflows } = useTable<{ id: string; name: string }>('workflows', { select: 'id, name', realtime: false });
  const { rows: agents } = useTable<{ id: string; name: string }>('agents', { select: 'id, name', realtime: false });
  const { rows: history } = useTable<{ id: number; message: string; level: string; created_at: string }>('activity_log', { filters: [['category', 'eq', 'schedule']], order: ['created_at', false], limit: 30 });
  const runtime = useRuntime();
  const [edit, setEdit] = useState<Partial<Schedule> | null>(null);
  const [preview, setPreview] = useState<string[]>([]);

  useEffect(() => {
    if (!edit || !runtime.online) { setPreview([]); return; }
    const t = setTimeout(() => {
      rt<{ upcoming: string[] }>('/api/schedules/preview', { body: edit }).then((r) => setPreview(r.upcoming)).catch(() => setPreview([]));
    }, 300);
    return () => clearTimeout(t);
  }, [edit, runtime.online]);

  const save = async () => {
    if (!edit?.name || !edit.target_id) return toast.error(`Give it a name and choose a ${edit?.target_type === 'agent' ? 'agent' : 'workflow'}`);
    const { id, next_run_at: _n, last_run_at: _l, last_status: _s, last_error: _e, run_count: _c, ...row } = edit as Schedule;
    const clean = { ...row, cron: row.kind === 'cron' ? row.cron : null, run_at: row.kind === 'once' ? row.run_at : null, interval_seconds: row.kind === 'interval' ? row.interval_seconds : null, next_run_at: null };
    const { error } = id ? await supabase.from('schedules').update(clean).eq('id', id) : await supabase.from('schedules').insert(clean);
    if (error) return toast.error(error.message);
    toast.success('Schedule saved. Aero works out the next run within 15 seconds.');
    setEdit(null);
  };
  const runNow = async (s: Schedule) => { try { await rt(`/api/schedules/${s.id}/run`, { body: {} }); toast.success('Dispatched'); } catch (e) { toast.error(errMsg(e)); } };
  const targetName = (s: Schedule) => (s.target_type === 'workflow' ? workflows : agents).find((x) => x.id === s.target_id)?.name ?? 'missing';
  const describe = (s: Schedule) => s.kind === 'cron' ? (cronText(s.cron) ? <span title={s.cron ?? ''}>{cronText(s.cron)}</span> : <span className="font-mono">{s.cron}</span>) : s.kind === 'interval' ? every(s.interval_seconds) : `Once, ${fmtDate(s.run_at)}`;

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={CalendarClock} title="Scheduled Tasks" description="Run a workflow or an agent automatically: every morning, every hour, or once at a set time. Schedules are saved to your account and keep working after a restart." actions={<Button onClick={() => setEdit(blank())}><Plus />New schedule</Button>} />
      {!runtime.online && <Note className="mb-4">Your PC isn't connected, so schedules are paused. Anything that was due runs as soon as Aero starts on your PC again.</Note>}
      <Card>
        {!loading && rows.length === 0 ? <Empty icon={CalendarClock} title="No schedules yet" description="Tell Aero when to run something and it will do it for you, as long as your PC is on." action={<Button onClick={() => setEdit(blank())}><Plus />New schedule</Button>} /> : (
          <Table>
            <thead><tr><Th>Name</Th><Th>Target</Th><Th>When</Th><Th>Next run</Th><Th>Last run</Th><Th>Runs</Th><Th>Enabled</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.id} className="hover:bg-sunken">
                <Td className="font-medium">{s.name}</Td>
                <Td><Badge>{s.target_type}</Badge> <span className="text-muted">{targetName(s)}</span></Td>
                <Td className="text-xs text-muted">{describe(s)}<div className="text-subtle">{s.timezone}</div></Td>
                <Td className="whitespace-nowrap text-xs">{s.enabled && s.next_run_at ? <>{fmtDate(s.next_run_at)}<div className="text-subtle">{timeAgo(s.next_run_at)}</div></> : '—'}</Td>
                <Td className="text-xs">{s.last_run_at ? <>{timeAgo(s.last_run_at)} {s.last_status && <Badge tone={s.last_status === 'failed' ? 'danger' : 'success'}>{s.last_status}</Badge>}</> : '—'}{s.last_error && <div className="max-w-48 truncate text-danger" title={s.last_error}>{s.last_error}</div>}</Td>
                <Td className="tabular-nums text-muted">{s.run_count}</Td>
                <Td><Switch checked={s.enabled} onCheckedChange={(v) => supabase.from('schedules').update({ enabled: v, next_run_at: null }).eq('id', s.id)} /></Td>
                <Td className="whitespace-nowrap text-right">
                  <Button size="icon-sm" variant="ghost" onClick={() => runNow(s)} title="Run now"><Play /></Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => setEdit({ ...s })} title="Edit"><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" onClick={() => confirm('Delete schedule?') && supabase.from('schedules').delete().eq('id', s.id)} title="Delete"><Trash2 /></Button>
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
      <Card className="mt-4">
        <CardHeader title="Recent runs" description="When each schedule started, and anything that went wrong" />
        {history.length === 0 ? <div className="p-4 text-xs text-muted">No schedule has fired yet.</div> : (
          <ul className="divide-y divide-border">{history.map((h) => <li key={h.id} className="flex justify-between gap-3 px-4 py-2 text-xs"><span className={h.level === 'error' ? 'text-danger' : ''}>{h.message}</span><span className="shrink-0 text-subtle">{fmtDate(h.created_at)}</span></li>)}</ul>
        )}
      </Card>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit schedule' : 'New schedule'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="What to run"><Select value={edit.target_type} onChange={(e) => setEdit({ ...edit, target_type: e.target.value as 'workflow', target_id: '' })}><option value="workflow">Workflow</option><option value="agent">Agent</option></Select></Field>
              <Field label={edit.target_type === 'agent' ? 'Agent' : 'Workflow'}><Select value={edit.target_id} onChange={(e) => setEdit({ ...edit, target_id: e.target.value })}><option value="">Choose…</option>{(edit.target_type === 'workflow' ? workflows : agents).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
            </div>
            {edit.target_type === 'agent' && <Field label="What should the agent do?"><Textarea rows={3} value={String(edit.payload?.prompt ?? '')} onChange={(e) => setEdit({ ...edit, payload: { ...edit.payload, prompt: e.target.value } })} /></Field>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="How often"><Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as 'cron' })}><option value="cron">On a calendar (days and times)</option><option value="interval">Every few minutes or hours</option><option value="once">Just once</option></Select></Field>
              <Field label="Time zone"><Input value={edit.timezone} onChange={(e) => setEdit({ ...edit, timezone: e.target.value })} /></Field>
            </div>
            {edit.kind === 'cron' && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">{CRON_PRESETS.map((p) => (
                  <button key={p.cron} type="button" onClick={() => setEdit({ ...edit, cron: p.cron })}
                    className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors', edit.cron === p.cron ? 'border-accent bg-accent-soft text-fg' : 'border-border text-muted hover:text-fg')}>{p.label}</button>
                ))}</div>
                <Field label="Cron expression" hint="advanced: minute hour day month weekday"><Input className="font-mono" value={edit.cron ?? ''} onChange={(e) => setEdit({ ...edit, cron: e.target.value })} /></Field>
                <div className="text-xs text-muted">{cronText(edit.cron) ? <>Runs: <span className="font-medium text-fg">{cronText(edit.cron)}</span></> : 'Custom timing. See the upcoming runs below to check it.'}</div>
              </div>
            )}
            {edit.kind === 'interval' && <Field label="Every (minutes)" hint="minimum 1"><Input type="number" min={1} value={Math.round((edit.interval_seconds ?? 3600) / 60)} onChange={(e) => setEdit({ ...edit, interval_seconds: Math.max(60, Number(e.target.value) * 60) })} /></Field>}
            {edit.kind === 'once' && <Field label="Run at"><Input type="datetime-local" value={edit.run_at ? toLocalInput(edit.run_at) : ''} onChange={(e) => setEdit({ ...edit, run_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>}
            {preview.length > 0 && <Note>Next runs: {preview.map((p) => fmtDate(p)).join(' · ')}</Note>}
          </div>
        )}
      </Dialog>
    </div>
  );
}
