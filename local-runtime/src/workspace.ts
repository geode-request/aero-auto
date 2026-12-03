// File access restricted to the configured workspace roots.
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

const MAX_READ = 2 * 1024 * 1024;

function within(root: string, p: string) {
  const rel = path.relative(root, p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Resolve a user path to an absolute path inside a workspace root, following symlinks. */
export function resolveSafe(input: string): string {
  if (!input) throw new Error('Path is required');
  const candidates = path.isAbsolute(input)
    ? [path.resolve(input)]
    : config.workspaceRoots.map((r) => path.resolve(r, input));
  for (const abs of candidates) {
    const root = config.workspaceRoots.find((r) => within(r, abs));
    if (!root) continue;
    // Follow symlinks of the deepest existing ancestor so links cannot escape the root.
    let probe = abs;
    while (!fss.existsSync(probe) && path.dirname(probe) !== probe) probe = path.dirname(probe);
    const real = fss.realpathSync(probe);
    const realRoot = fss.realpathSync(root);
    if (!within(realRoot, real)) throw new Error('Path escapes the authorized workspace via a link');
    return abs;
  }
  throw new Error(`Access denied: "${input}" is outside the authorized workspaces`);
}

export interface Entry { name: string; path: string; type: 'file' | 'dir'; size: number; modified: string }

export async function listDir(p: string): Promise<Entry[]> {
  const abs = resolveSafe(p);
  const entries = await fs.readdir(abs, { withFileTypes: true });
  const out: Entry[] = [];
  for (const e of entries) {
    const full = path.join(abs, e.name);
    try {
      const st = await fs.stat(full);
      out.push({ name: e.name, path: full, type: e.isDirectory() ? 'dir' : 'file', size: st.size, modified: st.mtime.toISOString() });
    } catch { /* unreadable entry */ }
  }
  return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
}

export async function readText(p: string): Promise<string> {
  const abs = resolveSafe(p);
  const st = await fs.stat(abs);
  if (st.size > MAX_READ) throw new Error(`File is larger than ${MAX_READ} bytes`);
  return fs.readFile(abs, 'utf8');
}

export async function writeText(p: string, content: string, mode: 'overwrite' | 'append' = 'overwrite') {
  const abs = resolveSafe(p);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  if (mode === 'append') await fs.appendFile(abs, content, 'utf8');
  else await fs.writeFile(abs, content, 'utf8');
  return abs;
}

export async function makeDir(p: string) {
  const abs = resolveSafe(p);
  await fs.mkdir(abs, { recursive: true });
  return abs;
}

export async function removePath(p: string) {
  const abs = resolveSafe(p);
  if (config.workspaceRoots.includes(abs)) throw new Error('Refusing to delete a workspace root');
  await fs.rm(abs, { recursive: true, force: false });
  return abs;
}
