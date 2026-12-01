/* The zones a US league is plausibly in, shared by the create screen and the
 * commissioner's Time Zone setting (Scott, 2026-12-01: the time zone is chosen when a
 * league is made, and stays a setting after).
 *
 * Six entries rather than the whole IANA list, because a searchable list of six hundred
 * names is a worse answer to "which morning is my morning" than six. Anything else is
 * still storable - the server takes any zone the runtime knows - it just is not offered. */
export const TIME_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona (no DST)"],
  ["America/Los_Angeles", "Pacific"],
  ["Pacific/Honolulu", "Hawaii"],
];

export const DEFAULT_TIME_ZONE = "America/New_York";

/** The browser's own zone when it is one of the six, so most people never touch it. */
export function guessTimeZone() {
  try {
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (TIME_ZONES.some(([z]) => z === here)) return here;
  } catch {
    /* fall through */
  }
  return DEFAULT_TIME_ZONE;
}
