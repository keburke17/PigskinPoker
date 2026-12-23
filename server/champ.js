/* Beat the Champ's leaderboard - the server's half (Scott, 2026-12-22).
 *
 * THE BROWSER NEVER SENDS A SCORE. The server deals the hand, draws the redraw, and at
 * the end plays the browser's taps again with the game's own rules (src/champ/engine.js)
 * to work out what it scored. So every number on the board came from a real hand and
 * real moves.
 *
 * WHAT THIS DOES NOT STOP, plainly: these are real NFL games, so somebody can look a
 * card's stats up, and a program could play all four calls right. The game is only for
 * fun and the most a dealt hand gives is a win by a few points, so that is accepted.
 * What it does stop is made-up scores, redrawing until it suits, and replaying a hand.
 *
 * Dealing, redrawing and finishing need NO sign-in - most players have no account. A
 * finished hand goes on the board when it has an owner: at once if they are signed in,
 * otherwise when they sign in and claim it (`claimChampHands`).
 *
 * A USERNAME IS WHAT PUTS YOU ON A BOARD (Scott, 2026-12-22). A win is kept for its owner
 * either way, but the boards show, and count places among, only people who have picked
 * one - so the first time, picking it is the posting.
 */

import { AUTH_ERRORS, verifyAccount, verifySiteAdmin } from "./auth.js";
import data from "../src/champ/games.js";
import { buildPool, deal, gameFromIds, redraw, replay, steal } from "../src/champ/engine.js";
import { ALL_TIME_SIZE, BOARD_SIZE, dayBefore, lineupOf } from "../src/champ/board.js";
import { dayOf } from "../src/storage/traffic.js";
import { VISITOR_RE } from "../src/storage/previews.js";
import { checkUsername, usernameDoubt, usernameKey } from "../src/champ/username.js";

const fail = (status, error) => ({ status, body: { ok: false, error } });
const good = (body = {}) => ({ status: 200, body: { ok: true, ...body } });
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Two a minute for a solid hour. Past it the game still plays, off the board. */
export const HANDS_PER_HOUR = 120;
/* A hand left on a phone overnight can still be finished; last week's cannot. */
const HAND_LIFE = DAY;
const KEEP_HANDS = 30 * DAY;
const CLAIMS_AT_ONCE = 10;

/* Built once per running function: a few milliseconds, and never changes. */
let built = null;
const pool = () => (built ??= buildPool(data));

const names = (ids) => new Set(ids.map((id) => pool().cards[id]?.name).filter(Boolean));
const isPlace = (n) => Number.isInteger(n) && n >= 0 && n < 8;

async function readHand(db, id) {
  if (!UUID_RE.test(String(id ?? ""))) return { error: fail(400, "Which hand?") };
  const { data: hand, error } = await db.from("champ_hands").select("*").eq("id", id).maybeSingle();
  if (error) return { error: fail(500, error.message) };
  if (!hand || hand.version !== data.version) return { error: fail(404, "That hand is gone.") };
  return { hand };
}

/** A new hand. `after` is the last one's id, so its players sit out. */
export async function dealChampHand(db, { version, after = null, visitor = null, rng = Math.random, now = Date.now() }) {
  if (version !== data.version) return fail(409, "This page is an old copy of the game.");
  const device = VISITOR_RE.test(String(visitor ?? "")) ? String(visitor) : null;
  if (device) {
    const { count, error } = await db.from("champ_hands").select("id", { count: "exact", head: true })
      .eq("visitor", device).gte("created_at", new Date(now - HOUR).toISOString());
    if (error) return fail(500, error.message);
    if ((count ?? 0) >= HANDS_PER_HOUR) return fail(429, "That is a lot of hands for one hour.");
  }
  const last = after ? (await readHand(db, after)).hand : null;
  const recent = Array.isArray(last?.recent) ? last.recent : [];
  const game = deal(pool(), { recent: recent.map(names), rng });
  const mine = game.mine.map((c) => c.id);
  const champ = game.champ.map((c) => c.id);
  const { data: row, error } = await db.from("champ_hands").insert({
    version: data.version, mine, champ, visitor: device,
    recent: [[...mine, ...champ], ...recent].slice(0, 3),
    created_at: new Date(now).toISOString(),
  }).select("id").single();
  if (error) return fail(500, error.message);
  return good({ hand: { id: row.id, mine, champ } });
}

