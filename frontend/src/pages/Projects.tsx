import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FolderKanban, Plus, Trash2, Pencil, Upload, Download, FileText, Save } from 'lucide-react';
import { toast } from 'sonner';
import { supabase, currentUserId } from '@/lib/supabase';
import { useTable } from '@/lib/hooks';
import { fmtBytes, timeAgo } from '@/lib/utils';
import { Button, Card, CardHeader, Dialog, Field, Input, Textarea, Empty, PageHeader, StatusBadge, Badge, Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui';

interface Project { id: string; name: string; description: string; instructions: string; local_path: string | null; created_at: string; updated_at: string }
interface PFile { id: string; project_id: string | null; name: string; folder: string; storage_path: string; size_bytes: number; mime_type: string | null; created_at: string }

export async function uploadFiles(files: FileList, projectId: string | null, folder = '/') {
  const uid = await currentUserId();
  for (const f of files) {
    const path = `${uid}/${projectId ?? 'general'}/${Date.now()}-${f.name.replace(/[^\w.\- ]+/g, '_')}`;
    const { error } = await supabase.storage.from('project-files').upload(path, f, { contentType: f.type || undefined });
    if (error) { toast.error(`${f.name}: ${error.message}`); continue; }
    await supabase.from('project_files').insert({ project_id: projectId, name: f.name, folder, storage_path: path, size_bytes: f.size, mime_type: f.type || null });
  }
  toast.success(`Uploaded ${files.length} file(s)`);
}

export async function downloadFile(f: PFile) {
  const { data, error } = await supabase.storage.from('project-files').createSignedUrl(f.storage_path, 60);
  if (error) return toast.error(error.message);
  window.open(data.signedUrl, '_blank', 'noopener');
}

export async function deleteFile(f: PFile) {
  if (!confirm(`Delete ${f.name}? This cannot be undone.`)) return;
  await supabase.storage.from('project-files').remove([f.storage_path]);
  await supabase.from('project_files').delete().eq('id', f.id);
}

export default function Projects() {
  const [params, setParams] = useSearchParams();
  const { rows: projects, loading } = useTable<Project>('projects', { order: ['updated_at', false] });
  const [sel, setSel] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<Project> | null>(null);
  const current = projects.find((p) => p.id === sel) ?? projects[0];

  useEffect(() => { if (params.get('new')) { setEdit({ name: '', description: '', instructions: '' }); setParams({}, { replace: true }); } }, [params, setParams]);
  const save = async () => {
    if (!edit?.name?.trim()) return toast.error('Name is required');
    const row = { name: edit.name, description: edit.description ?? '', instructions: edit.instructions ?? '', local_path: edit.local_path || null };
    const { data, error } = edit.id ? await supabase.from('projects').update(row).eq('id', edit.id).select('id').single() : await supabase.from('projects').insert(row).select('id').single();
    if (error) return toast.error(error.message);
    setSel(data.id); setEdit(null);
  };
  const remove = async (p: Project) => {
    if (!confirm(`Delete project "${p.name}"? Its files are deleted; conversations and workflows are kept but unlinked.`)) return;
    const { data: files } = await supabase.from('project_files').select('storage_path').eq('project_id', p.id);
    if (files?.length) await supabase.storage.from('project-files').remove(files.map((f) => f.storage_path));
    await supabase.from('projects').delete().eq('id', p.id);
    setSel(null);
  };

  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={FolderKanban} title="Projects" description="Keep everything for one goal together: instructions Claude follows, files, chats, workflows and agents." actions={<Button onClick={() => setEdit({ name: '', description: '', instructions: '' })}><Plus />New project</Button>} />
      {!loading && projects.length === 0 ? (
        <Card><Empty icon={FolderKanban} title="No projects yet" description="A project is a folder for one goal, like “Launch the website”." tips={['Write instructions once; every chat and agent in the project follows them.', 'Upload files Claude can refer to.', 'Link chats, workflows and agents so they are easy to find.']} action={<Button onClick={() => setEdit({ name: '', description: '', instructions: '' })}><Plus />New project</Button>} /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <Card className="h-fit p-1.5">
            {projects.map((p) => (
              <button key={p.id} onClick={() => setSel(p.id)} className={`w-full rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-sunken ${current?.id === p.id ? 'bg-accent-soft' : ''}`}>
                <div className="truncate text-[13px] font-medium">{p.name}</div><div className="text-[11px] text-subtle">Updated {timeAgo(p.updated_at)}</div>
              </button>
            ))}
          </Card>
          {current && <ProjectDetail key={current.id} p={current} onEdit={() => setEdit({ ...current })} onDelete={() => remove(current)} />}
        </div>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? 'Edit project' : 'New project'} footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={save}>Save</Button></>}>
        {edit && <div className="space-y-3">
          <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></Field>
          <Field label="Description"><Textarea rows={2} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <Field label="Instructions" hint="Claude follows these in every chat and agent in this project"><Textarea rows={5} value={edit.instructions} onChange={(e) => setEdit({ ...edit, instructions: e.target.value })} /></Field>
          <Field label="Folder on your PC" hint="optional; must be inside a folder Aero can use"><Input className="font-mono" value={edit.local_path ?? ''} onChange={(e) => setEdit({ ...edit, local_path: e.target.value })} /></Field>
        </div>}
      </Dialog>
    </div>
  );
}

