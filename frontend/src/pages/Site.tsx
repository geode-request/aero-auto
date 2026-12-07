// Public website: home page, pricing, shared header/footer. Shown to signed-out visitors
// (and at /home and /pricing when signed in).
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight, Bot, Check, ChevronDown, Lock, MessageSquare, Menu, Monitor, Plug, ShieldCheck, Smartphone,
  TerminalSquare, Workflow, X, CalendarClock, Sparkles, Code, Laptop, Link2,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const BASE = import.meta.env.BASE_URL;
const REPO_URL = 'https://github.com/geode-request/aero-auto';

// ---- Pricing: edit plans here -------------------------------------------------------
// Only Personal is available today. Paid plans are shown as "Coming soon" (no checkout).
interface Plan { name: string; price: string; period?: string; blurb: string; features: string[]; cta: string; available: boolean; highlight?: boolean }
export const PLANS: Plan[] = [
  {
    name: 'Personal', price: '$0', period: 'forever', available: true, cta: 'Get started free',
    blurb: 'Everything, self-hosted on your own PC. Uses your Claude plan through Claude Code.',
    features: ['Chat and Claude Code sessions', 'Workflows, schedules and webhooks', 'Phone remote control', 'Approvals for every risky action', 'MCP hub and custom tools', 'Claude Desktop session sync'],
  },
  {
    name: 'Pro', price: '$12', period: 'per month', available: false, highlight: true, cta: 'Coming soon',
    blurb: 'For people who run Aero every day and want more convenience.',
    features: ['Everything in Personal', 'Push notifications for approvals', 'Longer history and run logs', 'Priority email support'],
  },
  {
    name: 'Team', price: '$29', period: 'per user / month', available: false, cta: 'Coming soon',
    blurb: 'Share agents and workflows with your team, each on their own machine.',
    features: ['Everything in Pro', 'Shared workflows and agents', 'Team approvals and roles', 'Audit log export'],
  },
];

// ---- layout -----------------------------------------------------------------------------
/** Whether the visitor is signed in (provided by main.tsx). Signed in, the site lives at /home. */
export const SignedInContext = createContext(false);
const useSignedIn = () => useContext(SignedInContext);
const useHomePath = () => (useSignedIn() ? '/home' : '/');
/** Section anchors ("#faq") go to the home page's section; other paths are plain routes. */
function SiteLink({ to, ...rest }: { to: string; className?: string; onClick?: () => void; children: React.ReactNode }) {
  const home = useHomePath();
  return <Link to={to.startsWith('#') ? { pathname: home, hash: to } : to} {...rest} />;
}

function Brand() {
  const home = useHomePath();
  return (
    <Link to={home} className="flex items-center gap-2">
      <img src={`${BASE}logo.png`} alt="" className="size-8" />
      <span className="text-[13px] font-semibold tracking-[0.16em]">AERO <span className="text-muted">AUTO</span></span>
    </Link>
  );
}

const NAV_LINKS: [string, string][] = [['#features', 'Features'], ['#how', 'How it works'], ['/pricing', 'Pricing'], ['#faq', 'FAQ']];

function SiteHeader() {
  const session = useSignedIn();
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  useEffect(() => setOpen(false), [pathname, hash]);
  const appLink = session ? '/' : '/login';
  return (
    <header className="sticky top-0 z-30 border-b border-border/60 bg-bg/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5">
        <Brand />
        <nav className="hidden items-center gap-5 text-[13px] text-muted md:flex">
          {NAV_LINKS.map(([to, label]) => <SiteLink key={to} to={to} className="hover:text-fg">{label}</SiteLink>)}
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          {session ? <Link to="/" className={btn('primary')}>Open app<ArrowRight className="size-3.5" /></Link> : (<>
            <Link to="/login" className={btn('ghost')}>Sign in</Link>
            <Link to="/login?signup" className={btn('primary')}>Get started</Link>
          </>)}
        </div>
        <button className="ml-auto grid size-9 place-items-center rounded-md text-muted hover:text-fg md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">{open ? <X className="size-5" /> : <Menu className="size-5" />}</button>
      </div>
      {open && (
        <div className="border-t border-border bg-elev px-5 py-3 md:hidden">
          {NAV_LINKS.map(([to, label]) => <SiteLink key={to} to={to} onClick={() => setOpen(false)} className="block py-2 text-[14px] text-muted">{label}</SiteLink>)}
          <div className="mt-2 flex gap-2">
            {!session && <Link to="/login" className={cn(btn('outline'), 'flex-1 justify-center')}>Sign in</Link>}
            <Link to={session ? appLink : '/login?signup'} className={cn(btn('primary'), 'flex-1 justify-center')}>{session ? 'Open app' : 'Get started'}</Link>
          </div>
        </div>
      )}
    </header>
  );
}

