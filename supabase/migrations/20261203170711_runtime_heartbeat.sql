-- Lets the website (e.g. on a phone) see whether the paired PC runtime is online
-- and accepting remote requests. Written by the runtime as the user (RLS applies).
alter table public.user_preferences
  add column if not exists runtime_seen_at timestamptz,
  add column if not exists runtime_remote boolean not null default false;
