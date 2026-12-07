import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plug, Plus, Power, PowerOff, RefreshCw, Trash2, ScrollText, FileSearch, Pencil, Package } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { rt } from '@/lib/runtime';
import { useTable } from '@/lib/hooks';
import { errMsg, timeAgo } from '@/lib/utils';
import { Button, Card, Dialog, Field, Input, Select, Switch, Empty, PageHeader, StatusBadge, Badge, Code, Note, Textarea, ErrorNote } from '@/components/ui';

export interface Server {
  id: string; name: string; description: string; transport: 'stdio' | 'http'; command: string | null; args: string[]; env: Record<string, string>;
  url: string | null; cwd: string | null; enabled: boolean; auto_connect: boolean; is_custom: boolean; status: string; last_error: string | null; last_connected_at: string | null;
}
const blank = (): Partial<Server> => ({ name: '', description: '', transport: 'stdio', command: 'npx', args: [], env: {}, url: '', enabled: true, auto_connect: false });

export default function McpHub() {
  const [params, setParams] = useSearchParams();
  const { rows: servers, loading } = useTable<Server>('mcp_servers', { order: ['created_at', true] });
  const { rows: tools } = useTable<{ server_id: string; enabled: boolean }>('mcp_tools', { select: 'server_id, enabled' });
  const [edit, setEdit] = useState<(Partial<Server> & { argsText?: string; envText?: string }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [logs, setLogs] = useState<{ server: Server; lines: string[] } | null>(null);
  const [resources, setResources] = useState<{ server: Server; list: { uri: string; name?: string; mimeType?: string }[]; text?: string } | null>(null);

  useEffect(() => { if (params.get('new')) { open(blank()); setParams({}, { replace: true }); } }, [params, setParams]);

  const open = (s: Partial<Server>) => setEdit({ ...s, argsText: (s.args ?? []).join('\n'), envText: Object.entries(s.env ?? {}).map(([k, v]) => `${k}=${v}`).join('\n') });
  const save = async () => {
    if (!edit?.name) return toast.error('Name is required');
    const env = Object.fromEntries((edit.envText ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    const looksSecret = Object.values(env).some((v) => v && !/^\$\{[A-Z0-9_]+\}$/i.test(v) && /(key|token|secret|password)/i.test(Object.keys(env).find((k) => env[k] === v) ?? ''));
    if (looksSecret && !confirm('An env value looks like a raw secret. Secrets are better kept in local-runtime/.env and referenced as ${NAME}. Save anyway?')) return;
    const row = { name: edit.name, description: edit.description ?? '', transport: edit.transport, command: edit.transport === 'stdio' ? edit.command : null,
      args: (edit.argsText ?? '').split('\n').map((s) => s.trim()).filter(Boolean), env, url: edit.transport === 'http' ? edit.url : null, cwd: edit.cwd || null,
      enabled: edit.enabled, auto_connect: edit.auto_connect };
    const { error } = edit.id ? await supabase.from('mcp_servers').update(row).eq('id', edit.id) : await supabase.from('mcp_servers').insert(row);
    if (error) return toast.error(error.message);
    toast.success('Server saved'); setEdit(null);
  };
  const call = async (s: Server, action: 'connect' | 'disconnect' | 'refresh') => {
    setBusy(s.id);
    try {
      const r = await rt<{ tools?: number; resources?: number }>(`/api/mcp/${s.id}/${action}`, { body: {} });
      if (action !== 'disconnect') toast.success(`${s.name}: ${r.tools ?? 0} tools, ${r.resources ?? 0} resources`);
    } catch (e) { toast.error(`${s.name}: ${errMsg(e)}`); } finally { setBusy(null); }
  };
  const showLogs = async (s: Server) => { try { const r = await rt<{ logs: string[] }>(`/api/mcp/${s.id}/logs`); setLogs({ server: s, lines: r.logs }); } catch (e) { toast.error(errMsg(e)); } };
  const showResources = async (s: Server) => { try { const r = await rt<{ resources: { uri: string; name?: string }[] }>(`/api/mcp/${s.id}/resources`); setResources({ server: s, list: r.resources }); } catch (e) { toast.error(errMsg(e)); } };
  const readRes = async (uri: string) => { if (!resources) return; try { const r = await rt<{ text: string }>(`/api/mcp/${resources.server.id}/resources/read`, { body: { uri } }); setResources({ ...resources, text: r.text }); } catch (e) { toast.error(errMsg(e)); } };
  const addBundled = () => open({ ...blank(), name: 'aero-tools', description: 'Bundled safe utilities (time, text stats, UUIDs, JSON query)', command: 'node', args: ['../mcp-servers/aero-tools/dist/index.js'] });

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Plug} title="MCP Hub" description="MCP servers are add-ons that give Claude new abilities, like reading your calendar or searching a database. Add one here and connect it." actions={<>
        <Button variant="secondary" onClick={addBundled}><Package />Add bundled server</Button>
        <Button onClick={() => open(blank())}><Plus />Register server</Button>
      </>} />
      {!loading && servers.length === 0 ? (
        <Card><Empty icon={Plug} title="No servers added yet" description="Add a server that runs on your PC or one hosted online. Not sure where to start? Add the built-in Aero tools server to try it out." action={<Button onClick={addBundled}><Package />Add bundled server</Button>} /></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {servers.map((s) => {
            const n = tools.filter((t) => t.server_id === s.id);
            const connected = s.status === 'connected';
            return (
              <Card key={s.id} className="p-4 animate-in">
                <div className="flex items-start gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-sunken"><Plug className="size-4 text-accent" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{s.name}</span><StatusBadge status={s.status} /><Badge>{s.transport}</Badge>{s.is_custom && <Badge tone="accent">custom</Badge>}{!s.enabled && <Badge>disabled</Badge>}</div>
                    <div className="mt-0.5 text-xs text-muted">{s.description || 'No description'}</div>
                    <div className="mt-1 truncate font-mono text-[11px] text-subtle">{s.transport === 'stdio' ? `${s.command} ${s.args.join(' ')}` : s.url}</div>
                  </div>
                </div>
                {s.last_error && s.status === 'error' && <div className="mt-3"><ErrorNote>{s.last_error}</ErrorNote></div>}
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                  {connected ? <Button size="sm" variant="secondary" loading={busy === s.id} onClick={() => call(s, 'disconnect')}><PowerOff />Disconnect</Button>
                    : <Button size="sm" loading={busy === s.id} disabled={!s.enabled} onClick={() => call(s, 'connect')}><Power />Connect</Button>}
                  {connected && <Button size="sm" variant="ghost" onClick={() => call(s, 'refresh')}><RefreshCw />Rediscover</Button>}
                  {connected && <Button size="sm" variant="ghost" onClick={() => showResources(s)}><FileSearch />Resources</Button>}
                  <Button size="sm" variant="ghost" onClick={() => showLogs(s)}><ScrollText />Logs</Button>
                  <span className="ml-auto text-xs text-subtle">{n.filter((t) => t.enabled).length}/{n.length} tools · {s.last_connected_at ? timeAgo(s.last_connected_at) : 'never connected'}</span>
                  <Button size="icon-sm" variant="ghost" onClick={() => open(s)} aria-label="Edit"><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" onClick={async () => { if (confirm(`Remove ${s.name}?`)) { if (connected) await call(s, 'disconnect'); await supabase.from('mcp_servers').delete().eq('id', s.id); } }} aria-label="Delete"><Trash2 /></Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit MCP server' : 'Register MCP server'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        {edit && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Transport"><Select value={edit.transport} onChange={(e) => setEdit({ ...edit, transport: e.target.value as 'stdio' })}><option value="stdio">stdio (local process)</option><option value="http">Streamable HTTP (remote)</option></Select></Field>
            </div>
            <Field label="Description"><Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            {edit.transport === 'stdio' ? (<>
              <Field label="Command"><Input className="font-mono" value={edit.command ?? ''} onChange={(e) => setEdit({ ...edit, command: e.target.value })} placeholder="npx, node, uvx, python…" /></Field>
              <Field label="Arguments" hint="one per line"><Textarea rows={3} className="font-mono text-xs" value={edit.argsText} onChange={(e) => setEdit({ ...edit, argsText: e.target.value })} placeholder={'-y\n@modelcontextprotocol/server-filesystem\nC:\\path'} /></Field>
              <Field label="Working directory" hint="optional; relative paths resolve from local-runtime"><Input className="font-mono" value={edit.cwd ?? ''} onChange={(e) => setEdit({ ...edit, cwd: e.target.value })} /></Field>
            </>) : <Field label="Server URL"><Input className="font-mono" value={edit.url ?? ''} onChange={(e) => setEdit({ ...edit, url: e.target.value })} placeholder="https://example.com/mcp" /></Field>}
            <Field label={edit.transport === 'stdio' ? 'Environment' : 'HTTP headers'} hint="KEY=value per line; use ${NAME} to read from the runtime's .env"><Textarea rows={3} className="font-mono text-xs" value={edit.envText} onChange={(e) => setEdit({ ...edit, envText: e.target.value })} placeholder={edit.transport === 'stdio' ? 'GITHUB_TOKEN=${GITHUB_TOKEN}' : 'Authorization=Bearer ${MY_API_TOKEN}'} /></Field>
            <div className="flex gap-6 text-[13px]">
              <label className="flex items-center gap-2"><Switch checked={!!edit.enabled} onCheckedChange={(v) => setEdit({ ...edit, enabled: v })} />Enabled</label>
              <label className="flex items-center gap-2"><Switch checked={!!edit.auto_connect} onCheckedChange={(v) => setEdit({ ...edit, auto_connect: v })} />Connect when runtime starts</label>
            </div>
            <Note>New tools default to requiring approval unless the server marks them read-only. Adjust per tool in Connected Tools.</Note>
          </div>
        )}
      </Dialog>
      <Dialog open={!!logs} onOpenChange={(o) => !o && setLogs(null)} title={`Logs · ${logs?.server.name}`} wide>
        <Code className="max-h-[60vh] whitespace-pre-wrap">{logs?.lines.length ? logs.lines.join('\n') : 'No log lines in this runtime session.'}</Code>
      </Dialog>
      <Dialog open={!!resources} onOpenChange={(o) => !o && setResources(null)} title={`Resources · ${resources?.server.name}`} wide>
        {resources && (resources.list.length === 0 ? <div className="text-xs text-muted">This server exposes no resources.</div> : (
          <div className="space-y-3">
            <div className="space-y-1">{resources.list.map((r) => (
              <button key={r.uri} onClick={() => readRes(r.uri)} className="flex w-full items-center gap-2 rounded-md border border-border px-3 py-2 text-left text-xs hover:border-border-strong">
                <span className="font-medium">{r.name ?? r.uri}</span><span className="font-mono text-subtle">{r.uri}</span>{r.mimeType && <Badge className="ml-auto">{r.mimeType}</Badge>}
              </button>
            ))}</div>
            {resources.text != null && <Code className="max-h-80 whitespace-pre-wrap">{resources.text}</Code>}
          </div>
        ))}
      </Dialog>
    </div>
  );
}
