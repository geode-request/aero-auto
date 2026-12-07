-- Claude Code sessions from the user's PC (Claude Desktop / CLI) mirrored into Aero.
alter table public.conversations
  add column if not exists source text not null default 'aero' check (source in ('aero','desktop'));
alter table public.messages add column if not exists external_id text;
alter table public.messages drop constraint if exists messages_conversation_external_key;
alter table public.messages add constraint messages_conversation_external_key unique (conversation_id, external_id);
create index if not exists conversations_claude_session_idx on public.conversations (claude_session_id);
