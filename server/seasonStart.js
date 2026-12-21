/* A season league's start week: when it may start, and what the clock does on the day.
 *
 * docs/PLAN-AUTOMATIC-LEAGUES.md step 8, OQ-41 section 3. Scott, 2026-11-25 and
 * 2026-11-30:
 *
 *   - The commissioner picks the NFL week the league starts in, and how many teams it
 *     takes (2-12), when creating it.
 *   - The earliest start is the next week whose Tuesday 6am deal is still ahead. A league
 *     made in the middle of week 3 starts in week 4 at the soonest.
 *   - At that Tuesday 6am the clock deals Week 1 to whoever has joined - 10 of 12 is fine
 *     - as long as that is at least two teams. With fewer, the start moves back a week by
 *     itself. The commissioner may also move it later himself, until it is dealt.
 *   - After the deal nobody else joins (redeemInvite already says so).
 *
 * Pure: the reading and writing are in server/operations.js (dealIfDue, createLeague,
 * setSeasonStart). The deal moment is the clock's own Tuesday 6am (DEADLINES.advance),
 * in the league's time zone, before the start week's first kickoff - so a start week's
 * deal and every later week's deal happen at the same hour.
 */

import { DEADLINES, zoneOf } from "./autoCycle.js";
import { lastLocalDeadline } from "./tz.js";

export const SEASON_TEAMS_MIN = 2;
export const SEASON_START_LAST = 18;

/** The instant a start week is dealt: the last Tuesday 6am before its first kickoff. */
export function startDealAt(weekStarts, week, tz) {
  const kickoff = Date.parse(weekStarts?.[week] ?? "");
  if (!Number.isFinite(kickoff)) return null;
  return lastLocalDeadline(kickoff, tz, DEADLINES.advance);
}

/**
 * The earliest NFL week a league created now may start in, or null if the season has no
 * week left to start (or the schedule could not be read).
 */
export function earliestStartWeek(weekStarts, now, tz) {
  if (!weekStarts) return null;
  for (let w = 1; w <= SEASON_START_LAST; w++) {
    const at = startDealAt(weekStarts, w, tz);
    if (at != null && at > now) return w;
  }
  return null;
}

/** Is `week` a start this league may still choose, now? */
export function startWeekProblem(week, weekStarts, now, tz) {
  const w = Number(week);
  if (!Number.isInteger(w) || w < 1 || w > SEASON_START_LAST) {
    return "Pick a starting week from 1 to " + SEASON_START_LAST + ".";
  }
  const earliest = earliestStartWeek(weekStarts, now, tz);
  if (earliest == null) {
    return weekStarts ? "There is no week left this season to start in." : "The NFL schedule could not be read - try again in a minute.";
  }
  if (w < earliest) return "The earliest this league can start is NFL week " + earliest + ".";
  return null;
}

/**
 * What the clock does with a league whose Week 1 has not been dealt.
 *
 * @returns {{act: "deal"|"push"|"wait", why: string, to?: number}}
 */
export function firstWeekVerdict({ league, period, teamCount, weekStarts, now }) {
  const start = league?.season_start_week;
  if (!start) return { act: "wait", why: "this league has no start week - its commissioner deals Week 1" };
  /* The first week carries the start week's number (OQ-41, 2026-11-30: "consistent with
   * the week that is being played"), so a league starting in NFL week 13 opens on Week 13. */
  if (!period || period.type !== "week" || period.number !== start || period.phase !== "pre-deal") {
    return { act: "wait", why: "the first week is not waiting to be dealt" };
  }
  const tz = zoneOf(league);
  const dealAt = startDealAt(weekStarts, start, tz);
  if (dealAt == null) return { act: "wait", why: "the schedule for NFL week " + start + " could not be read" };
  if (now < dealAt) return { act: "wait", why: "waiting for the NFL week " + start + " deal, Tuesday 6am" };

  const kickoff = Date.parse(weekStarts[start]);
  const next = start + 1;
  const pushTo = next <= SEASON_START_LAST ? next : null;
  if ((teamCount ?? 0) < SEASON_TEAMS_MIN) {
    return pushTo
      ? { act: "push", to: pushTo, why: "fewer than " + SEASON_TEAMS_MIN + " teams have joined" }
      : { act: "wait", why: "fewer than " + SEASON_TEAMS_MIN + " teams, and no week left to move the start to" };
  }
  /* A start week whose games have begun is not dealt into: players would be handed out
   * after their games had started. Missed by an outage, not by anybody's choice - so it
   * moves on a week rather than dealing late. */
  if (now >= kickoff) {
    return pushTo
      ? { act: "push", to: pushTo, why: "NFL week " + start + " kicked off before Week 1 was dealt" }
      : { act: "wait", why: "the season has no week left to start in" };
  }
  return { act: "deal", why: "it is the NFL week " + start + " deal" };
}

