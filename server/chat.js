/* League chat - the server's half. OQ-49, Scott 2026-12-17.
 *
 * Every chat write comes through here with the secret key; the browser can read its own
 * league's messages (for Realtime) and write nothing. What this file decides:
 *
 *   - WHO: a member of the league, checked against league_members like every other
 *     league route. A site admin who is not a member reads and writes nothing here - the
 *     admin console's Chat Reports tab is his way in.
 *   - WHAT: typed words pass the word list (src/chat/filter.js) or are refused with the
 *     reason. Moves are ids from src/chat/moves.js and nothing else, so a move never
 *     carries anything typed.
 *   - HOW MANY: 20 typed messages a minute (a stuck key, not a person); three trash-talk
 *     moves a day in the league's own time zone. Return fire (one per move aimed at you)
 *     and revenge (one per player stolen from you who flopped) are free.
 *   - REVENGE IS CHECKED HERE, from the server's own copy of the league, with the same
 *     function the picker uses (revengeOptions) - a browser cannot unlock one by asking.
 *   - Delete is the commissioner's, in his own league. Report is anyone's but the author's.
 *
 * NOTHING IN THE GAME READS A MESSAGE. No score, standing or scheme moves because of
 * anything here.
 */

import { verifySession, verifySiteAdmin, isCommissioner, AUTH_ERRORS } from "./auth.js";
import { fetchLeagueRows, hydrate } from "./league.js";
import { wallClock, instantOf } from "./tz.js";
import { cleanChatText } from "../src/chat/filter.js";
import { PLAYBOOK, TRASH_PER_DAY, moveText, playbookMove, revengeMove } from "../src/chat/moves.js";
import { revengeOptions } from "../src/chat/moments.js";
import { shortName } from "../src/storage/profile.js";

const fail = (status, error, extra = {}) => ({ status, body: { ok: false, error, ...extra } });
const good = (body) => ({ status: 200, body: { ok: true, ...body } });
const noSession = () => fail(AUTH_ERRORS.noSession.status, AUTH_ERRORS.noSession.error);

export const TEXT_PER_MINUTE = 20;
export const FEED_LIMIT = 200;
export const TAGS_LIMIT = 30;
export const MENTIONS_MAX = 12;
const COLS = "id, league_id, user_id, team_id, kind, body, move_id, target_team_id, target_all, reply_to, player_id, extra, created_at, removed_at, removed_by";
const PLAYBOOK_IDS = PLAYBOOK.map((m) => m.id);

async function leagueBits(db, leagueId) {
  const [teams, league] = await Promise.all([
    db.from("teams").select("id, legacy_id, name").eq("league_id", leagueId),
    db.from("leagues").select("tz").eq("id", leagueId).maybeSingle(),
  ]);
  if (teams.error) throw new Error(teams.error.message);
  const rows = teams.data ?? [];
  return {
    tz: league.data?.tz || "America/New_York",
    legacyOf: new Map(rows.map((t) => [t.id, t.legacy_id])),
    uuidOf: new Map(rows.map((t) => [t.legacy_id, t.id])),
    nameOf: new Map(rows.map((t) => [t.id, t.name])),
  };
}

async function playerUuid(db, leagueId, legacyId) {
  if (!legacyId) return null;
  const { data } = await db.from("players").select("id").eq("league_id", leagueId).eq("legacy_id", legacyId).maybeSingle();
  return data?.id ?? null;
}

/* Midnight today, in the league's time zone - when "three a day" starts over. */
export function dayStart(now, tz) {
  const w = wallClock(now, tz);
  return instantOf({ year: w.year, month: w.month, day: w.day }, tz);
}

async function namesFor(db, userIds) {
  if (!userIds.length) return {};
  const { data } = await db.from("profiles").select("user_id, first_name, last_name").in("user_id", userIds);
  return Object.fromEntries((data ?? []).map((p) => [p.user_id, shortName(p.first_name, p.last_name)]));
}

function shape(row, bits, names) {
  const removed = !!row.removed_at;
  return {
    id: row.id,
    kind: row.kind,
    at: row.created_at,
    authorId: row.user_id,
    authorName: (row.user_id && names[row.user_id]) || null,
    teamId: row.team_id ? bits.legacyOf.get(row.team_id) ?? null : null,
    body: removed ? null : row.body,
    moveId: removed ? null : row.move_id,
    target: row.target_all ? "all" : row.target_team_id ? bits.legacyOf.get(row.target_team_id) ?? null : null,
    replyTo: row.reply_to,
    extra: removed || row.kind === "text" ? null : row.extra,
    /* Who a typed message tags ("@Aaron"), as team ids (Scott, 2026-12-20). */
    mentions: removed ? [] : ((row.extra && row.extra.mentions) || []).map((id) => bits.legacyOf.get(id)).filter(Boolean),
    removed,
    removedBy: row.removed_by,
  };
}

