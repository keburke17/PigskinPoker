/**
 * League chat's server half (OQ-49, Scott 2026-12-17), against the real local Postgres:
 * who may read and write, the word list, three a day, return fire, revenge, Delete and
 * Report, and that the browser can read its own league's messages and nothing else.
 *
 * Skips itself when the local stack isn't running:  npx supabase start
 */

import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { execSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import * as chat from "../server/chat.js";
import { adminWhoami } from "../server/operations.js";
import { GAME_LENGTH_MS } from "../src/chat/moments.js";

const SEED_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "supabase", "seed.sql");

let db, available = false, skipReason = "", leagueId = null, dbUrl = null, dbPublishable = null;
const createdUserIds = [];

function localEnv() {
  try {
    const out = execSync("npx supabase status -o env", { stdio: ["ignore", "pipe", "ignore"], timeout: 120000 }).toString();
    const get = (k) => (out.match(new RegExp("^" + k + '="?([^"\n]+)"?$', "m")) || [])[1];
    return { url: get("API_URL"), secret: get("SECRET_KEY"), publishable: get("PUBLISHABLE_KEY") || get("ANON_KEY") };
  } catch (e) {
    skipReason = "supabase status failed: " + e.message;
    return null;
  }
}

async function setup() {
  const env = localEnv();
  if (!env?.url || !env.secret) { skipReason = skipReason || "local Supabase env incomplete"; return; }
  db = createClient(env.url, env.secret, { auth: { persistSession: false } });
  dbUrl = env.url;
  dbPublishable = env.publishable;
  const { data } = await db.from("leagues").select("id").eq("name", "Pigskin Poker (Demo League)").maybeSingle();
  if (!data) { skipReason = "demo league not seeded - run `npx supabase db reset`"; return; }
  leagueId = data.id;
  const { error: missing } = await db.from("chat_messages").select("id").limit(1);
  if (missing) { skipReason = "the chat_messages table is missing - run `npm run dev` or `npm run db:reset`"; return; }
  const { data: others } = await db.from("leagues").select("id").neq("id", leagueId);
  if (others?.length) { skipReason = "this database holds other leagues besides the demo - run `npx supabase db reset`"; return; }
  available = true;
}
await setup();
if (!available) console.warn("\n[chatDb.test.js] SKIPPED: " + skipReason + "\n  Run: npx supabase start && npm run db:reset\n");
const gate = () => (available ? describe : describe.skip);

let dbContainer = null;
async function resetDemo() {
  if (!dbContainer) {
    dbContainer = spawnSync("docker", ["ps", "--filter", "name=supabase_db_", "--format", "{{.Names}}"], { encoding: "utf8" })
      .stdout.trim().split("\n")[0];
  }
  const r = spawnSync("docker", ["exec", "-i", dbContainer, "psql", "-U", "postgres", "-d", "postgres", "-q", "-v", "ON_ERROR_STOP=1"],
    { input: readFileSync(SEED_PATH), stdio: ["pipe", "ignore", "pipe"], encoding: "utf8" });
  if (r.status !== 0) throw new Error("resetDemo: seeding failed - " + (r.stderr || r.error));
  const { data } = await db.from("leagues").select("id").eq("name", "Pigskin Poker (Demo League)").maybeSingle();
  leagueId = data.id;
}

