/**
 * Beat the Champ's leaderboard (Scott, 2026-12-22), against the real local Postgres: the
 * server deals and scores, a hand counts once, signing in claims a hand played signed
 * out, the board turns over at midnight in New York, and no browser can touch the tables.
 *
 * Skips itself when the local stack isn't running:  npx supabase start
 */

import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import * as champ from "../server/champ.js";
import data from "../src/champ/games.js";
import { bestFive, block, buildPool, gameFromIds, redrawTo, steal } from "../src/champ/engine.js";
import { seededRng } from "../src/engine/rng.js";

let db, anon, available = false, skipReason = "", env = null;
const createdUserIds = [];

async function setup() {
  try {
    const out = execSync("npx supabase status -o env", { stdio: ["ignore", "pipe", "ignore"], timeout: 120000 }).toString();
    const get = (k) => (out.match(new RegExp("^" + k + '="?([^"\n]+)"?$', "m")) || [])[1];
    env = { url: get("API_URL"), secret: get("SECRET_KEY"), publishable: get("PUBLISHABLE_KEY") || get("ANON_KEY") };
  } catch (e) {
    skipReason = "supabase status failed: " + e.message;
    return;
  }
  if (!env.url || !env.secret) { skipReason = "local Supabase env incomplete"; return; }
  db = createClient(env.url, env.secret, { auth: { persistSession: false } });
  anon = createClient(env.url, env.publishable, { auth: { persistSession: false } });
  const { error } = await db.from("champ_names").select("flag").limit(1);
  if (error) { skipReason = "the champ_names.flag column is missing - run `npm run dev` or `npm run db:reset`"; return; }
  available = true;
}
await setup();
if (!available) console.warn("\n[champDb.test.js] SKIPPED: " + skipReason + "\n  Run: npx supabase start && npm run db:reset\n");
const gate = () => (available ? describe : describe.skip);

