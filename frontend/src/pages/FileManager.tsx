import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Files, Folder, FileText, ArrowUp, RefreshCw, FolderPlus, FilePlus, Save, Trash2, HardDrive, Cloud, Upload, Download } from 'lucide-react';
import { toast } from 'sonner';
import { rt } from '@/lib/runtime';
import { useRuntime, useTable } from '@/lib/hooks';
import { errMsg, fmtBytes, timeAgo } from '@/lib/utils';
import { Button, Card, CardHeader, Textarea, Empty, PageHeader, Tabs, TabsList, TabsTrigger, TabsContent, Select, Badge, Note } from '@/components/ui';
import { uploadFiles, downloadFile, deleteFile } from './Projects';

interface Entry { name: string; path: string; type: 'file' | 'dir'; size: number; modified: string }

function LocalFiles() {
  const runtime = useRuntime();
  const nav = useNavigate();
  const roots = useMemo(() => runtime.details?.workspace_roots ?? [], [runtime.details?.workspace_roots]);
  const [cwd, setCwd] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [open, setOpen] = useState<{ path: string; content: string; original: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const list = useCallback(async (p: string) => {
    try { const r = await rt<{ path: string; entries: Entry[] }>(`/api/files/list?path=${encodeURIComponent(p)}`); setCwd(r.path); setEntries(r.entries); setErr(null); }
    catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { if (roots[0] && !cwd) void list(roots[0]); }, [roots, cwd, list]);
  const sep = cwd.includes('\\') ? '\\' : '/';
  const atRoot = roots.includes(cwd);
  const up = () => { if (!atRoot) void list(cwd.slice(0, cwd.lastIndexOf(sep)) || cwd); };
  const openFile = async (e: Entry) => {
    try { const r = await rt<{ content: string }>(`/api/files/read?path=${encodeURIComponent(e.path)}`); setOpen({ path: e.path, content: r.content, original: r.content }); }
    catch (x) { toast.error(errMsg(x)); }
  };
  const save = async () => { if (!open) return; try { await rt('/api/files/write', { body: { path: open.path, content: open.content } }); setOpen({ ...open, original: open.content }); toast.success('Saved'); void list(cwd); } catch (e) { toast.error(errMsg(e)); } };
  const create = async (kind: 'file' | 'dir') => {
    const name = prompt(kind === 'file' ? 'New file name' : 'New folder name');
    if (!name) return;
    const p = `${cwd}${sep}${name}`;
    try { if (kind === 'dir') await rt('/api/files/mkdir', { body: { path: p } }); else await rt('/api/files/write', { body: { path: p, content: '' } }); void list(cwd); } catch (e) { toast.error(errMsg(e)); }
  };
  const remove = async (e: Entry) => {
    if (!confirm(`Permanently delete ${e.type === 'dir' ? 'folder' : 'file'} "${e.name}"${e.type === 'dir' ? ' and everything inside it' : ''}? This cannot be undone.`)) return;
    try { await rt('/api/files/delete', { body: { path: e.path } }); if (open?.path === e.path) setOpen(null); void list(cwd); } catch (x) { toast.error(errMsg(x)); }
  };

  if (!runtime.online || runtime.authError) return <Card><Empty icon={HardDrive} title="Your PC isn't connected" description="To see files on your PC, start Aero on it and connect it in Settings. Aero can only open the folders you allowed." action={<Button variant="secondary" onClick={() => nav('/settings')}>Open Settings</Button>} /></Card>;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(280px,380px)_1fr]">
      <Card>
        <div className="flex items-center gap-1 border-b border-border p-2">
          <Select className="h-7 min-w-0 flex-1 text-xs" value={roots.find((r) => cwd.startsWith(r)) ?? ''} onChange={(e) => list(e.target.value)}>{roots.map((r) => <option key={r} value={r}>{r}</option>)}</Select>
          <Button size="icon-sm" variant="ghost" onClick={up} disabled={atRoot} aria-label="Up"><ArrowUp /></Button>
          <Button size="icon-sm" variant="ghost" onClick={() => list(cwd)} aria-label="Refresh"><RefreshCw /></Button>
          <Button size="icon-sm" variant="ghost" onClick={() => create('dir')} aria-label="New folder"><FolderPlus /></Button>
          <Button size="icon-sm" variant="ghost" onClick={() => create('file')} aria-label="New file"><FilePlus /></Button>
        </div>
        <div className="truncate border-b border-border px-3 py-1.5 font-mono text-[11px] text-subtle">{cwd}</div>
        {err && <div className="p-3 text-xs text-danger">{err}</div>}
        <div className="max-h-[65vh] overflow-y-auto p-1">
          {entries.length === 0 && !err && <div className="p-6 text-center text-xs text-muted">This folder is empty.</div>}
          {entries.map((e) => (
            <div key={e.path} className={`group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-sunken ${open?.path === e.path ? 'bg-sunken' : ''}`}
              onClick={() => (e.type === 'dir' ? list(e.path) : openFile(e))}>
              {e.type === 'dir' ? <Folder className="size-4 text-accent" /> : <FileText className="size-4 text-subtle" />}
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              <span className="text-[11px] text-subtle">{e.type === 'file' ? fmtBytes(e.size) : ''}</span>
              <button className="text-subtle hover:text-danger lg:hidden lg:group-hover:block" title="Delete" onClick={(x) => { x.stopPropagation(); void remove(e); }} aria-label="Delete"><Trash2 className="size-3.5" /></button>
            </div>
          ))}
        </div>
      </Card>
      <Card className="flex min-h-[400px] flex-col">
        {open ? (<>
          <CardHeader title={<span className="font-mono text-xs">{open.path}</span>} actions={<Button size="sm" disabled={open.content === open.original} onClick={save}><Save />Save</Button>} />
          <Textarea className="min-h-[60vh] flex-1 rounded-none border-0 bg-transparent font-mono text-xs" value={open.content} onChange={(e) => setOpen({ ...open, content: e.target.value })} spellCheck={false} />
        </>) : <Empty icon={FileText} title="No file open" description="Choose a text file on the left to read or edit it. Every change is saved in the activity log." />}
      </Card>
    </div>
  );
}