const accounts = new Map();
async function accountFor(email) {
  if (!accounts.has(email)) {
    const { data: created } = await db.auth.admin.createUser({ email, password: "test-password-123", email_confirm: true });
    if (created?.user?.id) createdUserIds.push(created.user.id);
    const anon = createClient(dbUrl, dbPublishable, { auth: { persistSession: false } });
    const { data, error } = await anon.auth.signInWithPassword({ email, password: "test-password-123" });
    if (error) throw new Error("could not sign in: " + error.message);
    accounts.set(email, { token: data.session.access_token, userId: data.user.id, client: anon });
  }
  return accounts.get(email);
}
const teamUuid = async (legacy) =>
  (await db.from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", legacy).maybeSingle()).data.id;
async function member(email, role, legacy) {
  const acct = await accountFor(email);
  await db.from("league_members").upsert(
    { league_id: leagueId, user_id: acct.userId, role, team_id: legacy ? await teamUuid(legacy) : null },
    { onConflict: "league_id,user_id" });
  return acct;
}
const manager = (n) => member("chat-team" + n + "@example.test", "manager", "demo_team_" + n);
const commish = () => member("chat-commish@example.test", "commissioner", null);

afterAll(async () => {
  if (!available) return;
  await db.from("site_admins").delete().eq("email", "chat-admin@example.test");
  await Promise.all(createdUserIds.map((id) => db.auth.admin.deleteUser(id).catch(() => {})));
});

const text = (acct, body, extra = {}) => chat.sendChat(db, { leagueId, token: acct.token, message: { kind: "text", body, ...extra } });
const move = (acct, moveId, target, extra = {}) => chat.sendChat(db, { leagueId, token: acct.token, message: { kind: "move", moveId, target, ...extra } });

gate()("league chat: who may talk", () => {
  beforeEach(resetDemo);

  it("a member sends and reads; a stranger and a forged token get nothing", async () => {
    const a = await manager(1);
    const r = await text(a, "Good luck this week");
    expect(r.status).toBe(200);
    expect(r.body.item).toMatchObject({ kind: "text", body: "Good luck this week", teamId: "demo_team_1" });
    const feed = await chat.chatFeed(db, { leagueId, token: a.token });
    expect(feed.body.items.map((m) => m.body)).toEqual(["Good luck this week"]);
    expect(feed.body.trashLeft).toBe(3);

    const stranger = await accountFor("chat-stranger@example.test");
    expect((await text(stranger, "hi")).status).toBe(401);
    expect((await chat.chatFeed(db, { leagueId, token: stranger.token })).status).toBe(401);
    expect((await chat.chatFeed(db, { leagueId, token: "f".repeat(64) })).status).toBe(401);
  });

  it("refuses a slur with the agreed words, and lets swearing through", async () => {
    const a = await manager(1);
    const slur = Buffer.from("ZmFn", "base64").toString("utf8");
    const r = await text(a, "you " + slur);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ error: "Not sent. Slurs and hate speech aren't allowed here.", blocked: true });
    expect((await text(a, "I hate you, damn it")).status).toBe(200);
  });

  it("the browser reads its own league's messages (for Realtime) and cannot write", async () => {
    const a = await manager(1);
    await text(a, "visible to members");
    const read = await a.client.from("chat_messages").select("body").eq("league_id", leagueId);
    expect(read.data.map((m) => m.body)).toEqual(["visible to members"]);
    const write = await a.client.from("chat_messages").insert({ league_id: leagueId, kind: "text", body: "sneaky" });
    expect(write.error).toBeTruthy();

    const outsider = await accountFor("chat-outsider@example.test");
    const none = await outsider.client.from("chat_messages").select("body").eq("league_id", leagueId);
    expect(none.data ?? []).toEqual([]);
    const anon = createClient(dbUrl, dbPublishable, { auth: { persistSession: false } });
    expect((await anon.from("chat_messages").select("body")).data ?? []).toEqual([]);
    expect((await a.client.from("chat_reports").select("id")).error).toBeTruthy();
  });
});

