// Optional Claude Code integration: runs the locally installed `claude` CLI in headless
// print mode (`-p --output-format stream-json`) inside an authorized workspace folder.
// It does NOT attach to or control a running Claude Desktop session.
import { spawn, execFile } from 'node:child_process';
import type { StreamEvent } from '@aero/shared';
import { config } from './config.js';
import { resolveSafe } from './workspace.js';
import { track, untrack } from './control.js';
import { logActivity } from './activity.js';

export function claudeCodeVersion(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(config.claudeCodeCommand, ['--version'], { timeout: 8000, shell: process.platform === 'win32' }, (err, stdout) => {
      resolve(err ? null : stdout.trim());
    });
  });
}

export async function runClaudeCode(id: string, prompt: string, cwd: string | undefined, emit: (e: StreamEvent) => void, signal?: AbortSignal) {
  const dir = resolveSafe(cwd || config.workspaceRoots[0]);
  const controller = track(`cc:${id}`, 'Claude Code session', signal);
  await logActivity('agent', 'claude_code', `Claude Code: ${prompt.slice(0, 120)}`, { cwd: dir });
  // Default permission mode: in print mode, tools that need permission are denied rather than run.
  const child = spawn(config.claudeCodeCommand, ['-p', '--output-format', 'stream-json', '--verbose'], {
    cwd: dir, shell: process.platform === 'win32', windowsHide: true,
  });
  child.stdin.write(prompt);
  child.stdin.end();
  controller.signal.addEventListener('abort', () => child.kill(), { once: true });
  let buf = '';
  let finalText = '';
  child.stdout.on('data', (d: Buffer) => {
    buf += d.toString();
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      try {
        const ev = JSON.parse(line) as { type: string; message?: { content?: Array<Record<string, unknown>> }; result?: string; is_error?: boolean };
        if (ev.type === 'assistant') {
          for (const b of ev.message?.content ?? []) {
            if (b.type === 'text') emit({ type: 'text', text: String(b.text) + '\n' });
            if (b.type === 'tool_use') emit({ type: 'tool_call', id: String(b.id), name: String(b.name), input: b.input });
          }
        } else if (ev.type === 'user') {
          for (const b of ev.message?.content ?? []) {
            if (b.type === 'tool_result') {
              const c = b.content;
              emit({ type: 'tool_result', id: String(b.tool_use_id), name: 'claude-code', output: (typeof c === 'string' ? c : JSON.stringify(c)).slice(0, 4000), is_error: Boolean(b.is_error) });
            }
          }
        } else if (ev.type === 'result') {
          finalText = ev.result ?? '';
          if (ev.is_error) emit({ type: 'error', message: finalText || 'Claude Code reported an error' });
        }
      } catch { /* non-JSON line */ }
    }
  });
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
  return new Promise<string>((resolve, reject) => {
    child.on('error', (e) => { untrack(`cc:${id}`); reject(new Error(`Could not start Claude Code (${config.claudeCodeCommand}): ${e.message}`)); });
    child.on('close', (code) => {
      untrack(`cc:${id}`);
      if (code !== 0 && !finalText) reject(new Error(stderr.trim() || `Claude Code exited with code ${code}`));
      else resolve(finalText);
    });
  });
}