function SiteFooter() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <Brand />
          <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-muted">Your AI operations center. It runs on your own PC, and you can use it from anywhere.</p>
        </div>
        <div className="space-y-2 text-[13px]">
          <div className="font-semibold">Product</div>
          <SiteLink to="#features" className="block text-muted hover:text-fg">Features</SiteLink>
          <Link to="/pricing" className="block text-muted hover:text-fg">Pricing</Link>
          <SiteLink to="#security" className="block text-muted hover:text-fg">Security</SiteLink>
        </div>
        <div className="space-y-2 text-[13px]">
          <div className="font-semibold">Get going</div>
          <Link to="/login?signup" className="block text-muted hover:text-fg">Create an account</Link>
          <Link to="/login" className="block text-muted hover:text-fg">Sign in</Link>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="block text-muted hover:text-fg">Source on GitHub</a>
        </div>
      </div>
      <div className="border-t border-border py-5 text-center text-[12px] text-subtle">© {new Date().getFullYear()} Aero Auto. Claude and Claude Code are products of Anthropic; Aero Auto is an independent project.</div>
    </footer>
  );
}

function btn(kind: 'primary' | 'ghost' | 'outline', size: 'md' | 'lg' = 'md') {
  return cn('inline-flex items-center gap-1.5 rounded-lg font-medium transition-colors',
    size === 'lg' ? 'h-11 px-5 text-[14px]' : 'h-9 px-3.5 text-[13px]',
    kind === 'primary' && 'bg-accent text-accent-fg hover:opacity-90',
    kind === 'ghost' && 'text-muted hover:text-fg',
    kind === 'outline' && 'border border-border-strong text-fg hover:bg-sunken');
}

export function SiteLayout({ children }: { children: React.ReactNode }) {
  const { hash, pathname } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    else scroller.current?.scrollTo({ top: 0 });
  }, [hash, pathname]);
  return (
    <div ref={scroller} className="h-full overflow-y-auto bg-bg">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}

// ---- home -------------------------------------------------------------------------------
const FEATURES = [
  { icon: MessageSquare, title: 'Chat or Claude Code', text: 'Have a normal conversation with Claude, or start a full Claude Code session that can read your files and do real work.' },
  { icon: Smartphone, title: 'Your phone is the remote', text: 'Send a prompt or start a workflow from your phone. Your PC picks it up in seconds, and runs it later if it\'s off.' },
  { icon: ShieldCheck, title: 'You approve the risky parts', text: 'Edits, commands and other risky actions wait for your OK, with Approve and Reject buttons right in the chat.' },
  { icon: Workflow, title: 'Workflows and schedules', text: 'Build automations on a visual canvas. Run them on a timer, from a webhook, or by asking Claude.' },
  { icon: Plug, title: 'MCP tools', text: 'Connect MCP servers and use their tools from chats, agents and workflows. Claude Desktop can drive Aero too.' },
  { icon: Monitor, title: 'Desktop session sync', text: 'Claude Code sessions from Claude Desktop show up in Aero, so you can pick one up from your phone.' },
];

const STEPS = [
  { icon: Laptop, title: 'Install on your PC', text: 'One download and a few commands. Aero runs quietly in a window and only listens on your own computer.' },
  { icon: Link2, title: 'Pair your account', text: 'Sign in on the website and pair your PC once. Claude runs through your own Claude plan; no API key needed.' },
  { icon: Smartphone, title: 'Use it anywhere', text: 'Open the site on your phone, tablet or laptop. Ask, automate and approve wherever you are.' },
];

