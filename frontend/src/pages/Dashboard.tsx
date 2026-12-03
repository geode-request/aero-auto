import { Link, useNavigate } from 'react-router-dom';
import { Bot, Plug, Wrench, Workflow, CalendarClock, CheckCircle2, XCircle, Activity, MessageSquarePlus, Plus, FolderPlus, Cpu, Database } from 'lucide-react';
import { useCount, useRuntime, useTable } from '@/lib/hooks';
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

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader title="Dashboard" description="Live overview of your agents, automations and integrations." actions={<>
        <Button variant="secondary" onClick={() => nav('/projects?new=1')}><FolderPlus />Project</Button>
        <Button onClick={() => nav('/command')}><MessageSquarePlus />New conversation</Button>
      </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active agents" value={activeAgents} icon={Bot} hint={totalAgents != null ? `${totalAgents} total agents` : undefined} />
        <Stat label="Connected MCP servers" value={connected} icon={Plug} hint={tools != null ? `${tools} tools available` : undefined} />
        <Stat label="Active workflows" value={workflows} icon={Workflow} hint={activeRuns != null ? `${activeRuns} runs in progress` : undefined} />
        <Stat label="Scheduled tasks" value={schedules} icon={CalendarClock} hint="enabled schedules" />
        <Stat label="Completed executions" value={sum(completedRuns, completedTasks)} icon={CheckCircle2} tone="success" hint="workflow runs + agent tasks" />
        <Stat label="Failed executions" value={sum(failedRuns, failedTasks)} icon={XCircle} tone={sum(failedRuns, failedTasks) ? 'danger' : undefined} hint="workflow runs + agent tasks" />
        <Stat label="Available tools" value={tools} icon={Wrench} hint="enabled MCP tools" />
        <Stat label="Total agents" value={totalAgents} icon={Bot} hint="in Agent Studio" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Recent activity" icon={Activity} actions={<Link to="/activity" className="text-xs text-accent">View all</Link>} />
          {!loading && logs.length === 0 ? (
            <Empty icon={Activity} title="No activity yet" description="Agent runs, workflow executions, MCP calls and approvals will appear here in real time." />
          ) : (
            <ul className="divide-y divide-border">
              {logs.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 animate-in">
                  <span className={cn('size-1.5 shrink-0 rounded-full', l.level === 'error' ? 'bg-danger' : l.level === 'warn' ? 'bg-warn' : 'bg-accent')} />
                  <Badge className="w-20 justify-center">{l.category}</Badge>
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
              <Row label="Local runtime" ok={rt.online && !rt.authError} text={!rt.online ? 'Offline' : rt.authError ? 'Needs pairing' : rt.halted ? 'Halted' : `Online · v${rt.version}`} />
              <Row label="Supabase" ok={totalAgents != null} text={totalAgents != null ? 'Connected' : 'Checking…'} />
              <Row label="Claude API" ok={Boolean(rt.details?.anthropic_configured)} text={rt.details ? (rt.details.anthropic_configured ? 'Key configured' : 'No API key') : 'Unknown (runtime offline)'} />
              <Row label="Claude Code CLI" ok={Boolean(rt.details?.claude_code)} text={rt.details?.claude_code ?? 'Not detected'} />
              {!rt.online && <Button variant="secondary" size="sm" className="mt-1 w-full" onClick={() => nav('/settings')}>Set up local runtime</Button>}
            </div>
          </Card>
          <Card>
            <CardHeader title="Quick actions" />
            <div className="grid grid-cols-2 gap-2 p-3">
              <Quick icon={MessageSquarePlus} label="Start conversation" to="/command" />
              <Quick icon={Bot} label="Create agent" to="/agents?new=1" />
              <Quick icon={Workflow} label="Create workflow" to="/workflows?new=1" />
              <Quick icon={Plug} label="Connect MCP server" to="/mcp?new=1" />
              <Quick icon={Plus} label="Create project" to="/projects?new=1" />
              <Quick icon={Database} label="Execution history" to="/executions" />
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
    <Link to={to} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-2 text-xs text-muted transition-colors hover:border-border-strong hover:bg-sunken hover:text-fg">
      <Icon className="size-3.5 text-subtle" />{label}
    </Link>
  );
}
