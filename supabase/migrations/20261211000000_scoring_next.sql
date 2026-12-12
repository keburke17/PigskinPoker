-- ============================================================================
--  A scoring change waits for the next deal (OQ-41 step #10, Scott 2026-11-26 and
--  2026-12-11: "from the next week dealt").
--
--  seasons.scoring_next - the scoring a commissioner saved while a week was being
--  played. NULL when nothing is waiting. The week in play keeps scoring_config to the
--  end; the next deal (applyDeal in server/operations.js - the clock's, an admin's,
--  the same step either way) copies scoring_next over scoring_config and clears it.
--  A change saved while no week is in play goes straight to scoring_config.
--
--  SERVER-OWNED, like periods.kickoffs: written only by setScoring and applyDeal, and
--  deliberately absent from src/storage/decompose.js, so no blob write can put NULL
--  over a change that is waiting.
--
--  A column on an existing table, readable as the rest of the season row already is.
--  No new table, so nothing for scripts/verify-grants.mjs.
--
--  WITHOUT IT the app still loads and deals as before; only a scoring save made
--  mid-week fails, with the database's own message.
-- ============================================================================

alter table seasons
  add column scoring_next jsonb;
