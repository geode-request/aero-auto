import { useCallback, useEffect, useState } from 'react';
import { Server, Plus, Save, Power, PowerOff, Trash2, FlaskConical, ScrollText, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { rt } from '@/lib/runtime';
import { useRuntime, useTable } from '@/lib/hooks';
import { errMsg } from '@/lib/utils';
import { Button, Card, CardHeader, Dialog, Field, Input, Textarea, Empty, PageHeader, StatusBadge, Code, Note, ErrorNote } from '@/components/ui';
import { ToolTester, type Tool } from './ConnectedTools';

interface CustomTool { name: string; description: string; input_schema: Record<string, unknown>; handler: string }
interface Custom { slug: string; name: string; description: string; tools: CustomTool[]; path: string }
interface Srv { id: string; name: string; status: string; is_custom: boolean; last_error: string | null }

export default function ServerManagement() {
  const runtime = useRuntime();
  const [customs, setCustoms] = useState<Custom[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<(CustomTool & { schemaText: string })[]>([]);
  const [create, setCreate] = useState(false);
  const [form, setForm] = useState({ name: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [test, setTest] = useState<Tool | null>(null);
  const [logs, setLogs] = useState<string[] | null>(null);
  const { rows: servers } = useTable<Srv>('mcp_servers', { select: 'id, name, status, is_custom, last_error', filters: [['is_custom', 'eq', true]] });
  const { rows: tools } = useTable<Tool>('mcp_tools');

  const load = useCallback(async () => {
    try { const r = await rt<{ servers: Custom[] }>('/api/mcp-custom'); setCustoms(r.servers); } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { if (runtime.online && !runtime.authError) void load(); }, [runtime.online, runtime.authError, load]);
  const current = customs.find((c) => c.slug === sel);
  const srv = servers.find((s) => s.name === sel);
  useEffect(() => { if (current) setDraft(current.tools.map((t) => ({ ...t, schemaText: JSON.stringify(t.input_schema, null, 2) }))); }, [current]);

  const createServer = async () => {
    setBusy(true);
    try { const r = await rt<{ slug: string }>('/api/mcp-custom', { body: form }); await load(); setSel(r.slug); setCreate(false); setForm({ name: '', description: '' }); toast.success('Server project created'); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const saveTools = async () => {
    if (!current) return;
    setErr(null);
    try {
      const toolsOut = draft.map(({ schemaText, ...t }) => ({ ...t, input_schema: JSON.parse(schemaText) }));
      await rt(`/api/mcp-custom/${current.slug}/tools`, { method: 'PUT', body: { tools: toolsOut } });
      await load();
      toast.success('Tools saved');
      if (srv?.status === 'connected') { await rt(`/api/mcp/${srv.id}/connect`, { body: {} }); toast.success('Server restarted with new tools'); }
    } catch (e) { setErr(errMsg(e)); }
  };
  const power = async (on: boolean) => {
    if (!srv) return;
    setBusy(true);
    try { await rt(`/api/mcp/${srv.id}/${on ? 'connect' : 'disconnect'}`, { body: {} }); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const showLogs = async () => { if (!srv) return; const r = await rt<{ logs: string[] }>(`/api/mcp/${srv.id}/logs`); setLogs(r.logs); };
  const patch = (i: number, p: Partial<CustomTool & { schemaText: string }>) => setDraft((d) => d.map((t, j) => (j === i ? { ...t, ...p } : t)));

  if (!runtime.online || runtime.authError) {
    return <div className="mx-auto max-w-5xl p-7"><PageHeader icon={Server} title="Server Management" description="Build your own MCP servers: add tools, then start and test them." /><Card><Empty icon={Server} title="Your PC isn't connected" description="Your own MCP servers are built and run on your PC. Start Aero on your PC and connect it in Settings to use this page." /></Card></div>;
  }
  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Server} title="Server Management" description="Build your own MCP servers. Describe each tool, write what it does, then start, test and debug it here." actions={<Button onClick={() => setCreate(true)}><Plus />New server project</Button>} />
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="h-fit">
          <CardHeader title="Custom servers" actions={<Button size="icon-sm" variant="ghost" onClick={load}><RefreshCw /></Button>} />
          <div className="p-1.5">
            {customs.length === 0 && <div className="p-4 text-center text-xs text-muted">No custom servers yet.</div>}
            {customs.map((c) => {
              const s = servers.find((x) => x.name === c.slug);
              return <button key={c.slug} onClick={() => setSel(c.slug)} className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-sunken ${sel === c.slug ? 'bg-sunken' : ''}`}>
                <span className="truncate">{c.slug}</span>{s && <StatusBadge status={s.status} />}
              </button>;
            })}
          </div>
        </Card>
        {current ? (
          <Card>
            <CardHeader title={current.slug} description={<span className="font-mono">{current.path}</span>} actions={<>
              {srv?.status === 'connected' ? <Button size="sm" variant="secondary" loading={busy} onClick={() => power(false)}><PowerOff />Stop</Button> : <Button size="sm" loading={busy} onClick={() => power(true)} disabled={!srv}><Power />Start</Button>}
              <Button size="sm" variant="ghost" onClick={showLogs} disabled={!srv}><ScrollText />Logs</Button>
              <Button size="sm" onClick={saveTools}><Save />Save tools</Button>
            </>} />
            <div className="space-y-4 p-4">
              {srv?.status === 'error' && srv.last_error && <ErrorNote>{srv.last_error}</ErrorNote>}
              {err && <ErrorNote>{err}</ErrorNote>}
              <Note>Each handler is the body of an <code>async (args) =&gt; …</code> function running in the server's own Node process on your machine. It is your code: it can do anything Node can, so only write handlers you trust. The server runs only while started.</Note>
              {draft.map((t, i) => {
                const live = tools.find((x) => x.server_id === srv?.id && x.name === t.name);
                return (
                  <div key={i} className="rounded-lg border border-border p-3">
                    <div className="grid gap-3 md:grid-cols-2">
                      <Field label="Tool name"><Input className="font-mono" value={t.name} onChange={(e) => patch(i, { name: e.target.value })} /></Field>
                      <Field label="Description"><Input value={t.description} onChange={(e) => patch(i, { description: e.target.value })} /></Field>
                      <Field label="Input schema (JSON Schema)"><Textarea rows={8} className="font-mono text-xs" value={t.schemaText} onChange={(e) => patch(i, { schemaText: e.target.value })} /></Field>
                      <Field label="Handler body"><Textarea rows={8} className="font-mono text-xs" value={t.handler} onChange={(e) => patch(i, { handler: e.target.value })} /></Field>
                    </div>
                    <div className="mt-2 flex justify-end gap-1.5">
                      <Button size="sm" variant="secondary" disabled={!live || srv?.status !== 'connected'} onClick={() => live && setTest(live)} title={!live ? 'Save and start the server first' : ''}><FlaskConical />Test</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}><Trash2 />Remove</Button>
                    </div>
                  </div>
                );
              })}
              <Button variant="secondary" onClick={() => setDraft((d) => [...d, { name: `tool_${d.length + 1}`, description: '', input_schema: {}, schemaText: '{\n  "type": "object",\n  "properties": {},\n  "required": []\n}', handler: 'return { ok: true, args };' }])}><Plus />Add tool</Button>
            </div>
          </Card>
        ) : <Card><Empty icon={Server} title="Pick a server, or make a new one" description="New servers are created on your PC in the mcp-servers/custom folder and added to MCP Hub for you." /></Card>}
      </div>
      <Dialog open={create} onOpenChange={setCreate} title="New MCP server project" footer={<Button loading={busy} onClick={createServer}>Create</Button>}>
        <div className="space-y-3">
          <Field label="Name" hint="lowercase letters, numbers and dashes"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Description"><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        </div>
      </Dialog>
      <Dialog open={!!logs} onOpenChange={(o) => !o && setLogs(null)} title="Server logs" wide><Code className="max-h-[60vh] whitespace-pre-wrap">{logs?.join('\n') || 'No logs yet.'}</Code></Dialog>
      <ToolTester tool={test} onClose={() => setTest(null)} />
    </div>
  );
}
