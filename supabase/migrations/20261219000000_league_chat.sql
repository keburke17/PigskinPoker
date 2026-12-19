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
--  ADDITIVE. No existing table, column or row is touched. It also replaces OQ-48's two
--  safety-net functions so a saved copy carries chat_messages - see the end of this file.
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


-- ------------------------------------------------------------- safety net --
-- OQ-48's saved copies (20261218000000_league_snapshots.sql) must cover every table that
-- holds a league's rows, and its own test fails on any that is missing. chat_messages goes
-- with its league (ON DELETE CASCADE), so it is copied and put back - after teams and
-- players, which it points at. chat_reports keeps its rows when a league goes (league_id
-- ON DELETE SET NULL), like feedback, so it is listed as kept. Both functions are
-- otherwise exactly as that migration left them.

create or replace function pp_snapshot_league(p_league uuid, p_reason text, p_note text default null, p_about timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  lg       leagues%rowtype;
  seasons_ids uuid[];
  period_ids  uuid[];
  listed   text[] := array[
    'leagues', 'teams', 'players', 'seasons', 'team_totals', 'periods', 'roster_slots',
    'stat_lines', 'schemes', 'period_results', 'events', 'weekly_recaps', 'league_members',
    'invites', 'notifications', 'player_week_lines', 'player_injuries', 'player_news',
    'league_alerts', 'admin_actions', 'stat_corrections', 'chat_messages'];
  -- Tables that point at a league but are deliberately NOT part of its copy: they keep
  -- their rows when the league goes (ON DELETE SET NULL).
  kept     text[] := array['feedback', 'season_finishes', 'league_snapshots', 'chat_reports'];
  unlisted jsonb;
  out_id   uuid;
begin
  select * into lg from leagues where id = p_league;
  if not found then return null; end if;
  select coalesce(array_agg(id), '{}') into seasons_ids from seasons where league_id = p_league;
  select coalesce(array_agg(id), '{}') into period_ids from periods where season_id = any(seasons_ids);

  -- Every public table with a foreign key to one of the league's own tables.
  select coalesce(jsonb_agg(distinct c.conrelid::regclass::text), '[]'::jsonb) into unlisted
  from pg_constraint c
  where c.contype = 'f'
    and c.connamespace = 'public'::regnamespace
    and c.confrelid in ('leagues'::regclass, 'seasons'::regclass, 'teams'::regclass, 'periods'::regclass, 'players'::regclass)
    and not (c.conrelid::regclass::text = any(listed || kept));

  insert into league_snapshots (league_id, league_name, mode, reason, note, about_at, data)
  values (p_league, lg.name, lg.mode, p_reason, p_note, p_about, jsonb_build_object(
    'leagues',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from leagues t where t.id = p_league),
    'teams',             (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from teams t where t.league_id = p_league),
    'players',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from players t where t.league_id = p_league),
    'seasons',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from seasons t where t.league_id = p_league),
    'team_totals',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from team_totals t where t.season_id = any(seasons_ids)),
    'periods',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from periods t where t.season_id = any(seasons_ids)),
    'roster_slots',      (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from roster_slots t where t.period_id = any(period_ids)),
    'stat_lines',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from stat_lines t where t.period_id = any(period_ids)),
    'schemes',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from schemes t where t.period_id = any(period_ids)),
    'period_results',    (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from period_results t where t.period_id = any(period_ids)),
    'events',            (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from events t where t.season_id = any(seasons_ids)),
    'weekly_recaps',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from weekly_recaps t where t.league_id = p_league),
    'league_members',    (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from league_members t where t.league_id = p_league),
    'invites',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from invites t where t.league_id = p_league),
    'notifications',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from notifications t where t.league_id = p_league),
    'player_week_lines', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from player_week_lines t where t.league_id = p_league),
    'player_injuries',   (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from player_injuries t where t.league_id = p_league),
    'player_news',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from player_news t where t.league_id = p_league),
    'league_alerts',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from league_alerts t where t.league_id = p_league),
    'admin_actions',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from admin_actions t where t.league_id = p_league),
    'stat_corrections',  (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from stat_corrections t where t.league_id = p_league),
    'chat_messages',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from chat_messages t where t.league_id = p_league),
    'unlisted',          unlisted
  ))
  returning id into out_id;
  return out_id;
end;
$$;

create or replace function pp_restore_league(p_snapshot uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  snap    league_snapshots%rowtype;
  d       jsonb;
  t       text;
  rows_in jsonb;
  order_of text[] := array[
    'leagues', 'teams', 'players', 'seasons', 'team_totals', 'periods', 'roster_slots',
    'stat_lines', 'schemes', 'period_results', 'events', 'weekly_recaps', 'league_members',
    'invites', 'notifications', 'player_week_lines', 'player_injuries', 'player_news',
    'league_alerts', 'admin_actions', 'stat_corrections', 'chat_messages'];
begin
  select * into snap from league_snapshots where id = p_snapshot for update;
  if not found then raise exception 'saved copy % is not there', p_snapshot; end if;
  d := snap.data;

  -- Still there: copy it as it is now, so this restore can be undone too, then clear it.
  if exists (select 1 from leagues where id = snap.league_id) then
    perform pp_snapshot_league(snap.league_id, 'restore', 'As it was just before a saved copy was put back');
    delete from leagues where id = snap.league_id;
  end if;

  foreach t in array order_of loop
    rows_in := d -> t;
    -- People: only accounts that still exist. A deleted account cannot be a member.
    if t in ('league_members', 'notifications') then
      select coalesce(jsonb_agg(r), '[]') into rows_in
      from jsonb_array_elements(coalesce(rows_in, '[]')) r
      where exists (select 1 from auth.users u where u.id = (r ->> 'user_id')::uuid);
    elsif t = 'chat_messages' then
      -- A message outlives its sender's account (user_id is ON DELETE SET NULL); do the same here.
      select coalesce(jsonb_agg(case
               when r ->> 'user_id' is not null
                and not exists (select 1 from auth.users u where u.id = (r ->> 'user_id')::uuid)
               then jsonb_set(r, '{user_id}', 'null') else r end), '[]') into rows_in
      from jsonb_array_elements(coalesce(rows_in, '[]')) r;
    elsif t = 'invites' then
      select coalesce(jsonb_agg(case
               when r ->> 'created_by' is not null
                and not exists (select 1 from auth.users u where u.id = (r ->> 'created_by')::uuid)
               then jsonb_set(r, '{created_by}', 'null') else r end), '[]') into rows_in
      from jsonb_array_elements(coalesce(rows_in, '[]')) r;
    end if;
    perform pp_restore_rows(t, rows_in);
  end loop;

  -- Trophies kept their rows when the league went; point them back at it.
  update season_finishes f set league_id = snap.league_id
  where f.league_id is null
    and f.team_id in (select (r ->> 'id')::uuid from jsonb_array_elements(coalesce(d -> 'teams', '[]')) r);

  update league_snapshots set restored_at = now() where id = p_snapshot;
  return snap.league_id;
end;
$$;

revoke all on function pp_snapshot_league(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function pp_restore_league(uuid) from public, anon, authenticated;
grant execute on function pp_snapshot_league(uuid, text, text, timestamptz) to service_role;
grant execute on function pp_restore_league(uuid) to service_role;
