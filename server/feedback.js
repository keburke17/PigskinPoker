/* The Feedback button (Scott, 2026-12-15) - the server's half.
 *
 * Anyone signed in may send a note; only the site admins read them. The table is
 * server-only (20261216000000_feedback.sql), so both halves come through here.
 *
 * A note names a league only if the sender is in it: the league id comes from the
 * browser, and a stranger's id would otherwise put their note in somebody else's
 * league in the console.
 */

import { verifyAccount, verifySiteAdmin, AUTH_ERRORS } from "./auth.js";
import { cleanFeedback, FEEDBACK_PER_HOUR } from "../src/storage/feedback.js";
import { shortName } from "../src/storage/profile.js";

const fail = (status, error, extra = {}) => ({ status, body: { ok: false, error, ...extra } });
const good = (body) => ({ status: 200, body: { ok: true, ...body } });
const refuse = () => fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
const HOUR = 60 * 60 * 1000;

export async function sendFeedback(db, { accountToken, feedback = {}, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in first.");
  const checked = cleanFeedback(feedback);
  if (checked.error) return fail(400, checked.error);

  const since = new Date(now - HOUR).toISOString();
  const { count, error: countError } = await db.from("feedback")
    .select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", since);
  if (countError) return fail(500, countError.message);
  if ((count ?? 0) >= FEEDBACK_PER_HOUR) {
    return fail(429, "That is a lot of feedback in one hour - thank you. Try again a little later.");
  }

  let leagueId = null;
  if (feedback.leagueId) {
    const { data: member } = await db.from("league_members")
      .select("league_id").eq("league_id", feedback.leagueId).eq("user_id", user.id).maybeSingle();
    if (member) leagueId = member.league_id;
  }

  const { error } = await db.from("feedback").insert({ ...checked.row, user_id: user.id, league_id: leagueId });
  if (error) return fail(500, error.message);
  return good({});
}

/** How many notes nobody has marked done - the red count. Never throws. */
export async function newFeedbackCount(db) {
  const { count, error } = await db.from("feedback")
    .select("id", { count: "exact", head: true }).is("done_at", null);
  return error ? 0 : (count ?? 0);
}

/**
 * The admin console's Feedback tab. `show`: "new" (the default), "done" or "all".
 * The newest 200; there is no paging, because the tab is a to-do list rather than an
 * archive.
 */
export async function adminFeedback(db, { accountToken, show = "new" }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  let q = db.from("feedback")
    .select("id, user_id, league_id, topic, body, screen, week_label, device, created_at, done_at, done_by")
    .order("created_at", { ascending: false }).limit(200);
  if (show === "new") q = q.is("done_at", null);
  else if (show === "done") q = q.not("done_at", "is", null);
  const { data: rows, error } = await q;
  if (error) return fail(500, error.message);

  const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
  const leagueIds = [...new Set(rows.map((r) => r.league_id).filter(Boolean))];
  const [profiles, leagues, emails] = await Promise.all([
    userIds.length ? db.from("profiles").select("user_id, first_name, last_name").in("user_id", userIds) : { data: [] },
    leagueIds.length ? db.from("leagues").select("id, name").in("id", leagueIds) : { data: [] },
    Promise.all(userIds.map(async (id) => {
      const { data } = await db.auth.admin.getUserById(id);
      return [id, data?.user?.email ?? null];
    })),
  ]);
  const nameOf = Object.fromEntries((profiles.data ?? []).map((p) => [p.user_id, shortName(p.first_name, p.last_name)]));
  const leagueOf = Object.fromEntries((leagues.data ?? []).map((l) => [l.id, l.name]));
  const emailOf = Object.fromEntries(emails);

  const [newCount, doneCount] = await Promise.all([
    newFeedbackCount(db),
    db.from("feedback").select("id", { count: "exact", head: true }).not("done_at", "is", null).then((r) => r.count ?? 0),
  ]);

  return good({
    counts: { new: newCount, done: doneCount },
    items: rows.map((r) => ({
      id: r.id,
      topic: r.topic,
      body: r.body,
      name: (r.user_id && nameOf[r.user_id]) || null,
      email: (r.user_id && emailOf[r.user_id]) || null,
      leagueId: r.league_id,
      leagueName: (r.league_id && leagueOf[r.league_id]) || null,
      screen: r.screen,
      weekLabel: r.week_label,
      device: r.device,
      createdAt: r.created_at,
      doneAt: r.done_at,
    })),
  });
}

/** Mark a note done, or (done: false) back to new. */
export async function adminFeedbackDone(db, { accountToken, id, done = true, now = Date.now() }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return refuse();
  if (!id) return fail(400, "Which note?");
  const { data, error } = await db.from("feedback")
    .update(done ? { done_at: new Date(now).toISOString(), done_by: admin.email ?? null } : { done_at: null, done_by: null })
    .eq("id", id).select("id");
  if (error) return fail(500, error.message);
  if (!data?.length) return fail(404, "That note is gone.");
  return good({});
}
