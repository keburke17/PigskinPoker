/* Pigskin Poker - roster dealing.
 * Moved from PigskinPokerCode.jsx lines 476-549. The `rng` parameter replaced the
 * internal Math.random calls (lines 534-535) and the shuffles.
 *
 * ONE RULE CHANGED SINCE, and it is a real one - SCOTT'S RULING OF 2026-09-08 (OQ-25):
 * a player whose NFL team has no game this week is not dealt. He was, before; he scored a
 * guaranteed nothing, and no scheme could fix it because the free agents he might be
 * swapped for were just as likely to be sitting out too.
 *
 * WHAT THAT COSTS, so nobody rediscovers it as a bug: in the thick of the bye season the
 * dealable pool is about a sixth smaller, and it is thinnest at Coach and QB where each
 * NFL team contributes exactly one - 32 becomes 26. Every team still gets a full hand;
 * there is simply less variety in those weeks.
 *
 * The question is asked in ONE place, `isPlayerAvailable` - see src/engine/availability.js
 * for why it is derived from the schedule rather than written onto anybody's status, and
 * for the two cases where "we do not know" deliberately deals the player anyway.
 *
 * AND A SECOND - SCOTT'S RULING OF 2026-10-26 (OQ-32): each NFL team's top healthy RB and
 * WR that week is THREE TIMES AS LIKELY to be dealt as anyone else at his position (twice
 * until OQ-38, Scott 2026-11-12). "Top
 * healthy" is the best depth-chart rank among the players who can be dealt this week, so
 * when a team's RB1 is out his RB2 gets the better odds. QB, TE and Coach are untouched -
 * the pool carries one of each per NFL team, so every one of them is already the top man
 * - and, until OQ-36 below, so were redraws. A player the commissioner added by hand has no depth-chart rank
 * and takes the normal odds. `TOP_OF_CHART_WEIGHT` is the whole dial: set it to 1 and the
 * deal is exactly the even shuffle it was before, down to the random numbers it draws.
 */

import { defaultRng } from "./rng.js";
import { shuffle } from "./helpers.js";
import { byeCountAt, isPlayerAvailable } from "./availability.js";
import { isNflPlayoffs } from "./nflPlayoffs.js";
import { dealPlayoffRosters } from "./nflPlayoffsDeal.js";

/* "(26)" in front of a pool screen showing 32 active quarterbacks is how a commissioner
 * loses an evening. When byes are the reason, the message says so. */
const shortfall = (state, position, count) => {
  const byes = byeCountAt(state, position);
  return (
    count +
    (byes ? ", with " + byes + " more on a bye this week" : "")
  );
};

/* OQ-32. How much likelier a team's top healthy RB or WR is to be dealt than anyone else.
 * 2 from 2026-10-26; 3 since OQ-38 (Scott, 2026-11-12), for the deal, steals and redraws
 * alike - this one dial drives all three. */
export const TOP_OF_CHART_WEIGHT = 3;
const WEIGHTED_POSITIONS = new Set(["RB", "WR"]);

/** The ids of each NFL team's best-ranked player among `players` (one position, all
 * dealable). Players without a depth-chart rank neither get the odds nor take them away. */
export function topOfChartIds(state, players) {
  const ranks = (state._meta && state._meta.depthRanks) || {};
  const best = new Map();
  for (const p of players) {
    const rank = ranks[p.id];
    if (!Number.isFinite(rank)) continue;
    const held = best.get(p.team);
    if (!held || rank < held.rank) best.set(p.team, { rank, ids: [p.id] });
    else if (rank === held.rank) held.ids.push(p.id);
  }
  return new Set([...best.values()].flatMap((b) => b.ids));
}

/* The pile is dealt from the END, so the players most likely to go first sort last. Each
 * player draws a key of rng()^(1/weight) and the pile is ordered by it - the standard way
 * to shuffle with weights, one random number per player. With nobody weighted it falls
 * back to the plain shuffle, so a league without depth ranks (parity, the demo, every
 * hand-built pool) deals byte-for-byte as it always has. */
