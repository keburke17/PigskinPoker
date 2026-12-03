/* The minute job behind live stats (OQ-42, docs/LIVE-STATS-PILOT.md).
 *
 * A PEER OF api.mjs, like pull-stats-scheduled.mjs: it runs inside our own deployment on
 * the secret key and calls server/ directly, so there is no new route and no new
 * credential. Thin on purpose; the decisions are in server/livePull.js.
 *
 * WHAT IT CAN DO: read balldontlie and write live_stat_snapshots. Nothing else - no
 * league, stat line, roster or standing. Live numbers are display only.
 *
 * WHEN IT DOES ANYTHING: only with BALLDONTLIE_API_KEY set, at least one league opted in,
 * and a game on in one of their weeks. Every other minute it is two small queries and no
 * outbound request. Removing the key switches the whole thing off with no deploy.
 */

import { createSecretClient } from "../../server/supabase.js";
import { scheduledLivePull } from "../../server/livePull.js";

export async function handler() {
  let db;
  try {
    db = createSecretClient();
  } catch (e) {
    console.error("[live-stats] not configured:", e.message);
    return { statusCode: 500 };
  }

  try {
    const body = await scheduledLivePull(db, {});
    /* Quiet minutes say nothing: this runs 1,440 times a day and most of them are
     * "no game on". A run that read something, or failed, is logged. */
    if (body.weeks.length || !body.ok) console.log("[live-stats]", JSON.stringify(body));
    if (!body.ok) {
      console.error("[live-stats] RUN FAILED:", body.why || JSON.stringify(body.weeks));
      return { statusCode: 500 };
    }
    return { statusCode: 200 };
  } catch (e) {
    console.error("[live-stats] unexpected:", e?.stack || e?.message || e);
    return { statusCode: 500 };
  }
}
