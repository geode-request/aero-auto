# Aero Auto

An AI operating system and automation platform: Claude-powered agents (use your Claude plan over MCP — no API key needed), a visual workflow engine, schedules, MCP tool integration, local files and a controlled terminal — with approvals, an audit log and an emergency stop on every action that touches your machine.

```
┌────────────────────────┐   Supabase JS (publishable key, RLS)   ┌───────────────────────────┐
│  frontend/ (browser)   │ ─────────────────────────────────────▶ │ Supabase                  │
│  React · Vite · Flow   │ ◀──── Realtime (tasks, runs, logs) ──── │ Postgres · Auth · Storage │
└──────────┬─────────────┘                                         │ Realtime · Edge Functions │
           │ HTTP/SSE on 127.0.0.1 + pairing token + user JWT     └─────────────▲─────────────┘
┌──────────▼─────────────────────────────────────────┐                         │ as the paired user (RLS)
│  local-runtime/ (Node · Express, this computer)    │ ────────────────────────┘
│  Claude API · Claude Code CLI · MCP clients        │
│  workflow engine · scheduler · files · terminal    │ ──▶ MCP servers (stdio / Streamable HTTP)
└────────────────────────────────────────────────────┘
```

| Package | What it is |
|---|---|
| `frontend/` | React 19 + TypeScript + Vite + Tailwind v4 + Radix/shadcn-style UI + Lucide + React Flow |
| `local-runtime/` | Node/TypeScript backend: Claude streaming + tool loop, agent orchestration, MCP client, workflow engine, scheduler, files, terminal |
| `shared/` | Types, model list, node specs and the pure workflow-engine helpers (tested) |
| `mcp-servers/aero-tools/` | Example custom MCP server built with the official SDK (read-only utility tools) |
| `mcp-servers/custom/` | Where servers you create in **MCP Hub → Create server** are generated (git-ignored) |
| `supabase/migrations/` | Schema, RLS, Realtime publication, Storage bucket |
| `supabase/functions/workflow-webhook/` | Edge Function that turns a signed webhook into a queued workflow run |
| `tests/` | Vitest unit tests (engine, path guard, command classifier) |

## Why a local runtime?

A browser cannot start processes, read your disk or run MCP stdio servers. Everything that needs your computer runs in `local-runtime`, which:

- listens on **127.0.0.1 only** and rejects non-loopback `Host` headers (DNS-rebinding guard) and unknown CORS origins;
- requires a **pairing token** (`local-runtime/.aero/runtime-token`) *and* a valid Supabase user JWT on every request;
- acts as **your own user** in Supabase (its own session, created when you pair it with your password), so Row Level Security applies — no service-role key exists anywhere in the app;
- confines file, terminal and MCP-stdio working directories to `AERO_WORKSPACE_ROOTS`;
- holds `ANTHROPIC_API_KEY` and MCP credentials; they never reach the browser or the database.

## Apps (easiest)