gate()("league chat: trash talk", () => {
  beforeEach(resetDemo);

  it("three a day, @Everyone counts as one, and only moves on the list", async () => {
    const a = await manager(1);
    expect((await move(a, "not-a-move", "demo_team_2")).status).toBe(400);
    expect((await move(a, "timeout", "demo_team_1")).body.error).toMatch(/yourself/);
    expect((await move(a, "timeout", "demo_team_2")).status).toBe(200);
    expect((await move(a, "doink", "all")).status).toBe(200);
    expect((await move(a, "fumble", "demo_team_3")).status).toBe(200);
    const fourth = await move(a, "spike", "demo_team_2");
    expect(fourth.status).toBe(429);
    expect(fourth.body.error).toBe("That's your 3 for today. More tomorrow.");
    const feed = await chat.chatFeed(db, { leagueId, token: a.token });
    expect(feed.body.trashLeft).toBe(0);
    expect(feed.body.items.find((m) => m.moveId === "doink").target).toBe("all");
  });

  it("three a day starts over at midnight in the league's time zone", async () => {
    const a = await manager(1);
    const night = Date.parse("2026-12-17T04:30:00Z"); // 11:30pm Eastern, the 16th
    for (const id of ["timeout", "doink", "fumble"]) {
      const r = await chat.sendChat(db, { leagueId, token: a.token, now: night, message: { kind: "move", moveId: id, target: "demo_team_2" } });
      await db.from("chat_messages").update({ created_at: new Date(night).toISOString() }).eq("id", r.body.item.id);
    }
    const r = await chat.sendChat(db, { leagueId, token: a.token, now: night + 60 * 60 * 1000, message: { kind: "move", moveId: "spike", target: "demo_team_2" } });
    expect(r.status).toBe(200);
  });

  it("return fire is free, once, and only at a move aimed at you", async () => {
    const a = await manager(1);
    const b = await manager(2);
    const c = await manager(3);
    const sent = (await move(a, "doink", "demo_team_2")).body.item;
    for (const id of ["timeout", "fumble", "spike"]) await move(b, id, "demo_team_3");
    const back = await move(b, "scoreboard", null, { replyTo: sent.id });
    expect(back.status).toBe(200);
    expect(back.body.item).toMatchObject({ target: "demo_team_1", replyTo: sent.id });
    expect((await move(b, "trophy", null, { replyTo: sent.id })).body.error).toMatch(/already/);
    expect((await move(c, "trophy", null, { replyTo: sent.id })).body.error).toMatch(/aimed at you/);
    const feed = await chat.chatFeed(db, { leagueId, token: b.token });
    expect(feed.body.returned).toContain(sent.id);
  });
});

gate()("league chat: revenge", () => {
  beforeEach(resetDemo);

  /* demo_team_1 stole demo_team_2's RB in the week in play, and he scored 1.5. */
  async function staged({ rushYards, over = true }) {
    const { data: season } = await db.from("seasons").select("id").eq("league_id", leagueId).maybeSingle();
    const { data: periods } = await db.from("periods").select("id, phase, number").eq("season_id", season.id).order("number");
    const current = periods.find((p) => p.phase !== "finalized") ?? periods[periods.length - 1];
    const { data: player } = await db.from("players").select("id, legacy_id, name, nfl_team").eq("league_id", leagueId).eq("position", "RB").limit(1).single();
    const kickoff = new Date(Date.now() - (over ? GAME_LENGTH_MS + 60000 : 60000)).toISOString();
    await db.from("periods").update({
      dealt_at: new Date(Date.now() - 5 * 86400000).toISOString(), nfl_week: 15,
      kickoffs: { [player.nfl_team]: { at: kickoff, opp: "XXX", home: true } },
      scheme_moves: [{ teamId: "demo_team_1", type: "steal", position: "RB", playerId: "x", gotId: player.legacy_id, fromTeamId: "demo_team_2", skipped: false }],
    }).eq("id", current.id);
    await db.from("player_week_lines").upsert({ season_id: season.id, league_id: leagueId, player_id: player.id, nfl_week: 15, rush_yards: rushYards },
      { onConflict: "season_id,player_id,nfl_week" });
    return player;
  }

  it("unlocks for the team stolen from, aimed at the thief, once, and is free", async () => {
    const player = await staged({ rushYards: 15 });
    const victim = await manager(2);
    for (const id of ["timeout", "doink", "fumble"]) await move(victim, id, "demo_team_3");
    const r = await move(victim, "remorse", "demo_team_1");
    expect(r.status).toBe(200);
    expect(r.body.item).toMatchObject({ target: "demo_team_1", moveId: "remorse" });
    expect(r.body.item.extra).toMatchObject({ player: player.name, points: 1.5 });
    expect((await move(victim, "sender", "demo_team_1")).status).toBe(400);
  });

  it("stays locked for anyone else, at 5 points or more, and mid-game", async () => {
    await staged({ rushYards: 15 });
    expect((await move(await manager(3), "remorse", "demo_team_1")).status).toBe(400);
    await resetDemo();
    await staged({ rushYards: 50 });
    expect((await move(await manager(2), "remorse", "demo_team_1")).status).toBe(400);
    await resetDemo();
    await staged({ rushYards: 15, over: false });
    expect((await move(await manager(2), "remorse", "demo_team_1")).status).toBe(400);
  });
});

