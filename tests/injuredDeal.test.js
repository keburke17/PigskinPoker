/* OQ-53, Scott 2026-12-20: one pill per player, and the deal follows it.
 *
 * "i do not want to deal into the game doubtful or out players. but players that were out
 * and may be questionable the following week have a chance to play ... i want the pills to
 * be present and seen."
 *
 * A player wears ONE pill - his latest tag from whichever source spoke most recently, the
 * NFL's official report or the injury news - carried until something newer replaces it.
 * An OUT or DOUBT pill keeps him out of the deal, steals and redraws; QUES or none does
 * not. Tested here:
 *   - the official tag carried through the week (Tuesday, midweek, the final report);
 *   - the news winning only when it is newer, and never when it is stale;
 *   - the two real cases that started it: Jahmyr Gibbs and Ollie Gordon, weeks 14-15;
 *   - all three doors - deal, redraw, steal;
 *   - a position too thin to deal without the injured gets them back, for that deal.
 */

import { describe, expect, it } from "vitest";
import {
  dealRosters,
  heldOutByInjury,
  injuryTag,
  isPlayerAvailable,
  newsTagOf,
  processSchemes,
  seededRng,
} from "../src/engine/index.js";

/* NFL week 15: Sunday 2026-12-20, so its practice days are Wed 16 / Thu 17 / Fri 18. */
const SUNDAY = { at: "2026-12-20T18:00:00.000Z", opp: "OPP", home: true };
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

const state = ({ injuries = {}, injuryNews = {}, nflWeek = 15 } = {}) => ({
  playerPool: pool(),
  teams: [],
  _meta: {
    nflWeek,
    kickoffs: Object.fromEntries(TEAMS.map((t) => [t, SUNDAY])),
    injuries,
    injuryNews,
  },
});

const BEARS_QB = "p2";
const qb = (s) => s.playerPool.find((p) => p.id === BEARS_QB);
const tagOf = (over) => {
  const s = state(over);
  const t = injuryTag(s, qb(s));
  return t ? t.pill : null;
};

/* Official readings: week 14's final report was Friday 12-11; week 15's run 12-16 to 12-18. */
const W14 = (status) => ({ 14: { status, reportDate: "2026-12-11" } });
const W15 = (status, reportDate) => ({ 15: { status, reportDate } });

describe("the official pill, carried through the week", () => {
  it("on Tuesday wears last week's tag - no 'last week' label, just the tag", () => {
    expect(tagOf({ injuries: { [BEARS_QB]: W14("Out") } })).toBe("OUT");
  });

  it("keeps it on Wednesday and Thursday while he is on this week's report with no tag yet", () => {
    expect(tagOf({ injuries: { [BEARS_QB]: { ...W14("Doubtful"), ...W15(null, "2026-12-17") } } })).toBe("DOUBT");
  });

  it("clears it when this week's FINAL report gives him no tag - he is playing", () => {
    expect(tagOf({ injuries: { [BEARS_QB]: { ...W14("Questionable"), ...W15(null, "2026-12-18") } } })).toBe(null);
  });

  it("takes this week's tag once the NFL gives one", () => {
    expect(tagOf({ injuries: { [BEARS_QB]: { ...W14("Out"), ...W15("Questionable", "2026-12-18") } } })).toBe("QUES");
  });

  it("clears it once this week's report has started without him", () => {
    expect(tagOf({ injuries: { [BEARS_QB]: W14("Out"), p9: W15(null, "2026-12-16") } })).toBe(null);
  });

  it("never looks back further than last week - an old tag does not come back to life", () => {
    expect(tagOf({ injuries: { [BEARS_QB]: { 12: { status: "Out", reportDate: "2026-11-27" } } } })).toBe(null);
  });

  it("never gives a Coach a pill", () => {
    const s = state({ injuries: { p1: W14("Out") } });
    expect(injuryTag(s, s.playerPool[0])).toBe(null);
  });
});

