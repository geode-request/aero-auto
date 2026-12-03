# Aero Auto

An AI operating system and automation platform: Claude-powered agents, a visual workflow engine, schedules, MCP tool integration, local files and a controlled terminal — with approvals, an audit log and an emergency stop on every action that touches your machine.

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
- acts as **your own user** in Supabase (a refreshed session you hand it when pairing), so Row Level Security applies — no service-role key exists anywhere in the app;
- confines file, terminal and MCP-stdio working directories to `AERO_WORKSPACE_ROOTS`;
- holds `ANTHROPIC_API_KEY` and MCP credentials; they never reach the browser or the database.

## Setup

Requirements: Node.js 20+ (22 recommended), a Supabase project, an Anthropic API key. Optional: the Supabase CLI, the Claude Code CLI (`claude`).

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

Fill in the publishable key from **Project Settings → API Keys** in both files, and `ANTHROPIC_API_KEY` in `local-runtime/.env`. These files are git-ignored. Never put a service-role or secret key in either.

| Variable | File | Notes |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | runtime | publishable key only |
| `ANTHROPIC_API_KEY` | runtime | required for chat, agents and AI workflow nodes |
| `AERO_WORKSPACE_ROOTS` | runtime | `;`-separated folders the runtime may touch. Default `local-runtime/.aero/workspace` |
| `AERO_PORT`, `AERO_ALLOWED_ORIGINS` | runtime | defaults `4317`, `http://localhost:5173,http://127.0.0.1:5173` |
| `AERO_CLAUDE_CODE_COMMAND` | runtime | default `claude` |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | frontend | |
| `VITE_RUNTIME_URL` | frontend | default `http://127.0.0.1:4317` |

### 4. Run

```powershell
npm run dev
```

Open http://localhost:5173, create an account and sign in. Then pair the runtime once: copy the token printed at runtime start-up (also in `local-runtime/.aero/runtime-token`) into **Settings → Local runtime** and click **Save & pair**. The browser remembers it and re-pairs automatically after that.

### 5. MCP servers

- **MCP Hub → Add bundled server** registers `mcp-servers/aero-tools` (stdio).
- Add any stdio server (`command` + `args`, e.g. `npx -y @modelcontextprotocol/server-filesystem <folder>`) or a remote **Streamable HTTP** URL with headers. Use `${VAR}` in env/header values to reference variables from `local-runtime/.env` so secrets stay out of the database.
- **Create server** generates a custom server from tool definitions into `mcp-servers/custom/<slug>`.
- Discovered tools are listed in **Connected Tools**. Tools that don't declare `readOnlyHint` require approval by default; you can change this per tool.

### 6. Claude Code

If `claude` is on your PATH, Command Center offers a **Claude Code** mode that runs `claude -p --output-format stream-json` inside a workspace root and streams its events. It uses Claude Code's own authentication.

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | runtime + frontend with reload |
| `npm run typecheck` | `tsc` in every workspace |
| `npm run lint` | ESLint (flat config) |
| `npm test` | Vitest |
| `npm run build` | builds all packages |

CI (`.github/workflows/ci.yml`) runs install, typecheck, lint, tests and build on every push to `main` and every pull request.

## Publishing the repository to GitHub

The repository is initialised locally on branch `feat/initial-platform`; nothing has been pushed. To publish:

```powershell
gh repo create aero-auto --private --source . --remote origin
git push -u origin feat/initial-platform
gh pr create --base main --fill
```

(Without `gh`: create an empty repository on github.com, then `git remote add origin <url>` and push.) If `main` doesn't exist on the remote yet, push it first with `git push origin main`.

## Production deployment

- **Frontend**: `npm run build -w frontend` produces static files in `frontend/dist` for any static host (Vercel, Netlify, Cloudflare Pages). Set the `VITE_*` variables there, and add the deployed origin to Supabase Auth redirect URLs.
- **Runtime**: it is deliberately a per-user process on the machine it controls. To use a hosted frontend with it, add that origin to `AERO_ALLOWED_ORIGINS`. Do not expose the runtime on a public interface; it is designed for loopback.
- **Database**: apply changes only through new files in `supabase/migrations` and `supabase db push`.

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/SECURITY.md](docs/SECURITY.md)
