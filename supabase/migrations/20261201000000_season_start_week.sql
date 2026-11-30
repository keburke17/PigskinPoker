-- ============================================================================
--  A season league's start week and team limit - and the clock deals its first week.
--
--  docs/PLAN-AUTOMATIC-LEAGUES.md step 8, OQ-41 section 3 (Scott, 2026-11-25 and
--  2026-11-30). The commissioner picks, at creation:
--
--    leagues.season_start_week  the NFL week the league's Week 1 is played in. The
--                               earliest is the next week whose Tuesday 6am deal is
--                               still ahead - a league made in the middle of week 3
--                               starts in week 4 at the soonest.
--    leagues.max_teams          how many teams the league takes, 2 to 12.
--
--  At that week's Tuesday 6am the clock deals Week 1 to whoever has joined, if that is
--  at least two teams; with fewer it moves the start back a week by itself. The
--  commissioner may move the start later until it is dealt. Once Week 1 is dealt nobody
--  else can join (already true - redeemInvite).
--
--  NULL MEANS THE OLD BEHAVIOUR, and that is what every existing league holds: a league
--  made before this migration has no start week, so the clock never deals its first week
--  and the commissioner does, exactly as before. Only leagues created from now on carry
--  one. A table and a Last Digit game never do (Last Digit has its own start_week).
--
--  Server-owned, like leagues.tz and the auto_* switches: absent from decompose.js, so a
--  league save cannot write it back.
-- ============================================================================

alter table leagues
  add column season_start_week int
    check (season_start_week is null or season_start_week between 1 and 18),
  add column max_teams int
    check (max_teams is null or max_teams between 2 and 12);

comment on column leagues.season_start_week is
  'Season leagues: the NFL week Week 1 is played in, picked at creation. The clock deals Week 1 at that week''s Tuesday 6am, or moves it back a week with fewer than 2 teams. NULL for leagues made before 2026-12-01: the commissioner deals Week 1.';
comment on column leagues.max_teams is
  'Season leagues: how many teams the league takes, 2-12, picked at creation. NULL means the old limit, 12.';
