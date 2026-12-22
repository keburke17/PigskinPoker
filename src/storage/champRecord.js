/* Beat the Champ: what this device remembers - your record, your streak and your best
 * score ever (Scott, 2026-12-22), and whether the rules box has been seen.
 *
 * On the DEVICE for now, so the game needs no sign-in and no database. When the daily
 * leaderboard is built the personal best moves to the person's account and trophy case;
 * `best` here is what a first sign-in would carry over.
 */

const KEY = "pigskin_champ_record_v1";
const RULES_KEY = "pigskin_champ_rules_v1";

export const EMPTY_RECORD = { played: 0, won: 0, streak: 0, best: 0 };

const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

export function readChampRecord() {
  try {
    const r = JSON.parse(globalThis.localStorage?.getItem(KEY) || "null");
    if (!r || typeof r !== "object") return EMPTY_RECORD;
    return {
      played: count(r.played),
      won: count(r.won),
      streak: count(r.streak),
      best: Number.isFinite(r.best) && r.best > 0 ? r.best : 0,
    };
  } catch {
    return EMPTY_RECORD;
  }
}

/** The record after one more game. A personal best counts win or lose. Pure. */
export function addResult(record, { mine, win }) {
  return {
    played: record.played + 1,
    won: record.won + (win ? 1 : 0),
    streak: win ? record.streak + 1 : 0,
    best: Math.max(record.best, mine),
  };
}

export function saveChampRecord(record) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(record));
  } catch {
    /* Private mode or storage full: the game still plays, it just is not remembered. */
  }
}

export function champRulesSeen() {
  try {
    return !!globalThis.localStorage?.getItem(RULES_KEY);
  } catch {
    return false;
  }
}

export function markChampRulesSeen() {
  try {
    globalThis.localStorage?.setItem(RULES_KEY, "1");
  } catch {
    /* Non-fatal: at worst the rules show once more. */
  }
}
