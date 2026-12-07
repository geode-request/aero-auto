import { useEffect, useState } from 'react';
import { Cpu, KeyRound, User, Palette, Link2, CheckCircle2, XCircle, Plug, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { MODELS } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { runtimeConfig, pairRuntime, unpairRuntime } from '@/lib/runtime';
import { useRuntime, refreshRuntime, useSession } from '@/lib/hooks';
import { errMsg } from '@/lib/utils';
import { useTheme } from '@/components/layout/AppShell';
import { Button, Card, CardHeader, Field, Input, Select, Code, Note, ErrorNote, Badge } from '@/components/ui';

export default function SettingsPage() {
  const runtime = useRuntime();
  const { session } = useSession();
  const { theme, setTheme } = useTheme();
  const [url, setUrl] = useState(runtimeConfig.url);
  const [token, setToken] = useState(runtimeConfig.token);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [model, setModel] = useState<string>(MODELS[0].id);
  const [pw, setPw] = useState('');
  const [pairPw, setPairPw] = useState('');

  useEffect(() => {
    void supabase.from('profiles').select('display_name').single().then(({ data }) => setName(data?.display_name ?? ''));
    void supabase.from('user_preferences').select('default_model').single().then(({ data }) => data && setModel(data.default_model));
  }, []);

  const connect = async () => {
    runtimeConfig.url = url; runtimeConfig.token = token;
    setBusy(true);
    try {
      if (pairPw) { await pairRuntime(pairPw); setPairPw(''); toast.success('Runtime paired with your account'); }
      else toast.success('Runtime settings saved');
    } catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); void refreshRuntime(); }
  };
  const unpair = async () => {
    if (!confirm('Unpair the local runtime? Schedules and webhooks stop running until you pair it again.')) return;
    try { await unpairRuntime(); toast.success('Runtime unpaired'); } catch (e) { toast.error(errMsg(e)); }
    finally { void refreshRuntime(); }
  };
  const saveProfile = async () => {
    const uid = session!.user.id;
    await supabase.from('profiles').update({ display_name: name }).eq('id', uid);
    await supabase.from('user_preferences').update({ default_model: model, theme }).eq('user_id', uid);
    toast.success('Preferences saved');
  };
  const changePw = async () => {
    if (pw.length < 8) return toast.error('Use at least 8 characters');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) toast.error(error.message); else { toast.success('Password changed'); setPw(''); }
  };
  const d = runtime.details;
  const Check = ({ ok }: { ok: boolean }) => (ok ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-subtle" />);

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-5 md:p-7">
      <h1 className="text-lg font-semibold">Settings</h1>
      <Card>
        <CardHeader title="Local runtime" description="Runs Claude, MCP servers, workflows, files and terminal on this computer." icon={Cpu} actions={<Badge tone={runtime.online ? (runtime.authError ? 'warn' : 'success') : 'default'} dot>{runtime.online ? (runtime.authError ? 'needs pairing' : 'online') : 'offline'}</Badge>} />
        <div className="space-y-4 p-4">
          {!runtime.online && (
            <Note>Start it from the repository root:<Code className="mt-2">{'cp local-runtime/.env.example local-runtime/.env   # add ANTHROPIC_API_KEY\nnpm run dev:runtime'}</Code>The pairing token is printed on startup and saved in <code>local-runtime/.aero/runtime-token</code>.</Note>
          )}
          <form className="grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
            <Field label="Runtime URL"><Input className="font-mono" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
            <Field label="Pairing token"><Input className="font-mono" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="from .aero/runtime-token" autoComplete="off" /></Field>
            <Field label="Your Aero password"><Input type="password" value={pairPw} onChange={(e) => setPairPw(e.target.value)} placeholder={runtime.paired && !runtime.authError ? 'already paired' : 'to pair the runtime'} autoComplete="current-password" /></Field>
            <Button type="submit" loading={busy}><Link2 />Save & pair</Button>
          </form>
          <p className="text-xs text-subtle">The runtime signs in with your password once to get its own session, so schedules and webhooks keep running when this tab is closed. The password isn't stored.</p>
          {runtime.authError && <ErrorNote>{runtime.authError}</ErrorNote>}
          {d && (
            <div className="grid gap-2 text-[13px] md:grid-cols-2">
              <div className="flex items-center gap-2"><Check ok={d.anthropic_configured} />Claude API key {d.anthropic_configured ? 'configured' : 'not set (optional — use Connect Claude below)'}</div>
              <div className="flex items-center gap-2"><Check ok={Boolean(d.claude_code)} />Claude Code CLI {d.claude_code ?? 'not found on PATH'}</div>
              <div className="flex items-center gap-2"><Check ok={Boolean(d.paired_email)} />Paired as {d.paired_email ?? '—'}{d.paired_email && <Button size="sm" variant="ghost" onClick={unpair}>Unpair</Button>}</div>
              <div className="flex items-center gap-2"><Check ok={!runtime.halted} />{runtime.halted ? 'Halted by emergency stop' : 'Accepting operations'}</div>
              <div className="flex items-center gap-2 md:col-span-2"><Check ok={Boolean(d.desktop_sync)} />Claude Desktop sessions {d.desktop_sync ? 'sync: your Claude Code sessions on this PC appear in Command Center' : 'not synced: add AERO_SYNC_CLAUDE_SESSIONS=on to local-runtime/.env and restart to see them here'}</div>
              <div className="flex items-center gap-2 md:col-span-2"><Check ok={Boolean(d.remote_control)} />Remote control {d.remote_control ? 'on: you can use this site from your phone while this PC is running' : 'off: add AERO_REMOTE_CONTROL=on to local-runtime/.env and restart to use your phone as a remote'}</div>
              <div className="md:col-span-2"><div className="mb-1 text-xs text-subtle">Workspace roots</div><Code>{d.workspace_roots.join('\n')}</Code></div>
            </div>
          )}
        </div>
      </Card>
      {runtime.mode === 'remote' && (
        <Note>You're using remote control. Your PC {runtime.pc?.online ? 'is online' : 'is offline'}{runtime.pc?.seenAt ? ` (last seen ${new Date(runtime.pc.seenAt).toLocaleTimeString()})` : ''}. Chat prompts and workflow runs from here are run by your PC. Terminal and file browsing only work on the PC itself.</Note>
      )}
      <ConnectClaude bridge={d?.mcp_bridge} />
      <Card>
        <CardHeader title="Profile & preferences" icon={User} />
        <div className="grid gap-3 p-4 md:grid-cols-2">
          <Field label="Email"><Input value={session?.user.email ?? ''} disabled /></Field>
          <Field label="Display name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Default model"><Select value={model} onChange={(e) => setModel(e.target.value)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></Field>
          <Field label="Theme"><Select value={theme} onChange={(e) => setTheme(e.target.value as 'dark')}><option value="dark">Dark</option><option value="light">Light</option></Select></Field>
          <div className="md:col-span-2"><Button onClick={saveProfile}><Palette />Save preferences</Button></div>
        </div>
      </Card>
      <Card>
        <CardHeader title="Security" icon={KeyRound} />
        <div className="space-y-3 p-4">
          <div className="flex items-end gap-2"><Field label="New password" className="flex-1"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field><Button variant="secondary" onClick={changePw}>Change password</Button></div>
          <Note>API keys (Claude, MCP credentials) live only in <code>local-runtime/.env</code> on this machine and are never sent to the browser or stored in Supabase. The browser uses only the Supabase publishable key; Row Level Security restricts every table to your own rows.</Note>
          <Button variant="secondary" onClick={() => supabase.auth.signOut({ scope: 'global' })}>Sign out of all devices</Button>
        </div>
      </Card>
    </div>
  );
}

