/* Pigskin Poker - the playoff picture: who is alive, who is playing for what place, and
 * the final standings (Scott, 2026-11-26 and 2026-12-14).
 *
 * READ-ONLY, AND WORKED OUT EVERY TIME. Nothing here is stored. A playoff round's results
 * carry every team, bracket first (see `rankPlayoffRound` in standings.js), so a team was
 * in a round's bracket exactly when its rank there is within the round's size. From that:
 *
 *   - the teams still alive are the bracket of the round being played;
 *   - a team that MISSED THE CUT was never in round 1's bracket, and a team OUT IN ROUND
 *     n was in round n's bracket and not in round n+1's;
 *   - a team's CONSOLATION TOTAL is its fantasy points in every round it played outside
 *     the bracket - from the week after it went out, or from week one if it missed;
 *   - FINAL PLACES come in groups by how far a team got, and a group never passes the one
 *     above it. The final round is ordered by its own scores. Every other group by its
 *     consolation total, then the score in the week it went out, then where it finished in
 *     the regular season.
 *
 * So a stat correction that moves a score moves every one of these with it.
 */

import { periodScoreRows, playoffRoundCount, playoffRoundSize, rankPlayoffRound, seasonOrder } from "./standings.js";

/**
 * The whole playoff picture.
 *
 * @param {object} state  the hydrated league
 * @param {object} [opts]
 * @param {boolean} [opts.live=true]  count the open round's scores so far
 * @returns {null|{
 *   started, completed, rounds, round, roundSize, nextSize, champion,
 *   groups: Array<{ kind: 'alive'|'final'|'out'|'missed', round, from, to, teams: Array }>,
 *   places: Array, byTeam: Object
 * }}
 *   Each team: { teamId, name, seasonPlace, kind, outRound, total, weekScore,
 *   outScore, place, rounds: { [n]: { score, inBracket } } }
 */
export function playoffPicture(state, { live = true } = {}) {
  const cfg = state && state.playoffConfig;
  if (!cfg || !cfg.started) return null;
  const teams = state.teams || [];
  const order = seasonOrder(state);
  const seasonPlace = new Map(order.map((id, i) => [id, i + 1]));
  const rounds = playoffRoundCount(state);

  /* Every playoff round's scores, finished and open. */
  const byRound = new Map();
  (state.weeklyResults || []).forEach((r) => {
    if (!r.period || r.period.type !== "playoff") return;
    if (!byRound.has(r.period.number)) byRound.set(r.period.number, new Map());
    byRound.get(r.period.number).set(r.teamId, { score: r.rawScore, rank: r.rank });
  });
  const open = !cfg.completed && state.currentPeriod && state.currentPeriod.type === "playoff"
    ? state.currentPeriod.number
    : null;
  const openDealt = open != null && state.currentPeriod.phase !== "pre-deal";
  if (open != null && !byRound.has(open)) {
    const scores = new Map();
    if (live && openDealt) {
      rankPlayoffRound(state, periodScoreRows(state), cfg.activeTeamIds || []).forEach((r) =>
        scores.set(r.teamId, { score: r.rawScore, rank: r.rank, live: true })
      );
    }
    byRound.set(open, scores);
  }
  const roundNumbers = Array.from(byRound.keys()).sort((a, b) => a - b);
  const lastRound = roundNumbers.length ? roundNumbers[roundNumbers.length - 1] : 1;

  /* Who was in each round's bracket. */
  const bracketOf = (n) => {
    if (n === open) return new Set(cfg.activeTeamIds || []);
    const size = playoffRoundSize(state, n);
    const set = new Set();
    (byRound.get(n) || new Map()).forEach((v, id) => {
      if (v.rank <= size) set.add(id);
    });
    return set;
  };
  const brackets = new Map(roundNumbers.map((n) => [n, bracketOf(n)]));
  if (!brackets.size) brackets.set(1, new Set(cfg.activeTeamIds || []));

  const byTeam = {};
  teams.forEach((t) => {
    const per = {};
    let total = 0;
    let lastIn = 0;
    roundNumbers.forEach((n) => {
      const v = (byRound.get(n) || new Map()).get(t.id);
      const inBracket = brackets.get(n).has(t.id);
      if (inBracket) lastIn = n;
      per[n] = { score: v ? v.score : null, inBracket, live: !!(v && v.live) };
      if (!inBracket && v) total += v.score;
    });
    const stillIn = open != null ? brackets.get(open).has(t.id) : false;
    const inFinal = cfg.completed && lastIn === lastRound;
    const kind = stillIn ? "alive" : inFinal ? "final" : lastIn === 0 ? "missed" : "out";
    byTeam[t.id] = {
      teamId: t.id,
      name: t.name,
      seasonPlace: seasonPlace.get(t.id) || teams.length,
      kind,
      outRound: kind === "out" ? lastIn : null,
      total: Math.round(total * 10) / 10,
      weekScore: open != null && per[open] ? per[open].score : null,
      outScore: kind === "out" && per[lastIn] ? per[lastIn].score || 0 : null,
      finalRank: inFinal ? ((byRound.get(lastRound) || new Map()).get(t.id) || {}).rank || 99 : null,
      rounds: per,
    };
  });

  /* The groups, best first. */
  const groupKey = (x) => (x.kind === "alive" || x.kind === "final" ? 100 : x.kind === "out" ? x.outRound : 0);
  const keys = Array.from(new Set(Object.values(byTeam).map(groupKey))).sort((a, b) => b - a);
  const groups = [];
  let place = 1;
  keys.forEach((k) => {
    const list = Object.values(byTeam).filter((x) => groupKey(x) === k);
    if (k === 100) {
      list.sort((a, b) =>
        a.kind === "final"
          ? a.finalRank - b.finalRank
          : ((b.weekScore || 0) - (a.weekScore || 0)) || (a.seasonPlace - b.seasonPlace)
      );
    } else {
      list.sort((a, b) =>
        (b.total - a.total) || ((b.outScore || 0) - (a.outScore || 0)) || (a.seasonPlace - b.seasonPlace)
      );
    }
    list.forEach((x, i) => {
      x.place = place + i;
    });
    groups.push({
      kind: list[0].kind === "final" ? "final" : list[0].kind,
      round: k === 100 ? (open != null ? open : lastRound) : k || null,
      from: place,
      to: place + list.length - 1,
      teams: list,
    });
    place += list.length;
  });

  const round = open != null ? open : lastRound;
  const ladder = Array.isArray(cfg.advancement) ? cfg.advancement : [];
  return {
    started: true,
    completed: !!cfg.completed,
    rounds,
    round,
    roundDealt: openDealt,
    roundSize: playoffRoundSize(state, round),
    nextSize: ladder[round] != null ? ladder[round] : 1,
    champion: cfg.completed ? cfg.champion || null : null,
    groups,
    places: groups.reduce((all, g) => all.concat(g.teams), []),
    byTeam,
  };
}

