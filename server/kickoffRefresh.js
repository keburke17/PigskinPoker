/* Keeping a week's kickoff times current after the deal (Scott, 2026-12-10).
 *
 * The deal reads the week's kickoff times once, and the lineup lock and the Wednesday
 * scheme deadline both fire on them. A game the NFL moves AFTER the deal - a late flex,
 * a weather move, a relocation - used to keep its old time until somebody pressed Refresh
 * Kickoff Times, so its players locked at the wrong moment: too early if it moved later,
 * and, worse, not at all if it moved earlier. Scott: "the game should recognize that
 * automatically if a game time changes." So the hourly job re-reads the schedule every
 * few hours while a week is in play, and the Tools button is only a backstop.
 *
 * Pure: the reading and writing are scheduledKickoffRefresh in server/operations.js.
 *
 * THE ONE RULE THAT MATTERS: A GAME ALREADY UNDER WAY IS NEVER TOUCHED. Its players are
 * locked, and a re-read that moved its time into the future would unlock them mid-game.
 * Every other team takes the schedule's current time, and a team the schedule has stopped
 * naming keeps the time it had rather than losing its lock.
 */

import { kickoffAt } from "../src/engine/lineupLock.js";

/** How old a week's times may get before the hourly job reads them again. */
export const KICKOFF_REREAD_HOURS = 3;

/** The phases in which a week is being played: dealt, and not yet finalized. */
export const KICKOFF_OPEN_PHASES = ["dealt", "schemes-processed", "stats"];

const ms = (iso) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : null;
};

/**
 * Is this period's schedule due a re-read?
 *
 * @param {{phase: string, nfl_week: number|null, kickoffs_read_at: string|null}} period
 * @param {number} now
 * @returns {{due: boolean, why: string}}
 */
export function kickoffRereadDue(period, now) {
  if (!period || !KICKOFF_OPEN_PHASES.includes(period.phase)) return { due: false, why: "no week in play" };
  if (period.nfl_week == null) return { due: false, why: "not mapped to an NFL week" };
  const read = ms(period.kickoffs_read_at);
  if (read != null && now - read < KICKOFF_REREAD_HOURS * 3600_000) {
    return { due: false, why: "read within the last " + KICKOFF_REREAD_HOURS + " hours" };
  }
  return { due: true, why: "times are " + (read == null ? "unread" : "over " + KICKOFF_REREAD_HOURS + " hours old") };
}

/**
 * The week's times after a re-read.
 *
 * @param {object} held   the times stored now: NFL team name -> game entry
 * @param {object} fresh  what the schedule says now
 * @param {number} now
 * @returns {{merged: object, moved: Array<{team: string, from: string|null, to: string|null}>}}
 */
export function mergeKickoffs(held, fresh, now) {
  const merged = { ...(fresh || {}) };
  const moved = [];
  for (const [team, entry] of Object.entries(held || {})) {
    const was = kickoffAt(entry);
    const wasMs = ms(was);
    /* Under way (or over): exactly as it was, whatever the schedule now says. */
    if (wasMs != null && wasMs <= now) {
      merged[team] = entry;
      continue;
    }
    /* Not named any more: keep what we had rather than unlock a team on a guess. */
    if (!(team in merged)) {
      merged[team] = entry;
      continue;
    }
    const is = kickoffAt(merged[team]);
    if (ms(is) !== wasMs) moved.push({ team, from: was, to: is });
  }
  return { merged, moved };
}
