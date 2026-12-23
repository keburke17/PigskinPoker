/* Beat the Champ: what this device remembers - your record, your streak and your best
 * score ever (Scott, 2026-12-22), and whether the rules box has been seen.
 *
 * On the DEVICE, so the game needs no sign-in. Somebody signed in has their best kept on
 * their account as well (champ_bests, server/champ.js), and the screen shows the higher
 * of the two. The hands played signed out wait here to be claimed on signing in.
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

/* ---------------------------------------------------------------------------
 * Hands finished signed OUT that signing in should give you: your best ever, and your
 * best win of the day. Only the hand's id matters - the server knows what it scored
 * (claimChampHands). `day` is the board's day, so yesterday's win does not keep today's.
 * ------------------------------------------------------------------------- */
const WAITING_KEY = "pigskin_champ_waiting_v1";

export function readWaitingHands() {
  try {
    const list = JSON.parse(globalThis.localStorage?.getItem(WAITING_KEY) || "[]");
    return Array.isArray(list) ? list.filter((h) => h && typeof h.id === "string" && Number.isFinite(h.mine)) : [];
  } catch {
    return [];
  }
}

/** The hands worth keeping once this one is added. Pure. */
export function keepWaiting(list, hand) {
  const all = [...list, hand];
  const top = (a) => a.reduce((b, h) => (!b || h.mine > b.mine ? h : b), null);
  const keep = [top(all), top(all.filter((h) => h.win && h.day === hand.day))].filter(Boolean);
  return [...new Map(keep.map((h) => [h.id, h])).values()];
}

export function saveWaitingHands(list) {
  try {
    globalThis.localStorage?.setItem(WAITING_KEY, JSON.stringify(list));
  } catch {
    /* Non-fatal: the hand is still on the sign-in link itself. */
  }
}
