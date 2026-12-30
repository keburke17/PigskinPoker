/* The off-season, and renewing a league for next season (OQ-48, Scott 2026-12-17).
 *
 * Every date rule for the end of a season and the start of the next lives here, pure, so
 * the hourly job, the routes and the screens ask the same questions and cannot disagree.
 * The reading and writing are in server/renewal.js.
 *
 * Scott's rules, in his order:
 *
 *   - THE CLOSE. Every league, all three games, stays as it is until TWO WEEKS AFTER THE
 *     SUPER BOWL - champion crowned, every past week there to look around. Then it closes
 *     to "thanks for playing" and its top 3. That is also when each player's finish goes
 *     into their trophy case.
 *   - JUNE 1. New leagues open, and closed leagues can be renewed, on June 1 - a buffer
 *     after the NFL schedule comes out in mid-May, "to make sure schedules and nfl stuff
 *     is in order". Until 2026-12-17 new leagues opened the moment the schedule appeared.
 *   - THE DEADLINE. A Full Season league or Last Digit game cannot be renewed once week
 *     10's Tuesday deal has gone by - the same cut-off as making a new one (OQ-44). A
 *     Weekly league can be renewed any time in the season, because it is played a week at
 *     a time; its last chance is the last week it could start in.
 *   - REMOVAL. A league that was not renewed is removed at the NEXT close - a whole season
 *     later. So is a Weekly league that was renewed but never dealt a week all season.
 *     Its trophies stay; removal is the first thing on the site that deletes a league by
 *     itself, and there is no undo.
 *   - EMAILS to the commissioner of a league not yet renewed: when renewal opens (June 1),
 *     before Week 1 "with enough time to set up", and before week 10 (not Weekly).
 *
 * `seasonYear` is always the NFL season a league is playing or last played - the year
 * its season row carries, the year the season STARTED in. The 2026 season's Super Bowl
 * is in February 2027, and its renewal is for 2027.
 */

import { NFL_PLAYOFFS } from "../src/engine/nflPlayoffs.js";
import { roundDealAt } from "./playoffsClock.js";
import { instantOf } from "./tz.js";
import { PUBLIC_START_LAST, SEASON_START_LAST, startDealAt } from "./seasonStart.js";

/** Where the site's own dates are read when no league is asking: new leagues opening. */
export const SITE_TZ = "America/New_York";

/** The close: this many days after the Super Bowl kicks off. */
export const CLOSE_DAYS_AFTER_SUPER_BOWL = 14;

/** June 1: new leagues open and closed leagues can be renewed. */
export const OPENS_ON = { month: 6, day: 1 };

/** The first postseason week in nflverse's numbering. The Super Bowl is the last one. */
const FIRST_POSTSEASON_WEEK = 19;

const DAY = 24 * 60 * 60 * 1000;

/** June 1 of `year`, midnight, in the league's time zone. */
export function opensAt(year, tz = SITE_TZ) {
  return instantOf({ year, month: OPENS_ON.month, day: OPENS_ON.day }, tz);
}

/** The Super Bowl's kickoff, from a season's week starts, or null if the schedule has none. */
export function superBowlAt(weekStarts) {
  if (!weekStarts) return null;
  const post = Object.keys(weekStarts).map(Number).filter((w) => Number.isInteger(w) && w >= FIRST_POSTSEASON_WEEK);
  if (!post.length) return null;
  const at = Date.parse(weekStarts[Math.max(...post)]);
  return Number.isFinite(at) ? at : null;
}

/**
 * When a season closes: two weeks after its Super Bowl.
 *
 * A schedule without the Super Bowl in it (unreadable, or not yet published) falls back to
 * March 1 after the season, midnight - later than any Super Bowl plus two weeks has been,
 * so a league is never closed early by a feed that is down.
 */
export function closesAt(seasonYear, weekStarts, tz = SITE_TZ) {
  const sb = superBowlAt(weekStarts);
  if (sb != null) return sb + CLOSE_DAYS_AFTER_SUPER_BOWL * DAY;
  return instantOf({ year: Number(seasonYear) + 1, month: 3, day: 1 }, tz);
}

/** The last moment a league of this game may be renewed into a season, or null if the
 * schedule cannot say. Full Season and Last Digit: week 10's Tuesday deal. Weekly: the
 * last week a league can start in. */
export function renewDeadline(mode, weekStarts, tz = SITE_TZ) {
  if (mode === NFL_PLAYOFFS) return roundDealAt(1, weekStarts, tz);
  const week = mode === "table" ? SEASON_START_LAST : PUBLIC_START_LAST;
  return startDealAt(weekStarts, week, tz);
}

