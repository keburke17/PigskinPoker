/* Deciding what a read of the injury NEWS list writes (Kyle, 2026-12-07, for Scott).
 *
 * The news list is balldontlie's ALL-STAR `player_injuries`: for each player it has, a
 * status in the provider's words, a one-line note and the date of the item. It is the
 * early warning - in the comparison run it had a player's likely status days before the
 * NFL's official designation reached nflverse - and it is UNOFFICIAL: a news service's
 * read, which the same run caught disagreeing with everybody else. See the migration,
 * 20261207000000_player_news.sql.
 *
 * DISPLAY ONLY, and kept out of player_injuries so it cannot become the official pill,
 * the practice days or a line in the weekly recap. Nothing deals, schemes, scores, locks
 * or finalizes from it.
 *
 * MATCHING ON NAMES, for the reason server/liveStats.js gives: the provider has no gsis,
 * and a wrong match costs a wrong note on screen, never a score. A player who matches
 * nobody, or more than one, gets no news rather than a guess.
 *
 * ABSENCE MEANS OFF THE LIST. The list has no week; it is "what is wrong with this player
 * now", so a player who was on it and is not any more has his row deleted. That is only
 * safe from a COMPLETE read - the client refuses to return part of the list - and the
 * caller writes nothing at all when the read failed.
 */

import { buildIndex, matchRow } from "./liveStats.js";

export const NEWS_PROVIDER = "balldontlie";

/**
 * @param {Array}  players   the league's players rows
 * @param {Array}  feedRows  `balldontlie(...).injuries()`
 * @param {Array}  existing  the league's player_news rows
 * @param {string} at        when this read ran
 * @returns {{ upserts: Array, deletes: string[], report: { matched, changed, removed, unmatched } }}
 */
export function planNewsRows({ players, feedRows, existing, at, leagueId }) {
  const index = buildIndex(players);
  const idByGsis = new Map();
  for (const p of players) {
    const gsis = p.external_ids && p.external_ids.gsis;
    if (gsis && p.position !== "Coach") idByGsis.set(String(gsis), p.id);
  }

  /* One item per player. The list should not repeat a player, but if it does the newest
   * item is the one that stands. */
  const newest = new Map();
  let unmatched = 0;
  for (const row of feedRows || []) {
    const pl = row && row.player;
    if (!pl) continue;
    const { gsis, skill } = matchRow({ player: pl, team: pl.team }, index);
    if (!skill) continue;
    const playerId = gsis ? idByGsis.get(gsis) : null;
    if (!playerId) {
      unmatched += 1;
      continue;
    }
    const prior = newest.get(playerId);
    if (!prior || String(row.date || "") > String(prior.date || "")) newest.set(playerId, row);
  }

  const before = new Map((existing || []).map((e) => [e.player_id, e]));
  const upserts = [];
  let changed = 0;
  for (const [playerId, row] of newest) {
    const prior = before.get(playerId) || null;
    const next = {
      player_id: playerId,
      league_id: leagueId,
      status: clean(row.status),
      comment: clean(row.comment),
      reported_at: validDate(row.date),
      feed_provider: NEWS_PROVIDER,
    };
    /* Only what a manager can see moves the "new" dot - see server/injuries.js. */
    const different =
      !prior ||
      (prior.status || null) !== next.status ||
      (prior.comment || null) !== next.comment ||
      sameInstant(prior.reported_at, next.reported_at) === false;
    if (different) changed += 1;
    next.updated_at = different ? at : prior.updated_at;
    upserts.push(next);
  }

  const deletes = (existing || []).map((e) => e.player_id).filter((id) => !newest.has(id));

  return {
    upserts,
    deletes,
    report: { matched: upserts.length, changed, removed: deletes.length, unmatched },
  };
}

function clean(s) {
  const t = String(s == null ? "" : s).trim();
  return t || null;
}

function validDate(s) {
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/* The database hands a timestamptz back in its own spelling, so compare instants. */
function sameInstant(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Date.parse(a) === Date.parse(b);
}
