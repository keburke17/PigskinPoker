/**
 * Grab Bag - Playoffs (OQ-55) against the real local Postgres: a league made, filled and
 * played to a champion by the hourly clock alone, with the scheme rules held by the server.
 *
 * Skips itself when the local stack isn't running:  npx supabase start
 */

import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import * as ops from "../server/operations.js";
import { fetchLeagueRows, hydrate } from "../server/league.js";
import { NFL_TEAM_NAMES, buildPool } from "../server/feed/nflverse.js";
import { myTrophies } from "../server/trophies.js";
import { pickableUnits, playoffsTable, unitAtSpot } from "../src/engine/index.js";
import { homeScore } from "../server/homeScores.js";
import { factsFor } from "../server/notifyFacts.js";
import { render } from "../server/email/templates.js";

let db, available = false, skipReason = "", env = null;
const userIds = [];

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
  const { error } = await db.from("periods").select("playoff_deal").limit(1);
  if (error) { skipReason = "periods.playoff_deal is missing - run `npm run dev` or `npm run db:reset`"; return; }
  available = true;
}
await setup();
if (!available) console.warn("\n[nflPlayoffsDb.test.js] SKIPPED: " + skipReason + "\n  Run: npx supabase start && npm run db:reset\n");
const gate = () => (available ? describe : describe.skip);

async function person(name) {
  const email = "playoffs-" + name + "@example.test";
  const { data: made, error: e } = await db.auth.admin.createUser({ email, password: "test-password-123", email_confirm: true });
  if (e) throw new Error(e.message);
  userIds.push(made.user.id);
  const client = createClient(env.url, env.publishable, { auth: { persistSession: false } });
  const { data: s } = await client.auth.signInWithPassword({ email, password: "test-password-123" });
  return { token: s.session.access_token, id: made.user.id };
}

/* ------------------------------------------------------- a made-up January -- */

const ROUNDS = {
  18: { teams: 32, at: "2027-01-09T21:30:00.000Z" },
  19: { teams: 12, at: "2027-01-16T21:30:00.000Z" },
  20: { teams: 8, at: "2027-01-23T21:30:00.000Z" },
  21: { teams: 4, at: "2027-01-31T20:00:00.000Z" },
  22: { teams: 2, at: "2027-02-14T23:30:00.000Z" },
};
const DEPTH = { QB: 3, RB: 5, WR: 6, TE: 3 };
const depthPlayers = NFL_TEAM_NAMES.flatMap((team, t) => Object.entries(DEPTH).flatMap(([position, deep]) =>
  Array.from({ length: deep }, (_, i) => ({
    name: team.split(" ").pop() + " " + position + (i + 1), position, team, depthRank: i + 1,
    externalIds: { gsis: "00-" + t + position + (i + 1) },
  }))));
/* The schedule knows a round only once the one before it is over, as the NFL's does. */
let known = 19;
let clock = 0;
const lines = (week) => depthPlayers.map((p, i) => ({
  gsis: p.externalIds.gsis, name: p.name, position: p.position, week,
  passYards: 0, passTds: 0, rushYards: (i * 37 + week * 11) % 130, rushTds: (i + week) % 5 === 0 ? 1 : 0, recYards: 0, recTds: 0,
}));
const played = (week) => clock > Date.parse(ROUNDS[week].at) + 5 * 3600 * 1000;
const results = (week) => new Map(played(week) ? NFL_TEAM_NAMES.slice(0, ROUNDS[week].teams).map((t, i) => [t, i % 2 ? "Win" : "Loss"]) : []);
const feed = {
  buildPool,
  fetchDepthChart: async () => ({ snapshotAt: new Date(clock).toISOString(), players: depthPlayers }),
  fetchRosterStatus: async () => ({ week: 19, byGsis: new Map(), byName: new Map() }),
  fetchWeekStarts: async () => ({ weekStarts: Object.fromEntries(Object.entries(ROUNDS).filter(([w]) => w <= known).map(([w, r]) => [w, r.at])) }),
  fetchKickoffs: async ({ week }) => ({
    kickoffs: week > known ? {} : Object.fromEntries(NFL_TEAM_NAMES.slice(0, ROUNDS[week].teams).map((t) => [t, { at: ROUNDS[week].at, opp: "OPP", home: true }])),
  }),
  fetchGameResults: async ({ week }) => ({ results: results(week) }),
  fetchWeeklyStats: async ({ week }) => ({ lines: played(week) ? lines(week) : [], stoppedEarly: true }),
  fetchSeasonStats: async ({ throughWeek }) => ({ lines: [19, 20, 21, 22].filter((w) => w <= throughWeek && played(w)).flatMap(lines), stoppedEarly: true }),
  fetchSeasonResults: async ({ throughWeek }) => ({ byWeek: new Map([19, 20, 21, 22].filter((w) => w <= throughWeek && played(w)).map((w) => [w, results(w)])) }),
};

