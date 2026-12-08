-- ============================================================================
--  Injury NEWS on every pool player - balldontlie's ALL-STAR `player_injuries` list.
--  Kyle, 2026-12-07, for Scott.
--
--  WHY A SECOND SOURCE. The comparison run (kyle/balldontlie-compare, 2026-11-28 to
--  2026-12-05) showed the news list carrying a player's likely status days before the
--  NFL's official designation reaches nflverse - Malik Nabers was "Questionable" on the
--  news list on Wednesday afternoon, on the official report Friday evening, and in
--  nflverse's file Saturday morning - with a one-line note saying why ("considered likely
--  to play Sunday"). That is what a manager wants before the Thursday scheme deadline.
--
--  UNOFFICIAL, AND KEPT APART FROM THE REPORT ON PURPOSE. It is a news service's read,
--  not the NFL's designation, and the run caught it disagreeing with everybody (Matthew
--  Stafford "Questionable" with no other source saying so). So it is NOT in
--  player_injuries: the QUES / DOUBT / OUT pill, the practice days and the weekly recap
--  stay on the official report, and this is a separate line inside the notepad marked
--  unofficial.
--
--  DISPLAY ONLY, like player_injuries. Nothing deals, schemes, scores, locks or finalizes
--  from this table. Delete every row and no game rule moves.
--
--  ONE ROW PER PLAYER, NOT PER WEEK. The provider's list has no week: it is "what is
--  wrong with this player now". A player who drops off the list has his row deleted by
--  the next complete read - he is no longer on it.
--
--  PER LEAGUE, keyed on the league's own `players` row, for the reasons player_injuries
--  gives: the same read policy, no second identity space in the browser, and deleting a
--  league takes its rows with it.
--
--  WRITTEN ONLY BY THE INJURY PULL (server/operations.js), and only when
--  BALLDONTLIE_API_KEY is set. ADDITIVE: no existing table, column or row is touched.
-- ============================================================================

create table player_news (
  player_id   uuid not null primary key references players(id) on delete cascade,
  league_id   uuid not null references leagues(id) on delete cascade,

  -- The provider's own word - "Questionable", "Doubtful", "Out", "IR", ... - kept as
  -- given, because it is shown as theirs and never mapped onto the official pill.
  status      text,
  -- The news note, in the provider's words.
  comment     text,
  -- When the provider dated the item.
  reported_at timestamptz,

  feed_provider text not null default 'balldontlie',
  -- When the STATUS OR NOTE last changed, not when we last looked - the notepad's "new"
  -- dot reads it, as it reads player_injuries.updated_at.
  updated_at    timestamptz not null default now()
);
create index on player_news (league_id);

comment on table player_news is
  'Unofficial injury news (balldontlie ALL-STAR) for every pool player - status, a note and its date. DISPLAY ONLY: nothing deals, scores or locks from this table.';

-- ---------------------------------------------------------------------- RLS --
alter table player_news enable row level security;

create policy read_player_news on player_news for select to anon, authenticated
  using (pp_can_read_league(league_id));

-- -------------------------------------------------------------------- GRANTS --
-- See 20260818020000_revoke_default_grants.sql. scripts/verify-grants.mjs lists this
-- table under READABLE, which is what checks it after `npm run db:push`.
revoke all privileges on player_news from anon, authenticated;
grant select on player_news to anon, authenticated;
grant all privileges on player_news to service_role;
