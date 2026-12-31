/* Pigskin Poker - canonical state shape and roster/team lookups.
 * Moved verbatim from PigskinPokerCode.jsx lines 402-472.
 *
 * NOTE ON schemaVersion: still 1, and still the shape the artifact wrote, because
 * Phase 1 deliberately changes no data. Phase 2 introduces the migration chain that
 * reads it (fixes P4). Do not bump this without writing the migration.
 */

import { generatePlayerPool } from "./pool.js";
import { DEFAULT_SCORING, POSITIONS } from "./constants.js";
import { deepClone } from "./helpers.js";

export function createDefaultState() {
  return {
    schemaVersion: 1,
    leagueName: "Pigskin Poker",
    commissionerCode: null,
    teams: [], // {id, name, joinCode, roster:{starters,bench}, cumulative, playoffCumulative}
    playerPool: generatePlayerPool(),
    scoringConfig: deepClone(DEFAULT_SCORING),
    standingsPointsOverride: null, // DEAD since OQ-13 - kept for parity, read by nothing
    currentPeriod: { type: "week", number: 1, phase: "pre-deal" },
    // phase: pre-deal | dealt | schemes-processed | stats | finalized
    schemes: {}, // teamId -> {type:'block'|'steal'|'redraw'|'noaction', position, playerId, submittedAt}
    rosterLocked: false,
    lockedPlayerIds: {}, // playerId -> true (this period)
    statsEntry: {}, // teamId -> { Coach:{result}, QB:{yards,tds}, ... }
    weeklyResults: [], // {id, period, periodLabel, teamId, rank, rawScore, standingsPoints, ...}
    activityLog: [], // {id, period, periodLabel, ts, type, text}
    playoffConfig: {
      bracketSize: 4,
      advancement: [4, 2, 1],
      /* The NFL week the playoffs take over from the regular season, or null for a
       * league that has not set one. Added 2026-09-07 (OQ-16): the bracket now starts
       * itself when that week comes round, so the season does not depend on somebody
       * pressing a button between the last week ending and the next one being dealt.
       *
       * NULL MEANS "NEVER", NOT "SOON". There is no manual start any more, so a league
       * that leaves this unset plays regular weeks until the schedule runs out - which
       * is why the setup screen asks for it and the Playoffs panel says so plainly. */
      startNflWeek: null,
      started: false,
      completed: false,
      currentRoundIndex: 0,
      activeTeamIds: [],
      champion: null,
    },
  };
}

/* ---- roster/team helpers ---- */

/**
 * Is this season still waiting for its first deal? A regular week in pre-deal with no week
 * finished behind it.
 *
 * NOT "is it Week 1". Since OQ-41 (Scott, 2026-11-30) a season that starts in NFL week 13
 * numbers its first week 13, so the week a league opens on is whatever week it picked.
 * Every "before the season starts" question - the setup screen, the invite door, the
 * clock's first deal - asks this instead.
 */
export function isSeasonOpening(state) {
  const p = state && state.currentPeriod;
  /* Grab Bag - Playoffs opens on its first round, not on a week (OQ-55). */
  if (p && state._meta && state._meta.mode === "playoffs") return p.number === (state.playoffConfig.startNflWeek === 20 ? 2 : 1) && p.phase === "pre-deal";
  return !!p && p.type === "week" && p.phase === "pre-deal" && ((state.weeklyResults || []).length === 0);
}

/**
 * Whether a Full Season league's teams are locked in (OQ-47, Scott 2026-12-17): from the
 * first deal on, nobody adds or removes a team - "just like in traditional leagues" - and
 * that INCLUDES after the champion is crowned, until a new season begins. Removing a team
 * erases its whole season, final standings included, and Scott: "if there is a shady
 * commish out there ... people may not have even seen the final standings". Do not open
 * it at season's end; a renewed season starts pre-deal, which unlocks it.
 * A Weekly league (people come and go) and Last Digit are never locked by this.
 */
export function seasonTeamsLocked(state) {
  if (!state) return false;
  const mode = state._meta && state._meta.mode;
  if (mode === "table" || mode === "lastdigit") return false;
  return !isSeasonOpening(state);
}

export function allRosteredPlayerIds(state) {
  const set = new Set();
  state.teams.forEach((t) => {
    const r = t.roster;
    if (!r) return;
    POSITIONS.concat(["FLEX"]).forEach((slot) => {
      if (r.starters[slot]) set.add(r.starters[slot]);
    });
    r.bench.forEach((id) => id && set.add(id));
  });
  return set;
}

export function getPlayer(state, id) {
  if (!id) return null;
  return state.playerPool.find((p) => p.id === id) || null;
}

export function teamRosterPlayerIds(team) {
  if (!team.roster) return [];
  const ids = [];
  POSITIONS.concat(["FLEX"]).forEach((slot) => {
    if (team.roster.starters[slot]) ids.push(team.roster.starters[slot]);
  });
  team.roster.bench.forEach((id) => id && ids.push(id));
  return ids;
}

export function findTeamHoldingPlayer(state, playerId) {
  return state.teams.find((t) => teamRosterPlayerIds(t).includes(playerId)) || null;
}

/* Who may be moved into the FLEX after the deal. The deal itself still only puts a WR
 * or an RB there (deal.js); a manager may then start a TE in it. Scott, 2026-10-26,
 * OQ-33. The artifact said "never a TE" - adding "TE" here is the whole rules change. */
export const FLEX_POSITIONS = ["WR", "RB", "TE"];

/** Whether a player at `position` may sit in starter `slot`. */
export function slotAcceptsPosition(slot, position) {
  if (slot === "FLEX") return FLEX_POSITIONS.includes(position);
  return slot === position;
}

export function slotForPlayer(team, playerId) {
  const r = team.roster;
  for (const slot of POSITIONS.concat(["FLEX"])) {
    if (r.starters[slot] === playerId) return { area: "starters", slot };
  }
  const benchIdx = r.bench.indexOf(playerId);
  if (benchIdx >= 0) return { area: "bench", index: benchIdx };
  return null;
}