function dealPile(state, pos, players, rng) {
  const ids = players.map((p) => p.id);
  const top = WEIGHTED_POSITIONS.has(pos) && TOP_OF_CHART_WEIGHT !== 1
    ? topOfChartIds(state, players)
    : new Set();
  if (top.size === 0) return shuffle(ids, rng);
  return ids
    .map((id) => ({ id, key: Math.pow(rng(), 1 / (top.has(id) ? TOP_OF_CHART_WEIGHT : 1)) }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.id);
}

/* OQ-36, Scott 2026-11-05: Steal and Redraw lean the same way the deal does. Picks ONE
 * of `candidates` (players at `pos`, each with an `id`), with each NFL team's top
 * healthy RB or WR TOP_OF_CHART_WEIGHT times as likely as anyone else.
 *
 * "Top" is measured against the WHOLE week's available pool at that position - the same
 * set the deal ranks - not against `candidates`. Otherwise a team's RB2 would become its
 * "1" for a steal simply because the real RB1 sits in the free agents, and the lean would
 * favour whoever happened to be left rather than the players the depth chart rates.
 *
 * With nobody weighted among the candidates it is exactly the old even pick - one rng()
 * call, floor(rng() * n) - so parity and every pool without depth ranks draw the same
 * random numbers they always did. Do not "simplify" that branch away. */
export function pickWeighted(state, pos, candidates, rng = defaultRng) {
  if (candidates.length === 0) return null;
  const even = () => candidates[Math.floor(rng() * candidates.length)];
  if (!WEIGHTED_POSITIONS.has(pos) || TOP_OF_CHART_WEIGHT === 1) return even();
  const pool = (state.playerPool || []).filter((p) => p.position === pos && isPlayerAvailable(state, p));
  const top = topOfChartIds(state, pool);
  if (!candidates.some((c) => top.has(c.id))) return even();
  const weightOf = (c) => (top.has(c.id) ? TOP_OF_CHART_WEIGHT : 1);
  const total = candidates.reduce((sum, c) => sum + weightOf(c), 0);
  let r = rng() * total;
  for (const c of candidates) {
    r -= weightOf(c);
    if (r < 0) return c;
  }
  return candidates[candidates.length - 1];
}

export function dealRosters(state, teamIds, rng = defaultRng) {
  /* Grab Bag - Playoffs has a deal of its own (OQ-55). */
  if (isNflPlayoffs(state)) return dealPlayoffRosters(state, teamIds, rng);
  const pool = state.playerPool;
  const canPlay = (p, pos) => p.position === pos && isPlayerAvailable(state, p);
  const activeByPos = {
    Coach: pool.filter((p) => canPlay(p, "Coach")),
    QB: pool.filter((p) => canPlay(p, "QB")),
    WR: pool.filter((p) => canPlay(p, "WR")),
    RB: pool.filter((p) => canPlay(p, "RB")),
    TE: pool.filter((p) => canPlay(p, "TE")),
  };
  /* OQ-53. Holding the injured out must never be the reason a week cannot be dealt. The
   * pool carries one QB and one TE per NFL team, so a 12-team league in the bye season
   * needs 24 of perhaps 26 - two or three hurt quarterbacks and the deal would refuse. At
   * a position where that happens the injured go back in, for this deal only. */
  for (const pos of Object.keys(activeByPos)) {
    if (activeByPos[pos].length < teamIds.length * 2) {
      activeByPos[pos] = pool.filter(
        (p) => p.position === pos && isPlayerAvailable(state, p, { injuries: false })
      );
    }
  }
  const available = {
    Coach: shuffle(activeByPos.Coach.map((p) => p.id), rng),
    QB: shuffle(activeByPos.QB.map((p) => p.id), rng),
    WR: dealPile(state, "WR", activeByPos.WR, rng),
    RB: dealPile(state, "RB", activeByPos.RB, rng),
    TE: shuffle(activeByPos.TE.map((p) => p.id), rng),
  };
  const need = {
    Coach: teamIds.length * 2,
    QB: teamIds.length * 2,
    TE: teamIds.length * 2,
  };
  // WR/RB need depends on random FLEX assignment (min 2 each guaranteed, up to 4 if
  // both flexes go one way)
  const minWR = teamIds.length * 2;
  const minRB = teamIds.length * 2;
  if (available.Coach.length < need.Coach) {
    return {
      error:
        "Not enough available Coaches (" +
        shortfall(state, "Coach", available.Coach.length) +
        ") to deal " +
        teamIds.length +
        " team(s). Add more Coaches to the player pool or mark fewer as OUT/IR/BYE.",
    };
  }
  if (available.QB.length < need.QB) {
    return {
      error:
        "Not enough available QBs (" +
        shortfall(state, "QB", available.QB.length) +
        ") to deal " +
        teamIds.length +
        " team(s). Add more QBs to the player pool.",
    };
  }
  if (available.TE.length < need.TE) {
    return {
      error:
        "Not enough available TEs (" +
        shortfall(state, "TE", available.TE.length) +
        ") to deal " +
        teamIds.length +
        " team(s). Add more TEs to the player pool.",
    };
  }
  if (available.WR.length < minWR) {
    return {
      error:
        "Not enough available WRs (" +
        shortfall(state, "WR", available.WR.length) +
        ") to deal " +
        teamIds.length +
        " team(s).",
    };
  }
  if (available.RB.length < minRB) {
    return {
      error:
        "Not enough available RBs (" +
        shortfall(state, "RB", available.RB.length) +
        ") to deal " +
        teamIds.length +
        " team(s).",
    };
  }

  const take = (pos) => {
    if (available[pos].length === 0) return null;
    return available[pos].pop();
  };

  const rosters = {};
  const order = shuffle(teamIds.slice(), rng);
  for (const teamId of order) {
    const starterCoach = take("Coach");
    const benchCoach = take("Coach");
    const starterQB = take("QB");
    const benchQB = take("QB");
    const starterWR = take("WR");
    const benchWR = take("WR");
    const starterRB = take("RB");
    const benchRB = take("RB");
    const starterTE = take("TE");
    const benchTE = take("TE");
    const starterFlexPos = rng() < 0.5 ? "WR" : "RB";
    const benchFlexPos = rng() < 0.5 ? "WR" : "RB";
    const starterFlex = take(starterFlexPos);
    const benchFlex = take(benchFlexPos);

    if (
      !starterCoach ||
      !benchCoach ||
      !starterQB ||
      !benchQB ||
      !starterWR ||
      !benchWR ||
      !starterRB ||
      !benchRB ||
      !starterTE ||
      !benchTE ||
      !starterFlex ||
      !benchFlex
    ) {
      return {
        error:
          "Ran out of available players while dealing rosters (pool exhausted partway " +
          "through). Add more players at the affected position(s) or reduce the number " +
          "of teams. Players whose NFL team has no game this week are not dealt.",
      };
    }

    rosters[teamId] = {
      starters: {
        Coach: starterCoach,
        QB: starterQB,
        WR: starterWR,
        RB: starterRB,
        TE: starterTE,
        FLEX: starterFlex,
      },
      bench: [benchCoach, benchQB, benchWR, benchRB, benchTE, benchFlex],
    };
  }
  return { rosters };
}
