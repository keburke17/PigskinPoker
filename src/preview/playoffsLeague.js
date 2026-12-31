/* A sample Grab Bag - Playoffs league (OQ-55), stepped along by the REAL engine calls the
 * server makes: the deal, the schemes, the finalize. The other teams' schemes are picked for
 * them, and the scores are games each player really had, chosen at random. Used by the
 * homepage's "How it plays" and by the dev tryout page. Nothing here is saved. */

import {
  NFL_TEAM_ABBR, PLAYOFF_ROUNDS, STARTER_SLOTS, createDefaultState, dealRosters, finalizeCurrentPeriod, isChampionship,
  periodTeamIds, pickableUnits, processSchemes, roundPeriod,
} from "../engine/index.js";
import { PLAYOFFS_SAMPLE } from "./playoffsSample.js";

const FULL = Object.fromEntries(Object.entries(NFL_TEAM_ABBR).map(([name, abbr]) => [abbr, name]));
const NFL = [...new Set(PLAYOFFS_SAMPLE.map((r) => r[1]))];
const NAMES = ["Your Team", "Fourth and Long", "Red Zone Regulars", "Two Minute Drill", "Hail Marys", "Blitz Package", "Play Action", "Snow Game", "Audible Kings", "Pylon Divers", "Hard Count", "Onside Kicks"];
const any = (list, rng) => list[Math.floor(rng() * list.length)];
const mixed = (list, rng) => list.map((x) => [rng(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
const idOf = (i) => "p" + i;

/* The NFL teams playing a round, and who plays whom. */
function games(teams) {
  const at = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
  const out = {};
  for (let i = 0; i + 1 < teams.length; i += 2) {
    out[FULL[teams[i]]] = { at, opp: teams[i + 1], home: true };
    out[FULL[teams[i + 1]]] = { at, opp: teams[i], home: false };
  }
  return out;
}

export function newLeague(format, rng = Math.random, startRound = 1) {
  const base = createDefaultState();
  const nfl = mixed(NFL, rng).slice(0, startRound === 2 ? 8 : 12);
  const teams = NAMES.slice(0, format[0]).map((name, i) => ({ id: "t" + i, name, roster: null }));
  return {
    ...base,
    leagueName: "Tryout League",
    playerPool: PLAYOFFS_SAMPLE.map((r, i) => ({ id: idOf(i), name: r[0], team: FULL[r[1]], position: r[2], status: r[4] ? "OUT" : "Active", retired: false })),
    teams, currentPeriod: roundPeriod(startRound), activityLog: [], weeklyResults: [], schemes: {}, statsEntry: {},
    playoffConfig: { ...base.playoffConfig, started: false, completed: false, champion: null, startNflWeek: startRound + 18, bracketSize: format[0], advancement: format, activeTeamIds: teams.map((t) => t.id) },
    _meta: {
      mode: "playoffs", nfl, nflWeek: startRound + 18, kickoffs: games(nfl), autoProcessSchemes: true, autoAdvanceWeek: true, timeZone: "America/New_York",
      depthRanks: Object.fromEntries(PLAYOFFS_SAMPLE.map((r, i) => [idOf(i), r[3]])), pastPeriods: [], chatLog: [], playerWeeks: {}, playoffDeal: null,
    },
  };
}

const meta = (s, m) => ({ ...s, _meta: { ...s._meta, ...m } });
const period = (s, phase) => ({ ...s, currentPeriod: { ...s.currentPeriod, phase } });

export function deal(s, rng = Math.random) {
  const ids = periodTeamIds(s);
  const out = dealRosters(s, ids, rng);
  if (out.error) throw new Error(out.error);
  return meta({
    ...period(s, "dealt"), schemes: {}, statsEntry: {},
    playoffConfig: { ...s.playoffConfig, activeTeamIds: ids },
    teams: s.teams.map((t) => ({ ...t, roster: out.rosters[t.id] || null })),
  }, { playoffDeal: out.deal });
}

export function runSchemes(s, rng = Math.random) {
  const schemes = { ...s.schemes };
  s.teams.filter((t) => t.roster && t.id !== "t0").forEach((t) => {
    /* The other teams block a 1 and give up a 2 or 3, which is what people do. */
    const units = mixed(pickableUnits(s, t.roster), rng).sort((a, b) => (b.spot.endsWith("1") ? 1 : 0) - (a.spot.endsWith("1") ? 1 : 0));
    schemes[t.id] = { type: "double", playerId: units[0].id, stealPlayerId: units[3].id, secondPlayerId: units.slice(1).filter((u) => u !== units[3] && (isChampionship(s) || u.position !== units[3].position)).pop().id };
  });
  const next = processSchemes({ ...s, schemes }, rng);
  const p = s.currentPeriod;
  return meta({ ...period(next, "schemes-processed"), rosterLocked: true }, {
    chatLog: s._meta.chatLog.concat({ type: p.type, number: p.number, name: p.name, current: true, nflWeek: s._meta.nflWeek, moves: next._meta.schemeMoves, kickoffs: s._meta.kickoffs }),
  });
}

export function playGames(s, rng = Math.random) {
  const week = s._meta.nflWeek;
  const nfl = s._meta.nfl;
  const won = Object.fromEntries(nfl.flatMap((t, i) => (i % 2 ? [] : rng() < 0.5 ? [[t, "Win"], [nfl[i + 1], "Loss"]] : [[t, "Loss"], [nfl[i + 1], "Win"]])));
  const playerWeeks = { ...s._meta.playerWeeks };
  PLAYOFFS_SAMPLE.forEach((r, i) => {
    if (!nfl.includes(r[1]) || (r[2] !== "Coach" && (!r[5].length || r[4]))) return;
    const [, tds, yards] = r[2] === "Coach" ? [] : any(r[5], rng);
    const line = r[2] === "Coach" ? { result: won[r[1]] } : { passYards: 0, passTds: 0, rushYards: 0, rushTds: 0, recYards: 0, recTds: 0 };
    if (r[2] === "QB") Object.assign(line, { passYards: yards, passTds: tds });
    else if (r[2] === "RB") Object.assign(line, { rushYards: yards, rushTds: tds });
    else if (r[2] !== "Coach") Object.assign(line, { recYards: yards, recTds: tds });
    playerWeeks[idOf(i)] = { ...(playerWeeks[idOf(i)] || {}), [week]: line };
  });
  const statsEntry = {};
  s.teams.filter((t) => t.roster).forEach((t) => {
    statsEntry[t.id] = Object.fromEntries(STARTER_SLOTS.map((slot) => [slot, (playerWeeks[t.roster.starters[slot]] || {})[week] || {}]));
  });
  return meta({ ...period(s, "stats"), statsEntry }, { playerWeeks, won, kickoffs: Object.fromEntries(Object.entries(s._meta.kickoffs).map(([t, k]) => [t, { ...k, at: new Date(Date.now() - 4 * 3600 * 1000).toISOString() }])) });
}

export function finish(s, rng = Math.random) {
  const p = s.currentPeriod;
  const { state, error } = finalizeCurrentPeriod(s, rng);
  if (error) throw new Error(error);
  /* The NFL's own bracket: the winners go on, filled up to the next round's size. */
  const next = PLAYOFF_ROUNDS[p.number];
  const nfl = next ? s._meta.nfl.filter((t) => s._meta.won[t] === "Win").concat(s._meta.nfl.filter((t) => s._meta.won[t] !== "Win")).slice(0, next.nflTeams) : s._meta.nfl;
  return meta(state, {
    pastPeriods: s._meta.pastPeriods.concat({
      type: p.type, number: p.number, name: p.name, nflWeek: s._meta.nflWeek, kickoffs: s._meta.kickoffs, playoffDeal: s._meta.playoffDeal,
      rosters: Object.fromEntries(s.teams.filter((t) => t.roster).map((t) => [t.id, t.roster])), statsEntry: s.statsEntry,
    }),
    chatLog: s._meta.chatLog.map((e) => ({ ...e, current: false })),
    nfl, nflWeek: next ? next.nflWeek : s._meta.nflWeek, kickoffs: next ? games(nfl) : s._meta.kickoffs, playoffDeal: next ? null : s._meta.playoffDeal,
  });
}
