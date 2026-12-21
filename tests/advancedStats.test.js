/* League -> Advanced Stats (Scott, 2026-12-21). Display only: these pin that the numbers come
 * from what the league saved - the scored week's results, the kept rosters and stat lines,
 * and the record of what each scheme did - and that nothing outside scored regular weeks
 * counts. */
import { describe, expect, it } from "vitest";
import { createDefaultState, dealRosters, emptyCumulative, seededRng } from "../src/engine/index.js";
import { advancedStats, hasAdvancedStats, ordinal, placeAmong } from "../src/engine/advancedStats.js";

const IDS = ["t1", "t2", "t3"];

function result(number, teamId, rawScore, rank, type = "week") {
  return { period: { type, number }, teamId, rawScore, rank };
}

/* Three teams, two scored weeks. In week 2, t3 stole an RB from t1; in week 1, t2 blocked
 * its QB while two other teams were stealing a QB. */
function league() {
  const s = createDefaultState();
  s.teams = IDS.map((id) => ({ id, name: "Team " + id.slice(1), roster: null, cumulative: emptyCumulative(), playoffCumulative: emptyCumulative() }));
  const w1 = dealRosters(s, IDS, seededRng(1)).rosters;
  const w2 = dealRosters(s, IDS, seededRng(2)).rosters;
  const held2 = new Set(Object.values(w2).flatMap((r) => Object.values(r.starters).concat(r.bench)));
  const rb = w1.t1.starters.RB;
  const qb = w1.t2.starters.QB;
  const got = w2.t3.starters.RB;
  const dropped = s.playerPool.find((p) => p.position === "RB" && !held2.has(p.id) && p.id !== rb).id;
  s.currentPeriod = { type: "week", number: 3, phase: "pre-deal" };
  s.weeklyResults = [
    result(1, "t1", 120, 1), result(1, "t2", 90, 2), result(1, "t3", 60, 3),
    result(2, "t2", 110, 1), result(2, "t1", 100, 2), result(2, "t3", 50, 3),
  ];
  s._meta = {
    nflWeek: 3,
    pastPeriods: [
      { type: "week", number: 1, nflWeek: 1, rosters: w1, statsEntry: { t1: { RB: { rushYards: "250" } } } },
      { type: "week", number: 2, nflWeek: 2, rosters: w2, statsEntry: {} },
    ],
    chatLog: [
      { type: "week", number: 1, nflWeek: 1, moves: [{ teamId: "t2", type: "block", position: "QB", playerId: qb, attempts: 2 }] },
      { type: "week", number: 2, nflWeek: 2, moves: [{ teamId: "t3", type: "steal", position: "RB", playerId: dropped, gotId: got, fromTeamId: "t1", skipped: false }] },
    ],
    playerWeeks: {
      [rb]: { 1: { rushYards: 50 }, 2: { rushYards: 80 } },
      [qb]: { 1: { rushYards: 100 } },
      [got]: { 2: { rushYards: 200 } },
      [dropped]: { 2: { rushYards: 50 } },
    },
  };
  return { s, w1, w2, rb, qb, got, dropped };
}