function ConnectClaude({ bridge }: { bridge?: { command: string; args: string[]; token_file: string } }) {
  const desktop = bridge ? JSON.stringify({ mcpServers: { 'aero-auto': { command: bridge.command, args: bridge.args } } }, null, 2) : '';
  const quote = (s: string) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  const code = bridge ? `claude mcp add --scope user aero-auto -- ${[bridge.command, ...bridge.args].map(quote).join(' ')}` : '';
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success('Copied'));
  return (
    <Card>
      <CardHeader title="Connect Claude (no API key)" description="Use Aero Auto from Claude Desktop or Claude Code with your Claude plan, through MCP." icon={Plug} />
      <div className="space-y-3 p-4 text-[13px]">
        {!bridge ? <Note>Start and pair the local runtime first; the exact command for this computer appears here.</Note> : (<>
          <p>Build once with <code>npm run build</code>, then add the <b>aero-auto</b> MCP server:</p>
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-subtle">Claude Desktop — Settings → Developer → Edit Config (<code>claude_desktop_config.json</code>), merge into <code>mcpServers</code>, restart Claude<Button size="sm" variant="ghost" onClick={() => copy(desktop)}><Copy />Copy</Button></div>
            <Code>{desktop}</Code>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-subtle">Claude Code<Button size="sm" variant="ghost" onClick={() => copy(code)}><Copy />Copy</Button></div>
            <Code className="whitespace-pre-wrap break-all">{code}</Code>
          </div>
          <Note>Claude gets tools to run and create workflows, schedule them, read and write workspace files, run commands and call your connected MCP tools. Writes, commands and gated tools still wait for your approval here. The bridge token lives in <code>{bridge.token_file}</code>; delete that file and restart the runtime to revoke access.</Note>
        </>)}
      </div>
    </Card>
  );
}
