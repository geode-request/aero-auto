// Controlled local command execution. Only reachable on 127.0.0.1 with the pairing
// token + a verified Supabase session. Sensitive commands need an approval record.
import { spawn, type ChildProcess } from 'node:child_process';
import { config } from './config.js';
import { resolveSafe } from './workspace.js';
import { requestApproval, track, onEmergencyStop } from './control.js';
import { logActivity } from './activity.js';

const SENSITIVE: Array<[RegExp, string]> = [
  [/\brm\s+(-[a-z]*r|-[a-z]*f|--recursive|--force)/i, 'recursive/forced delete'],
  [/\b(del|erase|rd|rmdir)\b/i, 'delete'],
  [/remove-item/i, 'delete'],
  [/\b(format|mkfs|diskpart|fdisk)\b/i, 'disk formatting'],
  [/\b(shutdown|reboot|restart-computer|stop-computer)\b/i, 'power control'],
  [/\bgit\s+(push|reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--|branch\s+-D)/i, 'git history/remote change'],
  [/\b(curl|wget|iwr|invoke-webrequest|irm|invoke-restmethod)\b.*\|\s*(sh|bash|iex|invoke-expression|pwsh|powershell)/i, 'download and execute'],
  [/\b(npm|pnpm|yarn)\s+publish\b/i, 'package publish'],
  [/\b(sudo|runas|set-executionpolicy|reg\s+(add|delete)|chmod\s+777|chown)\b/i, 'privilege or system change'],
  [/\b(kill|taskkill|stop-process)\b/i, 'process termination'],
  [/>\s*\/dev\/sd|\bdd\s+if=/i, 'raw disk write'],
  [/\b(mv|move|move-item|ren|rename-item)\b/i, 'move/rename files'],
];

export function classifyCommand(cmd: string): string | null {
  for (const [re, why] of SENSITIVE) if (re.test(cmd)) return why;
  return null;
}

const running = new Map<string, ChildProcess>();
onEmergencyStop(() => { for (const p of running.values()) p.kill(); running.clear(); });

export interface ExecOptions {
  id: string;
  command: string;
  cwd?: string;
  signal?: AbortSignal;
  onOutput: (stream: 'stdout' | 'stderr', chunk: string) => void;
  onApproval?: (approvalId: string, reason: string) => void;
  requireApprovalForAll?: boolean;
  source?: { type: string; id: string };
}

export async function execCommand(o: ExecOptions): Promise<{ exitCode: number | null; output: string }> {
  const cwd = resolveSafe(o.cwd || config.workspaceRoots[0]);
  const controller = track(`term:${o.id}`, `Terminal: ${o.command.slice(0, 60)}`, o.signal);
  const sensitive = classifyCommand(o.command);
  if (sensitive || o.requireApprovalForAll) {
    const reason = sensitive ?? 'agent command';
    const ok = await requestApproval('terminal', `Run command (${reason})`, { command: o.command, cwd },
      controller.signal, o.source, (id) => o.onApproval?.(id, reason));
    if (!ok) {
      await logActivity('terminal', 'rejected', o.command, { cwd }, 'warn');
      throw new Error('Command was not approved');
    }
  }
  await logActivity('terminal', 'exec', o.command, { cwd });
  const isWin = process.platform === 'win32';
  const child = isWin
    ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', o.command], { cwd, windowsHide: true })
    : spawn('/bin/sh', ['-c', o.command], { cwd });
  running.set(o.id, child);
  let output = '';
  const cap = (s: string) => { if (output.length < 200_000) output += s; };
  child.stdout?.on('data', (d: Buffer) => { const s = d.toString(); cap(s); o.onOutput('stdout', s); });
  child.stderr?.on('data', (d: Buffer) => { const s = d.toString(); cap(s); o.onOutput('stderr', s); });
  const timer = setTimeout(() => { child.kill(); o.onOutput('stderr', `\n[timed out after ${config.terminalTimeoutMs / 1000}s]\n`); }, config.terminalTimeoutMs);
  const onAbort = () => child.kill();
  controller.signal.addEventListener('abort', onAbort, { once: true });
  return new Promise((resolve, reject) => {
    child.on('error', (e) => { clearTimeout(timer); running.delete(o.id); controller.abort(); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      running.delete(o.id);
      controller.signal.removeEventListener('abort', onAbort);
      controller.abort();
      resolve({ exitCode: code, output });
    });
  });
}

export function killCommand(id: string) {
  const p = running.get(id);
  if (!p) return false;
  p.kill();
  return true;
}