const FAQ: [string, string][] = [
  ['Do I need a Claude API key?', 'No. Aero uses Claude Code on your PC, signed in with your own Claude plan. If you do have an API key you can add it, and normal chats will use it.'],
  ['Does my PC have to be on?', 'Yes, the work runs on your PC. If it\'s off, anything you send from your phone waits in a queue and runs when Aero starts again.'],
  ['Can it change things on my computer without asking?', 'No. File edits, commands and other risky actions always wait for your approval. Nothing approves itself, and there\'s an emergency stop.'],
  ['Where is my data stored?', 'Conversations, workflows and settings are stored in your Supabase project, where row-level security limits every row to your account. API keys and tokens stay on your PC.'],
  ['Is it open source?', 'The code is on GitHub, so you can read exactly what runs on your machine.'],
];

function AppPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[560px]">
      <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-[radial-gradient(60%_60%_at_50%_40%,var(--accent-soft),transparent)]" />
      <div className="overflow-hidden rounded-2xl border border-border-strong bg-elev shadow-2xl shadow-black/30">
        <div className="flex items-center gap-1.5 border-b border-border px-3 py-2.5">
          <span className="size-2.5 rounded-full bg-danger/70" /><span className="size-2.5 rounded-full bg-warn/70" /><span className="size-2.5 rounded-full bg-success/70" />
          <span className="ml-3 text-[11px] text-subtle">Command Center</span>
          <span className="ml-auto flex items-center gap-1.5 rounded-md border border-border bg-sunken px-2 py-0.5 text-[10.5px] text-muted"><TerminalSquare className="size-3 text-accent" />Claude Code</span>
        </div>
        <div className="space-y-3 p-4 text-left text-[12.5px]">
          <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-md bg-accent-soft px-3 py-2">Rename my vacation photos by date and put them in folders by month</div>
          <div className="rounded-lg border border-border bg-sunken px-3 py-1.5 font-mono text-[11px] text-muted"><span className="text-fg">Glob</span> photos/**/*.jpg <Check className="inline size-3 text-success" /></div>
          <div className="text-muted">Found 214 photos. I'll write a small script that reads each photo's date and moves it into <code className="rounded bg-sunken px-1 font-mono text-[11px]">2026-07/</code> style folders.</div>
          <div className="rounded-xl border border-warn/50 bg-warn/5 p-3">
            <div className="flex items-center gap-2 font-medium"><ShieldCheck className="size-4 text-warn" />Claude Code wants to run: python organize.py</div>
            <div className="mt-2.5 flex gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-[11.5px] font-medium text-accent-fg"><Check className="size-3" />Approve</span>
              <span className="inline-flex items-center gap-1 rounded-md border border-border-strong px-2.5 py-1 text-[11.5px]"><X className="size-3" />Reject</span>
            </div>
          </div>
        </div>
      </div>
      <div className="absolute -bottom-6 -right-3 hidden w-44 rotate-3 rounded-2xl border border-border-strong bg-elev p-3 shadow-xl sm:block">
        <div className="flex items-center gap-1.5 text-[10.5px] text-muted"><Smartphone className="size-3" />From your phone</div>
        <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-medium"><span className="size-1.5 rounded-full bg-success" />PC online</div>
        <div className="mt-1 text-[10.5px] text-subtle">1 approval waiting</div>
      </div>
    </div>
  );
}

function SectionTitle({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-accent">{eyebrow}</div>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
      {text && <p className="mt-3 text-[14.5px] leading-relaxed text-muted">{text}</p>}
    </div>
  );
}

function PlanCards() {
  const session = useSignedIn();
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {PLANS.map((p) => (
        <div key={p.name} className={cn('relative flex flex-col rounded-2xl border bg-elev p-6', p.highlight ? 'border-accent shadow-lg shadow-accent/10' : 'border-border')}>
          {p.highlight && <span className="absolute -top-2.5 left-6 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-accent-fg">Popular</span>}
          <div className="text-[15px] font-semibold">{p.name}</div>
          <div className="mt-3 flex items-baseline gap-1.5"><span className="text-3xl font-semibold tracking-tight">{p.price}</span>{p.period && <span className="text-[13px] text-muted">{p.period}</span>}</div>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">{p.blurb}</p>
          <ul className="mt-5 flex-1 space-y-2 text-[13px]">
            {p.features.map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-accent" />{f}</li>)}
          </ul>
          {p.available
            ? <Link to={session ? '/' : '/login?signup'} className={cn(btn('primary'), 'mt-6 justify-center')}>{session ? 'Open app' : p.cta}</Link>
            : <span className={cn(btn('outline'), 'mt-6 cursor-default justify-center opacity-60')}>{p.cta}</span>}
        </div>
      ))}
    </div>
  );
}

