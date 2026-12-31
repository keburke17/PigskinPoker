/* Can somebody start one of these today? (Scott, 2026-12-24)
 *
 * The homepage shows a closed game as closed, with when it is back, instead of a PLAY
 * button that leads to "Closed for this season" two screens later. A visitor is signed
 * out, so there is no server answer to ask for: this works the dates out the way the
 * server does (OQ-44, OQ-48, OQ-52 - server/seasonStart.js and server/offseason.js), from
 * the calendar rather than the schedule file.
 *
 *   every game      opens June 1
 *   Full Season,    closes at the Week 10 deal
 *   Last Digit
 *   Weekly          closes at the Week 18 deal
 *   Playoffs        closes at the Divisional deal, the last round a league can start in
 *
 * ONLY WHAT IS DRAWN. The server still decides who may make a league, and
 * tests/homepage.test.js checks the two agree on this season's real schedule.
 */

const LAST_START = { season: 10, lastdigit: 10, table: 18 };
const WEEK = 7 * 24 * 3600 * 1000;

/* The Tuesday 6am Eastern of a week's deal. Week 1's is the day after Labor Day. Every
 * date asked for is after the clocks go back, so 6am is 11:00 UTC. */
function dealAt(year, week) {
  const sept1 = new Date(Date.UTC(year, 8, 1)).getUTCDay();
  const laborDay = 1 + ((8 - sept1) % 7);
  return Date.UTC(year, 8, laborDay + 1, 11) + (week - 1) * WEEK;
}

/* June 1, midnight Eastern. */
const opensAt = (year) => Date.UTC(year, 5, 1, 4);

/* The Friday 6am Eastern a Grab Bag - Playoffs round is dealt (OQ-55), rounds 1 to 4. The
 * Championship is two weeks after the Conference round, not one. */
export function playoffDealAt(season, round) {
  return dealAt(season, [19, 20, 21, 23][round - 1]) + 3 * 24 * 3600 * 1000;
}

/** @returns {{ open: boolean }} for a game's `mode` */
export function gameDoor(mode, now = Date.now()) {
  const y = new Date(now).getUTCFullYear();
  const season = now >= opensAt(y) ? y : y - 1;
  /* OQ-55: a league can start in the Wild Card round or the Divisional one. */
  if (mode === "playoffs") return { open: now < playoffDealAt(season, 2) };
  return { open: now < dealAt(season, LAST_START[mode] ?? 18) };
}

export const CLOSED_HEAD = "Closed for this season";
export const CLOSED_WORDS = "It's too late to start one now. It's back next season, and new leagues open June 1.";
