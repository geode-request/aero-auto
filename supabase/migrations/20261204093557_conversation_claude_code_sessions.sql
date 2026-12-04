-- Each conversation can run as a resumable Claude Code CLI session on the user's PC.
alter table public.conversations
  add column if not exists engine text not null default 'claude_code' check (engine in ('claude_code','api')),
  add column if not exists claude_session_id uuid,
  add column if not exists claude_cwd text;
alter table public.approvals drop constraint if exists approvals_kind_check;
alter table public.approvals add constraint approvals_kind_check
  check (kind in ('tool_call','terminal','file_write','file_delete','workflow_node','delegation','claude_code'));
