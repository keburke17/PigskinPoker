-- ============================================================================
--  Stat corrections until Thursday 3am (OQ-45, Scott 2026-12-11 to 2026-12-13;
--  step 7 of docs/PLAN-AUTOMATIC-LEAGUES.md).
--
--  The NFL corrects stats for a few days after the games. A week is scored on Tuesday
--  morning as before; from then until the first Thursday 3am in the league's time zone
--  the stats pull keeps reading that week, and a correction re-scores it - places,
--  standings points and the week win move if the order changes. Every correction is
--  recorded here and shown on League -> Stat Corrections, and the activity log says so.
--  After Thursday 3am the week is final for good.
--
--  Three things:
--
--  1. periods.corrections_close_at - when that week stops listening to corrections.
--     Stamped by finalize (server/operations.js applyFinalize). SERVER-OWNED, like
--     periods.kickoffs: absent from src/storage/decompose.js, so no blob write sends a
--     NULL over it. A week finalized before this migration has none, which reads as
--     closed - exactly right, those weeks are long settled.
--
--  2. stat_corrections - one row per corrected player per week: starters, bench and
--     free agents alike (Scott, 2026-12-13: "lets just have them all stat corrected if
--     it happens. just label it as FA"). Display only: NOTHING SCORES FROM THIS TABLE.
--     The score moves because the stat line moved; this row is the record of why.
--
--  3. apply_stat_corrections(payload) - writes one correction pass in ONE transaction:
--     the stat lines, the week's results, the season totals, the grey bench/FA lines,
--     these rows and the activity log lines. A pass that stops halfway would leave a
--     week whose results no longer add up from its stat lines (the OQ-17 half-write),
--     and the next pass would rightly refuse to touch it. All or nothing instead.
--     It also CLAIMS the league's current week, the same optimistic lock deal, process
--     schemes and finalize take (runLifecycle), so a correction and one of those cannot
--     both write the season totals from the same read.
--
--  ADDITIVE. No existing row is changed by the migration itself.
--  WITHOUT IT the app loads and plays exactly as before; the correction pass fails
--  quietly in the stats job's log and the Stat Corrections tab is empty.
-- ============================================================================

alter table periods
  add column corrections_close_at timestamptz;

comment on column periods.corrections_close_at is
  'OQ-45. When this finished week stops taking stat corrections - the first Thursday 3am (league time zone) after it was scored. Server-owned; NULL means closed.';

create table stat_corrections (
  id            uuid primary key,
  league_id     uuid not null references leagues(id) on delete cascade,
  season_id     uuid not null references seasons(id) on delete cascade,
  period_id     uuid not null references periods(id) on delete cascade,
  nfl_week      int  not null check (nfl_week between 1 and 18),
  player_id     uuid references players(id) on delete set null,
  -- Denormalized on purpose: this is a record of what was said at the time, and a
  -- player renamed or deleted later must not rewrite it.
  player_name   text not null,
  position      text not null,
  nfl_team      text,
  role          text not null check (role in ('starter','bench','fa')),
  team_id       uuid references teams(id) on delete set null,
  team_name     text,
  slot          text,
  -- [{ "stat": "Rush Yds", "before": 58, "after": 64 }, ...]
  changes       jsonb not null default '[]'::jsonb,
  points_before numeric not null,
  points_after  numeric not null,
  -- The sentence the tab shows under it: who moved, or "No places change."
  effect        text,
  created_at    timestamptz not null default now()
);
create index on stat_corrections (league_id, created_at desc);
create index on stat_corrections (period_id);

comment on table stat_corrections is
  'OQ-45. Every stat correction that landed on a finished week before its Thursday 3am close - starters, bench and free agents. Display only: nothing scores from this table.';

-- ---------------------------------------------------------------------- RLS --
-- Readable exactly where the league is. No write policy: only the stats job writes,
-- with the secret key, through the function below.
alter table stat_corrections enable row level security;

create policy read_stat_corrections on stat_corrections for select to anon, authenticated
  using (pp_can_read_league(league_id));

-- -------------------------------------------------------------------- GRANTS --
-- Hosted Supabase hands every new table GRANT ALL to the browser roles (see
-- 20260818020000_revoke_default_grants.sql). Take it back; give back only SELECT.
-- scripts/verify-grants.mjs lists this table under READABLE, which is what checks it.
revoke all privileges on stat_corrections from anon, authenticated;
grant select on stat_corrections to anon, authenticated;
grant all privileges on stat_corrections to service_role;

-- ----------------------------------------------------------------- FUNCTION --
-- payload:
--   claim        { period_id, version }   the league's CURRENT week, as read
--   stat_lines   [{ id, pass_yards .. rec_tds, coach_result, feed_* mirrors, feed_updated_at }]
--   results      [{ id, rank, raw_score, standings_points, coach_result, tds, yards, best_player }]
--   totals       [{ id, standings_points, week_wins, coach_wins, total_tds, total_yards, best_player }]
--   week_lines   player_week_lines rows (upserted)
--   corrections  stat_corrections rows (ids minted by the caller)
--   events       [{ season_id, period_id, type, text }]
--
-- SECURITY DEFINER with a pinned search_path, and callable by the server's secret role
-- only - the same pattern as copy_player_pool_into.
create or replace function apply_stat_corrections(payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  update periods
     set version = version + 1
   where id = (payload->'claim'->>'period_id')::uuid
     and version = (payload->'claim'->>'version')::int;
  if not found then
    raise exception 'stale: the league moved on since the correction was read'
      using errcode = 'P0001';
  end if;

  -- Whole rows, as the stats pull plans them (server/stats.js planStatsPull): a line that
  -- was there is updated, and a starter the feed had nothing for on Tuesday gets his
  -- first one. A line a site admin set by hand ('manual') is never overwritten.
  insert into stat_lines
    select * from jsonb_populate_recordset(null::stat_lines, coalesce(payload->'stat_lines', '[]'::jsonb))
  on conflict (id) do update set
    player_id         = excluded.player_id,
    pass_yards        = excluded.pass_yards,
    pass_tds          = excluded.pass_tds,
    rush_yards        = excluded.rush_yards,
    rush_tds          = excluded.rush_tds,
    rec_yards         = excluded.rec_yards,
    rec_tds           = excluded.rec_tds,
    coach_result      = excluded.coach_result,
    feed_pass_yards   = excluded.feed_pass_yards,
    feed_pass_tds     = excluded.feed_pass_tds,
    feed_rush_yards   = excluded.feed_rush_yards,
    feed_rush_tds     = excluded.feed_rush_tds,
    feed_rec_yards    = excluded.feed_rec_yards,
    feed_rec_tds      = excluded.feed_rec_tds,
    feed_coach_result = excluded.feed_coach_result,
    feed_provider     = excluded.feed_provider,
    feed_updated_at   = excluded.feed_updated_at,
    version           = stat_lines.version + 1,
    updated_at        = excluded.updated_at
  where stat_lines.source = 'feed';

  for r in select * from jsonb_array_elements(coalesce(payload->'results', '[]'::jsonb)) loop
    update period_results set
      rank             = (r->>'rank')::int,
      raw_score        = (r->>'raw_score')::numeric,
      standings_points = (r->>'standings_points')::int,
      coach_result     = r->>'coach_result',
      tds              = (r->>'tds')::int,
      yards            = (r->>'yards')::int,
      best_player      = r->'best_player'
    where id = (r->>'id')::uuid;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(payload->'totals', '[]'::jsonb)) loop
    update team_totals set
      standings_points = (r->>'standings_points')::int,
      week_wins        = (r->>'week_wins')::int,
      coach_wins       = (r->>'coach_wins')::int,
      total_tds        = (r->>'total_tds')::int,
      total_yards      = (r->>'total_yards')::int,
      best_player      = r->'best_player',
      version          = version + 1
    where id = (r->>'id')::uuid;
  end loop;

  insert into player_week_lines
    select * from jsonb_populate_recordset(null::player_week_lines, coalesce(payload->'week_lines', '[]'::jsonb))
  on conflict (season_id, nfl_week, player_id) do update set
    pass_yards    = excluded.pass_yards,
    pass_tds      = excluded.pass_tds,
    rush_yards    = excluded.rush_yards,
    rush_tds      = excluded.rush_tds,
    rec_yards     = excluded.rec_yards,
    rec_tds       = excluded.rec_tds,
    coach_result  = excluded.coach_result,
    feed_provider = excluded.feed_provider,
    updated_at    = excluded.updated_at;

  insert into stat_corrections
    select * from jsonb_populate_recordset(null::stat_corrections, coalesce(payload->'corrections', '[]'::jsonb));

  -- The activity log is sorted by created_at, and every line of one transaction has the
  -- same now(): a millisecond apart, in the order given, keeps the summary line where
  -- the planner put it rather than wherever the ids happen to fall.
  insert into events (season_id, period_id, type, text, created_at)
    select (e->>'season_id')::uuid, (e->>'period_id')::uuid, e->>'type', e->>'text',
           now() + (n * interval '1 millisecond')
      from jsonb_array_elements(coalesce(payload->'events', '[]'::jsonb)) with ordinality as x(e, n);
end;
$$;

revoke all on function apply_stat_corrections(jsonb) from public, anon, authenticated;
grant execute on function apply_stat_corrections(jsonb) to service_role;
