/* Pigskin Poker - the playoff preview: League -> Playoffs before the bracket is filled in
 * (Scott, mockup D of 2026-12-20).
 *
 * READ-ONLY, AND WORKED OUT EVERY TIME. Nothing here is stored and nothing here decides who
 * makes the playoffs - `seedPlayoffBracket` does that, at the finalize before the start week,
 * from the same regular-season order (`seasonOrder`) this reads. This only says what that
 * order looks like today and what the arithmetic still allows.
 *
 * CLINCHED AND ELIMINATED ARE CAUTIOUS ON PURPOSE. A team is called CLINCHED only when it
 * stays in the top N even if it takes the fewest standings points every week left and every
 * team behind it takes the most - which cannot all happen at once, since only one team wins a
 * week. A tie counts against it, because a tie is decided by tiebreakers that are still
 * moving. ELIMINATED is the same in the other direction. So either label can be late, but
 * never wrong: nobody is told they clinched and then misses.
 */

import { currentStandingsPointsArray } from "./scoring.js";
import { playoffLadder, seasonStandingsRows, rankTeamsWithTiebreak, standingsThrough } from "./standings.js";
import { isTable } from "./table.js";

/** The NFL week the open period plays: the server's mapping, else the league's own count. */
function currentNflWeek(state) {
  const meta = Number(state && state._meta ? state._meta.nflWeek : NaN);
  if (Number.isFinite(meta) && meta > 0) return meta;
  const n = Number(state && state.currentPeriod ? state.currentPeriod.number : NaN);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Regular-season week numbers that have results, oldest first. */
function scoredWeeks(state) {
  const set = new Set();
  (state.weeklyResults || []).forEach((r) => {
    if (r.period && r.period.type === "week") set.add(r.period.number);
  });
  return Array.from(set).sort((a, b) => a - b);
}

/** Hottest team over the last three scored weeks: most standings points, then week wins. */
function hottestTeam(state, weeks, placeOf) {
  if (weeks.length < 3) return null;
  const recent = new Set(weeks.slice(-3));
  const byTeam = new Map();
  (state.weeklyResults || []).forEach((r) => {
    if (!r.period || r.period.type !== "week" || !recent.has(r.period.number)) return;
    const t = byTeam.get(r.teamId) || { teamId: r.teamId, points: 0, wins: 0 };
    t.points += r.standingsPoints || 0;
    if (r.rank === 1) t.wins += 1;
    byTeam.set(r.teamId, t);
  });
  const list = Array.from(byTeam.values()).filter((t) => placeOf.has(t.teamId));
  if (!list.length) return null;
  list.sort((a, b) => b.points - a.points || b.wins - a.wins || placeOf.get(a.teamId) - placeOf.get(b.teamId));
  return list[0];
}

/** Biggest climb in the standings over the last three scored weeks, or null if nobody rose. */
function biggestClimb(state, weeks, placeOf) {
  if (weeks.length < 4) return null;
  const before = standingsThrough(state.weeklyResults, { number: weeks[weeks.length - 4] })
    .slice()
    .sort((a, b) => a.rank - b.rank);
  const was = new Map(before.map((r, i) => [r.teamId, i + 1]));
  let best = null;
  placeOf.forEach((now, teamId) => {
    if (!was.has(teamId)) return;
    const gain = was.get(teamId) - now;
    if (gain <= 0) return;
    if (!best || gain > best.gain || (gain === best.gain && now < best.to)) {
      best = { teamId, from: was.get(teamId), to: now, gain };
    }
  });
  return best;
}

/**
 * The race to the playoffs, as it stands.
 *
 * @param {object} state  the hydrated league
 * @returns {null|{
 *   startNflWeek, weeksLeft, bracketSize, ladder, maxPerWeek, minPerWeek,
 *   teams: Array<{ teamId, name, place, points, inNow, clinched, eliminated, toClinch, back }>,
 *   hottest: null|{ teamId, points, wins }, climb: null|{ teamId, from, to, gain }
 * }}
 *   Null once the playoffs have started, for a table, or with no start week (no playoffs).
 *   `toClinch` is the standings points that would lock a team in whatever anyone else does,
 *   null when clinched, out of reach in the weeks left, or out of the race. `back` is how
 *   far a team outside the top N trails the last team in.
 */
export function playoffPreview(state) {
  const cfg = (state && state.playoffConfig) || {};
  if (cfg.started || cfg.completed || isTable(state)) return null;
  const start = Number(cfg.startNflWeek);
  if (!Number.isFinite(start) || start < 1) return null;
  const teams = state.teams || [];
  if (!teams.length) return null;

  const ladder = playoffLadder(state);
  const bracketSize = Math.max(1, Math.min(ladder[0] || 1, teams.length));
  const now = currentNflWeek(state);
  /* The open week is never scored yet - finalize moves the league on to the next one - so
   * it counts among the weeks left. */
  const weeksLeft = now == null ? 0 : Math.max(0, start - now);
  const spArr = currentStandingsPointsArray(state, teams.length).filter((v) => Number.isFinite(v));
  const maxPerWeek = spArr.length ? Math.max(...spArr) : 0;
  const minPerWeek = spArr.length ? Math.max(0, Math.min(...spArr)) : 0;

  const ranked = rankTeamsWithTiebreak(
    seasonStandingsRows(state).map((r) => ({ teamId: r.teamId, teamName: r.teamName, rawScore: r.rawScore, tb: r.tb }))
  )
    .slice()
    .sort((a, b) => a.rank - b.rank);

  const rows = ranked.map((r, i) => ({
    teamId: r.teamId,
    name: r.teamName,
    place: i + 1,
    points: r.rawScore || 0,
    low: (r.rawScore || 0) + minPerWeek * weeksLeft,
    high: (r.rawScore || 0) + maxPerWeek * weeksLeft,
  }));
  const lastIn = rows[bracketSize - 1] || null;

  const out = rows.map((t) => {
    const others = rows.filter((o) => o.teamId !== t.teamId);
    /* Teams that could still finish level with or above this one at its worst. */
    const threats = others.filter((o) => o.high >= t.low).length;
    const clinched = rows.length <= bracketSize || threats < bracketSize;
    /* Teams certain to finish above this one at its best. */
    const ahead = others.filter((o) => o.low > t.high).length;
    const eliminated = !clinched && ahead >= bracketSize;
    let toClinch = null;
    if (!clinched && !eliminated) {
      /* Pass the Nth-best ceiling among the others and nobody can push you out. */
      const ceilings = others.map((o) => o.high).sort((a, b) => b - a);
      const bar = ceilings[bracketSize - 1];
      const need = bar - t.points + 1;
      if (bar != null && need > 0 && need <= maxPerWeek * weeksLeft) toClinch = need;
    }
    return {
      teamId: t.teamId,
      name: t.name,
      place: t.place,
      points: t.points,
      inNow: t.place <= bracketSize,
      clinched,
      eliminated,
      toClinch,
      back: t.place > bracketSize && lastIn ? lastIn.points - t.points : null,
    };
  });

  const placeOf = new Map(out.map((t) => [t.teamId, t.place]));
  const weeks = scoredWeeks(state);
  return {
    startNflWeek: start,
    weeksLeft,
    bracketSize,
    ladder,
    maxPerWeek,
    minPerWeek,
    teams: out,
    hottest: hottestTeam(state, weeks, placeOf),
    climb: biggestClimb(state, weeks, placeOf),
  };
}
