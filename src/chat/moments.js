/* League chat - game moments, and the revenge moves they unlock. OQ-49, Scott 2026-12-17.
 *
 * The chat shows three kinds of moment beside what people type, each as its own card
 * (Scott picked "option A"):
 *
 *   deal   a week's rosters dealt
 *   steal  one team stole a player from another
 *   big    a player passed 20 points ("BIG DAY") - on whichever roster held him that week,
 *          bench included, which is half the joke
 *
 * Blocks are NOT a moment (Scott, 2026-12-17).
 *
 * NOTHING HERE IS STORED. Every moment is worked out from the league the browser already
 * holds - `_meta.chatLog` (when each week was dealt, when its schemes ran and what they
 * did) and `_meta.playerWeeks` (the feed's line for every player) - so there is no second
 * record of a steal to disagree with the first, and nothing to backfill for weeks played
 * before the chat existed. NOTHING IN THE GAME READS IT: this is words on a screen.
 *
 * Pure: state in, plain data out. The server calls `revengeOptions` with its own copy of
 * the league before it accepts a revenge move, so the two can never disagree about whether
 * one is allowed.
 */

import { computeStarterPoints, roundPoints } from "../engine/scoring.js";
import { getPlayer } from "../engine/state.js";
import { periodLabel } from "../engine/helpers.js";
import { isTable, tableWeekNumber } from "../engine/table.js";
import { gameFor } from "../engine/lineupLock.js";
import { BIG_DAY_POINTS, REVENGE_UNDER } from "./moves.js";

/* A game is over this long after kickoff, near enough. A moment about a player's day is
 * put at the end of his game, and a revenge move waits for it. */
export const GAME_LENGTH_MS = 3.5 * 60 * 60 * 1000;

const chatLog = (state) => (state && state._meta && Array.isArray(state._meta.chatLog) ? state._meta.chatLog : []);

/** "Week 15", "Playoff Round 2", or a Weekly game's NFL week. */
export function weekName(state, entry) {
  return isTable(state) ? "Week " + tableWeekNumber(state, entry) : periodLabel(entry);
}

/* Every team's roster in that week: the live one for the week in play, the kept one for a
 * finished week. */
function rostersFor(state, entry) {
  if (entry.current) {
    const out = {};
    (state.teams || []).forEach((t) => { if (t.roster) out[t.id] = t.roster; });
    return out;
  }
  const past = ((state._meta && state._meta.pastPeriods) || []).find((p) => p.type === entry.type && p.number === entry.number);
  return past ? past.rosters : {};
}

const playersOn = (roster) =>
  roster ? Object.values(roster.starters || {}).concat(roster.bench || []).filter(Boolean) : [];

function pointsIn(state, entry, player) {
  const weeks = state._meta && state._meta.playerWeeks;
  const line = weeks && entry.nflWeek != null && weeks[player.id] ? weeks[player.id][entry.nflWeek] : null;
  return line ? roundPoints(computeStarterPoints(state, line, player.position)) : null;
}

const gameOverAt = (entry, player) => {
  const game = gameFor(entry.kickoffs, player.team);
  return game ? Date.parse(game.at) + GAME_LENGTH_MS : null;
};

/**
 * Every game moment this season, oldest first.
 * @returns {Array<{id, kind: "deal"|"steal"|"big", at: string, week: string,
 *   teamId?, fromTeamId?, playerId?, points?, bench?}>}
 */
export function chatMoments(state, now = Date.now()) {
  const out = [];
  for (const entry of chatLog(state)) {
    const key = entry.type + "-" + entry.number;
    const week = weekName(state, entry);
    if (entry.dealtAt) out.push({ id: "deal-" + key, kind: "deal", at: entry.dealtAt, week });

    const stealAt = entry.schemesAt || entry.dealtAt;
    for (const m of entry.moves || []) {
      if (!stealAt || m.type !== "steal" || m.skipped || !m.gotId || !m.fromTeamId) continue;
      out.push({
        id: "steal-" + key + "-" + m.teamId, kind: "steal", at: stealAt, week,
        teamId: m.teamId, fromTeamId: m.fromTeamId, playerId: m.gotId,
      });
    }

    const rosters = rostersFor(state, entry);
    for (const [teamId, roster] of Object.entries(rosters)) {
      const bench = new Set(roster.bench || []);
      for (const pid of playersOn(roster)) {
        const player = getPlayer(state, pid);
        if (!player || player.position === "Coach") continue;
        const points = pointsIn(state, entry, player);
        if (points == null || points < BIG_DAY_POINTS) continue;
        const end = gameOverAt(entry, player);
        if (end == null || end > now) continue;
        out.push({
          id: "big-" + key + "-" + pid, kind: "big", at: new Date(end).toISOString(), week,
          teamId, playerId: pid, points, bench: bench.has(pid),
        });
      }
    }
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

function weekday(iso, tz) {
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: tz || "America/New_York" }).format(new Date(iso));
  } catch {
    return null;
  }
}

/**
 * The revenge moves `teamId` may fire right now: one per player stolen FROM it in the week
 * in play who has finished his game under 5 points (Scott, 2026-12-17). Aimed at the
 * thief only. Gone when the next week is dealt.
 *
 * Waits for his game to be over AND for the feed to have his line, so a player having a
 * slow first quarter never unlocks one.
 *
 * @returns {Array<{stealKey, thiefId, playerId, player, points, day}>}
 */
export function revengeOptions(state, teamId, now = Date.now()) {
  if (!teamId) return [];
  const entry = chatLog(state).find((e) => e.current);
  if (!entry) return [];
  const out = [];
  for (const m of entry.moves || []) {
    if (m.type !== "steal" || m.skipped || !m.gotId || m.fromTeamId !== teamId || m.teamId === teamId) continue;
    if (!(state.teams || []).some((t) => t.id === m.teamId)) continue;
    const player = getPlayer(state, m.gotId);
    if (!player) continue;
    const end = gameOverAt(entry, player);
    if (end == null || now < end) continue;
    const points = pointsIn(state, entry, player);
    if (points == null || points >= REVENGE_UNDER) continue;
    out.push({
      stealKey: entry.type + "-" + entry.number + "-" + m.teamId + "-" + m.gotId,
      thiefId: m.teamId,
      playerId: m.gotId,
      player: player.name,
      points,
      day: entry.schemesAt ? weekday(entry.schemesAt, state._meta.tz) : null,
    });
  }
  return out;
}

/**
 * Who has held this player this season, week by week, and what he scored for them -
 * the "Who's had him" strip in player chatter. Weeks he sat in nobody's hand are left out.
 * @returns {Array<{week: string, teamId: string, points: number|null, bench: boolean, stolenFrom: string|null}>}
 */
export function playerHistory(state, playerId) {
  const player = getPlayer(state, playerId);
  if (!player) return [];
  const out = [];
  for (const entry of chatLog(state)) {
    const rosters = rostersFor(state, entry);
    for (const [teamId, roster] of Object.entries(rosters)) {
      if (!playersOn(roster).includes(playerId)) continue;
      const steal = (entry.moves || []).find((m) => m.type === "steal" && !m.skipped && m.gotId === playerId && m.teamId === teamId);
      out.push({
        stolenFrom: steal ? steal.fromTeamId : null,
        week: weekName(state, entry),
        teamId,
        points: player.position === "Coach" ? null : pointsIn(state, entry, player),
        bench: (roster.bench || []).includes(playerId),
      });
    }
  }
  return out;
}