interface PFile { id: string; project_id: string | null; name: string; folder: string; storage_path: string; size_bytes: number; mime_type: string | null; created_at: string }
function CloudFiles() {
  const { rows: files } = useTable<PFile>('project_files', { order: ['created_at', false] });
  const { rows: projects } = useTable<{ id: string; name: string }>('projects', { select: 'id, name', realtime: false });
  const [project, setProject] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const view = files.filter((f) => !project || (project === 'none' ? !f.project_id : f.project_id === project));
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <Select className="w-full sm:w-48" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All files</option><option value="none">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
        <input ref={input} type="file" multiple hidden onChange={async (e) => { if (e.target.files?.length) await uploadFiles(e.target.files, project && project !== 'none' ? project : null); e.target.value = ''; }} />
        <Button size="sm" className="ml-auto" onClick={() => input.current?.click()}><Upload />Upload</Button>
      </div>
      {view.length === 0 ? <Empty icon={Cloud} title="No files yet" description="Uploads, attachments and reports Claude makes are kept here, private to you." action={<Button size="sm" onClick={() => input.current?.click()}><Upload />Upload files</Button>} /> : (
        <div className="divide-y divide-border">{view.map((f) => (
          <div key={f.id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
            <FileText className="size-4 shrink-0 text-subtle" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
            <Badge className="max-sm:hidden">{projects.find((p) => p.id === f.project_id)?.name ?? 'No project'}</Badge><Badge className="max-md:hidden">{f.folder}</Badge>
            <span className="w-16 shrink-0 text-right text-xs text-subtle">{fmtBytes(f.size_bytes)}</span><span className="w-20 shrink-0 text-right text-xs text-subtle max-sm:hidden">{timeAgo(f.created_at)}</span>
            <Button size="icon-sm" variant="ghost" onClick={() => downloadFile(f)} aria-label="Download"><Download /></Button>
            <Button size="icon-sm" variant="ghost" onClick={() => deleteFile(f)} aria-label="Delete"><Trash2 /></Button>
          </div>
        ))}</div>
      )}
    </Card>
  );
}

export default function FileManager() {
  return (
    <div className="mx-auto max-w-7xl p-5 md:p-7">
      <PageHeader icon={Files} title="File Manager" description="Browse and edit files in the folders Aero can use on your PC, and the files saved to your account online." />
      <Tabs defaultValue="local">
        <TabsList><TabsTrigger value="local"><span className="flex items-center gap-1.5"><HardDrive className="size-3.5" />On your PC</span></TabsTrigger><TabsTrigger value="cloud"><span className="flex items-center gap-1.5"><Cloud className="size-3.5" />Online</span></TabsTrigger></TabsList>
        <TabsContent value="local" className="mt-4"><LocalFiles /></TabsContent>
        <TabsContent value="cloud" className="mt-4"><CloudFiles /><Note className="mt-3">Online files are private: only you can see or download them.</Note></TabsContent>
      </Tabs>
    </div>
  );
}
