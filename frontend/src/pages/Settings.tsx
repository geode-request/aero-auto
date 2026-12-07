import { useEffect, useState } from 'react';
import {
  Monitor, KeyRound, SlidersHorizontal, Plug, Copy, Check, CircleAlert, CircleDashed, Link2, FolderOpen, Smartphone,
  TerminalSquare, RefreshCw, ShieldCheck, Sparkles, UserRound, ChevronDown, LogOut, Volume2,
  MonitorDown,
} from 'lucide-react';
import { desktop, DOWNLOADS } from '@/lib/desktop';
import { toast } from 'sonner';
import { MODELS } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { runtimeConfig, pairRuntime, unpairRuntime } from '@/lib/runtime';
import { useRuntime, refreshRuntime, useSession } from '@/lib/hooks';
import { cn, errMsg } from '@/lib/utils';
import { setSoundsOn, useSoundsOn } from '@/lib/sfx';
import { useTheme } from '@/components/layout/AppShell';
import { Button, Field, Input, Select, Code, ErrorNote, Switch, Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui';

const SECTIONS = [
  { id: 'pc', label: 'Your PC', icon: Monitor },
  { id: 'claude', label: 'Connect Claude', icon: Plug },
  { id: 'prefs', label: 'Preferences', icon: SlidersHorizontal },
  { id: 'account', label: 'Account', icon: UserRound },
] as const;

// ---- building blocks ------------------------------------------------------------------------
function Section({ id, icon: Icon, title, description, children }: { id: string; icon: typeof Monitor; title: string; description: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-xl border border-border bg-elev">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft"><Icon className="size-[18px] text-accent" /></span>
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <p className="mt-0.5 text-[13px] text-muted">{description}</p>
        </div>
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

type State = 'on' | 'off' | 'warn';
function StatusRow({ state, title, text, fix, action }: { state: State; title: string; text: React.ReactNode; fix?: React.ReactNode; action?: React.ReactNode }) {
  const Icon = state === 'on' ? Check : state === 'warn' ? CircleAlert : CircleDashed;
  return (
    <div className="flex gap-3 py-3">
      <span className={cn('mt-0.5 grid size-6 shrink-0 place-items-center rounded-full',
        state === 'on' ? 'bg-success/15 text-success' : state === 'warn' ? 'bg-warn/15 text-warn' : 'bg-sunken text-subtle')}>
        <Icon className="size-3.5" strokeWidth={2.5} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[13.5px] font-medium">{title}</span>
          <span className={cn('rounded-full px-2 py-px text-[11px] font-medium',
            state === 'on' ? 'bg-success/15 text-success' : state === 'warn' ? 'bg-warn/15 text-warn' : 'bg-sunken text-muted')}>
            {state === 'on' ? 'On' : state === 'warn' ? 'Needs attention' : 'Off'}
          </span>
          {action && <span className="ml-auto">{action}</span>}
        </div>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{text}</p>
        {fix && <p className="mt-1.5 rounded-md border border-border bg-sunken px-2.5 py-1.5 text-[12.5px] text-muted"><b className="font-medium text-fg">To turn it on:</b> {fix}</p>}
      </div>
    </div>
  );
}

function CopyBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <div className="relative">
      <Code className="max-h-72 whitespace-pre-wrap break-all pr-20">{text}</Code>
      <Button size="sm" variant="secondary" className="absolute right-2 top-2" onClick={copy} aria-label={`Copy ${label}`}>
        {copied ? <Check /> : <Copy />}{copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[12px] font-semibold text-accent-fg">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5 text-[13.5px] leading-relaxed">{children}</div>
    </li>
  );
}

const envFix = (key: string) => <>add <code className="rounded bg-elev px-1 font-mono text-[12px]">{key}=on</code> to the file <code className="rounded bg-elev px-1 font-mono text-[12px]">local-runtime/.env</code> on your PC, then restart Aero.</>;

// ---- page -------------------------------------------------------------------------------------
export default function SettingsPage() {
  const runtime = useRuntime();
  const d = runtime.details;
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="mx-auto max-w-3xl p-5 md:p-7">
      <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      <p className="mt-1 text-[13.5px] text-muted">How Aero runs on your PC, connecting Claude, and your account.</p>
      <nav className="sticky top-0 z-10 -mx-1 mt-4 flex gap-1.5 overflow-x-auto bg-bg/90 px-1 py-2 backdrop-blur" aria-label="Settings sections">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" onClick={() => scrollTo(s.id)}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-elev px-3 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:border-border-strong hover:text-fg">
            <s.icon className="size-3.5" />{s.label}
          </button>
        ))}
      </nav>
      <div className="mt-3 space-y-5">
        <YourPc />
        <ConnectClaude bridge={d?.mcp_bridge} />
        <Preferences />
        <Account />
      </div>
    </div>
  );
}

