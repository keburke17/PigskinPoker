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
 */

import { verifyAccount } from "./auth.js";
import data from "../src/champ/games.js";
import { buildPool, deal, gameFromIds, redraw, replay, steal } from "../src/champ/engine.js";
import { BOARD_SIZE, dayBefore, lineupOf } from "../src/champ/board.js";
import { dayOf } from "../src/storage/traffic.js";
import { VISITOR_RE } from "../src/storage/previews.js";
import { shortName } from "../src/storage/profile.js";
import { hasBlockedWord } from "../src/chat/filter.js";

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

  let me = null;
  if (user) {
    const error = await own(db, hand, user.id);
    if (error) return fail(500, error.message);
    me = await placeOf(db, dayOf(new Date(now).toISOString()), user.id);
  }
  return good({ score: Number(hand.score), win: hand.win, me });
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
 * best of that day. Safe to run twice. Returns an error or null. */
async function own(db, hand, userId) {
  if (hand.user_id && hand.user_id !== userId) return null;
  if (!hand.user_id) {
    const { data: rows, error } = await db.from("champ_hands").update({ user_id: userId })
      .eq("id", hand.id).is("user_id", null).select("id");
    if (error) return error;
    if (!rows?.length) return null;
  }
  const row = { score: Number(hand.score), lineup: hand.lineup, scored_at: hand.finished_at };
  return (await raise(db, "champ_bests", { user_id: userId }, { ...row, win: hand.win }))
    ?? (hand.win ? await raise(db, "champ_daily", { day: hand.day, user_id: userId }, { ...row, sweep: hand.sweep }) : null);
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
 * first. Null when they are not on it. */
async function placeOf(db, day, userId) {
  const { data: row } = await db.from("champ_daily").select("score, scored_at, sweep").eq("day", day).eq("user_id", userId).maybeSingle();
  if (!row) return null;
  const count = () => db.from("champ_daily").select("user_id", { count: "exact", head: true }).eq("day", day);
  const [above, level] = await Promise.all([
    count().gt("score", row.score),
    count().eq("score", row.score).lt("scored_at", row.scored_at),
  ]);
  return { place: 1 + (above.count ?? 0) + (level.count ?? 0), score: Number(row.score), sweep: row.sweep };
}

/**
 * The board: today's best, yesterday's 1-2-3, and - signed in - your place and your best
 * ever. Open to everybody. Names are "First L.", as everywhere, and one that would be
 * refused in chat is not shown, because this is the one list of names strangers see.
 */
export async function champBoard(db, { accountToken = null, top = BOARD_SIZE, now = Date.now() }) {
  const day = dayOf(new Date(now).toISOString());
  const n = Math.min(Math.max(Number.isInteger(top) ? top : BOARD_SIZE, 1), BOARD_SIZE);
  const read = (d, limit) => db.from("champ_daily").select("user_id, score, sweep, lineup").eq("day", d)
    .order("score", { ascending: false }).order("scored_at").order("user_id").limit(limit);
  const [user, today, yesterday] = await Promise.all([
    accountToken ? verifyAccount(db, accountToken) : null,
    read(day, n), read(dayBefore(day), 3),
  ]);
  const error = today.error ?? yesterday.error;
  if (error) return fail(500, error.message);

  const ids = [...new Set([...today.data, ...yesterday.data].map((r) => r.user_id))];
  const people = ids.length ? await db.from("profiles").select("user_id, first_name, last_name").in("user_id", ids) : { data: [] };
  if (people.error) return fail(500, people.error.message);
  const nameOf = new Map((people.data ?? []).map((p) => {
    const name = shortName(p.first_name, p.last_name);
    return [p.user_id, name && !hasBlockedWord(name) ? name : null];
  }));
  const line = (r, i) => ({
    place: i + 1, name: nameOf.get(r.user_id) ?? "New player", score: Number(r.score), sweep: r.sweep,
    lineup: r.lineup, ...(user && r.user_id === user.id ? { me: true } : {}),
  });
  const [me, best] = user ? await Promise.all([placeOf(db, day, user.id), champBestOf(db, user.id)]) : [null, null];
  return good({ day, today: today.data.map(line), yesterday: yesterday.data.map(line), me, best });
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
