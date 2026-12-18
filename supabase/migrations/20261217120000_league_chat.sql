-- ============================================================================
--  League chat. OQ-49, Scott 2026-12-17.
--
--  Scott: Sleeper, ESPN and Yahoo all have league chat; he wanted one here, "clean to
--  prevent hate speech". Decided over five rounds of mockups the same day:
--
--    - one chat per league, members only, in all three games;
--    - "trash talk" moves - a short list of headlines a manager fires at another team or
--      @Everyone (three a day), plus four REVENGE moves that unlock when a player stolen
--      from you scores under 5;
--    - player chatter: the same messages, about one player, inside the league only;
--    - game moments (a week dealt, a steal, a player passing 20) shown in the feed. NOT
--      STORED: the browser works them out from the league it already has
--      (src/chat/moments.js), so there is no second copy to disagree with the first;
--    - a word list that stops slurs (src/chat/filter.js), a Report button that lands in
--      the admin console, and the commissioner's Delete. No AI, no private messages, no
--      site-wide chat, no email.
--
--  NOTHING IN THE GAME READS EITHER TABLE. Delete every row and no score, standing or
--  scheme moves.
--
--  1. chat_messages - READABLE BY MEMBERS ONLY, and only so Realtime can tell a member's
--     browser a message arrived (Realtime applies the select policy). The browser reads
--     the feed through the server (chatFeed), which adds names. Members only - NOT
--     pp_can_read_league, which also answers yes for a public league's visitors: a
--     league's chat is its members' business even when its standings are public.
--     Every write goes through server/chat.js with the secret key; the browser has no
--     write grant. A removed message keeps its row, with its words blanked, so the feed
--     can say "Message removed by the commish".
--
--  2. chat_reports - SERVER ONLY, like `feedback`: RLS on with no policy, every browser
--     grant revoked, and in SECRETS in scripts/verify-grants.mjs in this same change.
--     Keeps a copy of the words as reported, so a message removed afterwards can still be
--     read by the admins who have to judge it.
--
--  ADDITIVE. No existing table, column or row is touched.
-- ============================================================================

create table chat_messages (
  id              uuid primary key default gen_random_uuid(),
  league_id       uuid not null references leagues(id) on delete cascade,
  -- Kept when the account goes, so a conversation does not lose its middle.
  user_id         uuid references auth.users(id) on delete set null,
  -- The sender's team, when they have one. A commissioner with no team still talks.
  team_id         uuid references teams(id) on delete set null,
  -- 'text': a typed message. 'move': a trash-talk move (src/chat/moves.js).
  kind            text not null check (kind in ('text', 'move')),
  body            text check (body is null or char_length(body) between 1 and 500),
  move_id         text check (move_id is null or char_length(move_id) <= 40),
  -- Who a move is aimed at: one team, or everybody (target_all).
  target_team_id  uuid references teams(id) on delete set null,
  target_all      boolean not null default false,
  -- A move fired back at one aimed at you ("Return fire" - free).
  reply_to        uuid references chat_messages(id) on delete set null,
  -- Set for player chatter: the message is about this player, in this league.
  player_id       uuid references players(id) on delete cascade,
  -- A revenge move's facts, filled in by the server: the player, his points, the steal.
  extra           jsonb,
  created_at      timestamptz not null default now(),
  removed_at      timestamptz,
  removed_by      text check (removed_by is null or removed_by in ('commissioner', 'admin')),
  check (kind <> 'move' or move_id is not null),
  check (kind <> 'text' or body is not null or removed_at is not null)
);

create index chat_messages_feed on chat_messages (league_id, created_at desc) where player_id is null;
create index chat_messages_player on chat_messages (league_id, player_id, created_at desc) where player_id is not null;
create index chat_messages_sender on chat_messages (user_id, created_at desc);

comment on table chat_messages is
  'OQ-49. League chat and player chatter. Members read; server/chat.js writes. Display only: nothing in the game reads it.';

create table chat_reports (
  id           uuid primary key default gen_random_uuid(),
  message_id   uuid references chat_messages(id) on delete set null,
  league_id    uuid references leagues(id) on delete set null,
  reporter_id  uuid references auth.users(id) on delete set null,
  author_id    uuid references auth.users(id) on delete set null,
  -- The words as they stood when reported.
  body         text,
  created_at   timestamptz not null default now(),
  done_at      timestamptz,
  done_by      text,
  unique (message_id, reporter_id)
);
create index chat_reports_open on chat_reports (created_at desc) where done_at is null;

comment on table chat_reports is
  'OQ-49. Chat messages a member reported, for the admin console. Server-only.';

-- ---------------------------------------------------------------------- RLS --
create or replace function public.pp_is_league_member(l uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from league_members m where m.league_id = l and m.user_id = auth.uid());
$$;
revoke all on function public.pp_is_league_member(uuid) from public;
grant execute on function public.pp_is_league_member(uuid) to authenticated;

alter table chat_messages enable row level security;
create policy read_chat_messages on chat_messages for select to authenticated
  using (pp_is_league_member(league_id));

alter table chat_reports enable row level security;

-- -------------------------------------------------------------------- GRANTS --
-- Hosted Supabase hands every new table GRANT ALL to the browser roles (see
-- 20260818020000_revoke_default_grants.sql). Take it back.
revoke all privileges on chat_messages from anon, authenticated;
grant select on chat_messages to authenticated;
grant all privileges on chat_messages to service_role;

revoke all privileges on chat_reports from anon, authenticated;
grant all privileges on chat_reports to service_role;

-- ----------------------------------------------------------------- REALTIME --
-- So an open Chat tab hears a new message. Realtime applies the select policy above.
alter publication supabase_realtime add table chat_messages;
