import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bot, Code2, PenLine, Search, Kanban, LineChart, Workflow, Play, Pencil, Trash2, Plus, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { AGENT_TEMPLATES, MODELS, EFFORTS, type AgentPermissions } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { rt } from '@/lib/runtime';
import { useTable } from '@/lib/hooks';
import { errMsg, timeAgo } from '@/lib/utils';
import { Button, Card, Dialog, Field, Input, Textarea, Select, Switch, StatusBadge, Empty, PageHeader, Badge, Note } from '@/components/ui';

export interface Agent {
  id: string; name: string; description: string; icon: string; role: string; system_prompt: string; model: string; effort: string;
  mcp_server_ids: string[]; allowed_tools: string[]; project_ids: string[]; can_delegate_to: string[]; permissions: AgentPermissions;
  max_turns: number; max_output_tokens: number; daily_token_limit: number | null; status: string; template: string | null; updated_at: string;
}

export const AGENT_ICONS: Record<string, typeof Bot> = { bot: Bot, code: Code2, 'pen-line': PenLine, search: Search, kanban: Kanban, 'chart-line': LineChart, workflow: Workflow };

const blank = (): Partial<Agent> => ({
  name: '', description: '', icon: 'bot', role: '', system_prompt: '', model: MODELS[0].id, effort: 'medium',
  mcp_server_ids: [], allowed_tools: [], project_ids: [], can_delegate_to: [],
  permissions: { file_read: false, file_write: false, terminal: false, auto_approve_reads: false },
  max_turns: 12, max_output_tokens: 16000, daily_token_limit: null,
});

function MultiPick({ options, value, onChange, empty }: { options: { id: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; empty: string }) {
  if (!options.length) return <div className="text-xs text-subtle">{empty}</div>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.id);
        return <button type="button" key={o.id} onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
          className={`rounded-md border px-2 py-1 text-xs ${on ? 'border-accent bg-accent-soft text-accent' : 'border-border text-muted hover:border-border-strong'}`}>{o.label}</button>;
      })}
    </div>
  );
}

