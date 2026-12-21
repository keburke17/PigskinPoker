/* Advanced Stats clicks (Scott, 2026-12-21), the rules both halves share: which parts of
 * League -> Advanced Stats are counted. The browser sends one part per click
 * (src/components/advancedStats.jsx); the server keeps it (server/usage.js,
 * logStatClick); the admin console's Usage tab adds them up.
 *
 * Scott asked for "how many people are viewing what" and nothing finer: no player names,
 * no search text, and the Usage card shows only totals per part.
 *
 * The database checks the same list (20261223000000_stat_clicks.sql).
 */

export const STAT_PARTS = Object.freeze([
  "open", "mine", "leaders", "records", "rostered", "schemes", "pairs", "teams", "players", "player",
]);

/* What the Usage card calls each one. */
export const STAT_PART_LABELS = Object.freeze({
  open: "Opened Advanced Stats",
  mine: "My Stats",
  leaders: "League - Leaders",
  records: "League - Records",
  rostered: "League - Rostered %",
  schemes: "League - Schemes",
  pairs: "League - Who Had Who",
  teams: "League - Teams",
  players: "Players list",
  player: "A player's page",
});

/* One person, at most this many clicks an hour - a script can inflate a number, no more. */
export const STAT_CLICKS_PER_HOUR = 200;