function ProjectDetail({ p, onEdit, onDelete }: { p: Project; onEdit: () => void; onDelete: () => void }) {
  const { rows: files } = useTable<PFile>('project_files', { filters: [['project_id', 'eq', p.id]], order: ['created_at', false] });
  const { rows: convs } = useTable<{ id: string; title: string; updated_at: string }>('conversations', { select: 'id, title, updated_at', filters: [['project_id', 'eq', p.id]], order: ['updated_at', false] });
  const { rows: wfs } = useTable<{ id: string; name: string; enabled: boolean }>('workflows', { select: 'id, name, enabled', filters: [['project_id', 'eq', p.id]] });
  const { rows: agents } = useTable<{ id: string; name: string; project_ids: string[] }>('agents', { select: 'id, name, project_ids' });
  const { rows: tasks } = useTable<{ id: string; name: string; status: string; created_at: string }>('tasks', { select: 'id, name, status, created_at', filters: [['project_id', 'eq', p.id]], order: ['created_at', false], limit: 30 });
  const [instr, setInstr] = useState(p.instructions);
  const input = useRef<HTMLInputElement>(null);
  const assigned = agents.filter((a) => a.project_ids.includes(p.id));
  const toggleAgent = async (a: { id: string; project_ids: string[] }) => {
    const next = a.project_ids.includes(p.id) ? a.project_ids.filter((x) => x !== p.id) : [...a.project_ids, p.id];
    await supabase.from('agents').update({ project_ids: next }).eq('id', a.id);
  };
  return (
    <Card>
      <CardHeader title={p.name} description={p.description || 'No description'} actions={<>
        <Button size="sm" variant="secondary" onClick={onEdit}><Pencil />Edit</Button>
        <Button size="icon-sm" variant="ghost" onClick={onDelete} aria-label="Delete project" title="Delete project"><Trash2 /></Button>
      </>} />
      <Tabs defaultValue="overview" className="p-4">
        <TabsList><TabsTrigger value="overview">Instructions</TabsTrigger><TabsTrigger value="files">Files ({files.length})</TabsTrigger><TabsTrigger value="related">Chats & workflows</TabsTrigger><TabsTrigger value="activity">Activity</TabsTrigger></TabsList>
        <TabsContent value="overview" className="mt-4 space-y-3">
          <Textarea rows={10} value={instr} onChange={(e) => setInstr(e.target.value)} placeholder="Instructions every agent and conversation in this project follows…" />
          <div className="flex justify-end"><Button size="sm" disabled={instr === p.instructions} onClick={async () => { await supabase.from('projects').update({ instructions: instr }).eq('id', p.id); toast.success('Instructions saved'); }}><Save />Save instructions</Button></div>
          <div>
            <div className="mb-1.5 text-xs font-medium text-muted">Agents that work on this project <span className="font-normal text-subtle">(tap to add or remove)</span></div>
            <div className="flex flex-wrap gap-1.5">{agents.length === 0 ? <span className="text-xs text-subtle">No agents yet.</span> : agents.map((a) => (
              <button key={a.id} onClick={() => toggleAgent(a)} className={`rounded-md border px-2 py-1 text-xs ${a.project_ids.includes(p.id) ? 'border-accent bg-accent-soft text-accent' : 'border-border text-muted'}`}>{a.name}</button>
            ))}</div>
            {assigned.length > 0 && <div className="mt-1 text-[11px] text-subtle">Agents added here can only work inside the projects they are added to.</div>}
          </div>
        </TabsContent>
        <TabsContent value="files" className="mt-4">
          <input ref={input} type="file" multiple hidden onChange={async (e) => { if (e.target.files?.length) await uploadFiles(e.target.files, p.id); e.target.value = ''; }} />
          <Button size="sm" onClick={() => input.current?.click()}><Upload />Upload files</Button>
          <div className="mt-3 divide-y divide-border rounded-md border border-border">
            {files.length === 0 && <div className="p-4 text-center text-xs text-muted">No files yet. Uploads are private to your account.</div>}
            {files.map((f) => (
              <div key={f.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                <FileText className="size-4 text-subtle" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
                <Badge className="max-sm:hidden">{f.folder}</Badge><span className="shrink-0 text-xs text-subtle">{fmtBytes(f.size_bytes)}</span>
                <Button size="icon-sm" variant="ghost" onClick={() => downloadFile(f)} aria-label="Download"><Download /></Button>
                <Button size="icon-sm" variant="ghost" onClick={() => deleteFile(f)} aria-label="Delete"><Trash2 /></Button>
              </div>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="related" className="mt-4 grid gap-4 md:grid-cols-2">
          <div><div className="mb-1.5 text-xs font-medium text-muted">Conversations</div>
            {convs.length === 0 ? <div className="text-xs text-subtle">None yet. Pick this project in the Command Center toolbar when you chat.</div> : convs.map((c) => <Link key={c.id} to={`/command/${c.id}`} className="block truncate rounded px-2 py-1 text-[13px] hover:bg-sunken">{c.title}</Link>)}</div>
          <div><div className="mb-1.5 text-xs font-medium text-muted">Workflows</div>
            {wfs.length === 0 ? <div className="text-xs text-subtle">None.</div> : wfs.map((w) => <Link key={w.id} to={`/workflows/${w.id}`} className="block truncate rounded px-2 py-1 text-[13px] hover:bg-sunken">{w.name}</Link>)}</div>
        </TabsContent>
        <TabsContent value="activity" className="mt-4">
          {tasks.length === 0 ? <div className="text-xs text-subtle">No tasks have run in this project yet.</div> : (
            <div className="divide-y divide-border">{tasks.map((t) => <Link key={t.id} to={`/activity/agents?id=${t.id}`} className="flex items-center gap-3 py-2 text-[13px] hover:bg-sunken"><StatusBadge status={t.status} /><span className="flex-1 truncate">{t.name}</span><span className="text-xs text-subtle">{timeAgo(t.created_at)}</span></Link>)}</div>
          )}
        </TabsContent>
      </Tabs>
    </Card>
  );
}