/* ---------------------------------------------------------------------------------
 * A WEEKLY LEAGUE CLOSES AT THE WEEK 18 DEAL (OQ-52, Scott, 2026-12-20).
 *
 * A Weekly league plays a week at a time, and a person who joins plays from the next
 * week dealt. Once the Week 18 deal has gone out there is no next week, so nobody may
 * join one, and nobody - admins included, there being no week to give them - may make a
 * new one. It reopens for a league when it is renewed (a new season, a new schedule).
 *
 * Like every schedule read here it fails OPEN: a schedule that cannot be read says
 * "not closed", and the clock will not deal past Week 18 regardless.
 * --------------------------------------------------------------------------------- */

/** What a person is told when a Weekly league has no week left to join or start. */
export const WEEKLY_CLOSED =
  "The Week " + SEASON_START_LAST + " rosters have gone out, so this season has no week left to play. Weekly leagues open again for next season.";

/** What a person accepting an invite is told. The invite is NOT used up. */
export const WEEKLY_JOIN_CLOSED =
  "That league's season is over - the Week " + SEASON_START_LAST + " rosters have gone out, so there is no week left to join. This invite will still work if the league is renewed for next season.";

/** Has this season's Week 18 deal (Tuesday 6am) gone out? */
export function weeklySeasonClosed({ weekStarts, now, tz }) {
  const at = startDealAt(weekStarts, SEASON_START_LAST, tz);
  return at != null && now >= at;
}

/* ---------------------------------------------------------------------------------
 * THE PUBLIC CUT-OFF (OQ-44, Scott, 2026-12-09).
 *
 * A new Full Season league or Last Digit game may only START in NFL weeks 1 to 10, and
 * the site's admins (Scott and Kyle) are the only exception. Week 10 still leaves a new
 * league nine regular-season weeks and room for its playoffs; later than that, there is
 * not a season left to play. A Weekly table is played a week at a time and is never
 * closed.
 *
 * It is a WEEK, not a date, so nobody has to remember to open it again: creation closes
 * the moment week 10's Tuesday 6am deal goes by, and reopens by itself as soon as next
 * season's schedule is published and its week 1 is ahead.
 * --------------------------------------------------------------------------------- */

/** The last NFL week a league anybody may create can start in. */
export const PUBLIC_START_LAST = 10;

/** The modes the cut-off applies to. A Weekly table is not one of them. */
export const CUTOFF_MODES = ["season", "lastdigit"];

/** What a person who is not an admin is told when creation is closed. */
export const CREATION_CLOSED =
  "New leagues of this kind are closed until next season - the last week one can start in is Week " +
  PUBLIC_START_LAST + ", and they open again once next season's NFL schedule is out. A Weekly league can start any week.";

/**
 * Is creation closed to the public right now?
 *
 * `weekStarts` is this season's schedule; `priorWeekStarts` is last season's, and is only
 * asked about when this season's cannot be read. Unreadable this year but readable last
 * year is the off-season (January to May): closed. Unreadable both years is a feed that
 * is down, and like every other schedule read here it fails OPEN - the cut-off is a
 * product rule, not a lock, and an outage should not turn people away in September.
 *
 * @returns {boolean}
 */
export function publicCreationClosed({ weekStarts, priorWeekStarts, now, tz }) {
  if (!weekStarts) return !!priorWeekStarts;
  const earliest = earliestStartWeek(weekStarts, now, tz);
  return earliest == null || earliest > PUBLIC_START_LAST;
}