const tick = async (iso) => {
  clock = Date.parse(iso);
  const r = await ops.scheduledWeeklyCycle(db, { now: clock, feed });
  const mine = r.body.leagues.find((l) => l.leagueId === leagueId);
  if (mine?.status === "failed") throw new Error(mine.why + (await view()).activityLog.map((e) => "\n" + e.text).join(""));
  return mine;
};
let leagueId = null;
let people = [];
const view = async () => hydrate(await fetchLeagueRows(db, leagueId));
const NEW_YEAR = Date.parse("2027-01-02T17:00:00Z");
const make = (opts = {}) => ops.createLeague(db, {
  accountToken: people[0].token, name: "January", mode: "playoffs", format: [8, 6, 4, 2, 1], teamName: "Team A", feed, now: NEW_YEAR, ...opts,
});

gate()("a playoffs league, start to champion", () => {
  beforeAll(async () => {
    people = [];
    for (const n of ["a", "b", "c", "d", "e", "f"]) people.push(await person(n));
  });
  afterAll(async () => {
    if (leagueId) await db.from("leagues").delete().eq("id", leagueId);
    await db.from("season_finishes").delete().in("user_id", userIds);
    await Promise.all(userIds.map((id) => db.auth.admin.deleteUser(id).catch(() => {})));
  });

  it("can be made in January, until the Wild Card deal, in a format that can be played", async () => {
    known = 18;
    expect((await make({ format: [8, 6, 5, 2, 1] })).body.error).toMatch(/At most 4/);
    /* Friday January 15, 6am Eastern is the deal - known before the bracket is. */
    expect((await make({ now: Date.parse("2027-01-15T11:30:00Z") })).status).toBe(403);
    expect((await make({ now: Date.parse("2026-05-01T12:00:00Z") })).status).toBe(403);
    const r = await make();
    expect(r.status).toBe(200);
    leagueId = r.body.leagueId;
    const v = await view();
    expect(v.currentPeriod).toEqual({ type: "playoff", number: 1, phase: "pre-deal", name: "Wild Card" });
    expect(v._meta).toMatchObject({ mode: "playoffs", nflWeek: 19, maxTeams: 8, seasonYear: 2026 });
    const doors = await ops.seasonStartOptions(db, { accountToken: people[0].token, year: 2027, feed, now: NEW_YEAR });
    expect(doors.body.offSeasonMessage).toBeTruthy();
    expect(doors.body.playoffs).toEqual({ closedMessage: null, dealsAt: "2027-01-15T11:00:00.000Z" });
  });

  it("changes its format until the first deal, never below the teams already in", async () => {
    const set = (format) => ops.setPlayoffsFormat(db, { leagueId, token: people[0].token, format });
    const { body } = await ops.createInvite(db, { leagueId, token: people[0].token });
    for (const p of people.slice(1)) expect((await ops.redeemInvite(db, { code: body.code, accountToken: p.token, teamName: "Team " + "ABCDEF"[people.indexOf(p)], feed })).status).toBe(200);
    expect((await set([5, 5, 4, 2, 1])).status).toBe(409);
    expect((await set([6, 5, 3, 2, 1])).status).toBe(200);
    expect((await ops.addTeam(db, { leagueId, token: people[0].token, name: "Seventh" })).status).toBe(400);
    expect((await ops.setPlayoffsFormat(db, { leagueId, token: people[1].token, format: [6, 6, 4, 2, 1] })).status).toBe(403);
  });

  it("waits for the bracket, then deals Friday, runs schemes Saturday and scores Tuesday, to a champion", async () => {
    known = 18;
    await tick("2027-01-15T11:30:00Z");
    expect((await view()).currentPeriod.phase).toBe("pre-deal");
    known = 19;
    await tick("2027-01-14T18:00:00Z");
    expect((await view()).currentPeriod.phase).toBe("pre-deal");

    const sizes = [];
    const rounds = [
      [19, "2027-01-15T11:10:00Z", "2027-01-16T07:50:00Z", "2027-01-16T08:10:00Z", "2027-01-19T11:10:00Z"],
      [20, "2027-01-22T11:10:00Z", "2027-01-23T07:50:00Z", "2027-01-23T08:10:00Z", "2027-01-26T11:10:00Z"],
      [21, "2027-01-29T11:10:00Z", "2027-01-30T07:50:00Z", "2027-01-30T08:10:00Z", "2027-02-02T11:10:00Z"],
      [22, "2027-02-12T11:10:00Z", "2027-02-13T07:50:00Z", "2027-02-13T08:10:00Z", "2027-02-16T11:10:00Z"],
    ];
    for (const [week, dealAt, early, schemesAt, tuesday] of rounds) {
      known = week;
      await tick(dealAt);
      let v = await view();
      expect(v.currentPeriod).toMatchObject({ number: week - 18, phase: "dealt" });
      const playing = v.teams.filter((t) => t.roster);
      sizes.push(playing.length);
      expect(playing.every((t) => t.roster.bench.length === 4 && t.roster.bench.every(Boolean))).toBe(true);
      expect(v._meta.playoffDeal.nflTeams.length).toBe(ROUNDS[week].teams);

      for (const t of v.teams) {
        const who = people["ABCDEF".indexOf(t.name.slice(-1))];
        const send = (scheme) => ops.submitScheme(db, { leagueId, token: who.token, teamId: t.id, scheme });
        if (!t.roster) {
          expect((await send({ type: "double", playerId: "x" })).body.reason).toBe("knocked-out");
          continue;
        }
        const units = pickableUnits(v, t.roster);
        const at = week === 22 ? (spot) => unitAtSpot(v, t.roster, spot).id : null;
        const pick = week === 22
          ? { type: "double", playerId: at("QB"), stealPlayerId: at("WR1"), secondPlayerId: at("RB2") }
          : { type: "double", playerId: units[0].id, stealPlayerId: units[3].id, secondPlayerId: units.slice(1).find((u) => u.position !== units[3].position).id };
        expect((await send({ ...pick, stealPlayerId: pick.playerId })).status).toBe(400);
        expect((await send({ ...pick, playerId: t.roster.starters.Coach })).status).toBe(400);
        const r = await send(pick);
        expect(r.status).toBe(200);
        expect(r.body.view.schemes[t.id]).toMatchObject(pick);
        const own = await ops.myScheme(db, { leagueId, token: who.token });
        expect(own.body.schemes[0]).toMatchObject({ type: "double" });
      }
      if (week === 22) {
        const mail = render("week_dealt", { leagueName: "January", site: "https://x.test", unsubscribeUrl: "https://x.test/u", ...factsFor("week_dealt", v, playing[0].id, clock) });
        expect(mail.text).toMatch(/Championship steals are 1 for 1/);
        expect(mail.text).toMatch(/Schemes close Saturday 3am/);
        expect(mail.text).not.toMatch(/standings point|Super Bowl/);
      }
      await tick(early);
      expect((await view()).currentPeriod.phase).toBe("dealt");
      await tick(schemesAt);
      v = await view();
      expect(v.currentPeriod.phase).toBe("schemes-processed");
      expect(v._meta.chatLog.at(-1).moves.some((m) => m.type === "steal")).toBe(true);
      await tick(tuesday);
      v = await view();
      expect(v.weeklyResults.filter((r) => r.period.number === week - 18).length).toBe(playing.length);
      expect(v.teams.every((t) => week === 22 || !t.roster)).toBe(true);
    }
    expect(sizes).toEqual([6, 5, 3, 2]);

    const v = await view();
    const { rows, completed } = playoffsTable(v);
    expect(completed).toBe(true);
    expect(rows.map((r) => r.outRound)).toEqual([null, 4, 3, 2, 2, 1]);
    expect(v.playoffConfig.champion).toBe(rows[0].teamId);
    expect(homeScore(v, rows[0].teamId)).toMatchObject({ kind: "playoffs", place: 1, of: 6, champion: true });
    /* Nothing more to deal, and the bench's points came from the feed. */
    await tick("2027-02-19T12:00:00Z");
    expect((await view()).currentPeriod).toMatchObject({ number: 4, phase: "finalized" });
    expect(Object.values(v._meta.playerWeeks).some((w) => w[22])).toBe(true);
  });

  it("closes two weeks after the Championship, and the champion gets a trophy", async () => {
    const r = await ops.closeSeason(db, { leagueId, feed, now: Date.parse("2027-03-02T00:00:00Z") });
    expect(r).toMatchObject({ closed: true, rows: 6 });
    const v = await view();
    const champ = v.teams.find((t) => t.id === v.playoffConfig.champion);
    const { body } = await myTrophies(db, { accountToken: people["ABCDEF".indexOf(champ.name.slice(-1))].token });
    expect(JSON.stringify(body)).toMatch(/"game":"playoffs"/);
  });

  it("comes back for next season on its first round", async () => {
    known = 18;
    const next = { ...feed, fetchWeekStarts: async ({ season }) => ({ weekStarts: season === 2027 ? { 1: "2027-09-09T00:20:00Z", 18: "2028-01-08T21:30:00Z" } : (await feed.fetchWeekStarts()).weekStarts }) };
    const r = await ops.renewLeague(db, { leagueId, token: people[0].token, feed: next, now: Date.parse("2027-08-01T12:00:00Z") });
    expect(r.body.error).toBeUndefined();
    const v = await view();
    expect(v.currentPeriod).toEqual({ type: "playoff", number: 1, phase: "pre-deal", name: "Wild Card" });
    expect(v._meta.nflWeek).toBe(19);
    expect(v.playoffConfig).toMatchObject({ advancement: [6, 5, 3, 2, 1], completed: false, champion: null });
    expect(v.teams.length).toBe(6);
  });
});
