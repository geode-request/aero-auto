import { useMemo, useState } from 'react';
import { Wrench, Search, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { rt } from '@/lib/runtime';
import { useTable } from '@/lib/hooks';
import { errMsg } from '@/lib/utils';
import { Button, Card, Input, Select, Switch, Empty, PageHeader, Table, Th, Td, Badge, Dialog, Code, Field, Textarea, StatusBadge, ErrorNote } from '@/components/ui';

export interface Tool { id: string; server_id: string; name: string; description: string; input_schema: Record<string, unknown>; enabled: boolean; requires_approval: boolean }

export function ToolTester({ tool, serverId, onClose }: { tool: Tool | null; serverId?: string; onClose: () => void }) {
  const [args, setArgs] = useState('{}');
  const [result, setResult] = useState<{ text: string; isError: boolean; ms: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!tool) return;
    let parsed: unknown;
    try { parsed = JSON.parse(args); } catch { setErr('Arguments must be valid JSON'); return; }
    setBusy(true); setErr(null); setResult(null);
    try { setResult(await rt(`/api/mcp/${serverId ?? tool.server_id}/tools/${encodeURIComponent(tool.name)}/test`, { body: { arguments: parsed } })); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!tool} onOpenChange={(o) => { if (!o) { onClose(); setResult(null); setErr(null); setArgs('{}'); } }} title={`Test ${tool?.name ?? ''}`} description="Runs the tool right now on its server. Tests are saved in the activity logog." wide
      footer={<Button loading={busy} onClick={run}><FlaskConical />Run tool</Button>}>
      {tool && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <Field label="Arguments (JSON)"><Textarea rows={10} className="font-mono text-xs" value={args} onChange={(e) => setArgs(e.target.value)} /></Field>
            {err && <ErrorNote>{err}</ErrorNote>}
            {result && <div><div className="mb-1 flex items-center gap-2 text-xs text-subtle">Result <StatusBadge status={result.isError ? 'error' : 'success'} /> {result.ms} ms</div><Code className="max-h-72 whitespace-pre-wrap">{result.text}</Code></div>}
          </div>
          <div><div className="mb-1 text-xs text-subtle">Input schema</div><Code className="max-h-96">{JSON.stringify(tool.input_schema, null, 2)}</Code></div>
        </div>
      )}
    </Dialog>
  );
}

export default function ConnectedTools() {
  const { rows: tools, loading } = useTable<Tool>('mcp_tools', { order: ['name', true] });
  const { rows: servers } = useTable<{ id: string; name: string; status: string }>('mcp_servers', { select: 'id, name, status' });
  const [q, setQ] = useState('');
  const [server, setServer] = useState('');
  const [schema, setSchema] = useState<Tool | null>(null);
  const [test, setTest] = useState<Tool | null>(null);
  const view = useMemo(() => tools.filter((t) => (!server || t.server_id === server) && (t.name + t.description).toLowerCase().includes(q.toLowerCase())), [tools, q, server]);
  const update = async (t: Tool, patch: Partial<Tool>) => {
    const { error } = await supabase.from('mcp_tools').update(patch).eq('id', t.id);
    if (error) toast.error(error.message);
    else await supabase.from('activity_log').insert({ category: 'mcp', event: 'tool_permission', message: `${t.name}: ${JSON.stringify(patch)}`, data: { tool_id: t.id, ...patch } });
  };
  const srv = (id: string) => servers.find((s) => s.id === id);

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Wrench} title="Connected Tools" description="Every action your MCP servers offer. Switch tools on or off, choose which ones must ask you first, and try them out." />
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-border p-3">
          <div className="relative min-w-52 flex-1"><Search className="absolute left-2.5 top-2 size-4 text-subtle" /><Input className="pl-8" placeholder="Search tools…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Select className="w-48" value={server} onChange={(e) => setServer(e.target.value)}><option value="">All servers</option>{servers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        </div>
        {!loading && view.length === 0 ? <Empty icon={Wrench} title="No tools yet" description="Connect a server in MCP Hub and its tools appear here automatically." /> : (
          <Table>
            <thead><tr><Th>Tool</Th><Th>Server</Th><Th>Enabled</Th><Th>Requires approval</Th><Th className="text-right">Inspect</Th></tr></thead>
            <tbody>{view.map((t) => (
              <tr key={t.id} className="hover:bg-sunken">
                <Td><div className="font-mono text-[12.5px] font-medium">{t.name}</div><div className="max-w-lg truncate text-xs text-muted">{t.description}</div></Td>
                <Td><Badge>{srv(t.server_id)?.name ?? '?'}</Badge></Td>
                <Td><Switch checked={t.enabled} onCheckedChange={(v) => update(t, { enabled: v })} /></Td>
                <Td><Switch checked={t.requires_approval} onCheckedChange={(v) => update(t, { requires_approval: v })} /></Td>
                <Td className="whitespace-nowrap text-right">
                  <Button size="sm" variant="ghost" onClick={() => setSchema(t)}>Schema</Button>
                  <Button size="sm" variant="secondary" disabled={srv(t.server_id)?.status !== 'connected'} onClick={() => setTest(t)} title={srv(t.server_id)?.status !== 'connected' ? 'Connect the server first' : ''}><FlaskConical />Test</Button>
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
      <Dialog open={!!schema} onOpenChange={(o) => !o && setSchema(null)} title={schema?.name ?? ''} description={schema?.description} wide>
        <Code className="max-h-[60vh]">{JSON.stringify(schema?.input_schema, null, 2)}</Code>
      </Dialog>
      <ToolTester tool={test} onClose={() => setTest(null)} />
    </div>
  );
}