/**
 * May this league be renewed right now?
 *
 * @param {object} p
 * @param {string} p.mode          leagues.mode ("season" | "table" | "lastdigit")
 * @param {number} p.seasonYear    the year of the league's season row
 * @param {number} p.now
 * @param {string} p.tz            the league's time zone
 * @param {object|null} p.weekStarts      the league's OWN season's schedule (for its close)
 * @param {object|null} p.nextWeekStarts  next season's schedule (for its deadline)
 * @returns {{ can: boolean, why: string, year: number }}
 */
export function renewalVerdict({ mode, seasonYear, now, tz = SITE_TZ, weekStarts, nextWeekStarts }) {
  const year = Number(seasonYear) + 1;
  if (now < closesAt(seasonYear, weekStarts, tz)) {
    return { can: false, why: "the " + seasonYear + " season is not over yet", year };
  }
  if (now < opensAt(year, tz)) return { can: false, why: "renewal opens June 1", year };
  const deadline = renewDeadline(mode, nextWeekStarts, tz);
  if (deadline == null) return { can: false, why: "the " + year + " NFL schedule could not be read", year };
  if (now >= deadline) {
    return {
      can: false,
      why: mode === "table"
        ? "the " + year + " season has no week left to start in"
        : mode === NFL_PLAYOFFS ? "the " + year + " Wild Card rosters have gone out"
        : "the last week to renew for " + year + " was Week " + PUBLIC_START_LAST,
      year,
    };
  }
  return { can: true, why: "renewal is open for " + year, year };
}

/**
 * Should this league be removed now? Only ever after a close.
 *
 * @param {object} p
 * @param {string} p.mode
 * @param {number} p.seasonYear
 * @param {number} p.now
 * @param {number} p.closeAt       this season's close (closesAt)
 * @param {number} p.nextCloseAt   next season's close - the one a league not renewed is removed at
 * @param {boolean} p.dealtAny     whether this season ever dealt a week
 * @returns {{ remove: boolean, why: string }}
 */
export function removalVerdict({ mode, seasonYear, now, closeAt, nextCloseAt, dealtAny }) {
  if (nextCloseAt != null && now >= nextCloseAt) {
    return { remove: true, at: nextCloseAt, why: "not renewed for " + (Number(seasonYear) + 1) };
  }
  if (mode === "table" && !dealtAny && closeAt != null && now >= closeAt) {
    return { remove: true, at: closeAt, why: "no week was played in " + seasonYear };
  }
  return { remove: false, why: "" };
}

/* ------------------------------------------------------------------ emails -- */

/** "Before Week 1, with enough time to set up": two weeks before Week 1's deal. */
export const WEEK1_NOTICE_DAYS = 14;
/** "Before week 10": one week before week 10's deal - the last chance to renew. */
export const WEEK10_NOTICE_DAYS = 7;

/**
 * Which renewal reminders are due for a closed league not yet renewed, newest first.
 * Each kind is sent once per season (the caller keeps the send log). A reminder whose
 * moment came and went before the next one's is not sent late: only the latest due kind
 * is returned, so a job that was down for a week does not send three emails at once.
 *
 * @returns {string|null} "renew_open" | "renew_week1" | "renew_week10" | null
 */
export function renewalReminderDue({ mode, seasonYear, now, tz = SITE_TZ, weekStarts, nextWeekStarts }) {
  const verdict = renewalVerdict({ mode, seasonYear, now, tz, weekStarts, nextWeekStarts });
  if (!verdict.can) return null;
  /* A playoffs league is played in January, so only the June email makes sense. */
  if (mode === NFL_PLAYOFFS) return "renew_open";
  const week1 = startDealAt(nextWeekStarts, 1, tz);
  const week10 = startDealAt(nextWeekStarts, PUBLIC_START_LAST, tz);
  if (mode !== "table" && week10 != null && now >= week10 - WEEK10_NOTICE_DAYS * DAY) return "renew_week10";
  if (week1 != null && now >= week1 - WEEK1_NOTICE_DAYS * DAY && now < week1) return "renew_week1";
  if (week1 == null || now < week1) return "renew_open";
  return null;
}

/* ---------------------------------------------------------- new leagues -- */

/** What the create screen says before June 1. */
export const OFF_SEASON_CREATION =
  "New leagues open June 1, once next season's NFL schedule is settled.";

/** Before June 1 of this calendar year, nobody but a site admin makes a league of any game. */
export function beforeOpening(now, tz = SITE_TZ) {
  const year = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric" }).format(new Date(now)));
  return now < opensAt(year, tz);
}
