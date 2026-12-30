/* Grab Bag - Playoffs: who steals from whom, worked out for the whole league at once.
 * OQ-55 (Scott, 2026-12-30: "i also dont want it to be 'about 0' it needs to be 0").
 *
 * EVERY STEAL GETS SOMEBODY. The first version took the steals one at a time, and since a
 * team can only be robbed once an early steal could use up the one team a later one needed:
 * at least one steal failed in about one round in five. Now:
 *
 *   1. PLANNED TOGETHER. The steals still go in a random order and still lean 3 to 1 toward
 *      each NFL team's WR1 and RB1, but a steal never takes a team that somebody after it
 *      cannot do without.
 *   2. A SWAP WHEN A POSITION IS SHORT. Eight teams hold eight tight ends; if five are given
 *      up, only three are left to steal. The managers left over all gave one up, so they
 *      trade theirs with each other. Nobody is robbed by a swap - both wanted a trade.
 *   3. THE SECOND CHOICE, a different position, when neither can work: every other team
 *      blocked the position, or the only team with one has already been robbed. One block a
 *      team cannot cover two positions, which is why this closes the last gap.
 *
 * tests/nflPlayoffsSteals.test.js tries every case there is with 3 teams. Do not go back to
 * one at a time, and do not drop the second choice as unused: it is rare on purpose.
 *
 * Pure: no roster is touched here. nflPlayoffsSchemes.js carries the plan out.
 */

import { defaultRng } from "./rng.js";
import { shuffle } from "./helpers.js";

/**
 * @param {Array<{id, units: Array<{id, position}>, block?: string, steal?: string, second?: string}>} teams
 *   block / steal / second are unit ids off the team's own units.
 * @param {(unit) => number} weightOf  how likely a unit is to be the one taken
 * @returns {{ trades: Array<{thief, give, get, from, to, second}>, failed: string[] }}
 *   `from` is the team `get` comes off, `to` the team `give` goes to: the same team, except
 *   in a three-way swap. `swap` is true where both sides were giving one up. `failed` lists
 *   teams whose steal could not happen, which takes a pick with no second choice.
 */
export function planSteals(teams, weightOf = () => 1, rng = defaultRng) {
  const first = planWith(teams, new Set(), weightOf, rng);
  if (!first.failed.length) return first;
  /* As few second choices as will do it, the stuck teams' own before anybody else's. */
  const stuck = first.failed;
  const able = shuffle(teams.filter((t) => t.steal && t.second).map((t) => t.id), rng)
    .sort((a, b) => stuck.includes(b) - stuck.includes(a));
  let best = first;
  for (let size = 1; size <= able.length; size++) {
    for (const ids of subsets(able, size)) {
      const plan = planWith(teams, new Set(ids), weightOf, rng);
      if (!plan.failed.length) return plan;
      if (plan.failed.length < best.failed.length) best = plan;
    }
  }
  return best;
}

function* subsets(list, size, from = 0, picked = []) {
  if (picked.length === size) { yield picked; return; }
  for (let i = from; i < list.length; i++) yield* subsets(list, size, i + 1, picked.concat(list[i]));
}

function planWith(teams, onSecond, weightOf, rng) {
  const unitOf = (team, id) => team.units.find((u) => u.id === id);
  const thieves = teams.filter((t) => t.steal).map((t) => ({
    id: t.id, second: onSecond.has(t.id), give: unitOf(t, onSecond.has(t.id) ? t.second : t.steal),
  }));
  const off = new Set(teams.map((t) => t.block).concat(thieves.map((t) => t.give.id)));
  /* What each thief could take, by team. */
  const open = new Map(thieves.map((t) => [t.id, teams.filter((x) => x.id !== t.id)
    .map((x) => ({ team: x.id, units: x.units.filter((u) => u.position === t.give.position && !off.has(u.id)) }))
    .filter((x) => x.units.length)]));
  const wanting = {};
  thieves.forEach((t) => { wanting[t.give.position] = (wanting[t.give.position] || 0) + 1; });
  /* Somebody alone at his position has nobody to swap with, so he comes first. */
  const worth = (t) => (wanting[t.give.position] === 1 ? 100 : 1);

  /* The most that can be done for these thieves without the robbed teams. */
  const bestFor = (list, robbed) => {
    const robber = new Map();
    const seat = (t, seen) => open.get(t.id).some(({ team }) => {
      if (robbed.has(team) || seen.has(team)) return false;
      seen.add(team);
      if (robber.has(team) && !seat(robber.get(team), seen)) return false;
      robber.set(team, t);
      return true;
    });
    return list.slice().sort((a, b) => worth(b) - worth(a)).reduce((sum, t) => sum + (seat(t, new Set()) ? worth(t) : 0), 0);
  };

  const robbed = new Set();
  const steals = [];
  const left = [];
  let waiting = shuffle(thieves, rng);
  let best = bestFor(waiting, robbed);
  while (waiting.length) {
    const [thief, ...rest] = waiting;
    waiting = rest;
    const choices = open.get(thief.id)
      .filter(({ team }) => !robbed.has(team) && worth(thief) + bestFor(rest, new Set(robbed).add(team)) === best)
      .flatMap(({ team, units }) => units.map((unit) => ({ team, unit, weight: weightOf(unit) })));
    if (!choices.length) { left.push(thief); continue; }
    let r = rng() * choices.reduce((sum, c) => sum + c.weight, 0);
    const got = choices.find((c) => (r -= c.weight) < 0) || choices[choices.length - 1];
    robbed.add(got.team);
    best -= worth(thief);
    steals.push({ thief: thief.id, second: thief.second, give: thief.give, get: got.unit, from: got.team, to: got.team });
  }

  const failed = [];
  const swaps = [];
  [...new Set(left.map((t) => t.give.position))].forEach((position) => {
    const group = left.filter((t) => t.give.position === position);
    if (group.length === 1) {
      /* An odd one out: one of the others at this position swaps with him instead. */
      const others = steals.filter((s) => s.give.position === position);
      if (!others.length) { failed.push(group[0].id); return; }
      const partner = others[Math.floor(rng() * others.length)];
      steals.splice(steals.indexOf(partner), 1);
      group.push({ id: partner.thief, second: partner.second, give: partner.give });
    }
    /* In pairs, and a three when the number is odd. */
    while (group.length) {
      const ring = group.splice(0, group.length === 3 ? 3 : 2);
      ring.forEach((t, i) => {
        const giver = ring[(i + 1) % ring.length];
        const taker = ring[(i + ring.length - 1) % ring.length];
        swaps.push({ thief: t.id, second: t.second, give: t.give, get: giver.give, from: giver.id, to: taker.id, swap: true });
      });
    }
  });
  return { trades: steals.concat(swaps), failed };
}
