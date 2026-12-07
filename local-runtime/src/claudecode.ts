// Optional Claude Code integration: runs the locally installed `claude` CLI in headless
// print mode (`-p --output-format stream-json`) inside an authorized workspace folder.
// It does NOT attach to or control a running Claude Desktop session.
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { StreamEvent } from '@aero/shared';
import { config, RUNTIME_ROOT } from './config.js';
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

/** With shell:true on Windows, arguments are joined unquoted; quote ones with spaces. Only pass simple values. */
const winQuote = (args: string[]) => (process.platform === 'win32' ? args.map((a) => (a === '' || /\s/.test(a) ? `"${a}"` : a)) : args);

/** Kill the CLI and everything it started (on Windows the direct child is only cmd.exe). */
function killTree(child: ReturnType<typeof spawn>) {
  if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => {});
  else child.kill();
}

/**
 * MCP config that gives a headless Claude Code run exactly one server: the Aero bridge.
 * Its tools are pre-allowed because Aero enforces its own approvals for anything that
 * writes or runs. With `permissionPrompt`, the bridge also offers the tool Claude Code asks
 * before using its own Edit/Write/Bash tools; that turns into an Aero approval.
 */
function aeroMcpArgs(runId: string, opts: { permissionPrompt?: boolean; taskId?: string }): { args: string[]; file?: string } {
  const bridge = path.join(RUNTIME_ROOT, 'dist', 'mcp-bridge.js');
  if (!fs.existsSync(bridge)) return { args: [] };
  const file = path.join(config.dataDir, `claude-mcp-${runId.replace(/[^\w-]/g, '')}.json`);
  const env: Record<string, string> = {};
  if (opts.permissionPrompt) env.AERO_PERMISSION_PROMPT = '1';
  if (opts.taskId) env.AERO_TASK_ID = opts.taskId;
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { aero: { command: process.execPath, args: [bridge], env } } }));
  const args = ['--strict-mcp-config', '--mcp-config', file, '--allowedTools', 'mcp__aero'];
  if (opts.permissionPrompt) args.push('--permission-prompt-tool', 'mcp__aero__permission_prompt');
  return { args, file };
}

