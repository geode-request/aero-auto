import { ShieldCheck, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import type { AgentPermissions } from '@aero/shared';
import { supabase } from '@/lib/supabase';
import { useTable, useRuntime } from '@/lib/hooks';
import { fmtDate, timeAgo } from '@/lib/utils';
import { Button, Card, CardHeader, Switch, Empty, PageHeader, Table, Th, Td, StatusBadge, Badge, Code, Note } from '@/components/ui';

interface Approval { id: string; kind: string; title: string; detail: Record<string, unknown>; status: string; source_type: string | null; created_at: string; decided_at: string | null }

export default function Permissions() {
  const { rows: approvals } = useTable<Approval>('approvals', { order: ['created_at', false], limit: 100 });
  const { rows: agents } = useTable<{ id: string; name: string; permissions: AgentPermissions }>('agents', { select: 'id, name, permissions', order: ['name', true] });
  const { rows: tools } = useTable<{ id: string; name: string; server_id: string; enabled: boolean; requires_approval: boolean }>('mcp_tools', { order: ['name', true] });
  const { rows: servers } = useTable<{ id: string; name: string }>('mcp_servers', { select: 'id, name', realtime: false });
  const runtime = useRuntime();
  const decide = async (a: Approval, status: 'approved' | 'rejected') => {
    const { error } = await supabase.from('approvals').update({ status, decided_at: new Date().toISOString() }).eq('id', a.id).eq('status', 'pending');
    if (error) toast.error(error.message);
    else await supabase.from('activity_log').insert({ category: 'approval', event: status, message: `${status}: ${a.title}`, data: { approval_id: a.id } });
  };
  const setAgentPerm = async (id: string, p: AgentPermissions, k: keyof AgentPermissions, v: boolean) => {
    await supabase.from('agents').update({ permissions: { ...p, [k]: v } }).eq('id', id);
    await supabase.from('activity_log').insert({ category: 'agent', event: 'permission_changed', message: `${k} → ${v}`, data: { agent_id: id } });
  };
  const ungated = tools.filter((t) => t.enabled && !t.requires_approval);

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-5 md:p-7">
      <PageHeader icon={ShieldCheck} title="Permissions" description="You decide what Aero may do. Approve or reject requests, choose what each agent is allowed to do, and see which folders Aero can reach." />
      <Card>
        <CardHeader title="Requests for your OK" description="The agent, workflow or command waits until you decide. Nothing risky is ever approved automatically." icon={ShieldCheck} />
        {approvals.length === 0 ? <Empty icon={ShieldCheck} title="Nothing waiting for you" description="You'll be asked here, and in the top bar, before anything changes a file, runs a command or uses a tool that needs your OK." /> : (
          <Table>
            <thead><tr><Th>Request</Th><Th>Type</Th><Th>From</Th><Th>Status</Th><Th>When</Th><Th className="text-right">Your decision</Th></tr></thead>
            <tbody>{approvals.map((a) => (
              <tr key={a.id} className="align-top hover:bg-sunken">
                <Td><div className="font-medium">{a.title}</div><details className="mt-1"><summary className="cursor-pointer text-xs text-subtle">Show details</summary><Code className="mt-1 max-h-48 max-w-xl">{JSON.stringify(a.detail, null, 2)}</Code></details></Td>
                <Td><Badge className="capitalize">{a.kind.replace(/_/g, ' ')}</Badge></Td>
                <Td className="text-xs capitalize text-muted">{a.source_type?.replace(/_/g, ' ') ?? '—'}</Td>
                <Td><StatusBadge status={a.status} /></Td>
                <Td className="whitespace-nowrap text-xs text-muted">{timeAgo(a.created_at)}{a.decided_at && <div>Decided {fmtDate(a.decided_at)}</div>}</Td>
                <Td className="whitespace-nowrap text-right">{a.status === 'pending' && <><Button size="sm" variant="secondary" onClick={() => decide(a, 'rejected')}><X />Reject</Button> <Button size="sm" onClick={() => decide(a, 'approved')}><Check />Approve</Button></>}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="What each agent may do" description="Even when allowed, changing files and running commands still ask for your OK first." />
          {agents.length === 0 ? <div className="p-4 text-xs text-muted">No agents yet. Create one in Agent Studio.</div> : (
            <Table>
              <thead><tr><Th>Agent</Th><Th title="Open and read files">Read files</Th><Th title="Read files without asking each time">Read without asking</Th><Th title="Create or change files (always asks)">Change files</Th><Th title="Run commands (always asks)">Run commands</Th></tr></thead>
              <tbody>{agents.map((a) => (
                <tr key={a.id}><Td className="font-medium">{a.name}</Td>
                  {(['file_read', 'auto_approve_reads', 'file_write', 'terminal'] as const).map((k) => <Td key={k}><Switch checked={Boolean(a.permissions[k])} onCheckedChange={(v) => setAgentPerm(a.id, a.permissions, k, v)} /></Td>)}
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
        <Card>
          <CardHeader title="Tools that don't ask first" description="These tools run without asking you. Change this in Connected Tools." />
          <div className="p-3">
            {ungated.length === 0 ? <div className="text-xs text-muted">Every tool that's switched on asks you first.</div> : (
              <div className="flex flex-wrap gap-1.5">{ungated.map((t) => <Badge key={t.id} tone="warn">{servers.find((s) => s.id === t.server_id)?.name} · {t.name}</Badge>)}</div>
            )}
          </div>
          <CardHeader title="Folders Aero can use" description="Aero can't touch anything outside these folders. Change them in Settings." />
          <div className="space-y-1 p-3 font-mono text-xs">
            {runtime.details?.workspace_roots.map((r) => <div key={r}>{r}</div>) ?? <div className="font-sans text-muted">Your PC isn't connected right now.</div>}
          </div>
          <div className="p-3 pt-0"><Note>Files, commands and local tools stay inside these folders. Aero on your PC only accepts connections from this computer, and only when you're signed in and paired.</Note></div>
        </Card>
      </div>
    </div>
  );
}
