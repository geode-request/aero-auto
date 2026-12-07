import { useCallback, useEffect, useMemo, useState, memo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ReactFlow, Background, Controls, MiniMap, Handle, Position, addEdge, useNodesState, useEdgesState, ReactFlowProvider, useReactFlow,
  type Node, type Edge, type Connection, type NodeProps,
} from '@xyflow/react';
import * as Icons from 'lucide-react';
import { ArrowLeft, Save, Play, Copy, Trash2, AlertTriangle, Pause, X, RotateCcw, Webhook } from 'lucide-react';
import { toast } from 'sonner';
import { NODE_SPECS, NODE_SPEC_BY_TYPE, nodeOutputs, validateWorkflow, type WorkflowNodeData, type ConfigField, type WorkflowDefinition } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { rt } from '@/lib/runtime';
import { useTable, useRuntime } from '@/lib/hooks';
import { startWorkflow } from '@/lib/remote';
import { cn, duration, errMsg, timeAgo } from '@/lib/utils';
import { Button, Input, Textarea, Select, Switch, Field, StatusBadge, Badge, Dialog, Code, Note } from '@/components/ui';

type FlowData = WorkflowNodeData & { status?: string } & Record<string, unknown>;
type FlowNode = Node<FlowData>;

const CAT_COLOR: Record<string, string> = { trigger: '#3ccf7e', ai: '#7aa2ff', mcp: '#c084fc', logic: '#f0b429', data: '#38bdf8', output: '#fb7185' };
const CATS = ['trigger', 'ai', 'mcp', 'logic', 'data', 'output'] as const;

function NodeIcon({ name, className }: { name: string; className?: string }) {
  const I = (Icons as unknown as Record<string, Icons.LucideIcon>)[name] ?? Icons.Box;
  return <I className={className} />;
}

const AeroNode = memo(({ data, selected }: NodeProps<FlowNode>) => {
  const spec = NODE_SPEC_BY_TYPE[data.type];
  const outs = nodeOutputs(data.type, data.config ?? {});
  const color = CAT_COLOR[spec?.category ?? 'logic'];
  return (
    <div className={cn('min-w-[190px] rounded-lg border bg-elev shadow-sm transition-shadow', selected ? 'border-accent shadow-lg' : 'border-border-strong')}>
      {spec?.category !== 'trigger' && <Handle type="target" position={Position.Left} style={{ width: 9, height: 9 }} />}
      <div className="flex items-center gap-2 px-3 py-2">
        <div className="grid size-6 place-items-center rounded" style={{ background: `${color}22`, color }}><NodeIcon name={spec?.icon ?? 'Box'} className="size-3.5" /></div>
        <div className="min-w-0">
          <div className="truncate text-[12.5px] font-medium">{data.label}</div>
          <div className="text-[10.5px] text-subtle">{spec?.label ?? data.type}</div>
        </div>
        {data.status && <span className="ml-auto"><StatusBadge status={data.status} /></span>}
      </div>
      {outs.length > 1 ? (
        <div className="border-t border-border py-1">
          {outs.map((o) => (
            <div key={o} className="relative pr-4 text-right text-[10.5px] text-muted">{o}
              <Handle id={o} type="source" position={Position.Right} style={{ width: 8, height: 8, top: '50%' }} />
            </div>
          ))}
        </div>
      ) : <Handle id="out" type="source" position={Position.Right} style={{ width: 9, height: 9 }} />}
    </div>
  );
});
AeroNode.displayName = 'AeroNode';
const nodeTypes = { aero: AeroNode };

interface RunRow { id: string; status: string; trigger: string; error: string | null; output: unknown; created_at: string; started_at: string | null; finished_at: string | null }
interface StepRow { node_id: string; status: string; attempt: number; output: { value?: unknown } | null; error: string | null; logs: string[]; input: unknown; started_at: string | null; finished_at: string | null }

