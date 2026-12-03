-- ============================================================================
--  Live in-game stats - a pilot on balldontlie (docs/LIVE-STATS-PILOT.md, OQ-42).
--
--  DISPLAY ONLY. Nothing here is ever scored: live numbers never reach stat_lines,
--  never reach finalize, and are replaced by the nflverse pull when it lands. The
--  Scoreboard and My Team overlay them onto BLANK slots of a throwaway copy of the
--  state, so a saved line always wins.
--
--  1. leagues.live_stats - the per-league opt-in, DEFAULT FALSE. Same family as
--     auto_pull_stats and notify_members: operational, server-owned, written only by
--     setLiveStats in server/operations.js and never carried in the app-state blob.
--
--  2. live_stat_snapshots - ONE ROW PER NFL WEEK, shared by every league, because the
--     NFL is the same for everybody and the provider's rate limit is per key, not per
--     league. Written by the minute job (netlify/functions/live-stats-scheduled.mjs),
--     read by the `liveStats` route, which turns it into one league's players. Keyed by
--     gsis, the id the rest of the app already matches stats on.
--
--  SERVER ONLY. RLS on with no policy, every browser grant revoked, and listed in
--  SECRETS in scripts/verify-grants.mjs in this same change - hosted Supabase grants
--  ALL to `anon` on every new table (20260818020000_revoke_default_grants.sql).
--
--  BACKING OUT. Remove BALLDONTLIE_API_KEY and the job writes nothing; the table sits
--  idle. Nothing reads it but the route, and no league's data depends on it, so a later
--  migration may drop both the table and the column without repairing anything.
-- ============================================================================

alter table leagues
  add column live_stats boolean not null default false;

comment on column leagues.live_stats is
  'Opt-in: show live, unofficial in-game numbers on the Scoreboard and My Team (OQ-42). '
  'Display only - never scored. Server-owned: written only by setLiveStats in '
  'server/operations.js, never carried in the app-state blob.';

create table live_stat_snapshots (
  season     integer not null,
  nfl_week   integer not null check (nfl_week between 1 and 22),
  -- When the provider was last read for this week.
  read_at    timestamptz not null default now(),
  -- NFL team name (as the pool spells it) -> { state, status, score, oppScore, opp, gameId }
  games      jsonb not null default '{}'::jsonb,
  -- gsis -> { passYards, passTds, rushYards, rushTds, recYards, recTds, team, gameId }
  lines      jsonb not null default '{}'::jsonb,
  -- The provider's players we could not place, for reading when a number is missing.
  unmatched  jsonb not null default '[]'::jsonb,
  primary key (season, nfl_week)
);

comment on table live_stat_snapshots is
  'Live, unofficial in-game numbers per NFL week from balldontlie, shared by every league (docs/LIVE-STATS-PILOT.md). Display only - never scored. Server-only.';

alter table live_stat_snapshots enable row level security;
revoke all privileges on live_stat_snapshots from anon, authenticated;
grant all privileges on live_stat_snapshots to service_role;
