/* OQ-53, Scott 2026-12-20: Out and Doubtful players are not dealt - unless they are
 * coming back this week.
 *
 * "OUT or Doubtful players should not be in the deal. but if they are labeled as OUT from
 * a week prior and will play the following week, i want them in the deal."
 *
 * The deal is Tuesday and the NFL's new report is Wednesday, so the rule reads TWO
 * sources and holds a player out only when both agree: the official tag he carries into
 * the week, and the unofficial injury news as it stands now. Tested here:
 *   - the official tag coming in (this week's once given, else last week's);
 *   - the news letting a returning player back in, and never keeping anyone out alone;
 *   - no news at all: the official tag decides alone;
 *   - all three doors - deal, redraw, steal;
 *   - a position too thin to deal without the injured gets them back, for that deal.
 */

import { describe, expect, it } from "vitest";
import {
  dealRosters,
  heldOutByInjury,
  isPlayerAvailable,
  newsSaysHurt,
  officialStatusComingIn,
  processSchemes,
  seededRng,
} from "../src/engine/index.js";

const PLAYING = { at: "2026-11-15T18:00:00.000Z", opp: "OPP", home: true };
const TEAMS = ["Chicago Bears", "Detroit Lions", "Green Bay Packers", "Minnesota Vikings"];

const pool = () => {
  const out = [];
  let n = 1;
  for (const team of TEAMS) {
    for (const [position, count] of [["Coach", 1], ["QB", 1], ["RB", 2], ["WR", 2], ["TE", 1]]) {
      for (let i = 0; i < count; i++) {
        out.push({ id: "p" + n, name: team + " " + position + " " + n, position, team, status: "Active" });
        n++;
      }
    }
  }
  return out;
};

/* NFL week 11 being dealt; week 10 was last week. */
const state = ({ injuries = {}, injuryNews = {}, nflWeek = 11 } = {}) => ({
  playerPool: pool(),
  teams: [],
  _meta: {
    nflWeek,
    kickoffs: Object.fromEntries(TEAMS.map((t) => [t, PLAYING])),
    injuries,
    injuryNews,
  },
});

const qbOf = (s, team) => s.playerPool.find((p) => p.team === team && p.position === "QB");
const BEARS_QB = "p2";
/* Somebody else on the news, so the league "has news" and its silence means healthy. */
const OTHER_NEWS = { p99: { status: "Questionable" } };

describe("the official tag a player carries into the week", () => {
  it("is last week's while this week's report has not started", () => {
    const s = state({ injuries: { [BEARS_QB]: { 10: { status: "Out" } } } });
    expect(officialStatusComingIn(s, qbOf(s, "Chicago Bears"))).toBe("Out");
  });

  it("is this week's once the NFL has given one", () => {
    const s = state({ injuries: { [BEARS_QB]: { 10: { status: "Out" }, 11: { status: "Questionable" } } } });
    expect(officialStatusComingIn(s, qbOf(s, "Chicago Bears"))).toBe("Questionable");
  });

  it("stays last week's while he is on this week's report with no designation yet", () => {
    const s = state({ injuries: { [BEARS_QB]: { 10: { status: "Doubtful" }, 11: { status: null, practice: { x: "DNP" } } } } });
    expect(officialStatusComingIn(s, qbOf(s, "Chicago Bears"))).toBe("Doubtful");
  });

  it("is nothing once this week's report has started without him", () => {
    const s = state({ injuries: { [BEARS_QB]: { 10: { status: "Out" } }, p9: { 11: { status: "Questionable" } } } });
    expect(officialStatusComingIn(s, qbOf(s, "Chicago Bears"))).toBe(null);
  });

  it("never applies to a Coach", () => {
    const s = state({ injuries: { p1: { 10: { status: "Out" } } } });
    expect(officialStatusComingIn(s, s.playerPool[0])).toBe(null);
  });
});

