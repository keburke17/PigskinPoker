/* The safety net (Scott, 2026-12-18): "if for whatever reason a league just vanishes, i
 * need a safety net".
 *
 * Before anything takes a league away, or a team out of one, the server saves a full
 * copy of the league (`pp_snapshot_league`, migration 20261218000000): the hourly
 * removal, a commissioner's Delete League, a renewal, a team removed or leaving. A site
 * admin sees every copy on the admin console's Saved Copies tab and can put a league back
 * exactly as it was in one (`pp_restore_league`) - whether the league is gone or still
 * there. Putting one back copies the league as it is first, so that can be undone too.
 *
 * Taking a copy is BEST EFFORT: a failure is logged and the removal still happens. That is
 * the choice that keeps the site working before the migration is applied; once it is, a
 * copy failing is a bug, and the log line says which league.
 */

import { verifySiteAdmin, AUTH_ERRORS } from "./auth.js";

const fail = (status, error, extra = {}) => ({ status, body: { ok: false, error, ...extra } });
const good = (body) => ({ status: 200, body: { ok: true, ...body } });
const refuse = () => fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);

/** Copies are kept this long, then the hourly off-season step clears them. */
export const KEEP_COPIES_DAYS = 400;

/** What each reason reads as on the admin's list. */
export const REASON_WORDS = {
  removed: "Removed automatically (not renewed)",
  deleted: "Deleted by its commissioner",
  renewed: "Last season, just before renewing",
  team_removed: "Just before a team was removed",
  team_left: "Just before a manager left",
  restore: "Just before a saved copy was put back",
};

/**
 * Save a copy of a league. Never throws, never refuses: returns the copy's id, or null.
 */
export async function saveCopy(db, leagueId, reason, note = null, aboutAt = null) {
  try {
    const { data, error } = await db.rpc("pp_snapshot_league", {
      p_league: leagueId, p_reason: reason, p_note: note,
      p_about: aboutAt == null ? null : new Date(aboutAt).toISOString(),
    });
    if (error) {
      console.warn("[safety net] no copy of league " + leagueId + " (" + reason + ") - " + error.message);
      return null;
    }
    return data ?? null;
  } catch (e) {
    console.warn("[safety net] no copy of league " + leagueId + " (" + reason + ") - " + (e?.message ?? e));
    return null;
  }
}

/** Clear copies older than KEEP_COPIES_DAYS. Best effort, like saveCopy. */
export async function pruneCopies(db, now = Date.now()) {
  const before = new Date(now - KEEP_COPIES_DAYS * 864e5).toISOString();
  const { error } = await db.from("league_snapshots").delete().lt("taken_at", before);
  if (error) console.warn("[safety net] old copies not cleared - " + error.message);
}

/**
 * For each league put back after the hourly job removed it: the removal moment it was
 * removed at. The job does not remove it again for that moment or any earlier one - only
 * at the next removal moment, a year on.
 */
export async function removalSparedUntil(db) {
  const { data, error } = await db.from("league_snapshots")
    .select("league_id, about_at").eq("reason", "removed")
    .not("restored_at", "is", null).not("about_at", "is", null);
  if (error) return new Map();
  const out = new Map();
  for (const r of data ?? []) {
    const at = Date.parse(r.about_at);
    if (!out.has(r.league_id) || at > out.get(r.league_id)) out.set(r.league_id, at);
  }
  return out;
}

const countsOf = (data) => ({
  teams: (data?.teams ?? []).length,
  members: (data?.league_members ?? []).length,
  weeks: (data?.periods ?? []).length,
});

/**
 * Every saved copy, newest first, without the copy itself: which league, when, why, how
 * big, and whether the league is still on the site.
 */
export async function adminSavedCopies(db, { accountToken, query = "" }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  /* The rows are read whole to count teams and weeks; copies are few (a removal or a
   * renewal a year per league), so this stays small. */
  let q = db.from("league_snapshots")
    .select("id, league_id, league_name, mode, reason, note, taken_at, restored_at, data")
    .order("taken_at", { ascending: false }).limit(200);
  const needle = String(query ?? "").trim();
  if (needle) q = q.ilike("league_name", "%" + needle.replace(/[%_]/g, "") + "%");
  const { data, error } = await q;
  if (error) return fail(500, error.message);
  const ids = [...new Set((data ?? []).map((r) => r.league_id))];
  const { data: live } = ids.length
    ? await db.from("leagues").select("id").in("id", ids)
    : { data: [] };
  const here = new Set((live ?? []).map((l) => l.id));
  return good({
    copies: (data ?? []).map((r) => ({
      id: r.id,
      leagueId: r.league_id,
      league: r.league_name,
      game: r.mode ?? "season",
      reason: r.reason,
      why: REASON_WORDS[r.reason] ?? r.reason,
      note: r.note,
      takenAt: r.taken_at,
      restoredAt: r.restored_at,
      stillThere: here.has(r.league_id),
      season: (r.data?.seasons ?? [])[0]?.year ?? null,
      ...countsOf(r.data),
    })),
  });
}

/**
 * Put a league back exactly as it was in a saved copy. If the league is still there it
 * is copied first and then replaced - everything that happened in it since is undone.
 */
export async function adminRestoreCopy(db, { accountToken, snapshotId }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return refuse();
  if (!snapshotId) return fail(400, "Which saved copy?");
  const { data: snap, error: readError } = await db.from("league_snapshots")
    .select("id, league_id, league_name, taken_at").eq("id", snapshotId).maybeSingle();
  if (readError) return fail(500, readError.message);
  if (!snap) return fail(404, "That saved copy is not there.");

  const { error } = await db.rpc("pp_restore_league", { p_snapshot: snapshotId });
  if (error) return fail(500, "Could not put the league back: " + error.message);

  const when = new Date(snap.taken_at).toISOString().slice(0, 10);
  const { data: season } = await db.from("seasons").select("id").eq("league_id", snap.league_id).maybeSingle();
  if (season) {
    await db.from("events").insert({
      season_id: season.id,
      type: "season",
      text: "The league was put back as it was on " + when + " by a Week to Week admin.",
    });
  }
  await db.from("admin_actions").insert({
    league_id: snap.league_id,
    admin_email: admin.email ?? "unknown",
    action: "restore",
    ok: true,
    message: "Put back the copy of " + snap.taken_at,
  });
  return good({ leagueId: snap.league_id, name: snap.league_name });
}
