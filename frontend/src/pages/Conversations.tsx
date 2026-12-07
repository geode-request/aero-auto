import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MessagesSquare, Search, Trash2, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useTable } from '@/lib/hooks';
import { fmtDate, timeAgo } from '@/lib/utils';
import { MODELS } from '@aero/shared';
import { Button, Card, Input, Empty, PageHeader, Table, Th, Td, Badge } from '@/components/ui';

interface Conv { id: string; title: string; model: string; agent_id: string | null; project_id: string | null; created_at: string; updated_at: string }

export default function Conversations() {
  const nav = useNavigate();
  const { rows, loading } = useTable<Conv>('conversations', { order: ['updated_at', false], limit: 500 });
  const { rows: agents } = useTable<{ id: string; name: string }>('agents', { select: 'id, name', realtime: false });
  const { rows: projects } = useTable<{ id: string; name: string }>('projects', { select: 'id, name', realtime: false });
  const [q, setQ] = useState('');
  const view = useMemo(() => rows.filter((r) => r.title.toLowerCase().includes(q.toLowerCase())), [rows, q]);
  const remove = async (c: Conv) => { if (confirm(`Delete "${c.title}"?`)) await supabase.from('conversations').delete().eq('id', c.id); };
  return (
    <div className="mx-auto max-w-6xl p-5 md:p-7">
      <PageHeader icon={MessagesSquare} title="Conversations" description="All your chats with Claude, saved to your account so you can pick up where you left off." actions={<Button onClick={() => nav('/command')}><Plus />New conversation</Button>} />
      <Card>
        <div className="border-b border-border p-3"><div className="relative max-w-sm"><Search className="absolute left-2.5 top-2 size-4 text-subtle" /><Input className="pl-8" placeholder="Search titles…" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
        {!loading && view.length === 0 ? <Empty icon={MessagesSquare} title="No conversations yet" description="Start a chat and it will be saved here automatically." action={<Button onClick={() => nav('/command')}><Plus />Start a conversation</Button>} /> : (
          <Table>
            <thead><tr><Th>Title</Th><Th>Model</Th><Th>Agent</Th><Th>Project</Th><Th>Created</Th><Th>Updated</Th><Th /></tr></thead>
            <tbody>{view.map((c) => (
              <tr key={c.id} className="cursor-pointer hover:bg-sunken" onClick={() => nav(`/command/${c.id}`)}>
                <Td className="max-w-sm truncate font-medium">{c.title}</Td>
                <Td><Badge>{MODELS.find((m) => m.id === c.model)?.label ?? c.model}</Badge></Td>
                <Td className="text-muted">{agents.find((a) => a.id === c.agent_id)?.name ?? '—'}</Td>
                <Td className="text-muted">{projects.find((p) => p.id === c.project_id)?.name ?? '—'}</Td>
                <Td className="text-muted">{fmtDate(c.created_at)}</Td>
                <Td className="text-muted">{timeAgo(c.updated_at)}</Td>
                <Td className="text-right" onClick={(e) => e.stopPropagation()}><Button size="icon-sm" variant="ghost" onClick={() => remove(c)} aria-label="Delete"><Trash2 /></Button></Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
