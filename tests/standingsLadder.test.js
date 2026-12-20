/* OQ-51 (Scott, 2026-12-20): a Full Season league's standings ladder is chosen when the
 * league is made - Standard, By 2s, Top 3 Bonus or Custom - and fixed from the first deal.
 * The engine half: which numbers each choice pays, the commissioner's custom ladder
 * checked, and finalize and the mid-week projection paying the same thing. The lock
 * itself is the server's, and tests/server.test.js covers it. */
import { describe, it, expect } from "vitest";
import {
  LADDER,
  cleanLadder,
  currentStandingsPointsArray,
  finalizeCurrentPeriod,
  ladderFor,
  ladderKind,
  projectCurrentPeriod,
  seededRng,
} from "../src/engine/index.js";
import { dealtState, fillStats } from "./helpers/fixtures.js";

const RNG = () => seededRng(51);

const scored = (n, seed, meta) => {
  const s = dealtState(n, seed);
  fillStats(s, s.teams.map((t) => t.id), seed + 1);
  s._meta = { ...(s._meta || {}), ...meta };
  return s;
};

const paid = (state) => state.weeklyResults.slice().sort((a, b) => a.rank - b.rank).map((r) => r.standingsPoints);

describe("ladderFor", () => {
  it("Standard is the team count down to 1", () => {
    expect(ladderFor(LADDER.STANDARD, null, 12)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(ladderFor(LADDER.STANDARD, null, 4)).toEqual([4, 3, 2, 1]);
  });

  it("By 2s doubles every place, keeping the gaps even", () => {
    expect(ladderFor(LADDER.BY_TWOS, null, 12)).toEqual([24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2]);
    expect(ladderFor(LADDER.BY_TWOS, null, 4)).toEqual([8, 6, 4, 2]);
  });

  it("Top 3 Bonus is standard plus 3, 2 and 1 for the top three", () => {
    expect(ladderFor(LADDER.TOP3_BONUS, null, 12)).toEqual([15, 13, 11, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(ladderFor(LADDER.TOP3_BONUS, null, 2)).toEqual([5, 3]);
  });

  it("no preset pays the winner double the runner-up - Scott, 2026-12-20", () => {
    [LADDER.STANDARD, LADDER.BY_TWOS, LADDER.TOP3_BONUS].forEach((k) => {
      [4, 8, 12].forEach((n) => {
        const l = ladderFor(k, null, n);
        expect(l[0]).toBeLessThan(2 * l[1]);
      });
    });
  });

  it("Custom pays the commissioner's numbers, top places first when fewer teams joined", () => {
    const mine = [20, 15, 12, 10, 8, 6, 5, 4, 3, 2, 1, 0];
    expect(ladderFor(LADDER.CUSTOM, mine, 12)).toEqual(mine);
    expect(ladderFor(LADDER.CUSTOM, mine, 8)).toEqual([20, 15, 12, 10, 8, 6, 5, 4]);
  });

  it("a custom ladder too short for the league falls back to standard rather than paying nobody", () => {
    expect(ladderFor(LADDER.CUSTOM, [10, 5], 4)).toEqual([4, 3, 2, 1]);
    expect(ladderFor(LADDER.CUSTOM, null, 3)).toEqual([3, 2, 1]);
  });
});

describe("ladderKind - which ladder a state plays", () => {
  it("a state with no ladder kind plays standard - the artifact, and every league before OQ-51", () => {
    expect(ladderKind({})).toBe(LADDER.STANDARD);
    expect(ladderKind({ _meta: {} })).toBe(LADDER.STANDARD);
    expect(ladderKind({ _meta: { standingsLadder: "nonsense" } })).toBe(LADDER.STANDARD);
  });

  it("an override with no ladder kind is still ignored (OQ-13's rule, kept)", () => {
    expect(currentStandingsPointsArray({ standingsPointsOverride: [9, 9, 9] }, 3)).toEqual([3, 2, 1]);
  });

  it("an override is read when the ladder is custom", () => {
    const s = { standingsPointsOverride: [9, 4, 1], _meta: { standingsLadder: "custom" } };
    expect(currentStandingsPointsArray(s, 3)).toEqual([9, 4, 1]);
  });
});

describe("cleanLadder - the commissioner's choice, checked", () => {
  it("accepts either preset with no numbers", () => {
    expect(cleanLadder("standard", null)).toEqual({ kind: "standard", custom: null });
    expect(cleanLadder("by_twos", [1, 2, 3])).toEqual({ kind: "by_twos", custom: null });
    expect(cleanLadder("top3_bonus", null)).toEqual({ kind: "top3_bonus", custom: null });
    expect(cleanLadder("winner_bonus", null).error).toMatch(/Choose/);
  });

  it("refuses an unknown kind", () => {
    expect(cleanLadder("top_heavy", null).error).toMatch(/Choose/);
  });

  it("needs one number per place, up to the team limit", () => {
    expect(cleanLadder("custom", [5, 4, 3], 4).error).toMatch(/4 places/);
    expect(cleanLadder("custom", [5, 4, 3, 0], 4)).toEqual({ kind: "custom", custom: [5, 4, 3, 0] });
  });

  it("refuses blanks, negatives, fractions and absurd numbers", () => {
    expect(cleanLadder("custom", [5, "", 1], 3).error).toMatch(/needs a number/);
    expect(cleanLadder("custom", [5, -1, -2], 3).error).toMatch(/whole numbers/);
    expect(cleanLadder("custom", [5, 2.5, 1], 3).error).toMatch(/whole numbers/);
    expect(cleanLadder("custom", [5000, 2, 1], 3).error).toMatch(/more than/);
  });

  it("refuses a ladder that pays a lower place more than a higher one", () => {
    expect(cleanLadder("custom", [10, 5, 7], 3).error).toMatch(/no more than the place above/);
    expect(cleanLadder("custom", [10, 5, 5], 3)).toEqual({ kind: "custom", custom: [10, 5, 5] });
  });

  it("refuses a 1st place worth nothing", () => {
    expect(cleanLadder("custom", [0, 0, 0], 3).error).toMatch(/1st place/);
  });
});

describe("finalize and the projection pay the league's ladder", () => {
  it("By 2s and Top 3 Bonus pay what they say", () => {
    expect(paid(finalizeCurrentPeriod(scored(4, 7, { standingsLadder: "by_twos" }), RNG()).state)).toEqual([8, 6, 4, 2]);
    expect(paid(finalizeCurrentPeriod(scored(4, 7, { standingsLadder: "top3_bonus" }), RNG()).state)).toEqual([7, 5, 3, 1]);
  });

  it("Custom: the commissioner's numbers, for the teams that are in", () => {
    const s = scored(3, 9, { standingsLadder: "custom" });
    s.standingsPointsOverride = [20, 15, 12, 10];
    const { state } = finalizeCurrentPeriod(s, RNG());
    expect(paid(state)).toEqual([20, 15, 12]);
  });

  it("the mid-week projection shows exactly what finalize will pay", () => {
    const s = scored(4, 11, { standingsLadder: "custom" });
    s.standingsPointsOverride = [10, 6, 3, 0];
    s.currentPeriod.phase = "schemes-processed";
    const projected = projectCurrentPeriod(s);
    const { state } = finalizeCurrentPeriod(s, RNG());
    projected.rows.forEach((r) => {
      expect(state.weeklyResults.find((w) => w.teamId === r.teamId).standingsPoints).toBe(r.standingsPoints);
    });
    expect(projected.rows.map((r) => r.standingsPoints).sort((a, b) => b - a)).toEqual([10, 6, 3, 0]);
  });
});