describe("advanced stats", () => {
  it("says nothing until a regular-season week is scored, and nothing for a Weekly league", () => {
    const s = createDefaultState();
    expect(advancedStats(s)).toBeNull();
    expect(hasAdvancedStats(league().s)).toBe(true);
    const { s: weekly } = league();
    weekly._meta.mode = "table";
    expect(hasAdvancedStats(weekly)).toBe(false);
    expect(advancedStats(weekly)).toBeNull();
  });

  it("prices a starter from his team's saved stat line, everyone else from the feed", () => {
    const { s, rb, got } = league();
    expect(got).not.toBe(rb);
    const st = advancedStats(s);
    const p = st.byId[rb];
    /* Week 1 he started for t1, whose line said 250 yards (25.0) - not the feed's 50. */
    expect(p.rows[0]).toMatchObject({ teamId: "t1", area: "starter", points: 25 });
    expect(p.rows[1].points).toBe(8);
    expect(p.avg).toBe(16.5);
    expect(p.best).toMatchObject({ points: 25, label: "Week 1" });
    expect(p.weeks).toBe(2);
    expect(p.on + p.fa).toBe(2);
  });

  it("counts steals and blocks per player, and prices each scheme", () => {
    const { s, qb, got, dropped } = league();
    const st = advancedStats(s);
    expect(st.byId[got].stolen).toBe(1);
    expect(st.byId[qb].blocked).toBe(1);

    const t3 = st.teamById.t3;
    expect(t3.steals).toBe(1);
    expect(t3.stealNet).toBe(15);
    expect(t3.stealsPaid).toBe(1);
    const line = t3.schemeLines[0];
    expect(line.text).toBe("Took " + st.byId[got].name + " (20.0) from Team 1. Gave up " + st.byId[dropped].name + " (5.0).");

    const t2 = st.teamById.t2;
    expect(t2.schemeLines[0].text).toBe("Kept " + st.byId[qb].name + " (10.0). 2 other teams were stealing a QB.");
    expect(t2.blockKept).toBe(10);

    expect(st.teamById.t1.takenFrom).toEqual([{ number: 2, by: "Team 3", name: st.byId[got].name, points: 20 }]);
  });

  it("reads each team's weeks from the saved results", () => {
    const st = advancedStats(league().s);
    const t1 = st.teamById.t1;
    expect(t1).toMatchObject({ total: 220, avg: 110, high: 120, low: 100, wins: 1, topThree: 2, weeksPlayed: 2 });
    expect(t1.results[0]).toMatchObject({ score: 120, rank: 1, of: 3, leagueAvg: 90 });
    expect(st.teamById.t3.lasts).toBe(2);
    expect(st.leagueAvg).toBe(88.3);
    expect(placeAmong(st.teams, "t1", "avg")).toBe("1st");
    expect(placeAmong(st.teams, "t3", "low", "high")).toBe("3rd");
    /* t1 and t2 both won one week: neither is told it leads alone. */
    expect(placeAmong(st.teams, "t1", "wins")).toBe("T-1st");
    expect(placeAmong(st.teams, "t3", "wins")).toBe("3rd");
    const rec = Object.fromEntries(st.league.records.map((r) => [r.label, r]));
    expect(rec["Best week by a team"]).toMatchObject({ who: "Team 1", value: "120.0" });
    expect(rec["Worst week by a team"]).toMatchObject({ who: "Team 3", value: "50.0" });
    expect(rec["Biggest win of a week"]).toMatchObject({ who: "Team 1", value: "+30.0" });
    expect(rec["Most weeks finishing last"]).toMatchObject({ who: "Team 3", value: "2" });
  });

  it("leaves playoff rounds out", () => {
    const { s, w2 } = league();
    s._meta.pastPeriods.push({ type: "playoff", number: 1, nflWeek: 3, rosters: w2, statsEntry: {} });
    s.weeklyResults.push(result(1, "t1", 300, 1, "playoff"));
    const st = advancedStats(s);
    expect(st.weeks.map((w) => w.label)).toEqual(["Week 1", "Week 2"]);
    expect(st.teamById.t1.high).toBe(120);
  });

  it("counts a scored week with no kept rosters for teams, not for players", () => {
    const { s, rb } = league();
    s.weeklyResults.unshift(result(0, "t1", 80, 3), result(0, "t2", 95, 1), result(0, "t3", 85, 2));
    const st = advancedStats(s);
    expect(st.weeks.map((w) => w.number)).toEqual([0, 1, 2]);
    expect(st.playerWeekCount).toBe(2);
    expect(st.teamById.t2).toMatchObject({ weeksPlayed: 3, wins: 2 });
    expect(st.byId[rb].weeks).toBe(2);

    /* And a league whose only scored week kept no rosters still has its team numbers. */
    const { s: bare } = league();
    bare._meta.pastPeriods = [];
    const only = advancedStats(bare);
    expect(only.teamById.t1.total).toBe(220);
    expect(only.players).toEqual([]);
    expect(only.byId[rb].pct).toBe(0);
  });

  it("names places the way the standings do", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  });
});
