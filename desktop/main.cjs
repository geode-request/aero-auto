// Aero Auto for Windows.
// - Starts the Aero engine (the local runtime) in the background with sensible defaults, so there
//   is no .env file, npm install or pairing token to copy.
// - Opens the Aero website in its own window and hands that page the engine's address and
//   pairing token, so the PC connects as soon as you sign in.
// - Lives in the system tray, starts with Windows, and turns on phone remote control by default.
// The engine still listens on 127.0.0.1 only; nothing is opened to the network.
const { app, BrowserWindow, Tray, Menu, shell, dialog, ipcMain, nativeImage, Notification } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SITE = process.env.AERO_SITE_URL || 'https://geode-request.github.io/aero-auto/';
const SITE_ORIGIN = new URL(SITE).origin;
// Public client config (publishable key; every row is protected by Row Level Security).
const SUPABASE_URL = 'https://tghfuhczreefkuoypkhp.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_r8SyGv_uZWbwxFGWW2VVJQ_wE2BAY6p';
const PORT = Number(process.env.AERO_DESKTOP_PORT) || 4317;
// For testing a build without touching the real install: separate data folder, no autostart.
const TEST_DATA = process.env.AERO_DESKTOP_USER_DATA;
if (TEST_DATA) app.setPath('userData', TEST_DATA);
const RUNTIME_URL = `http://127.0.0.1:${PORT}`;

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const userData = app.getPath('userData');
const dataDir = path.join(userData, 'data');
const logDir = path.join(userData, 'logs');
const settingsFile = path.join(userData, 'settings.json');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(logDir, { recursive: true });

const defaults = {
  workspaceRoots: [path.join(app.getPath('documents'), 'Aero')],
  remoteControl: true,
  syncClaudeSessions: false,
  startWithWindows: true,
  firstRun: true,
};
function loadSettings() {
  try { return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')) }; } catch { return { ...defaults }; }
}
let settings = loadSettings();
function saveSettings(patch) {
  settings = { ...settings, ...patch };
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
}

/** Same token file the engine reads (config.ts), created here so the window knows it up front. */
function runtimeToken() {
  const file = path.join(dataDir, 'runtime-token');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const token = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}
const TOKEN = runtimeToken();

const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, 'build');
const iconPath = path.join(__dirname, 'assets', 'icon.png');

// ---- engine ----------------------------------------------------------------------
let engine = null;
let engineState = 'starting'; // starting | running | stopped | port-busy
let quitting = false;
let restarts = 0;

function log(line) {
  fs.appendFile(path.join(logDir, 'engine.log'), `[${new Date().toISOString()}] ${line}\n`, () => {});
}

async function portBusy() {
  try {
    const r = await fetch(`${RUNTIME_URL}/api/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch { return false; }
}

async function startEngine() {
  if (engine) return;
  if (await portBusy()) {
    // Another Aero engine (for example `npm run dev:runtime`) is already running on this PC.
    engineState = 'port-busy';
    log(`port ${PORT} already in use; not starting a second engine`);
    refreshTray();
    return;
  }
  for (const root of settings.workspaceRoots) fs.mkdirSync(root, { recursive: true });
  const script = path.join(resources, 'runtime', 'dist', 'index.js');
  engine = spawn(process.execPath, [script], {
    cwd: path.join(resources, 'runtime'),
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY,
      AERO_PORT: String(PORT),
      AERO_DATA_DIR: dataDir,
      AERO_WORKSPACE_ROOTS: settings.workspaceRoots.join(';'),
      AERO_ALLOWED_ORIGINS: [SITE_ORIGIN, 'http://localhost:5173', 'http://127.0.0.1:5173'].join(','),
      AERO_REMOTE_CONTROL: settings.remoteControl ? 'on' : 'off',
      AERO_SYNC_CLAUDE_SESSIONS: settings.syncClaudeSessions ? 'on' : 'off',
      AERO_CUSTOM_MCP_DIR: path.join(userData, 'mcp-servers'),
    },
  });
  engineState = 'running';
  refreshTray();
  engine.stdout.on('data', (d) => log(d.toString().trimEnd()));
  engine.stderr.on('data', (d) => log(d.toString().trimEnd()));
  engine.on('exit', (code) => {
    log(`engine exited with code ${code}`);
    engine = null;
    engineState = 'stopped';
    refreshTray();
    if (!quitting && restarts < 5) { restarts++; setTimeout(startEngine, 3000); }
  });
}

function stopEngine() {
  return new Promise((resolve) => {
    if (!engine) return resolve();
    const e = engine;
    e.once('exit', () => resolve());
    e.kill();
    setTimeout(resolve, 3000);
  });
}

async function restartEngine() {
  restarts = 0;
  const wasQuitting = quitting;
  quitting = true; // don't auto-restart while we stop it on purpose
  await stopEngine();
  quitting = wasQuitting;
  await startEngine();
}

// ---- window ------------------------------------------------------------------------
let win = null;

function allowedInWindow(url) {
  try {
    const u = new URL(url);
    return u.origin === SITE_ORIGIN || u.hostname.endsWith('.supabase.co');
  } catch { return false; }
}

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1280, height: 840, minWidth: 380, minHeight: 560,
    show: false,
    title: 'Aero Auto',
    icon: iconPath,
    backgroundColor: '#0b0c10',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: [`--aero-site-origin=${SITE_ORIGIN}`],
    },
  });
  win.setMenuBarVisibility(false);
  win.loadURL(SITE);
  win.once('ready-to-show', () => { if (show) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!allowedInWindow(url)) { e.preventDefault(); if (/^https?:/.test(url)) void shell.openExternal(url); }
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    if (code === -3) return; // aborted (normal during redirects)
    log(`page failed to load (${desc}) ${url}`);
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(offlinePage(desc))}`);
  });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!settings.toldAboutTray && Notification.isSupported()) {
      new Notification({ title: 'Aero Auto is still running', body: 'It keeps working in the background. Find it in the system tray by the clock.', icon: iconPath }).show();
      saveSettings({ toldAboutTray: true });
    }
  });
}

