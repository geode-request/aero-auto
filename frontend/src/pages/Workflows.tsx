import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Workflow, Plus, Play, Trash2, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { rt } from '@/lib/runtime';
import { useTable, useRuntime } from '@/lib/hooks';
import { startWorkflow } from '@/lib/remote';
import { errMsg, timeAgo } from '@/lib/utils';
import { Button, Card, Dialog, Field, Input, Textarea, Empty, PageHeader, Switch, Badge, StatusBadge, Table, Th, Td, Select } from '@/components/ui';

interface Wf { id: string; name: string; description: string; enabled: boolean; definition: { nodes: { data: { type: string } }[] }; project_id: string | null; updated_at: string }
interface Run { id: string; workflow_id: string; status: string; created_at: string }

const STARTER = {
  nodes: [
    { id: 'trigger', type: 'aero', position: { x: 80, y: 160 }, data: { type: 'trigger.manual', label: 'Manual trigger', config: { sample_input: { text: 'Paste text here' } } } },
    { id: 'summarize', type: 'aero', position: { x: 380, y: 160 }, data: { type: 'ai.summarize', label: 'Summarize', config: { text: '{{input.text}}', length: 'short', model: 'claude-opus-5-5' }, retries: 1, timeoutSeconds: 300 } },
    { id: 'return', type: 'aero', position: { x: 680, y: 160 }, data: { type: 'output.return', label: 'Return output', config: { value: '{{previous}}' } } },
  ],
  edges: [
    { id: 'e1', source: 'trigger', target: 'summarize', sourceHandle: 'out' },
    { id: 'e2', source: 'summarize', target: 'return', sourceHandle: 'out' },
  ],
};

export default function Workflows() {
  const nav = useNavigate();
  const runtime = useRuntime();
  const [params, setParams] = useSearchParams();
  const { rows, loading } = useTable<Wf>('workflows', { order: ['updated_at', false] });
  const { rows: runs } = useTable<Run>('workflow_runs', { select: 'id, workflow_id, status, created_at', order: ['created_at', false], limit: 200 });
  const { rows: projects } = useTable<{ id: string; name: string }>('projects', { select: 'id, name', realtime: false });
  const [create, setCreate] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', project_id: '', starter: true });

  useEffect(() => { if (params.get('new')) { setCreate(true); setParams({}, { replace: true }); } }, [params, setParams]);

  const save = async () => {
    if (!form.name.trim()) return toast.error('Name is required');
    const { data, error } = await supabase.from('workflows').insert({ name: form.name, description: form.description, project_id: form.project_id || null, definition: form.starter ? STARTER : { nodes: [], edges: [] } }).select('id').single();
    if (error) return toast.error(error.message);
    nav(`/workflows/${data.id}`);
  };
  const run = async (w: Wf) => {
    try { const r = await startWorkflow(w.id, {}, runtime); toast.success(`${w.name}: ${r.message}`, { action: { label: 'View', onClick: () => nav('/executions') } }); }
    catch (e) { toast.error(errMsg(e)); }
  };
  const duplicate = async (w: Wf) => {
    const { data: full } = await supabase.from('workflows').select('*').eq('id', w.id).single();
    if (!full) return;
    const { error } = await supabase.from('workflows').insert({ name: `${full.name} copy`, description: full.description, definition: full.definition, project_id: full.project_id });
    if (error) toast.error(error.message);
  };
  const remove = async (w: Wf) => { if (confirm(`Delete workflow "${w.name}" and its run history?`)) await supabase.from('workflows').delete().eq('id', w.id); };
  const toggle = async (w: Wf, enabled: boolean) => { await supabase.from('workflows').update({ enabled }).eq('id', w.id); void rt('/api/workflows/refresh-triggers', { body: {} }).catch(() => {}); };

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Workflow} title="Workflow Studio" description="Automations you build from blocks: when something happens, do these steps. They run on your PC and keep a full history." actions={<Button onClick={() => setCreate(true)}><Plus />New workflow</Button>} />
      <Card>
        {!loading && rows.length === 0 ? <Empty icon={Workflow} title="No workflows yet" description="A workflow is a recipe: a trigger (like a time or a new file), then the steps to take." tips={['Drag blocks onto the canvas and connect them.', 'Use Claude, tools and simple if/then logic.', 'Run it by hand, on a schedule, or from a webhook.']} action={<Button onClick={() => setCreate(true)}><Plus />New workflow</Button>} /> : (
          <Table>
            <thead><tr><Th>Workflow</Th><Th>Nodes</Th><Th>Triggers</Th><Th>Last run</Th><Th>Enabled</Th><Th>Updated</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>{rows.map((w) => {
              const last = runs.find((r) => r.workflow_id === w.id);
              const triggers = [...new Set(w.definition.nodes.filter((n) => n.data.type.startsWith('trigger.')).map((n) => n.data.type.split('.')[1]))];
              return (
                <tr key={w.id} className="cursor-pointer hover:bg-sunken" onClick={() => nav(`/workflows/${w.id}`)}>
                  <Td><div className="font-medium">{w.name}</div><div className="max-w-sm truncate text-xs text-muted">{w.description || 'No description'}</div></Td>
                  <Td className="tabular-nums text-muted">{w.definition.nodes.length}</Td>
                  <Td><div className="flex flex-wrap gap-1">{triggers.map((t) => <Badge key={t}>{t.replace(/_/g, ' ')}</Badge>)}</div></Td>
                  <Td>{last ? <div className="flex items-center gap-2"><StatusBadge status={last.status} /><span className="text-xs text-subtle">{timeAgo(last.created_at)}</span></div> : <span className="text-xs text-subtle">never</span>}</Td>
                  <Td onClick={(e) => e.stopPropagation()}><Switch checked={w.enabled} onCheckedChange={(v) => toggle(w, v)} /></Td>
                  <Td className="text-muted">{timeAgo(w.updated_at)}</Td>
                  <Td className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <Button size="icon-sm" variant="ghost" onClick={() => run(w)} title="Run now"><Play /></Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => duplicate(w)} title="Duplicate"><Copy /></Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => remove(w)} title="Delete"><Trash2 /></Button>
                  </Td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
      </Card>
      <Dialog open={create} onOpenChange={setCreate} title="New workflow" footer={<><Button variant="secondary" onClick={() => setCreate(false)}>Cancel</Button><Button onClick={save}>Create and open</Button></>}>
        <div className="space-y-3">
          <Field label="Name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
          <Field label="Description"><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Project"><Select value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })}><option value="">None</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <label className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-[13px]">Start with a sample (trigger → summarize → return)<Switch checked={form.starter} onCheckedChange={(v) => setForm({ ...form, starter: v })} /></label>
        </div>
      </Dialog>
    </div>
  );
}
