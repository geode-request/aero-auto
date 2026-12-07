import { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { Check, Copy, CircleCheck, Circle, Smartphone, Download, MonitorDown } from 'lucide-react';
import { DOWNLOADS, desktop } from '@/lib/desktop';
import { cn } from '@/lib/utils';
import { Card, Note } from '@/components/ui';
import { setStepDone, useSetupSteps, type StepId } from '@/lib/setup';

const SITE = `${window.location.origin}${import.meta.env.BASE_URL}`;
const REPO = 'https://github.com/geode-request/aero-auto.git';

const ENV_FILE = [
  `SUPABASE_URL=${import.meta.env.VITE_SUPABASE_URL ?? ''}`,
  `SUPABASE_PUBLISHABLE_KEY=${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''}`,
  `AERO_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,${window.location.origin}`,
  'AERO_REMOTE_CONTROL=on',
].join('\n');

function Cmd({ children, label }: { children: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="my-2">
      {label && <div className="mb-1 text-[11px] text-subtle">{label}</div>}
      <div className="group relative">
        <pre className="overflow-x-auto rounded-md border border-border bg-sunken py-2.5 pl-3 pr-16 font-mono text-xs leading-relaxed text-fg">{children}</pre>
        <button onClick={() => { void navigator.clipboard.writeText(children); setOk(true); setTimeout(() => setOk(false), 1200); }}
          className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded border border-border bg-elev px-1.5 py-0.5 text-[11px] text-muted hover:text-fg">
          {ok ? <Check className="size-3" /> : <Copy className="size-3" />}{ok ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

function DownloadButton({ href, icon: Icon, children }: { href: string; icon: typeof Download; children: React.ReactNode }) {
  return (
    <a href={href} className="my-2 inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-[13px] font-medium text-accent-fg hover:opacity-90">
      <Icon className="size-4" />{children}
    </a>
  );
}

function Advanced({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group mt-3 rounded-lg border border-border px-3 py-2">
      <summary className="cursor-pointer text-[12.5px] font-medium text-muted hover:text-fg">{title}</summary>
      <div className="pt-1">{children}</div>
    </details>
  );
}

const P = ({ children }: { children: React.ReactNode }) => <p className="my-2 text-[13px] leading-relaxed text-muted">{children}</p>;

const BODY: Record<StepId, React.ReactNode> = {
  account: <P>You're signed in, so this one's done. Use the same email and password on every device.</P>,
  install: desktop ? <P>You're using the Aero Auto app, so this is done. Aero runs in the background and lives in the system tray by the clock.</P> : (<>
    <P>Download and run the Aero Auto app on your Windows PC. It installs in a few seconds, starts with Windows and runs quietly in the system tray. No Node.js, commands or settings files needed.</P>
    <DownloadButton href={DOWNLOADS.windows} icon={MonitorDown}>Download for Windows</DownloadButton>
    <Note>Windows may say it "protected your PC" because the app isn't code-signed yet. Click <b>More info</b>, then <b>Run anyway</b>.</Note>
    <Advanced title="Advanced: run Aero from the source code instead">
    <P>On your Windows PC, open <b>PowerShell</b> and install Node.js and Git (skip any you already have). Close and reopen PowerShell afterwards.</P>
    <Cmd>winget install OpenJS.NodeJS.LTS</Cmd>
    <Cmd>winget install Git.Git</Cmd>
    <P>Download Aero and build it:</P>
    <Cmd>{`git clone ${REPO}`}</Cmd>
    <Cmd>cd aero-auto</Cmd>
    <Cmd>npm.cmd install</Cmd>
    <Cmd>npm.cmd run build</Cmd>
    <P>Create the runtime's settings file. This opens Notepad; paste the block below, then save and close.</P>
    <Cmd>notepad local-runtime\.env</Cmd>
    <Cmd label="Contents of local-runtime\.env (this key is the public one, safe to use)">{ENV_FILE}</Cmd>
    <P>Start Aero. Leave this window open: your PC does the work while it runs.</P>
    <Cmd>npm.cmd run dev</Cmd>
    <Note>If PowerShell says running scripts is disabled, keep using <code>npm.cmd</code> as shown (not <code>npm</code>).</Note>
    </Advanced>
  </>),
  pair: (<>
    <P>Open the Aero Auto app on your PC and sign in. That's it: the app connects your PC to your account by itself.</P>
    <P>Signed in already and it still isn't connected? Go to <Link className="text-accent" to="/settings">Settings</Link>, enter your password under <b>Your PC</b> and press <b>Connect</b>.</P>
    <Advanced title="Running from source code? Pair by hand">
    <P>On the <b>PC</b>, open this site in a browser, go to <Link className="text-accent" to="/settings">Settings</Link> and fill in the Local runtime card:</P>
    <ul className="my-2 list-disc space-y-1 pl-5 text-[13px] text-muted">
      <li><b>Runtime URL</b>: leave as <code>http://127.0.0.1:4317</code></li>
      <li><b>Pairing token</b>: run this in a second PowerShell window inside the <code>aero-auto</code> folder and paste the result</li>
    </ul>
    <Cmd>Get-Content local-runtime\.aero\runtime-token</Cmd>
    <P>Enter your Aero password and press <b>Save &amp; pair</b>. The card should show "Paired as" with your email.</P>
    </Advanced>
  </>),
  claude: (<>
    <P>Aero uses Claude Code on your PC, so it runs on your Claude plan with no API key. Install it and sign in once:</P>
    <Cmd>npm.cmd install -g @anthropic-ai/claude-code</Cmd>
    <Cmd>claude</Cmd>
    <P>Follow the login prompt in the browser, then type <code>/exit</code>. If you'd rather use an API key, add <code>ANTHROPIC_API_KEY=...</code> to <code>local-runtime\.env</code> instead. It stays on your PC.</P>
  </>),
  remote: (<>
    <P>The Aero Auto app turns this on for you. To check or change it, right-click the Aero icon by the clock: <b>Let my phone control this PC</b> should be ticked.</P>
    <P>Your phone sends requests through your account, so no ports are opened on your PC. The terminal and file browser stay PC-only.</P>
    <Advanced title="Running from source code?">
    <P>The settings file above already has <code>AERO_REMOTE_CONTROL=on</code>. Restart Aero so it takes effect: press <b>Ctrl+C</b> in the Aero window, then:</P>
    <Cmd>npm.cmd run dev</Cmd>
    <P>Look for the line <b>"Remote control: ON"</b>.</P>
    </Advanced>
  </>),
  phone: (<>
    <P>On an <b>Android</b> phone, install the Aero Auto app and sign in with the same account:</P>
    <DownloadButton href={DOWNLOADS.android} icon={Download}>Download for Android</DownloadButton>
    <Note>Android asks you to allow installs from your browser the first time. Allow it for this download only.</Note>
    <P>On an <b>iPhone or iPad</b> (or if you'd rather not install anything), open this address and sign in:</P>
    <Cmd>{SITE}</Cmd>
    <P>To add it to your home screen, use <b>Share → Add to Home Screen</b> on iPhone/iPad or <b>⋮ → Add to Home screen</b> on Android. The top bar shows <b>PC online (remote)</b> while your PC is running Aero. Prompts and workflow runs you send from the phone run on the PC. Approve anything risky with the Approvals button.</P>
  </>),
};

export default function Setup() {
  const { steps, completed, total } = useSetupSteps();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash]);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <div className="rounded-2xl border border-border bg-elev p-5">
        <div className="flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="size-12" />
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">Set up Aero Auto</h1>
            <p className="text-[13px] text-muted">A few steps to run automations on your PC and control them from anywhere.</p>
          </div>
          <div className="shrink-0 text-right"><div className="text-xl font-semibold tabular-nums">{completed}/{total}</div><div className="text-[11px] text-subtle">done</div></div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${(completed / total) * 100}%` }} /></div>
        {completed === total && <p className="mt-3 text-[13px] font-medium text-success">All set! Aero is ready to go.</p>}
      </div>

      {steps.map((s, i) => (
        <Card key={s.id} id={s.id} className={cn('scroll-mt-4 p-4', s.done && 'opacity-80')}>
          <div className="flex items-start gap-3">
            {s.done ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" /> : <Circle className="mt-0.5 size-5 shrink-0 text-subtle" />}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className={cn('text-[14px] font-semibold', s.done && 'text-muted line-through decoration-subtle')}>{i + 1}. {s.title}</h2>
                {s.id === 'phone' && <Smartphone className="size-4 text-subtle" />}
                {s.manual && (
                  <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-muted">
                    <input type="checkbox" className="accent-[var(--accent)]" checked={s.done} onChange={(e) => setStepDone(s.id, e.target.checked)} />
                    Mark as done
                  </label>
                )}
              </div>
              {BODY[s.id]}
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