function FaqList({ items }: { items: [string, string][] }) {
  return (
    <div className="mx-auto max-w-2xl divide-y divide-border rounded-2xl border border-border bg-elev">
      {items.map(([q, a]) => (
        <details key={q} className="group px-5 py-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-medium">{q}<ChevronDown className="size-4 shrink-0 text-subtle transition-transform group-open:rotate-180" /></summary>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{a}</p>
        </details>
      ))}
    </div>
  );
}

export function Home() {
  const session = useSignedIn();
  useEffect(() => { document.title = 'Aero Auto: your AI operations center'; }, []);
  return (
    <SiteLayout>
      {/* hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(50%_50%_at_70%_0%,var(--accent-soft),transparent)]" />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-14 sm:pt-20 lg:grid-cols-[1.05fr_1fr]">
          <div className="text-center lg:text-left">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elev px-3 py-1 text-[12px] text-muted"><Sparkles className="size-3.5 text-accent" />Powered by Claude and Claude Code</span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">Your AI operations center, <span className="bg-gradient-to-r from-accent to-[#a5b8ff] bg-clip-text text-transparent">running on your own PC.</span></h1>
            <p className="mx-auto mt-5 max-w-xl text-[15.5px] leading-relaxed text-muted lg:mx-0">Chat with Claude, hand real tasks to Claude Code, and automate the rest with workflows and schedules. Control all of it from your phone, and approve anything risky first.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
              <Link to={session ? '/' : '/login?signup'} className={btn('primary', 'lg')}>{session ? 'Open the app' : 'Get started free'}<ArrowRight className="size-4" /></Link>
              <SiteLink to="#how" className={btn('outline', 'lg')}>See how it works</SiteLink>
            </div>
            <div className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[12.5px] text-subtle lg:justify-start">
              <span className="flex items-center gap-1.5"><Check className="size-3.5 text-success" />No API key needed</span>
              <span className="flex items-center gap-1.5"><Check className="size-3.5 text-success" />Your files stay on your PC</span>
              <span className="flex items-center gap-1.5"><Check className="size-3.5 text-success" />Free to self-host</span>
            </div>
          </div>
          <AppPreview />
        </div>
      </section>

      {/* introduction */}
      <section className="border-y border-border bg-elev/50">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 md:grid-cols-3">
          {[
            [Bot, 'One place for your AI', 'Conversations, Claude Code sessions, agents and automations live together. Pick up anything on any device.'],
            [Lock, 'Private by design', 'Aero runs on your machine, under your control. Your keys never leave it, and nothing is open to the internet.'],
            [CalendarClock, 'Works while you don\'t', 'Schedules and webhooks keep your automations going, and every step is logged so you can see what happened.'],
          ].map(([Icon, title, text]) => {
            const I = Icon as typeof Bot;
            return (
              <div key={title as string} className="flex gap-3.5">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-sunken"><I className="size-5 text-accent" /></div>
                <div><div className="text-[14.5px] font-semibold">{title as string}</div><p className="mt-1 text-[13.5px] leading-relaxed text-muted">{text as string}</p></div>
              </div>
            );
          })}
        </div>
      </section>

      {/* features */}
      <section id="features" className="scroll-mt-16 px-5 py-20">
        <SectionTitle eyebrow="Features" title="Everything you need to put Claude to work" text="Start with a quick question, then build your way up to automations that run on their own." />
        <div className="mx-auto mt-12 grid max-w-6xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-2xl border border-border bg-elev p-5 transition-colors hover:border-border-strong">
              <div className="grid size-9 place-items-center rounded-lg bg-accent-soft"><f.icon className="size-[18px] text-accent" /></div>
              <div className="mt-4 text-[14.5px] font-semibold">{f.title}</div>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* how it works */}
      <section id="how" className="scroll-mt-16 border-y border-border bg-elev/50 px-5 py-20">
        <SectionTitle eyebrow="How it works" title="Set up in about ten minutes" text="The website is your control panel. Your PC does the work." />
        <div className="mx-auto mt-12 grid max-w-5xl gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="relative text-center">
              <div className="mx-auto grid size-12 place-items-center rounded-2xl border border-border-strong bg-elev"><s.icon className="size-5 text-accent" /></div>
              <div className="mt-4 text-[12px] font-semibold text-accent">Step {i + 1}</div>
              <div className="mt-1 text-[15px] font-semibold">{s.title}</div>
              <p className="mx-auto mt-1.5 max-w-xs text-[13.5px] leading-relaxed text-muted">{s.text}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 text-center"><Link to={session ? '/setup' : '/login?signup'} className={btn('primary', 'lg')}>{session ? 'Open the setup guide' : 'Create your account'}<ArrowRight className="size-4" /></Link></div>
      </section>

      {/* security */}
      <section id="security" className="scroll-mt-16 px-5 py-20">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-accent">Security</div>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Powerful, without handing over the keys</h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-muted">Letting AI act on your computer only works if you stay in charge. Aero is built around that.</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {[
              'Risky actions always wait for your approval',
              'Emergency stop halts everything at once',
              'Nothing on your PC is exposed to the internet',
              'API keys and tokens never leave your PC',
              'Row-level security on every table',
              'Full activity log of what ran and when',
            ].map((t) => <li key={t} className="flex gap-2.5 rounded-xl border border-border bg-elev p-3.5 text-[13.5px]"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />{t}</li>)}
          </ul>
        </div>
      </section>

      {/* pricing */}
      <section id="pricing" className="scroll-mt-16 border-y border-border bg-elev/50 px-5 py-20">
        <SectionTitle eyebrow="Pricing" title="Free to run yourself" text="Self-hosting is free. Your Claude usage goes through your own Claude plan or API key." />
        <div className="mx-auto mt-12 max-w-5xl"><PlanCards /></div>
      </section>

      {/* faq */}
      <section id="faq" className="scroll-mt-16 px-5 py-20">
        <SectionTitle eyebrow="FAQ" title="Questions, answered" />
        <div className="mt-10"><FaqList items={FAQ} /></div>
      </section>

      {/* final cta */}
      <section className="px-5 pb-20">
        <div className="mx-auto max-w-4xl overflow-hidden rounded-3xl border border-border-strong bg-elev px-6 py-12 text-center">
          <img src={`${BASE}logo.png`} alt="" className="mx-auto size-14" />
          <h2 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">Put Claude to work on your own terms</h2>
          <p className="mx-auto mt-3 max-w-lg text-[14.5px] text-muted">Create a free account, connect your PC, and send your first task from your phone today.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link to={session ? '/' : '/login?signup'} className={btn('primary', 'lg')}>{session ? 'Open the app' : 'Get started free'}<ArrowRight className="size-4" /></Link>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className={btn('outline', 'lg')}><Code className="size-4" />View on GitHub</a>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}

