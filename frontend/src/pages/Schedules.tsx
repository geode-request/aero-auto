import { useEffect, useState } from 'react';
import { CalendarClock, Plus, Play, Trash2, Pencil } from 'lucide-react';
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
    if (!edit?.name || !edit.target_id) return toast.error('Name and target are required');
    const { id, next_run_at: _n, last_run_at: _l, last_status: _s, last_error: _e, run_count: _c, ...row } = edit as Schedule;
    const clean = { ...row, cron: row.kind === 'cron' ? row.cron : null, run_at: row.kind === 'once' ? row.run_at : null, interval_seconds: row.kind === 'interval' ? row.interval_seconds : null, next_run_at: null };
    const { error } = id ? await supabase.from('schedules').update(clean).eq('id', id) : await supabase.from('schedules').insert(clean);
    if (error) return toast.error(error.message);
    toast.success('Schedule saved — the runtime computes the next run within 15 s');
    setEdit(null);
  };
  const runNow = async (s: Schedule) => { try { await rt(`/api/schedules/${s.id}/run`, { body: {} }); toast.success('Dispatched'); } catch (e) { toast.error(errMsg(e)); } };
  const targetName = (s: Schedule) => (s.target_type === 'workflow' ? workflows : agents).find((x) => x.id === s.target_id)?.name ?? 'missing';
  const describe = (s: Schedule) => s.kind === 'cron' ? <span className="font-mono">{s.cron}</span> : s.kind === 'interval' ? `every ${Math.round((s.interval_seconds ?? 0) / 60)} min` : `once at ${fmtDate(s.run_at)}`;

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader title="Scheduled Tasks" description="Persistent schedules for workflows and agents. They live in Supabase and survive restarts." actions={<Button onClick={() => setEdit(blank())}><Plus />New schedule</Button>} />
      {!runtime.online && <Note className="mb-4">The local runtime is offline, so schedules won't fire until it starts. Due schedules fire on the runtime's next tick.</Note>}
      <Card>
        {!loading && rows.length === 0 ? <Empty icon={CalendarClock} title="No schedules" description="Run workflows or agents on a cron expression, an interval, or once at a set time." action={<Button onClick={() => setEdit(blank())}><Plus />New schedule</Button>} /> : (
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
        <CardHeader title="Schedule history" description="Firing and failure events from the audit log" />
        {history.length === 0 ? <div className="p-4 text-xs text-muted">No schedule has fired yet.</div> : (
          <ul className="divide-y divide-border">{history.map((h) => <li key={h.id} className="flex justify-between gap-3 px-4 py-2 text-xs"><span className={h.level === 'error' ? 'text-danger' : ''}>{h.message}</span><span className="shrink-0 text-subtle">{fmtDate(h.created_at)}</span></li>)}</ul>
        )}
      </Card>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit schedule' : 'New schedule'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Target type"><Select value={edit.target_type} onChange={(e) => setEdit({ ...edit, target_type: e.target.value as 'workflow', target_id: '' })}><option value="workflow">Workflow</option><option value="agent">Agent</option></Select></Field>
              <Field label="Target"><Select value={edit.target_id} onChange={(e) => setEdit({ ...edit, target_id: e.target.value })}><option value="">Choose…</option>{(edit.target_type === 'workflow' ? workflows : agents).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
            </div>
            {edit.target_type === 'agent' && <Field label="Agent task prompt"><Textarea rows={3} value={String(edit.payload?.prompt ?? '')} onChange={(e) => setEdit({ ...edit, payload: { ...edit.payload, prompt: e.target.value } })} /></Field>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kind"><Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as 'cron' })}><option value="cron">Recurring (cron)</option><option value="interval">Recurring (interval)</option><option value="once">One time</option></Select></Field>
              <Field label="Time zone"><Input value={edit.timezone} onChange={(e) => setEdit({ ...edit, timezone: e.target.value })} /></Field>
            </div>
            {edit.kind === 'cron' && <Field label="Cron expression" hint="min hour day month weekday"><Input className="font-mono" value={edit.cron ?? ''} onChange={(e) => setEdit({ ...edit, cron: e.target.value })} /></Field>}
            {edit.kind === 'interval' && <Field label="Every (minutes)" hint="minimum 1"><Input type="number" min={1} value={Math.round((edit.interval_seconds ?? 3600) / 60)} onChange={(e) => setEdit({ ...edit, interval_seconds: Math.max(60, Number(e.target.value) * 60) })} /></Field>}
            {edit.kind === 'once' && <Field label="Run at"><Input type="datetime-local" value={edit.run_at ? new Date(edit.run_at).toISOString().slice(0, 16) : ''} onChange={(e) => setEdit({ ...edit, run_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>}
            {preview.length > 0 && <Note>Upcoming: {preview.map((p) => fmtDate(p)).join(' · ')}</Note>}
          </div>
        )}
      </Dialog>
    </div>
  );
}
