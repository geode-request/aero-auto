import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import {
  LayoutDashboard, Terminal as TerminalIcon, Bot, Activity, MessagesSquare, Workflow, CalendarClock, History,
  Plug, Wrench, Server, FolderKanban, Files, SquareTerminal, Radio, ShieldCheck, Settings, OctagonX, Bell,
  Menu, Sun, Moon, LogOut, Play, ShieldAlert, Check, X, ChevronsLeft,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { rt } from '@/lib/runtime';
import { useRuntime, useTable, refreshRuntime } from '@/lib/hooks';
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
      <div className="grid size-7 place-items-center rounded-md border border-border-strong bg-sunken">
        <svg viewBox="0 0 32 32" className="size-4"><path d="M9 23 16 8l7 15m-11.5-5h9" stroke="var(--accent)" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </div>
      {!compact && <div className="text-[13px] font-semibold tracking-[0.14em]">AERO <span className="text-muted">AUTO</span></div>}
    </div>
  );
}

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  return (
    <nav className="flex-1 overflow-y-auto px-2 pb-4">
      {NAV.map((g) => (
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
  const state = s.mode === 'remote' ? (s.pc?.online ? { label: 'PC online (remote)', cls: 'bg-success' } : { label: 'PC offline: requests queue', cls: 'bg-warn' })
    : !s.online ? { label: 'Runtime offline', cls: 'bg-subtle' }
    : s.authError ? { label: 'Runtime: action needed', cls: 'bg-warn' }
    : s.halted ? { label: 'Runtime halted', cls: 'bg-danger' }
    : { label: 'Runtime online', cls: 'bg-success' };
  return (
    <button onClick={() => nav('/settings')} title={s.authError ?? ''} className="flex h-7 items-center gap-2 rounded-md border border-border px-2.5 text-xs text-muted hover:bg-sunken">
      <span className={cn('size-1.5 rounded-full', state.cls)} />{state.label}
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
        <Dropdown.Content align="end" sideOffset={6} className="z-50 w-80 rounded-lg border border-border bg-elev p-1 shadow-xl animate-in">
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

export function AppShell() {
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  return (
    <div className="flex h-full">
      <aside className={cn('hidden shrink-0 flex-col border-r border-border bg-elev transition-[width] md:flex', collapsed ? 'w-[60px]' : 'w-[232px]')}>
        <div className={cn('flex h-12 items-center border-b border-border px-3', collapsed ? 'justify-center' : 'justify-between')}>
          <Logo compact={collapsed} />
          {!collapsed && <Button variant="ghost" size="icon-sm" onClick={() => setCollapsed(true)} aria-label="Collapse sidebar"><ChevronsLeft /></Button>}
        </div>
        {collapsed && <Button variant="ghost" size="icon-sm" className="mx-auto mt-2" onClick={() => setCollapsed(false)} aria-label="Expand sidebar"><Menu /></Button>}
        <Sidebar collapsed={collapsed} />
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setMobile(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col border-r border-border bg-elev" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-12 items-center border-b border-border px-3"><Logo /></div>
            <Sidebar collapsed={false} onNavigate={() => setMobile(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-elev px-3">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu /></Button>
          <div className="flex-1" />
          <SupabasePill />
          <RuntimePill />
          <ApprovalsButton />
          <Notifications />
          <Button variant="ghost" size="icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">{theme === 'dark' ? <Sun /> : <Moon />}</Button>
          <Button variant="ghost" size="icon" onClick={() => supabase.auth.signOut()} aria-label="Sign out" title="Sign out"><LogOut /></Button>
          <EmergencyStop />
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
