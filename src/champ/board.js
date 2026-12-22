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