function offlinePage(reason) {
  return `<!doctype html><html><body style="background:#0b0c10;color:#e7eaf0;font:15px system-ui;display:grid;place-items:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px"><h2 style="margin:0 0 8px">Can't reach Aero</h2>
<p style="color:#9aa3b2">Check your internet connection. The Aero engine on this PC keeps running in the meantime.</p>
<p style="color:#5d6573;font-size:12px">${String(reason).replace(/[<>&]/g, '')}</p>
<button onclick="location.href='${SITE}'" style="background:#7aa2ff;border:0;border-radius:8px;padding:9px 16px;font-weight:600;cursor:pointer">Try again</button></div></body></html>`;
}

function showWindow() {
  if (!win || win.isDestroyed()) createWindow(true);
  else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}

// The page asks for the engine address and token. Only the Aero site gets them.
ipcMain.on('aero:config', (e) => {
  let origin = '';
  try { origin = new URL(e.senderFrame?.url ?? '').origin; } catch { /* ignore */ }
  e.returnValue = origin === SITE_ORIGIN
    // If another engine already owns the port (e.g. npm run dev:runtime), its token is not ours:
    // leave the token out so the page keeps using the one saved in Settings.
    ? { runtimeUrl: RUNTIME_URL, runtimeToken: engineState === 'port-busy' ? undefined : TOKEN, version: app.getVersion(), platform: process.platform }
    : null;
});

// ---- tray --------------------------------------------------------------------------
let tray = null;

function statusLabel() {
  if (engineState === 'running') return settings.remoteControl ? 'Aero is running · phone control on' : 'Aero is running';
  if (engineState === 'port-busy') return 'Another Aero engine is already running';
  if (engineState === 'starting') return 'Starting…';
  return 'Aero engine stopped';
}

function refreshTray() {
  if (!tray) return;
  tray.setToolTip(`Aero Auto: ${statusLabel()}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Aero', click: showWindow },
    { label: statusLabel(), enabled: false },
    { type: 'separator' },
    {
      label: 'Let my phone control this PC', type: 'checkbox', checked: settings.remoteControl,
      click: (i) => { saveSettings({ remoteControl: i.checked }); void restartEngine(); },
    },
    {
      label: 'Show my Claude Code sessions in Aero', type: 'checkbox', checked: settings.syncClaudeSessions,
      click: (i) => { saveSettings({ syncClaudeSessions: i.checked }); void restartEngine(); },
    },
    {
      label: 'Start with Windows', type: 'checkbox', checked: settings.startWithWindows,
      click: (i) => { saveSettings({ startWithWindows: i.checked }); applyLoginItem(); },
    },
    { type: 'separator' },
    { label: 'Choose folders Aero can use…', click: chooseFolders },
    { label: 'Open Aero folder', click: () => void shell.openPath(settings.workspaceRoots[0]) },
    { label: 'Open log files', click: () => void shell.openPath(logDir) },
    { label: 'Restart Aero engine', click: () => void restartEngine() },
    { type: 'separator' },
    { label: 'Quit Aero', click: () => { quitting = true; app.quit(); } },
  ]));
}

async function chooseFolders() {
  const r = await dialog.showOpenDialog({
    title: 'Choose the folders Aero may read, change and run commands in',
    defaultPath: settings.workspaceRoots[0],
    properties: ['openDirectory', 'multiSelections', 'createDirectory'],
  });
  if (r.canceled || r.filePaths.length === 0) return;
  saveSettings({ workspaceRoots: r.filePaths });
  await restartEngine();
  if (win && !win.isDestroyed()) win.webContents.reload();
}

function applyLoginItem() {
  if (!app.isPackaged || TEST_DATA) return;
  app.setLoginItemSettings({ openAtLogin: settings.startWithWindows, args: ['--hidden'] });
}

// ---- lifecycle ---------------------------------------------------------------------
app.on('second-instance', showWindow);
app.on('window-all-closed', () => { /* keep running in the tray */ });
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', (e) => {
  if (!engine) return;
  e.preventDefault();
  void stopEngine().then(() => { engine = null; app.exit(0); });
});

app.whenReady().then(async () => {
  app.setAppUserModelId('io.github.geoderequest.aeroauto');
  tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
  tray.on('click', showWindow);
  refreshTray();
  if (settings.firstRun) { saveSettings({ firstRun: false }); applyLoginItem(); }
  await startEngine();
  createWindow(!process.argv.includes('--hidden'));
});
