/* Screen time (2026-12-19), the rules both halves share: which screens are counted and
 * what a batch may hold. The browser counts (src/hooks/useScreenTime.js); the server
 * keeps what passes cleanScreenTime (server/usage.js); the admin console reports it.
 *
 * The keys are the league tab keys from src/routing/index.js TABS, plus "homepage".
 * The database checks the same list (20261220000000_screen_time.sql).
 */

export const SCREEN_KEYS = Object.freeze(["homepage", "home", "myteam", "hub", "results", "rules", "comm", "schedule", "chat"]);

/* What the console calls each one - the labels a player sees on the nav. */
export const SCREEN_LABELS = Object.freeze({
  homepage: "My Leagues (homepage)",
  results: "Week / Scoreboard",
  myteam: "My Team",
  hub: "Rosters",
  home: "League",
  chat: "Chat",
  schedule: "Schedule",
  rules: "Rules",
  comm: "Commish",
});

/* One row is at most this long; the app starts a new one after it. */
export const MAX_SCREEN_SECONDS = 900;
/* At most this many rows a batch. */
export const MAX_SCREEN_BATCH = 20;
/* Rows older than this are dropped - a phone that comes back after a week does not
 * report the week. */
export const SCREEN_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A batch from the browser, cleaned. Anything malformed is dropped rather than refused:
 * this is a count, and half a batch is better than none.
 * @returns {Array<{leagueId: string|null, screen: string, startedAt: string, seconds: number}>}
 */
export function cleanScreenTime(entries, now = Date.now()) {
  if (!Array.isArray(entries)) return [];
  const out = [];
  for (const e of entries.slice(0, MAX_SCREEN_BATCH)) {
    if (!e || !SCREEN_KEYS.includes(e.screen)) continue;
    const seconds = Math.round(Number(e.seconds));
    if (!Number.isFinite(seconds) || seconds < 1) continue;
    const at = Date.parse(e.startedAt);
    if (!Number.isFinite(at) || at > now + 5 * 60 * 1000 || at < now - SCREEN_MAX_AGE_MS) continue;
    const leagueId = e.screen !== "homepage" && typeof e.leagueId === "string" && UUID.test(e.leagueId) ? e.leagueId : null;
    out.push({ leagueId, screen: e.screen, startedAt: new Date(at).toISOString(), seconds: Math.min(seconds, MAX_SCREEN_SECONDS) });
  }
  return out;
}
