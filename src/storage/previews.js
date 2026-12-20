/* The game previews on the homepage (Scott, 2026-12-20) - the rules both sides share.
 *
 * Each game card has a "How it plays" link that opens a few drawn screens and the rules,
 * for people arriving from an ad while Full Season and Last Digit are closed to new
 * leagues. Every open is counted for the admin console's Overview tab.
 *
 * Pure, so the server's check and the admin numbers can be tested without a database.
 */

export const PREVIEW_GAMES = ["season", "table", "lastdigit"];

/* Opens from one device in an hour beyond this are not counted - plenty for someone
 * flicking between the three games, and a ceiling on a script. Signed out, a device is
 * all there is to go on, so this is a damper rather than a lock. */
export const PREVIEW_PER_HOUR = 30;

const VISITOR_RE = /^[A-Za-z0-9_-]{8,40}$/;

/**
 * Check one open before it is saved.
 * @returns {{row: object} | {error: string}}
 */
export function cleanPreviewOpen({ game, visitor } = {}) {
  if (!PREVIEW_GAMES.includes(game)) return { error: "Which game?" };
  const v = String(visitor ?? "");
  return { row: { game, visitor: VISITOR_RE.test(v) ? v : null } };
}

/**
 * The numbers on the Overview tab, from the stored rows.
 * @param {Array<{game: string, visitor: string|null, signed_in: boolean, created_at: string}>} rows
 */
export function previewSummary(rows = [], now = Date.now()) {
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const blank = () => ({ total: 0, thisWeek: 0, devices: 0, signedOut: 0 });
  const games = Object.fromEntries(PREVIEW_GAMES.map((g) => [g, blank()]));
  const all = blank();
  const seen = Object.fromEntries([...PREVIEW_GAMES, "all"].map((g) => [g, new Set()]));
  for (const r of rows) {
    const g = games[r.game];
    if (!g) continue;
    const recent = new Date(r.created_at).getTime() >= weekAgo;
    for (const [key, bucket] of [[r.game, g], ["all", all]]) {
      bucket.total += 1;
      if (recent) bucket.thisWeek += 1;
      if (!r.signed_in) bucket.signedOut += 1;
      if (r.visitor) seen[key].add(r.visitor);
    }
  }
  for (const g of PREVIEW_GAMES) games[g].devices = seen[g].size;
  all.devices = seen.all.size;
  return { games, all };
}

/* A random id for this device, kept in localStorage, so the console can tell ten opens
 * by one person from ten people. It names nobody and nothing else reads it. */
const VISITOR_KEY = "pigskin-preview-visitor";
export function previewVisitorId() {
  try {
    let v = localStorage.getItem(VISITOR_KEY);
    if (!v || !VISITOR_RE.test(v)) {
      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      v = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(VISITOR_KEY, v);
    }
    return v;
  } catch {
    return null;
  }
}