gate()("league chat: Delete and Report", () => {
  beforeEach(resetDemo);

  it("the commissioner deletes; a manager cannot; the row stays with its words gone", async () => {
    const a = await manager(1);
    const id = (await text(a, "regrettable")).body.item.id;
    expect((await chat.removeChatMessage(db, { leagueId, token: (await manager(2)).token, id })).status).toBe(403);
    expect((await chat.removeChatMessage(db, { leagueId, token: (await commish()).token, id })).status).toBe(200);
    const [m] = (await chat.chatFeed(db, { leagueId, token: a.token })).body.items;
    expect(m).toMatchObject({ removed: true, removedBy: "commissioner", body: null });
  });

  it("a report reaches the admins with the words kept, and Remove takes it down", async () => {
    const a = await manager(1);
    const id = (await text(a, "report me")).body.item.id;
    expect((await chat.reportChatMessage(db, { leagueId, token: a.token, id })).status).toBe(400);
    const b = await manager(2);
    expect((await chat.reportChatMessage(db, { leagueId, token: b.token, id })).status).toBe(200);
    expect((await chat.reportChatMessage(db, { leagueId, token: b.token, id })).status).toBe(200); // once is enough

    expect((await chat.adminChatReports(db, { accountToken: b.token })).status).toBe(403);
    const admin = await accountFor("chat-admin@example.test");
    await db.from("site_admins").upsert({ email: "chat-admin@example.test", note: "test" }, { onConflict: "email" });
    const list = await chat.adminChatReports(db, { accountToken: admin.token });
    expect(list.body.count).toBe(1);
    expect(list.body.items[0]).toMatchObject({ body: "report me", removed: false });
    expect((await adminWhoami(db, { accountToken: admin.token })).body.chatReports).toBe(1);

    expect((await chat.adminChatReportDone(db, { accountToken: admin.token, id: list.body.items[0].id, remove: true })).status).toBe(200);
    const [m] = (await chat.chatFeed(db, { leagueId, token: a.token })).body.items;
    expect(m).toMatchObject({ removed: true, removedBy: "admin" });
    expect((await chat.adminChatReports(db, { accountToken: admin.token })).body.count).toBe(0);
    expect((await chat.adminChatReports(db, { accountToken: admin.token, show: "done" })).body.items[0].body).toBe("report me");
  });

  it("player chatter is its own thread", async () => {
    const a = await manager(1);
    const { data: p } = await db.from("players").select("legacy_id").eq("league_id", leagueId).limit(1).single();
    await text(a, "league talk");
    await text(a, "he is washed", { playerId: p.legacy_id });
    expect((await chat.chatFeed(db, { leagueId, token: a.token })).body.items.map((m) => m.body)).toEqual(["league talk"]);
    expect((await chat.chatFeed(db, { leagueId, token: a.token, playerId: p.legacy_id })).body.items.map((m) => m.body)).toEqual(["he is washed"]);
  });

  /* Scott, 2026-12-20: "@aaron hahaha! what a waste!!" in a player's chatter, and Aaron
   * finds out from his Chat tab. */
  it("a tag in player chatter reaches the tagged team's league feed, and nobody else's", async () => {
    const a = await manager(1);
    const b = await manager(2);
    const c = await manager(3);
    const { data: p } = await db.from("players").select("legacy_id").eq("league_id", leagueId).limit(1).single();
    const r = await text(a, "@Two what a waste", { playerId: p.legacy_id, mentions: ["demo_team_2", "demo_team_1", "no_such_team"] });
    expect(r.status).toBe(200);
    // Yourself and a team that is not here are dropped, not refused.
    expect(r.body.item.mentions).toEqual(["demo_team_2"]);
    expect(r.body.item.extra).toBeNull();

    const fb = await chat.chatFeed(db, { leagueId, token: b.token });
    expect(fb.body.items).toEqual([]);
    expect(fb.body.tags).toEqual([expect.objectContaining({ body: "@Two what a waste", playerId: p.legacy_id, teamId: "demo_team_1", mentions: ["demo_team_2"] })]);
    expect((await chat.chatFeed(db, { leagueId, token: c.token })).body.tags).toEqual([]);
    expect((await chat.chatFeed(db, { leagueId, token: a.token })).body.tags).toEqual([]);

    // A tag in the league chat shows in the feed itself.
    await text(a, "@Three you too", { mentions: ["demo_team_3"] });
    const fc = await chat.chatFeed(db, { leagueId, token: c.token });
    expect(fc.body.items.map((m) => m.mentions)).toEqual([["demo_team_3"]]);
  });
});
