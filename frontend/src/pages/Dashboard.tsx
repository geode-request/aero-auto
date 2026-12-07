import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { LayoutDashboard, MessagesSquare, Bot, Plug, Workflow, CalendarClock, CheckCircle2, XCircle, Activity, MessageSquarePlus, Plus, FolderPlus, Cpu, Database, ArrowUp, MessageSquare, TerminalSquare } from 'lucide-react';
import { useCount, useRuntime, useSession, useTable } from '@/lib/hooks';
import { Card, CardHeader, Stat, Button, Badge, Empty, PageHeader } from '@/components/ui';
import { timeAgo, cn } from '@/lib/utils';

interface Log { id: number; category: string; event: string; level: string; message: string; created_at: string }

export default function Dashboard() {
  const nav = useNavigate();
  const rt = useRuntime();
  const totalAgents = useCount('agents');
  const activeAgents = useCount('agents', [['status', 'eq', 'running']]);
  const connected = useCount('mcp_servers', [['status', 'eq', 'connected']]);
  const tools = useCount('mcp_tools', [['enabled', 'eq', true]]);
  const workflows = useCount('workflows', [['enabled', 'eq', true]]);
  const activeRuns = useCount('workflow_runs', [['status', 'in', ['running', 'queued', 'waiting_approval', 'paused']]]);
  const schedules = useCount('schedules', [['enabled', 'eq', true]]);
  const completedRuns = useCount('workflow_runs', [['status', 'eq', 'completed']]);
  const completedTasks = useCount('tasks', [['status', 'eq', 'completed']]);
  const failedRuns = useCount('workflow_runs', [['status', 'eq', 'failed']]);
  const failedTasks = useCount('tasks', [['status', 'eq', 'failed']]);
  const { rows: logs, loading } = useTable<Log>('activity_log', { order: ['created_at', false], limit: 12 });
  const sum = (a: number | null, b: number | null) => (a == null || b == null ? null : a + b);
  const { session } = useSession();
  const [ask, setAsk] = useState('');
  const [engine, setEngine] = useState<'chat' | 'claude_code'>(() => { try { return (localStorage.getItem('aero.engine') as 'chat') || 'claude_code'; } catch { return 'claude_code'; } });
  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const name = (session?.user.user_metadata?.display_name as string | undefined) || session?.user.email?.split('@')[0];
  const go = () => {
    try { localStorage.setItem('aero.engine', engine); } catch { /* ignore */ }
    nav('/command', { state: { prompt: ask.trim(), engine } });
  };
  const pcOnline = rt.mode === 'direct' ? !rt.authError : Boolean(rt.pc?.online);
  const pcText = rt.mode === 'direct' ? (rt.authError ? 'Needs pairing' : rt.halted ? 'Halted' : `Online on this PC · v${rt.version}`)
    : rt.mode === 'remote' ? (rt.pc?.online ? 'Online (remote control)' : 'Offline: requests will queue')
    : rt.online ? 'Needs pairing' : 'Not connected';

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <div className="mb-6 overflow-hidden rounded-2xl border border-border bg-elev p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="size-10 sm:size-12" />
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold sm:text-xl">{greeting}{name ? `, ${name}` : ''}</h1>
            <p className="text-[13px] text-muted">What should Claude do for you?</p>
          </div>
        </div>
        <form className="mt-4" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <div className="flex items-center gap-2 rounded-xl border border-border bg-sunken p-1.5 pl-3 focus-within:border-accent">
            <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder={engine === 'claude_code' ? 'Ask Claude Code to do something on your PC…' : 'Ask Claude anything…'}
              className="min-w-0 flex-1 bg-transparent py-1.5 text-[14px] outline-none placeholder:text-subtle" />
            <Button type="submit" size="icon-sm" aria-label="Start"><ArrowUp /></Button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {([['chat', 'Chat', MessageSquare], ['claude_code', 'Claude Code', TerminalSquare]] as const).map(([k, label, Icon]) => (
              <button key={k} type="button" onClick={() => setEngine(k)}
                className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors', engine === k ? 'border-accent bg-accent-soft text-fg' : 'border-border text-muted hover:text-fg')}>
                <Icon className="size-3.5" />{label}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-1.5 text-xs text-subtle"><span className={cn('size-1.5 rounded-full', pcOnline ? 'bg-success' : 'bg-subtle')} />Your PC: {pcText}</span>
          </div>
        </form>
      </div>

      <PageHeader icon={LayoutDashboard} title="Overview" description="How your agents and automations are doing. Click a box to see more." actions={<>
        <Button variant="secondary" onClick={() => nav('/projects?new=1')}><FolderPlus />New project</Button>
        <Button variant="secondary" onClick={() => nav('/command')}><MessagesSquare />Conversations</Button>
      </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatLink to="/activity/agents"><Stat label="Agents working now" value={activeAgents} icon={Bot} hint={totalAgents != null ? `out of ${totalAgents} agent${totalAgents === 1 ? '' : 's'}` : undefined} /></StatLink>
        <StatLink to="/mcp"><Stat label="Connected servers" value={connected} icon={Plug} hint={tools != null ? `${tools} tool${tools === 1 ? '' : 's'} ready to use` : undefined} /></StatLink>
        <StatLink to="/workflows"><Stat label="Workflows switched on" value={workflows} icon={Workflow} hint={activeRuns != null ? `${activeRuns} running right now` : undefined} /></StatLink>
        <StatLink to="/schedules"><Stat label="Schedules on" value={schedules} icon={CalendarClock} hint="run automatically" /></StatLink>
        <StatLink to="/executions"><Stat label="Finished" value={sum(completedRuns, completedTasks)} icon={CheckCircle2} tone="success" hint="workflow runs and agent tasks" /></StatLink>
        <StatLink to="/executions"><Stat label="Failed" value={sum(failedRuns, failedTasks)} icon={XCircle} tone={sum(failedRuns, failedTasks) ? 'danger' : undefined} hint="workflow runs and agent tasks" /></StatLink>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Recent activity" icon={Activity} actions={<Link to="/activity" className="text-xs font-medium text-accent hover:underline">See all</Link>} />
          {!loading && logs.length === 0 ? (
            <Empty icon={Activity} title="No activity yet" description="When agents, workflows or tools do something, it shows up here right away." action={<Button size="sm" onClick={() => nav('/command')}><MessageSquarePlus />Ask Claude something</Button>} />
          ) : (
            <ul className="divide-y divide-border">
              {logs.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 animate-in">
                  <span className={cn('size-1.5 shrink-0 rounded-full', l.level === 'error' ? 'bg-danger' : l.level === 'warn' ? 'bg-warn' : 'bg-accent')} />
                  <Badge className="w-20 shrink-0 justify-center capitalize max-sm:hidden">{l.category}</Badge>
                  <span className="min-w-0 flex-1 truncate text-[13px]">{l.message}</span>
                  <span className="shrink-0 text-xs text-subtle">{timeAgo(l.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="System status" icon={Cpu} />
            <div className="space-y-2.5 p-4 text-[13px]">
              <Row label="Your PC" ok={pcOnline} text={pcText} />
              <Row label="Your account" ok={totalAgents != null} text={totalAgents != null ? 'Connected' : 'Checking…'} />
              {rt.details && <Row label="Claude Code" ok={Boolean(rt.details.claude_code)} text={rt.details.claude_code ?? 'Not detected'} />}
              {rt.details && <Row label="Claude API key" ok={rt.details.anthropic_configured} text={rt.details.anthropic_configured ? 'Configured' : 'Not set (optional)'} />}
              {rt.mode === 'none' && <Button variant="secondary" size="sm" className="mt-1 w-full" onClick={() => nav('/setup')}>Connect your PC</Button>}
            </div>
          </Card>
          <Card>
            <CardHeader title="Quick actions" icon={Plus} />
            <div className="grid grid-cols-2 gap-2 p-3">
              <Quick icon={MessageSquarePlus} label="Start conversation" to="/command" />
              <Quick icon={Bot} label="Create agent" to="/agents?new=1" />
              <Quick icon={Workflow} label="Create workflow" to="/workflows?new=1" />
              <Quick icon={Plug} label="Connect MCP server" to="/mcp?new=1" />
              <Quick icon={Plus} label="Create project" to="/projects?new=1" />
              <Quick icon={Database} label="Past runs" to="/executions" />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, ok, text }: { label: string; ok: boolean; text: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted">{label}</span>
      <span className="flex items-center gap-1.5 truncate text-xs"><span className={cn('size-1.5 rounded-full', ok ? 'bg-success' : 'bg-subtle')} />{text}</span>
    </div>
  );
}

function Quick({ icon: Icon, label, to }: { icon: typeof Bot; label: string; to: string }) {
  return (
    <Link to={to} className="group flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 text-xs text-muted transition-colors hover:border-accent hover:bg-accent-soft hover:text-fg">
      <Icon className="size-3.5 shrink-0 text-subtle group-hover:text-accent" />{label}
    </Link>
  );
}

function StatLink({ to, children }: { to: string; children: React.ReactNode }) {
  return <Link to={to} className="block rounded-xl transition-transform hover:-translate-y-0.5 focus-visible:-translate-y-0.5">{children}</Link>;
}
