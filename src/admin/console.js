/* The admin console's small pure pieces: search, sort and the words for a league's state.
 *
 * docs/PLAN-AUTOMATIC-LEAGUES.md, step 4, part 1. Pure so it is testable without a
 * screen, and in src/ rather than server/ because the screen uses it too (server/ never
 * reaches the browser bundle - tests/bundle.test.js).
 */

export const GAME_LABEL = { season: "Full Season", table: "Weekly Table", lastdigit: "Last Digit" };

const PHASE_WORDS = {
  "pre-deal": "not dealt",
  dealt: "dealt, schemes open",
  "schemes-processed": "schemes processed",
  stats: "stats in",
  finalized: "finished",
};

/** "Week 12 - dealt, schemes open", "Playoff round 2 - finished", or "No week yet". */
export function weekWords(week) {
  if (!week) return "No week yet";
  const name = week.type === "playoff" ? "Playoff round " + week.number : "Week " + week.number;
  return name + " - " + (PHASE_WORDS[week.phase] ?? week.phase);
}

/** Case-insensitive match on league name, id, or any commissioner's email. */
export function matchesLeague(league, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  if (String(league.name ?? "").toLowerCase().includes(q)) return true;
  if (String(league.id ?? "").toLowerCase().includes(q)) return true;
  return (league.commissioners ?? []).some((e) => String(e ?? "").toLowerCase().includes(q));
}

/** Problems first, then by name - the list is for finding what needs looking at. */
export function sortLeagues(list) {
  return list.slice().sort((a, b) =>
    (b.problems ?? 0) - (a.problems ?? 0) ||
    String(a.name ?? "").localeCompare(String(b.name ?? "")) ||
    String(a.id).localeCompare(String(b.id)));
}

/** Which way the clock is set: "All automatic", "Manual", or which parts run themselves. */
export function clockWords(auto) {
  if (!auto) return "Manual";
  const on = [
    auto.processSchemes && "schemes",
    auto.advanceWeek && "finalize + deal",
    auto.pullStats && "stats",
  ].filter(Boolean);
  if (on.length === 3) return "All automatic";
  if (!on.length) return "Manual";
  return "Automatic: " + on.join(", ");
}
