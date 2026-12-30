/* The admin console's small pure pieces: search, sort and the words for a league's state.
 *
 * docs/PLAN-AUTOMATIC-LEAGUES.md, step 4, part 1. Pure so it is testable without a
 * screen, and in src/ rather than server/ because the screen uses it too (server/ never
 * reaches the browser bundle - tests/bundle.test.js).
 */

export const GAME_LABEL = { season: "Full Season", table: "Weekly", lastdigit: "Last Digit", playoffs: "Playoffs" };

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
  const name = week.name ? week.name : week.type === "playoff" ? "Playoff round " + week.number : "Week " + week.number;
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

/* ---- People (Scott, 2026-12-15) ---- */

/** Case-insensitive match on a person's name, email, or any league or team they are in. */
export function matchesPerson(person, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  const hay = [
    person.firstName, person.lastName, (person.firstName || "") + " " + (person.lastName || ""), person.email,
    ...(person.leagues ?? []).flatMap((l) => [l.name, l.team]),
  ];
  return hay.some((h) => String(h ?? "").toLowerCase().includes(q));
}

/** "Mike D." for the table, "No name yet" when the person has not said. */
export function personLabel(person) {
  const f = String(person?.firstName ?? "").trim();
  const l = String(person?.lastName ?? "").trim();
  if (!f) return "No name yet";
  return l ? f + " " + l : f;
}

const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/** The People list as a spreadsheet: one row per person per league (or one with none). */
export function peopleCsv(people) {
  const rows = [["First name", "Last name", "Email", "Favorite team", "Joined", "Last seen", "League", "Game", "Role", "Team"]];
  for (const p of people ?? []) {
    const base = [p.firstName, p.lastName, p.email, p.favoriteTeam, p.joinedAt, p.lastSeenAt];
    const leagues = p.leagues?.length ? p.leagues : [null];
    for (const l of leagues) rows.push([...base, l?.name, l ? GAME_LABEL[l.mode] ?? l.mode : "", l?.role, l?.team]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}
