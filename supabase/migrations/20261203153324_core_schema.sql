-- AERO AUTO core schema
-- Every user-owned table carries user_id (defaults to auth.uid()) and is protected by RLS.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- profiles & preferences
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  theme text not null default 'dark' check (theme in ('dark','light','system')),
  default_model text not null default 'claude-opus-5-5',
  runtime_url text not null default 'http://127.0.0.1:4317',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)));
  insert into public.user_preferences (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  instructions text not null default '',
  local_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  name text not null,
  folder text not null default '/',
  storage_path text not null,
  size_bytes bigint not null default 0,
  mime_type text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- MCP
-- ---------------------------------------------------------------------------
create table public.mcp_servers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  description text not null default '',
  transport text not null check (transport in ('stdio','http')),
  command text,
  args text[] not null default '{}',
  -- env values may reference runtime env vars as ${NAME}; raw secrets should not be stored here
  env jsonb not null default '{}'::jsonb,
  url text,
  cwd text,
  enabled boolean not null default true,
  auto_connect boolean not null default false,
  is_custom boolean not null default false,
  status text not null default 'disconnected'
    check (status in ('disconnected','connecting','connected','error')),
  last_error text,
  last_connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mcp_transport_fields check (
    (transport = 'stdio' and command is not null) or (transport = 'http' and url is not null)
  )
);

create table public.mcp_tools (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  server_id uuid not null references public.mcp_servers(id) on delete cascade,
  name text not null,
  description text not null default '',
  input_schema jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  requires_approval boolean not null default true,
  discovered_at timestamptz not null default now(),
  unique (server_id, name)
);

-- ---------------------------------------------------------------------------
-- agents
-- ---------------------------------------------------------------------------
create table public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '',
  icon text not null default 'bot',
  role text not null default '',
  system_prompt text not null default '',
  model text not null default 'claude-opus-5-5',
  effort text not null default 'medium' check (effort in ('low','medium','high','xhigh','max')),
  mcp_server_ids uuid[] not null default '{}',
  allowed_tools text[] not null default '{}',
  project_ids uuid[] not null default '{}',
  can_delegate_to uuid[] not null default '{}',
  permissions jsonb not null default '{"file_read":false,"file_write":false,"terminal":false,"auto_approve_reads":false}'::jsonb,
  max_turns int not null default 12 check (max_turns between 1 and 100),
  max_output_tokens int not null default 16000 check (max_output_tokens between 256 and 128000),
  daily_token_limit int,
  status text not null default 'idle' check (status in ('idle','running','paused','error','disabled')),
  template text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- conversations
-- ---------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  model text not null default 'claude-opus-5-5',
  agent_id uuid references public.agents(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  -- Anthropic content blocks, stored verbatim so history can be replayed
  content jsonb not null,
  text text not null default '',
  model text,
  input_tokens int,
  output_tokens int,
  stop_reason text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- workflows
-- ---------------------------------------------------------------------------
create table public.workflows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  name text not null check (char_length(name) between 1 and 120),
  description text not null default '',
  definition jsonb not null default '{"nodes":[],"edges":[]}'::jsonb,
  enabled boolean not null default true,
  webhook_secret text not null default encode(gen_random_bytes(18), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.workflow_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued','running','paused','waiting_approval','completed','failed','cancelled','interrupted')),
  trigger text not null default 'manual',
  input jsonb not null default '{}'::jsonb,
  output jsonb,
  error text,
  definition_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create table public.workflow_run_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  run_id uuid not null references public.workflow_runs(id) on delete cascade,
  node_id text not null,
  node_type text not null,
  status text not null default 'pending'
    check (status in ('pending','running','waiting_approval','completed','failed','skipped','cancelled')),
  attempt int not null default 0,
  input jsonb,
  output jsonb,
  error text,
  logs jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  unique (run_id, node_id)
);

-- ---------------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  description text not null default '',
  kind text not null default 'agent' check (kind in ('agent','workflow','terminal','chat','delegation')),
  agent_id uuid references public.agents(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  workflow_run_id uuid references public.workflow_runs(id) on delete set null,
  parent_task_id uuid references public.tasks(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending','running','waiting_approval','completed','failed','cancelled')),
  input jsonb not null default '{}'::jsonb,
  result jsonb,
  error text,
  progress jsonb not null default '[]'::jsonb,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

-- ---------------------------------------------------------------------------
-- scheduler
-- ---------------------------------------------------------------------------
create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('once','cron','interval')),
  cron text,
  run_at timestamptz,
  interval_seconds int check (interval_seconds is null or interval_seconds >= 60),
  timezone text not null default 'UTC',
  target_type text not null check (target_type in ('workflow','agent')),
  target_id uuid not null,
  payload jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  next_run_at timestamptz,
  last_run_at timestamptz,
  last_status text,
  last_error text,
  run_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint schedule_fields check (
    (kind = 'once' and run_at is not null) or
    (kind = 'cron' and cron is not null) or
    (kind = 'interval' and interval_seconds is not null)
  )
);

-- ---------------------------------------------------------------------------
-- approvals, activity (audit), notifications
-- ---------------------------------------------------------------------------
create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('tool_call','terminal','file_write','file_delete','workflow_node','delegation')),
  title text not null,
  detail jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired')),
  source_type text,
  source_id text,
  decided_at timestamptz,
  expires_at timestamptz not null default now() + interval '30 minutes',
  created_at timestamptz not null default now()
);