/** Folder for plain chat sessions (no tools, so nothing is read from it). */
export function chatDir() {
  const d = path.join(config.dataDir, 'chat');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export interface ClaudeRunOptions {
  /** give the run Aero's MCP tools */
  aeroTools?: boolean;
  /** route Claude Code's own permission prompts (Edit, Write, Bash...) to Aero approvals */
  permissionPrompt?: boolean;
  taskId?: string;
  /** start a new session with this id, or resume it */
  sessionId?: string;
  resume?: boolean;
  /** extra system prompt text (passed via a file, never on the command line) */
  appendSystemPrompt?: string;
  /** replace Claude Code's system prompt entirely (plain chat) */
  systemPrompt?: string;
  /** no built-in tools, MCP servers or slash commands: a plain Claude conversation */
  noTools?: boolean;
  /** cwd is a synced desktop session's own folder (may be outside the workspace roots) */
  sessionFolder?: boolean;
  model?: string;
}

export async function runClaudeCode(id: string, prompt: string, cwd: string | undefined, emit: (e: StreamEvent) => void, signal?: AbortSignal, opts: ClaudeRunOptions = {}) {
  // Plain chats run in Aero's own empty folder so no project files or CLAUDE.md load.
  const dir = opts.noTools ? chatDir()
    : opts.sessionFolder && cwd && fs.existsSync(cwd) ? path.resolve(cwd)
      : resolveSafe(cwd || config.workspaceRoots[0]);
  const controller = track(`cc:${id}`, 'Claude Code session', signal);
  await logActivity('agent', 'claude_code', `Claude Code: ${prompt.slice(0, 120)}`, { cwd: dir, session_id: opts.sessionId });
  const temp: string[] = [];
  // Default permission mode: anything that needs permission is denied, unless a
  // permission prompt tool (Aero approvals) is given.
  const args = ['-p', '--output-format', 'stream-json', '--verbose'];
  if (opts.noTools) args.push('--tools', '', '--strict-mcp-config', '--disable-slash-commands');
  else if (opts.aeroTools || opts.permissionPrompt) {
    const m = aeroMcpArgs(id, opts);
    args.push(...m.args);
    if (m.file) temp.push(m.file);
  }
  if (opts.sessionId) {
    if (!/^[0-9a-f-]{36}$/i.test(opts.sessionId)) throw new Error('Invalid session id');
    args.push(opts.resume ? '--resume' : '--session-id', opts.sessionId);
  }
  if (opts.model && /^[a-z0-9.-]+$/i.test(opts.model)) args.push('--model', opts.model);
  if (opts.systemPrompt) {
    const f = path.join(config.dataDir, `claude-system-${id.replace(/[^\w-]/g, '')}.md`);
    fs.writeFileSync(f, opts.systemPrompt);
    temp.push(f);
    args.push('--system-prompt-file', f);
  } else if (opts.appendSystemPrompt) {
    const f = path.join(config.dataDir, `claude-system-${id.replace(/[^\w-]/g, '')}.md`);
    fs.writeFileSync(f, opts.appendSystemPrompt);
    temp.push(f);
    args.push('--append-system-prompt-file', f);
  }
  const child = spawn(config.claudeCodeCommand, winQuote(args), {
    cwd: dir, shell: process.platform === 'win32', windowsHide: true,
    // Permission prompts wait for a human, so let MCP calls run long (approvals expire after 30 min).
    env: { ...process.env, MCP_TOOL_TIMEOUT: String(31 * 60_000) },
  });
  child.stdin.write(prompt);
  child.stdin.end();
  const onAbort = () => killTree(child);
  if (controller.signal.aborted) onAbort();
  controller.signal.addEventListener('abort', onAbort, { once: true });
  let buf = '';
  let finalText = '';
  let isError = false;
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
          isError = Boolean(ev.is_error);
          if (ev.is_error) emit({ type: 'error', message: finalText || 'Claude Code reported an error' });
        }
      } catch { /* non-JSON line */ }
    }
  });
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
  const cleanup = () => {
    untrack(`cc:${id}`);
    controller.signal.removeEventListener('abort', onAbort);
    for (const f of temp) fs.rm(f, { force: true }, () => {});
  };
  return new Promise<string>((resolve, reject) => {
    child.on('error', (e) => { cleanup(); reject(new Error(`Could not start Claude Code (${config.claudeCodeCommand}): ${e.message}`)); });
    child.on('close', (code) => {
      cleanup();
      if (controller.signal.aborted) reject(new Error('Cancelled'));
      else if (isError) reject(new Error(finalText || stderr.trim() || 'Claude Code reported an error'));
      else if (code !== 0 && !finalText) reject(new Error(stderr.trim() || `Claude Code exited with code ${code}`));
      else resolve(finalText);
    });
  });
}

/**
 * One-shot completion through the Claude Code CLI, used for AI workflow nodes when no
 * ANTHROPIC_API_KEY is set. Uses Claude Code's own sign-in (your Claude plan). Runs with
 * tools disabled in the default workspace root.
 */
export async function claudeCodeComplete(prompt: string, opts: { system?: string; model?: string; signal: AbortSignal }): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--strict-mcp-config', '--disallowedTools', 'Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch'];
  if (opts.model) args.push('--model', opts.model);
  const child = spawn(config.claudeCodeCommand, winQuote(args), { cwd: config.workspaceRoots[0], shell: process.platform === 'win32', windowsHide: true });
  child.stdin.write(opts.system ? `${opts.system}\n\n${prompt}` : prompt);
  child.stdin.end();
  const onAbort = () => killTree(child);
  opts.signal.addEventListener('abort', onAbort, { once: true });
  let out = ''; let err = '';
  child.stdout.on('data', (d: Buffer) => { out += d.toString(); });
  child.stderr.on('data', (d: Buffer) => { err += d.toString(); });
  return new Promise<string>((resolve, reject) => {
    child.on('error', (e) => reject(new Error(`Could not start Claude Code: ${e.message}`)));
    child.on('close', (code) => {
      opts.signal.removeEventListener('abort', onAbort);
      if (opts.signal.aborted) return reject(new Error('Cancelled'));
      try {
        const r = JSON.parse(out) as { result?: string; is_error?: boolean };
        if (r.is_error) return reject(new Error(r.result || 'Claude Code reported an error'));
        resolve(r.result ?? '');
      } catch {
        reject(new Error(err.trim() || `Claude Code exited with code ${code}`));
      }
    });
  });
}
