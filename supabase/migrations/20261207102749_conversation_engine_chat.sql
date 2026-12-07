-- 'chat' = normal Claude conversation (Claude API if a key is set on the PC, otherwise
-- Claude Code with no tools); 'claude_code' = full Claude Code session.
alter table public.conversations drop constraint if exists conversations_engine_check;
update public.conversations set engine = 'chat' where engine = 'api';
alter table public.conversations add constraint conversations_engine_check check (engine in ('claude_code','chat'));
