/* A season league's start week (server/seasonStart.js, OQ-41 section 3, Scott
 * 2026-11-30). The reading and writing are in tests/server.test.js. */
import { describe, expect, it } from "vitest";
import {
  earliestStartWeek, firstWeekVerdict, PUBLIC_START_LAST, publicCreationClosed, startDealAt, startWeekProblem,
} from "../server/seasonStart.js";

const ET = "America/New_York";
/* 2031: Thursday night openers, 8:20pm ET (00:20Z Friday), a week apart. */
const weekStarts = {};
for (let w = 1; w <= 18; w++) {
  weekStarts[w] = new Date(Date.parse("2031-09-05T00:20:00Z") + (w - 1) * 7 * 864e5).toISOString();
}
const league = { mode: "season", tz: ET, season_start_week: 4, auto_advance_week: true };
/* The first week carries the start week's number (Scott, 2026-11-30). */
const week1 = { type: "week", number: 4, phase: "pre-deal" };
const TUE_WEEK4 = Date.parse("2031-09-23T10:00:00Z"); // 6am EDT

describe("the deal moment", () => {
  it("is 6am Tuesday before the start week's first game", () => {
    expect(new Date(startDealAt(weekStarts, 4, ET)).toISOString()).toBe("2031-09-23T10:00:00.000Z");
  });
});

describe("the earliest start", () => {
  it("is next week when the league is made mid-week (made in week 3 -> week 4)", () => {
    // Friday of NFL week 3: week 3's Tuesday deal has gone.
    expect(earliestStartWeek(weekStarts, Date.parse("2031-09-19T16:00:00Z"), ET)).toBe(4);
  });
  it("is still this week on the Monday, before its Tuesday 6am deal", () => {
    expect(earliestStartWeek(weekStarts, Date.parse("2031-09-15T16:00:00Z"), ET)).toBe(3);
  });
  it("is next week from Tuesday 6am on", () => {
    expect(earliestStartWeek(weekStarts, Date.parse("2031-09-16T10:00:00Z"), ET)).toBe(4);
  });
  it("refuses a week that is too early, and one past 18", () => {
    const friday3 = Date.parse("2031-09-19T16:00:00Z");
    expect(startWeekProblem(3, weekStarts, friday3, ET)).toMatch(/earliest .* NFL week 4/);
    expect(startWeekProblem(4, weekStarts, friday3, ET)).toBe(null);
    expect(startWeekProblem(19, weekStarts, friday3, ET)).toMatch(/1 to 18/);
    expect(startWeekProblem(4, null, friday3, ET)).toMatch(/schedule/);
  });
});

describe("the clock on the start week", () => {
  const verdict = (over) => firstWeekVerdict({ league, period: week1, teamCount: 10, weekStarts, now: TUE_WEEK4, ...over });
  it("waits until 6am Tuesday", () => {
    expect(verdict({ now: TUE_WEEK4 - 60_000 }).act).toBe("wait");
  });
  it("deals then, with whoever has joined - 10 of 12 is fine", () => {
    expect(verdict({}).act).toBe("deal");
  });
  it("moves the start back a week with fewer than 2 teams", () => {
    expect(verdict({ teamCount: 1 })).toMatchObject({ act: "push", to: 5 });
  });
  it("never deals into a week whose games have begun - it moves on instead", () => {
    expect(verdict({ now: Date.parse(weekStarts[4]) + 1 })).toMatchObject({ act: "push", to: 5 });
  });
  it("leaves a league with no start week to its commissioner", () => {
    expect(verdict({ league: { ...league, season_start_week: null } }).act).toBe("wait");
  });
  it("does nothing once Week 1 is dealt", () => {
    expect(verdict({ period: { ...week1, phase: "dealt" } }).act).toBe("wait");
  });
  it("has nowhere to move after week 18", () => {
    expect(verdict({ league: { ...league, season_start_week: 18 }, period: { ...week1, number: 18 }, teamCount: 1, now: startDealAt(weekStarts, 18, ET) }).act).toBe("wait");
  });
});

/* OQ-44 (Scott, 2026-12-09): a new Full Season or Last Digit league may only start in
 * weeks 1 to 10. Week 10's Tuesday 6am deal in this stub is 2031-11-04 11:00Z (EST). */
describe("the public cut-off", () => {
  const at = (iso) => ({ weekStarts, now: Date.parse(iso), tz: ET });
  it("is week 10", () => {
    expect(PUBLIC_START_LAST).toBe(10);
  });
  it("is open up to week 10's Tuesday 6am deal, and closed from it", () => {
    expect(publicCreationClosed(at("2031-09-19T16:00:00Z"))).toBe(false);
    expect(publicCreationClosed(at("2031-11-04T10:59:00Z"))).toBe(false);
    expect(publicCreationClosed(at("2031-11-04T11:00:00Z"))).toBe(true);
    expect(publicCreationClosed(at("2031-12-20T16:00:00Z"))).toBe(true);
  });
  it("is closed in the off-season - this year's schedule not out, last year's readable", () => {
    expect(publicCreationClosed({ weekStarts: null, priorWeekStarts: weekStarts, now: Date.now(), tz: ET })).toBe(true);
  });
  it("fails open when no schedule can be read at all", () => {
    expect(publicCreationClosed({ weekStarts: null, priorWeekStarts: null, now: Date.now(), tz: ET })).toBe(false);
  });
});
