/* Grab Bag - Playoffs: the deal. OQ-55 (Scott, 2026-12-30). See nflPlayoffs.js.
 *
 * TEN PLAYERS A TEAM: a Coach, QB, WR, RB, TE and FLEX start; a QB, a TE and two WR/RBs sit.
 *
 *   - Only NFL teams with a game this round, their QB, TE, WR1-WR3 and RB1-RB2. Never a
 *     WR4 or an RB3. "WR1" is the best HEALTHY receiver: when he is OUT or DOUBTFUL the
 *     next man moves up and is the WR1 for that deal.
 *   - Every team gets one WR1 and one RB1, and every 1 and 2 is dealt before any WR3.
 *   - A WR in the FLEX means an RB in the first bench spot, and the other way round.
 *   - QBs and TEs come as a PACKAGE, the starter and his backup, unless there are at least
 *     twice as many NFL teams playing as fantasy teams. Then everybody gets two different
 *     ones instead. When a backup is all a team has healthy, the hurt man fills the bench.
 *   - Nobody is dealt two WR/RBs from one NFL team while there are teams enough to avoid
 *     it. With four NFL teams left a hand may hold one such pair; with two, a hand splits
 *     3 and 2, and its RB1 and WR1 come from different teams.
 */

import { defaultRng } from "./rng.js";
import { shuffle } from "./helpers.js";
import { isPlayerAvailable } from "./availability.js";
import { kickoffsFor, gameFor } from "./lineupLock.js";
import { playoffRound } from "./nflPlayoffs.js";

/** Most WR/RBs from one NFL team in one hand, by how many NFL teams are playing. */
export const sameTeamCap = (nflTeams) => (nflTeams >= 5 ? 1 : nflTeams === 4 ? 2 : 3);

/** Do quarterbacks and tight ends come with their backups this round? */
export const usesPackages = (nflTeams, fantasyTeams) => nflTeams < 2 * fantasyTeams;

/* How deep each position goes, once the hurt are skipped. */
const DEPTH = { QB: 1, TE: 1, RB: 2, WR: 3 };

const byDepth = (state) => {
  const ranks = (state._meta && state._meta.depthRanks) || {};
  const at = (p) => (Number.isFinite(ranks[p.id]) ? ranks[p.id] : 99);
  return (a, b) => at(a) - at(b);
};

/**
 * This round's players: { nflTeams, cards, backups }. A card is { id, position, team, n }
 * where n is 1 for a WR1. `backups` maps "team|QB" to the man who comes in the package.
 */
export function playoffPool(state) {
  const kickoffs = kickoffsFor(state);
  const playing = (p) => gameFor(kickoffs, p.team) != null;
  const pool = (state.playerPool || []).filter((p) => !p.retired && playing(p));
  const nflTeams = [...new Set(pool.filter((p) => p.position === "Coach").map((p) => p.team))].sort();
  const order = byDepth(state);
  const cards = [];
  const backups = new Map();
  for (const team of nflTeams) {
    const at = (position) => pool.filter((p) => p.team === team && p.position === position).sort(order);
    const coach = at("Coach").find((p) => p.status === "Active") || at("Coach")[0];
    cards.push({ id: coach.id, position: "Coach", team, n: 1 });
    for (const [position, depth] of Object.entries(DEPTH)) {
      const all = at(position);
      const healthy = all.filter((p) => isPlayerAvailable(state, p));
      const hurt = all.filter((p) => !healthy.includes(p));
      /* A quarterback or tight end is always dealt, even from a team with nobody fit. */
      const line = depth === 1 ? healthy.concat(hurt) : healthy;
      line.slice(0, depth).forEach((p, i) => cards.push({ id: p.id, position, team, n: i + 1 }));
      if (depth === 1 && line[1]) backups.set(team + "|" + position, line[1].id);
    }
  }
  return { nflTeams, cards, backups };
}

/**
 * @param {object} state   the hydrated league, with this round's kickoffs in `_meta`
 * @param {string[]} teamIds  the teams still playing
 * @returns {{ rosters, deal: { packages, spots, nflTeams } }|{ error }}
 */
