/* Live, unofficial in-game numbers laid over the week in progress (OQ-42).
 *
 * DISPLAY ONLY - the whole design rests on this file never being on a write path.
 * `withLiveStats` returns a NEW state for the Scoreboard and My Team to draw. The state
 * the app holds, saves and finalizes from is never touched, so a live number cannot
 * reach a stat line, the standings or finalize. The projected standings move with it
 * because projectCurrentPeriod is already a projection (Kyle, 2026-12-02, standing in for
 * Scott); only finalizeCurrentPeriod writes `cumulative`, and it never sees this.
 *
 * A SAVED LINE ALWAYS WINS. A slot the commissioner typed, or the nflverse pull filled,
 * keeps its line; live numbers go only into slots with nothing in them. When the official
 * numbers land they simply replace the live ones, because the slot is no longer blank.
 *
 * Every line put in carries `live: true`, which is how a row knows to say LIVE. Scoring
 * ignores the extra field.
 *
 * THE BENCH AND THE FREE AGENTS TOO (2026-12-04). Their grey numbers are the feed's
 * line for each player (`_meta.playerWeeks`, src/engine/playerPoints.js), not a team's
 * stat entry, so a live line goes into a COPY of that map, under this NFL week, when the
 * week has no line for him yet. Nothing scores from playerWeeks, and the season average
 * leaves an unfinished week out, so this moves no number that counts.
 */

import { STARTER_SLOTS } from "./constants.js";
import { getPlayer } from "./state.js";
import { hasSplitStats } from "./scoring.js";
import { periodTeams } from "./standings.js";
import { kickoffAt } from "./lineupLock.js";

/** Phases in which a week is being played. Mirrors LIVE_PHASES in server/liveStats.js. */
export const LIVE_STAT_PHASES = ["dealt", "schemes-processed", "stats"];

/** How long after a kickoff the screen keeps asking. Mirrors the server's window. */
const WATCH_MS = 5 * 60 * 60 * 1000;

/** True when the league opted in and its week is being played. */
export function liveStatsOn(state) {
  return !!(
    state &&
    state._meta &&
    state._meta.liveStats &&
    state.currentPeriod &&
    LIVE_STAT_PHASES.includes(state.currentPeriod.phase)
  );
}

/** Is a game of this week on right now (or only just over)? Decides how often to ask. */
export function liveGameOn(state, now = Date.now()) {
  const k = state && state._meta ? state._meta.kickoffs : null;
  return Object.values(k || {}).some((entry) => {
    const t = Date.parse(kickoffAt(entry) || "");
    return Number.isFinite(t) && now >= t - 2 * 60 * 1000 && now <= t + WATCH_MS;
  });
}

/** Has anything been entered for this slot - split, combined or a coach's result? */
function hasSavedLine(line) {
  if (!line) return false;
  if (hasSplitStats(line)) return true;
  if (line.result) return true;
  return (line.yards != null && line.yards !== "") || (line.tds != null && line.tds !== "");
}

/**
 * The state as the Scoreboard and My Team should draw it, with live numbers in the
 * blank slots. Returns the SAME state when there is nothing to add.
 *
 * @param {object} state  the league view
 * @param {{ lines: object, teams: object, readAt?: string }|null} live  from the
 *   `liveStats` route: skill lines by player id, and each NFL team's game by name.
 */
export function withLiveStats(state, live) {
  if (!live || !liveStatsOn(state)) return state;
  const lines = live.lines || {};
  const teams = live.teams || {};
  let added = 0;
  const statsEntry = { ...(state.statsEntry || {}) };

  periodTeams(state).forEach((team) => {
    if (!team.roster) return;
    const mine = { ...(statsEntry[team.id] || {}) };
    let changed = false;
    STARTER_SLOTS.forEach((slot) => {
      if (hasSavedLine(mine[slot])) return;
      const player = getPlayer(state, team.roster.starters[slot]);
      if (!player) return;
      let line = null;
      if (player.position === "Coach") {
        const game = teams[player.team];
        if (game && game.result) line = { result: game.result, live: true };
      } else if (lines[player.id]) {
        line = { ...lines[player.id], live: true };
      }
      if (line) {
        mine[slot] = line;
        changed = true;
        added++;
      }
    });
    if (changed) statsEntry[team.id] = mine;
  });

  /* Everyone else - the bench and the free agents - into a copy of the feed's
   * per-player lines for this NFL week. A starter's row never reads this map (his points
   * are his team's stat entry, filled above), so filling the whole pool keeps the Free
   * Agents tab's OUT / IR / BYE lists in step with the rest without touching a starter. */
  const nflWeek = state._meta.nflWeek;
  let playerWeeks = state._meta.playerWeeks || {};
  if (nflWeek != null && nflWeek !== "") {
    const copied = { ...playerWeeks };
    (state.playerPool || []).forEach((player) => {
      if (!player || player.retired) return;
      const weeks = copied[player.id] || {};
      if (hasSavedLine(weeks[nflWeek])) return;
      let line = null;
      if (player.position === "Coach") {
        const game = teams[player.team];
        if (game && game.result) line = { result: game.result, live: true };
      } else if (lines[player.id]) {
        line = { ...lines[player.id], live: true };
      }
      if (!line) return;
      copied[player.id] = { ...weeks, [nflWeek]: line };
      added++;
    });
    playerWeeks = copied;
  }

  /* THE GAMES THEMSELVES (Scott, 2026-12-20). Every row whose NFL team is playing draws a
   * small scoreboard - both teams, the score, the quarter - in place of its kickoff time,
   * whether or not the player has a number yet. So the games ride along in
   * `_meta.liveGames` even when no line was added. `liveTeams` keeps its meaning - "this
   * state carries live numbers" - which is what showingLive and the LIVE labels key on. */
  const hasGames = Object.keys(teams).length > 0;
  if (!added && !hasGames) return state;
  if (!added) return { ...state, _meta: { ...state._meta, liveGames: teams } };
  return {
    ...state,
    statsEntry,
    _meta: { ...state._meta, playerWeeks, liveReadAt: live.readAt || null, liveTeams: teams, liveGames: teams },
  };
}

/** This player's NFL game from the live feed, or null - for the row's scoreboard. */
export function liveGameFor(state, player) {
  const games = state && state._meta ? state._meta.liveGames : null;
  if (!games || !player) return null;
  return games[player.team] || null;
}

/** Is this player's game on right now? The LIVE pill shows only then (Scott, 2026-12-20). */
export function liveGameInProgress(state, player) {
  const game = liveGameFor(state, player);
  return !!(game && game.state === "in_progress");
}

/**
 * The feed's game status, short enough for a row: "3rd Quarter" -> "Q3", "Halftime" ->
 * "Half". Anything it does not recognise is shown as the feed sent it, so a status with
 * the minutes in it ("Q3 - 4:12") still reads.
 */
export function shortGameStatus(status) {
  const s = String(status || "").trim();
  if (!s) return "";
  const q = /^(1st|2nd|3rd|4th)\s+quarter$/i.exec(s);
  if (q) return "Q" + q[1][0];
  if (/^half\s*time$|^halftime$|^half$/i.test(s)) return "Half";
  if (/^(overtime|ot)$/i.test(s)) return "OT";
  if (/^end of (1st|2nd|3rd|4th)/i.test(s)) return "End Q" + /(\d)/.exec(s)[1];
  return s;
}

/** True when this state carries any live numbers - what the "LIVE" labels key on. */
export function showingLive(state) {
  return !!(state && state._meta && state._meta.liveTeams);
}