export default function AgentStudio() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const { rows: agents, loading } = useTable<Agent>('agents', { order: ['created_at', true] });
  const { rows: servers } = useTable<{ id: string; name: string }>('mcp_servers', { select: 'id, name', realtime: false });
  const { rows: projects } = useTable<{ id: string; name: string }>('projects', { select: 'id, name', realtime: false });
  const { rows: tools } = useTable<{ id: string; name: string; server_id: string }>('mcp_tools', { select: 'id, name, server_id', realtime: false });
  const [edit, setEdit] = useState<Partial<Agent> | null>(null);
  const [run, setRun] = useState<Agent | null>(null);
  const [prompt, setPrompt] = useState('');
  const [runProject, setRunProject] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (params.get('new')) { setEdit(blank()); setParams({}, { replace: true }); } }, [params, setParams]);

  const save = async () => {
    if (!edit?.name?.trim()) return toast.error('Name is required');
    setSaving(true);
    const { id, status: _s, updated_at: _u, ...row } = edit as Agent;
    const { error } = id ? await supabase.from('agents').update(row).eq('id', id) : await supabase.from('agents').insert(row);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(id ? 'Agent updated' : 'Agent created');
    setEdit(null);
  };
  const remove = async (a: Agent) => {
    if (!confirm(`Delete agent "${a.name}"? Its task history is kept.`)) return;
    const { error } = await supabase.from('agents').delete().eq('id', a.id);
    if (error) toast.error(error.message);
  };
  const fromTemplate = (t: (typeof AGENT_TEMPLATES)[number]) => setEdit({ ...blank(), ...t, permissions: { ...t.permissions } } as Partial<Agent>);
  const start = async () => {
    if (!run || !prompt.trim()) return;
    try {
      const r = await rt<{ task_id: string }>(`/api/agents/${run.id}/run`, { body: { prompt, project_id: runProject || null } });
      toast.success(`${run.name} started`, { action: { label: 'Watch', onClick: () => nav(`/activity/agents?id=${r.task_id}`) } });
      setRun(null); setPrompt('');
    } catch (e) { toast.error(errMsg(e)); }
  };
  const setPerm = (k: keyof AgentPermissions, v: boolean) => setEdit((e) => ({ ...e!, permissions: { ...e!.permissions!, [k]: v } }));
  const toolOptions = tools.filter((t) => !edit?.mcp_server_ids?.length || edit.mcp_server_ids.includes(t.server_id))
    .map((t) => ({ id: t.name, label: `${servers.find((s) => s.id === t.server_id)?.name ?? '?'} · ${t.name}` }));

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Bot} title="Agent Studio" description="Agents are helpers with their own job description. Give one instructions, pick what it may use, and run it whenever you like." actions={<Button onClick={() => setEdit(blank())}><Plus />New agent</Button>} />

      <div className="mb-6">
        <div className="mb-2 text-xs font-medium text-muted">Start from a template</div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
          {AGENT_TEMPLATES.map((t) => {
            const Icon = AGENT_ICONS[t.icon] ?? Bot;
            return (
              <button key={t.template} onClick={() => fromTemplate(t)} className="rounded-lg border border-border bg-elev p-3 text-left transition-colors hover:border-border-strong hover:bg-sunken">
                <Icon className="size-4 text-accent" />
                <div className="mt-2 text-[13px] font-medium">{t.name}</div>
                <div className="mt-0.5 line-clamp-2 text-xs text-muted">{t.description}</div>
              </button>
            );
          })}
        </div>
      </div>

      {!loading && agents.length === 0 ? (
        <Card><Empty icon={Bot} title="No agents yet" description="Pick a template above to start fast, or make your own." tips={['Give it a clear job, like “Review my pull requests”.', 'Choose which tools and folders it may use.', 'Anything risky still waits for your OK.']} action={<Button onClick={() => setEdit(blank())}><Plus />New agent</Button>} /></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {agents.map((a) => {
            const Icon = AGENT_ICONS[a.icon] ?? Bot;
            return (
              <Card key={a.id} className="flex flex-col p-4 animate-in">
                <div className="flex items-start gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-sunken"><Icon className="size-4 text-accent" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2"><span className="truncate text-[13px] font-semibold">{a.name}</span><StatusBadge status={a.status} /></div>
                    <div className="text-xs text-muted">{a.role || 'No role'}</div>
                  </div>
                </div>
                <p className="mt-3 line-clamp-2 min-h-8 text-xs text-muted">{a.description || 'No description.'}</p>
                <div className="mt-3 flex flex-wrap gap-1">
                  <Badge>{MODELS.find((m) => m.id === a.model)?.label ?? a.model}</Badge>
                  <Badge>effort {a.effort}</Badge>
                  {a.permissions.file_write && <Badge tone="warn">writes files</Badge>}
                  {a.permissions.terminal && <Badge tone="warn">terminal</Badge>}
                  {a.can_delegate_to.length > 0 && <Badge tone="accent">delegates</Badge>}
                </div>
                <div className="mt-4 flex items-center gap-1.5 border-t border-border pt-3">
                  <Button size="sm" onClick={() => setRun(a)}><Play />Run</Button>
                  <Button size="sm" variant="secondary" onClick={() => setEdit({ ...a })}><Pencil />Edit</Button>
                  <Button size="sm" variant="ghost" title="Duplicate" onClick={() => { const { id: _i, ...rest } = a; setEdit({ ...rest, name: `${a.name} copy` }); }}><Copy /></Button>
                  <span className="ml-auto text-[11px] text-subtle">{timeAgo(a.updated_at)}</span>
                  <Button size="icon-sm" variant="ghost" onClick={() => remove(a)} aria-label="Delete"><Trash2 /></Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit agent' : 'New agent'} wide
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button loading={saving} onClick={save}>Save agent</Button></>}>
        {edit && (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Role"><Input value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })} placeholder="e.g. Senior researcher" /></Field>
            <Field label="Description" className="md:col-span-2"><Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="System instructions" className="md:col-span-2"><Textarea rows={6} value={edit.system_prompt} onChange={(e) => setEdit({ ...edit, system_prompt: e.target.value })} /></Field>
            <Field label="Icon"><Select value={edit.icon} onChange={(e) => setEdit({ ...edit, icon: e.target.value })}>{Object.keys(AGENT_ICONS).map((k) => <option key={k}>{k}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Model"><Select value={edit.model} onChange={(e) => setEdit({ ...edit, model: e.target.value })}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></Field>
              <Field label="Effort"><Select value={edit.effort} onChange={(e) => setEdit({ ...edit, effort: e.target.value })}>{EFFORTS.map((x) => <option key={x}>{x}</option>)}</Select></Field>
            </div>
            <Field label="MCP servers" hint="none selected = no MCP tools" className="md:col-span-2">
              <MultiPick options={servers.map((s) => ({ id: s.id, label: s.name }))} value={edit.mcp_server_ids ?? []} onChange={(v) => setEdit({ ...edit, mcp_server_ids: v })} empty="No MCP servers registered yet (MCP Hub)." />
            </Field>
            <Field label="Allowed tools" hint="none selected = all tools of the chosen servers" className="md:col-span-2">
              <MultiPick options={[...toolOptions, { id: 'workspace_list', label: 'workspace_list' }, { id: 'workspace_read', label: 'workspace_read' }, { id: 'workspace_write', label: 'workspace_write' }, { id: 'run_command', label: 'run_command' }]} value={edit.allowed_tools ?? []} onChange={(v) => setEdit({ ...edit, allowed_tools: v })} empty="" />
            </Field>
            <Field label="Project access" hint="none selected = any project" className="md:col-span-2">
              <MultiPick options={projects.map((p) => ({ id: p.id, label: p.name }))} value={edit.project_ids ?? []} onChange={(v) => setEdit({ ...edit, project_ids: v })} empty="No projects yet." />
            </Field>
            <Field label="Can delegate to" className="md:col-span-2">
              <MultiPick options={agents.filter((a) => a.id !== edit.id).map((a) => ({ id: a.id, label: a.name }))} value={edit.can_delegate_to ?? []} onChange={(v) => setEdit({ ...edit, can_delegate_to: v })} empty="Create more agents to enable delegation." />
            </Field>
            <div className="space-y-2 md:col-span-2">
              <div className="text-xs font-medium text-muted">Execution permissions</div>
              {([['file_read', 'Read files in authorized workspaces'], ['auto_approve_reads', 'Read without asking each time'], ['file_write', 'Write files (each write needs approval)'], ['terminal', 'Run commands (each command needs approval)']] as const).map(([k, label]) => (
                <label key={k} className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-[13px]">{label}<Switch checked={Boolean(edit.permissions?.[k])} onCheckedChange={(v) => setPerm(k, v)} /></label>
              ))}
            </div>
            <Field label="Max turns per task"><Input type="number" min={1} max={100} value={edit.max_turns} onChange={(e) => setEdit({ ...edit, max_turns: Number(e.target.value) })} /></Field>
            <Field label="Max output tokens per turn"><Input type="number" min={256} max={128000} value={edit.max_output_tokens} onChange={(e) => setEdit({ ...edit, max_output_tokens: Number(e.target.value) })} /></Field>
            <Field label="Daily token limit" hint="blank = unlimited"><Input type="number" min={0} value={edit.daily_token_limit ?? ''} onChange={(e) => setEdit({ ...edit, daily_token_limit: e.target.value ? Number(e.target.value) : null })} /></Field>
          </div>
        )}
      </Dialog>

      <Dialog open={!!run} onOpenChange={(o) => !o && setRun(null)} title={`Run ${run?.name ?? ''}`} description="It runs in the background on your PC. Follow along in Agent Activity."
        footer={<><Button variant="secondary" onClick={() => setRun(null)}>Cancel</Button><Button onClick={start} disabled={!prompt.trim()}><Play />Start task</Button></>}>
        <div className="space-y-3">
          <Field label="Task"><Textarea rows={5} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe what the agent should do…" /></Field>
          <Field label="Project"><Select value={runProject} onChange={(e) => setRunProject(e.target.value)}><option value="">None</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <Note>Sensitive actions (writes, commands, MCP tools that need approval) pause the task until you approve them.</Note>
        </div>
      </Dialog>
    </div>
  );
}