export function dealPlayoffRosters(state, teamIds, rng = defaultRng) {
  const n = teamIds.length;
  const round = playoffRound(state.currentPeriod && state.currentPeriod.number);
  if (!round) return { error: "There is no playoff round to deal." };
  const { nflTeams, cards, backups } = playoffPool(state);
  const m = nflTeams.length;
  /* The NFL's bracket fills in on Monday night, and its file a little after. A round dealt
   * from half of it would leave the rest of the players out for good, so it waits. */
  if (m !== round.nflTeams) {
    return { error: "The NFL schedule has " + m + " of the " + round.nflTeams + " teams in the " + round.name + " round so far." };
  }
  if (m < n) return { error: "There are not enough NFL teams left for " + n + " rosters." };
  const packages = usesPackages(m, n);
  const missing = nflTeams.filter((t) => ["QB", "TE"].some((pos) =>
    !cards.some((c) => c.team === t && c.position === pos) || (packages && !backups.has(t + "|" + pos))
  ));
  if (missing.length) return { error: "The player pool has no quarterback or tight end for " + missing.join(", ") + "." };

  const at = (position, n1) => cards.filter((c) => c.position === position && (!n1 || c.n === n1));
  const cap = sameTeamCap(m);
  const fits = (hand, card) => {
    if (m === 2 && hand.length === 1 && hand[0].team === card.team) return false;
    const count = {};
    hand.concat(card).forEach((c) => { count[c.team] = (count[c.team] || 0) + 1; });
    const v = Object.values(count);
    return Math.max(...v) <= cap && (m !== 4 || v.filter((k) => k > 1).length <= 1);
  };

  let hands = null;
  for (let tries = 0; tries < 4000 && !hands; tries++) {
    const h = teamIds.map(() => []);
    /* One card each from a list, reshuffled until nobody clashes. */
    const pass = (list) => {
      for (let k = 0; k < 300; k++) {
        const l = list();
        if (l.length < n) return false;
        if (h.every((hand, i) => fits(hand, l[i]))) {
          h.forEach((hand, i) => hand.push(l[i]));
          return true;
        }
      }
      return false;
    };
    const left = (position, low) => {
      const used = new Set(h.flat().map((c) => c.id));
      return at(position).filter((c) => !used.has(c.id) && (low ? c.n < 3 : c.n === 3));
    };
    const last = () => {
      const lows = shuffle(left("WR", true).concat(left("RB", true)), rng).slice(0, n);
      return lows.length === n ? lows : shuffle(lows.concat(shuffle(left("WR", false), rng).slice(0, n - lows.length)), rng);
    };
    if (
      pass(() => shuffle(at("WR", 1), rng)) &&
      pass(() => shuffle(at("RB", 1), rng)) &&
      pass(() => shuffle(left("RB", true), rng)) &&
      pass(() => shuffle(left("WR", true), rng)) &&
      pass(last)
    ) hands = h;
  }
  if (!hands) return { error: "There are not enough healthy receivers and running backs to deal this round fairly." };

  const coaches = shuffle(at("Coach"), rng);
  const qbs = shuffle(at("QB"), rng);
  const tes = shuffle(at("TE"), rng);
  const two = (pile, i) => [pile[i].id, packages ? backups.get(pile[i].team + "|" + pile[i].position) : pile[n + i].id];
  const rosters = {};
  const spots = {};
  hands.flat().forEach((c) => { spots[c.id] = c.position + c.n; });
  teamIds.forEach((teamId, i) => {
    const [wr1, rb1, rb, wr, extra] = hands[i].map((c) => c.id);
    const [qb, qb2] = two(qbs, i);
    const [te, te2] = two(tes, i);
    const rbFlex = rng() < 0.5;
    rosters[teamId] = {
      starters: { Coach: coaches[i].id, QB: qb, WR: wr1, RB: rb1, TE: te, FLEX: rbFlex ? rb : wr },
      bench: [qb2, rbFlex ? wr : rb, extra, te2],
    };
  });
  return { rosters, deal: { packages, spots, nflTeams } };
}