/**
 * The teams outside the bracket as they stood in one round, in the groups they play in
 * (Scott, 2026-12-30: "they should be ... playing for 5th 6th 7th and 8th. not play
 * against the ones already in there"). Same order as `playoffPicture`, but counting only
 * the rounds up to `number`, so the Week screen can show a finished round as it was.
 *
 * @returns {Array<{ kind: 'out'|'missed', round: number|null, from, to,
 *   teams: Array<{ teamId, total, place }> }>}  best group first
 */
export function consolationGroups(state, number) {
  const pic = playoffPicture(state);
  if (!pic) return [];
  const byRound = new Map();
  let alive = 0;
  Object.values(pic.byTeam).forEach((x) => {
    let total = 0;
    let lastIn = 0;
    Object.keys(x.rounds).map(Number).filter((n) => n <= number).forEach((n) => {
      const v = x.rounds[n];
      if (v.inBracket) lastIn = Math.max(lastIn, n);
      else if (v.score != null) total += v.score;
    });
    if (lastIn === number) {
      alive++;
      return;
    }
    if (!byRound.has(lastIn)) byRound.set(lastIn, []);
    byRound.get(lastIn).push({
      teamId: x.teamId,
      total: Math.round(total * 10) / 10,
      outScore: lastIn ? x.rounds[lastIn].score || 0 : 0,
      seasonPlace: x.seasonPlace,
    });
  });
  let place = alive + 1;
  return Array.from(byRound.keys()).sort((a, b) => b - a).map((k) => {
    const teams = byRound.get(k)
      .sort((a, b) => (b.total - a.total) || (b.outScore - a.outScore) || (a.seasonPlace - b.seasonPlace))
      .map((x, i) => ({ teamId: x.teamId, total: x.total, place: place + i }));
    const from = place;
    place += teams.length;
    return { kind: k ? "out" : "missed", round: k || null, from, to: place - 1, teams };
  });
}

/** "5th - 8th", or "5th" for a group of one. */
export function placeRange(g) {
  return placeWord(g.from) + (g.to > g.from ? " - " + placeWord(g.to) : "");
}

/** "Out in Round 1 - playing for 5th - 8th": a group's heading, on every screen. */
export function playoffGroupTitle(g) {
  const range = placeRange(g);
  if (g.kind === "missed") return "Missed the cut - playing for " + range;
  if (g.kind === "out") return "Out in Round " + g.round + " - playing for " + range;
  return range;
}

/** "3rd", "12th". */
export function placeWord(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
