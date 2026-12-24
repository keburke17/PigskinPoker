/* The small rules Beat the Champ's leaderboard shares between the server and the screen.
 * Pure, and without the games, so the homepage can use it for nothing. */

export const BOARD_SIZE = 100;
export const ALL_TIME_SIZE = 10;

/** Five starters as the board keeps them: names, not places in a list that may change. */
export const lineupOf = (five) => five.map((c) => ({ n: c.name, y: c.season, pts: c.pts }));

/** "Josh Allen '24, Clinton Portis '03" */
export const lineupWords = (lineup) => (lineup ?? []).map((c) => c.n + " '" + String(c.y).slice(2)).join(", ");

/** "2026-12-21" from "2026-12-22" - by the calendar, so a 25-hour day is still one day. */
export function dayBefore(day) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "5h 12m" until midnight in New York, when the board starts again. */
export function untilReset(now = Date.now(), tz = "America/New_York") {
  const at = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const left = 24 * 60 - (Number(at.hour) * 60 + Number(at.minute));
  return Math.floor(left / 60) + "h " + (left % 60) + "m";
}

/* THE CLUBS (Scott, 2026-12-24): trophies for a big score, "win or lose". A club is only
 * ever your best score ever, looked at again, so nothing about one is stored and the best
 * scores people already had count. The 175 is a secret: nothing on screen may mention it
 * until somebody is in it. Out of 1.35 million pretend games by somebody who knows
 * football, 110 came up 1 in 25, 130 1 in 340, 150 1 in 9,521 and 175 once. */
const CLUBS = [{ at: 110 }, { at: 130 }, { at: 150 }, { at: 175, secret: true }];

/** The clubs to show for a best score: every one that is not a secret, and any they are in. */
export const clubsFor = (best) => CLUBS.map((c) => ({ ...c, won: best >= c.at })).filter((c) => c.won || !c.secret);

/** The highest club this score has just got them into, or null. */
export const newClub = (before, score) => clubsFor(score).filter((c) => c.won && before < c.at).pop() ?? null;
