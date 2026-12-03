-- Newer Supabase projects don't auto-grant table privileges to API roles.
-- Signed-in users get table access; Row Level Security still restricts every
-- row to its owner. The anon role gets nothing.
grant usage on schema public to authenticated;

grant select, insert, update, delete on
  public.profiles, public.user_preferences, public.projects, public.project_files,
  public.mcp_servers, public.mcp_tools, public.agents, public.conversations, public.messages,
  public.workflows, public.workflow_runs, public.workflow_run_steps, public.tasks,
  public.schedules, public.approvals, public.notifications
to authenticated;

-- Audit log is append-only.
grant select, insert on public.activity_log to authenticated;

grant usage, select on all sequences in schema public to authenticated;
