/* Pigskin Poker - where each team finished a season, in all three games (OQ-48, Scott
 * 2026-12-17).
 *
 * READ-ONLY, and the same arithmetic the league's own screens use, so a trophy case can
 * never say a different place from the Final Standings people saw:
 *
 *   - Full Season: the playoff picture's final places once a champion is crowned
 *     (playoffStandings.js), else the regular-season standings (a league that never set a
 *     playoff start week plays no playoffs - OQ-16).
 *   - Weekly: the Leaderboard - weeks won, then fewest lost (tableRecord). Teams that never
 *     played a week have no finish.
 *   - Last Digit: the board (lastDigitBoard). Needs the season's games, which the caller
 *     reads; nothing about a Last Digit week is stored.
 *
 * A place can be shared (a dead tie on the Leaderboard or the board): both teams get it.
 * `champion` is first place, shared or not.
 *
 * Used twice: by the server when a season closes, to write everybody's trophy, and by the
 * closed league's "thanks for playing" page for its top 3.
 */

import { isTable, tableRecord } from "./table.js";
import { isLastDigit, lastDigitBoard } from "./lastDigit.js";
import { playoffPicture } from "./playoffStandings.js";
import { NFL_PLAYOFFS, isNflPlayoffs } from "./nflPlayoffs.js";
import { playoffsTable } from "./nflPlayoffsRounds.js";
import { rankTeamsWithTiebreak, seasonStandingsRows } from "./standings.js";

/** The game a state is: "season" | "table" | "lastdigit" | "playoffs", as leagues.mode spells it. */
export function gameOf(state) {
  if (isLastDigit(state)) return "lastdigit";
  if (isTable(state)) return "table";
  if (isNflPlayoffs(state)) return NFL_PLAYOFFS;
  return "season";
}

/**
 * @param {object} state  the hydrated league
 * @param {object} [opts]
 * @param {Array}  [opts.games]  Last Digit only: the season's games
 * @param {number} [opts.now]
 * @returns {{ game, rows: Array<{ teamId, name, place, of, champion, detail }> } | null}
 *   rows best first. null for Last Digit without games.
 */
export function seasonFinishes(state, { games = null, now = Date.now() } = {}) {
  if (!state || !Array.isArray(state.teams)) return null;
  const game = gameOf(state);
  const name = (id) => (state.teams.find((t) => t.id === id) || {}).name || "";

  if (game === "lastdigit") {
    if (!Array.isArray(games)) return null;
    const meta = state._meta || {};
    const entries = state.teams.map((t) => ({ teamId: t.id, name: t.name, nflTeam: (meta.nflTeams || {})[t.id] || null }));
    const board = lastDigitBoard({ games, entries, startWeek: meta.startWeek || 1, now });
    const of = board.rows.length;
    return {
      game,
      rows: board.rows.map((r) => ({
        teamId: r.teamId, name: r.name, place: r.rank, of, champion: r.rank === 1,
        detail: { points: r.total, nflTeam: r.nflTeam },
      })),
    };
  }

  if (game === NFL_PLAYOFFS) {
    /* The place each team finished in - see playoffsTable. A league that never played a
     * round has no finishes. */
    if (!(state.weeklyResults || []).length) return { game, rows: [] };
    const { rows } = playoffsTable(state, { live: false });
    return {
      game,
      rows: rows.map((r) => ({
        teamId: r.teamId, name: r.name, place: r.place, of: rows.length, champion: r.champion, detail: { outRound: r.outRound },
      })),
    };
  }

  if (game === "table") {
    const played = tableRecord(state).filter((r) => r.played > 0);
    const of = played.length;
    const rows = [];
    played.forEach((r, i) => {
      const prev = rows[i - 1];
      const level = prev && prev.detail.weeksWon === r.won && prev.detail.weeksPlayed - prev.detail.weeksWon === r.lost;
      const place = level ? prev.place : i + 1;
      rows.push({
        teamId: r.teamId, name: r.name, place, of, champion: place === 1,
        detail: { weeksWon: r.won, weeksPlayed: r.played },
      });
    });
    return { game, rows };
  }

  /* Full Season. */
  const regular = rankTeamsWithTiebreak(seasonStandingsRows(state));
  const seasonPlace = new Map(regular.map((r) => [r.teamId, r.rank]));
  const points = new Map(seasonStandingsRows(state).map((r) => [r.teamId, r.rawScore]));
  const picture = playoffPicture(state, { live: false });
  const order = picture && picture.completed
    ? picture.places.map((x) => ({ teamId: x.teamId, place: x.place }))
    : regular.slice().sort((a, b) => a.rank - b.rank).map((r) => ({ teamId: r.teamId, place: r.rank }));
  const of = order.length;
  return {
    game,
    rows: order.map((x) => ({
      teamId: x.teamId, name: name(x.teamId), place: x.place, of, champion: x.place === 1,
      detail: { seasonPlace: seasonPlace.get(x.teamId) ?? null, standingsPoints: points.get(x.teamId) ?? 0 },
    })),
  };
}

/** The top 3 places, for the closed league's page. Shared places can make it more than 3 rows. */
export function topFinishes(finishes, n = 3) {
  return finishes ? finishes.rows.filter((r) => r.place <= n) : [];
}