/** The one redraw. Asked twice it answers the same, so asking again gets nothing new. */
export async function redrawChampCard(db, { handId, give, take, drop, rng = Math.random }) {
  const { hand, error: bad } = await readHand(db, handId);
  if (bad) return bad;
  if (hand.finished_at) return fail(409, "That hand is over.");
  if (![give, take, drop].every(isPlace)) return fail(400, "Pick one of yours.");
  const same = (h) => h.give === give && h.take === take && h.drop_at === drop;
  const answer = (h) => (same(h) ? good({ drawn: h.drawn }) : fail(409, "You have already redrawn."));
  if (hand.drawn != null) return answer(hand);

  /* The last three deals sit out; this hand's own names are in `seen`. */
  const [, ...earlier] = hand.recent ?? [];
  const stolen = steal(gameFromIds(pool(), { ...hand, recent: earlier.map(names) }), give, take);
  const next = stolen.error ? stolen : redraw(stolen, drop, pool(), rng);
  if (next.error) return fail(400, next.error);
  /* `is null` in the update, not only in the read above: two taps at once draw one card. */
  const { data: rows, error } = await db.from("champ_hands")
    .update({ give, take, drop_at: drop, drawn: next.log.drawn.id })
    .eq("id", hand.id).is("drawn", null).is("finished_at", null).select("give, take, drop_at, drawn");
  if (error) return fail(500, error.message);
  if (rows?.length) return good({ drawn: rows[0].drawn });
  const again = await readHand(db, handId);
  return again.error ?? (again.hand.drawn == null ? fail(409, "That hand is over.") : answer(again.hand));
}

/** Score a hand from its moves. Asked twice it answers the same; the first one counts. */
export async function finishChampHand(db, { handId, moves, accountToken = null, now = Date.now() }) {
  const read = await readHand(db, handId);
  if (read.error) return read.error;
  let hand = read.hand;
  const user = accountToken ? await verifyAccount(db, accountToken) : null;

  if (!hand.finished_at) {
    if (now - new Date(hand.created_at).getTime() > HAND_LIFE) return fail(410, "That hand is too old to count.");
    const m = moves ?? {};
    /* What the server drew is the server's word, not the browser's. */
    if ((m.drop ?? null) !== hand.drop_at) return fail(409, "That is not the redraw you made.");
    if (hand.drawn != null && (m.give !== hand.give || m.take !== hand.take)) return fail(409, "That is not the steal you made.");
    if (![m.give, m.take, m.block].every(isPlace)) return fail(400, "Some moves are missing.");
    const done = replay(gameFromIds(pool(), hand), {
      give: m.give, take: m.take, drop: hand.drop_at, drawn: hand.drawn == null ? null : pool().cards[hand.drawn],
      block: m.block, lineup: m.lineup,
    });
    if (done.error) return fail(400, done.error);
    const r = done.result;
    const { data: rows, error } = await db.from("champ_hands").update({
      score: r.mine, champ_score: r.theirs, win: r.win, sweep: r.win && r.sweep, lineup: lineupOf(r.you),
      day: dayOf(new Date(now).toISOString()), finished_at: new Date(now).toISOString(),
    }).eq("id", hand.id).is("finished_at", null).select("*");
    if (error) return fail(500, error.message);
    if (rows?.length) hand = rows[0];
    else {
      const again = await readHand(db, handId);
      if (again.error) return again.error;
      hand = again.hand;
    }
  }

  let me = null, name = null;
  if (user) {
    const error = await own(db, hand, user.id);
    if (error) return fail(500, error.message);
    [me, name] = await Promise.all([placeOf(db, dayOf(new Date(now).toISOString()), user.id), champNameOf(db, user.id)]);
  }
  return good({ score: Number(hand.score), win: hand.win, me, name });
}

