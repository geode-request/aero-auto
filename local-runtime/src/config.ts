import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const RUNTIME_ROOT = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(RUNTIME_ROOT, '..');

function list(v: string | undefined): string[] {
  return (v ?? '').split(/[;,]/).map((s) => s.trim()).filter(Boolean);
}

const dataDir = path.resolve(RUNTIME_ROOT, process.env.AERO_DATA_DIR ?? '.aero');
fs.mkdirSync(dataDir, { recursive: true });

const defaultWorkspace = path.join(dataDir, 'workspace');
fs.mkdirSync(defaultWorkspace, { recursive: true });

export const config = {
  version: '0.1.0',
  host: process.env.AERO_HOST ?? '127.0.0.1',
  port: Number(process.env.AERO_PORT ?? 4317),
  allowedOrigins: list(process.env.AERO_ALLOWED_ORIGINS).length
    ? list(process.env.AERO_ALLOWED_ORIGINS)
    : ['http://localhost:5173', 'http://127.0.0.1:5173'],
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY ?? '',
  anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  dataDir,
  workspaceRoots: (list(process.env.AERO_WORKSPACE_ROOTS).length ? list(process.env.AERO_WORKSPACE_ROOTS) : [defaultWorkspace])
    .map((p) => path.resolve(p)),
  customMcpDir: process.env.AERO_CUSTOM_MCP_DIR ? path.resolve(process.env.AERO_CUSTOM_MCP_DIR) : path.join(REPO_ROOT, 'mcp-servers', 'custom'),
  terminalTimeoutMs: Number(process.env.AERO_TERMINAL_TIMEOUT_MS ?? 10 * 60_000),
  claudeCodeCommand: process.env.AERO_CLAUDE_CODE_COMMAND ?? 'claude',
  /** accept prompts and workflow runs queued from other devices (phone) via Supabase */
  remoteControl: ['on', 'true', '1'].includes(String(process.env.AERO_REMOTE_CONTROL ?? '').toLowerCase()),
  /** mirror Claude Code sessions from this PC (Claude Desktop, CLI) into Aero conversations */
  syncClaudeSessions: ['on', 'true', '1'].includes(String(process.env.AERO_SYNC_CLAUDE_SESSIONS ?? '').toLowerCase()),
  claudeProjectsDir: path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'),
};

/** True when running inside the Aero desktop app, where "node" is the app's own exe. */
export const inDesktopApp = Boolean(process.versions.electron);
/** The MCP bridge script that Claude Desktop / Claude Code start. */
export const bridgeScript = process.env.AERO_BRIDGE_SCRIPT ?? path.join(RUNTIME_ROOT, 'dist', 'mcp-bridge.js');
/**
 * Environment a child Node process (MCP bridge, bundled MCP servers) needs. Inside the desktop
 * app, process.execPath is Aero.exe, which only behaves like Node with ELECTRON_RUN_AS_NODE.
 */
export const childNodeEnv: Record<string, string> = {
  ...(inDesktopApp ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
  ...(process.env.AERO_DATA_DIR ? { AERO_DATA_DIR: dataDir } : {}),
  ...(process.env.AERO_PORT ? { AERO_PORT: String(process.env.AERO_PORT) } : {}),
};

if (!config.supabaseUrl || !config.supabaseKey) {
  console.warn('[config] SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY not set - copy local-runtime/.env.example to .env');
}

/** Pairing token that the browser must present on every request. */
function loadToken(): string {
  if (process.env.AERO_RUNTIME_TOKEN) return process.env.AERO_RUNTIME_TOKEN;
  const file = path.join(dataDir, 'runtime-token');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const token = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}
export const runtimeToken = loadToken();

/** Separate token for the MCP bridge (Claude Desktop / Claude Code). Delete the file to revoke. */
function loadMcpToken(): string {
  const file = path.join(dataDir, 'mcp-token');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const token = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}
export const mcpBridgeToken = loadMcpToken();
export const mcpBridgeTokenFile = path.join(dataDir, 'mcp-token');
