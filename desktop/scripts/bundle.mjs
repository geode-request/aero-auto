// Bundles the local runtime, its MCP bridge and the bundled aero-tools MCP server into single
// files under desktop/build/, so the installed app needs no npm install and no Node on the PC
// (they run on the app's own Node via ELECTRON_RUN_AS_NODE).
// Layout mirrors the repo, so relative paths the runtime uses keep working:
//   build/runtime/dist/index.js, build/runtime/dist/mcp-bridge.js
//   build/mcp-servers/aero-tools/dist/index.js
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const repo = path.resolve(desktop, '..');
const out = path.join(desktop, 'build');

if (!fs.existsSync(path.join(repo, 'shared', 'dist', 'index.js'))) {
  console.error('Build the shared package first: npm run build -w shared (from the repo root)');
  process.exit(1);
}

fs.rmSync(out, { recursive: true, force: true });

// CommonJS dependencies (express, etc.) call require() for Node built-ins; give the ESM bundle one.
const banner = { js: "import { createRequire as __aeroCreateRequire } from 'node:module'; const require = __aeroCreateRequire(import.meta.url);" };
const common = { bundle: true, platform: 'node', format: 'esm', target: 'node20', banner, logLevel: 'warning', legalComments: 'none' };

await build({
  ...common,
  entryPoints: {
    index: path.join(repo, 'local-runtime', 'src', 'index.ts'),
    'mcp-bridge': path.join(repo, 'local-runtime', 'src', 'mcp-bridge.ts'),
  },
  outdir: path.join(out, 'runtime', 'dist'),
});
fs.writeFileSync(path.join(out, 'runtime', 'package.json'), JSON.stringify({ name: 'aero-runtime', private: true, type: 'module' }, null, 2));

await build({
  ...common,
  entryPoints: { index: path.join(repo, 'mcp-servers', 'aero-tools', 'src', 'index.ts') },
  outdir: path.join(out, 'mcp-servers', 'aero-tools', 'dist'),
});
fs.writeFileSync(path.join(out, 'mcp-servers', 'aero-tools', 'package.json'), JSON.stringify({ name: 'aero-tools', private: true, type: 'module' }, null, 2));

fs.mkdirSync(path.join(desktop, 'assets'), { recursive: true });
fs.copyFileSync(path.join(repo, 'frontend', 'public', 'logo.png'), path.join(desktop, 'assets', 'icon.png'));

console.log('bundled runtime, MCP bridge and aero-tools into', path.relative(repo, out));
