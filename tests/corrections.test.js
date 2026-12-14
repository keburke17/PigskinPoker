/* OQ-45: a scored week re-scored by a stat correction before Thursday 3am.
 * src/engine/corrections.js. */
import { describe, it, expect } from "vitest";
import {
  correctionEffect,
  correctionsOpen,
  finalizeCurrentPeriod,
  rescoreFinishedWeek,
  scoreFinishedWeek,
  seededRng,
} from "../src/engine/index.js";
import { dealtState, setStats } from "./helpers/fixtures.js";

const WEEK1 = { type: "week", number: 1 };
const clone = (x) => JSON.parse(JSON.stringify(x));

function line(qbYards) {
  return {
    Coach: { result: "Loss" },
    QB: { yards: String(qbYards), tds: "0" },
    WR: { yards: "0", tds: "0" },
    RB: { yards: "0", tds: "0" },
    TE: { yards: "0", tds: "0" },
    FLEX: { yards: "0", tds: "0" },
  };
}

/** Three teams scored 30 / 20 / 10 and finalized, with what they played kept aside. */
function scoredWeek() {
  const s = dealtState(3, 7);
  setStats(s, "team_0", line(300));
  setStats(s, "team_1", line(200));
  setStats(s, "team_2", line(100));
  const rosters = Object.fromEntries(s.teams.map((t) => [t.id, clone(t.roster)]));
  const stats = clone(s.statsEntry);
  const { state } = finalizeCurrentPeriod(s, seededRng(1));
  return { state, rosters, stats };
}

describe("scoreFinishedWeek", () => {
  it("reproduces exactly what finalize saved", () => {
    const { state, rosters, stats } = scoredWeek();
    const { rows } = scoreFinishedWeek(state, WEEK1, rosters, stats);
    for (const r of rows) {
      const saved = state.weeklyResults.find((x) => x.teamId === r.teamId);
      expect(r.rawScore).toBe(saved.rawScore);
      expect(r.rank).toBe(saved.rank);
      expect(r.standingsPoints).toBe(saved.standingsPoints);
    }
  });
});

describe("rescoreFinishedWeek", () => {
  it("moves places, standings points, the week win and the season totals", () => {
    const { state, rosters, stats } = scoredWeek();
    const before = Object.fromEntries(state.teams.map((t) => [t.id, clone(t.cumulative)]));
    const corrected = clone(stats);
    corrected.team_1.QB = { yards: "310", tds: "0" }; // 31 - now ahead of team_0's 30

    const out = rescoreFinishedWeek({ state, period: WEEK1, rosters, oldStats: stats, newStats: corrected });
    expect(out.error).toBeUndefined();

    const res = (id) => out.state.weeklyResults.find((r) => r.teamId === id);
    expect(res("team_1").rank).toBe(1);
    expect(res("team_0").rank).toBe(2);
    expect(res("team_1").rawScore).toBe(31);

    const cum = (id) => out.state.teams.find((t) => t.id === id).cumulative;
    expect(cum("team_1").standingsPoints).toBe(before.team_1.standingsPoints + 1);
    expect(cum("team_0").standingsPoints).toBe(before.team_0.standingsPoints - 1);
    expect(cum("team_1").weekWins).toBe(before.team_1.weekWins + 1);
    expect(cum("team_0").weekWins).toBe(before.team_0.weekWins - 1);
    expect(cum("team_2")).toEqual(before.team_2);

    expect(correctionEffect(out.changes)).toBe(
      out.changes.find((c) => c.teamId === "team_1").teamName +
        " move up 2nd to 1st and take the week (2 to 3 standings points); " +
        out.changes.find((c) => c.teamId === "team_0").teamName +
        " drop 1st to 2nd (3 to 2 standings points)."
    );
    // The input is never touched.
    expect(state.weeklyResults.find((r) => r.teamId === "team_1").rank).toBe(2);
  });

  it("changes a score without moving anybody when the order holds", () => {
    const { state, rosters, stats } = scoredWeek();
    const corrected = clone(stats);
    corrected.team_2.QB = { yards: "120", tds: "0" };
    const out = rescoreFinishedWeek({ state, period: WEEK1, rosters, oldStats: stats, newStats: corrected });
    expect(out.state.weeklyResults.find((r) => r.teamId === "team_2").rawScore).toBe(12);
    expect(correctionEffect(out.changes)).toBe("No places change.");
  });

  it("refuses a week whose saved result it cannot reproduce", () => {
    const { state, rosters, stats } = scoredWeek();
    const wrong = clone(stats);
    wrong.team_2.QB = { yards: "150", tds: "0" };
    const out = rescoreFinishedWeek({ state, period: WEEK1, rosters, oldStats: wrong, newStats: stats });
    expect(out.reason).toBe("unreproducible");
    expect(out.state).toBeUndefined();
  });

  /* Playoff rounds take corrections since 2026-12-14 - tests/consolation.test.js. */
  it("refuses a playoff round with no results", () => {
    const { state, rosters, stats } = scoredWeek();
    const out = rescoreFinishedWeek({ state, period: { type: "playoff", number: 1 }, rosters, oldStats: stats, newStats: stats });
    expect(out.reason).toBe("no-results");
  });
});

describe("correctionsOpen", () => {
  const state = { _meta: { correctionsCloseAt: { "week-13": "2026-12-10T08:00:00.000Z" } } };
  it("is open before Thursday 3am and closed after", () => {
    expect(correctionsOpen(state, { type: "week", number: 13 }, Date.parse("2026-12-09T12:00:00Z"))).toBe(true);
    expect(correctionsOpen(state, { type: "week", number: 13 }, Date.parse("2026-12-10T08:00:01Z"))).toBe(false);
  });
  it("is closed for a week with no close time", () => {
    expect(correctionsOpen(state, { type: "week", number: 12 })).toBe(false);
  });
});