// ---- Your PC ---------------------------------------------------------------------------------
function YourPc() {
  const runtime = useRuntime();
  const d = runtime.details;
  const remote = runtime.mode === 'remote';
  const healthy = runtime.online && !runtime.authError && Boolean(d?.paired_email);
  const [showPair, setShowPair] = useState(false);

  const hero = remote
    ? runtime.pc?.online
      ? { tone: 'on' as State, title: 'Your PC is online', text: 'You\'re using Aero remotely. Chats and workflows you start here run on your PC.' }
      : { tone: 'warn' as State, title: 'Your PC is offline', text: 'Anything you start here waits and runs when Aero is running on your PC again.' }
    : !runtime.online
      ? { tone: 'off' as State, title: 'Aero isn\'t running on this PC', text: 'Start it to chat, run workflows and use your files. The steps are below.' }
      : runtime.authError || !d?.paired_email
        ? { tone: 'warn' as State, title: 'Aero is running, but not connected to your account', text: 'Fill in the connection details below once to pair it.' }
        : runtime.halted
          ? { tone: 'warn' as State, title: 'Aero is stopped', text: 'The emergency stop is on. Press Resume at the top of the page to start working again.' }
          : { tone: 'on' as State, title: 'Aero is running on this PC', text: 'Everything is connected. Here\'s what\'s turned on.' };

  return (
    <Section id="pc" icon={Monitor} title="Your PC" description="Aero runs on your computer. This shows what's working and what you can turn on.">
      <div className={cn('flex items-center gap-4 rounded-xl border p-4',
        hero.tone === 'on' ? 'border-success/30 bg-success/5' : hero.tone === 'warn' ? 'border-warn/40 bg-warn/5' : 'border-border bg-sunken')}>
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-full',
          hero.tone === 'on' ? 'bg-success/15 text-success' : hero.tone === 'warn' ? 'bg-warn/15 text-warn' : 'bg-elev text-subtle')}>
          {hero.tone === 'on' ? <Check className="size-5" strokeWidth={2.5} /> : hero.tone === 'warn' ? <CircleAlert className="size-5" /> : <Monitor className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{hero.title}</div>
          <div className="mt-0.5 text-[13px] text-muted">{hero.text}</div>
        </div>
        <Button size="sm" variant="ghost" onClick={() => void refreshRuntime()} aria-label="Check again" title="Check again"><RefreshCw /></Button>
      </div>

      {!runtime.online && !remote && (
        <div className="mt-4 rounded-lg border border-border p-4">
          <div className="text-[13.5px] font-medium">{desktop ? 'Restart the Aero engine' : 'Start Aero on this PC'}</div>
          {desktop ? (
            <p className="mt-2 text-[13px] text-muted">Right-click the Aero icon by the clock and choose <b className="text-fg">Restart Aero engine</b>. This page updates by itself.</p>
          ) : (<>
            <p className="mt-2 text-[13px] text-muted">The easy way: install the Aero Auto app. It runs Aero in the background and connects when you sign in.</p>
            <a href={DOWNLOADS.windows} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-medium text-accent-fg hover:opacity-90"><MonitorDown className="size-4" />Download for Windows</a>
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-muted hover:text-fg">Running from the source code instead?</summary>
              <ol className="mt-3 space-y-3">
                <Step n={1}>Open a terminal in your <b>aero-auto</b> folder.</Step>
                <Step n={2}>Run this command:<CopyBlock text="npm run dev:runtime" label="start command" /></Step>
                <Step n={3}>Come back here. This page updates by itself once Aero is running.</Step>
              </ol>
            </details>
          </>)}
        </div>
      )}

      {d && (
        <div className="mt-2 divide-y divide-border">
          <StatusRow state={d.paired_email ? 'on' : 'warn'} title="Connected to your account"
            text={d.paired_email ? <>Aero on this PC works for <b className="font-medium text-fg">{d.paired_email}</b>, so schedules and webhooks keep running when this page is closed.</> : 'Not connected yet. Use the connection details below.'}
            action={d.paired_email && <Button size="sm" variant="ghost" onClick={() => void unpair()}>Disconnect</Button>} />
          <StatusRow state={d.claude_code ? 'on' : 'off'} title="Claude Code"
            text={d.claude_code ? <>Installed ({d.claude_code}). Claude Code sessions in Command Center run here, using your Claude plan.</> : 'Not found on this PC. Claude Code runs your sessions and normal chats when no API key is set.'}
            fix={!d.claude_code && <>install Claude Code and sign in (the Setup guide shows how), then restart Aero.</>} />
          <StatusRow state={d.remote_control ? 'on' : 'off'} title="Phone remote"
            text={d.remote_control ? 'You can use this site from your phone or tablet while this PC is on.' : 'Use this site from your phone or tablet to send work to this PC.'}
            fix={!d.remote_control && envFix('AERO_REMOTE_CONTROL')} />
          <StatusRow state={d.desktop_sync ? 'on' : 'off'} title="Claude Desktop sessions"
            text={d.desktop_sync ? 'Your Claude Code sessions from the Claude Desktop app show up in Command Center, and you can continue them here.' : 'Show your Claude Code sessions from the Claude Desktop app in Command Center.'}
            fix={!d.desktop_sync && envFix('AERO_SYNC_CLAUDE_SESSIONS')} />
          <StatusRow state={d.anthropic_configured ? 'on' : 'off'} title="Claude API key (optional)"
            text={d.anthropic_configured ? 'Normal chats use your API key.' : 'Not needed. Normal chats use Claude Code with your Claude plan. Add a key only if you prefer to pay per use.'} />
          <StatusRow state={runtime.halted ? 'warn' : 'on'} title="Accepting work"
            text={runtime.halted ? 'The emergency stop is on, so nothing runs. Press Resume at the top of the page.' : 'Aero is ready. Use Emergency stop at the top to cancel everything at once.'} />
          {d.workspace_roots.length > 0 && (
            <div className="flex gap-3 py-3">
              <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-sunken text-muted"><FolderOpen className="size-3.5" /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium">Folders Aero can use</div>
                <p className="mt-0.5 text-[13px] text-muted">Files and commands are limited to these folders.</p>
                <div className="mt-2 space-y-1">
                  {d.workspace_roots.map((r) => <div key={r} className="truncate rounded-md border border-border bg-sunken px-2.5 py-1.5 font-mono text-[12px]" title={r}>{r}</div>)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {!remote && (
        <div className="mt-4 rounded-lg border border-border">
          <button type="button" onClick={() => setShowPair(!showPair)} aria-expanded={showPair || !healthy}
            className="flex w-full items-center gap-2 px-4 py-3 text-left text-[13.5px] font-medium">
            <Link2 className="size-4 text-subtle" />Connection details
            <span className="font-normal text-subtle">{healthy ? '· only needed to connect again' : '· needed once to connect'}</span>
            <ChevronDown className={cn('ml-auto size-4 text-subtle transition-transform', (showPair || !healthy) && 'rotate-180')} />
          </button>
          {(showPair || !healthy) && <PairForm />}
        </div>
      )}
    </Section>
  );

  async function unpair() {
    if (!confirm('Disconnect Aero on this PC from your account? Schedules and webhooks stop until you connect it again.')) return;
    try { await unpairRuntime(); toast.success('Disconnected'); } catch (e) { toast.error(errMsg(e)); }
    finally { void refreshRuntime(); }
  }
}

function PairForm() {
  const runtime = useRuntime();
  const [url, setUrl] = useState(runtimeConfig.url);
  const [token, setToken] = useState(runtimeConfig.token);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    runtimeConfig.url = url; runtimeConfig.token = token;
    setBusy(true);
    try {
      if (pw) { await pairRuntime(pw); setPw(''); toast.success('Connected to your account'); }
      else toast.success('Saved');
    } catch (err) { toast.error(errMsg(err)); }
    finally { setBusy(false); void refreshRuntime(); }
  };
  return (
    <form onSubmit={save} className="space-y-4 border-t border-border p-4">
      <Field label="1. Aero address on this PC" hint="normally leave as it is">
        <Input className="font-mono" value={url} onChange={(e) => setUrl(e.target.value)} />
      </Field>
      <Field label="2. Pairing token" hint="shown in the terminal when Aero starts, also saved in local-runtime/.aero/runtime-token">
        <Input className="font-mono" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="paste the token" autoComplete="off" />
      </Field>
      <Field label="3. Your Aero password" hint="used once to connect, never stored">
        <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={runtime.paired && !runtime.authError ? 'already connected' : 'your password'} autoComplete="current-password" />
      </Field>
      {runtime.authError && <ErrorNote>{runtime.authError}</ErrorNote>}
      <Button type="submit" loading={busy}><Link2 />{pw ? 'Connect' : 'Save'}</Button>
    </form>
  );
}

// ---- Connect Claude ----------------------------------------------------------------------------
function ConnectClaude({ bridge }: { bridge?: { command: string; args: string[]; env?: Record<string, string>; token_file: string } }) {
  const env = bridge?.env && Object.keys(bridge.env).length ? bridge.env : undefined;
  const desktopJson = bridge ? JSON.stringify({ mcpServers: { 'aero-auto': { command: bridge.command, args: bridge.args, ...(env ? { env } : {}) } } }, null, 2) : '';
  const quote = (s: string) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  const cli = bridge ? `claude mcp add --scope user${Object.entries(env ?? {}).map(([k, v]) => ` -e ${k}=${quote(v)}`).join('')} aero-auto -- ${[bridge.command, ...bridge.args].map(quote).join(' ')}` : '';
  return (
    <Section id="claude" icon={Plug} title="Connect Claude" description="Optional. Lets Claude Desktop or Claude Code use Aero's tools with your Claude plan, no API key needed.">
      {!bridge ? (
        <p className="text-[13.5px] text-muted">Start Aero on your PC and connect it to your account first (see <b className="text-fg">Your PC</b> above). The exact steps for your computer then appear here.</p>
      ) : (
        <Tabs defaultValue="desktop">
          <TabsList><TabsTrigger value="desktop">Claude Desktop app</TabsTrigger><TabsTrigger value="code">Claude Code (terminal)</TabsTrigger></TabsList>
          <TabsContent value="desktop" className="mt-4">
            <ol className="space-y-4">
              <Step n={1}>In Claude Desktop, open <b>Settings</b> → <b>Developer</b> → <b>Edit Config</b>. This opens a file called <code className="font-mono text-[12.5px]">claude_desktop_config.json</code>.</Step>
              <Step n={2}>Paste this into the file. If it already has a <code className="font-mono text-[12.5px]">"mcpServers"</code> section, add just the <code className="font-mono text-[12.5px]">"aero-auto"</code> part inside it.<div className="mt-2"><CopyBlock text={desktopJson} label="Claude Desktop config" /></div></Step>
              <Step n={3}>Save the file and restart Claude Desktop. You'll see <b>aero-auto</b> in its tools.</Step>
            </ol>
          </TabsContent>
          <TabsContent value="code" className="mt-4">
            <ol className="space-y-4">
              <Step n={1}>Open a terminal.</Step>
              <Step n={2}>Run this command once:<div className="mt-2"><CopyBlock text={cli} label="Claude Code command" /></div></Step>
              <Step n={3}>Start a new Claude Code session. Aero's tools are now available in it.</Step>
            </ol>
          </TabsContent>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-sunken p-3.5">
              <div className="flex items-center gap-2 text-[13px] font-medium"><Sparkles className="size-4 text-accent" />What Claude can do</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">Run and create workflows, schedule them, read and write files in your Aero folders, run commands, and use your connected MCP tools.</p>
            </div>
            <div className="rounded-lg border border-border bg-sunken p-3.5">
              <div className="flex items-center gap-2 text-[13px] font-medium"><ShieldCheck className="size-4 text-success" />You stay in charge</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">File changes and commands still wait for your approval. To cut off access, delete <code className="font-mono text-[11.5px] break-all">{bridge.token_file}</code> and restart Aero.</p>
            </div>
          </div>
          <p className="mt-3 text-[12px] text-subtle">Not working? Run <code className="font-mono">npm run build</code> once in your aero-auto folder, then try again.</p>
        </Tabs>
      )}
    </Section>
  );
}

// ---- Preferences --------------------------------------------------------------------------------
function Preferences() {
  const { session } = useSession();
  const { theme, setTheme } = useTheme();
  const soundsOn = useSoundsOn();
  const [name, setName] = useState('');
  const [model, setModel] = useState<string>(MODELS[0].id);
  useEffect(() => {
    void supabase.from('profiles').select('display_name').single().then(({ data }) => setName(data?.display_name ?? ''));
    void supabase.from('user_preferences').select('default_model').single().then(({ data }) => data && setModel(data.default_model));
  }, []);
  const save = async () => {
    const uid = session!.user.id;
    await supabase.from('profiles').update({ display_name: name }).eq('id', uid);
    await supabase.from('user_preferences').update({ default_model: model, theme }).eq('user_id', uid);
    toast.success('Preferences saved');
  };
  return (
    <Section id="prefs" icon={SlidersHorizontal} title="Preferences" description="Your name, the Claude model to use by default, and how the app looks and sounds.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="How Aero greets you" /></Field>
        <Field label="Default Claude model"><Select value={model} onChange={(e) => setModel(e.target.value)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</Select></Field>
      </div>
      <div className="mt-4 divide-y divide-border rounded-lg border border-border">
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="flex-1"><div className="text-[13.5px] font-medium">Theme</div><div className="text-[12.5px] text-muted">Dark or light</div></div>
          <div className="flex rounded-lg border border-border bg-sunken p-0.5">
            {(['dark', 'light'] as const).map((t) => (
              <button key={t} type="button" data-sfx="toggle" onClick={() => setTheme(t)}
                className={cn('rounded-md px-3 py-1 text-[12.5px] font-medium capitalize transition-colors', theme === t ? 'bg-elev text-fg shadow-sm' : 'text-muted hover:text-fg')}>{t}</button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="flex-1"><div className="flex items-center gap-1.5 text-[13.5px] font-medium"><Volume2 className="size-4 text-subtle" />Sound effects</div><div className="text-[12.5px] text-muted">Soft clicks for menus and buttons</div></div>
          <Switch checked={soundsOn} onCheckedChange={setSoundsOn} />
        </div>
      </div>
      <Button className="mt-4" onClick={() => void save()}>Save preferences</Button>
    </Section>
  );
}

// ---- Account --------------------------------------------------------------------------------------
function Account() {
  const { session } = useSession();
  const [pw, setPw] = useState('');
  const change = async () => {
    if (pw.length < 8) return toast.error('Use at least 8 characters');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) toast.error(error.message); else { toast.success('Password changed'); setPw(''); }
  };
  return (
    <Section id="account" icon={KeyRound} title="Account & privacy" description="Your sign-in details and where your data lives.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Email"><Input value={session?.user.email ?? ''} disabled /></Field>
        <Field label="New password" hint="at least 8 characters">
          <div className="flex gap-2"><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /><Button variant="secondary" onClick={() => void change()} disabled={!pw}>Change</Button></div>
        </Field>
      </div>
      <ul className="mt-4 space-y-2 text-[13px] text-muted">
        <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" /><span>API keys and tokens stay on your PC, in <code className="font-mono text-[12px]">local-runtime/.env</code>. They're never sent to this website or stored online.</span></li>
        <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" /><span>Your conversations and workflows are stored in your account, and only you can see them.</span></li>
        <li className="flex gap-2"><Smartphone className="mt-0.5 size-4 shrink-0 text-success" /><span>Lost a phone or signed in somewhere you shouldn't have? Sign out everywhere below.</span></li>
      </ul>
      <Button variant="secondary" className="mt-4" onClick={() => supabase.auth.signOut({ scope: 'global' })}><LogOut />Sign out on all devices</Button>
      <p className="mt-4 flex items-center gap-1.5 text-[12px] text-subtle"><TerminalSquare className="size-3.5" />Developers: more settings live in <code className="font-mono">local-runtime/.env</code> on your PC.</p>
    </Section>
  );
}
