-- ============================================================================
--  Renewing a league for next season, and the trophy case (OQ-48, Scott 2026-12-17).
--
--  Every league closes two weeks after the Super Bowl. At the close each team's finish is
--  written down for good - here, in season_finishes - and the league shows "thanks for
--  playing" with its top 3. From June 1 the commissioner can renew it: the old season and
--  everything in it (weeks, rosters, stats, standings, activity) is deleted, and a fresh
--  season starts pre-deal with the same teams and settings. Nothing of the old season
--  survives in the league except its finishes, which is what Scott asked for ("fresh
--  schedule, fresh standings and leaderboard").
--
--  1. season_finishes - one row per team (per manager) per finished season. It belongs to
--     the PERSON, not the league: it outlives the league being deleted or renewed and the
--     team being removed ("deleting a league or removing a team does not remove their
--     trophies"), which is why league_id is ON DELETE SET NULL and team_id has no foreign
--     key at all, and why the league's and team's names are copied onto the row.
--     SERVER-ONLY: read through routes that show "First L." and never an email.
--
--  2. Three server-owned columns on seasons, absent from decompose.js like scoring_next:
--       closed_at        - when the close wrote this season's finishes. Set once.
--       renewed_at       - when this season was made by renewing the one before.
--       renewal_notices  - which renewal emails the commissioner has been sent this
--                          off-season: {"renew_open": "<iso>", ...}. The send log.
--
--  3. pp_renew_league - the one step that swaps the old season for the new, in ONE
--     transaction, so a league is never left with no season or with two.
--
--  ADDITIVE until used. Without it the app plays as before; the close, renewal and the
--  trophy case fail with "column does not exist" and do nothing. Kyle: `npm run db:push`,
--  which also runs verify:grants (season_finishes is in SECRETS).
-- ============================================================================

create table season_finishes (
  id           uuid primary key default gen_random_uuid(),
  league_id    uuid references leagues(id) on delete set null,
  league_name  text not null,
  game         text not null check (game in ('season', 'table', 'lastdigit')),
  season_year  int  not null,
  -- The team, by id, with no foreign key: a team removed in the next pre-season must not
  -- take its trophies with it.
  team_id      uuid,
  team_name    text not null,
  -- Whose trophy. Null for a team nobody held at the close - its row still counts for
  -- the league's Past Champions. Cascade: a deleted account has no trophy case.
  user_id      uuid references auth.users(id) on delete cascade,
  -- "First L." at the close, for Past Champions. Never an email or a whole last name.
  owner_name   text check (owner_name is null or char_length(owner_name) <= 40),
  place        int  not null check (place >= 1),
  team_count   int  not null check (team_count >= 1),
  champion     boolean not null default false,
  -- Per game: { seasonPlace, standingsPoints } | { weeksWon, weeksPlayed } | { points, nflTeam }
  detail       jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  -- The close may run again (a retried hour); it must not write a second trophy.
  unique nulls not distinct (league_id, season_year, team_id, user_id)
);

create index season_finishes_user on season_finishes (user_id, season_year desc);
create index season_finishes_league on season_finishes (league_id, season_year desc);

comment on table season_finishes is
  'OQ-48. Each team''s finish in a closed season - the trophy case and Past Champions. Outlives the league and the team. Server-only.';

alter table season_finishes enable row level security;
revoke all privileges on season_finishes from anon, authenticated;
grant all privileges on season_finishes to service_role;

alter table seasons
  add column closed_at       timestamptz,
  add column renewed_at      timestamptz,
  add column renewal_notices jsonb not null default '{}'::jsonb;

comment on column seasons.closed_at is
  'OQ-48. When the off-season close wrote this season''s finishes (two weeks after the Super Bowl). Server-owned; absent from decompose.js.';
comment on column seasons.renewed_at is
  'OQ-48. When this season was started by renewing the one before. Server-owned; absent from decompose.js.';
comment on column seasons.renewal_notices is
  'OQ-48. The renewal emails sent to the commissioner this off-season, kind -> when. Server-owned.';

-- --------------------------------------------------------- pp_renew_league --
-- Delete the old season (everything hanging off it goes by cascade) and insert the new
-- season - a whole row, copied from the old one by the server - and its first week, all or nothing. Refuses when the old season is already gone,
-- so two presses of Renew make one new season, not an error halfway through.
create or replace function public.pp_renew_league(old_season uuid, new_season jsonb, first_period jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  made uuid;
begin
  delete from seasons where id = old_season;
  if not found then
    raise exception 'pp_renew_league: season % is not there any more', old_season using errcode = 'P0002';
  end if;
  insert into seasons select * from jsonb_populate_record(null::seasons, new_season) returning id into made;
  -- The first week by name, so every other column takes its default.
  insert into periods (season_id, type, number, phase, roster_locked, participant_team_ids, nfl_week)
  values (
    made,
    'week',
    (first_period->>'number')::int,
    'pre-deal',
    false,
    coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(first_period->'participant_team_ids') x), '{}'),
    (first_period->>'nfl_week')::int
  );
  return made;
end;
$$;

revoke all on function public.pp_renew_league(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.pp_renew_league(uuid, jsonb, jsonb) to service_role;
