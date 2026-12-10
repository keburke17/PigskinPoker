/* OQ-40 (Scott, 2026-11-24): in a week with a Wednesday game, schemes process at 3am
 * Wednesday instead of 3am Thursday. Every other week is unchanged. */
import { describe, expect, it } from "vitest";
import {
  CYCLE_DEADLINES,
  WEDNESDAY_SCHEME_DEADLINE,
  hasWednesdayGame,
  schemeDeadlineFor,
  schemeDeadlineWords,
  wednesdayDeadlineNote,
} from "../src/engine/weeklyClock.js";
import { reminderEligibility, schemesEligibility } from "../server/autoCycle.js";

const ET = "America/New_York";
/* NFL Week 12, 2026: a Wednesday night game, then Thanksgiving. */
const WED_WEEK = {
  "Dallas Cowboys": { at: "2026-11-26T01:15:00Z", opp: "NYG", home: true }, // Wed 8:15pm ET
  "New York Giants": { at: "2026-11-26T01:15:00Z", opp: "DAL", home: false },
  "Detroit Lions": { at: "2026-11-26T17:30:00Z", opp: "CHI", home: true }, // Thu 12:30pm ET
  "Kansas City Chiefs": { at: "2026-11-29T18:00:00Z", opp: "DEN", home: true }, // Sun
};
const NORMAL_WEEK = {
  "Dallas Cowboys": { at: "2026-12-04T01:15:00Z", opp: "NYG", home: true }, // Thu 8:15pm ET
  "Kansas City Chiefs": { at: "2026-12-06T18:00:00Z", opp: "DEN", home: true },
};
const TUESDAY_DEAL = "2026-11-24T11:05:00Z"; // Tue 6:05am ET

describe("which weeks have a Wednesday game", () => {
  it("sees the Wednesday night game", () => {
    expect(hasWednesdayGame(WED_WEEK, ET)).toBe(true);
  });
  it("an ordinary Thursday / Sunday / Monday week has none", () => {
    expect(hasWednesdayGame(NORMAL_WEEK, ET)).toBe(false);
  });
  it("reads the old bare-timestamp kickoff shape too", () => {
    expect(hasWednesdayGame({ "Dallas Cowboys": "2026-11-26T01:15:00Z" }, ET)).toBe(true);
  });
  it("no schedule read means no Wednesday game", () => {
    expect(hasWednesdayGame({}, ET)).toBe(false);
    expect(hasWednesdayGame(null, ET)).toBe(false);
  });
  it("judges the day in the league's own zone", () => {
    // Wed 8:15pm ET is Wed 5:15pm in Los Angeles - still a Wednesday game there.
    expect(hasWednesdayGame(WED_WEEK, "America/Los_Angeles")).toBe(true);
  });
});

describe("the scheme deadline", () => {
  it("is Thursday 3am in an ordinary week", () => {
    expect(schemeDeadlineFor({ kickoffs: NORMAL_WEEK, tz: ET, dealtAt: TUESDAY_DEAL })).toEqual(CYCLE_DEADLINES.schemes);
  });
  it("is Wednesday 3am in a Wednesday-game week dealt on the Tuesday", () => {
    expect(schemeDeadlineFor({ kickoffs: WED_WEEK, tz: ET, dealtAt: TUESDAY_DEAL })).toEqual(WEDNESDAY_SCHEME_DEADLINE);
  });
  it("is Wednesday 3am before the week is dealt", () => {
    expect(schemeDeadlineFor({ kickoffs: WED_WEEK, tz: ET, dealtAt: null })).toEqual(WEDNESDAY_SCHEME_DEADLINE);
  });
  it("falls back to Thursday 3am for a Wednesday-game week dealt late on the Wednesday", () => {
    expect(schemeDeadlineFor({ kickoffs: WED_WEEK, tz: ET, dealtAt: "2026-11-25T15:00:00Z" })).toEqual(CYCLE_DEADLINES.schemes);
  });
  it("a deal in the small hours of Wednesday still closes at Wednesday 3am", () => {
    expect(schemeDeadlineFor({ kickoffs: WED_WEEK, tz: ET, dealtAt: "2026-11-25T06:00:00Z" })).toEqual(WEDNESDAY_SCHEME_DEADLINE);
  });
});

describe("what the screens say", () => {
  const view = (kickoffs, dealtAt = TUESDAY_DEAL) => ({
    _meta: { kickoffs, tz: ET, dealtAt, autoProcessSchemes: true },
  });
  it("names Wednesday in a Wednesday-game week", () => {
    expect(schemeDeadlineWords(view(WED_WEEK), Date.parse(TUESDAY_DEAL))).toMatch(/^Wednesday 3am/);
    expect(wednesdayDeadlineNote(view(WED_WEEK))).toMatch(/Wednesday game.*Wednesday 3am instead of Thursday/);
  });
  it("says nothing extra in an ordinary week", () => {
    expect(schemeDeadlineWords(view(NORMAL_WEEK), Date.parse(TUESDAY_DEAL))).toMatch(/^Thursday 3am/);
    expect(wednesdayDeadlineNote(view(NORMAL_WEEK))).toBeNull();
  });
  it("owns up to a late deal", () => {
    expect(wednesdayDeadlineNote(view(WED_WEEK, "2026-11-25T15:00:00Z"))).toMatch(/dealt late.*Thursday 3am/);
  });
});

