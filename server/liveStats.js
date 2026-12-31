/* Live in-game stats: the rules, kept free of I/O (docs/LIVE-STATS-PILOT.md, OQ-42).
 *
 * DISPLAY ONLY, and everything here exists to keep it that way. A live number is an
 * unofficial running score: it is never written to stat_lines, never read by finalize,
 * and is replaced by the nflverse pull when that lands. The browser lays it over BLANK
 * slots of a throwaway copy of the state (src/engine/live.js), so a line the commissioner
 * typed, or the nflverse pull filled, always wins.
 *
 * MATCHING ON NAMES, and why that is allowed here when server/stats.js refuses it.
 * balldontlie carries only its own player ids - no gsis - so a stat row is placed by
 * normalized name + NFL team + position, falling back to name + position when exactly
 * one player fits (tools/compare/match.js, ~99% in the comparison week). server/stats.js
 * will not do that for a SCORED number, because "a wrong number that looks right is the
 * worst outcome available here". A live number is not scored and is overwritten by the
 * gsis-matched official line, so the worst case is a wrong number on screen for an
 * afternoon. A player who matches nobody, or more than one, gets no live number rather
 * than a guess, and is listed in the snapshot's `unmatched`.
 *
 * ONE SNAPSHOT PER NFL WEEK, shared by every league. The NFL is the same for everybody
 * and the provider's rate limit is per key, so a league count never multiplies a request.
 */

import { FIRST_PLAYOFF_WEEK } from "./feed/balldontlie.js";
import { NFL_TEAMS } from "./feed/nflverse.js";
import { SPLIT_STAT_FIELDS, kickoffAt } from "../src/engine/index.js";

/** Phases in which a week is being played and live numbers mean something. */
export const LIVE_PHASES = ["dealt", "schemes-processed", "stats"];

/** How long after a kickoff the job keeps reading that game. A game is ~3.5 hours;
 * the rest is overtime, delays, and one more read once it has gone final. */
export const GAME_WINDOW_MS = 5 * 60 * 60 * 1000;

/** How early before a kickoff the job starts, so the first snap is not missed. */
const LEAD_MS = 2 * 60 * 1000;

const SKILL = new Set(["QB", "RB", "WR", "TE"]);

/** provider field -> our view field. */
const FIELD_FROM = {
  passYards: "passing_yards",
  passTds: "passing_touchdowns",
  rushYards: "rushing_yards",
  rushTds: "rushing_touchdowns",
  recYards: "receiving_yards",
  recTds: "receiving_touchdowns",
};

/* ------------------------------------------------------------- when to read -- */

/** Is any game of this week on (or about to be, or only just over)? */
export function liveWindowOpen(kickoffs, now = Date.now()) {
  return Object.values(kickoffs || {}).some((entry) => {
    const t = Date.parse(kickoffAt(entry) || "");
    return Number.isFinite(t) && now >= t - LEAD_MS && now <= t + GAME_WINDOW_MS;
  });
}

/**
 * The NFL weeks this run should read, from the current periods of the leagues that
 * opted in. Distinct by (season, week): ten leagues on Week 13 is one read.
 *
 * @param {Array<{season:number, nfl_week:number, phase:string, kickoffs:object}>} periods
 * @returns {Array<{season:number, week:number, kickoffs:object}>}
 */
export function weeksToRead(periods, now = Date.now()) {
  const seen = new Map();
  for (const p of periods || []) {
    if (!LIVE_PHASES.includes(p.phase)) continue;
    const week = Number(p.nfl_week);
    const season = Number(p.season);
    if (!Number.isInteger(week) || week < 1 || !Number.isInteger(season)) continue;
    if (!liveWindowOpen(p.kickoffs, now)) continue;
    seen.set(season + ":" + week, { season, week, kickoffs: p.kickoffs });
  }
  return [...seen.values()];
}

/**
 * This week's games out of what the provider sent. A regular week is all of them. For a
 * playoff round it sends the whole postseason, so keep the games whose two teams kick off
 * at the same time in our own schedule - which only the two teams playing each other do.
 */
export function roundGames(games, week, kickoffs) {
  if (week < FIRST_PLAYOFF_WEEK) return games || [];
  const at = (t) => Date.parse(kickoffAt((kickoffs || {})[teamName(t)]) || "");
  return (games || []).filter((g) => g.postseason !== false && at(g.home_team) === at(g.visitor_team));
}

/* ----------------------------------------------------------------- matching -- */