const accounts = new Map();
/* Somebody with an account and - unless told not to - a username, "MikeRogers". */
async function person(first, last, named = true) {
  const email = "champ-" + first.toLowerCase() + "@example.test";
  if (!accounts.has(email)) {
    const { data: made } = await db.auth.admin.createUser({ email, password: "test-password-123", email_confirm: true });
    if (made?.user?.id) createdUserIds.push(made.user.id);
    const client = createClient(env.url, env.publishable, { auth: { persistSession: false } });
    const { data: s, error } = await client.auth.signInWithPassword({ email, password: "test-password-123" });
    if (error) throw new Error("could not sign in: " + error.message);
    accounts.set(email, { token: s.session.access_token, id: s.user.id, client });
  }
  const who = accounts.get(email);
  const { error } = await db.from("profiles").upsert({ user_id: who.id, first_name: first, last_name: last }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
  if (named) expect((await champ.setChampName(db, { accountToken: who.token, name: first + last })).status).toBe(200);
  return who;
}

async function clear() {
  await db.from("champ_hands").delete().not("id", "is", null);
  await db.from("champ_daily").delete().not("user_id", "is", null);
  await db.from("champ_removed_names").delete().not("name", "is", null);
  for (const t of ["champ_bests", "champ_all_time", "champ_names"]) await db.from(t).delete().not("user_id", "is", null);
}
afterAll(async () => {
  if (!available) return;
  await clear();
  await db.from("site_admins").delete().eq("email", "champ-admin@example.test");
  await Promise.all(createdUserIds.map((id) => db.auth.admin.deleteUser(id).catch(() => {})));
});

const pool = buildPool(data);
const NOON = Date.parse("2026-12-22T17:00:00Z");
const HOUR = 3600 * 1000;
const version = data.version;

/* A hand from the server and the moves that win it: the biggest steal, the lowest player
 * redrawn, a block on the best card left, the best five. `plain` stops before the redraw. */
async function dealt({ plain = false, ...opts } = {}) {
  const r = await champ.dealChampHand(db, { version, now: NOON, ...opts });
  expect(r.status).toBe(200);
  const game = gameFromIds(pool, r.body.hand);
  let best = null;
  game.mine.forEach((m, give) => game.champ.forEach((c, take) => {
    if (m.pos === c.pos && (!best || c.pts - m.pts > best.gain)) best = { gain: c.pts - m.pts, give, take };
  }));
  const stolen = steal(game, best.give, best.take);
  if (plain) return { id: r.body.hand.id, game, stolen, moves: { give: best.give, take: best.take } };
  const open = (g) => g.mine.filter((c) => c !== stolen.log.got);
  const drop = stolen.mine.indexOf(open(stolen).reduce((a, b) => (b.pts < a.pts ? b : a)));
  const card = await champ.redrawChampCard(db, { handId: r.body.hand.id, give: best.give, take: best.take, drop });
  expect(card.status).toBe(200);
  const drew = redrawTo(stolen, drop, pool.cards[card.body.drawn]);
  const at = drew.mine.indexOf(open(drew).reduce((a, b) => (b.pts > a.pts ? b : a)));
  const after = block(drew, at);
  const five = bestFive(after.mine);
  return {
    id: r.body.hand.id, game, stolen,
    moves: { give: best.give, take: best.take, drop, block: at, lineup: five.map((c) => c.id) },
    score: Math.round(five.reduce((t, c) => t + c.pts, 0) * 10) / 10,
  };
}
const finish = (h, who = null, extra = {}) => champ.finishChampHand(db, { handId: h.id, moves: h.moves, accountToken: who?.token, now: NOON, ...extra });
const board = (who = null, extra = {}) => champ.champBoard(db, { accountToken: who?.token, now: NOON, ...extra }).then((r) => r.body);

gate()("Beat the Champ: the server deals and scores", () => {
  beforeEach(clear);

  it("scores a hand from its moves and puts a signed-in win on the board", async () => {
    const mike = await person("Mike", "Rogers");
    const h = await dealt();
    const r = await finish(h, mike);
    expect(r.body).toEqual({ ok: true, score: h.score, win: true, me: { place: 1, score: h.score, sweep: true }, name: "MikeRogers" });
    const b = await board(mike);
    expect(b.day).toBe("2026-12-22");
    expect(b.today).toEqual([expect.objectContaining({ place: 1, name: "MikeRogers", score: h.score, sweep: true, me: true })]);
    expect(b.today[0].lineup).toHaveLength(5);
    expect(b.best).toMatchObject({ score: h.score, win: true });
    // Nothing on the public board says who anybody is.
    expect(JSON.stringify(await board())).not.toContain(mike.id);
    expect((await board()).today[0].me).toBeUndefined();
  });

  it("counts a hand once: a second go at it, with better or other moves, changes nothing", async () => {
    const mike = await person("Mike", "Rogers");
    const h = await dealt();
    const first = await finish({ ...h, moves: { ...h.moves, block: h.stolen.mine.findIndex((c, i) => i !== h.moves.block && c !== h.stolen.log.got) , lineup: null } }, mike);
    expect(first.status).toBe(400); // not a lineup, so nothing was scored yet
    await finish(h, mike);
    const again = await finish({ ...h, moves: { ...h.moves, block: 99 } }, mike);
    expect(again.body.score).toBe(h.score);
    expect((await board()).today).toHaveLength(1);
  });

  it("takes no score, no unknown hand, no card it did not deal and no old hand", async () => {
    const h = await dealt();
    const other = pool.cards.find((c) => c.pos === "QB" && !h.game.mine.includes(c) && !h.game.champ.includes(c));
    expect((await finish({ ...h, moves: { ...h.moves, lineup: [other.id, ...h.moves.lineup.slice(1)] } })).status).toBe(400);
    expect((await finish({ ...h, moves: undefined })).status).toBe(409); // it was redrawn
    expect((await finish({ ...h, id: "nope" })).status).toBe(400);
    expect((await finish({ ...h, id: crypto.randomUUID() })).status).toBe(404);
    expect((await finish(h, null, { now: NOON + 25 * HOUR })).status).toBe(410);
    expect((await champ.dealChampHand(db, { version: version + 1 })).status).toBe(409);
  });

  it("draws one redraw a hand, and holds you to it", async () => {
    const h = await dealt({ plain: true });
    const { give, take } = h.moves;
    const drop = h.stolen.mine.findIndex((c, i) => i !== give && c.pos === "WR" && c !== h.stolen.log.got);
    const ask = (d, seed) => champ.redrawChampCard(db, { handId: h.id, give, take, drop: d, rng: seededRng(seed) });
    const drawn = (await ask(drop, 1)).body.drawn;
    expect(pool.cards[drawn].pos).toBe("WR");
    // Asking again gets the same card, asking for another is refused.
    for (const seed of [2, 3, 4]) expect((await ask(drop, seed)).body.drawn).toBe(drawn);
    expect((await ask((drop + 1) % 8, 5)).status).toBe(409);
    // Pretending it never happened is refused; playing it is scored with the server's card.
    const drew = redrawTo(h.stolen, drop, pool.cards[drawn]);
    const at = drew.mine.findIndex((c) => c !== h.stolen.log.got);
    const lineup = bestFive(block(drew, at).mine).map((c) => c.id);
    expect((await finish({ ...h, moves: { give, take, drop: null, block: at, lineup } })).status).toBe(409);
    const r = await finish({ ...h, moves: { give, take, drop, block: at, lineup } });
    expect(r.status).toBe(200);
    expect((await ask(drop, 6)).status).toBe(409);
  });

  it("does not score a hand that skipped the redraw", async () => {
    const h = await dealt({ plain: true });
    const lineup = h.stolen.mine.slice(0, 5).map((c) => c.id);
    expect((await finish({ ...h, moves: { ...h.moves, drop: null, block: 1, lineup } })).status).toBe(400);
  });

  it("two redraws at once draw one card", async () => {
    const h = await dealt({ plain: true });
    const { give, take } = h.moves;
    const drop = h.stolen.mine.findIndex((c) => c.pos === "TE" && c !== h.stolen.log.got);
    const rs = await Promise.all([1, 2, 3, 4].map((s) => champ.redrawChampCard(db, { handId: h.id, give, take, drop, rng: seededRng(s) })));
    expect(new Set(rs.map((r) => r.body.drawn)).size).toBe(1);
  });

  it("leaves the last three hands' players out of the next", async () => {
    let after = null;
    const seen = [];
    for (let i = 0; i < 6; i++) {
      const h = await dealt({ after });
      const names = [...h.game.mine, ...h.game.champ].map((c) => c.name);
      for (const old of seen.slice(-3)) expect(names.filter((n) => old.includes(n))).toEqual([]);
      seen.push(names);
      after = h.id;
    }
  });

  it("stops dealing ranked hands to a device that has had an hour's worth", async () => {
    await db.from("champ_hands").insert(Array.from({ length: champ.HANDS_PER_HOUR }, () => ({
      version, mine: [0, 1, 2, 3, 4, 5, 6, 7], champ: [8, 9, 10, 11, 12, 13, 14, 15], visitor: "device-busy1111", created_at: new Date(NOON - 1000).toISOString(),
    })));
    expect((await champ.dealChampHand(db, { version, visitor: "device-busy1111", now: NOON })).status).toBe(429);
    expect((await champ.dealChampHand(db, { version, visitor: "device-calm2222", now: NOON })).status).toBe(200);
  });
});

gate()("Beat the Champ: the leaderboard", () => {
  beforeEach(clear);

  it("a hand played signed out goes on the board when its player signs in, once, for one person", async () => {
    const h = await dealt();
    expect((await finish(h)).body.me).toBeNull();
    expect((await board()).today).toEqual([]);
    expect((await champ.claimChampHands(db, { accountToken: "forged", handIds: [h.id] })).status).toBe(401);
    const [mike, dana] = [await person("Mike", "Rogers"), await person("Dana", "King")];
    const claim = (who) => champ.claimChampHands(db, { accountToken: who.token, handIds: [h.id, "junk", h.id], now: NOON });
    expect((await claim(mike)).body.me).toEqual({ place: 1, score: h.score, sweep: true });
    expect((await claim(dana)).body.me).toBeNull();
    expect((await claim(mike)).status).toBe(200);
    expect((await board()).today.map((r) => r.name)).toEqual(["MikeRogers"]);
  });

  it("keeps each person's best win of the day, and their best ever win or lose", async () => {
    const mike = await person("Mike", "Rogers");
    const scores = [];
    for (let i = 0; i < 4; i++) { const h = await dealt(); await finish(h, mike); scores.push(h.score); }
    const b = await board(mike);
    expect(b.today).toHaveLength(1);
    expect(b.today[0].score).toBe(Math.max(...scores));
    expect(b.best.score).toBe(Math.max(...scores));

    // A loss worth more than any of them: a best ever, and not on the board.
    const { data: row } = await db.from("champ_hands").insert({
      version, mine: [0, 1, 2, 3, 4, 5, 6, 7], champ: [8, 9, 10, 11, 12, 13, 14, 15], score: 199.5, champ_score: 210, win: false, sweep: false,
      lineup: [{ n: "A Player", y: 2001, pts: 1 }], day: "2026-12-22", finished_at: new Date(NOON).toISOString(), created_at: new Date(NOON).toISOString(),
    }).select("id").single();
    await champ.claimChampHands(db, { accountToken: mike.token, handIds: [row.id], now: NOON });
    const after = await board(mike);
    expect(after.best).toMatchObject({ score: 199.5, win: false });
    expect(after.today[0].score).toBe(Math.max(...scores));
    expect(after.allTime[0].score).toBe(Math.max(...scores)); // a loss never makes either board
  });

  it("ranks by score, the first to reach a level score ahead, and finds a place outside the ones shown", async () => {
    const people = [await person("Ann", "Low"), await person("Bob", "Late"), await person("Cal", "Early"), await person("Dee", "Top")];
    const at = (m) => new Date(NOON + m * 60000).toISOString();
    const lineup = [{ n: "A Player", y: 2001, pts: 1 }];
    await db.from("champ_daily").insert([[90, 0], [110.5, 5], [110.5, 1], [131.2, 9]].map(([score, m], i) => (
      { day: "2026-12-22", user_id: people[i].id, score, lineup, scored_at: at(m) })));
    const b = await board(people[0], { top: 3 });
    expect(b.today.map((r) => [r.place, r.name])).toEqual([[1, "DeeTop"], [2, "CalEarly"], [3, "BobLate"]]);
    expect(b.me).toEqual({ place: 4, score: 90, sweep: false });
    expect((await board(people[1])).me.place).toBe(3);
  });

  it("starts again at midnight in New York and shows yesterday's top three", async () => {
    const mike = await person("Mike", "Rogers");
    // 11:59pm and 12:01am Eastern.
    const late = Date.parse("2026-12-23T04:59:00Z");
    const h = await dealt({ now: late });
    await finish(h, mike, { now: late });
    expect((await board(null, { now: late })).today).toHaveLength(1);
    const next = await board(mike, { now: late + 2 * 60000 });
    expect(next).toMatchObject({ day: "2026-12-23", today: [], me: null });
    expect(next.yesterday.map((r) => [r.place, r.name, r.score])).toEqual([[1, "MikeRogers", h.score]]);
    expect(next.best.score).toBe(h.score);
  });

  it("keeps a win off the boards until its owner picks a username, then posts it", async () => {
    const [ann, sam] = [await person("Ann", "Low"), await person("Sam", "Quiet", false)];
    const h = await dealt();
    expect((await finish(h, sam)).body).toMatchObject({ win: true, me: null, name: null });
    // Unseen, and not counted ahead of anybody.
    await db.from("champ_daily").insert({ day: "2026-12-22", user_id: ann.id, score: 1, lineup: [], scored_at: new Date(NOON).toISOString() });
    expect((await board(ann)).me.place).toBe(1);
    expect(await board(sam)).toMatchObject({ name: null, waiting: h.score, me: null });
    expect((await champ.setChampName(db, { accountToken: sam.token, name: "Quiet Sam" })).body).toEqual({ ok: true, name: "Quiet Sam" });
    const b = await board(sam);
    expect(b).toMatchObject({ name: "Quiet Sam", waiting: null, me: { place: 1 }, ever: { place: 1, score: h.score } });
    expect(b.today.map((r) => r.name)).toEqual(["Quiet Sam", "AnnLow"]);
  });

  it("gives a username to one person, however it is typed, and lets them change it", async () => {
    const [mike, sam] = [await person("Mike", "Rogers"), await person("Sam", "Quiet", false)];
    const set = (who, name) => champ.setChampName(db, { accountToken: who?.token ?? "forged", name });
    for (const taken of ["mikerogers", "Mike_Rogers", "MIKE-ROGERS"]) expect((await set(sam, taken)).status).toBe(409);
    expect((await set(sam, "Shithead")).status).toBe(400);
    expect((await set(null, "Someone")).status).toBe(401);
    expect((await set(mike, "Mike Rogers")).status).toBe(200); // his own, respelled
    expect((await set(mike, "Big Mike")).status).toBe(200);
    expect((await set(sam, "mikerogers")).status).toBe(200); // free again
  });

  it("keeps the ten best wins ever past midnight, one a person, the first to a score staying ahead", async () => {
    const mike = await person("Mike", "Rogers");
    const h = await dealt();
    await finish(h, mike);
    const later = await board(mike, { now: NOON + 9 * 24 * HOUR });
    expect(later).toMatchObject({ today: [], me: null, ever: { place: 1, score: h.score } });
    expect(later.allTime).toEqual([expect.objectContaining({ place: 1, name: "MikeRogers", score: h.score, me: true, day: "2026-12-22" })]);

    const people = [];
    for (let i = 0; i < 11; i++) people.push(await person("P" + i, "Player"));
    const row = (i, score, m) => ({ user_id: people[i].id, score, lineup: [], scored_at: new Date(NOON + m * 60000).toISOString() });
    await db.from("champ_all_time").insert([...people.keys()].map((i) => row(i, i < 2 ? 210 : 200 - i, i === 0 ? 5 : 1)));
    const b = await board(mike);
    expect(b.allTime).toHaveLength(10);
    expect(b.allTime.slice(0, 3).map((r) => r.name)).toEqual(["P1Player", "P0Player", "P2Player"]);
    expect(b.ever).toMatchObject({ place: 12, score: h.score });
    // The homepage card asks for the leader only.
    expect((await board(null, { top: 1 })).allTime).toEqual([]);
  });

  it("flags a doubtful name for an admin, who can say it is fine or remove it", async () => {
    const [sam, boss] = [await person("Sam", "Quiet", false), await person("Admin", "Person", false)];
    await db.from("site_admins").upsert({ email: "champ-admin@example.test", note: "test" }, { onConflict: "email" });
    const pick = (name) => champ.setChampName(db, { accountToken: sam.token, name });
    const list = async (ask) => (await champ.adminChampNames(db, { accountToken: boss.token, ...ask })).body;
    const doubtful = Buffer.from("TWlrZSBIdW50", "base64").toString("utf8");
    expect((await pick("Quiet Sam")).status).toBe(200);
    expect(await champ.champFlagCount(db)).toBe(0);
    await finish(await dealt(), sam);
    // Let through, on the board, and waiting to be looked at.
    expect((await pick(doubtful)).status).toBe(200);
    expect((await board()).today[0].name).toBe(doubtful);
    expect(await champ.champFlagCount(db)).toBe(1);
    expect((await list()).flagged).toEqual([expect.objectContaining({ name: doubtful, flag: expect.any(String) })]);

    expect((await champ.adminClearChampName(db, { accountToken: sam.token, name: doubtful })).status).toBe(403);
    expect((await champ.adminClearChampName(db, { accountToken: boss.token, name: doubtful })).status).toBe(200);
    expect(await list()).toMatchObject({ flagged: [], flaggedTotal: 0, names: [{ name: doubtful }] });
    await pick(doubtful); // saving it again does not bring the flag back
    expect(await champ.champFlagCount(db)).toBe(0);
    expect((await board()).today[0].name).toBe(doubtful);
  });

  it("sends the admins names a page at a time, best or newest first, scored or not", async () => {
    const boss = await person("Admin", "Person", false);
    await db.from("site_admins").upsert({ email: "champ-admin@example.test", note: "test" }, { onConflict: "email" });
    const people = [await person("Ann", "Low"), await person("Bob", "Late"), await person("Cal", "Early")];
    for (const [i, who] of people.entries()) await db.from("champ_names").update({ updated_at: new Date(NOON + i * 1000).toISOString() }).eq("user_id", who.id);
    await finish(await dealt(), people[1]);
    const names = async (ask) => { const b = (await champ.adminChampNames(db, { accountToken: boss.token, ...ask })).body; return [b.total, b.names.map((n) => n.name)]; };
    expect(await names({ sort: "best", limit: 1 })).toEqual([3, ["BobLate"]]);
    expect(await names({ sort: "new", limit: 2 })).toEqual([3, ["CalEarly", "BobLate"]]);
    expect(await names({ query: "low" })).toEqual([1, ["AnnLow"]]);
  });

  it("counts who plays and who wins, by day, without the admins", async () => {
    const [boss, mike] = [await person("Admin", "Person", false), await person("Mike", "Rogers")];
    await db.from("site_admins").upsert({ email: "champ-admin@example.test", note: "test" }, { onConflict: "email" });
    const hand = (visitor, win, daysAgo = 0, extra = {}) => ({
      version, mine: [0, 1, 2, 3, 4, 5, 6, 7], champ: [8, 9, 10, 11, 12, 13, 14, 15], visitor, user_id: null,
      created_at: new Date(NOON - daysAgo * 24 * HOUR).toISOString(), finished_at: win == null ? null : new Date(NOON - daysAgo * 24 * HOUR).toISOString(),
      day: win == null ? null : new Date(NOON - daysAgo * 24 * HOUR).toISOString().slice(0, 10), win, sweep: win, score: win == null ? null : win ? 110 : 90,
      champ_score: win == null ? null : 100, lineup: win == null ? null : [], ...extra,
    });
    const { error } = await db.from("champ_hands").insert([
      hand("device-aaaa", true), hand("device-aaaa", false), hand("device-aaaa", false, 2), hand("device-aaaa", null),
      hand("device-bbbb", false), hand(null, true, 10, { user_id: mike.id }),
      // The admin's own, and what they played on that device before signing in.
      hand("device-boss", true, 0, { user_id: boss.id }), hand("device-boss", false),
    ]);
    expect(error).toBeNull();
    const ask = (who) => champ.adminChampUsage(db, { accountToken: who?.token, now: NOON });
    expect((await ask(mike)).status).toBe(403);
    expect((await ask(null)).status).toBe(403);
    const { body } = await ask(boss);
    expect(body.spans.today).toMatchObject({ players: 2, winners: 1, played: 3, won: 1, lost: 2, sweeps: 1, unfinished: 1, back: 0, champScore: 100 });
    expect(body.spans.week).toMatchObject({ players: 2, played: 4, won: 1, lost: 3, back: 1, score: 95 });
    expect(body.spans.month).toMatchObject({ players: 3, winners: 2, played: 5, won: 2, lost: 3 });
    expect(body.daily).toEqual([
      { day: "2026-12-22", players: 2, played: 3, won: 1, lost: 2 }, { day: "2026-12-20", players: 1, played: 1, won: 0, lost: 1 },
      { day: "2026-12-12", players: 1, played: 1, won: 1, lost: 0 },
    ]);
    expect(body.usernames).toBe(1);
    const rpc = await mike.client.rpc("champ_usage", { p_today: "2026-12-22" });
    expect(rpc.error).not.toBeNull();
  });

  it("a site admin takes a username down for good, keeps the scores, and can allow it again; nobody else can", async () => {
    const [mike, boss] = [await person("Mike", "Rogers"), await person("Admin", "Person", false)];
    await db.from("site_admins").upsert({ email: "champ-admin@example.test", note: "test" }, { onConflict: "email" });
    const h = await dealt();
    await finish(h, mike);
    const list = (who, query) => champ.adminChampNames(db, { accountToken: who?.token, query });
    const remove = (who, name, allow) => champ.adminRemoveChampName(db, { accountToken: who?.token, name, allow });
    for (const who of [mike, null]) {
      expect((await list(who)).status).toBe(403);
      expect((await remove(who, "MikeRogers")).status).toBe(403);
    }
    expect((await list(boss, "rog")).body.names).toEqual([expect.objectContaining({ name: "MikeRogers", score: h.score })]);
    expect((await list(boss, "M_ke")).body.names).toEqual([]);

    expect((await remove(boss, "MikeRogers")).status).toBe(200);
    expect(await board(mike)).toMatchObject({ today: [], allTime: [], name: null, waiting: h.score, best: { score: h.score } });
    expect((await list(boss)).body).toMatchObject({ names: [], removed: [{ name: "MikeRogers", by: "champ-admin@example.test" }] });
    const pick = (name) => champ.setChampName(db, { accountToken: mike.token, name });
    expect((await pick("mike_rogers")).status).toBe(400);
    expect((await pick("Big Mike")).status).toBe(200);
    expect((await board()).today.map((r) => [r.name, r.score])).toEqual([["Big Mike", h.score]]);

    expect((await remove(boss, "MikeRogers", true)).status).toBe(200);
    expect((await pick("MikeRogers")).status).toBe(200);
  });

  it("clears hands a month old and leaves the board and the best alone", async () => {
    const mike = await person("Mike", "Rogers");
    await finish(await dealt(), mike);
    expect(await champ.clearOldChampHands(db, { now: NOON + 31 * 24 * HOUR })).toEqual({ ok: true });
    expect((await db.from("champ_hands").select("id")).data).toEqual([]);
    expect((await board(mike)).today).toHaveLength(1);
    expect((await board(mike)).best).not.toBeNull();
  });

  it("no browser reads or writes any of it directly, signed in or out", async () => {
    const mike = await person("Mike", "Rogers");
    await finish(await dealt(), mike);
    for (const c of [anon, mike.client]) {
      for (const t of ["champ_hands", "champ_daily", "champ_bests", "champ_names", "champ_all_time", "champ_removed_names", "champ_names_list", "champ_daily_named", "champ_all_time_named"]) {
        const { data: rows, error } = await c.from(t).select("*");
        expect(error ? 0 : rows.length).toBe(0);
      }
      await c.from("champ_daily").insert({ day: "2026-12-22", user_id: mike.id, score: 999, lineup: [], scored_at: new Date(NOON).toISOString() });
      await c.from("champ_bests").update({ score: 999 }).eq("user_id", mike.id);
    }
    expect((await db.from("champ_daily").select("score").eq("score", 999)).data).toEqual([]);
    expect((await db.from("champ_bests").select("score").eq("score", 999)).data).toEqual([]);
  });

  it("counts the game's page in the site's traffic", async () => {
    const { error } = await db.from("page_views").insert({ page: "champ", visitor: "device-champ111" });
    expect(error).toBeNull();
    await db.from("page_views").delete().eq("visitor", "device-champ111");
  });
});
