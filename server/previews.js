/* The game previews (Scott, 2026-12-20) - the server's half.
 *
 * Counting an open is the ONE write on the site that needs no sign-in: the people the
 * previews are for have not made an account yet. It writes a row to a server-only table
 * and nothing else - the game, a random device id, whether they were signed in - so the
 * worst a script can do is inflate a number on the admin console. Opens past
 * PREVIEW_PER_HOUR from one device are dropped, and the reply is the same either way.
 */

import { verifyAccount, verifySiteAdmin, AUTH_ERRORS } from "./auth.js";
import { cleanPreviewOpen, previewSummary, PREVIEW_PER_HOUR } from "../src/storage/previews.js";
import { selectAll } from "../src/storage/selectAll.js";

const fail = (status, error) => ({ status, body: { ok: false, error } });
const good = (body = {}) => ({ status: 200, body: { ok: true, ...body } });
const HOUR = 60 * 60 * 1000;

export async function logPreviewOpen(db, { game, visitor, accountToken, now = Date.now() }) {
  const checked = cleanPreviewOpen({ game, visitor });
  if (checked.error) return fail(400, checked.error);
  const user = accountToken ? await verifyAccount(db, accountToken) : null;

  if (checked.row.visitor) {
    const { count, error } = await db.from("preview_opens")
      .select("id", { count: "exact", head: true })
      .eq("visitor", checked.row.visitor).gte("created_at", new Date(now - HOUR).toISOString());
    if (error) return fail(500, error.message);
    if ((count ?? 0) >= PREVIEW_PER_HOUR) return good();
  }

  const { error } = await db.from("preview_opens").insert({
    ...checked.row,
    signed_in: !!user,
    user_id: user?.id ?? null,
  });
  if (error) return fail(500, error.message);
  return good();
}

/** The Overview tab's Game Previews card. */
export async function adminPreviews(db, { accountToken, now = Date.now() }) {
  if (!(await verifySiteAdmin(db, accountToken))) {
    return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  }
  const { data, error } = await selectAll(() =>
    db.from("preview_opens").select("id, game, visitor, signed_in, created_at").order("id"));
  if (error) return fail(500, error.message);
  return good(previewSummary(data, now));
}
