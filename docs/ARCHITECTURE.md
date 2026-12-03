# Architecture

## Components

**Frontend** (`frontend/`) talks to Supabase directly for all data (RLS-scoped to the signed-in user) and subscribes to Realtime for `tasks`, `workflow_runs`, `workflow_run_steps`, `approvals`, `activity_log`, `notifications`, `agents` and `mcp_servers`. It calls the local runtime only for things that need the machine or a secret: Claude, MCP, workflow execution, files and terminal. Streaming responses use Server-Sent Events over `fetch`.

**Local runtime** (`local-runtime/src`):

| Module | Responsibility |
|---|---|
| `server.ts` | Express routes, loopback/Host/CORS guard, pairing-token + JWT auth, rate limit |
| `session.ts` | The runtime's own Supabase session for the paired user (separate sign-in, refresh token in `.aero/session.json`) |
| `claude.ts` | Streaming Messages API tool loop (adaptive thinking, effort, server-side fallback), refusal handling |
| `tools.ts` | Tools exposed to Claude: MCP tools, workspace read/write/list, `run_command`, `delegate_to_agent` |
| `agents.ts` | Agent tasks: limits, permissions, pause/resume, delegation, restart recovery |
| `claudecode.ts` | Claude Code CLI integration (Command Center mode; AI-node fallback when no API key) |
| `bridge.ts` | `/bridge` API used by the MCP bridge (own token, paired user, approvals enforced) |
| `mcp-bridge.ts` | Stdio MCP server for Claude Desktop / Claude Code; forwards to `/bridge`, holds no credentials |
| `mcp.ts` | MCP clients (stdio, Streamable HTTP), tool discovery, calls, resources, logs |
| `custommcp.ts` | Generates custom MCP servers into `mcp-servers/custom/` |
| `workflows.ts` | Workflow engine (see below) |
| `scheduler.ts` | Once / cron / interval schedules |
| `workspace.ts` | Path guard (`resolveSafe`) for all file access |
| `terminal.ts` | Command classification and execution |
| `control.ts` | Cancellation registry, emergency stop, approvals, rate limits |
| `activity.ts` | Audit log and notifications |

## Task lifecycle

`pending → running → (waiting_approval ↔ running) → completed | failed | cancelled`. Every agent run, chat turn, delegation, workflow run and terminal command is a row in `tasks` (or `workflow_runs`), with progress, token usage and errors. On start-up the runtime marks tasks that were `running` when it stopped as failed-with-reason (agents) or resumes them (workflows).

## Workflow engine

- Definitions are React Flow graphs stored in `workflows.definition`; each run stores a `definition_snapshot` so edits don't affect running work.
- Order: Kahn topological sort (`shared/src/engine.ts`); cycles are rejected (use the Loop node to repeat).
- Branching: `logic.if` / `logic.condition` / `logic.switch` activate one output handle; nodes with no active incoming edge are skipped.
- Data: `{{input.x}}`, `{{previous}}`, `{{nodes.<id>.output.path}}` templates.
- Per node: retries with exponential backoff, timeout, cancellation through `AbortSignal`, logs in `workflow_run_steps`.
- Pause/resume/cancel per run; emergency stop aborts everything.
- Restart recovery: runs left `running`/`queued` are resumed, reusing completed steps.
- Triggers: manual, schedule (`schedules` table), webhook (Edge Function → queued run → runtime poller every 5 s), file created/modified (`fs.watch` inside workspace roots).

## Scheduler

Every 15 s the scheduler claims due schedules with an optimistic update on `next_run_at` (so two runtimes can't fire the same schedule), computes the next time (cron via `cron-parser`, interval, or disables a `once`), and starts the target agent or workflow. State lives in Postgres, so it survives restarts.

## Approvals

`requestApproval()` inserts an `approvals` row and polls it (1.5 s) until a human decides in the UI, it expires (30 min → rejected), or the operation is cancelled. Writes, deletes initiated by agents, sensitive terminal commands, and MCP tools without `readOnlyHint` (by default) all go through it. Nothing is auto-approved.

## Database

See `supabase/migrations/`. Every table has `user_id` defaulting to `auth.uid()`, RLS enabled, and owner-only policies using `(select auth.uid()) = user_id`. `activity_log` is append-only (no update/delete policies). Storage bucket `project-files` is private, with paths prefixed by the user id.

Changing the schema: add a new timestamped file in `supabase/migrations/` and run `npx supabase db push`. Don't edit applied migrations.
