import { config, runtimeToken } from './config.js';
import { restoreSession, boundUserId } from './session.js';
import { app, setOnPaired } from './server.js';
import { autoConnect } from './mcp.js';
import { recoverTasks } from './agents.js';
import { recoverRuns, refreshFileTriggers, startQueuePoller } from './workflows.js';
import { startScheduler } from './scheduler.js';
import { logActivity } from './activity.js';
import { startRemote, remoteOffline } from './remote.js';
import { startDesktopSync } from './desktopSync.js';

let started = false;
async function startBackground() {
  if (started || !boundUserId()) return;
  started = true;
  try {
    await recoverTasks();
    await autoConnect();
    await recoverRuns();
    await refreshFileTriggers();
    startQueuePoller();
    startScheduler();
    startRemote();
    startDesktopSync();
    await logActivity('system', 'runtime_started', `Local runtime ${config.version} online`, { roots: config.workspaceRoots });
  } catch (e) {
    console.error('[startup]', (e as Error).message);
  }
}

setOnPaired(() => void startBackground());

await restoreSession();
app.listen(config.port, config.host, () => {
  console.log(`\n  AERO AUTO local runtime  http://${config.host}:${config.port}`);
  console.log(`  Pairing token: ${runtimeToken}`);
  console.log(`  Workspace roots: ${config.workspaceRoots.join(', ')}`);
  console.log(`  Anthropic API: ${config.anthropicConfigured ? 'configured' : 'NOT configured (set ANTHROPIC_API_KEY)'}\n`);
  void startBackground();
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void remoteOffline().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); });
}
