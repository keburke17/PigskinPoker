import { describe, it, expect } from "vitest";
import { playoffPreview } from "../src/engine/index.js";
import { baseState, team } from "./helpers/fixtures.js";

/* Mockup D's league (Scott, 2026-12-20): 12 teams, top 8 make it, playoffs in NFL Week 16,
 * Week 14 open - so Weeks 14 and 15 are left, at up to 12 standings points each. */
const POINTS = [121, 112, 107, 99, 96, 91, 88, 86, 82, 79, 70, 58];

function league({ nflWeek = 14, points = POINTS } = {}) {
  const s = baseState(points.length);
  points.forEach((p, i) => {
    team(s, "team_" + i).cumulative.standingsPoints = p;
  });
  s.playoffConfig = Object.assign({}, s.playoffConfig, {
    startNflWeek: 16,
    bracketSize: 8,
    advancement: [8, 4, 2, 1],
    started: false,
    completed: false,
  });
  s.currentPeriod = { type: "week", number: nflWeek, phase: "dealt" };
  s._meta = Object.assign({}, s._meta, { nflWeek });
  return s;
}

const row = (p, i) => p.teams.find((t) => t.teamId === "team_" + i);

describe("playoffPreview", () => {
  it("counts the open week among the weeks left", () => {
    const p = playoffPreview(league());
    expect(p.weeksLeft).toBe(2);
    expect(p.bracketSize).toBe(8);
    expect(p.maxPerWeek).toBe(12);
    expect(p.minPerWeek).toBe(1);
  });

  it("orders the teams by standings and marks the top 8 as in", () => {
    const p = playoffPreview(league());
    expect(p.teams.map((t) => t.points)).toEqual(POINTS);
    expect(p.teams.filter((t) => t.inNow).length).toBe(8);
    expect(row(p, 8).back).toBe(4);
    expect(row(p, 0).back).toBe(null);
  });

  it("calls a team clinched only when nobody can catch it", () => {
    const p = playoffPreview(league());
    expect([0, 1, 2].map((i) => row(p, i).clinched)).toEqual([true, true, true]);
    expect(row(p, 3).clinched).toBe(false);
  });

  it("says how many standings points lock a team in", () => {
    const p = playoffPreview(league());
    /* 9th can reach 82 + 24 = 106, so 107 is safe. */
    expect(row(p, 3).toClinch).toBe(8);
    expect(row(p, 4).toClinch).toBe(11);
    expect(row(p, 0).toClinch).toBe(null);
  });

  it("calls a team eliminated only when eight teams are certain to finish above it", () => {
    const p = playoffPreview(league());
    expect(row(p, 11).eliminated).toBe(true);
    expect(row(p, 10).eliminated).toBe(false);
    expect(row(p, 9).eliminated).toBe(false);
  });

  it("treats a tie as not yet safe", () => {
    /* 9th could finish exactly level with 3rd's floor: tiebreakers decide, so not clinched. */
    const pts = POINTS.slice();
    pts[2] = 104; // low 106, and 9th's ceiling is 106
    const p = playoffPreview(league({ points: pts }));
    expect(row(p, 2).clinched).toBe(false);
  });

  it("is gone once the playoffs start, and with no start week", () => {
    const s = league();
    s.playoffConfig.started = true;
    expect(playoffPreview(s)).toBe(null);
    const t = league();
    t.playoffConfig.startNflWeek = null;
    expect(playoffPreview(t)).toBe(null);
  });

  it("everyone is clinched when the bracket holds every team", () => {
    const s = league({ points: [10, 8, 6, 4] });
    const p = playoffPreview(s);
    expect(p.bracketSize).toBe(4);
    expect(p.teams.every((t) => t.clinched)).toBe(true);
  });

  it("finds the hottest team and the biggest climb from the last weeks' results", () => {
    const s = league({ points: [0, 0, 0, 0] });
    s.playoffConfig.advancement = [2, 1];
    s.playoffConfig.bracketSize = 2;
    /* Four weeks of results; team_3 is last after week 10 and wins each of the next three. */
    const weekly = {
      10: [4, 3, 2, 1],
      11: [1, 2, 3, 4],
      12: [2, 1, 3, 4],
      13: [1, 3, 2, 4],
    };
    s.weeklyResults = [];
    Object.entries(weekly).forEach(([n, pts]) => {
      const order = pts.map((p, i) => ({ i, p })).sort((a, b) => b.p - a.p);
      pts.forEach((p, i) => {
        s.weeklyResults.push({
          period: { type: "week", number: Number(n) },
          teamId: "team_" + i,
          teamName: "Team " + i,
          standingsPoints: p,
          rank: order.findIndex((o) => o.i === i) + 1,
          tds: 0,
          yards: 0,
        });
      });
    });
    /* Cumulative agrees with the results. */
    [0, 1, 2, 3].forEach((i) => {
      team(s, "team_" + i).cumulative.standingsPoints = Object.values(weekly).reduce((a, pts) => a + pts[i], 0);
    });
    const p = playoffPreview(s);
    expect(p.hottest.teamId).toBe("team_3");
    expect(p.hottest.wins).toBe(3);
    expect(p.climb).toEqual({ teamId: "team_3", from: 4, to: 1, gain: 3 });
  });
});