describe("the newest source wins", () => {
  it("the news moves the pill when it is newer - Out last week, Questionable on Monday", () => {
    expect(tagOf({
      injuries: { [BEARS_QB]: W14("Out") },
      injuryNews: { [BEARS_QB]: { status: "Questionable", reportedAt: "2026-12-14T20:00:00Z" } },
    })).toBe("QUES");
  });

  it("the official report wins when it is newer", () => {
    expect(tagOf({
      injuries: { [BEARS_QB]: { ...W14("Out"), ...W15("Questionable", "2026-12-18") } },
      injuryNews: { [BEARS_QB]: { status: "Out", reportedAt: "2026-12-15T20:00:00Z" } },
    })).toBe("QUES");
  });

  it("the news alone can give a pill - hurt on Monday night, no official tag yet", () => {
    expect(tagOf({ injuryNews: { [BEARS_QB]: { status: "Out", reportedAt: "2026-12-15T04:00:00Z" } } })).toBe("OUT");
  });

  it("stale news does not - older than 14 days before the week's first kickoff", () => {
    expect(tagOf({ injuryNews: { [BEARS_QB]: { status: "Out", reportedAt: "2026-11-20T04:00:00Z" } } })).toBe(null);
  });

  it("news with no date, or wording that is not a tag, does not set a pill", () => {
    expect(tagOf({ injuryNews: { [BEARS_QB]: { status: "Out" } } })).toBe(null);
    expect(tagOf({ injuryNews: { [BEARS_QB]: { status: "Active", reportedAt: "2026-12-15T04:00:00Z" } } })).toBe(null);
  });

  it("reads the news service's words as the three tags", () => {
    expect(newsTagOf("Out")).toBe("Out");
    expect(newsTagOf("Injured Reserve")).toBe("Out");
    expect(newsTagOf("Doubtful")).toBe("Doubtful");
    expect(newsTagOf("Day-To-Day")).toBe("Questionable");
    expect(newsTagOf("Questionable")).toBe("Questionable");
    expect(newsTagOf("Active")).toBe(null);
  });
});

/* The two players who started it, week 15 of 2026 as the NFL actually had them. */
describe("Gibbs and Gordon", () => {
  it("Gibbs - Questionable in week 14, sat out the game - is dealt with a QUES pill", () => {
    const s = state({ injuries: { [BEARS_QB]: W14("Questionable") } });
    expect(injuryTag(s, qb(s)).pill).toBe("QUES");
    expect(isPlayerAvailable(s, qb(s))).toBe(true);
  });

  it("and his pill clears on Friday, when week 15's final report has no tag for him", () => {
    expect(tagOf({ injuries: { [BEARS_QB]: { ...W14("Questionable"), ...W15(null, "2026-12-18") } } })).toBe(null);
  });

  it("Gordon - Doubtful in week 14 - is not dealt", () => {
    const s = state({ injuries: { [BEARS_QB]: W14("Doubtful") } });
    expect(injuryTag(s, qb(s)).pill).toBe("DOUBT");
    expect(heldOutByInjury(s, qb(s))).toBe(true);
    expect(isPlayerAvailable(s, qb(s))).toBe(false);
  });

  it("holds nobody out in a state with no report - the artifact's, and every fixture", () => {
    const s = { playerPool: pool(), teams: [] };
    expect(s.playerPool.every((p) => !heldOutByInjury(s, p))).toBe(true);
  });
});

const HURT = (ids) => ({ injuries: Object.fromEntries(ids.map((id) => [id, W14("Out")])) });
const dealtIds = (res) =>
  Object.values(res.rosters).flatMap((r) => Object.values(r.starters).concat(r.bench));

describe("door one: the deal", () => {
  it("never deals a player with an OUT or DOUBT pill", () => {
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
  s.currentPeriod = { type: "week", number: 15, phase: "dealt" };
  s.activityLog = [];
  return s;
};

describe("doors two and three: redraw and steal", () => {
  it("a redraw never lands on a held-out player", () => {
    /* Free-agent QBs are the Packers' (p16) and the Vikings' (p23); the Packers' is hurt. */
    for (let seed = 1; seed <= 12; seed++) {
      const s = dealtLeague(HURT(["p16"]));
      s.schemes = { t1: { type: "redraw", position: "QB", playerId: s.teams[0].roster.starters.QB } };
      const next = processSchemes(s, seededRng(seed));
      expect(next.teams[0].roster.starters.QB).toBe("p23");
    }
  });

  it("a steal never takes a held-out player", () => {
    const lionsQB = "p9";
    const s = dealtLeague(HURT([lionsQB]));
    s.schemes = { t1: { type: "steal", position: "QB", playerId: s.teams[0].roster.starters.QB } };
    const next = processSchemes(s, seededRng(4));
    expect(next.teams[1].roster.starters.QB).toBe(lionsQB);
    expect(next.activityLog.some((a) => a.type === "steal-failed")).toBe(true);
  });
});