describe("both sources have to agree", () => {
  const OUT_LAST_WEEK = { [BEARS_QB]: { 10: { status: "Out" } } };

  it("holds out a player Out last week whom the news still has Out", () => {
    const s = state({ injuries: OUT_LAST_WEEK, injuryNews: { [BEARS_QB]: { status: "Out" } } });
    expect(heldOutByInjury(s, qbOf(s, "Chicago Bears"))).toBe(true);
    expect(isPlayerAvailable(s, qbOf(s, "Chicago Bears"))).toBe(false);
  });

  it("holds out Doubtful, and a reserve list, the same way", () => {
    const d = state({ injuries: { [BEARS_QB]: { 10: { status: "Doubtful" } } }, injuryNews: { [BEARS_QB]: { status: "Doubtful" } } });
    expect(heldOutByInjury(d, qbOf(d, "Chicago Bears"))).toBe(true);
    const ir = state({ injuries: OUT_LAST_WEEK, injuryNews: { [BEARS_QB]: { status: "Injured Reserve" } } });
    expect(heldOutByInjury(ir, qbOf(ir, "Chicago Bears"))).toBe(true);
  });

  /* The half of Scott's sentence the second source exists for. */
  it("deals a player Out last week whom the news has dropped - he is coming back", () => {
    const s = state({ injuries: OUT_LAST_WEEK, injuryNews: OTHER_NEWS });
    expect(newsSaysHurt(s, qbOf(s, "Chicago Bears"))).toBe(false);
    expect(heldOutByInjury(s, qbOf(s, "Chicago Bears"))).toBe(false);
  });

  it("deals a player Out last week whom the news has down as Questionable or day-to-day", () => {
    for (const status of ["Questionable", "Day-To-Day", "Probable"]) {
      const s = state({ injuries: OUT_LAST_WEEK, injuryNews: { [BEARS_QB]: { status } } });
      expect(heldOutByInjury(s, qbOf(s, "Chicago Bears"))).toBe(false);
    }
  });

  it("never holds anyone out on the news alone", () => {
    const s = state({ injuryNews: { [BEARS_QB]: { status: "Out" } } });
    expect(heldOutByInjury(s, qbOf(s, "Chicago Bears"))).toBe(false);
  });

  it("deals Questionable, whatever the news says", () => {
    const s = state({ injuries: { [BEARS_QB]: { 10: { status: "Questionable" } } }, injuryNews: { [BEARS_QB]: { status: "Out" } } });
    expect(heldOutByInjury(s, qbOf(s, "Chicago Bears"))).toBe(false);
  });

  it("lets the official tag decide alone when the league has no news at all", () => {
    const s = state({ injuries: OUT_LAST_WEEK, injuryNews: {} });
    expect(newsSaysHurt(s, qbOf(s, "Chicago Bears"))).toBe(null);
    expect(heldOutByInjury(s, qbOf(s, "Chicago Bears"))).toBe(true);
  });

  it("holds nobody out in a state with no report - the artifact's, and every fixture", () => {
    const s = { playerPool: pool(), teams: [] };
    expect(s.playerPool.every((p) => !heldOutByInjury(s, p))).toBe(true);
  });
});

const HURT = (ids) => ({
  injuries: Object.fromEntries(ids.map((id) => [id, { 10: { status: "Out" } }])),
  injuryNews: Object.fromEntries(ids.map((id) => [id, { status: "Out" }])),
});
const dealtIds = (res) =>
  Object.values(res.rosters).flatMap((r) => Object.values(r.starters).concat(r.bench));

describe("door one: the deal", () => {
  it("never deals a held-out player", () => {
    /* One team needs 2 QBs of the 4; the Bears' is hurt. Over many deals he never comes. */
    const s = state(HURT([BEARS_QB]));
    for (let seed = 1; seed <= 40; seed++) {
      const res = dealRosters(s, ["t1"], seededRng(seed));
      expect(res.error).toBeUndefined();
      expect(dealtIds(res)).not.toContain(BEARS_QB);
    }
  });

  /* Two teams need all four QBs. Holding one out would refuse the whole week - so he goes
   * back in, at that position only, and the week is dealt. */
  it("puts the injured back in at a position too thin to deal without them", () => {
    const s = state(HURT([BEARS_QB]));
    const res = dealRosters(s, ["t1", "t2"], seededRng(3));
    expect(res.error).toBeUndefined();
    expect(dealtIds(res)).toContain(BEARS_QB);
  });
});

/* A dealt league built by hand: each team holds its own NFL team's players. */
const dealtLeague = (over) => {
  const s = state(over);
  const at = (team, position, i = 0) => s.playerPool.filter((p) => p.team === team && p.position === position)[i].id;
  const hand = (team) => ({
    starters: { Coach: at(team, "Coach"), QB: at(team, "QB"), WR: at(team, "WR"), RB: at(team, "RB"), TE: at(team, "TE"), FLEX: at(team, "WR", 1) },
    bench: [],
  });
  s.teams = [
    { id: "t1", name: "One", roster: hand("Chicago Bears") },
    { id: "t2", name: "Two", roster: hand("Detroit Lions") },
  ];
  s.currentPeriod = { type: "week", number: 11, phase: "dealt" };
  s.activityLog = [];
  return s;
};

describe("doors two and three: redraw and steal", () => {
  it("a redraw never lands on a held-out player", () => {
    /* Free-agent QBs are the Packers' and the Vikings'; the Packers' is hurt. */
    const packersQB = "p16";
    const vikingsQB = "p23";
    expect(qbOf(dealtLeague(), "Green Bay Packers").id).toBe(packersQB);
    expect(qbOf(dealtLeague(), "Minnesota Vikings").id).toBe(vikingsQB);
    for (let seed = 1; seed <= 12; seed++) {
      const s = dealtLeague(HURT([packersQB]));
      s.schemes = { t1: { type: "redraw", position: "QB", playerId: s.teams[0].roster.starters.QB } };
      const next = processSchemes(s, seededRng(seed));
      expect(next.teams[0].roster.starters.QB).toBe(vikingsQB);
    }
  });

  it("a steal never takes a held-out player", () => {
    const lionsQB = "p9";
    const s = dealtLeague(HURT([lionsQB]));
    expect(s.teams[1].roster.starters.QB).toBe(lionsQB);
    s.schemes = { t1: { type: "steal", position: "QB", playerId: s.teams[0].roster.starters.QB } };
    const next = processSchemes(s, seededRng(4));
    expect(next.teams[1].roster.starters.QB).toBe(lionsQB);
    expect(next.activityLog.some((a) => a.type === "steal-failed")).toBe(true);
  });
});