create table public.activity_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category text not null check (category in ('agent','workflow','mcp','system','approval','connection','terminal','file','auth','task','chat','schedule')),
  event text not null,
  level text not null default 'info' check (level in ('debug','info','warn','error')),
  message text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  level text not null default 'info' check (level in ('info','success','warn','error')),
  link text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create trigger trg_profiles_updated before update on public.profiles for each row execute function public.set_updated_at();
create trigger trg_prefs_updated before update on public.user_preferences for each row execute function public.set_updated_at();
create trigger trg_projects_updated before update on public.projects for each row execute function public.set_updated_at();
create trigger trg_mcp_servers_updated before update on public.mcp_servers for each row execute function public.set_updated_at();
create trigger trg_agents_updated before update on public.agents for each row execute function public.set_updated_at();
create trigger trg_conversations_updated before update on public.conversations for each row execute function public.set_updated_at();
create trigger trg_workflows_updated before update on public.workflows for each row execute function public.set_updated_at();
create trigger trg_schedules_updated before update on public.schedules for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- indexes (user_id + FKs)
-- ---------------------------------------------------------------------------
create index on public.projects (user_id);
create index on public.project_files (user_id);
create index on public.project_files (project_id);
create index on public.mcp_servers (user_id);
create index on public.mcp_tools (user_id);
create index on public.agents (user_id);
create index on public.conversations (user_id, updated_at desc);
create index on public.conversations (agent_id);
create index on public.conversations (project_id);
create index on public.messages (conversation_id, created_at);
create index on public.messages (user_id);
create index on public.workflows (user_id);
create index on public.workflows (project_id);
create index on public.workflow_runs (user_id, created_at desc);
create index on public.workflow_runs (workflow_id);
create index on public.workflow_run_steps (user_id);
create index on public.tasks (user_id, created_at desc);
create index on public.tasks (agent_id);
create index on public.tasks (project_id);
create index on public.tasks (conversation_id);
create index on public.tasks (workflow_run_id);
create index on public.tasks (parent_task_id);
create index on public.schedules (user_id);
create index on public.schedules (enabled, next_run_at);
create index on public.approvals (user_id, status);
create index on public.activity_log (user_id, created_at desc);
create index on public.notifications (user_id, read);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
create policy "own profile read" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "own profile update" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

do $$
declare t text;
begin
  foreach t in array array[
    'user_preferences','projects','project_files','mcp_servers','mcp_tools','agents',
    'conversations','messages','workflows','workflow_runs','workflow_run_steps','tasks',
    'schedules','approvals','notifications'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "owner select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "owner insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "owner update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "owner delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Audit log is append-only for users: no update/delete policies.
alter table public.activity_log enable row level security;
create policy "owner select" on public.activity_log for select to authenticated using ((select auth.uid()) = user_id);
create policy "owner insert" on public.activity_log for insert to authenticated with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table
  public.tasks, public.workflow_runs, public.workflow_run_steps, public.approvals,
  public.activity_log, public.notifications, public.agents, public.mcp_servers;

-- ---------------------------------------------------------------------------
-- Storage: private bucket, objects stored under <user_id>/...
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files', 'project-files', false, 52428800)
on conflict (id) do nothing;

create policy "project-files owner read" on storage.objects for select to authenticated
  using (bucket_id = 'project-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "project-files owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "project-files owner update" on storage.objects for update to authenticated
  using (bucket_id = 'project-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "project-files owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'project-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