- **Windows:** download `Aero-Auto-Setup.exe` from the [latest release](https://github.com/geode-request/aero-auto/releases/latest), run it and sign in. The app runs the local runtime for you (no Node.js, `.env` or pairing token), starts with Windows, lives in the tray and has phone remote control on. Source: [`desktop/`](desktop).
- **Android:** download `Aero-Auto.apk` from the same release. It opens the Aero site in an app. Source: [`android-app/`](android-app).

Both are built by [`.github/workflows/apps.yml`](.github/workflows/apps.yml) when a `v*` tag is pushed. The Windows app isn't code-signed yet, so SmartScreen shows a warning (More info → Run anyway). For Android updates to install over older versions, add a release keystore as the repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS`; without them each build is signed with a temporary debug key.

## Setup (from source)

Requirements: Node.js 20+ (22 recommended), a Supabase project, and Claude Desktop or Claude Code. Optional: an Anthropic API key, the Supabase CLI.

### 1. Install

```powershell
npm install
npm run build -w shared
npm run build -w mcp-servers/aero-tools
```

### 2. Supabase

The schema is already applied to project `tghfuhczreefkuoypkhp`. For a fresh project:

```powershell
npx supabase login
npx supabase link --project-ref <your-ref>
npx supabase db push
npx supabase functions deploy workflow-webhook --no-verify-jwt
```

`workflow-webhook` validates its own per-workflow secret, so JWT verification is off for it. In **Authentication → URL configuration** add `http://localhost:5173` to the redirect URLs (used by sign-up confirmation and password reset).

### 3. Environment

```powershell
Copy-Item local-runtime/.env.example local-runtime/.env
Copy-Item frontend/.env.example frontend/.env.local
```

Fill in the publishable key from **Project Settings → API Keys** in both files. `ANTHROPIC_API_KEY` is optional (see *Connect Claude* below). These files are git-ignored. Never put a service-role or secret key in either.

| Variable | File | Notes |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | runtime | publishable key only |
| `ANTHROPIC_API_KEY` | runtime | optional: enables the in-app chat, agent runs and AI nodes through the API |
| `AERO_WORKSPACE_ROOTS` | runtime | `;`-separated folders the runtime may touch. Default `local-runtime/.aero/workspace` |
| `AERO_PORT`, `AERO_ALLOWED_ORIGINS` | runtime | defaults `4317`, `http://localhost:5173,http://127.0.0.1:5173` |
| `AERO_CLAUDE_CODE_COMMAND` | runtime | default `claude` |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | frontend | |
| `VITE_RUNTIME_URL` | frontend | default `http://127.0.0.1:4317` |

### 4. Run

```powershell
npm run dev
```

Open http://localhost:5173, create an account and sign in. Then pair the runtime once: copy the token printed at runtime start-up (also in `local-runtime/.aero/runtime-token`) into **Settings → Local runtime**, enter your Aero password and click **Save & pair**. The runtime signs in once with its own session (stored in `local-runtime/.aero/session.json`, the password itself is not stored) and stays paired across restarts.

### 5. Connect Claude (no API key)

Aero Auto ships an MCP server, `local-runtime/dist/mcp-bridge.js`, so Claude Desktop or Claude Code (signed in with your Claude plan) can drive it:

```powershell
npm run build
```

Then open **Settings → Connect Claude** in the app: it shows the exact config for this computer.

- **Claude Desktop**: Settings → Developer → Edit Config, merge the shown `aero-auto` entry into `mcpServers`, restart Claude.
- **Claude Code**: run the shown `claude mcp add --scope user aero-auto -- …` command.

Claude then gets tools to list/create/run workflows, check runs, create schedules, read agents (and act as one), read/write workspace files, run commands and call your connected MCP tools. Writes, commands and gated MCP tools create an approval in the Aero app; the call returns a `job_id` and Claude follows it with `check_job` after you approve. Claude can't approve anything itself. The local runtime must be running and paired.

Without an API key, the in-app chat and **Run agent** buttons are unavailable, and AI workflow nodes run through the Claude Code CLI if it is installed and signed in (`npm i -g @anthropic-ai/claude-code`, then `claude`). Workflows without AI nodes work either way.

### 6. MCP servers

- **MCP Hub → Add bundled server** registers `mcp-servers/aero-tools` (stdio).
- Add any stdio server (`command` + `args`, e.g. `npx -y @modelcontextprotocol/server-filesystem <folder>`) or a remote **Streamable HTTP** URL with headers. Use `${VAR}` in env/header values to reference variables from `local-runtime/.env` so secrets stay out of the database.
- **Create server** generates a custom server from tool definitions into `mcp-servers/custom/<slug>`.
- Discovered tools are listed in **Connected Tools**. Tools that don't declare `readOnlyHint` require approval by default; you can change this per tool.

### 7. Claude Code mode

If `claude` is on your PATH, Command Center offers a **Claude Code** mode that runs `claude -p --output-format stream-json` inside a workspace root and streams its events. It uses Claude Code's own authentication.

## Use your phone as a remote

With `AERO_REMOTE_CONTROL=on` in `local-runtime/.env`, you can open the website on your phone (https://geode-request.github.io/aero-auto/), sign in with the same account, and send chat prompts or start workflows. Your PC runs them.

- Nothing on your PC listens on the network. The phone writes the request to Supabase as your user (Row Level Security applies). The runtime checks for new requests every 3 seconds and claims them. It also sends a heartbeat every 20 seconds so the phone can show whether your PC is online.
- If the PC is off, requests wait in a queue and run when the runtime starts again.
- Anything that writes files or runs commands still needs your approval. You can approve from the phone with the Approvals button.
- The terminal and file browser only work on the PC itself. They are never exposed remotely.
- Remote prompts use your API key if one is set. Otherwise they use Claude Code, which has to be signed in on the PC (run `claude` once).

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | runtime + frontend with reload |
| `npm run typecheck` | `tsc` in every workspace |
| `npm run lint` | ESLint (flat config) |
| `npm test` | Vitest |
| `npm run build` | builds all packages |

CI (`.github/workflows/ci.yml`) runs install, typecheck, lint, tests and build on every push to `main` and every pull request.

## Repository

Hosted at https://github.com/geode-request/aero-auto. Work happens on feature branches and lands in `main` through pull requests, where CI must pass.

```powershell
git clone https://github.com/geode-request/aero-auto.git
```

## Production deployment

- **Website (GitHub Pages)**: `.github/workflows/pages.yml` builds the frontend and publishes it to https://geode-request.github.io/aero-auto/ on every push to `main`. One-time setup: repo **Settings → Pages → Source: GitHub Actions**; in Supabase **Authentication → URL configuration** add that URL to the redirect URLs; and keep `https://geode-request.github.io` in `AERO_ALLOWED_ORIGINS` so the hosted site can reach your local runtime (Chrome may ask to allow access to devices on your local network).
- **Frontend elsewhere**: `npm run build -w frontend` produces static files in `frontend/dist` for any static host (Vercel, Netlify, Cloudflare Pages). Set the `VITE_*` variables there, and add the deployed origin to Supabase Auth redirect URLs.
- **Runtime**: it is deliberately a per-user process on the machine it controls. To use a hosted frontend with it, add that origin to `AERO_ALLOWED_ORIGINS`. Do not expose the runtime on a public interface; it is designed for loopback.
- **Database**: apply changes only through new files in `supabase/migrations` and `supabase db push`.

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/SECURITY.md](docs/SECURITY.md)
