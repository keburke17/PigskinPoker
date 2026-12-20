/* OQ-51, second round (Scott, 2026-12-20): playoffs start in NFL Week 14 to 18, are over
 * by Week 18, and the formats on offer follow the start week and the bracket size - "if
 * you select 8 teams ... week 18 ... it would go 8-1. week 17 would make it 8-4-1". */
import { describe, it, expect } from "vitest";
import {
  advancementOptions, defaultFormat, formatWeeks, formatWords, playoffPlanProblem, playoffStartWeeks, roundsAvailable,
} from "../src/engine/index.js";

const shapes = (b, w) => advancementOptions(b, w).map((o) => o.advancement.join("-"));

describe("the playoff window", () => {
  it("starts in Week 14 to 18", () => {
    expect(playoffStartWeeks()).toEqual([14, 15, 16, 17, 18]);
    expect(roundsAvailable(14)).toBe(5);
    expect(roundsAvailable(18)).toBe(1);
  });

  it("refuses a start before 14 or a format that runs past 18", () => {
    expect(playoffPlanProblem(13, [4, 2, 1])).toMatch(/Week 14 to 18/);
    expect(playoffPlanProblem(18, [4, 2, 1])).toMatch(/leaves 1 week/);
    expect(playoffPlanProblem(17, [4, 2, 1])).toBeNull();
  });

  it("takes only a format on offer - no typing your own (Scott, 2026-12-20)", () => {
    expect(playoffPlanProblem(14, [8, 7, 6, 1])).toMatch(/on offer/);
    expect(playoffPlanProblem(16, [8, 4, 2, 1])).toBeNull();
  });
});

describe("Scott's example: 8 teams in a 12-team league", () => {
  it("Week 18 can only go 8 -> 1", () => {
    expect(shapes(8, 18)).toEqual(["8-1"]);
    expect(defaultFormat(8, 18)).toEqual([8, 1]);
  });

  it("Week 17 offers 8 -> 4 -> 1 first", () => {
    expect(shapes(8, 17)[0]).toBe("8-4-1");
    expect(defaultFormat(8, 17)).toEqual([8, 4, 1]);
    expect(formatWeeks(17, [8, 4, 1])).toEqual([{ week: 17, teams: 8 }, { week: 18, teams: 4 }]);
    expect(formatWords(17, [8, 4, 1])).toBe("Week 17: 8 teams, Week 18: 4 teams, then a champion");
  });

  it("Week 16 starts from halving, 8 -> 4 -> 2 -> 1, with other shapes too", () => {
    expect(defaultFormat(8, 16)).toEqual([8, 4, 2, 1]);
    expect(shapes(8, 16)).toContain("8-4-2-1");
    expect(shapes(8, 16).length).toBeGreaterThan(3);
  });
});

describe("every format offered", () => {
  it("opens with the bracket, ends at 1, shrinks every round, fits by Week 18 and cuts at least a quarter", () => {
    for (let b = 2; b <= 12; b++) {
      for (let w = 14; w <= 18; w++) {
        const options = advancementOptions(b, w);
        expect(options.length).toBeGreaterThan(0);
        options.forEach(({ advancement: a }) => {
          expect(a[0]).toBe(b);
          expect(a[a.length - 1]).toBe(1);
          expect(playoffPlanProblem(w, a)).toBeNull();
          for (let i = 1; i < a.length; i++) expect(a[i - 1] * 3).toBeGreaterThanOrEqual(a[i] * 4);
        });
        expect(options.map((o) => o.advancement.join())).toContain(defaultFormat(b, w).join());
      }
    }
  });

  it("offers nothing outside the window", () => {
    expect(advancementOptions(8, 19)).toEqual([]);
    expect(advancementOptions(1, 15)).toEqual([]);
  });
});
