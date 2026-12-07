import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import {
  LayoutDashboard, Terminal as TerminalIcon, Bot, Activity, MessagesSquare, Workflow, CalendarClock, History,
  Plug, Wrench, Server, FolderKanban, Files, SquareTerminal, Radio, ShieldCheck, Settings, OctagonX, Bell,
  Menu, Sun, Moon, LogOut, Globe, Volume2, VolumeX, Play, ShieldAlert, Check, X, ChevronsLeft, ChevronDown, ListChecks, CircleCheck, UserRound, Crown,
} from 'lucide-react';
import { useIsAdmin } from '@/lib/admin';
import { inApp } from '@/lib/desktop';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { clickSounds, menuSounds, setSoundsOn, sfx, useSoundsOn } from '@/lib/sfx';
import { rt } from '@/lib/runtime';
import { useRuntime, useTable, refreshRuntime, useSession } from '@/lib/hooks';
import { useSetupSteps } from '@/lib/setup';
import { cn, timeAgo, errMsg } from '@/lib/utils';
import { Button, Dialog, Badge, Code } from '@/components/ui';

const NAV = [
  { section: 'Overview', items: [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/command', label: 'Command Center', icon: TerminalIcon },
  ] },
  { section: 'AI Management', items: [
    { to: '/agents', label: 'Agent Studio', icon: Bot },
    { to: '/activity/agents', label: 'Agent Activity', icon: Activity },
    { to: '/conversations', label: 'Conversations', icon: MessagesSquare },
  ] },
  { section: 'Automation', items: [
    { to: '/workflows', label: 'Workflow Studio', icon: Workflow },
    { to: '/schedules', label: 'Scheduled Tasks', icon: CalendarClock },
    { to: '/executions', label: 'Execution History', icon: History },
  ] },
  { section: 'Integrations', items: [
    { to: '/mcp', label: 'MCP Hub', icon: Plug },
    { to: '/tools', label: 'Connected Tools', icon: Wrench },
    { to: '/servers', label: 'Server Management', icon: Server },
  ] },
  { section: 'Workspace', items: [
    { to: '/projects', label: 'Projects', icon: FolderKanban },
    { to: '/files', label: 'File Manager', icon: Files },
    { to: '/terminal', label: 'Terminal', icon: SquareTerminal },
  ] },
  { section: 'System', items: [
    { to: '/activity', label: 'Activity Center', icon: Radio, end: true },
    { to: '/permissions', label: 'Permissions', icon: ShieldCheck },
    { to: '/settings', label: 'Settings', icon: Settings },
  ] },
];

const ADMIN_NAV = { section: 'Admin', items: [{ to: '/admin', label: 'Admin', icon: Crown, end: false }] };

export function useTheme() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try { return (localStorage.getItem('aero.theme') as 'dark' | 'light') || 'dark'; } catch { return 'dark'; }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try { localStorage.setItem('aero.theme', theme); } catch { /* ignore */ }
  }, [theme]);
  return { theme, setTheme };
}

function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Aero Auto" className="size-8 shrink-0" />
      {!compact && <div className="text-[13px] font-semibold tracking-[0.14em]">AERO <span className="text-muted">AUTO</span></div>}
    </div>
  );
}

