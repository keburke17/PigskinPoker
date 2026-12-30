/* Grab Bag - Playoffs: every steal gets somebody. OQ-55 (Scott, 2026-12-30: "it needs to be
 * 0"). Three teams is the size it is hardest at - two blocks can shut a position - so every
 * case there is with three is tried, and bigger leagues are sampled. */
import { describe, expect, it } from "vitest";
import { planSteals, seededRng } from "../src/engine/index.js";

const POSITIONS = ["QB", "RB", "WR", "TE"];

/* Every roster a team can hold with every set of picks it can make, one of each kind:
 * which WR it blocks does not matter to who can be stolen, only that it is a WR. */
function everyTeam(separate) {
  const out = [];
  for (const rb of [2, 3]) {
    const holds = { QB: separate ? 2 : 1, TE: separate ? 2 : 1, RB: rb, WR: 5 - rb };
    const units = POSITIONS.flatMap((position) => Array.from({ length: holds[position] }, (_, i) => ({ id: position + i, position })));
    for (const block of [null, ...POSITIONS]) for (const steal of POSITIONS) for (const second of POSITIONS) {
      if (steal === second) continue;
      const used = {};
      const take = (at) => at && at + (used[at] = (used[at] ?? -1) + 1);
      const picks = { block: take(block), steal: take(steal), second: take(second) };
      if (Object.values(picks).every((id) => !id || units.some((u) => u.id === id))) out.push({ units, ...picks });
    }
  }
  return out;
}
const seat = (kinds) => kinds.map((k, i) => {
  const mine = (id) => id && i + id;
  return { id: "t" + i, units: k.units.map((u) => ({ ...u, id: mine(u.id) })), block: mine(k.block), steal: mine(k.steal), second: mine(k.second) };
});

/* What is wrong with a plan, or null. Plain code rather than expect(), for speed. */
function wrongWith(teams, { trades, failed }) {
  if (failed.length) return "failed: " + failed;
  if (new Set(trades.map((t) => t.thief)).size !== teams.length) return "somebody did not steal";
  const robbed = trades.filter((t) => !t.swap).map((t) => t.from);
  if (new Set(robbed).size !== robbed.length) return "robbed twice";
  const got = trades.map((t) => t.get.id);
  if (new Set(got).size !== got.length) return "one player to two teams";
  const blocked = new Set(teams.map((t) => t.block));
  for (const t of trades) {
    const from = teams.find((x) => x.id === t.from);
    if (t.from === t.thief || t.get.position !== t.give.position) return "not a trade";
    if (blocked.has(t.get.id)) return "stole a blocked player";
    if (!from.units.some((u) => u.id === t.get.id)) return "not theirs to give";
    if (!t.swap && trades.some((x) => x.give.id === t.get.id)) return "stole a player being given up";
    if (t.swap && !trades.some((x) => x.swap && x.thief === t.from && x.give.id === t.get.id && x.to === t.thief)) return "a swap with one end";
  }
  return null;
}
const problems = (cases) => {
  const rng = seededRng(3);
  const bad = [];
  let count = 0;
  for (const kinds of cases) {
    const teams = seat(kinds);
    const wrong = wrongWith(teams, planSteals(teams, (u) => (u.id.endsWith("0") ? 3 : 1), rng));
    if (wrong && bad.length < 5) bad.push(wrong + " " + kinds.map((k) => [k.block, k.steal, k.second]).join(" | "));
    count++;
  }
  return { bad, count };
};
function* threes(all) {
  for (let a = 0; a < all.length; a++) for (let b = a; b < all.length; b++) for (let c = b; c < all.length; c++) yield [all[a], all[b], all[c]];
}
function* sample(all, teams, times) {
  const rng = seededRng(teams);
  for (let i = 0; i < times; i++) yield Array.from({ length: teams }, () => all[Math.floor(rng() * all.length)]);
}

describe("every steal gets somebody", () => {
  it("in every case there is with 3 teams", () => {
    const packages = problems(threes(everyTeam(false)));
    expect(packages).toEqual({ bad: [], count: 152096 });
  }, 60000);

  it("in thousands of rounds of every other size", () => {
    for (let n = 3; n <= 12; n++) {
      [false, true].forEach((separate) => expect(problems(sample(everyTeam(separate), n, 1500)).bad).toEqual([]));
    }
  }, 60000);

  it("uses a second choice only when it has to", () => {
    const [team] = everyTeam(false).filter((t) => t.block === "QB0" && t.steal === "TE0" && t.second === "WR0");
    const plan = planSteals(seat([team, team, team]), () => 1, seededRng(1));
    expect(plan.trades.map((t) => [t.swap, t.second, t.get.position])).toEqual(Array(3).fill([true, false, "TE"]));
  });

  it("leans 3 to 1 toward a team's best", () => {
    const rb = { units: ["RB0", "RB1"].map((id) => ({ id, position: "RB" })).concat({ id: "TE0", position: "TE" }) };
    const teams = [{ id: "a", units: [{ id: "x", position: "RB" }], steal: "x" }, { id: "b", ...rb }];
    const rng = seededRng(2);
    let best = 0;
    for (let i = 0; i < 4000; i++) best += planSteals(teams, (u) => (u.id === "RB0" ? 3 : 1), rng).trades[0].get.id === "RB0" ? 1 : 0;
    expect(best / 4000).toBeGreaterThan(0.72);
    expect(best / 4000).toBeLessThan(0.78);
  });
});