// ---- pricing page --------------------------------------------------------------------------
const PRICING_FAQ: [string, string][] = [
  ['What does the free plan include?', 'Everything Aero does today: chats, Claude Code sessions, workflows, schedules, webhooks, MCP tools, phone remote control and Claude Desktop session sync. There are no limits on workflows or runs.'],
  ['Do I pay for Claude separately?', 'Aero doesn\'t charge for AI usage. Claude runs through your own Claude plan (via Claude Code) or your own API key, billed by Anthropic.'],
  ['When are Pro and Team coming?', 'They\'re planned but not available yet, and there\'s nothing to buy today. Everything you set up on Personal will carry over.'],
];

export function Pricing() {
  useEffect(() => { document.title = 'Pricing · Aero Auto'; }, []);
  return (
    <SiteLayout>
      <section className="px-5 pb-16 pt-14 sm:pt-20">
        <SectionTitle eyebrow="Pricing" title="Simple pricing. Free to start." text="Run Aero on your own PC for free, forever. Paid plans for extra convenience and teams are on the way." />
        <div className="mx-auto mt-12 max-w-5xl"><PlanCards /></div>
        <p className="mx-auto mt-6 max-w-2xl text-center text-[12.5px] text-subtle">Prices in USD. Pro and Team aren't on sale yet and the details may change.</p>
      </section>
      <section className="border-t border-border bg-elev/50 px-5 py-16">
        <SectionTitle eyebrow="FAQ" title="Pricing questions" />
        <div className="mt-10"><FaqList items={PRICING_FAQ} /></div>
      </section>
    </SiteLayout>
  );
}