/** Setup checklist pinned at the top of the sidebar. */
function SetupCard({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { steps, completed, total, next } = useSetupSteps();
  const nav = useNavigate();
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('aero.setup.open') !== '0'; } catch { return true; } });
  const toggle = () => { setOpen(!open); try { localStorage.setItem('aero.setup.open', open ? '0' : '1'); } catch { /* ignore */ } };
  const go = (hash = '') => { nav(`/setup${hash}`); onNavigate?.(); };
  const pct = (completed / total) * 100;
  const allDone = completed === total;

  if (collapsed) {
    return (
      <button onClick={() => go()} title={`Setup: ${completed}/${total} done`} className="relative mx-auto mt-2 grid size-8 place-items-center rounded-md text-subtle hover:bg-sunken hover:text-fg">
        <ListChecks className="size-4" />
        {!allDone && <span className="absolute -right-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-accent text-[9px] font-semibold text-white">{total - completed}</span>}
      </button>
    );
  }
  return (
    <div className="mx-2 mt-3 rounded-lg border border-border bg-sunken/60">
      <button onClick={toggle} className="flex w-full items-center gap-2 px-2.5 pt-2 text-left">
        <ListChecks className="size-3.5 text-accent" />
        <span className="text-[12px] font-semibold">{allDone ? 'Setup complete' : 'Setup guide'}</span>
        <span className="ml-auto text-[11px] tabular-nums text-subtle">{completed}/{total}</span>
        <ChevronDown className={cn('size-3.5 text-subtle transition-transform', !open && '-rotate-90')} />
      </button>
      <div className="mx-2.5 my-2 h-1 overflow-hidden rounded-full bg-border"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} /></div>
      {open && (
        <div className="px-1 pb-1.5">
          {steps.map((s, i) => (
            <button key={s.id} onClick={() => go(`#${s.id}`)}
              className={cn('flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[12px] hover:bg-elev', s === next ? 'text-fg' : 'text-muted')}>
              {s.done ? <CircleCheck className="size-3.5 shrink-0 text-success" />
                : <span className={cn('grid size-3.5 shrink-0 place-items-center rounded-full border text-[8px] font-semibold', s === next ? 'border-accent text-accent' : 'border-border-strong text-subtle')}>{i + 1}</span>}
              <span className={cn('truncate', s.done && 'line-through decoration-subtle/60')}>{s.title}</span>
            </button>
          ))}
          <button onClick={() => go(next ? `#${next.id}` : '')} className="mt-1 w-full rounded-md bg-accent px-2 py-1 text-[12px] font-medium text-white hover:opacity-90">
            {next ? `Next: ${next.title}` : 'View setup guide'}
          </button>
        </div>
      )}
    </div>
  );
}

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const isAdmin = useIsAdmin();
  return (
    <nav className="flex-1 overflow-y-auto px-2 pb-4">
      {(isAdmin ? [...NAV, ADMIN_NAV] : NAV).map((g) => (
        <div key={g.section} className="mt-4">
          {!collapsed && <div className="px-2 pb-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-subtle">{g.section}</div>}
          {g.items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end} onClick={onNavigate} title={collapsed ? it.label : undefined}
              className={({ isActive }) => cn('group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] text-muted transition-colors hover:bg-sunken hover:text-fg',
                isActive && 'bg-sunken text-fg font-medium', collapsed && 'justify-center')}>
              {({ isActive }) => (<>
                <it.icon className={cn('size-4 shrink-0', isActive ? 'text-accent' : 'text-subtle group-hover:text-muted')} />
                {!collapsed && <span className="truncate">{it.label}</span>}
              </>)}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

function RuntimePill() {
  const s = useRuntime();
  const nav = useNavigate();
  const state = s.mode === 'remote' ? (s.pc?.online ? { label: 'PC online (remote)', short: 'PC online', cls: 'bg-success' } : { label: 'PC offline: requests queue', short: 'PC offline', cls: 'bg-warn' })
    : !s.online ? { label: 'Runtime offline', short: 'Offline', cls: 'bg-subtle' }
    : s.authError ? { label: 'Runtime: action needed', short: 'Action needed', cls: 'bg-warn' }
    : s.halted ? { label: 'Runtime halted', short: 'Halted', cls: 'bg-danger' }
    : { label: 'Runtime online', short: 'Online', cls: 'bg-success' };
  return (
    <button onClick={() => nav(s.mode === 'none' ? '/setup' : '/settings')} title={s.authError ?? state.label} className="flex h-7 items-center gap-2 rounded-md border border-border px-2.5 text-xs text-muted hover:bg-sunken">
      <span className={cn('size-1.5 shrink-0 rounded-full', state.cls)} /><span className="max-sm:hidden">{state.label}</span><span className="sm:hidden">{state.short}</span>
    </button>
  );
}

function SupabasePill() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    const check = async () => {
      const { error } = await supabase.from('user_preferences').select('user_id').limit(1);
      setOk(!error);
    };
    void check();
    const t = setInterval(check, 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="hidden h-7 items-center gap-2 rounded-md border border-border px-2.5 text-xs text-muted md:flex">
      <span className={cn('size-1.5 rounded-full', ok == null ? 'bg-subtle' : ok ? 'bg-success' : 'bg-danger')} />Supabase
    </span>
  );
}

interface Approval { id: string; kind: string; title: string; detail: Record<string, unknown>; status: string; created_at: string; expires_at: string }

function ApprovalsButton() {
  const { rows } = useTable<Approval>('approvals', { filters: [['status', 'eq', 'pending']], order: ['created_at', true] });
  const [open, setOpen] = useState(false);
  const prev = useState({ n: 0 })[0];
  useEffect(() => {
    if (rows.length > prev.n) toast.warning('Approval required', { description: rows[rows.length - 1]?.title, action: { label: 'Review', onClick: () => setOpen(true) } });
    prev.n = rows.length;
  }, [rows, prev]);
  const decide = async (id: string, status: 'approved' | 'rejected') => {
    const { error } = await supabase.from('approvals').update({ status, decided_at: new Date().toISOString() }).eq('id', id).eq('status', 'pending');
    if (error) toast.error(error.message);
    else await supabase.from('activity_log').insert({ category: 'approval', event: status, message: `${status === 'approved' ? 'Approved' : 'Rejected'} approval ${id}`, data: { approval_id: id } });
  };
  return (
    <>
      <Button variant={rows.length ? 'outline' : 'ghost'} size="sm" onClick={() => setOpen(true)} className={cn(rows.length && 'border-warn text-warn')}>
        <ShieldAlert />{rows.length ? `${rows.length} pending` : <span className="hidden lg:inline">Approvals</span>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Approval requests" description="Nothing sensitive runs until you approve it. Requests expire after 30 minutes." wide>
        {rows.length === 0 ? <div className="py-8 text-center text-xs text-muted">No pending approvals.</div> : (
          <div className="space-y-3">
            {rows.map((a) => (
              <div key={a.id} className="rounded-lg border border-border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2"><Badge tone="warn">{a.kind.replace('_', ' ')}</Badge><span className="text-[13px] font-medium">{a.title}</span></div>
                    <div className="mt-1 text-xs text-subtle">requested {timeAgo(a.created_at)} · expires {timeAgo(a.expires_at)}</div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => decide(a.id, 'rejected')}><X />Reject</Button>
                    <Button size="sm" onClick={() => decide(a.id, 'approved')}><Check />Approve</Button>
                  </div>
                </div>
                <Code className="mt-2 max-h-56">{JSON.stringify(a.detail, null, 2)}</Code>
              </div>
            ))}
          </div>
        )}
      </Dialog>
    </>
  );
}

interface Notif { id: string; title: string; body: string; level: string; link: string | null; read: boolean; created_at: string }
function Notifications() {
  const { rows } = useTable<Notif>('notifications', { order: ['created_at', false], limit: 20 });
  const nav = useNavigate();
  const unread = rows.filter((n) => !n.read).length;
  const markAll = () => supabase.from('notifications').update({ read: true }).eq('read', false);
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Notifications">
          <Bell />{unread > 0 && <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-accent" />}
        </Button>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content {...menuSounds} align="end" sideOffset={6} className="z-50 w-80 rounded-lg border border-border bg-elev p-1 shadow-xl animate-in">
          <div className="flex items-center justify-between px-2 py-1.5 text-xs font-semibold">Notifications
            {unread > 0 && <button className="text-xs font-normal text-accent" onClick={markAll}>Mark all read</button>}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {rows.length === 0 && <div className="px-2 py-6 text-center text-xs text-muted">You're all caught up.</div>}
            {rows.map((n) => (
              <Dropdown.Item key={n.id} onSelect={() => { void supabase.from('notifications').update({ read: true }).eq('id', n.id); if (n.link) nav(n.link); }}
                className="cursor-pointer rounded-md px-2 py-2 outline-none data-[highlighted]:bg-sunken">
                <div className="flex items-center gap-2 text-[13px]">
                  {!n.read && <span className="size-1.5 rounded-full bg-accent" />}
                  <span className={cn('truncate font-medium', n.level === 'error' && 'text-danger')}>{n.title}</span>
                </div>
                {n.body && <div className="mt-0.5 line-clamp-2 text-xs text-muted">{n.body}</div>}
                <div className="mt-0.5 text-[11px] text-subtle">{timeAgo(n.created_at)}</div>
              </Dropdown.Item>
            ))}
          </div>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

function EmergencyStop() {
  const s = useRuntime();
  const [busy, setBusy] = useState(false);
  const stop = async () => {
    setBusy(true);
    try {
      const r = await rt<{ aborted: number }>('/api/emergency-stop', { body: {} });
      toast.error(`Emergency stop: ${r.aborted} operation(s) aborted`, { description: 'Runs and tasks were cancelled; MCP servers disconnected.' });
    } catch (e) {
      // Runtime offline: still cancel what the database says is running.
      await supabase.from('tasks').update({ status: 'cancelled', error: 'Emergency stop' }).in('status', ['running', 'waiting_approval', 'pending']);
      await supabase.from('workflow_runs').update({ status: 'cancelled', error: 'Emergency stop' }).in('status', ['running', 'waiting_approval', 'paused', 'queued']);
      toast.error('Emergency stop recorded', { description: errMsg(e) });
    } finally { setBusy(false); void refreshRuntime(); }
  };
  const resume = async () => {
    try { await rt('/api/resume', { body: {} }); toast.success('Operations resumed'); void refreshRuntime(); } catch (e) { toast.error(errMsg(e)); }
  };
  if (s.halted) return <Button size="sm" variant="outline" onClick={resume}><Play />Resume</Button>;
  return <Button size="sm" variant="danger" loading={busy} onClick={stop} title="Abort every running agent, workflow, command and MCP connection"><OctagonX /><span className="hidden sm:inline">Emergency stop</span></Button>;
}

function AccountMenu({ theme, setTheme }: { theme: 'dark' | 'light'; setTheme: (t: 'dark' | 'light') => void }) {
  const { session } = useSession();
  const nav = useNavigate();
  const email = session?.user.email ?? '';
  const soundsOn = useSoundsOn();
  const isAdmin = useIsAdmin();
  const item = 'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-muted outline-none data-[highlighted]:bg-sunken data-[highlighted]:text-fg';
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <button aria-label="Account" className="grid size-8 place-items-center rounded-full border border-border bg-sunken text-xs font-semibold uppercase text-muted hover:text-fg">
          {email ? email[0] : <UserRound className="size-4" />}
        </button>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content {...menuSounds} align="end" sideOffset={6} className="z-50 w-60 rounded-lg border border-border bg-elev p-1 shadow-xl animate-in">
          <div className="flex items-center gap-1.5 px-2 py-1.5 text-xs text-subtle"><span className="truncate">{email}</span>{isAdmin && <Badge tone="accent" className="ml-auto"><Crown className="size-3" />Admin</Badge>}</div>
          <Dropdown.Separator className="my-1 h-px bg-border" />
          <Dropdown.Item className={item} data-sfx="toggle" onSelect={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}{theme === 'dark' ? 'Light theme' : 'Dark theme'}</Dropdown.Item>
          <Dropdown.Item className={item} data-sfx="none" onSelect={(e) => { e.preventDefault(); setSoundsOn(!soundsOn); if (!soundsOn) sfx.toggle(); }}>{soundsOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}{soundsOn ? 'Sounds on' : 'Sounds off'}<span className="ml-auto text-[11px] text-subtle">{soundsOn ? 'click to mute' : 'click to turn on'}</span></Dropdown.Item>
          <Dropdown.Item className={item} onSelect={() => nav('/setup')}><ListChecks className="size-4" />Setup guide</Dropdown.Item>
          <Dropdown.Item className={item} onSelect={() => nav('/settings')}><Settings className="size-4" />Settings</Dropdown.Item>
          {!inApp && <Dropdown.Item className={item} onSelect={() => nav('/home')}><Globe className="size-4" />Website &amp; pricing</Dropdown.Item>}
          <Dropdown.Separator className="my-1 h-px bg-border" />
          <Dropdown.Item className={item} onSelect={() => void supabase.auth.signOut()}><LogOut className="size-4" />Sign out</Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

const TITLES: [string, string][] = [['/setup', 'Setup guide'], ['/admin', 'Admin'], ...NAV.flatMap((g) => g.items.map((i) => [i.to, i.label] as [string, string]))];
function usePageTitle() {
  const { pathname } = useLocation();
  const match = TITLES.filter(([to]) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`))).sort((a, b) => b[0].length - a[0].length)[0];
  return match?.[1] ?? '';
}

export function AppShell() {
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const title = usePageTitle();
  useEffect(() => { document.title = title ? `${title} · Aero Auto` : 'Aero Auto'; }, [title]);
  return (
    <div className="flex h-full">
      <aside {...menuSounds} className={cn('hidden shrink-0 flex-col border-r border-border bg-elev transition-[width] md:flex', collapsed ? 'w-[60px]' : 'w-[232px]')}>
        <div className={cn('flex h-12 items-center border-b border-border px-3', collapsed ? 'justify-center' : 'justify-between')}>
          <Logo compact={collapsed} />
          {!collapsed && <Button variant="ghost" size="icon-sm" onClick={() => setCollapsed(true)} aria-label="Collapse sidebar"><ChevronsLeft /></Button>}
        </div>
        {collapsed && <Button variant="ghost" size="icon-sm" className="mx-auto mt-2" onClick={() => setCollapsed(false)} aria-label="Expand sidebar"><Menu /></Button>}
        <SetupCard collapsed={collapsed} />
        <Sidebar collapsed={collapsed} />
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => { sfx.close(); setMobile(false); }}>
          <div className="absolute inset-0 bg-black/50" />
          <aside {...menuSounds} className="absolute inset-y-0 left-0 flex w-64 flex-col border-r border-border bg-elev" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-12 items-center border-b border-border px-3"><Logo /></div>
            <SetupCard collapsed={false} onNavigate={() => setMobile(false)} />
            <Sidebar collapsed={false} onNavigate={() => setMobile(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header {...menuSounds} className="flex h-12 shrink-0 items-center gap-1.5 border-b border-border bg-elev px-2 sm:gap-2 sm:px-3">
          <Button variant="ghost" size="icon" data-sfx="none" className="-ml-1 md:hidden" onClick={() => { sfx.open(); setMobile(true); }} aria-label="Open menu"><Menu /></Button>
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="size-7 md:hidden" />
          <div className="min-w-0 flex-1 truncate text-[13px] font-semibold max-[420px]:hidden">{title}</div>
          <div className="flex-1 min-[421px]:hidden" />
          <SupabasePill />
          <RuntimePill />
          <ApprovalsButton />
          <Notifications />
          <EmergencyStop />
          <AccountMenu theme={theme} setTheme={setTheme} />
        </header>
        <main {...clickSounds} className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
