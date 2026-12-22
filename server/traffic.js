/* The site's traffic (Scott, 2026-12-20) - the server's half.
 *
 * Like the preview counter, logging a page view needs NO sign-in: the homepage's
 * visitors are the people Scott wants to count, and most have no account yet. It writes
 * one row to the server-only `page_views` table and nothing else, so the worst a script
 * can do is inflate a number. Past VIEWS_PER_HOUR from one device it stops counting, and
 * the reply is the same either way.
 *
 * The Traffic tab reads the last 30 days. Site admins (Scott and Kyle) are left out of
 * every number, as on the Usage tab.
 */

import { verifyAccount, verifySiteAdmin, AUTH_ERRORS } from "./auth.js";
import { allUsers } from "./adminConsole.js";
import { cleanPageView, trafficSummary, VIEWS_PER_HOUR } from "../src/storage/traffic.js";
import { selectAll } from "../src/storage/selectAll.js";

const fail = (status, error) => ({ status, body: { ok: false, error } });
const good = (body = {}) => ({ status: 200, body: { ok: true, ...body } });
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export async function logPageView(db, { page, leagueId, visitor, source, accountToken, now = Date.now() }) {
  const checked = cleanPageView({ page, leagueId, visitor, source });
  if (checked.error) return fail(400, checked.error);
  const user = accountToken ? await verifyAccount(db, accountToken) : null;

  if (checked.row.visitor) {
    const { count, error } = await db.from("page_views")
      .select("id", { count: "exact", head: true })
      .eq("visitor", checked.row.visitor).gte("created_at", new Date(now - HOUR).toISOString());
    if (error) return fail(500, error.message);
    if ((count ?? 0) >= VIEWS_PER_HOUR) return good();
  }

  const row = { ...checked.row, signed_in: !!user, user_id: user?.id ?? null };
  let { error } = await db.from("page_views").insert(row);
  /* "champ" is a newer page than the table's list, until its migration is in
   * (20261224000000_beat_the_champ.sql): count it as "other" rather than lose it. */
  if (error?.code === "23514" && row.page === "champ") ({ error } = await db.from("page_views").insert({ ...row, page: "other" }));
  if (error) return fail(500, error.message);
  return good();
}

/** The admin console's Traffic tab. */
export async function adminTraffic(db, { accountToken, now = Date.now() }) {
  if (!(await verifySiteAdmin(db, accountToken))) {
    return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  }
  const since = new Date(now - 30 * DAY).toISOString();
  const weekAgo = new Date(now - 7 * DAY).toISOString();
  const [views, previews, users, admins, leagues, news, champHands] = await Promise.all([
    selectAll(() => db.from("page_views").select("id, page, league_id, visitor, signed_in, user_id, source, created_at").gte("created_at", since).order("id")),
    selectAll(() => db.from("preview_opens").select("id, game, visitor, signed_in, user_id, created_at").order("id")),
    allUsers(db),
    db.from("site_admins").select("email"),
    selectAll(() => db.from("leagues").select("id, name").order("id")),
    db.from("notification_prefs").select("user_id", { count: "exact", head: true }).eq("site_news", true),
    db.from("champ_hands").select("id", { count: "exact", head: true }).gte("finished_at", weekAgo),
  ]);
  /* Before the migration the tables are missing: say so plainly rather than a 500. */
  const missing = [views, previews].find((r) => r.error);
  if (missing) return fail(503, "Not counting yet - the traffic tables are not in this database (" + missing.error.message + ").");

  const adminEmails = new Set((admins.data ?? []).map((a) => String(a.email).toLowerCase()));
  const adminIds = new Set(users.filter((u) => u.email && adminEmails.has(String(u.email).toLowerCase())).map((u) => u.id));
  const leagueNames = Object.fromEntries((leagues.data ?? []).map((l) => [l.id, l.name]));

  return good(trafficSummary({
    views: views.data,
    previews: previews.data,
    users: users.map((u) => ({ id: u.id, created_at: u.created_at })),
    admins: adminIds,
    leagueNames,
    champHands: champHands.error ? 0 : (champHands.count ?? 0),
    newsList: news.error ? 0 : (news.count ?? 0),
    now,
  }));
}
