# Security model

## Secrets

| Secret | Where it lives | Never in |
|---|---|---|
| Supabase publishable key | `frontend/.env.local`, `local-runtime/.env` | — (public by design; RLS protects data) |
| Supabase service-role key | only inside the `workflow-webhook` Edge Function (set by Supabase) | frontend, runtime, repository |
| `ANTHROPIC_API_KEY` | `local-runtime/.env` | browser, database, repository |
| MCP credentials | `local-runtime/.env`, referenced as `${VAR}` in server config | database (only the placeholder is stored) |
| Runtime pairing token | `local-runtime/.aero/runtime-token`, browser localStorage | repository |
| Runtime's Supabase session | `local-runtime/.aero/session.json` (its own refresh token; created by signing in once with your password, which is not stored) | browser, repository |
| MCP bridge token | `local-runtime/.aero/mcp-token` (read by the bridge process) | browser, repository |
| Webhook secrets | `workflows.webhook_secret` (RLS: owner only) | — |

`.env`, `.env.*` (except `.env.example`) and `local-runtime/.aero/` are git-ignored.

## Runtime exposure

- Binds to `127.0.0.1`; requests with a non-loopback `Host` header are rejected (stops DNS rebinding).
- CORS allows only configured origins.
- Every route except `/api/health` requires the pairing token **and** a Supabase access token for the paired user.
- `/bridge` (MCP bridge) needs its own token, refuses any request carrying a browser `Origin`, and works only while the runtime is paired. Approvals it triggers can only be decided in the app. Delete `.aero/mcp-token` and restart to revoke.
- There is no remote shell: the terminal endpoint is only reachable through the loopback-bound, authenticated API.
- Rate limits: 600 API requests/min per user and 30 chat turns/min; webhooks are capped at 30 runs/min per workflow.

Remote control (`AERO_REMOTE_CONTROL=on`) works without opening any ports. Other devices insert `tasks` rows (with `input.remote = true`) or `workflow_runs` rows (with `trigger = 'remote'`) into Supabase under RLS. The runtime polls for these rows using its own user session. Remote requests can only start chat turns and saved workflows; neither the terminal nor file browsing is reachable remotely. Approval gates apply unchanged. The feature is off by default.

## Containment

- All file paths go through `resolveSafe`: must be inside `AERO_WORKSPACE_ROOTS`, symlinks resolved so links can't escape.
- Terminal commands run with `cwd` inside a root, have a timeout, and are killed on cancel or emergency stop. Commands matching destructive patterns (delete, git push/reset, download-and-execute, publish, privilege changes, process kill, disk ops, move/rename) need an explicit approval; agents need approval for every command.
- MCP stdio servers start with `cwd` inside the runtime directory and only the env you configure. No server with unrestricted computer access is registered by default; the bundled `aero-tools` server is read-only.
- Agents only get tools you enable for them, can only see projects you assign, and have turn/token/daily limits. Delegation depth is capped at 3.

## Emergency stop

The red **Stop** control aborts every tracked operation (Claude streams, tool calls, workflow runs, terminal processes), cancels running tasks and refuses new operations until you resume.

## Reporting

Everything the runtime does is written to `activity_log` and visible in Activity Center.
