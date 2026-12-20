-- OQ-51 (Scott, 2026-12-20): a commissioner chooses a Full Season league's standings
-- ladder when the league is made, and it is fixed from the first deal.
--
--  standard      N teams: the week's winner takes N, each place below one fewer, to 1.
--                What every league has played since OQ-13 (2026-09-08), and the default,
--                so every league that exists keeps exactly the ladder it is playing.
--  by_twos       the same doubled all the way down (2N, 2N-2 ... 2).
--  top3_bonus    standard plus +3 / +2 / +1 for the top three.
--  custom        the commissioner's own numbers, held in the existing
--                standings_points_override column (1st place first).
--
-- Server-owned, like scoring_next: decompose.js does not carry it, so no other write can
-- change it. The commissioner sets it through setStandingsLadder before the first deal;
-- after that only a site admin can (adminSetStandingsLadder). No new table, so no grants
-- to check; seasons' existing policies cover the column. Renewal copies the season row
-- whole, so a renewed league keeps its ladder; snapshots copy whole rows too.

alter table seasons
  add column if not exists standings_ladder text not null default 'standard'
    check (standings_ladder in ('standard', 'by_twos', 'top3_bonus', 'custom'));

comment on column seasons.standings_ladder is
  'OQ-51: standings points by place - standard (N..1), by_twos (2N..2), top3_bonus (N..1 plus 3/2/1 for the top three) or custom (standings_points_override). Fixed for commissioners from the first deal.';
