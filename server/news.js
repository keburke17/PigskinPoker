/* "Email me when new leagues open" (Scott, 2026-12-20).
 *
 * People tick a box - on the first screen after sign-in, in My Account, or with "Notify
 * me when it opens" on a closed game - and on June 1, when new leagues open each year
 * (server/offseason.js), they get one email saying so. Nobody is put on the list by
 * signing up; it is off until ticked. Every email carries its own unsubscribe link and
 * the List-Unsubscribe headers mail clients show as a button.
 *
 * Run from the hourly job (netlify/functions/run-cycle-scheduled.mjs). Once a year per
 * person: `news_sent_year` is written BEFORE the send, so a retried hour never mails
 * anybody twice - a missed email is better than a repeated one, as with the renewal
 * reminders. At most BATCH people an hour, so one run never outlasts the function.
 */

import { opensAt, SITE_TZ } from "./offseason.js";
import { sendEmail, siteUrl } from "./email/resend.js";
import { renderLeaguesOpen } from "./email/templates.js";
import { NEWS, isSigningConfigured, listUnsubscribeHeaders, unsubscribeUrl } from "./email/unsubscribe.js";

const DAY = 24 * 60 * 60 * 1000;
/** How long after June 1 the email still goes - a person missed by a bad hour still hears. */
export const NEWS_WINDOW_DAYS = 30;
const BATCH = 40;

/**
 * Is the "leagues are open" email due, and for which year?
 * @returns {{ year: number, openAt: number } | null}
 */
export function leaguesOpenNewsDue(now, tz = SITE_TZ) {
  const year = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric" }).format(new Date(now)));
  const openAt = opensAt(year, tz);
  if (now < openAt || now >= openAt + NEWS_WINDOW_DAYS * DAY) return null;
  return { year, openAt };
}

export async function sendLeaguesOpenNews(db, { now = Date.now(), env = process.env } = {}) {
  const due = leaguesOpenNewsDue(now);
  if (!due) return { due: false, sent: 0 };
  if (!isSigningConfigured(env)) return { due: true, sent: 0, why: "NOTIFY_SIGNING_SECRET is not set - not sending without an unsubscribe link" };

  /* Who ticked the box before this June 1 and has not had this year's email. */
  const waiting = () => db.from("notification_prefs").select("user_id")
    .eq("site_news", true).lt("site_news_at", new Date(due.openAt).toISOString())
    .or("news_sent_year.is.null,news_sent_year.lt." + due.year);
  const { data: candidates, error } = await waiting().limit(BATCH);
  if (error) return { due: true, sent: 0, why: error.message };
  if (!candidates?.length) return { due: true, sent: 0 };

  /* Claim them - the same conditions again, so two overlapping runs cannot both send. */
  const { data: claimed, error: claimError } = await db.from("notification_prefs")
    .update({ news_sent_year: due.year })
    .in("user_id", candidates.map((c) => c.user_id))
    .eq("site_news", true)
    .or("news_sent_year.is.null,news_sent_year.lt." + due.year)
    .select("user_id");
  if (claimError) return { due: true, sent: 0, why: claimError.message };

  const site = siteUrl(env);
  let sent = 0;
  for (const { user_id: userId } of claimed ?? []) {
    try {
      const { data } = await db.auth.admin.getUserById(userId);
      const to = data?.user?.email;
      if (!to) continue;
      const message = renderLeaguesOpen({ year: due.year, site, unsubscribeUrl: unsubscribeUrl(site, userId, NEWS, env) });
      const r = await sendEmail(
        { to, ...message, headers: listUnsubscribeHeaders(site, userId, NEWS, env) },
        { idempotencyKey: "leagues-open:" + due.year + ":" + userId, env },
      );
      if (r.ok) sent++;
    } catch (e) {
      console.warn("leagues-open email: " + (e?.message ?? e));
    }
  }
  return { due: true, year: due.year, claimed: claimed?.length ?? 0, sent };
}