/* How many of today's three this person has used, in this league. */
async function movesUsedToday(db, leagueId, userId, now, tz) {
  const { count, error } = await db.from("chat_messages")
    .select("id", { count: "exact", head: true })
    .eq("league_id", leagueId).eq("user_id", userId).eq("kind", "move")
    .is("reply_to", null).in("move_id", PLAYBOOK_IDS)
    .gte("created_at", new Date(dayStart(now, tz)).toISOString());
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/**
 * The feed: the league chat (or one player's chatter, with `playerId`), oldest first,
 * the newest 200. With it, what the picker needs: moves left today, which moves aimed at
 * you have been answered, and which revenge moves are spent.
 */
export async function chatFeed(db, { leagueId, token, playerId = null, now = Date.now() }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return noSession();
  const bits = await leagueBits(db, leagueId);

  let q = db.from("chat_messages").select(COLS).eq("league_id", leagueId)
    .order("created_at", { ascending: false }).limit(FEED_LIMIT);
  if (playerId) {
    const pid = await playerUuid(db, leagueId, playerId);
    if (!pid) return good({ items: [], trashLeft: 0, returned: [], usedRevenge: [] });
    q = q.eq("player_id", pid);
  } else {
    q = q.is("player_id", null);
  }
  const { data, error } = await q;
  if (error) return fail(500, error.message);
  const rows = (data ?? []).slice().reverse();
  const names = await namesFor(db, [...new Set(rows.map((r) => r.user_id).filter(Boolean))]);

  /* Mine, for the picker: what I have already answered, and which revenge I have used. */
  const { data: mine } = await db.from("chat_messages").select("reply_to, extra")
    .eq("league_id", leagueId).eq("user_id", session.userId).eq("kind", "move");
  const used = await movesUsedToday(db, leagueId, session.userId, now, bits.tz);

  /* Tagged: player-chatter messages that tag my team, for the Chat tab's TAGGED box and
   * its red count (Scott, 2026-12-20). League-chat tags are already in the feed above. */
  let tags = [];
  if (!playerId && session.teamId) {
    const { data: tagged } = await db.from("chat_messages").select(COLS).eq("league_id", leagueId)
      .not("player_id", "is", null).is("removed_at", null).neq("user_id", session.userId)
      .contains("extra", { mentions: [session.teamId] })
      .order("created_at", { ascending: false }).limit(TAGS_LIMIT);
    if (tagged?.length) {
      const [{ data: players }, tagNames] = await Promise.all([
        db.from("players").select("id, legacy_id").in("id", [...new Set(tagged.map((t) => t.player_id))]),
        namesFor(db, [...new Set(tagged.map((t) => t.user_id).filter(Boolean))]),
      ]);
      const legacyPlayer = new Map((players ?? []).map((pl) => [pl.id, pl.legacy_id]));
      tags = tagged.map((t) => ({ ...shape(t, bits, tagNames), playerId: legacyPlayer.get(t.player_id) ?? null }))
        .filter((t) => t.playerId);
    }
  }

  return good({
    items: rows.map((r) => shape(r, bits, names)),
    tags,
    me: {
      userId: session.userId,
      teamId: session.teamId ? bits.legacyOf.get(session.teamId) ?? null : null,
      commissioner: isCommissioner(session),
    },
    trashLeft: Math.max(0, TRASH_PER_DAY - used),
    returned: (mine ?? []).map((m) => m.reply_to).filter(Boolean),
    usedRevenge: (mine ?? []).map((m) => m.extra && m.extra.stealKey).filter(Boolean),
  });
}

/**
 * Send a message, a move, or a player-chatter comment.
 *
 * `message`: { kind: "text", body, playerId?, mentions?: teamLegacyId[] } or
 *            { kind: "move", moveId, target: teamLegacyId | "all", replyTo?, stealKey? }
 */
export async function sendChat(db, { leagueId, token, message = {}, now = Date.now() }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return noSession();
  const bits = await leagueBits(db, leagueId);
  const row = { league_id: leagueId, user_id: session.userId, team_id: session.teamId ?? null };

  if (message.kind === "text") {
    const checked = cleanChatText(message.body);
    if (checked.error) return fail(400, checked.error, checked.blocked ? { blocked: true } : {});
    const { count } = await db.from("chat_messages").select("id", { count: "exact", head: true })
      .eq("user_id", session.userId).gte("created_at", new Date(now - 60 * 1000).toISOString());
    if ((count ?? 0) >= TEXT_PER_MINUTE) return fail(429, "Slow down a little - try again in a minute.");
    row.kind = "text";
    row.body = checked.body;
    if (message.playerId) {
      row.player_id = await playerUuid(db, leagueId, message.playerId);
      if (!row.player_id) return fail(404, "That player is not in this league.");
    }
    /* Tags: teams in this league, never yourself, each once. A tag for a team that is
     * not here is dropped rather than refusing the message. */
    if (Array.isArray(message.mentions) && message.mentions.length) {
      const ids = [...new Set(message.mentions.map((m) => bits.uuidOf.get(m)).filter(Boolean))]
        .filter((id) => id !== session.teamId).slice(0, MENTIONS_MAX);
      if (ids.length) row.extra = { mentions: ids };
    }
  } else if (message.kind === "move") {
    const playbook = playbookMove(message.moveId);
    const revenge = revengeMove(message.moveId);
    if (!playbook && !revenge) return fail(400, "That is not a move.");
    row.kind = "move";
    row.move_id = message.moveId;

    if (revenge) {
      const myLegacy = session.teamId ? bits.legacyOf.get(session.teamId) : null;
      const rows = await fetchLeagueRows(db, leagueId);
      const state = rows ? hydrate(rows) : null;
      const options = state ? revengeOptions(state, myLegacy, now) : [];
      const { data: mine } = await db.from("chat_messages").select("extra")
        .eq("league_id", leagueId).eq("user_id", session.userId).eq("kind", "move").not("extra", "is", null);
      const spent = new Set((mine ?? []).map((m) => m.extra && m.extra.stealKey).filter(Boolean));
      const pick = options.find((o) =>
        !spent.has(o.stealKey) &&
        (message.stealKey ? o.stealKey === message.stealKey : o.thiefId === message.target));
      if (!pick) return fail(400, "Revenge is only for a player stolen from you who scored under 5, once his game is over.");
      row.target_team_id = bits.uuidOf.get(pick.thiefId) ?? null;
      row.extra = { stealKey: pick.stealKey, player: pick.player, points: pick.points, day: pick.day };
    } else if (message.replyTo) {
      const { data: orig } = await db.from("chat_messages").select("id, league_id, user_id, team_id, kind, target_team_id, target_all, removed_at")
        .eq("id", message.replyTo).maybeSingle();
      const aimedAtMe = orig && (orig.target_all || (session.teamId && orig.target_team_id === session.teamId));
      if (!orig || orig.league_id !== leagueId || orig.kind !== "move" || orig.user_id === session.userId || !aimedAtMe) {
        return fail(400, "You can only return fire on a move aimed at you.");
      }
      const { count } = await db.from("chat_messages").select("id", { count: "exact", head: true })
        .eq("user_id", session.userId).eq("reply_to", orig.id);
      if ((count ?? 0) > 0) return fail(400, "You already returned fire on that one.");
      row.reply_to = orig.id;
      row.target_team_id = orig.team_id;
      if (!row.target_team_id) return fail(400, "That team is gone.");
    } else {
      if (message.target === "all") {
        row.target_all = true;
      } else {
        row.target_team_id = bits.uuidOf.get(message.target) ?? null;
        if (!row.target_team_id) return fail(400, "Pick who it is for.");
      }
      if ((await movesUsedToday(db, leagueId, session.userId, now, bits.tz)) >= TRASH_PER_DAY) {
        return fail(429, "That's your " + TRASH_PER_DAY + " for today. More tomorrow.");
      }
    }
    if (row.target_team_id && row.target_team_id === session.teamId) return fail(400, "Not at yourself.");
  } else {
    return fail(400, "Nothing to send.");
  }

  const { data, error } = await db.from("chat_messages").insert(row).select(COLS).single();
  if (error) return fail(500, error.message);
  const names = await namesFor(db, [session.userId]);
  return good({ item: shape(data, bits, names) });
}

/** The commissioner's Delete, in his own league. The row stays; its words go. */
export async function removeChatMessage(db, { leagueId, token, id }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return noSession();
  if (!isCommissioner(session)) return fail(AUTH_ERRORS.notCommissioner.status, "Only the commissioner can delete a message.");
  const { data, error } = await db.from("chat_messages")
    .update({ removed_at: new Date().toISOString(), removed_by: "commissioner", body: null, move_id: null, extra: null })
    .eq("id", id).eq("league_id", leagueId).is("removed_at", null).select("id");
  if (error) return fail(500, error.message);
  if (!data?.length) return fail(404, "That message is gone.");
  return good({});
}

/** Anyone in the league but its author may report a message. Once each. */
export async function reportChatMessage(db, { leagueId, token, id }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return noSession();
  const { data: msg } = await db.from("chat_messages").select("id, league_id, user_id, kind, body, move_id, extra")
    .eq("id", id).maybeSingle();
  if (!msg || msg.league_id !== leagueId) return fail(404, "That message is gone.");
  if (msg.user_id === session.userId) return fail(400, "That one is yours.");
  const words = msg.kind === "move" ? (() => { const t = moveText(msg.move_id, msg.extra); return t ? t.head + ": " + t.line : msg.move_id; })() : msg.body;
  const { error } = await db.from("chat_reports").upsert(
    { message_id: msg.id, league_id: leagueId, reporter_id: session.userId, author_id: msg.user_id, body: words },
    { onConflict: "message_id,reporter_id", ignoreDuplicates: true }
  );
  if (error) return fail(500, error.message);
  return good({});
}

/* ------------------------------ the admins ------------------------------ */

/** How many reports nobody has dealt with - the red count. Never throws. */
export async function openChatReportCount(db) {
  const { count, error } = await db.from("chat_reports")
    .select("id", { count: "exact", head: true }).is("done_at", null);
  return error ? 0 : (count ?? 0);
}

/** The admin console's Chat Reports tab. `show`: "new" (the default), "done" or "all". */
export async function adminChatReports(db, { accountToken, show = "new" }) {
  if (!(await verifySiteAdmin(db, accountToken))) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  let q = db.from("chat_reports").select("id, message_id, league_id, reporter_id, author_id, body, created_at, done_at, done_by")
    .order("created_at", { ascending: false }).limit(200);
  if (show === "new") q = q.is("done_at", null);
  else if (show === "done") q = q.not("done_at", "is", null);
  const { data: rows, error } = await q;
  if (error) return fail(500, error.message);

  const people = [...new Set(rows.flatMap((r) => [r.reporter_id, r.author_id]).filter(Boolean))];
  const leagueIds = [...new Set(rows.map((r) => r.league_id).filter(Boolean))];
  const messageIds = rows.map((r) => r.message_id).filter(Boolean);
  const [names, leagues, messages] = await Promise.all([
    namesFor(db, people),
    leagueIds.length ? db.from("leagues").select("id, name").in("id", leagueIds) : { data: [] },
    messageIds.length ? db.from("chat_messages").select("id, removed_at, team_id").in("id", messageIds) : { data: [] },
  ]);
  const leagueOf = Object.fromEntries((leagues.data ?? []).map((l) => [l.id, l.name]));
  const removedOf = Object.fromEntries((messages.data ?? []).map((m) => [m.id, !!m.removed_at]));
  const teamIds = [...new Set((messages.data ?? []).map((m) => m.team_id).filter(Boolean))];
  const { data: teamRows } = teamIds.length ? await db.from("teams").select("id, name").in("id", teamIds) : { data: [] };
  const teamNameOf = Object.fromEntries((teamRows ?? []).map((t) => [t.id, t.name]));
  const teamOf = Object.fromEntries((messages.data ?? []).map((m) => [m.id, m.team_id ? teamNameOf[m.team_id] ?? null : null]));

  return good({
    count: await openChatReportCount(db),
    items: rows.map((r) => ({
      id: r.id,
      messageId: r.message_id,
      body: r.body,
      leagueId: r.league_id,
      leagueName: (r.league_id && leagueOf[r.league_id]) || null,
      author: (r.author_id && names[r.author_id]) || null,
      team: (r.message_id && teamOf[r.message_id]) || null,
      reporter: (r.reporter_id && names[r.reporter_id]) || null,
      removed: r.message_id ? !!removedOf[r.message_id] : true,
      createdAt: r.created_at,
      doneAt: r.done_at,
    })),
  });
}

/**
 * Deal with a report: `remove` takes the message down ("Message removed" in the league,
 * no name given) and closes every report of it; otherwise this report is closed as fine.
 */
export async function adminChatReportDone(db, { accountToken, id, remove = false, now = Date.now() }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  const { data: report } = await db.from("chat_reports").select("id, message_id").eq("id", id).maybeSingle();
  if (!report) return fail(404, "That report is gone.");
  const at = new Date(now).toISOString();
  if (remove && report.message_id) {
    const { error } = await db.from("chat_messages")
      .update({ removed_at: at, removed_by: "admin", body: null, move_id: null, extra: null })
      .eq("id", report.message_id).is("removed_at", null);
    if (error) return fail(500, error.message);
  }
  const close = db.from("chat_reports").update({ done_at: at, done_by: admin.email ?? null });
  const { error } = remove && report.message_id
    ? await close.eq("message_id", report.message_id).is("done_at", null)
    : await close.eq("id", report.id);
  if (error) return fail(500, error.message);
  return good({});
}
