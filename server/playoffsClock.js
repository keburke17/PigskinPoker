/* When a Grab Bag - Playoffs league moves (OQ-55, Scott 2026-12-30). Pure, like
 * autoCycle.js and seasonStart.js: the hourly job, the routes and the checker ask the
 * same questions here.
 *
 *   DEAL     Friday 6am before the round's first kickoff.
 *   SCHEMES  Saturday 3am. A round dealt later than that - an outage, or a deal that had
 *            to wait for the bracket - gets until an hour before its first kickoff.
 *   SCORED   Tuesday 6am, once every game is final: the other games' own rule
 *            (advanceEligibility), nothing here.
 *
 * Every round is dealt off the CALENDAR rather than "after the last one ended", because
 * the Championship is two weeks after the Conference round.
 */

import { ROUND_CLOCK, START_ROUNDS, playoffRound, PLAYOFFS_MIN_TEAMS } from "../src/engine/nflPlayoffs.js";
import { lastLocalDeadline, nextLocalDeadline, wallClock } from "./tz.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** The NFL season being played, or next to be: January and February belong to the year before. */
export function nflSeasonOf(now, tz = "America/New_York") {
  const { year, month } = wallClock(now, tz);
  return month <= 2 ? year - 1 : year;
}

/**
 * A round's first kickoff, epoch ms, or null. The first two are not on the schedule until
 * the round before them ends, so until then they are one and two weeks after Week 18 begins.
 */
export function roundKickoffAt(number, weekStarts) {
  const round = playoffRound(number);
  if (!round || !weekStarts) return null;
  const known = Date.parse(weekStarts[round.nflWeek] ?? "");
  if (Number.isFinite(known)) return known;
  const before = START_ROUNDS.includes(number) ? Date.parse(weekStarts[18] ?? "") : NaN;
  return Number.isFinite(before) ? before + number * 7 * DAY : null;
}

/** When a round is dealt, epoch ms, or null when the schedule cannot say. */
export function roundDealAt(number, weekStarts, tz) {
  const kickoff = roundKickoffAt(number, weekStarts);
  return kickoff == null ? null : lastLocalDeadline(kickoff, tz, ROUND_CLOCK.deal);
}

/**
 * May the clock deal this round now? { act: "deal" | "wait" | "push", why }
 *
 * "push" is a Wild Card league still short of teams when the round kicks off: it starts in
 * the Divisional round instead, the way a season league's start moves back a week.
 */
export function roundDealVerdict({ period, teamCount, weekStarts, now, tz, completed = false, startRound = 1 }) {
  const wait = (why) => ({ act: "wait", why });
  if (completed) return wait("the champion is crowned");
  if (!period || period.phase !== "pre-deal") return wait("no round is waiting to be dealt");
  const round = playoffRound(period.number);
  const known = round && Number.isFinite(Date.parse(weekStarts?.[round.nflWeek] ?? ""));
  if (!known) return wait("the NFL's " + (round ? round.name : "next") + " games are not on the schedule yet");
  if (now < roundDealAt(period.number, weekStarts, tz)) return wait("waiting for the Friday 6am deal");
  const short = period.number === startRound && teamCount < PLAYOFFS_MIN_TEAMS;
  const late = now >= roundKickoffAt(period.number, weekStarts);
  if (short && late && startRound === 1) return { act: "push", why: "only " + teamCount + " of the " + PLAYOFFS_MIN_TEAMS + " teams it needs had joined" };
  if (late) return wait("the round has kicked off, so it is too late to deal it");
  if (short) {
    return wait("a playoffs league needs " + PLAYOFFS_MIN_TEAMS + " teams and has " + teamCount);
  }
  return { act: "deal", why: "it is the " + round.name + " deal" };
}

/** When this dealt round's schemes run, epoch ms, or null with no deal time. */
export function roundSchemesAt(period, tz) {
  const dealt = Date.parse(period?.dealt_at ?? "");
  if (!Number.isFinite(dealt)) return null;
  const saturday = nextLocalDeadline(dealt, tz, ROUND_CLOCK.schemes);
  const kicks = Object.values(period.kickoffs ?? {})
    .map((k) => Date.parse(typeof k === "string" ? k : k?.at ?? "")).filter(Number.isFinite);
  const first = kicks.length ? Math.min(...kicks) : null;
  return first != null && saturday >= first ? Math.max(dealt, first - HOUR) : saturday;
}

/* ---------------------------------------------------------------- creation -- */

export const PLAYOFFS_CLOSED =
  "This season's Divisional rosters have gone out, so Grab Bag - Playoffs is closed until next season. It opens again June 1.";

/**
 * May a playoffs league be made now, and starting when? From June 1 until its first round
 * is dealt: the Wild Card, or the Divisional for a league of up to 8 (Scott, 2026-12-30). A
 * schedule that cannot be read fails OPEN, like every other schedule read.
 * @returns {{ open: boolean, message: string|null, rounds: Array<{number, dealsAt: number|null}> }}
 */
export function playoffsCreation({ weekStarts, now, tz, opensAt }) {
  const rounds = START_ROUNDS
    .map((number) => ({ number, dealsAt: roundDealAt(number, weekStarts, tz) }))
    .filter((r) => now >= opensAt && (r.dealsAt == null || now < r.dealsAt));
  const open = rounds.length > 0;
  return { open, message: open ? null : PLAYOFFS_CLOSED, rounds };
}