/**
 * Hands played signed out, claimed on signing in. The hand's id is the claim: a random
 * one only the browser that played it was given. One already owned is left alone.
 */
export async function claimChampHands(db, { accountToken, handIds, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in first.");
  const ids = [...new Set(Array.isArray(handIds) ? handIds : [])].filter((id) => UUID_RE.test(String(id))).slice(0, CLAIMS_AT_ONCE);
  if (ids.length) {
    const { data: hands, error } = await db.from("champ_hands").select("*").in("id", ids).not("finished_at", "is", null);
    if (error) return fail(500, error.message);
    for (const hand of hands ?? []) {
      const bad = await own(db, hand, user.id);
      if (bad) return fail(500, bad.message);
    }
  }
  return good({ me: await placeOf(db, dayOf(new Date(now).toISOString()), user.id) });
}

/* Give a finished hand to a person and count it: their best ever, and - a win - their
 * best of that day and their all-time entry. Safe to run twice. Returns an error or null. */
async function own(db, hand, userId) {
  if (hand.user_id && hand.user_id !== userId) return null;
  if (!hand.user_id) {
    const { data: rows, error } = await db.from("champ_hands").update({ user_id: userId })
      .eq("id", hand.id).is("user_id", null).select("id");
    if (error) return error;
    if (!rows?.length) return null;
  }
  const row = { score: Number(hand.score), lineup: hand.lineup, scored_at: hand.finished_at };
  const best = await raise(db, "champ_bests", { user_id: userId }, { ...row, win: hand.win });
  if (best || !hand.win) return best;
  const won = { ...row, sweep: hand.sweep };
  return (await raise(db, "champ_daily", { day: hand.day, user_id: userId }, won))
    ?? raise(db, "champ_all_time", { user_id: userId }, won);
}

/* Keep the higher score. Two steps, each safe against another hand finishing at the same
 * moment: put the row in if there is none, then lift it only if this one is higher. */
async function raise(db, table, key, row) {
  const put = await db.from(table).upsert({ ...key, ...row }, { onConflict: Object.keys(key).join(","), ignoreDuplicates: true });
  if (put.error) return put.error;
  const lift = await db.from(table).update(row).match(key).lt("score", row.score);
  return lift.error ?? null;
}

/* One person's place on a day's board: everybody higher, and anybody level who got there
 * first. Null when they are not on it. No day means the all-time board. */
async function placeOf(db, day, userId) {
  const of = (q) => (day ? q.eq("day", day) : q);
  const board = day ? "champ_daily_named" : "champ_all_time_named";
  const { data: row } = await of(db.from(board).select("score, scored_at, sweep").eq("user_id", userId)).maybeSingle();
  if (!row) return null;
  const count = () => of(db.from(board).select("user_id", { count: "exact", head: true }));
  const [above, level] = await Promise.all([
    count().gt("score", row.score),
    count().eq("score", row.score).lt("scored_at", row.scored_at),
  ]);
  return { place: 1 + (above.count ?? 0) + (level.count ?? 0), score: Number(row.score), sweep: row.sweep };
}

/** Somebody's username, or null. */
async function champNameOf(db, userId) {
  const { data: row } = await db.from("champ_names").select("name").eq("user_id", userId).maybeSingle();
  return row?.name ?? null;
}

/** Pick a username, or change it. Every score they have goes with it. */
export async function setChampName(db, { accountToken, name, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in first.");
  const ok = checkUsername(name);
  if (ok.error) return fail(400, ok.error);
  const removed = await db.from("champ_removed_names").select("name_key").eq("name_key", ok.key).maybeSingle();
  if (removed.error) return fail(500, removed.error.message);
  if (removed.data) return fail(400, "That one is not available. Try another.");
  /* The same name saved again keeps whatever an admin decided about it. */
  if ((await champNameOf(db, user.id)) === ok.name) return good({ name: ok.name });
  const { error } = await db.from("champ_names").upsert(
    { user_id: user.id, name: ok.name, name_key: ok.key, flag: usernameDoubt(ok.name), updated_at: new Date(now).toISOString() }, { onConflict: "user_id" });
  if (error?.code === "23505") return fail(409, "Somebody already has that one. Try another.");
  if (error) return fail(500, error.message);
  return good({ name: ok.name });
}

/* ---------------------------------------------------------------------------
 * The admin console's Beat the Champ tab (Scott, 2026-12-22 and 23): how the game is
 * going, the usernames that look doubtful, and any other name to look up. However many
 * names there are, a page of them is all that is ever read or sent.
 * ------------------------------------------------------------------------- */
const refuse = () => fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
export const NAMES_PAGE = 25;
const NAMES_MOST = 500;
const REMOVED_SHOWN = 100;

/** Names waiting for an admin to look at: the red count. */
export async function champFlagCount(db) {
  const { count } = await db.from("champ_names").select("user_id", { count: "exact", head: true }).not("flag", "is", null);
  return count ?? 0;
}

/** One page of usernames: `sort` "best" score or "new"est, or the ones matching `query`. */
export async function adminChampNames(db, { accountToken, query = "", sort = "best", limit = NAMES_PAGE }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  /* Only what a username can hold; `_` would otherwise match any letter. */
  const asked = String(query ?? "").replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/_/g, "\\_");
  const n = Math.min(Math.max(Number.isInteger(limit) ? limit : NAMES_PAGE, 1), NAMES_MOST);
  const list = () => db.from("champ_names_list").select("name, flag, score, updated_at", { count: "exact" });
  let q = list();
  if (asked) q = q.ilike("name", "%" + asked + "%");
  q = sort === "new" ? q.order("updated_at", { ascending: false }) : q.order("score", { ascending: false, nullsFirst: false }).order("scored_at");
  const [names, flagged, removed] = await Promise.all([
    q.order("name_key").limit(n),
    list().not("flag", "is", null).order("updated_at").limit(REMOVED_SHOWN),
    db.from("champ_removed_names").select("name, removed_by, removed_at").order("removed_at", { ascending: false }).limit(REMOVED_SHOWN),
  ]);
  const error = names.error ?? flagged.error ?? removed.error;
  if (error) return fail(500, error.message);
  const line = (r) => ({ name: r.name, score: r.score == null ? null : Number(r.score), flag: r.flag, at: r.updated_at });
  return good({
    total: names.count ?? names.data.length, names: names.data.map(line),
    flaggedTotal: flagged.count ?? flagged.data.length, flagged: flagged.data.map(line),
    removed: removed.data.map((r) => ({ name: r.name, by: r.removed_by, at: r.removed_at })),
  });
}

/** "That one is fine": off the To Check list, and still on the board. */
export async function adminClearChampName(db, { accountToken, name }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  const { error } = await db.from("champ_names").update({ flag: null }).eq("name_key", usernameKey(String(name ?? "")));
  return error ? fail(500, error.message) : good();
}

/** How the game is going: who plays, who wins. The site admins are left out, as everywhere. */
export async function adminChampUsage(db, { accountToken, now = Date.now() }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  const today = dayOf(new Date(now).toISOString());
  const [usage, names] = await Promise.all([
    db.rpc("champ_usage", { p_today: today }),
    db.from("champ_names").select("user_id", { count: "exact", head: true }),
  ]);
  const error = usage.error ?? names.error;
  return error ? fail(500, error.message) : good({ today, ...usage.data, usernames: names.count ?? 0 });
}

/** Take a name off every board and keep it from being picked - or, `allow`, let it be. */
export async function adminRemoveChampName(db, { accountToken, name, allow = false, now = Date.now() }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return refuse();
  const key = usernameKey(String(name ?? ""));
  if (!key) return fail(400, "Which username?");
  if (allow) {
    const { error } = await db.from("champ_removed_names").delete().eq("name_key", key);
    return error ? fail(500, error.message) : good();
  }
  /* Kept from being picked first, so its owner cannot take it back in between. */
  const block = await db.from("champ_removed_names").upsert(
    { name_key: key, name: String(name), removed_by: admin.email ?? null, removed_at: new Date(now).toISOString() }, { onConflict: "name_key" });
  if (block.error) return fail(500, block.error.message);
  const { error } = await db.from("champ_names").delete().eq("name_key", key);
  return error ? fail(500, error.message) : good();
}

/**
 * The boards: today's best, yesterday's 1-2-3, the all-time top ten, and - signed in -
 * your places, your best ever, and `waiting`, the win (today's, or else their
 * best) that has no username to go up under yet. Open to everybody; usernames are all it says about anyone. Asking for
 * only the leader (the homepage card) skips the all-time list.
 */
export async function champBoard(db, { accountToken = null, top = BOARD_SIZE, now = Date.now() }) {
  const day = dayOf(new Date(now).toISOString());
  const n = Math.min(Math.max(Number.isInteger(top) ? top : BOARD_SIZE, 1), BOARD_SIZE);
  const full = n > 1;
  const read = (d, limit) => {
    const q = db.from(d ? "champ_daily_named" : "champ_all_time_named").select("user_id, name, score, sweep, lineup, scored_at");
    return (d ? q.eq("day", d) : q).order("score", { ascending: false }).order("scored_at").order("user_id").limit(limit);
  };
  const [user, today, yesterday, allTime] = await Promise.all([
    accountToken ? verifyAccount(db, accountToken) : null,
    read(day, n), read(dayBefore(day), 3), full ? read(null, ALL_TIME_SIZE) : { data: [] },
  ]);
  const error = today.error ?? yesterday.error ?? allTime.error;
  if (error) return fail(500, error.message);

  const line = (r, i) => ({
    place: i + 1, name: r.name, score: Number(r.score), sweep: r.sweep, lineup: r.lineup,
    ...(user && r.user_id === user.id ? { me: true } : {}),
  });
  const mine = { me: null, ever: null, best: null, name: null, waiting: null };
  if (user) {
    [mine.me, mine.ever, mine.best, mine.name] = await Promise.all([
      placeOf(db, day, user.id), full ? placeOf(db, null, user.id) : null, champBestOf(db, user.id), champNameOf(db, user.id),
    ]);
    if (!mine.name) {
      const { data: row } = await db.from("champ_all_time").select("score").eq("user_id", user.id).maybeSingle();
      const { data: won } = await db.from("champ_daily").select("score").eq("day", day).eq("user_id", user.id).maybeSingle();
      mine.waiting = won || row ? Number((won ?? row).score) : null;
    }
  }
  return good({
    day, today: today.data.map(line), yesterday: yesterday.data.map(line),
    allTime: allTime.data.map((r, i) => ({ ...line(r, i), day: dayOf(r.scored_at) })), ...mine,
  });
}

/** A person's best ever, for the trophy case. Null when none, or the table is not there yet. */
export async function champBestOf(db, userId) {
  const { data: row } = await db.from("champ_bests").select("score, win, lineup, scored_at").eq("user_id", userId).maybeSingle();
  return row ? { score: Number(row.score), win: row.win, lineup: row.lineup, at: row.scored_at } : null;
}

/** The hourly job's sweep: old hands only. Boards and bests are never touched. */
export async function clearOldChampHands(db, { now = Date.now() } = {}) {
  const { error } = await db.from("champ_hands").delete().lt("created_at", new Date(now - KEEP_HANDS).toISOString());
  return error ? { error: error.message } : { ok: true };
}
