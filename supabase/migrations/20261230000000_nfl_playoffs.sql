-- ============================================================================
--  Grab Bag - Playoffs (OQ-55, Scott 2026-12-30). A fourth kind of league, played on the
--  real NFL playoffs: Wild Card, Divisional, Conference, Championship. The rules are
--  src/engine/nflPlayoffs*.js.
--
--  WHAT IT ADDS:
--
--  1. leagues.mode 'playoffs'. Its size is leagues.max_teams, its format the season's own
--     playoff_advancement ([8,6,4,2,1]), and its rounds are periods of type 'playoff',
--     number 1 to 4, on NFL week 19 to 22 - columns that all exist already.
--  2. periods.playoff_deal - what the deal decided that the round needs again: whether
--     quarterbacks and tight ends came with their backups, and each player's spot ("WR2").
--     Kept, not worked out again, because a player's place on his depth chart can change
--     between Friday's deal and Saturday's schemes. Server-owned, like deal_seed.
--  3. schemes: type 'double', a Block and a Steal together. player_id is the Block;
--     steal_player_id the player given up; second_player_id the Championship's second
--     choice. NOT granted to the browser roles - a manager reads his own through the
--     myScheme route, and what a scheme did is periods.scheme_moves.
--  4. NFL weeks 19 to 22 allowed in the three tables that stopped at 18.
--
--  ADDITIVE. No existing row changes and no other game reads any of it. Without it every
--  other game plays as before and nobody can create a playoffs league. No new table, so
--  the safety net's copies (OQ-48) carry the new columns by themselves.
--  Kyle: `npm run db:push`.
-- ============================================================================

alter table leagues drop constraint leagues_mode_check;
alter table leagues
  add constraint leagues_mode_check check (mode in ('season', 'table', 'lastdigit', 'playoffs'));

alter table periods add column playoff_deal jsonb;
comment on column periods.playoff_deal is
  'OQ-55. Grab Bag - Playoffs only: { packages, spots: { legacy player id: "WR1" }, nflTeams }, fixed by the deal. Server-owned; absent from decompose.js.';

alter table schemes
  add column steal_player_id  uuid references players(id) on delete set null,
  add column second_player_id uuid references players(id) on delete set null;
comment on column schemes.steal_player_id is
  'OQ-55. Grab Bag - Playoffs only (type double): the player given up in the Steal. player_id is the Block.';
comment on column schemes.second_player_id is
  'OQ-55. The Championship only: the player given up if the first choice was blocked.';

-- The two checks the first migration wrote inline: the types, and "a scheme names a
-- position and a player". Found by what they say, so a differently numbered name cannot
-- leave the old one behind.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'schemes'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%noaction%'
  loop
    execute format('alter table schemes drop constraint %I', c.conname);
  end loop;
end $$;
alter table schemes
  add constraint schemes_type_check check (type in ('block', 'steal', 'redraw', 'noaction', 'double')),
  add constraint schemes_named_check check (
    type = 'noaction'
    or (type = 'double' and (player_id is not null or steal_player_id is not null))
    or (type <> 'double' and position is not null and player_id is not null)
  );

alter table player_week_lines drop constraint player_week_lines_nfl_week_check;
alter table player_week_lines add constraint player_week_lines_nfl_week_check check (nfl_week between 1 and 22);
alter table player_injuries drop constraint player_injuries_nfl_week_check;
alter table player_injuries add constraint player_injuries_nfl_week_check check (nfl_week between 1 and 22);
alter table stat_corrections drop constraint stat_corrections_nfl_week_check;
alter table stat_corrections add constraint stat_corrections_nfl_week_check check (nfl_week between 1 and 22);

-- The trophy case, and the previews' counter.
alter table season_finishes drop constraint season_finishes_game_check;
alter table season_finishes
  add constraint season_finishes_game_check check (game in ('season', 'table', 'lastdigit', 'playoffs'));
alter table preview_opens drop constraint preview_opens_game_check;
alter table preview_opens
  add constraint preview_opens_game_check check (game in ('season', 'table', 'lastdigit', 'playoffs'));
