import { useEffect, useState } from 'react';
import { Crown, RefreshCw, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useIsAdmin } from '@/lib/admin';
import { fmtDate, timeAgo } from '@/lib/utils';
import { Badge, Button, Card, CardHeader, Empty, ErrorNote, Note, PageHeader, Spinner, Stat, Table, Td, Th } from '@/components/ui';

interface Row {
  id: string; email: string; role: string; created_at: string; last_sign_in_at: string | null;
  conversations: number; workflows: number; agents: number; runtime_seen_at: string | null;
}

export default function Admin() {
  const admin = useIsAdmin();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = async () => {
    setErr(null);
    const { data, error } = await supabase.rpc('admin_list_users');
    if (error) setErr(error.message); else setRows((data ?? []) as Row[]);
  };
  useEffect(() => { if (admin) void load(); }, [admin]);

  if (!admin) {
    return <div className="mx-auto max-w-3xl p-5 md:p-7"><Card><Empty icon={Crown} title="Admins only" description="This page is only for the Aero admin account." /></Card></div>;
  }
  const online = rows?.filter((r) => r.runtime_seen_at && Date.now() - new Date(r.runtime_seen_at).getTime() < 5 * 60_000).length;
  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Crown} title="Admin" description="You're the Aero admin. Every feature and plan is unlocked for your account, and you can see who uses Aero."
        actions={<Button variant="secondary" onClick={() => void load()}><RefreshCw />Refresh</Button>} />
      {err && <div className="mb-4"><ErrorNote>{err}</ErrorNote></div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Accounts" value={rows?.length ?? null} icon={Users} />
        <Stat label="PCs online now" value={online ?? null} icon={RefreshCw} hint="seen in the last 5 minutes" />
        <Stat label="Workflows" value={rows ? rows.reduce((n, r) => n + Number(r.workflows), 0) : null} icon={Crown} hint="across all accounts" />
        <Stat label="Conversations" value={rows ? rows.reduce((n, r) => n + Number(r.conversations), 0) : null} icon={Crown} hint="across all accounts" />
      </div>
      <Card className="mt-4">
        <CardHeader title="Accounts" icon={Users} description="Counts only. Other people's chats and files stay private to them." />
        {!rows ? <div className="grid place-items-center p-10"><Spinner /></div> : (
          <Table>
            <thead><tr><Th>Email</Th><Th>Role</Th><Th>Joined</Th><Th>Last sign-in</Th><Th>PC last seen</Th><Th className="text-right">Chats</Th><Th className="text-right">Workflows</Th><Th className="text-right">Agents</Th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="hover:bg-sunken">
                <Td className="font-medium">{r.email}</Td>
                <Td>{r.role === 'admin' ? <Badge tone="accent"><Crown className="size-3" />Admin</Badge> : <Badge>User</Badge>}</Td>
                <Td className="whitespace-nowrap text-xs text-muted">{fmtDate(r.created_at)}</Td>
                <Td className="whitespace-nowrap text-xs text-muted">{r.last_sign_in_at ? timeAgo(r.last_sign_in_at) : '—'}</Td>
                <Td className="whitespace-nowrap text-xs text-muted">{r.runtime_seen_at ? timeAgo(r.runtime_seen_at) : 'Never'}</Td>
                <Td className="text-right tabular-nums">{r.conversations}</Td>
                <Td className="text-right tabular-nums">{r.workflows}</Td>
                <Td className="text-right tabular-nums">{r.agents}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
      <Note className="mt-4">Being admin doesn't skip approvals: file changes, commands and other risky actions still wait for your OK, so nothing on your PC can happen by accident.</Note>
    </div>
  );
}
