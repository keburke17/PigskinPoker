/* The game previews (Scott, 2026-12-20) - the server's half.
 *
 * Counting an open is one of the two writes on the site that need no sign-in (the other
 * is a page view, server/traffic.js): the people the
 * previews are for have not made an account yet. It writes a row to a server-only table
 * and nothing else - the game, a random device id, whether they were signed in - so the
 * worst a script can do is inflate a number on the admin console. Opens past
 * PREVIEW_PER_HOUR from one device are dropped, and the reply is the same either way.
 * The counts are read by the admin console's Traffic tab (server/traffic.js).
 */

import { verifyAccount } from "./auth.js";
import { cleanPreviewOpen, PREVIEW_PER_HOUR } from "../src/storage/previews.js";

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
