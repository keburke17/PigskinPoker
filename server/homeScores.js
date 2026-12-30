/* Week to Week - your score and place, for each row of the homepage's My Leagues.
 *
 * Scott, 2026-12-16: "for last digit, lets add in what place youre in along with those
 * points. for weekly, lets have the current score you have and the place that puts you in
 * for the week, and same with season long, current score and season standings place".
 *
 * NO SECOND IMPLEMENTATION. Every number here comes from the engine call the league's own
 * screens make, on the same hydrated state:
 *
 *   this week's score and place  projectCurrentPeriod - the Scoreboard's call - over the
 *                                live numbers the Scoreboard lays on (withLiveStats), so
 *                                the homepage and the Scoreboard cannot disagree mid-game
 *   season standings place       rankTeamsWithTiebreak(seasonStandingsRows) - the
 *                                Standings tab's ranking, all six tiebreakers (OQ-A)
 *   Last Digit points and place  lastDigitBoard - the board the game draws
 *
 * READ ONLY. Nothing here writes, and nothing in the game reads what it returns. It is
 * pure so tests/homeScores.test.js can pin it without a database; the reading is
 * `myLeagueScores` in server/operations.js.
 */

import {
  isLastDigit,
  isNflPlayoffs,
  isSeasonOpening,
  isTable,
  lastDigitBoard,
  playoffsTable,
  projectCurrentPeriod,
  rankTeamsWithTiebreak,
  seasonStandingsRows,
  withLiveStats,
} from "../src/engine/index.js";

/**
 * One league's numbers for one team (an engine team id, `teams.legacy_id`).
 *
 * @param {object} view     the hydrated league
 * @param {string} teamId   the caller's team
 * @param {object} [opts]
 * @param {object} [opts.live]   the live snapshot slice, as the `liveStats` route returns it
 * @param {Array}  [opts.games]  the season's NFL games, for Last Digit
 * @returns {null | {kind:'season'|'table'|'lastdigit', week?, standings?, points?, place?, tied?, of?}}
 *   `week` is { score, place, tied, of } or null while nothing is dealt or you are not in it.
 */
export function homeScore(view, teamId, { live = null, games = null, now = Date.now() } = {}) {
  if (!view || !teamId || !Array.isArray(view.teams)) return null;

  if (isLastDigit(view)) {
    if (!Array.isArray(games)) return null;
    const meta = view._meta || {};
    const entries = view.teams.map((t) => ({ teamId: t.id, name: t.name, nflTeam: (meta.nflTeams || {})[t.id] || null }));
    const board = lastDigitBoard({ games, entries, startWeek: meta.startWeek || 1, now });
    const mine = board.rows.find((r) => r.teamId === teamId);
    if (!mine) return null;
    return { kind: "lastdigit", points: mine.total, place: mine.rank, tied: !!mine.tied, of: board.rows.length };
  }

  const state = live && live.on !== false && (live.lines || live.teams) ? withLiveStats(view, live) : view;
  const period = state.currentPeriod;
  let week = null;
  if (period && period.phase !== "pre-deal") {
    const { rows } = projectCurrentPeriod(state);
    const mine = rows.find((r) => r.teamId === teamId);
    if (mine) week = { score: mine.rawScore, place: mine.rank, tied: tiedAt(rows, mine), of: rows.length };
  }

  if (isTable(view)) return { kind: "table", week };

  /* OQ-55: where you stand in the whole league - or finished - and whether you are in it. */
  if (isNflPlayoffs(view)) {
    const { rows, completed } = playoffsTable(state);
    const mine = rows.find((r) => r.teamId === teamId);
    if (!mine) return null;
    if (isSeasonOpening(state)) return null; // nobody has a place yet
    return { kind: "playoffs", week, place: mine.place, of: rows.length, alive: mine.alive, champion: mine.champion, completed };
  }

  const ranked = rankTeamsWithTiebreak(seasonStandingsRows(view));
  const me = ranked.find((r) => r.teamId === teamId);
  return {
    kind: "season",
    week,
    standings: me ? { place: me.rank, tied: tiedAt(ranked, me), of: ranked.length } : null,
  };
}

function tiedAt(rows, row) {
  return rows.filter((r) => r.rank === row.rank).length > 1;
}
