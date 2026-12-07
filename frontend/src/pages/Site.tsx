// Public website: home page, pricing, shared header/footer. Shown to signed-out visitors
// (and at /home and /pricing when signed in).
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation, type LinkProps } from 'react-router-dom';
import { useTheme } from '@/components/layout/AppShell';
import { menuSounds, sfx, setSoundsOn, useSoundsOn } from '@/lib/sfx';
import {
  ArrowRight, Bot, Check, ChevronDown, ChevronRight, CircleHelp, Lock, MessageSquare, Monitor, Moon, Plug, ShieldCheck, Smartphone,
  Sun, Tag, Volume2, VolumeX, Maximize, Minimize, Play, Workflow, CalendarClock, Sparkles, Code, Laptop, Link2, Download, MonitorDown, Apple,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { DOWNLOADS } from '@/lib/desktop';
import { useIsAdmin } from '@/lib/admin';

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
function SiteLink({ to, onClick, ...rest }: Omit<LinkProps, 'to'> & { to: string }) {
  const home = useHomePath();
  const { pathname } = useLocation();
  if (!to.startsWith('#')) return <Link to={to} onClick={onClick} {...rest} />;
  return (
    <Link to={{ pathname: home, hash: to }} {...rest} onClick={(e) => {
      onClick?.(e);
      // Clicking the section you're already linked to doesn't change the URL, so scroll here too.
      if (pathname === home) document.getElementById(to.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    }} />
  );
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

/** Top menu. `spy` is the home-page section that marks the item active while it's on screen. */
const NAV: { to: string; label: string; hint: string; icon: typeof Sparkles; spy: string }[] = [
  { to: '#features', label: 'Features', hint: 'What Aero can do', icon: Sparkles, spy: 'features' },
  { to: '#how', label: 'How it works', hint: 'Set up in about ten minutes', icon: Workflow, spy: 'how' },
  { to: '#download', label: 'Download', hint: 'Windows and Android apps', icon: Download, spy: 'download' },
  { to: '#security', label: 'Security', hint: 'You stay in charge', icon: ShieldCheck, spy: 'security' },
  { to: '/pricing', label: 'Pricing', hint: 'Free to self-host', icon: Tag, spy: 'pricing' },
  { to: '#faq', label: 'FAQ', hint: 'Questions, answered', icon: CircleHelp, spy: 'faq' },
];

function ThemeButton({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const dark = theme === 'dark';
  return (
    <button type="button" data-sfx="toggle" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}
      className={cn('grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-sunken hover:text-fg', className)}>
      {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </button>
  );
}

function SoundButton({ className }: { className?: string }) {
  const on = useSoundsOn();
  return (
    <button type="button" data-sfx="none" onClick={() => { setSoundsOn(!on); if (!on) sfx.toggle(); }} aria-pressed={on}
      aria-label={on ? 'Turn menu sounds off' : 'Turn menu sounds on'} title={on ? 'Sounds on' : 'Sounds off'}
      className={cn('grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-sunken hover:text-fg', className)}>
      {on ? <Volume2 className="size-[18px]" /> : <VolumeX className="size-[18px]" />}
    </button>
  );
}

function SiteHeader({ scrolled, active, open, setOpen }: { scrolled: boolean; active: string | null; open: boolean; setOpen: (v: boolean) => void }) {
  const session = useSignedIn();
  const solid = scrolled || open;
  return (
    <>
      <header {...menuSounds} className={cn('sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow] duration-300',
        solid ? 'border-border bg-bg/85 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.5)] backdrop-blur-xl' : 'border-transparent bg-transparent')}>
        <div className="relative mx-auto flex h-16 max-w-6xl items-center gap-4 px-5">
          <Brand />
          <nav aria-label="Main" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-0.5 rounded-full border border-border bg-elev/70 p-1 shadow-sm backdrop-blur lg:flex">
            {NAV.map((n) => {
              const on = active === n.spy;
              return (
                <SiteLink key={n.to} to={n.to} aria-current={on ? 'true' : undefined}
                  className={cn('rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors', on ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-sunken hover:text-fg')}>
                  {n.label}
                </SiteLink>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <SoundButton className="hidden sm:grid" />
            <ThemeButton className="hidden sm:grid" />
            <div className="hidden items-center gap-1.5 lg:flex">
              {session ? <Link to="/" className={btn('primary')}>Open app<ArrowRight className="size-3.5" /></Link> : (<>
                <Link to="/login" className={btn('ghost')}>Sign in</Link>
                <Link to="/login?signup" className={cn(btn('primary'), 'group')}>Get started<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" /></Link>
              </>)}
            </div>
            <button type="button" data-sfx="none" onClick={() => { (open ? sfx.close : sfx.open)(); setOpen(!open); }} aria-expanded={open} aria-controls="site-menu" aria-label={open ? 'Close menu' : 'Open menu'}
              className="relative grid size-10 place-items-center rounded-lg text-fg transition-colors hover:bg-sunken lg:hidden">
              <span className={cn('absolute h-[2px] w-5 rounded-full bg-current transition-transform duration-300', open ? 'rotate-45' : '-translate-y-[6px]')} />
              <span className={cn('absolute h-[2px] w-5 rounded-full bg-current transition-opacity duration-200', open && 'opacity-0')} />
              <span className={cn('absolute h-[2px] w-5 rounded-full bg-current transition-transform duration-300', open ? '-rotate-45' : 'translate-y-[6px]')} />
            </button>
          </div>
        </div>
      </header>

      {/* phone / tablet menu (outside the header: its backdrop blur would trap a fixed child) */}
      <div id="site-menu" {...menuSounds} aria-hidden={!open} inert={!open}
        className={cn('fixed inset-x-0 bottom-0 top-16 z-30 flex flex-col bg-bg/95 backdrop-blur-xl transition-opacity duration-300 lg:hidden', open ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-4 pt-3">
          {NAV.map((n, i) => {
            const on = active === n.spy;
            return (
              <SiteLink key={n.to} to={n.to} onClick={() => setOpen(false)} aria-current={on ? 'true' : undefined}
                className={cn('flex items-center gap-3.5 rounded-xl px-3 py-3 transition-all duration-300', on ? 'bg-accent-soft' : 'active:bg-sunken', open ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0')}
                style={{ transitionDelay: open ? `${60 + i * 35}ms` : '0ms' }}>
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl border', on ? 'border-accent/40 bg-elev' : 'border-border bg-elev')}><n.icon className="size-[18px] text-accent" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold">{n.label}</span>
                  <span className="block text-[12.5px] text-muted">{n.hint}</span>
                </span>
                <ChevronRight className="size-4 text-subtle" />
              </SiteLink>
            );
          })}
        </nav>
        <div className={cn('border-t border-border p-4 transition-all duration-300', open ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0')} style={{ transitionDelay: open ? '240ms' : '0ms', paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          <div className="flex gap-2">
            {!session && <Link to="/login" onClick={() => setOpen(false)} className={cn(btn('outline', 'lg'), 'flex-1 justify-center')}>Sign in</Link>}
            <Link to={session ? '/' : '/login?signup'} onClick={() => setOpen(false)} className={cn(btn('primary', 'lg'), 'flex-1 justify-center')}>{session ? 'Open app' : 'Get started'}<ArrowRight className="size-4" /></Link>
          </div>
          <div className="mt-3 flex items-center justify-between text-[12.5px] text-muted">
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-fg">Source on GitHub</a>
            <span className="flex items-center gap-1">Sounds<SoundButton /><span className="ml-2">Theme</span><ThemeButton /></span>
          </div>
        </div>
      </div>
    </>
  );
}

function SiteFooter() {
  return (
    <footer {...menuSounds} className="border-t border-border">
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
  const [scrolled, setScrolled] = useState(false);
  const [spy, setSpy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    else scroller.current?.scrollTo({ top: 0 });
  }, [hash, pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { sfx.close(); setOpen(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  // Header style and the active menu item follow the scroll position.
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setScrolled(el.scrollTop > 8);
    const top = el.getBoundingClientRect().top;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
    let current: string | null = null;
    for (const n of NAV) {
      const s = document.getElementById(n.spy);
      if (s && (s.getBoundingClientRect().top - top <= 140 || atBottom)) current = n.spy;
    }
    setSpy(current);
  };
  const active = pathname === '/pricing' ? 'pricing' : spy;
  return (
    <div ref={scroller} onScroll={onScroll} className={cn('h-full bg-bg', open ? 'overflow-hidden' : 'overflow-y-auto')}>
      <SiteHeader scrolled={scrolled} active={active} open={open} setOpen={setOpen} />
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
  { icon: Laptop, title: 'Install the app', text: 'One download for Windows. Aero starts with your PC and runs quietly in the tray, listening only on your own computer.' },
  { icon: Link2, title: 'Sign in', text: 'Sign in inside the app and your PC is connected. No settings files or commands. Claude runs through your own Claude plan.' },
  { icon: Smartphone, title: 'Use it anywhere', text: 'Install the Android app or open the site on any phone, tablet or laptop. Ask, automate and approve wherever you are.' },
];

const FAQ: [string, string][] = [
  ['Is there an app?', 'Yes. The Windows app runs Aero on your PC and sets everything up for you, and the Android app lets you control it from your phone. On iPhone, open the site in Safari and choose Add to Home Screen.'],
  ['Do I need a Claude API key?', 'No. Aero uses Claude Code on your PC, signed in with your own Claude plan. If you do have an API key you can add it, and normal chats will use it.'],
  ['Does my PC have to be on?', 'Yes, the work runs on your PC. If it\'s off, anything you send from your phone waits in a queue and runs when Aero starts again.'],
  ['Can it change things on my computer without asking?', 'No. File edits, commands and other risky actions always wait for your approval. Nothing approves itself, and there\'s an emergency stop.'],
  ['Where is my data stored?', 'Conversations, workflows and settings are stored in your Supabase project, where row-level security limits every row to your account. API keys and tokens stay on your PC.'],
  ['Is it open source?', 'The code is on GitHub, so you can read exactly what runs on your machine.'],
];

function IntroVideo() {
  // Source: video/ (Remotion). Browsers only autoplay muted video, so it starts silent on a loop
  // (or paused, with reduced motion). Fullscreen restarts it from the beginning with sound.
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(Boolean(reduce));
  const [full, setFull] = useState(false);

  useEffect(() => {
    const onChange = () => {
      const isFull = document.fullscreenElement === box.current;
      setFull(isFull);
      setOverlay(false); // real fullscreen answered after all (or ended)
      if (!isFull && video.current) { video.current.muted = true; setMuted(true); }
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const withSound = (restart: boolean) => {
    const v = video.current;
    if (!v) return;
    if (restart) v.currentTime = 0;
    v.muted = false;
    setMuted(false);
    void v.play();
  };
  const toggleSound = () => {
    const v = video.current;
    if (!v) return;
    if (v.muted) withSound(false);
    else { v.muted = true; setMuted(true); }
  };
  // Fallback when the browser refuses real fullscreen (some embedded browsers): fill the window.
  const [overlay, setOverlay] = useState(false);
  const exitOverlay = () => { setOverlay(false); setFull(false); if (video.current) video.current.muted = true; setMuted(true); };
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') exitOverlay(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay]);
  const toggleFull = async () => {
    const v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!v) return;
    if (overlay) { exitOverlay(); return; }
    if (document.fullscreenElement) { await document.exitFullscreen().catch(() => {}); return; }
    withSound(true);
    if (box.current?.requestFullscreen) {
      try {
        // Some embedded browsers never answer the request, so don't wait on it for long.
        await Promise.race([box.current.requestFullscreen(), new Promise((r) => setTimeout(r, 700))]);
        await new Promise((r) => setTimeout(r, 150));
        if (document.fullscreenElement) return;
      } catch { /* refused: use the overlay */ }
    } else if (v.webkitEnterFullscreen) {
      v.webkitEnterFullscreen(); // iPhone: only the video element itself can go fullscreen
      return;
    }
    withSound(false); // a fullscreen that was dropped muted it again
    setOverlay(true);
    setFull(true);
  };
  const togglePlay = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play(); else v.pause();
  };

  const ctrl = 'grid size-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur transition hover:scale-105 hover:bg-black/75';
  return (
    <div className="relative mx-auto w-full max-w-[640px]">
      <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-[radial-gradient(60%_60%_at_50%_40%,var(--accent-soft),transparent)]" />
      <div ref={box} className={cn('group relative overflow-hidden bg-[#0a0c10]', full ? cn('grid h-full w-full place-items-center', overlay && 'fixed inset-0 z-[70] bg-black') : 'rounded-2xl border border-border-strong shadow-2xl shadow-black/30')}>
        <video ref={video} className={cn('block w-full cursor-pointer', full ? 'h-full object-contain' : 'aspect-[16/10]')}
          src={`${BASE}intro.mp4`} poster={`${BASE}intro-poster.jpg`} autoPlay={!reduce} muted loop playsInline preload="metadata"
          onClick={full ? togglePlay : () => void toggleFull()} onPlay={() => setPaused(false)} onPause={() => setPaused(true)}
          aria-label="Demo: a task sent from a phone runs on the PC in Claude Code, waits for approval, then finishes" />
        {paused && (
          <button type="button" onClick={() => (full ? togglePlay() : withSound(true))} aria-label="Play the demo with sound"
            className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-accent text-accent-fg shadow-xl transition hover:scale-105">
            <Play className="ml-1 size-7 fill-current" />
          </button>
        )}
        <div className={cn('absolute bottom-3 right-3 flex gap-2 transition-opacity', full ? 'bottom-6 right-6' : 'sm:opacity-80 sm:group-hover:opacity-100')}>
          {muted && !full && (
            <button type="button" onClick={toggleSound} className="flex h-10 items-center gap-2 rounded-full bg-black/55 pl-3 pr-4 text-[13px] font-medium text-white backdrop-blur transition hover:bg-black/75">
              <VolumeX className="size-4" />Tap for sound
            </button>
          )}
          {(!muted || full) && (
            <button type="button" onClick={toggleSound} className={ctrl} aria-label={muted ? 'Turn sound on' : 'Mute'} title={muted ? 'Sound on' : 'Mute'}>
              {muted ? <VolumeX className="size-[18px]" /> : <Volume2 className="size-[18px]" />}
            </button>
          )}
          <button type="button" onClick={() => void toggleFull()} className={ctrl} aria-label={full ? 'Exit full screen' : 'Watch full screen with sound'} title={full ? 'Exit full screen' : 'Full screen'}>
            {full ? <Minimize className="size-[18px]" /> : <Maximize className="size-[18px]" />}
          </button>
        </div>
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
  const admin = useIsAdmin();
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
          {admin
            ? <Link to="/admin" className={cn(btn('primary'), 'mt-6 justify-center')}>Unlocked (admin)</Link>
            : p.available
            ? <Link to={session ? '/' : '/login?signup'} className={cn(btn('primary'), 'mt-6 justify-center')}>{session ? 'Open app' : p.cta}</Link>
            : <span className={cn(btn('outline'), 'mt-6 cursor-default justify-center opacity-60')}>{p.cta}</span>}
        </div>
      ))}
    </div>
  );
}

function DownloadCard({ icon: Icon, name, detail, href, cta, points, note }: { icon: typeof Bot; name: string; detail: string; href: string; cta: string; points: string[]; note: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-elev p-6">
      <div className="flex items-center gap-3">
        <div className="grid size-11 place-items-center rounded-xl bg-accent-soft"><Icon className="size-5 text-accent" /></div>
        <div><div className="text-[16px] font-semibold">{name}</div><div className="text-[12.5px] text-subtle">{detail}</div></div>
      </div>
      <ul className="mt-5 flex-1 space-y-2">
        {points.map((p) => <li key={p} className="flex gap-2 text-[13.5px] text-muted"><Check className="mt-0.5 size-4 shrink-0 text-success" />{p}</li>)}
      </ul>
      <a href={href} className={cn(btn('primary', 'lg'), 'mt-6 w-full justify-center')}><Download className="size-4" />{cta}</a>
      <p className="mt-3 text-[12px] leading-relaxed text-subtle">{note}</p>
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
          <IntroVideo />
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
        <SectionTitle eyebrow="How it works" title="Set up in about two minutes" text="The website is your control panel. Your PC does the work." />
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

      {/* download */}
      <section id="download" className="scroll-mt-16 px-5 py-20">
        <SectionTitle eyebrow="Download" title="Get the apps" text="Install Aero on your PC to do the work, and on your phone to stay in control. Both are free." />
        <div className="mx-auto mt-12 grid max-w-4xl gap-4 md:grid-cols-2">
          <DownloadCard icon={MonitorDown} name="Windows" detail="Windows 10 or 11, 64-bit · about 100 MB" href={DOWNLOADS.windows} cta="Download for Windows"
            points={['Runs Aero on your PC, no setup or commands', 'Connects when you sign in', 'Starts with Windows and lives in the tray', 'Phone remote control is on from the start']}
            note={<>Windows may say the app is unrecognized because it isn't code-signed yet. Choose <b className="text-fg">More info</b>, then <b className="text-fg">Run anyway</b>.</>} />
          <DownloadCard icon={Smartphone} name="Android" detail="Android 6 or newer" href={DOWNLOADS.android} cta="Download for Android"
            points={['Send prompts and workflows to your PC', 'Approve or reject risky actions', 'Follow Claude Code sessions live', 'Stays signed in']}
            note={<>Android asks you to allow installs from your browser the first time. Allow it for this download only.</>} />
        </div>
        <div className="mx-auto mt-6 flex max-w-4xl flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13px] text-muted">
          <span className="flex items-center gap-1.5"><Apple className="size-4" />iPhone or iPad: open this site in Safari, then Share → Add to Home Screen</span>
          <a href={DOWNLOADS.releases} target="_blank" rel="noreferrer" className="text-accent hover:underline">All releases</a>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="text-accent hover:underline">Build from source</a>
        </div>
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
