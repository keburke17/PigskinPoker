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
import { abbrFor } from "../engine/nflTeams.js";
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
 * @returns {Array<{id, kind: "deal"|"steal"|"swap"|"big", at: string, week: string,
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
      if (!stealAt || m.type !== "steal" || m.skipped || m.swap || !m.gotId || !m.fromTeamId) continue;
      out.push({
        id: "steal-" + key + "-" + m.teamId, kind: "steal", at: stealAt, week,
        teamId: m.teamId, fromTeamId: m.fromTeamId, playerId: m.gotId,
      });
    }
    /* Grab Bag - Playoffs: two teams giving up the same position traded with each other.
     * One card for the pair; a three-way swap has one a team. */
    const swaps = (entry.moves || []).filter((m) => stealAt && m.type === "steal" && m.swap && !m.skipped && m.gotId && m.fromTeamId);
    for (const m of swaps) {
      const back = swaps.find((o) => o.teamId === m.fromTeamId && o.fromTeamId === m.teamId);
      if (back && swaps.indexOf(back) < swaps.indexOf(m)) continue;
      out.push({
        id: "swap-" + key + "-" + m.teamId, kind: "swap", at: stealAt, week,
        teamId: m.teamId, fromTeamId: m.fromTeamId, playerId: m.gotId, ...(back ? { backId: back.gotId } : {}),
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
    if (m.type !== "steal" || m.skipped || m.swap || !m.gotId || m.fromTeamId !== teamId || m.teamId === teamId) continue;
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
      const steal = (entry.moves || []).find((m) => m.type === "steal" && !m.skipped && !m.swap && m.gotId === playerId && m.teamId === teamId);
      out.push({
        stolenFrom: steal ? steal.fromTeamId : null,
        week: weekName(state, entry),
        nflWeek: entry.nflWeek ?? null,
        teamId,
        points: player.position === "Coach" ? null : pointsIn(state, entry, player),
        bench: (roster.bench || []).includes(playerId),
      });
    }
  }
  return out;
}

/**
 * A player's whole NFL season, week by week, for his sheet (Scott, 2026-12-20: "week 1,
 * who he played, his stats, who had him, and his points. then his remaining games").
 *
 * `games` is this season's schedule and scores (games.csv, the rows Last Digit reads). The
 * stats are the feed's own line for that week from `_meta.playerWeeks` - every pool player,
 * every week played, whoever held him - and the points are what that line is worth under
 * THIS league's scoring, as a starter. Display only: nothing scores from it.
 *
 * Who had him comes from `playerHistory`, so it says the same thing the rest of the sheet
 * always has. A week the league did not play (it started later, or the week is yet to come)
 * has `inLeague: false`, so the screen can say nothing rather than "nobody".
 *
 * @returns {{ played: Array, upcoming: Array, unplaced: Array }} each row { week, opp, home, bye, kickoff,
 *   result, line, points, noStats, holders, inLeague }. Without a schedule (none read yet, or a
 *   pool player hand-typed onto an unknown team) the weeks come from his stats and his
 *   history alone, all in `played`.
 */
export function playerSeason(state, playerId, games, now = Date.now()) {
  const player = getPlayer(state, playerId);
  if (!player) return { played: [], upcoming: [], unplaced: [] };
  const lines = (state._meta && state._meta.playerWeeks && state._meta.playerWeeks[playerId]) || {};
  const history = playerHistory(state, playerId);
  const leagueWeeks = new Set(chatLog(state).map((e) => e.nflWeek).filter((w) => w != null));
  const team = abbrFor(player.team);
  const list = Array.isArray(games) ? games : [];
  const scheduled = list.some((g) => g.home === team || g.away === team);

  const weeks = new Set();
  if (scheduled) list.forEach((g) => weeks.add(Number(g.week)));
  Object.keys(lines).forEach((w) => weeks.add(Number(w)));
  history.forEach((h) => { if (h.nflWeek != null) weeks.add(Number(h.nflWeek)); });

  const played = [];
  const upcoming = [];
  [...weeks].filter(Number.isInteger).sort((a, b) => a - b).forEach((week) => {
    const g = scheduled ? list.find((x) => Number(x.week) === week && (x.home === team || x.away === team)) : null;
    const line = lines[week] || null;
    const holders = history.filter((h) => Number(h.nflWeek) === week)
      .map((h) => ({ teamId: h.teamId, bench: h.bench, stolenFrom: h.stolenFrom }));
    const row = {
      week,
      opp: g ? (g.home === team ? g.away : g.home) : null,
      home: g ? g.home === team : null,
      bye: scheduled && !g,
      kickoff: g ? g.kickoff || null : null,
      result: null,
      line,
      points: line ? roundPoints(computeStarterPoints(state, line, player.position)) : null,
      noStats: false,
      holders,
      inLeague: leagueWeeks.has(week),
    };
    if (g && g.homeScore != null && g.awayScore != null) {
      const us = row.home ? g.homeScore : g.awayScore;
      const them = row.home ? g.awayScore : g.homeScore;
      row.result = (us > them ? "W" : us < them ? "L" : "T") + " " + us + "-" + them;
      /* His team played and the feed has no line for him: a backup who never got in, or
       * a game he sat out. The feed leaves him out rather than writing zeroes, so the
       * zero is said here (Scott: "a full season of data even if they're mainly 0s"). */
      if (!line && player.position !== "Coach") { row.points = 0; row.noStats = true; }
    }
    /* Played: a final score, a stat line, or a bye already behind us. Everything else is
     * still to come - including a game under way, which has neither yet, and this week's
     * holder, who shows on his upcoming row. */
    const kicked = row.kickoff ? Date.parse(row.kickoff) <= now : false;
    const past = row.result || line ||
      (row.bye && list.some((x) => Number(x.week) === week && x.kickoff && Date.parse(x.kickoff) <= now));
    if (past || (!scheduled)) played.push(row);
    else upcoming.push({ ...row, underway: kicked });
  });
  /* A week with no NFL week on record (an old period) still says who had him. */
  const unplaced = history.filter((h) => h.nflWeek == null);
  return { played, upcoming, unplaced };
}