export function normName(n) {
  return String(n || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\./g, "")
    .replace(/['`’]/g, "")
    .replace(/\s+(jr|sr|ii|iii|iv|v)$/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** A provider team object -> the team as the pool spells it ("Los Angeles Rams"). */
export function teamName(t) {
  if (!t) return null;
  return t.full_name || NFL_TEAMS[t.abbreviation] || null;
}

/**
 * An index over the pool's players, built from `players` rows.
 * @param {Array<{name, nfl_team, position, external_ids}>} people
 */
export function buildIndex(people) {
  const full = new Map();
  const loose = new Map();
  for (const p of people || []) {
    const gsis = p.external_ids && p.external_ids.gsis;
    if (!gsis || !SKILL.has(p.position)) continue;
    const n = normName(p.name);
    full.set(n + "|" + p.nfl_team + "|" + p.position, String(gsis));
    const k = n + "|" + p.position;
    if (!loose.has(k)) loose.set(k, new Set());
    loose.get(k).add(String(gsis));
  }
  return { full, loose };
}

/** One provider stat row's player -> a gsis, or null. */
export function matchRow(row, index) {
  const pl = row.player || {};
  const pos = pl.position_abbreviation === "FB" ? "RB" : pl.position_abbreviation;
  if (!SKILL.has(pos)) return { gsis: null, skill: false };
  const n = normName((pl.first_name || "") + " " + (pl.last_name || ""));
  const team = teamName(row.team);
  const exact = index.full.get(n + "|" + team + "|" + pos);
  if (exact) return { gsis: exact, skill: true };
  const loose = index.loose.get(n + "|" + pos);
  if (loose && loose.size === 1) return { gsis: [...loose][0], skill: true };
  return { gsis: null, skill: true };
}

/* ------------------------------------------------------------------ games -- */

/** A provider game, from one side's point of view. */
function side(g, home) {
  const us = home ? g.home_team : g.visitor_team;
  const them = home ? g.visitor_team : g.home_team;
  const score = home ? g.home_team_score : g.visitor_team_score;
  const oppScore = home ? g.visitor_team_score : g.home_team_score;
  return [
    teamName(us),
    {
      gameId: g.id,
      state: g.status_state || null,
      status: g.status || null,
      opp: teamName(them),
      home,
      score: Number.isFinite(score) ? score : null,
      oppScore: Number.isFinite(oppScore) ? oppScore : null,
    },
  ];
}

/** Provider games -> NFL team -> that team's game. */
export function gamesByTeam(games) {
  const out = {};
  for (const g of games || []) {
    for (const home of [true, false]) {
      const [name, entry] = side(g, home);
      if (name) out[name] = entry;
    }
  }
  return out;
}

/**
 * The Win / Tie / Loss a Coach card shows from the live feed - ONLY ONCE THE GAME IS
 * FINAL (Scott, 2026-12-20: "coaches do not get their 0-1-2 points until the game is
 * over"). Until then a lead counted as a provisional Win mid-game (Kyle, 2026-12-02,
 * standing in for Scott on OQ-42). Now a coach's row shows the game's score while it is
 * on, and his points wait for the final whistle. Display only, like everything here - the
 * week was always scored from the official result, so no finished week moves.
 */
export function provisionalResult(game) {
  if (!game || game.state !== "final") return null;
  if (game.score == null || game.oppScore == null) return null;
  if (game.score > game.oppScore) return "Win";
  if (game.score < game.oppScore) return "Loss";
  return "Tie";
}

/**
 * Which games this run reads stats for: everything in progress, plus any game that has
 * gone final since the last snapshot - so its closing numbers are read once - and no
 * more. A game already read as final is not read again.
 */
export function gameIdsToRead(games, previous) {
  const prevState = new Map(
    Object.values((previous && previous.games) || {}).map((g) => [g.gameId, g.state])
  );
  const ids = [];
  for (const g of games || []) {
    if (g.status_state === "in_progress") ids.push(g.id);
    else if (g.status_state === "final" && prevState.get(g.id) !== "final") ids.push(g.id);
  }
  return [...new Set(ids)];
}

/* --------------------------------------------------------------- snapshot -- */

const num = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : 0);

/**
 * Fold one run's reads into the week's snapshot.
 *
 * Lines from games not read this run are KEPT from the previous snapshot: a finished game
 * is read once and then left alone, and a run cut short by the clock or the rate limit
 * loses nothing it had.
 *
 * @returns {{ games: object, lines: object, unmatched: Array }}
 */
export function buildSnapshot({ games, stats, people, previous }) {
  const index = buildIndex(people);
  const lines = { ...((previous && previous.lines) || {}) };
  const unmatched = new Map(((previous && previous.unmatched) || []).map((u) => [u.key, u]));

  for (const row of stats || []) {
    const { gsis, skill } = matchRow(row, index);
    if (!skill) continue;
    const pl = row.player || {};
    const name = ((pl.first_name || "") + " " + (pl.last_name || "")).trim();
    const team = teamName(row.team);
    if (!gsis) {
      /* Most of these are players not in anybody's pool - a backup TE, a third WR. Kept
       * so a missing live number can be explained, never used. */
      const key = name + "|" + team;
      unmatched.set(key, { key, name, team, pos: pl.position_abbreviation || null });
      continue;
    }
    unmatched.delete(name + "|" + team);
    const line = { team, gameId: row.game ? row.game.id : null };
    for (const field of SPLIT_STAT_FIELDS) line[field] = num(row[FIELD_FROM[field]]);
    lines[gsis] = line;
  }

  return {
    games: games && games.length ? gamesByTeam(games) : (previous && previous.games) || {},
    lines,
    unmatched: [...unmatched.values()],
  };
}

/* ----------------------------------------------------------- for a league -- */

/**
 * The snapshot, as one league's players.
 *
 * Skill players by the league's own (legacy) player id, in the same view shape
 * `statsEntry` uses, so the browser scores them with the same function. Coach cards by
 * NFL team, carrying the provisional result. The browser never sees a gsis or anything
 * from the provider it does not need.
 *
 * @param {object|null} snapshot a live_stat_snapshots row
 * @param {Array} players       the league's `players` rows
 */
export function liveForLeague(snapshot, players) {
  if (!snapshot) return { readAt: null, lines: {}, teams: {} };
  const lines = {};
  const snapLines = snapshot.lines || {};
  for (const p of players || []) {
    if (!p.active || p.position === "Coach") continue;
    const gsis = p.external_ids && p.external_ids.gsis;
    const line = gsis ? snapLines[String(gsis)] : null;
    if (!line) continue;
    const out = {};
    for (const field of SPLIT_STAT_FIELDS) out[field] = num(line[field]);
    lines[p.legacy_id] = out;
  }
  const teams = {};
  for (const [name, g] of Object.entries(snapshot.games || {})) {
    teams[name] = {
      state: g.state,
      status: g.status,
      opp: g.opp,
      score: g.score,
      oppScore: g.oppScore,
      result: provisionalResult(g),
    };
  }
  return { readAt: snapshot.read_at || null, lines, teams };
}
