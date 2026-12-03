import { useEffect, useState } from 'react';
import { Cpu, KeyRound, User, Palette, Link2, CheckCircle2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { MODELS } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { runtimeConfig, pairRuntime } from '@/lib/runtime';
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

  useEffect(() => {
    void supabase.from('profiles').select('display_name').single().then(({ data }) => setName(data?.display_name ?? ''));
    void supabase.from('user_preferences').select('default_model').single().then(({ data }) => data && setModel(data.default_model));
  }, []);

  const connect = async () => {
    runtimeConfig.url = url; runtimeConfig.token = token;
    setBusy(true);
    try { await pairRuntime(); toast.success('Runtime paired with your account'); }
    catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(false); void refreshRuntime(); }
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
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <Field label="Runtime URL"><Input className="font-mono" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
            <Field label="Pairing token"><Input className="font-mono" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="from .aero/runtime-token" /></Field>
            <Button loading={busy} onClick={connect}><Link2 />Save & pair</Button>
          </div>
          {runtime.authError && <ErrorNote>{runtime.authError}</ErrorNote>}
          {d && (
            <div className="grid gap-2 text-[13px] md:grid-cols-2">
              <div className="flex items-center gap-2"><Check ok={d.anthropic_configured} />Claude API key {d.anthropic_configured ? 'configured' : 'missing — set ANTHROPIC_API_KEY in local-runtime/.env'}</div>
              <div className="flex items-center gap-2"><Check ok={Boolean(d.claude_code)} />Claude Code CLI {d.claude_code ?? 'not found on PATH'}</div>
              <div className="flex items-center gap-2"><Check ok={Boolean(d.paired_email)} />Paired as {d.paired_email ?? '—'}</div>
              <div className="flex items-center gap-2"><Check ok={!runtime.halted} />{runtime.halted ? 'Halted by emergency stop' : 'Accepting operations'}</div>
              <div className="md:col-span-2"><div className="mb-1 text-xs text-subtle">Workspace roots</div><Code>{d.workspace_roots.join('\n')}</Code></div>
            </div>
          )}
        </div>
      </Card>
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