function Editor() {
  const { id } = useParams();
  const nav = useNavigate();
  const runtime = useRuntime();
  const flow = useReactFlow();
  const [wf, setWf] = useState<{ name: string; description: string; enabled: boolean; webhook_secret: string } | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const [runInput, setRunInput] = useState('{}');
  const [activeRun, setActiveRun] = useState<string | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const [webhookOpen, setWebhookOpen] = useState(false);
  const { rows: runs } = useTable<RunRow>('workflow_runs', { filters: [['workflow_id', 'eq', id]], order: ['created_at', false], limit: 15 });
  const { rows: steps } = useTable<StepRow>('workflow_run_steps', { filters: [['run_id', 'eq', activeRun]], enabled: Boolean(activeRun) });
  const { rows: agents } = useTable<{ id: string; name: string }>('agents', { select: 'id, name', realtime: false });
  const { rows: servers } = useTable<{ id: string; name: string; status: string }>('mcp_servers', { select: 'id, name, status' });
  const { rows: tools } = useTable<{ server_id: string; name: string }>('mcp_tools', { select: 'server_id, name', realtime: false });

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.from('workflows').select('*').eq('id', id).single();
      if (error || !data) { toast.error('Workflow not found'); nav('/workflows'); return; }
      setWf({ name: data.name, description: data.description, enabled: data.enabled, webhook_secret: data.webhook_secret });
      const def = data.definition as WorkflowDefinition;
      setNodes(def.nodes.map((n) => ({ ...n, type: 'aero' })) as FlowNode[]);
      setEdges(def.edges.map((e) => ({ ...e, animated: false })) as Edge[]);
    })();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!activeRun && runs[0]) setActiveRun(runs[0].id); }, [runs, activeRun]);
  // overlay step statuses of the selected run on the canvas
  useEffect(() => {
    const by = new Map(steps.map((s) => [s.node_id, s.status]));
    setNodes((ns) => ns.map((n) => (n.data.status === by.get(n.id) ? n : { ...n, data: { ...n.data, status: by.get(n.id) } })));
  }, [steps, setNodes]);

  const definition = useCallback((): WorkflowDefinition => ({
    nodes: nodes.map((n) => ({ id: n.id, type: 'aero', position: n.position, data: { type: n.data.type, label: n.data.label, config: n.data.config, retries: n.data.retries, timeoutSeconds: n.data.timeoutSeconds } })),
    edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? 'out', targetHandle: e.targetHandle ?? null })),
  }), [nodes, edges]);
  const problems = useMemo(() => validateWorkflow(definition()), [definition]);

  const save = async () => {
    if (!wf) return;
    setSaving(true);
    const { error } = await supabase.from('workflows').update({ name: wf.name, description: wf.description, enabled: wf.enabled, definition: definition() }).eq('id', id);
    setSaving(false);
    if (error) return toast.error(error.message);
    setDirty(false);
    toast.success('Workflow saved');
    void rt('/api/workflows/refresh-triggers', { body: {} }).catch(() => {});
  };

  const addNode = (type: string, pos?: { x: number; y: number }) => {
    const spec = NODE_SPEC_BY_TYPE[type];
    const config = Object.fromEntries(spec.fields.filter((f) => f.default !== undefined).map((f) => [f.key, f.default]));
    const nid = `${type.split('.')[1]}_${Math.random().toString(36).slice(2, 7)}`;
    const center = flow.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    setNodes((ns) => [...ns, { id: nid, type: 'aero', position: pos ?? { x: center.x - 95 + ns.length * 8, y: center.y - 30 }, data: { type: type as WorkflowNodeData['type'], label: spec.label, config, retries: 0, timeoutSeconds: 300 } }]);
    setSelected(nid); setDirty(true);
  };
  const onConnect = useCallback((c: Connection) => { setEdges((es) => addEdge({ ...c, id: `e_${Math.random().toString(36).slice(2, 8)}` }, es)); setDirty(true); }, [setEdges]);
  const sel = nodes.find((n) => n.id === selected);
  const updateSel = (patch: Partial<WorkflowNodeData>) => { setNodes((ns) => ns.map((n) => (n.id === selected ? { ...n, data: { ...n.data, ...patch } } : n))); setDirty(true); };
  const deleteSel = () => { setNodes((ns) => ns.filter((n) => n.id !== selected)); setEdges((es) => es.filter((e) => e.source !== selected && e.target !== selected)); setSelected(null); setDirty(true); };
  const duplicateSel = () => {
    if (!sel) return;
    const nid = `${sel.id.split('_')[0]}_${Math.random().toString(36).slice(2, 7)}`;
    setNodes((ns) => [...ns, { ...sel, id: nid, selected: false, position: { x: sel.position.x + 40, y: sel.position.y + 60 }, data: { ...sel.data, status: undefined, config: structuredClone(sel.data.config) } }]);
    setSelected(nid); setDirty(true);
  };

  const execute = async () => {
    let input: unknown;
    try { input = JSON.parse(runInput || '{}'); } catch { return toast.error('The starting data isn\'t valid JSON'); }
    if (dirty) await save();
    try {
      const r = await startWorkflow(id!, input, runtime);
      setActiveRun(r.run_id); setRunOpen(false); toast.success(r.message);
    } catch (e) { toast.error(errMsg(e)); }
  };
  const runAction = async (rid: string, a: 'cancel' | 'pause' | 'resume') => {
    try { await rt(`/api/runs/${rid}/${a}`, { body: {} }); } catch (e) { toast.error(errMsg(e)); }
  };
  const openRun = () => {
    const trig = nodes.find((n) => n.data.type === 'trigger.manual');
    setRunInput(JSON.stringify(trig?.data.config.sample_input ?? {}, null, 2));
    setRunOpen(true);
  };
  const current = runs.find((r) => r.id === activeRun);
  const inspected = steps.find((s) => s.node_id === inspect);

  if (!wf) return <div className="grid h-full place-items-center text-xs text-muted">Loading workflow…</div>;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-elev px-3 py-2">
        <Button variant="ghost" size="icon-sm" onClick={() => nav('/workflows')} aria-label="Back"><ArrowLeft /></Button>
        <Input value={wf.name} onChange={(e) => { setWf({ ...wf, name: e.target.value }); setDirty(true); }} className="h-7 w-60 border-transparent bg-transparent font-medium hover:border-border" />
        {dirty && <Badge tone="warn">unsaved</Badge>}
        {problems.length > 0 && <Badge tone="danger" className="gap-1"><AlertTriangle className="size-3" />{problems[0]}</Badge>}
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted">Enabled<Switch checked={wf.enabled} onCheckedChange={(v) => { setWf({ ...wf, enabled: v }); setDirty(true); }} /></label>
          {nodes.some((n) => n.data.type === 'trigger.webhook') && <Button size="sm" variant="secondary" onClick={() => setWebhookOpen(true)}><Webhook />Webhook</Button>}
          <Button size="sm" variant="secondary" loading={saving} onClick={save}><Save />Save</Button>
          <Button size="sm" onClick={openRun} disabled={problems.length > 0}><Play />Run</Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        {/* palette */}
        <div className="w-52 shrink-0 overflow-y-auto border-r border-border bg-elev p-2">
          {CATS.map((cat) => (
            <div key={cat} className="mb-3">
              <div className="mb-1 flex items-center gap-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wider text-subtle"><span className="size-1.5 rounded-full" style={{ background: CAT_COLOR[cat] }} />{cat}</div>
              {NODE_SPECS.filter((s) => s.category === cat).map((s) => (
                <button key={s.type} draggable onDragStart={(e) => e.dataTransfer.setData('application/aero-node', s.type)} onClick={() => addNode(s.type)} title={s.description}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-muted hover:bg-sunken hover:text-fg">
                  <NodeIcon name={s.icon} className="size-3.5 shrink-0" />{s.label}
                </button>
              ))}
            </div>
          ))}
        </div>
        {/* canvas */}
        <div className="relative min-w-0 flex-1" onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { const t = e.dataTransfer.getData('application/aero-node'); if (t) addNode(t, flow.screenToFlowPosition({ x: e.clientX - 95, y: e.clientY - 20 })); }}>
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={(c) => { onNodesChange(c); if (c.toArray().some((x) => x.type === "position" || x.type === "remove")) setDirty(true); }}
            onEdgesChange={(c) => { onEdgesChange(c); if (c.toArray().some((x) => x.type === "remove")) setDirty(true); }} onConnect={onConnect}
            onNodeClick={(_, n) => { setSelected(n.id); setInspect(n.id); }} onPaneClick={() => setSelected(null)} fitView deleteKeyCode={['Delete', 'Backspace']}
            defaultEdgeOptions={{ style: { strokeWidth: 1.6 } }} proOptions={{ hideAttribution: true }}>
            <Background gap={18} size={1} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={(n) => CAT_COLOR[NODE_SPEC_BY_TYPE[(n.data as unknown as WorkflowNodeData).type]?.category ?? 'logic']} />
          </ReactFlow>
          {nodes.length === 0 && <div className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-muted">Drag a trigger from the palette to start.</div>}
        </div>
        {/* right panel */}
        <div className="w-80 shrink-0 overflow-y-auto border-l border-border bg-elev">
          {sel ? (
            <NodeConfig node={sel} onChange={updateSel} onDelete={deleteSel} onDuplicate={duplicateSel} agents={agents} servers={servers} tools={tools} />
          ) : (
            <div className="p-3">
              <div className="mb-2 text-xs font-semibold">Runs</div>
              {runs.length === 0 && <div className="text-xs text-muted">No runs yet. Click Run to execute this workflow.</div>}
              <div className="space-y-1">
                {runs.map((r) => (
                  <button key={r.id} onClick={() => setActiveRun(r.id)} className={cn('flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs', r.id === activeRun ? 'border-accent' : 'border-border hover:border-border-strong')}>
                    <StatusBadge status={r.status} /><span className="text-muted">{r.trigger}</span><span className="ml-auto text-subtle">{timeAgo(r.created_at)}</span>
                  </button>
                ))}
              </div>
              {current && (
                <div className="mt-4 space-y-2 border-t border-border pt-3">
                  <div className="flex items-center justify-between text-xs"><span className="font-semibold">Run {current.id.slice(0, 8)}</span><span className="text-subtle">{duration(current.started_at, current.finished_at)}</span></div>
                  <div className="flex gap-1">
                    {['running', 'waiting_approval'].includes(current.status) && <Button size="sm" variant="secondary" onClick={() => runAction(current.id, 'pause')}><Pause />Pause</Button>}
                    {['paused', 'interrupted'].includes(current.status) && <Button size="sm" variant="secondary" onClick={() => runAction(current.id, 'resume')}><RotateCcw />Resume</Button>}
                    {['queued', 'running', 'waiting_approval', 'paused'].includes(current.status) && <Button size="sm" variant="secondary" onClick={() => runAction(current.id, 'cancel')}><X />Cancel</Button>}
                  </div>
                  {current.error && <Code className="whitespace-pre-wrap text-danger">{current.error}</Code>}
                  <div className="text-[11px] text-subtle">Click a node to inspect its input, output and logs.</div>
                  {current.output != null && <div><div className="mb-1 text-[11px] text-subtle">Run output</div><Code className="max-h-60 whitespace-pre-wrap">{JSON.stringify(current.output, null, 2)}</Code></div>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <Dialog open={runOpen} onOpenChange={setRunOpen} title="Run workflow" description="Optional starting data for this run. Blocks can use it as {{input.name}}." footer={<><Button variant="secondary" onClick={() => setRunOpen(false)}>Cancel</Button><Button onClick={execute}><Play />Run now</Button></>}>
        <Field label="Starting data (JSON)" hint="leave as {} if you don't need any"><Textarea rows={8} className="font-mono text-xs" value={runInput} onChange={(e) => setRunInput(e.target.value)} /></Field>
      </Dialog>

      <Dialog open={Boolean(inspect && inspected && !selected)} onOpenChange={(o) => !o && setInspect(null)} title={`Node output: ${inspect}`} wide>
        {inspected && (
          <div className="space-y-3 text-xs">
            <div className="flex gap-3"><StatusBadge status={inspected.status} /><span>attempt {inspected.attempt}</span><span className="text-subtle">{duration(inspected.started_at, inspected.finished_at)}</span></div>
            {inspected.error && <Code className="whitespace-pre-wrap text-danger">{inspected.error}</Code>}
            <div><div className="mb-1 text-subtle">Resolved input</div><Code className="max-h-48">{JSON.stringify(inspected.input, null, 2)}</Code></div>
            <div><div className="mb-1 text-subtle">Output</div><Code className="max-h-72 whitespace-pre-wrap">{typeof inspected.output?.value === 'string' ? inspected.output.value : JSON.stringify(inspected.output?.value, null, 2)}</Code></div>
            {inspected.logs?.length > 0 && <div><div className="mb-1 text-subtle">Logs</div><Code className="max-h-40">{inspected.logs.join('\n')}</Code></div>}
          </div>
        )}
      </Dialog>

      <Dialog open={webhookOpen} onOpenChange={setWebhookOpen} title="Webhook trigger" description="POST JSON to this URL to queue a run. Aero on your PC starts it within a few seconds.">
        <div className="space-y-3 text-xs">
          <Code className="whitespace-pre-wrap break-all">{`curl -X POST "${import.meta.env.VITE_SUPABASE_URL}/functions/v1/workflow-webhook?workflow=${id}" \\
  -H "x-aero-webhook-secret: ${wf.webhook_secret}" \\
  -H "Content-Type: application/json" \\
  -d '{"hello":"world"}'`}</Code>
          <Note>Keep the secret private. Regenerate it by updating the workflow's webhook_secret in Supabase if it leaks.</Note>
        </div>
      </Dialog>
    </div>
  );
}

function NodeConfig({ node, onChange, onDelete, onDuplicate, agents, servers, tools }: {
  node: FlowNode; onChange: (p: Partial<WorkflowNodeData>) => void; onDelete: () => void; onDuplicate: () => void;
  agents: { id: string; name: string }[]; servers: { id: string; name: string; status: string }[]; tools: { server_id: string; name: string }[];
}) {
  const spec = NODE_SPEC_BY_TYPE[node.data.type];
  const setCfg = (k: string, v: unknown) => onChange({ config: { ...node.data.config, [k]: v } });
  const renderField = (f: ConfigField) => {
    const v = node.data.config[f.key];
    switch (f.kind) {
      case 'textarea': return <Textarea rows={4} className="font-mono text-xs" value={String(v ?? '')} placeholder={f.placeholder} onChange={(e) => setCfg(f.key, e.target.value)} />;
      case 'number': return <Input type="number" value={Number(v ?? 0)} onChange={(e) => setCfg(f.key, Number(e.target.value))} />;
      case 'boolean': return <div><Switch checked={Boolean(v)} onCheckedChange={(x) => setCfg(f.key, x)} /></div>;
      case 'select': return <Select value={String(v ?? '')} onChange={(e) => setCfg(f.key, e.target.value)}>{f.options!.map((o) => <option key={o} value={o}>{f.optionLabels?.[o] ?? o}</option>)}</Select>;
      case 'agent': return <Select value={String(v ?? '')} onChange={(e) => setCfg(f.key, e.target.value)}><option value="">Choose agent…</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>;
      case 'mcp_server': return <Select value={String(v ?? '')} onChange={(e) => setCfg(f.key, e.target.value)}><option value="">Choose server…</option>{servers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.status})</option>)}</Select>;
      case 'mcp_tool': {
        const sid = String(node.data.config.server_id ?? '');
        return <Select value={String(v ?? '')} onChange={(e) => setCfg(f.key, e.target.value)}><option value="">Choose tool…</option>{tools.filter((t) => t.server_id === sid).map((t) => <option key={t.name}>{t.name}</option>)}</Select>;
      }
      case 'json': return <JsonField value={v} onChange={(x) => setCfg(f.key, x)} />;
      default: return <Input value={String(v ?? '')} placeholder={f.placeholder} onChange={(e) => setCfg(f.key, e.target.value)} />;
    }
  };
  return (
    <div className="p-3">
      <div className="mb-3 flex items-center justify-between">
        <div><div className="text-xs font-semibold">{spec?.label}</div><div className="font-mono text-[10.5px] text-subtle">{node.id}</div></div>
        <div className="flex gap-1"><Button size="icon-sm" variant="ghost" onClick={onDuplicate} title="Duplicate"><Copy /></Button><Button size="icon-sm" variant="ghost" onClick={onDelete} title="Delete"><Trash2 /></Button></div>
      </div>
      <p className="mb-3 text-xs text-muted">{spec?.description}</p>
      <div className="space-y-3">
        <Field label="Name"><Input value={node.data.label} onChange={(e) => onChange({ label: e.target.value })} /></Field>
        {spec?.fields.map((f) => <Field key={f.key} label={f.label} hint={f.help}>{renderField(f)}</Field>)}
        {spec?.category !== 'trigger' && (
          <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
            <Field label="Try again if it fails" hint="times"><Input type="number" min={0} max={5} value={node.data.retries ?? 0} onChange={(e) => onChange({ retries: Number(e.target.value) })} /></Field>
            <Field label="Give up after" hint="seconds"><Input type="number" min={1} max={3600} value={node.data.timeoutSeconds ?? 300} onChange={(e) => onChange({ timeoutSeconds: Number(e.target.value) })} /></Field>
          </div>
        )}
        {spec?.sensitive && <Note>This node pauses the run for your approval before it acts.</Note>}
        <Note>Templates: <code>{'{{input.x}}'}</code>, <code>{'{{previous}}'}</code>, <code>{'{{nodes.<id>.output}}'}</code></Note>
      </div>
    </div>
  );
}

function JsonField({ value, onChange }: { value: unknown; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(() => (typeof value === 'string' ? value : JSON.stringify(value ?? {}, null, 2)));
  const [bad, setBad] = useState(false);
  return <Textarea rows={5} className={cn('font-mono text-xs', bad && 'border-danger')} value={text} onChange={(e) => {
    setText(e.target.value);
    try { onChange(JSON.parse(e.target.value)); setBad(false); } catch { onChange(e.target.value); setBad(true); }
  }} />;
}

export default function WorkflowEditor() {
  return <ReactFlowProvider><Editor /></ReactFlowProvider>;
}
