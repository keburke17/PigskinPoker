/* The off-season and renewal dates (server/offseason.js, OQ-48, Scott 2026-12-17). The
 * reading and writing are in tests/server.test.js. */
import { describe, expect, it } from "vitest";
import {
  beforeOpening, closesAt, opensAt, removalVerdict, renewalReminderDue, renewalVerdict, renewDeadline, superBowlAt,
} from "../server/offseason.js";
import { startDealAt } from "../server/seasonStart.js";

const ET = "America/New_York";
const DAY = 864e5;

/* A schedule: Thursday 8:20pm ET openers a week apart, then four postseason weeks. */
function schedule(firstThursdayUtc) {
  const out = {};
  for (let w = 1; w <= 22; w++) out[w] = new Date(Date.parse(firstThursdayUtc) + (w - 1) * 7 * DAY).toISOString();
  return out;
}
const S2030 = schedule("2030-09-06T00:20:00Z"); // week 22, the Super Bowl: 2031-02-07
const S2031 = schedule("2031-09-05T00:20:00Z");
const SB_2030 = Date.parse(S2030[22]);

describe("the close: two weeks after the Super Bowl", () => {
  it("finds the Super Bowl as the last postseason week", () => {
    expect(superBowlAt(S2030)).toBe(SB_2030);
    const regularOnly = Object.fromEntries(Object.entries(S2030).filter(([w]) => Number(w) <= 18));
    expect(superBowlAt(regularOnly)).toBeNull();
    expect(superBowlAt(null)).toBeNull();
  });

  it("closes 14 days after it, for every game alike", () => {
    expect(closesAt(2030, S2030, ET)).toBe(SB_2030 + 14 * DAY);
  });

  it("falls back to March 1 when the Super Bowl is not in the schedule - never early", () => {
    expect(new Date(closesAt(2030, null, ET)).toISOString()).toBe("2031-03-01T05:00:00.000Z");
    expect(closesAt(2030, null, ET)).toBeGreaterThan(SB_2030 + 14 * DAY);
  });
});

describe("June 1", () => {
  it("is midnight in the league's own zone", () => {
    expect(new Date(opensAt(2031, ET)).toISOString()).toBe("2031-06-01T04:00:00.000Z");
    expect(new Date(opensAt(2031, "America/Los_Angeles")).toISOString()).toBe("2031-06-01T07:00:00.000Z");
  });

  it("closes new leagues from January to May 31, and only then", () => {
    expect(beforeOpening(Date.parse("2031-01-10T12:00:00Z"))).toBe(true);
    expect(beforeOpening(Date.parse("2031-05-31T23:00:00Z"))).toBe(true); // 7pm ET
    expect(beforeOpening(Date.parse("2031-06-01T05:00:00Z"))).toBe(false);
    expect(beforeOpening(Date.parse("2031-12-20T12:00:00Z"))).toBe(false);
  });
});

describe("renewing", () => {
  const ask = (mode, now) => renewalVerdict({ mode, seasonYear: 2030, now, tz: ET, weekStarts: S2030, nextWeekStarts: S2031 });
  const WEEK10_DEAL = startDealAt(S2031, 10, ET);

  it("is not open while the season is still showing, nor before June 1", () => {
    expect(ask("season", SB_2030 + DAY)).toMatchObject({ can: false, year: 2031 });
    expect(ask("season", Date.parse("2031-04-01T12:00:00Z")).why).toMatch(/June 1/);
  });

  it("opens June 1 for all three games", () => {
    const june2 = Date.parse("2031-06-02T12:00:00Z");
    for (const mode of ["season", "table", "lastdigit"]) expect(ask(mode, june2).can).toBe(true);
  });

  it("ends at week 10's deal for Full Season and Last Digit, and later for Weekly", () => {
    expect(ask("season", WEEK10_DEAL - 1).can).toBe(true);
    expect(ask("season", WEEK10_DEAL).can).toBe(false);
    expect(ask("lastdigit", WEEK10_DEAL).why).toMatch(/Week 10/);
    expect(ask("table", WEEK10_DEAL).can).toBe(true);
    expect(ask("table", renewDeadline("table", S2031, ET)).can).toBe(false);
  });

  it("says so, rather than guessing, when next season's schedule cannot be read", () => {
    const r = renewalVerdict({ mode: "season", seasonYear: 2030, now: Date.parse("2031-06-02T12:00:00Z"), tz: ET, weekStarts: S2030, nextWeekStarts: null });
    expect(r.can).toBe(false);
    expect(r.why).toMatch(/schedule/);
  });
});

describe("removal", () => {
  const closeAt = closesAt(2030, S2030, ET);
  const nextCloseAt = closesAt(2031, S2031, ET);
  const ask = (over) => removalVerdict({ mode: "season", seasonYear: 2030, closeAt, nextCloseAt, dealtAny: true, ...over });

  it("removes a league not renewed, at the next season's close and not a moment before", () => {
    expect(ask({ now: nextCloseAt - 1 }).remove).toBe(false);
    expect(ask({ now: nextCloseAt })).toMatchObject({ remove: true });
    expect(ask({ now: nextCloseAt, mode: "lastdigit" }).remove).toBe(true);
  });

  it("removes a Weekly league that never played a week, at its own close", () => {
    expect(ask({ mode: "table", dealtAny: false, now: closeAt - 1 }).remove).toBe(false);
    expect(ask({ mode: "table", dealtAny: false, now: closeAt }).why).toMatch(/no week/);
    expect(ask({ mode: "table", dealtAny: true, now: closeAt }).remove).toBe(false);
    // Only Weekly - Scott named it alone.
    expect(ask({ mode: "season", dealtAny: false, now: closeAt }).remove).toBe(false);
  });
});

describe("the renewal emails", () => {
  const due = (mode, now) => renewalReminderDue({ mode, seasonYear: 2030, now, tz: ET, weekStarts: S2030, nextWeekStarts: S2031 });
  const week1 = startDealAt(S2031, 1, ET);
  const week10 = startDealAt(S2031, 10, ET);

  it("sends nothing before June 1", () => {
    expect(due("season", Date.parse("2031-05-20T12:00:00Z"))).toBeNull();
  });

  it("is the opening email from June 1, then the week 1 one two weeks before the deal", () => {
    expect(due("season", Date.parse("2031-06-01T12:00:00Z"))).toBe("renew_open");
    expect(due("season", week1 - 15 * DAY)).toBe("renew_open");
    expect(due("season", week1 - 14 * DAY)).toBe("renew_week1");
    expect(due("table", week1 - DAY)).toBe("renew_week1");
  });

  it("is the week 10 one a week before week 10's deal - never for Weekly", () => {
    expect(due("season", week1 + DAY)).toBeNull();
    expect(due("season", week10 - 7 * DAY)).toBe("renew_week10");
    expect(due("lastdigit", week10 - DAY)).toBe("renew_week10");
    expect(due("table", week10 - DAY)).toBeNull();
    expect(due("season", week10)).toBeNull();
  });
});