describe("the clock", () => {
  const league = { auto_process_schemes: true, notify_members: true, tz: ET };
  const period = { phase: "dealt", dealt_at: TUESDAY_DEAL, kickoffs: WED_WEEK };

  it("processes a Wednesday-game week at 3am Wednesday", () => {
    expect(schemesEligibility({ league, period, teamCount: 6, now: Date.parse("2026-11-25T08:30:00Z") }).eligible).toBe(true);
  });
  it("but not at 2am Wednesday", () => {
    expect(schemesEligibility({ league, period, teamCount: 6, now: Date.parse("2026-11-25T07:30:00Z") }).eligible).toBe(false);
  });
  it("an ordinary week still waits for Thursday", () => {
    const normal = { ...period, kickoffs: NORMAL_WEEK };
    expect(schemesEligibility({ league, period: normal, teamCount: 6, now: Date.parse("2026-11-25T08:30:00Z") }).eligible).toBe(false);
  });
  it("the reminder moves with it, to 3pm Tuesday", () => {
    const r = reminderEligibility({ league, period, now: Date.parse("2026-11-24T20:30:00Z") }); // Tue 3:30pm ET
    expect(r.eligible).toBe(true);
    expect(new Date(r.at).toISOString()).toBe("2026-11-25T08:00:00.000Z");
  });
});

/* The banner (Scott, 2026-12-10): across the league's pages in a Wednesday-game week,
 * from the deal until schemes are processed. Lineups still lock player by player. */
describe("the Wednesday banner", async () => {
  const { wednesdayBanner } = await import("../src/components/guidance.js");
  const league = (kickoffs, { phase = "dealt", dealtAt = TUESDAY_DEAL, auto = true, lock } = {}) => ({
    currentPeriod: { type: "week", number: 12, phase },
    _meta: { kickoffs, tz: ET, dealtAt, autoProcessSchemes: auto, ...(lock ? { lineupLock: lock } : {}) },
  });

  it("shows from the deal in a Wednesday-game week, and says lineups lock at kickoff", () => {
    const b = wednesdayBanner(league(WED_WEEK));
    expect(b.headline).toMatch(/^Wednesday game this week: schemes process Wednesday 3am/);
    expect(b.detail).toBe("Wednesday-game players lock at kickoff, so set your lineup before then.");
  });
  it("goes once schemes are processed, and is not up before the deal", () => {
    expect(wednesdayBanner(league(WED_WEEK, { phase: "schemes-processed" }))).toBeNull();
    expect(wednesdayBanner(league(WED_WEEK, { phase: "stats" }))).toBeNull();
    expect(wednesdayBanner(league(WED_WEEK, { phase: "pre-deal" }))).toBeNull();
  });
  it("never shows in an ordinary week", () => {
    expect(wednesdayBanner(league(NORMAL_WEEK))).toBeNull();
  });
  it("not when the week was dealt late and falls back to Thursday", () => {
    expect(wednesdayBanner(league(WED_WEEK, { dealtAt: "2026-11-25T15:00:00Z" }))).toBeNull();
  });
  it("not when schemes are not on the clock - nothing happens at 3am then", () => {
    expect(wednesdayBanner(league(WED_WEEK, { auto: false }))).toBeNull();
  });
  it("tells a league that locks every lineup at the first kickoff exactly that", () => {
    expect(wednesdayBanner(league(WED_WEEK, { lock: "weekly" })).detail).toMatch(/^Every lineup locks when the Wednesday game kicks off/);
  });
});

/* Scott, 2026-12-10: the Rules tab states the ordinary rule every week; the Wednesday week
 * is announced only by the banner, not tacked onto every deadline on screen. */
describe("the rules stay Thursday", async () => {
  const { standardSchemeDeadlineWords } = await import("../src/engine/weeklyClock.js");
  const { nextStep } = await import("../src/components/guidance.js");
  const wed = { _meta: { kickoffs: WED_WEEK, tz: ET, dealtAt: TUESDAY_DEAL, autoProcessSchemes: true } };
  it("states Thursday 3am even in a Wednesday-game week", () => {
    expect(standardSchemeDeadlineWords(wed)).toMatch(/^Thursday 3am /);
    expect(schemeDeadlineWords(wed)).toMatch(/^Wednesday 3am /); // the real deadline is unchanged
  });
  it("the next-step line gives the real time and no extra Wednesday sentence", () => {
    const state = {
      ...wed,
      currentPeriod: { type: "week", number: 12, phase: "dealt" },
      teams: [{ id: "t1", name: "A", roster: { starters: {}, bench: [] } }],
      schemes: {}, weeklyResults: [], playerPool: [], statsEntry: {},
    };
    const step = nextStep(state, "manager", state.teams[0]);
    expect(step.detail).not.toMatch(/This week has a Wednesday game/);
  });
});
