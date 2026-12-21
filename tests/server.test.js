/**
 * The privileged server layer, against the real local Postgres.
 *
 * This is where P2 is proven fixed. In the artifact, the commissioner code and every
 * team's join code lived inside the league blob, were downloaded by every visitor, and
 * were compared in the browser - `isCommissioner` only decided what UI rendered.
 * Nothing stopped a client writing whatever it liked.
 *
 * These tests assert the enforcement is real: a credential is required, roles are
 * checked server-side against `league_members`, and a manager cannot touch another
 * team.
 *
 * ONE CREDENTIAL. Join codes, the `sessions` table and the login rate limiter were
 * retired in the Phase 3 follow-up (supabase/migrations/20260820000000_retire_join_codes.sql),
 * and the suites covering them went with the features. What replaced them is not a
 * thinner assertion but a narrower one: a role is a `league_members` row, and an
 * account nobody invited is nobody here.
 *
 * Skips itself when the local stack isn't running:  npx supabase start
 */

import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { execSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import * as ops from "../server/operations.js";
import * as trophies from "../server/trophies.js";
import { beforeOpening } from "../server/offseason.js";
/* OQ-48: before June 1 nobody but an admin makes a league. A test that does not care what
 * day it is makes its league on a day when making one is allowed - today, unless today is
 * in the off-season - so the suite does not start failing every January. */
const inSeason = () => (beforeOpening(Date.now()) ? Date.parse(new Date().getUTCFullYear() + "-09-15T16:00:00Z") : Date.now());
import { fetchLeagueRows, hydrate, persistBlob } from "../server/league.js";
import { repairSkippedWeek } from "../server/repairSkippedWeek.js";
import { scheduledLeagueCheck } from "../server/leagueCheck.js";
import { scheduledLivePull } from "../server/livePull.js";
import * as adminConsole from "../server/adminConsole.js";
import * as profiles from "../server/profiles.js";
import * as feedback from "../server/feedback.js";
import * as previews from "../server/previews.js";
import * as traffic from "../server/traffic.js";
import { sendLeaguesOpenNews } from "../server/news.js";
import * as usage from "../server/usage.js";
import * as safetyNet from "../server/safetyNet.js";
import { finalizeCurrentPeriod } from "../src/engine/standings.js";
import { autoSeatIds, lobbyLine, nextHandTeamIds, periodTeamIds, slotAcceptsPosition, tableRecord } from "../src/engine/index.js";

const SEED_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), "..", "supabase", "seed.sql"
);

let db, available = false, skipReason = "", leagueId = null;
/* Phase 3c needs a BROWSER-side client too: accounts sign in with the publishable key,
 * not the secret one, exactly as a real visitor would. */
let dbUrl = null, dbPublishable = null;
const T1 = "demo_team_1";
const T2 = "demo_team_2";

function localEnv() {
  try {
    const out = execSync("npx supabase status -o env", {
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 120000,
    }).toString();
    const get = (k) => (out.match(new RegExp("^" + k + '="?([^"\n]+)"?$', "m")) || [])[1];
    return { url: get("API_URL"), secret: get("SECRET_KEY"), publishable: get("PUBLISHABLE_KEY") || get("ANON_KEY") };
  } catch (e) {
    skipReason = "supabase status failed: " + e.message;
    return null;
  }
}

async function setup() {
  const env = localEnv();
  if (!env?.url || !env.secret) {
    skipReason = skipReason || "local Supabase env incomplete";
    return;
  }
  db = createClient(env.url, env.secret, { auth: { persistSession: false } });
  dbUrl = env.url;
  dbPublishable = env.publishable;
  const { data, error } = await db
    .from("leagues").select("id").eq("name", "Pigskin Poker (Demo League)").maybeSingle();
  if (error || !data) {
    skipReason = "demo league not seeded - run `npx supabase db reset`";
    return;
  }
  leagueId = data.id;

  /* The demo seed REFUSES to run where other leagues exist - a deliberate safety on a
   * file that deletes and rebuilds - and resetDemo() is called from beforeEach all over
   * this file. Left undetected, one stray league turns into fifty confusing 401s and a
   * psql error buried in the middle of them.
   *
   * This became easy to hit in Phase 3d, because creating a league is now a button in
   * the UI rather than a script nobody runs by accident. Say so up front, with the fix. */
  const { data: others } = await db.from("leagues").select("id").neq("id", leagueId);
  if (others?.length) {
    skipReason =
      "this database holds " + others.length + " league(s) besides the demo, so the demo " +
      "seed will refuse to run. Clear them with:  npx supabase db reset";
    return;
  }

  available = true;
}
await setup();
if (!available) {
  console.warn("\n[server.test.js] SKIPPED: " + skipReason + "\n  Run: npx supabase start && npx supabase db reset\n");
}
const gate = () => (available ? describe : describe.skip);

/* The demo seed is idempotent by design (it deletes and rebuilds the demo league), so
 * it doubles as a fast reset. Phase-sensitive tests need a known starting point -
 * without this they pass or fail depending on what an earlier test left behind. */
let dbContainer = null;
async function resetDemo() {
  /* Delete anything a previous test created FIRST.
   *
   * The demo seed refuses to run where other leagues exist - a deliberate safety on a
   * file that deletes and rebuilds. The league-creation tests each clean up at the END
   * of the test, so one failure used to leak a league and then every later block died
   * on the guard, reporting a seed error instead of the real failure. Clearing here
   * makes a single failure stay a single failure. */
  if (leagueId) await db.from("leagues").delete().neq("id", leagueId);

  if (!dbContainer) {
    /* spawnSync again, for the same reason as below: cmd.exe does not strip single
     * quotes the way a POSIX shell does, so `--format '{{.Names}}'` through execSync
     * came back as the container name WITH the literal quote characters attached,
     * and every docker exec after that failed with "no such container". Passing the
     * format as its own argv element sidesteps shell quoting entirely. */
    dbContainer = spawnSync("docker", ["ps", "--filter", "name=supabase_db_", "--format", "{{.Names}}"], {
      encoding: "utf8",
    }).stdout.trim().split("\n")[0];
  }
  /* spawnSync, not execSync: execSync always shells out (cmd.exe on Windows), and
   * cmd.exe silently truncates a large piped `input` - the seed file - and this fails
   * with a bare EOF rather than a SQL error. `docker` is a real executable, so it does
   * not need a shell to resolve (unlike npx.cmd - see scripts/dev.mjs's sh()), and
   * spawnSync talks to it directly, sidestepping cmd.exe entirely. */
  const r = spawnSync(
    "docker",
    ["exec", "-i", dbContainer, "psql", "-U", "postgres", "-d", "postgres", "-q", "-v", "ON_ERROR_STOP=1"],
    { input: readFileSync(SEED_PATH), stdio: ["pipe", "ignore", "pipe"], encoding: "utf8" }
  );
  if (r.status !== 0) throw new Error("resetDemo: seeding failed - " + (r.stderr || r.error));
}

/* A signed-in account WITH a membership, which is the only credential there is now.
 *
 * The membership is minted here rather than seeded, because `resetDemo()` re-runs
 * supabase/seed.sql, which deletes and rebuilds the league row - and league_members
 * cascades with it. Creating it at the point of use means every test gets one no matter
 * what the reset just did.
 *
 * Accounts are cached by address: creating a user costs a round trip and a password
 * sign-in, and the token stays valid for the whole file. */
const accountCache = new Map();
async function accountFor(email) {
  if (!accountCache.has(email)) accountCache.set(email, await makeAccount(email));
  return accountCache.get(email);
}

const member = async (email, role, teamUuid) => {
  const acct = await accountFor(email);
  await db.from("league_members").upsert(
    { league_id: leagueId, user_id: acct.userId, role, team_id: teamUuid },
    { onConflict: "league_id,user_id" }
  );
  return acct.token;
};

/* The commissioner's Deal and Process Schemes went on 2026-12-10 (OQ-41). A test that
 * needs a week dealt or its schemes run presses the admin's step, which is what the
 * console's Tools tab does. `refresh: false` deals from the pool as it stands. */
const STEP_ADMIN = "step-admin@example.test";
async function stepAdmin() {
  const acct = await accountFor(STEP_ADMIN);
  await db.from("site_admins").upsert({ email: STEP_ADMIN, note: "test" }, { onConflict: "email" });
  return acct.token;
}
const deal = async (id, opts = {}) =>
  ops.adminStep(db, { accountToken: await stepAdmin(), leagueId: id, step: "deal", ...opts });
const runSchemes = async (id) =>
  ops.adminStep(db, { accountToken: await stepAdmin(), leagueId: id, step: "processSchemes" });
/* The same for the Enter Stats tab's buttons, gone 2026-12-11 (OQ-41, #8b): Finalize,
 * Pull Stats, the roster lock and stat typing are the admin's step, lock and correction. */
const finalize = async (id, opts = {}) =>
  ops.adminStep(db, { accountToken: await stepAdmin(), leagueId: id, step: "finalize", ...opts });
const pull = async (id, opts = {}) =>
  ops.adminStep(db, { accountToken: await stepAdmin(), leagueId: id, step: "pullStats", ...opts });
const setRosters = async (id, locked) =>
  ops.adminSetRosterLock(db, { accountToken: await stepAdmin(), leagueId: id, locked });
/* And the pool refresh and NFL week, off the commissioner since 2026-12-11 (OQ-41, #8c). */
const refreshPool = async (dbc, id, opts = {}) =>
  ops.adminStep(dbc, { accountToken: await stepAdmin(), leagueId: id, step: "refreshPool", ...opts });
const setNflWeek = async (id, nflWeek, opts = {}) =>
  ops.adminSetNflWeek(db, { accountToken: await stepAdmin(), leagueId: id, nflWeek, ...opts });
/** A line set by hand: an admin's correction, which needs the rosters locked (OQ-E). */
const statLine = async (id, teamId, slot, line) => {
  await setRosters(id, true);
  return ops.adminStatLine(db, { accountToken: await stepAdmin(), leagueId: id, teamId, slot, line });
};
afterAll(async () => {
  try { await db.from("site_admins").delete().eq("email", STEP_ADMIN); } catch { /* no stack */ }
});

/** Fresh commissioner credential. */
const asCommissioner = () => member("commissioner@example.test", "commissioner", null);

/** Fresh manager credential for one team. */
const asManager = async (teamLegacyId) => {
  const { data: team } = await db
    .from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", teamLegacyId).maybeSingle();
  return member("manager-" + teamLegacyId + "@example.test", "manager", team.id);
};

/* One finished week, and how much detail is hanging off it. Used by anything asserting
 * that a write did NOT take a past week's rosters or stat lines with it - issue #56 for
 * `replaceLeague`, and the rename above, which must never be able to. Module scope so
 * both blocks can reach them. */
const weekPeriod = async (number) => {
  const { data } = await db
    .from("periods").select("id").eq("type", "week").eq("number", number).maybeSingle();
  return data?.id ?? null;
};
const countIn = async (table, periodId) => {
  const { data } = await db.from(table).select("id").eq("period_id", periodId);
  return (data ?? []).length;
};



gate()("authorization (fixes P2)", () => {
  it("refuses a privileged write with no session at all", async () => {
    const r = await ops.swapLineupSlot(db, { leagueId, token: null, teamId: T1, slot: "QB", benchIndex: 1 });
    expect(r.status).toBe(401);
  });

  it("refuses a privileged write with a forged token", async () => {
    const r = await ops.swapLineupSlot(db, { leagueId, token: "f".repeat(64), teamId: T1, slot: "QB", benchIndex: 1 });
    expect(r.status).toBe(401);
  });

  /* The Enter Stats tab is gone since 2026-12-11 (OQ-41, #8b; Scott: "stats are auto, kyle
   * and I if we need to adjust a stat have the power in our admin tools, the
   * commissioners do not"). Nobody but a site admin types a stat, finalizes, pulls, locks
   * or switches the live numbers - not the commissioner, not a manager, not a stranger. */
  it("leaves stats, finalize, the locks and live numbers to the site admins alone", async () => {
    for (const gone of ["setStatLine", "finalizePeriod", "pullStats", "toggleRosterLock", "toggleSlotLock", "setLiveStats"]) {
      expect(ops[gone]).toBeUndefined();
    }
    await setRosters(leagueId, true);
    const writes = [
      (accountToken) => ops.adminStatLine(db, { accountToken, leagueId, teamId: T1, slot: "QB", line: { passYards: "999" } }),
      (accountToken) => ops.adminStep(db, { accountToken, leagueId, step: "finalize" }),
      (accountToken) => ops.adminStep(db, { accountToken, leagueId, step: "pullStats", feed: { fetchWeeklyStats: async () => { throw new Error("not reached"); } } }),
      (accountToken) => ops.adminSetRosterLock(db, { accountToken, leagueId, locked: false }),
      (accountToken) => ops.adminSetPlayerLock(db, { accountToken, leagueId, teamId: T1, playerId: "p1", locked: true }),
      (accountToken) => ops.adminSetLiveStats(db, { accountToken, leagueId, enabled: true }),
    ];
    for (const accountToken of [await asCommissioner(), await asManager(T1), undefined, "f".repeat(64)]) {
      for (const write of writes) expect((await write(accountToken)).status).toBe(403);
    }
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    expect(view.rosterLocked).toBe(true);
    expect(view.currentPeriod.phase).not.toBe("finalized");
    expect(view._meta.liveStats).toBeFalsy();
  });

  it("refuses a manager editing ANOTHER team's lineup", async () => {
    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, { leagueId, token, teamId: T2, slot: "QB", benchIndex: 1 });
    expect(r.status).toBe(403);
    expect(r.body.error).toMatch(/your own team/i);
  });
});

/* Naming a team, which is the one write a MANAGER makes that is not about his roster.
 *
 * It had no route of its own until 2026-09-09: both rename buttons went through
 * `replaceLeague`, the commissioner-only whole-blob write, so a manager pressing Rename
 * on My Team was refused every time. He saw nothing - the client dropped a `forbidden`
 * on the floor (src/hooks/opError.js) - and the old name simply came back.
 *
 * What is asserted here is the boundary the new route has to hold: your own team yes,
 * anybody else's no, and the commissioner over all of them.
 */
gate()("renameTeam", () => {
  beforeEach(() => resetDemo());

  it("lets a manager rename his OWN team", async () => {
    const token = await asManager(T1);
    const r = await ops.renameTeam(db, { leagueId, token, teamId: T1, name: "Gridiron Gamblers II" });
    expect(r.status).toBe(200);
    expect(r.body.view.teams.find((t) => t.id === T1).name).toBe("Gridiron Gamblers II");

    const { data: row } = await db
      .from("teams").select("name").eq("league_id", leagueId).eq("legacy_id", T1).maybeSingle();
    expect(row.name).toBe("Gridiron Gamblers II");
  });

  it("refuses a manager renaming SOMEBODY ELSE'S team", async () => {
    const token = await asManager(T1);
    const before = await db
      .from("teams").select("name").eq("league_id", leagueId).eq("legacy_id", T2).maybeSingle();

    const r = await ops.renameTeam(db, { leagueId, token, teamId: T2, name: "Renamed By A Rival" });
    expect(r.status).toBe(403);
    expect(r.body.error).toMatch(/your own team/i);

    const after = await db
      .from("teams").select("name").eq("league_id", leagueId).eq("legacy_id", T2).maybeSingle();
    expect(after.data.name).toBe(before.data.name);
  });

  it("refuses a rename with no session at all", async () => {
    const r = await ops.renameTeam(db, { leagueId, token: null, teamId: T1, name: "Nobody" });
    expect(r.status).toBe(401);
  });

  it("lets the commissioner rename ANY team", async () => {
    const token = await asCommissioner();
    const r = await ops.renameTeam(db, { leagueId, token, teamId: T2, name: "Commissioner's Choice" });
    expect(r.status).toBe(200);
    expect(r.body.view.teams.find((t) => t.id === T2).name).toBe("Commissioner's Choice");
  });

  it("trims the name, and refuses a blank one", async () => {
    const token = await asManager(T1);
    expect((await ops.renameTeam(db, { leagueId, token, teamId: T1, name: "   " })).status).toBe(400);
    expect((await ops.renameTeam(db, { leagueId, token, teamId: T1, name: "  Spaced Out  " })).status).toBe(200);
    const { data: row } = await db
      .from("teams").select("name").eq("league_id", leagueId).eq("legacy_id", T1).maybeSingle();
    expect(row.name).toBe("Spaced Out");
  });

  it("takes nothing with it - a rename is not roster state", async () => {
    /* The whole reason this is not a blob write. `replaceLeague` has to be careful
     * about past weeks and unresolved schemes (see its own test below); one column on
     * one row cannot touch either, and this pins that it does not start to. */
    const token = await asManager(T1);
    const week2 = await weekPeriod(2);
    const statsBefore = await countIn("stat_lines", week2);
    const slotsBefore = await countIn("roster_slots", week2);

    expect((await ops.renameTeam(db, { leagueId, token, teamId: T1, name: "Still Here" })).status).toBe(200);

    expect(await countIn("stat_lines", week2)).toBe(statsBefore);
    expect(await countIn("roster_slots", week2)).toBe(slotsBefore);
  });
});

/* Until 2026-12-11 this suite also raced the commissioner's stat typing against itself.
 * The typing is gone (OQ-41, #8b); a stat line is the feed's or an admin's correction. */
gate()("the week's phase guards", () => {
  beforeEach(() => resetDemo());

  it("refuses to deal while the week is in 'stats'", async () => {
    const token = await asCommissioner();
    const r = await deal(leagueId, { refresh: false });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("phase");
  });
});

gate()("the SERVER read is ordered too (issue #60)", () => {
  beforeEach(() => resetDemo());

  /* THE BUG THIS EXISTS FOR, and why the client-side fix passing let it sit for a week.
   *
   * Issue #29 gave the client's read `order("created_at").order("id")`. `server/league.js`
   * never got it - and every write returns a freshly hydrated league that the client adopts
   * wholesale (`handle` in src/hooks/useLeague.js), so the ordered list was replaced by
   * Postgres heap order on every save, and put back by the ordered re-read a moment later.
   * On Scott's recording the team cards traded places under a cursor parked on a stat box.
   *
   * The half that outlives the flicker: finalize runs on THESE rows, and
   * rankTeamsWithTiebreak leaves teams it cannot separate in input order - so array order
   * is what slices a dead tie at the playoff cut, and OQ-A says that goes to whichever
   * team joined first.
   *
   * DELIBERATELY NOT WRITTEN AS "save twice and see if it moves". Whether heap order
   * actually shifts on a given write depends on the plan and on how the row happened to be
   * updated; a test that waits for the shuffle passes with the bug present most of the
   * time, which is exactly how this got missed. So the fixture makes created_at order the
   * REVERSE of insertion order - the demo seed inserts all six teams in one statement, so
   * they share a timestamp and nothing distinguishes them - and then asserts the contract
   * directly: hydrate hands back created_at order, not whatever came off the heap. */
  const backdate = async (table, legacyIds) => {
    /* One day apart, newest first, so the correct answer is the reverse of the order the
     * rows were written in and no read can be accidentally right. */
    const base = Date.parse("2026-01-01T00:00:00Z");
    for (let i = 0; i < legacyIds.length; i++) {
      const at = new Date(base - i * 86400000).toISOString();
      const { error } = await db
        .from(table).update({ created_at: at })
        .eq("league_id", leagueId).eq("legacy_id", legacyIds[i]);
      if (error) throw new Error(error.message);
    }
    return [...legacyIds].reverse();
  };

  it("hydrates teams in created_at order, not heap order", async () => {
    const expected = await backdate("teams", [
      "demo_team_1", "demo_team_2", "demo_team_3", "demo_team_4", "demo_team_5", "demo_team_6",
    ]);
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    expect(view.teams.map((t) => t.id)).toEqual(expected);
  });

  it("hands the same order back on the view a write returns", async () => {
    const expected = await backdate("teams", [
      "demo_team_1", "demo_team_2", "demo_team_3", "demo_team_4", "demo_team_5", "demo_team_6",
    ]);
    const r = await statLine(leagueId, T1, "QB", { passYards: "555", passTds: "3" });
    expect(r.status).toBe(200);
    /* The view the client ADOPTS. This is the one that moved the cards. */
    expect(r.body.view.teams.map((t) => t.id)).toEqual(expected);
  });

  it("orders the player pool too, so the deal replays from a stable list", async () => {
    const expected = await backdate("players", ["p1", "p2", "p3", "p4", "p5"]);
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    expect(view.playerPool.slice(0, 5).map((p) => p.id)).toEqual(expected);
  });

  it("matches the order the client's own read asks for", async () => {
    await backdate("teams", [
      "demo_team_1", "demo_team_2", "demo_team_3", "demo_team_4", "demo_team_5", "demo_team_6",
    ]);
    /* Literally the client's query (src/storage/supabase.js). Both sides hydrate the same
     * league, so they have to agree - a write's view lands in the same state as a read's. */
    const { data } = await db
      .from("teams").select("legacy_id").eq("league_id", leagueId).order("created_at").order("id");
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    expect(view.teams.map((t) => t.id)).toEqual(data.map((r) => r.legacy_id));
  });
});

gate()("a decimal score survives the round trip (OQ-15 regression)", () => {
  beforeEach(() => resetDemo());

  /* THE BUG THIS EXISTS FOR. OQ-15 gave scoring one decimal place on 2026-09-07, and
   * `period_results.raw_score` was left as an integer. Every engine test passed - they
   * never touch a database - and the server suite finalized weeks quite happily, because
   * its stat lines happened to land on whole numbers. Scott found it within a day by
   * playing test weeks locally:
   *
   *   upsert period_results: invalid input syntax for type integer: "26.2"
   *
   * Worse than an error message: `persistBlob` writes table by table with no transaction,
   * so `periods` had already committed when `period_results` threw. The week advanced
   * with no results behind it, and the scoreboard showed nothing for three weeks.
   *
   * So this test does the one thing the others did not: it forces a score that CANNOT be
   * a whole number, finalizes, and reads it back out of the database. */
  it("finalizes a week whose scores are not whole numbers", async () => {
    const token = await asCommissioner();

    /* 5 rushing at 1pt/10 is 0.5, and 6 receiving is 0.6 - Scott's own example, and a
     * total of 1.1 that no integer column will take. */
    const line = await statLine(leagueId, T1, "RB", { rushYards: "5", recYards: "6" });
    expect(line.status).toBe(200);

    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);

    const row = fin.body.view.weeklyResults.find((r) => r.teamId === T1 && r.period.number === 2);
    /* The exact total depends on the demo seed, which is not the point - what matters is
     * that it is NOT a whole number, so an integer column could not have held it. */
    expect(Number(row.rawScore) % 1).not.toBe(0);

    /* Read it back from the table rather than trusting the response the write built:
     * the whole failure was that the response looked right and the row never landed. */
    /* Matched on the VALUE, not on the team: the view speaks the engine`s legacy team
     * ids and the table stores uuids, and translating them here would test the mapping
     * rather than the column. */
    const { data: results } = await db
      .from("period_results").select("raw_score, team_id, period_id");
    expect(results.length).toBeGreaterThan(0);
    const stored = results.map((r) => Number(r.raw_score));
    expect(stored).toContain(Number(row.rawScore));
    expect(stored.some((v) => v % 1 !== 0)).toBe(true);
  });

  /* The partial-write symptom, asserted directly. A week that finalized must have a
   * result row for every team that played it - "the period advanced" and "the results
   * exist" are two different facts, and for three weeks of Scott's testing they
   * disagreed. */
  it("leaves no finalized week without its results", async () => {
    const token = await asCommissioner();
    await statLine(leagueId, T1, "RB", { rushYards: "27", recYards: "13" });
    await statLine(leagueId, T2, "RB", { rushYards: "44", recYards: "8" });
    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);

    const { data: periods } = await db.from("periods").select("id, number, phase");
    const finalized = periods.filter((p) => p.phase === "finalized");
    expect(finalized.length).toBeGreaterThan(0);

    const { data: results } = await db.from("period_results").select("period_id, raw_score");
    for (const p of finalized) {
      const forPeriod = results.filter((r) => r.period_id === p.id);
      expect(forPeriod.length).toBeGreaterThan(0);
    }
    /* And at least one of them is genuinely fractional, so the assertion above is not
     * passing on whole numbers again. */
    expect(results.some((r) => Number(r.raw_score) % 1 !== 0)).toBe(true);
  });
});

gate()("the weekly cycle, server-side", () => {
  beforeEach(() => resetDemo());

  it("runs finalize -> deal -> schemes -> process, storing seeds for replay (P5)", async () => {
    const token = await asCommissioner();

    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);
    expect(fin.body.view.currentPeriod).toEqual({ type: "week", number: 3, phase: "pre-deal" });

    const dealt = await deal(leagueId, { refresh: false });
    expect(dealt.status).toBe(200);
    expect(dealt.body.view.currentPeriod.phase).toBe("dealt");
    expect(dealt.body.view.teams.every((t) => t.roster !== null)).toBe(true);

    // The seed is minted server-side and stored, so the deal can be replayed/audited
    // and a client cannot re-roll one it disliked.
    const { data: period } = await db
      .from("periods").select("deal_seed, dealt_at, number").eq("number", 3).maybeSingle();
    expect(period.deal_seed).toBeTruthy();
    expect(period.dealt_at).toBeTruthy();

    // A manager submits their own scheme.
    const mgr = await asManager(T1);
    const qb = dealt.body.view.teams.find((t) => t.id === T1).roster.starters.QB;
    const sub = await ops.submitScheme(db, {
      leagueId, token: mgr, teamId: T1, scheme: { type: "block", position: "QB", playerId: qb },
    });
    expect(sub.status).toBe(200);

    /* OQ-36, Scott 2026-11-05: the bench can be stolen, so a Block may protect a bench
     * player too. It used to be refused as "not your own starter". */
    const myRoster = dealt.body.view.teams.find((t) => t.id === T1).roster;
    const benchQb = myRoster.bench.find((pid) => {
      const p = dealt.body.view.playerPool.find((x) => x.id === pid);
      return p && p.position === "QB";
    });
    expect(benchQb).toBeTruthy();
    const benchBlock = await ops.submitScheme(db, {
      leagueId, token: mgr, teamId: T1, scheme: { type: "block", position: "QB", playerId: benchQb },
    });
    expect(benchBlock.status).toBe(200);
    const backToStarter = await ops.submitScheme(db, {
      leagueId, token: mgr, teamId: T1, scheme: { type: "block", position: "QB", playerId: qb },
    });
    expect(backToStarter.status).toBe(200);

    /* REGRESSION: the commissioner must be able to see THAT a manager submitted.
     *
     * His Weeks panel offers "N of M teams have submitted", but the browser read it
     * used could never answer: read_resolved_schemes hides an unresolved scheme from
     * every browser, his included (tests/rls.test.js), so the count sat at 0 until he
     * happened to write something himself. schemeStatus is the entitled question. */
    const status = await ops.schemeStatus(db, { leagueId, token });
    expect(status.status).toBe(200);
    expect(status.body.submittedTeamIds).toContain(T1);

    /* ...and STRICTLY that, not what was chosen. A scheme's contents stay secret
     * until they resolve; the commissioner is not an exception to that rule. */
    const leaked = JSON.stringify(status.body);
    expect(leaked).not.toMatch(/block/);
    expect(leaked).not.toMatch(new RegExp(String(qb)));

    // A manager may not ask it at all - no filtered answer, a refusal.
    const nosy = await ops.schemeStatus(db, { leagueId, token: mgr });
    expect(nosy.status).toBe(403);
    expect(nosy.body.submittedTeamIds).toBeUndefined();

    /* REGRESSION (Scott, 2026-12-16): a manager's OWN scheme must survive a page load.
     * The browser read hides it like everyone else's, so the ticket said "Pick your
     * scheme" after a reload although the scheme was in. myScheme answers for the
     * caller's own team - and for nobody else's. */
    const mine = await ops.myScheme(db, { leagueId, token: mgr });
    expect(mine.status).toBe(200);
    const t1Row = (await db.from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", T1).maybeSingle()).data;
    expect(mine.body.schemes.length).toBeGreaterThan(0);
    expect(mine.body.schemes.every((s) => s.team_id === t1Row.id)).toBe(true);
    expect(mine.body.schemes.some((s) => s.type === "block")).toBe(true);

    // Another manager, who has submitted nothing, gets nothing of T1's.
    const other = await ops.myScheme(db, { leagueId, token: await asManager(T2) });
    expect(other.status).toBe(200);
    expect(other.body.schemes.some((s) => s.team_id === t1Row.id)).toBe(false);

    // Signed out is refused, not answered empty.
    const nobody = await ops.myScheme(db, { leagueId, token: null });
    expect(nobody.status).toBe(401);

    /* REGRESSION (2026-12-16): the view a WRITE hands back must not carry anybody else's
     * pending scheme. Every write route answered with a view built on the secret key, so
     * after any save a manager could read every other team's Steal or Block in the
     * network response (OQ-9). T2 saves things; T1's Block must be nowhere in what T2
     * gets back - not in `schemes`, not as a `scheme:` version key - while T2's own is. */
    const mgr2 = await asManager(T2);
    const noLeak = (res) => {
      expect(res.body.view).toBeTruthy();
      expect(res.body.view.schemes[T1]).toBeUndefined();
      expect(res.body.view._meta.versions["scheme:" + T1]).toBeUndefined();
    };
    const t2Sub = await ops.submitScheme(db, { leagueId, token: mgr2, teamId: T2, scheme: { type: "noaction" } });
    expect(t2Sub.status).toBe(200);
    noLeak(t2Sub);
    expect(t2Sub.body.view.schemes[T2]).toBeTruthy();
    expect(t2Sub.body.view._meta.versions["scheme:" + T2]).toBeTruthy();
    const t2Rename = await ops.renameTeam(db, { leagueId, token: mgr2, teamId: T2, name: "No Peeking" });
    expect(t2Rename.status).toBe(200);
    noLeak(t2Rename);
    // A 409 hands a view back too - the "someone else just updated" reload.
    const t2Stale = await ops.submitScheme(db, {
      leagueId, token: mgr2, teamId: T2, scheme: { type: "noaction" }, expect: { ["scheme:" + T2]: 999 },
    });
    expect(t2Stale.status).toBe(409);
    expect(t2Stale.body.reason).toBe("stale");
    noLeak(t2Stale);
    // The commissioner is not an exception: submitting T2's scheme for him shows neither.
    const forT2 = await ops.submitScheme(db, { leagueId, token, teamId: T2, scheme: { type: "noaction" } });
    expect(forT2.status).toBe(200);
    noLeak(forT2);
    expect(forT2.body.view.schemes[T2]).toBeUndefined();
    // T1's own manager still gets his own back.
    const t1Again = await ops.renameTeam(db, { leagueId, token: mgr, teamId: T1, name: "Still Mine" });
    expect(t1Again.body.view.schemes[T1]).toBeTruthy();

    const proc = await runSchemes(leagueId);
    expect(proc.status).toBe(200);
    expect(proc.body.view.currentPeriod.phase).toBe("schemes-processed");

    const { data: p2 } = await db
      .from("periods").select("scheme_seed").eq("number", 3).maybeSingle();
    expect(p2.scheme_seed).toBeTruthy();
  });

  /* CARRIED OVER from tests/operations.test.js when the in-memory adapter was deleted
   * (Phase 3 of the local-development rework). It guards a real bug: while the period
   * version was a bare integer, a client holding "period v1" for Week 2 matched Week 3's
   * freshly-created v1, so a write aimed at the finished week landed on the new one.
   * Qualifying the version with the period's identity is what makes that impossible,
   * and nothing else in this file asserts it. */
  it("qualifies the period version with the period's identity, so a stale client cannot match a new week", async () => {
    const token = await asCommissioner();

    const before = await statLine(leagueId, T1, "QB", { passYards: "10" });
    expect(before.body.view._meta.versions.period).toBe("week-2#1");

    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);
    expect(fin.body.view._meta.versions.period).toBe("week-3#1");
    expect(fin.body.view._meta.versions.period)
      .not.toBe(before.body.view._meta.versions.period);
  });

  it("OQ-B: refuses a Block on a player who is not on your own roster", async () => {
    const mgr = await asManager(T1);
    const { data: rows } = await db.from("players").select("legacy_id").eq("position", "QB").limit(50);
    const view = (await ops.submitScheme(db, {
      leagueId, token: mgr, teamId: T1,
      scheme: { type: "block", position: "QB", playerId: rows[0].legacy_id },
    }));
    // Either he is not on their roster (400) or the phase has closed (409) - both are
    // refusals, and neither silently accepts a block on someone else's player.
    expect([400, 409]).toContain(view.status);
  });
});

gate()("issue #56: a blob write only deletes what the blob can speak for", () => {
  beforeEach(() => resetDemo());

  /* THE BUG THESE EXIST FOR.
   *
   * `persistBlob` deleted every row of a writable table that was absent from the
   * decomposed blob, and `decomposeLeague` can only ever describe the CURRENT period -
   * the app-state shape the engine hands back has nowhere to put a finished week's
   * per-slot detail. So finalizing a week took it from eighteen stat lines to none,
   * keeping only the aggregates in period_results: nothing left to check a wrong number
   * against, on the ordinary path, every week, in every league. Schemes went the same
   * way despite OQ-9 deliberately retaining them.
   *
   * It was found on 2026-09-07 while working out what the clock in OQ-14 would be
   * committing unattended, and written up as issue #56. `replaceLeague` had no test at
   * all, which is why the admin-tool half of it went unnoticed for so long; there is one
   * below now. */

  it("keeps a finished week's stat lines and rosters through an ordinary finalize", async () => {
    const token = await asCommissioner();
    const week2 = await weekPeriod(2);

    const statsBefore = await countIn("stat_lines", week2);
    const slotsBefore = await countIn("roster_slots", week2);
    expect(statsBefore).toBeGreaterThan(0);
    expect(slotsBefore).toBeGreaterThan(0);

    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);

    // The week really did finish - otherwise the assertions below prove nothing.
    const { data: p } = await db.from("periods").select("phase").eq("id", week2).maybeSingle();
    expect(p.phase).toBe("finalized");
    expect(await countIn("period_results", week2)).toBeGreaterThan(0);

    // ...and the detail behind those aggregates is still there. Was 0 and 0.
    expect(await countIn("stat_lines", week2)).toBe(statsBefore);
    expect(await countIn("roster_slots", week2)).toBe(slotsBefore);
  });

  /* The one finalize that opens no next week: the last playoff round, crowning the
   * champion. Its rosters and lines are the title game's, and they used to be deleted
   * here, because the period they belong to was still "current" (OQ-46, 2026-12-14). */
  it("keeps the title round's stat lines and rosters when the champion is crowned", async () => {
    const rows = await fetchLeagueRows(db, leagueId);
    const v = hydrate(rows);
    const two = v.teams.slice(0, 2).map((t) => t.id);
    v.currentPeriod = { ...v.currentPeriod, type: "playoff", number: 1 };
    v.playoffConfig = { ...v.playoffConfig, started: true, bracketSize: 2, advancement: [2, 1], currentRoundIndex: 0, activeTeamIds: two, seeds: two, completed: false, champion: null };
    await persistBlob(db, rows, v, { leagueKey: "demo", year: rows.seasons[0].year });
    const { data: title } = await db.from("periods").select("id").eq("type", "playoff").eq("number", 1).maybeSingle();
    expect(title).toBeTruthy();
    const statsBefore = await countIn("stat_lines", title.id);
    const slotsBefore = await countIn("roster_slots", title.id);
    expect(statsBefore).toBeGreaterThan(0);
    expect(slotsBefore).toBeGreaterThan(0);

    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);
    const after = hydrate(await fetchLeagueRows(db, leagueId));
    expect(after.playoffConfig.completed).toBe(true);
    expect(after.currentPeriod).toMatchObject({ type: "playoff", number: 1, phase: "finalized" });

    expect(await countIn("stat_lines", title.id)).toBe(statsBefore);
    expect(await countIn("roster_slots", title.id)).toBe(slotsBefore);
    // ...and the screens can draw it: the round is in the league's kept weeks.
    expect((after._meta.pastPeriods || []).some((p) => p.type === "playoff" && p.number === 1)).toBe(true);
  });

  it("keeps a resolved scheme through the finalize that follows it (OQ-9)", async () => {
    const token = await asCommissioner();

    await finalize(leagueId);                  // week 2 -> week 3
    const dealt = await deal(leagueId, { refresh: false });
    expect(dealt.status).toBe(200);

    const mgr = await asManager(T1);
    const qb = dealt.body.view.teams.find((t) => t.id === T1).roster.starters.QB;
    const sub = await ops.submitScheme(db, {
      leagueId, token: mgr, teamId: T1, scheme: { type: "block", position: "QB", playerId: qb },
    });
    expect(sub.status).toBe(200);

    expect((await runSchemes(leagueId)).status).toBe(200);
    const { data: resolved } = await db.from("schemes").select("id, resolved_at, outcome");
    expect(resolved.length).toBe(1);
    expect(resolved[0].resolved_at).toBeTruthy();

    /* The point of OQ-9: the row is retained rather than deleted, so the history is
     * queryable once the gate opens. The very next blob write used to remove it - and
     * finalize is a blob write. */
    expect((await finalize(leagueId)).status).toBe(200);
    const { data: after } = await db.from("schemes").select("id, resolved_at");
    expect(after.length).toBe(1);
    expect(after[0].resolved_at).toBeTruthy();
  });

  /* `replaceLeague` is the whole-blob write behind every ops.mutate() call - renaming a
   * team, adding a player, editing the scoring. It had NO test, and it is the half of
   * this that docs/FOR-THE-DESIGNER.md reports as "commissioner admin tools throw away
   * schemes and past weeks". */
  /* Since 2026-12-11 (OQ-41 step #10) there is no whole-league save from a browser; Add
   * Team writes a league the SERVER built from its own copy. That copy holds unresolved
   * schemes and past weeks, so the same guarantee is asserted on it. */
  /* Since OQ-47 (Scott, 2026-12-17) a Full Season league refuses Add Team once the season
   * has started, so the guarantee is now that the refusal takes nothing with it. */
  it("addTeam mid-week is refused and keeps past weeks and pending schemes", async () => {
    const token = await asCommissioner();
    const week2 = await weekPeriod(2);

    const statsBefore = await countIn("stat_lines", week2);
    const slotsBefore = await countIn("roster_slots", week2);

    await finalize(leagueId);                  // week 2 -> week 3
    const dealt = await deal(leagueId, { refresh: false });
    const mgr = await asManager(T1);
    const qb = dealt.body.view.teams.find((t) => t.id === T1).roster.starters.QB;
    expect((await ops.submitScheme(db, {
      leagueId, token: mgr, teamId: T1, scheme: { type: "block", position: "QB", playerId: qb },
    })).status).toBe(200);

    const r = await ops.addTeam(db, { leagueId, token, name: "Added Mid-Week" });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/locked in/);
    const v = hydrate(await fetchLeagueRows(db, leagueId));
    expect(v.teams.some((x) => x.name === "Added Mid-Week")).toBe(false);
    expect(v.teams.find((x) => x.id === T1).roster.starters.QB).toBe(qb);

    // The refusal took nothing with it.
    expect((await db.from("schemes").select("id")).data.length).toBe(1);
    expect(await countIn("stat_lines", week2)).toBe(statsBefore);
    expect(await countIn("roster_slots", week2)).toBe(slotsBefore);
  });

  /* The whole-league save itself is gone (OQ-41 step #10, 2026-12-11). It is what let a
   * commissioner's stale screen write a whole league back - pool, rosters and all. */
  it("has no whole-league save any more", () => {
    expect(ops.replaceLeague).toBeUndefined();
    expect(ops.addTeam).toBeTypeOf("function");
    expect(ops.removeTeam).toBeTypeOf("function");
    expect(ops.setScoring).toBeTypeOf("function");
    expect(ops.setPlayoffSettings).toBeTypeOf("function");
  });
});






/* OQ-41, step #8c (Scott, 2026-12-11): "the commissioner should also not have access to
 * create players or mark them as out or IR. that is also an auto run job and admin only
 * tool." The pool refresh, adding, status, rename, restore and delete are a site admin's. */
gate()("the player pool belongs to the site admins", () => {
  beforeEach(() => resetDemo());

  const pool = async () => hydrate(await fetchLeagueRows(db, leagueId)).playerPool;

  it("leaves the commissioner no way to change the pool", () => {
    expect(ops.refreshPlayerPool).toBeUndefined();
    expect(ops.replaceLeague).toBeUndefined();
  });

  it("lets a site admin add, mark, rename, retire-restore and delete a player - and nobody else", async () => {
    const accountToken = await stepAdmin();
    const change = (c) => ops.adminPoolPlayer(db, { accountToken, leagueId, ...c });

    for (const who of [await asCommissioner(), await asManager(T1), undefined]) {
      expect((await ops.adminPoolPlayer(db, { accountToken: who, leagueId, action: "add", name: "X", position: "QB", team: "BUF" })).status).toBe(403);
    }

    const added = await change({ action: "add", name: "New Guy", position: "WR", team: "buf" });
    expect(added.status).toBe(200);
    const guy = added.body.view.playerPool.find((p) => p.name === "New Guy");
    expect(guy).toMatchObject({ position: "WR", team: "BUF", status: "Active" });
    const { data: row } = await db.from("players").select("source").eq("league_id", leagueId).eq("legacy_id", guy.id).single();
    expect(row.source).toBe("manual");
    expect(added.body.view.activityLog.some((e) => e.text === "A Week to Week admin added New Guy (WR, BUF) to the player pool.")).toBe(true);

    const marked = await change({ action: "status", playerId: guy.id, status: "IR" });
    expect(marked.body.view.playerPool.find((p) => p.id === guy.id).status).toBe("IR");
    const { data: st } = await db.from("players").select("status_source").eq("league_id", leagueId).eq("legacy_id", guy.id).single();
    expect(st.status_source).toBe("manual");
    expect((await change({ action: "status", playerId: guy.id, status: "Hurt" })).status).toBe(400);

    const renamed = await change({ action: "rename", playerId: guy.id, name: "Newer Guy", team: "MIA" });
    expect(renamed.body.view.playerPool.find((p) => p.id === guy.id)).toMatchObject({ name: "Newer Guy", team: "MIA" });

    await db.from("players").update({ retired: true }).eq("league_id", leagueId).eq("legacy_id", guy.id);
    const restored = await change({ action: "restore", playerId: guy.id });
    expect(restored.body.view.playerPool.find((p) => p.id === guy.id)).toMatchObject({ retired: false, status: "Active" });

    const gone = await change({ action: "delete", playerId: guy.id });
    expect(gone.status).toBe(200);
    expect(gone.body.view.playerPool.some((p) => p.id === guy.id)).toBe(false);
    expect((await change({ action: "delete", playerId: guy.id })).status).toBe(404);

    const { data: pressed } = await db.from("admin_actions").select("action, admin_email").eq("league_id", leagueId);
    for (const a of ["pool:add", "pool:status", "pool:rename", "pool:restore", "pool:delete"]) {
      expect(pressed.some((p) => p.action === a && p.admin_email === STEP_ADMIN)).toBe(true);
    }
  });

  it("deletes a rostered player off the roster with him", async () => {
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    const team = view.teams.find((t) => t.id === T1);
    const benchId = team.roster.bench.find(Boolean);
    const r = await ops.adminPoolPlayer(db, { accountToken: await stepAdmin(), leagueId, action: "delete", playerId: benchId });
    expect(r.status).toBe(200);
    expect(r.body.view.teams.find((t) => t.id === T1).roster.bench).not.toContain(benchId);
  });
});

/* OQ-41 step #9 (Scott, 2026-12-11): Manage Rosters STAYS with the commissioner, for
 * helping a manager who cannot get in - but in the open. Every change to a team that is
 * not his own is a line in the activity log, a scheme's line never says what it is, and a
 * site admin has the same from Tools. */
gate()("managing another team's roster is done in the open", () => {
  beforeEach(() => resetDemo());

  /* Week 2 back to 'dealt', rosters open, no kickoff times and no manual locks, so the
   * only thing under test is who may move and what the log says. */
  const openWeek = async () => {
    const { data: p } = await db.from("periods").select("id").eq("type", "week").eq("number", 2).single();
    await db.from("periods").update({ phase: "dealt", roster_locked: false, kickoffs: {} }).eq("id", p.id);
    await db.from("roster_slots").update({ locked: false }).eq("period_id", p.id);
    await db.from("schemes").delete().eq("period_id", p.id);
    return hydrate(await fetchLeagueRows(db, leagueId));
  };
  /** A bench player who fits a starting slot, for a legal swap. */
  const swapFor = (view, teamId) => {
    const team = view.teams.find((t) => t.id === teamId);
    for (let i = 0; i < team.roster.bench.length; i++) {
      const p = view.playerPool.find((x) => x.id === team.roster.bench[i]);
      if (p && team.roster.starters[p.position]) return { team, slot: p.position, benchIndex: i, incoming: p };
    }
    throw new Error("no legal swap on " + teamId);
  };
  const lines = (view) => view.activityLog.map((e) => e.text);

  it("logs a commissioner's lineup change and scheme for another team, and not a manager's own", async () => {
    const view = await openWeek();
    const commish = await asCommissioner();

    const a = swapFor(view, T1);
    const outgoing = view.playerPool.find((p) => p.id === a.team.roster.starters[a.slot]);
    const r = await ops.swapLineupSlot(db, { leagueId, token: commish, teamId: T1, slot: a.slot, benchIndex: a.benchIndex });
    expect(r.status).toBe(200);
    expect(lines(r.body.view)).toContain(
      "The commissioner changed " + a.team.name + "'s lineup: " + a.incoming.name + " into " + a.slot + ", " + outgoing.name + " to the bench."
    );

    const s = await ops.submitScheme(db, { leagueId, token: commish, teamId: T2, scheme: { type: "noaction" } });
    expect(s.status).toBe(200);
    const t2 = view.teams.find((t) => t.id === T2).name;
    expect(lines(s.body.view)).toContain("The commissioner submitted " + t2 + "'s scheme.");

    const before = lines(s.body.view).length;
    const b = swapFor(s.body.view, "demo_team_3");
    const own = await ops.swapLineupSlot(db, { leagueId, token: await asManager("demo_team_3"), teamId: "demo_team_3", slot: b.slot, benchIndex: b.benchIndex });
    expect(own.status).toBe(200);
    expect(lines(own.body.view).length).toBe(before);
  });

  it("lets a site admin set a team's lineup and scheme from Tools - and nobody else", async () => {
    const view = await openWeek();
    expect(ops.adminManageRoster).toBeTypeOf("function");
    const a = swapFor(view, T1);
    for (const who of [await asCommissioner(), await asManager(T1), undefined]) {
      const r = await ops.adminManageRoster(db, { accountToken: who, leagueId, teamId: T1, kind: "swap", slot: a.slot, benchIndex: a.benchIndex });
      expect(r.status).toBe(403);
    }
    const accountToken = await stepAdmin();
    const r = await ops.adminManageRoster(db, { accountToken, leagueId, teamId: T1, kind: "swap", slot: a.slot, benchIndex: a.benchIndex });
    expect(r.status).toBe(200);
    expect(r.body.view.teams.find((t) => t.id === T1).roster.starters[a.slot]).toBe(a.incoming.id);
    expect(lines(r.body.view).some((l) => l.startsWith("A Week to Week admin changed " + a.team.name + "'s lineup: " + a.incoming.name + " into " + a.slot))).toBe(true);

    const s = await ops.adminManageRoster(db, { accountToken, leagueId, teamId: T1, kind: "scheme", scheme: { type: "noaction" } });
    expect(s.status).toBe(200);
    expect(lines(s.body.view)).toContain("A Week to Week admin submitted " + a.team.name + "'s scheme.");

    /* The manager's own rules hold: a locked player does not move for an admin either. */
    const { data: p } = await db.from("periods").select("id").eq("type", "week").eq("number", 2).single();
    await db.from("roster_slots").update({ locked: true }).eq("period_id", p.id);
    const back = swapFor(r.body.view, T1);
    const locked = await ops.adminManageRoster(db, { accountToken, leagueId, teamId: T1, kind: "swap", slot: back.slot, benchIndex: back.benchIndex });
    expect(locked.status).toBe(409);

    const { data: pressed } = await db.from("admin_actions").select("action, admin_email").eq("league_id", leagueId);
    expect(pressed.some((x) => x.action === "roster:swap" && x.admin_email === STEP_ADMIN)).toBe(true);
    expect(pressed.some((x) => x.action === "roster:scheme" && x.admin_email === STEP_ADMIN)).toBe(true);
  });
});

/* OQ-41 step #10 (Scott, 2026-12-11): one save per commissioner setting, and a scoring
 * change "from the next week dealt" - the week being played keeps the scoring it was
 * dealt under, and the next deal puts the change in force. */
gate()("the commissioner's settings save one thing each", () => {
  beforeEach(() => resetDemo());

  const view = async () => hydrate(await fetchLeagueRows(db, leagueId));
  const lines = (v) => v.activityLog.map((e) => e.text);

  it("holds a mid-week scoring change for the next deal, and only then puts it in force", async () => {
    const token = await asCommissioner();
    const before = await view();
    expect(["dealt", "schemes-processed", "stats"]).toContain(before.currentPeriod.phase);
    const wanted = { ...before.scoringConfig, pointsPerRushTD: 4, pointsPerRecTD: 4 };

    const r = await ops.setScoring(db, { leagueId, token, config: wanted });
    expect(r.status).toBe(200);
    expect(r.body.view.scoringConfig.pointsPerRushTD).toBe(before.scoringConfig.pointsPerRushTD);
    expect(r.body.view._meta.scoringNext.pointsPerRushTD).toBe(4);
    expect(lines(r.body.view).some((l) => l.startsWith("The commissioner changed the scoring. It starts with the next deal"))).toBe(true);

    /* The week being played finishes on the old values... */
    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);
    expect(fin.body.view.scoringConfig.pointsPerRushTD).toBe(before.scoringConfig.pointsPerRushTD);
    /* ...and the next deal brings the new ones. */
    const dealt = await deal(leagueId, { refresh: false });
    expect(dealt.status).toBe(200);
    const after = await view();
    expect(after.scoringConfig.pointsPerRushTD).toBe(4);
    expect(after.scoringConfig.pointsPerRecTD).toBe(4);
    expect(after._meta.scoringNext).toBeNull();
    expect(lines(after)).toContain("The commissioner's new scoring starts with this week.");
  });

  it("applies a scoring change at once when no week is being played", async () => {
    const token = await asCommissioner();
    await finalize(leagueId);
    const v = await view();
    expect(v.currentPeriod.phase).toBe("pre-deal");
    const r = await ops.setScoring(db, { leagueId, token, config: { ...v.scoringConfig, coachWin: 5 } });
    expect(r.status).toBe(200);
    expect(r.body.view.scoringConfig.coachWin).toBe(5);
    expect(r.body.view._meta.scoringNext).toBeNull();
  });

  it("refuses scoring that is not a number, and yards per point of 0", async () => {
    const token = await asCommissioner();
    const v = await view();
    expect((await ops.setScoring(db, { leagueId, token, config: { ...v.scoringConfig, coachWin: "lots" } })).status).toBe(400);
    expect((await ops.setScoring(db, { leagueId, token, config: { ...v.scoringConfig, rushYardsPerPoint: 0 } })).status).toBe(400);
  });

  it("adds and removes a team, and lets no manager do either - or touch scoring or playoffs", async () => {
    const token = await asCommissioner();
    const mgr = await asManager(T1);
    const v = await view();
    expect((await ops.addTeam(db, { leagueId, token: mgr, name: "Nope" })).status).toBe(403);
    expect((await ops.removeTeam(db, { leagueId, token: mgr, teamId: T2 })).status).toBe(403);
    expect((await ops.setScoring(db, { leagueId, token: mgr, config: v.scoringConfig })).status).toBe(403);
    expect((await ops.setPlayoffSettings(db, { leagueId, token: mgr, startNflWeek: 15, bracketSize: 4, advancement: [4, 2, 1] })).status).toBe(403);

    /* The demo league is mid-season, so the commissioner is refused too (OQ-47); adding
     * and removing before the season is in "joining a season with the invite link". */
    const added = await ops.addTeam(db, { leagueId, token, name: "Seventh Heaven" });
    expect(added.status).toBe(409);
    expect((await ops.removeTeam(db, { leagueId, token, teamId: T2 })).status).toBe(409);
    expect((await view()).teams).toHaveLength(v.teams.length);
  });

  it("fixes the playoff settings once the season begins - unless the week was never set - and a site admin can still move them", async () => {
    const token = await asCommissioner();
    const { data: season } = await db.from("seasons").select("id").eq("league_id", leagueId).single();
    await db.from("seasons").update({ playoff_start_nfl_week: null }).eq("id", season.id);

    /* Never set: the commissioner may set it, because unset means no playoffs at all. */
    /* ...but only the week: the bracket it already has is fixed with the season. */
    const recut = await ops.setPlayoffSettings(db, { leagueId, token, startNflWeek: 15, bracketSize: 2, advancement: [2, 1] });
    expect(recut.status).toBe(409);
    const set = await ops.setPlayoffSettings(db, { leagueId, token, startNflWeek: 15, bracketSize: 4, advancement: [4, 2, 1] });
    expect(set.status).toBe(200);
    expect(set.body.view.playoffConfig.startNflWeek).toBe(15);

    /* Set and the season under way: NOTHING moves any more - the start week, who gets
     * in and how they advance are all fixed from the first deal (OQ-51, Scott
     * 2026-12-20: "a team that was in playoffs or on the outside looking in could
     * potentially be in or out with an edit"). This used to let the bracket change. */
    const moved = await ops.setPlayoffSettings(db, { leagueId, token, startNflWeek: 16, bracketSize: 4, advancement: [4, 2, 1] });
    expect(moved.status).toBe(409);
    const sized = await ops.setPlayoffSettings(db, { leagueId, token, startNflWeek: 15, bracketSize: 2, advancement: [2, 1] });
    expect(sized.status).toBe(409);
    expect((await view()).playoffConfig.bracketSize).toBe(4);

    const accountToken = await stepAdmin();
    expect((await ops.adminSetPlayoffSettings(db, { accountToken: token, leagueId, startNflWeek: 16, bracketSize: 2, advancement: [2, 1] })).status).toBe(403);
    const admin = await ops.adminSetPlayoffSettings(db, { accountToken, leagueId, startNflWeek: 16, bracketSize: 2, advancement: [2, 1] });
    expect(admin.status).toBe(200);
    expect(admin.body.view.playoffConfig.startNflWeek).toBe(16);
    expect(lines(admin.body.view)).toContain("A Week to Week admin set the playoffs to start in NFL week 16.");
  });
});

gate()("OQ-E: stats cannot be entered while the roster is unlocked", () => {
  beforeEach(() => resetDemo());

  it("refuses a stat write with the rosters unlocked, and accepts it once locked", async () => {
    /* Stats are keyed by SLOT, not by player (the designer's behaviour, preserved). So
     * a lineup swap landing after a stat line is entered silently moves those points to
     * whoever now occupies the slot. Locking is what makes that unreachable; this
     * refuses the writes that could still slip through the gap. Since 2026-12-11 the
     * write is an admin's correction and the lock is an admin's (OQ-41, #8b). */
    const accountToken = await stepAdmin();
    const line = { passYards: 100, passTds: 1 };

    const opened = await setRosters(leagueId, false);
    expect(opened.status).toBe(200);
    expect(opened.body.view.rosterLocked).toBe(false);
    const blocked = await ops.adminStatLine(db, { accountToken, leagueId, teamId: T1, slot: "QB", line });
    expect(blocked.status).toBe(409);
    expect(blocked.body.reason).toBe("phase");

    // And the normal flow, which locks before stats, is unaffected.
    const relocked = await setRosters(leagueId, true);
    expect(relocked.body.view.rosterLocked).toBe(true);
    expect(relocked.body.view.activityLog.some((e) => /^A Week to Week admin locked the rosters for Week 2\.$/.test(e.text))).toBe(true);
    const accepted = await ops.adminStatLine(db, { accountToken, leagueId, teamId: T1, slot: "QB", line });
    expect(accepted.status).toBe(200);
    const { data: pressed } = await db.from("admin_actions").select("action, admin_email").eq("league_id", leagueId);
    expect(pressed.some((p) => p.action === "rosterLock" && p.admin_email === STEP_ADMIN)).toBe(true);
  });

  it("locks one player by hand, and unlocks him, as an admin", async () => {
    const accountToken = await stepAdmin();
    const before = hydrate(await fetchLeagueRows(db, leagueId));
    const team = before.teams.find((t) => t.id === T1);
    const pid = team.roster.bench[0];
    const locked = await ops.adminSetPlayerLock(db, { accountToken, leagueId, teamId: T1, playerId: pid, locked: true });
    expect(locked.status).toBe(200);
    expect(locked.body.view.lockedPlayerIds[pid]).toBe(true);
    const name = before.playerPool.find((p) => p.id === pid).name;
    expect(locked.body.view.activityLog.some((e) => e.text === "A Week to Week admin locked " + name + " on " + team.name + ".")).toBe(true);
    const unlocked = await ops.adminSetPlayerLock(db, { accountToken, leagueId, teamId: T1, playerId: pid, locked: false });
    expect(unlocked.body.view.lockedPlayerIds[pid]).toBeFalsy();
    expect((await ops.adminSetPlayerLock(db, { accountToken, leagueId, teamId: T1, playerId: "nobody", locked: true })).status).toBe(404);
  });
});

/* ============================================================================
 *  PHASE 3b + 3c - accounts, and the fact that BOTH credentials work at once.
 *
 *  The property under test throughout is coexistence. If any of these fail by
 *  breaking join-code login, the migration is not "by invitation" any more - it
 *  is a forced cutover, which is the one thing the plan rules out.
 * ==========================================================================*/

/* Accounts this file created, so cleanup can be exact.
 *
 * The first version of wipeAccounts() deleted EVERY user in the project, which was fine
 * while this was the only suite making any. Once rls.test.js started creating its own,
 * the two files - which vitest runs in parallel - began deleting each other's users
 * mid-test, and the failure looked like flaky RLS rather than a cleanup that was too
 * broad. Delete only what you made. */
const createdUserIds = [];

/** Create a confirmed account and return a usable access token for it. */
async function makeAccount(email) {
  // admin.createUser with email_confirm skips the mail round trip; the magic-link
  // flow itself is exercised in the browser, not here.
  const { data: created } = await db.auth.admin.createUser({
    email, password: "test-password-123", email_confirm: true,
  });
  if (created?.user?.id) createdUserIds.push(created.user.id);
  const anonClient = createClient(dbUrl, dbPublishable, { auth: { persistSession: false } });
  const { data, error } = await anonClient.auth.signInWithPassword({
    email, password: "test-password-123",
  });
  if (error) throw new Error("could not sign in test account: " + error.message);
  return { token: data.session.access_token, userId: data.user.id };
}

/* All at once, not one by one: the Last Digit suite (OQ-37) makes two dozen accounts of
 * its own, and deleting them in turn ran past vitest's 10-second hook limit. */
const wipeAccounts = async () => {
  const ids = createdUserIds.splice(0);
  await Promise.all(ids.map((id) => db.auth.admin.deleteUser(id).catch(() => {})));
};

/* Once, at the end. It used to run in beforeEach, which was necessary while each test
 * linked a fresh account to a join-code session; the accounts are cached fixtures now,
 * and deleting them between tests would invalidate the very tokens the next test uses. */
afterAll(async () => {
  if (available) await wipeAccounts();
}, 60000);



/* ============================================================================
 *  PHASE 3d - leagues, invites, redemption, membership.
 *
 *  The inversion completed: an account creates a league, an invite authorizes ONE
 *  join and is then spent, and a role is a row rather than a property of whoever
 *  is holding a string.
 * ==========================================================================*/

gate()("invite codes", () => {
  it("round-trips through everything a phone will do to it", async () => {
    const { generateInviteCode, parseInviteCode } = await import("../server/invites.js");
    const { code, ref, secret } = generateInviteCode();
    // Lower-cased by autocorrect, re-spaced by a group chat, hyphens rearranged.
    const mangled = "  " + code.toLowerCase().replace("-", " - ") + "\n";
    expect(parseInviteCode(mangled)).toEqual({ ref, secret });
  });

  it("rejects the confusable characters it deliberately excludes", async () => {
    const { parseInviteCode } = await import("../server/invites.js");
    // The alphabet has no O, 0, I, 1, L or U, so any of them means a real mistake
    // rather than a transcription artefact - and saying so beats a silent failure.
    expect(parseInviteCode("OOOOOO-0000000000")).toBeNull();
    expect(parseInviteCode("IIIIII-LLLLLLLLLL")).toBeNull();
    expect(parseInviteCode("SHORT")).toBeNull();
  });

  it("never produces the same code twice", async () => {
    const { generateInviteCode } = await import("../server/invites.js");
    const seen = new Set();
    for (let i = 0; i < 500; i += 1) seen.add(generateInviteCode().code);
    expect(seen.size).toBe(500);
  });
});

gate()("creating a league", () => {
  beforeEach(() => resetDemo());

  const cleanupLeagues = async (name) => { await db.from("leagues").delete().eq("name", name); };

  it("makes the creator its commissioner, with a full player pool and one team - their own", async () => {
    /* OQ-35. A season commissioner plays in their league, the way a dealer plays at a
     * table: the league is born with their team, tied to their membership. Until
     * 2026-10-29 it was born with none. */
    const { token: jwt, userId } = await makeAccount("founder@example.test");
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Founders League", year: 2031, teamName: "The Commish" });
    expect(r.status).toBe(200);

    const { data: teams } = await db.from("teams").select("id, name").eq("league_id", r.body.leagueId);
    expect(teams.map((t) => t.name)).toEqual(["The Commish"]);

    const { data: member } = await db
      .from("league_members").select("role, team_id").eq("league_id", r.body.leagueId).single();
    expect(member).toEqual({ role: "commissioner", team_id: teams[0].id });
    expect(member.user_id ?? userId).toBeTruthy();

    const me = await ops.whoami(db, { leagueId: r.body.leagueId, token: jwt });
    expect(me.body).toMatchObject({ role: "commissioner" });
    expect(me.body.teamId).toBeTruthy();

    const { data: players } = await db.from("players").select("id").eq("league_id", r.body.leagueId);
    expect(players.length).toBeGreaterThan(100);

    await cleanupLeagues("Founders League");
  });

  /* Scott, 2026-12-01: the time zone is chosen on the create screen. */
  it("keeps the time zone chosen at creation, defaults to Eastern, and refuses a made-up one", async () => {
    const { token: jwt } = await makeAccount("zoned@example.test");
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Zoned League", year: 2031, tz: "America/Chicago" });
    expect(r.status).toBe(200);
    const { data: zoned } = await db.from("leagues").select("tz").eq("id", r.body.leagueId).single();
    expect(zoned.tz).toBe("America/Chicago");

    const t = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Zoned Table", year: 2031, mode: "table", seats: 6, tz: "America/Los_Angeles" });
    const { data: table } = await db.from("leagues").select("tz").eq("id", t.body.leagueId).single();
    expect(table.tz).toBe("America/Los_Angeles");

    const d = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Unzoned League", year: 2031 });
    const { data: plain } = await db.from("leagues").select("tz").eq("id", d.body.leagueId).single();
    expect(plain.tz).toBe("America/New_York");

    const bad = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Mars League", year: 2031, tz: "Mars/Olympus_Mons" });
    expect(bad.status).toBe(400);
    const { data: none } = await db.from("leagues").select("id").eq("name", "Mars League");
    expect(none).toEqual([]);

    for (const n of ["Zoned League", "Zoned Table", "Unzoned League"]) await cleanupLeagues(n);
  });

  it("names the commissioner's team after their email when they give no name", async () => {
    const { token: jwt } = await makeAccount("nameless.boss@example.test");
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Nameless League", year: 2031 });
    const { data: teams } = await db.from("teams").select("name").eq("league_id", r.body.leagueId);
    expect(teams.map((t) => t.name)).toEqual(["nameless.boss"]);
    await cleanupLeagues("Nameless League");
  });

  it("stocks the pool from the player_pool template, not from JavaScript", async () => {
    /* The pool used to be shipped as 223 rows of JSON on every league creation, built
     * from src/data/teamRows.js. It is a table now, copied in one statement - so a
     * correction made in the database reaches the next league with no deploy.
     *
     * 224 since 20260829000000 rebuilt the template from the live depth charts: each
     * NFL team's 1 QB, 2 RB, 2 WR, 1 TE and head coach. */
    const { token: jwt } = await makeAccount("stocker@example.test");
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Stocked League", year: 2032 });
    expect(r.status).toBe(200);

    const { count } = await db
      .from("players").select("*", { count: "exact", head: true }).eq("league_id", r.body.leagueId);
    const { count: poolCount } = await db
      .from("player_pool").select("*", { count: "exact", head: true }).eq("active", true);
    expect(count).toBe(poolCount);
    expect(count).toBe(224);

    await cleanupLeagues("Stocked League");
  });

  it("gives each league its OWN player rows, so one commissioner cannot affect another", async () => {
    /* The reason player_pool is a template rather than a shared table: marking someone
     * OUT is a statement about YOUR league. */
    const { token: jwt } = await makeAccount("divergence@example.test");
    const a = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Pool A", year: 2032 });
    const b = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Pool B", year: 2032 });

    await db.from("players").update({ status: "IR" })
      .eq("league_id", a.body.leagueId).eq("legacy_id", "p1");

    const { data: other } = await db
      .from("players").select("status").eq("league_id", b.body.leagueId).eq("legacy_id", "p1").single();
    expect(other.status).toBe("Active");

    const { data: template } = await db
      .from("player_pool").select("status").eq("legacy_id", "p1").single();
    expect(template.status).toBe("Active"); // the template is not written back to either

    await cleanupLeagues("Pool A");
    await cleanupLeagues("Pool B");
  });

  it("is PRIVATE by default", async () => {
    // Forgetting to choose must fail closed.
    const { token: jwt } = await makeAccount("private@example.test");
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Quiet League", year: 2032 });
    const { data } = await db.from("leagues").select("visibility").eq("id", r.body.leagueId).single();
    expect(data.visibility).toBe("members");
    await cleanupLeagues("Quiet League");
  });

  it("refuses without a real account - a league cannot be owned by a string", async () => {
    /* This used to pass a join-code session and assert it could not create a league.
     * Codes are gone, so the same property is asserted against what an attacker
     * actually has: nothing, or a forged token. */
    const junk = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJoYWNrZXIifQ.not-a-signature";
    expect((await ops.createLeague(db, { now: inSeason(), accountToken: null, name: "Codeless", year: 2033 })).status).toBe(401);
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: junk, name: "Codeless", year: 2033 });
    expect(r.status).toBe(401);
  });

  it("refuses a blank name", async () => {
    const { token: jwt } = await makeAccount("blank@example.test");
    expect((await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "   " })).status).toBe(400);
  });

  it("lists the leagues an account belongs to, and only those", async () => {
    const { token: mine } = await makeAccount("mine@example.test");
    const { token: theirs } = await makeAccount("theirs@example.test");
    const a = await ops.createLeague(db, { now: inSeason(), accountToken: mine, name: "Mine A", year: 2034 });
    await ops.createLeague(db, { now: inSeason(), accountToken: theirs, name: "Theirs B", year: 2034 });

    const r = await ops.myLeagues(db, { accountToken: mine });
    expect(r.status).toBe(200);
    const names = r.body.leagues.map((l) => l.name);
    expect(names).toContain("Mine A");
    expect(names).not.toContain("Theirs B");
    expect(r.body.leagues.find((l) => l.id === a.body.leagueId).role).toBe("commissioner");

    await cleanupLeagues("Mine A");
    await cleanupLeagues("Theirs B");
  });

  /* The homepage's score and place (Scott, 2026-12-16): only your own leagues, only where
   * you have a team, and a season's standings place before anything is dealt. */
  it("gives your score and place in your own leagues only", async () => {
    const { token: mine } = await makeAccount("scores-mine@example.test");
    const { token: theirs } = await makeAccount("scores-theirs@example.test");
    const a = await ops.createLeague(db, { now: inSeason(), accountToken: mine, name: "Scores A", year: 2034, teamName: "My Team" });
    const b = await ops.createLeague(db, { now: inSeason(), accountToken: theirs, name: "Scores B", year: 2034, teamName: "Their Team" });

    const r = await ops.myLeagueScores(db, { accountToken: mine });
    expect(r.status).toBe(200);
    expect(r.body.scores[a.body.leagueId]).toMatchObject({ kind: "season", week: null, standings: { place: 1, of: 1 } });
    expect(r.body.scores[b.body.leagueId]).toBeUndefined();
    expect((await ops.myLeagueScores(db, { accountToken: null })).status).toBe(401);

    await cleanupLeagues("Scores A");
    await cleanupLeagues("Scores B");
  });
});


/* Joining a season with the league's invite link, OQ-35.
 *
 * A season fills up the way a table does: one invite that names no team, and everyone
 * who redeems it gets a team of their own. Refused past SEASON_TEAMS_MAX, and once
 * Week 1 is dealt - the standings ladder is worth as many points as there are teams.
 */
gate()("joining a season with the invite link", () => {
  beforeEach(() => resetDemo());
  const NAME = "Link League";
  const cleanup = async () => { await db.from("leagues").delete().eq("name", NAME); };
  const fresh = () => "j" + Math.random().toString(36).slice(2) + "@example.test";

  async function makeSeason() {
    const boss = await makeAccount(fresh());
    const made = await ops.createLeague(db, { now: inSeason(), accountToken: boss.token, name: NAME, year: 2033, teamName: "The Commish" });
    expect(made.status).toBe(200);
    const id = made.body.leagueId;
    const inv = await ops.createInvite(db, { leagueId: id, token: boss.token, teamId: null, role: "manager" });
    expect(inv.status).toBe(200);
    const view = async () => hydrate(await fetchLeagueRows(db, id));
    return { id, boss, code: inv.body.code, view };
  }

  it("gives everyone who redeems it a team of their own, named as they ask", async () => {
    const lg = await makeSeason();
    const a = await makeAccount(fresh());
    const r = await ops.redeemInvite(db, { code: lg.code, accountToken: a.token, teamName: "Gridiron Gang" });
    expect(r.status).toBe(200);
    expect(r.body.role).toBe("manager");

    const b = await makeAccount(fresh());
    expect((await ops.redeemInvite(db, { code: lg.code, accountToken: b.token })).status).toBe(200);

    const v = await lg.view();
    expect(v.teams).toHaveLength(3);
    expect(v.teams.map((t) => t.name)).toContain("Gridiron Gang");
    const mine = await ops.whoami(db, { leagueId: lg.id, token: a.token });
    expect(v.teams.find((t) => t.id === mine.body.teamId).name).toBe("Gridiron Gang");

    // Redeeming twice is not a second team.
    expect((await ops.redeemInvite(db, { code: lg.code, accountToken: a.token })).body.alreadyMember).toBe(true);
    expect((await lg.view()).teams).toHaveLength(3);
    await cleanup();
  });

  it("stops at 12 teams", async () => {
    const lg = await makeSeason();
    for (let i = 0; i < 11; i += 1) {
      const acct = await makeAccount(fresh());
      expect((await ops.redeemInvite(db, { code: lg.code, accountToken: acct.token })).status).toBe(200);
    }
    expect((await lg.view()).teams).toHaveLength(12);
    const late = await makeAccount(fresh());
    const r = await ops.redeemInvite(db, { code: lg.code, accountToken: late.token });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/full/);
    expect((await lg.view()).teams).toHaveLength(12);

    // The commissioner's Add Team holds the same line.
    expect((await ops.addTeam(db, { leagueId: lg.id, token: lg.boss.token, name: "Thirteen" })).status).toBe(400);
    await cleanup();
  });

  /* OQ-47 (Scott, 2026-12-17): "once the league is set, the teams are locked in once the
   * season and game starts" - and it "remains locked until a new season begins", so a
   * commissioner cannot erase a team from the final standings once the champion is in. */
  /* Found 2026-12-17: removing a team a real person had joined failed on the database's
   * "a manager has a team" check. They now leave with it, as in a Weekly league. */
  it("removes a joined team before the season, and its manager with it", async () => {
    const lg = await makeSeason();
    const joiner = await makeAccount(fresh());
    expect((await ops.redeemInvite(db, { code: lg.code, accountToken: joiner.token, teamName: "Second Thoughts" })).status).toBe(200);
    const theirs = (await ops.whoami(db, { leagueId: lg.id, token: joiner.token })).body.teamId;
    const r = await ops.removeTeam(db, { leagueId: lg.id, token: lg.boss.token, teamId: theirs });
    expect(r.status).toBe(200);
    expect(r.body.view.teams.map((t) => t.name)).not.toContain("Second Thoughts");
    expect((await ops.whoami(db, { leagueId: lg.id, token: joiner.token })).status).not.toBe(200);
    await cleanup();
  });

  it("lets the commissioner add and remove teams before the season, never after the first deal", async () => {
    const lg = await makeSeason();
    const added = await ops.addTeam(db, { leagueId: lg.id, token: lg.boss.token, name: "Preseason Pick" });
    expect(added.status).toBe(200);
    const pick = added.body.view.teams.find((t) => t.name === "Preseason Pick");
    expect((await ops.removeTeam(db, { leagueId: lg.id, token: lg.boss.token, teamId: pick.id })).status).toBe(200);
    const again = (await ops.addTeam(db, { leagueId: lg.id, token: lg.boss.token, name: "Second Pick" })).body.view
      .teams.find((t) => t.name === "Second Pick");

    const { data: season } = await db.from("seasons").select("id").eq("league_id", lg.id).single();
    await db.from("periods").update({ phase: "dealt" }).eq("season_id", season.id);
    const add = await ops.addTeam(db, { leagueId: lg.id, token: lg.boss.token, name: "Mid-Season" });
    expect(add.status).toBe(409);
    expect(add.body.error).toMatch(/locked in/);
    expect((await ops.removeTeam(db, { leagueId: lg.id, token: lg.boss.token, teamId: again.id })).status).toBe(409);
    expect((await lg.view()).teams.map((t) => t.name)).toEqual(expect.arrayContaining(["Second Pick"]));

    // The champion crowned: still locked, so nobody's season can be erased.
    await db.from("seasons").update({ playoff_completed: true }).eq("id", season.id);
    expect((await ops.removeTeam(db, { leagueId: lg.id, token: lg.boss.token, teamId: again.id })).status).toBe(409);
    expect((await ops.addTeam(db, { leagueId: lg.id, token: lg.boss.token, name: "Offseason" })).status).toBe(409);
    await cleanup();
  });

  it("closes once Week 1 is dealt", async () => {
    const lg = await makeSeason();
    const { data: season } = await db.from("seasons").select("id").eq("league_id", lg.id).single();
    await db.from("periods").update({ phase: "dealt" }).eq("season_id", season.id);
    const late = await makeAccount(fresh());
    const r = await ops.redeemInvite(db, { code: lg.code, accountToken: late.token });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/started/);
    expect((await lg.view()).teams).toHaveLength(1);
    await cleanup();
  });

  /* Stepping down (Scott, 2026-12-17): "if a commissioner wants to leave, they would have
   * to name a co commisioner first, then the new co commissioner would have to invite a
   * new member to take over the old commisioners team. the new commisioner becomses the
   * sole commissioner and the new team taking over the old commissioners team just becomes
   * a member in the league." */
  it("steps a commissioner down: co-commissioner first, then their team handed over", async () => {
    const lg = await makeSeason();
    const theirs = (await lg.view()).teams[0].id;
    const pal = await makeAccount(fresh());
    expect((await ops.redeemInvite(db, { code: lg.code, accountToken: pal.token, teamName: "Pal's Team" })).status).toBe(200);
    const palTeam = (await ops.whoami(db, { leagueId: lg.id, token: pal.token })).body.teamId;
    const { data: season } = await db.from("seasons").select("id").eq("league_id", lg.id).single();
    await db.from("periods").update({ phase: "dealt" }).eq("season_id", season.id);

    // No co-commissioner yet: the commissioner cannot hand his own team over.
    const early = await ops.createInvite(db, { leagueId: lg.id, token: lg.boss.token, teamId: theirs, role: "manager" });
    expect(early.status).toBe(409);
    expect(early.body.error).toMatch(/co-commissioner first/);

    // A manager cannot name one; the commissioner can, and they keep their team.
    expect((await ops.nameCoCommissioner(db, { leagueId: lg.id, token: pal.token, teamId: palTeam })).status).toBe(403);
    const named = await ops.nameCoCommissioner(db, { leagueId: lg.id, token: lg.boss.token, teamId: palTeam });
    expect(named.status).toBe(200);
    expect(named.body.view.activityLog.some((e) => /Pal's Team's manager is now a co-commissioner/.test(e.text))).toBe(true);
    expect((await ops.whoami(db, { leagueId: lg.id, token: pal.token })).body).toMatchObject({ role: "commissioner", teamId: palTeam });
    expect((await ops.nameCoCommissioner(db, { leagueId: lg.id, token: lg.boss.token, teamId: palTeam })).status).toBe(409);

    // Now the co-commissioner hands the old commissioner's team to somebody new.
    const inv = await ops.createInvite(db, { leagueId: lg.id, token: pal.token, teamId: theirs, role: "manager" });
    expect(inv.status).toBe(200);
    const acct = await makeAccount(fresh());
    expect((await ops.redeemInvite(db, { code: inv.body.code, accountToken: acct.token, teamName: "Ignored" })).status).toBe(200);
    expect((await ops.whoami(db, { leagueId: lg.id, token: acct.token })).body).toMatchObject({ role: "manager", teamId: theirs });
    expect((await lg.view()).teams.map((t) => t.name)).toContain("The Commish");
    // The old commissioner is out altogether; the co-commissioner is the only one left.
    expect((await ops.whoami(db, { leagueId: lg.id, token: lg.boss.token })).status).not.toBe(200);
    const { data: comms } = await db.from("league_members").select("user_id").eq("league_id", lg.id).eq("role", "commissioner");
    expect(comms.map((c) => c.user_id)).toEqual([pal.userId]);
    await cleanup();
  });

  /* Scott, 2026-12-17: a league whose commissioner vanished, with no co-commissioner. */
  it("lets a site admin, and only a site admin, make a manager commissioner", async () => {
    const lg = await makeSeason();
    const pal = await makeAccount(fresh());
    await ops.redeemInvite(db, { code: lg.code, accountToken: pal.token });
    const palTeam = (await ops.whoami(db, { leagueId: lg.id, token: pal.token })).body.teamId;
    expect((await ops.adminSetCommissioner(db, { accountToken: lg.boss.token, leagueId: lg.id, teamId: palTeam })).status).toBe(403);
    const r = await ops.adminSetCommissioner(db, { accountToken: await stepAdmin(), leagueId: lg.id, teamId: palTeam });
    expect(r.status).toBe(200);
    expect((await ops.whoami(db, { leagueId: lg.id, token: pal.token })).body).toMatchObject({ role: "commissioner", teamId: palTeam });
    expect(r.body.view.activityLog.some((e) => /A Week to Week admin made .* a commissioner/.test(e.text))).toBe(true);
    await cleanup();
  });

  /* Scott, 2026-12-17: a new manager taking over a team takes it off the old one - who
   * could otherwise still set its lineup and scheme - and the team keeps everything. */
  it("hands the team over: the old manager is out of the league, the team untouched", async () => {
    const lg = await makeSeason();
    const old = await makeAccount(fresh());
    expect((await ops.redeemInvite(db, { code: lg.code, accountToken: old.token, teamName: "Gone Fishing" })).status).toBe(200);
    const oldTeam = (await ops.whoami(db, { leagueId: lg.id, token: old.token })).body.teamId;

    const { data: season } = await db.from("seasons").select("id").eq("league_id", lg.id).single();
    await db.from("periods").update({ phase: "dealt" }).eq("season_id", season.id);

    const inv = await ops.createInvite(db, { leagueId: lg.id, token: lg.boss.token, teamId: oldTeam, role: "manager" });
    expect(inv.status).toBe(200);
    const fresher = await makeAccount(fresh());
    expect((await ops.redeemInvite(db, { code: inv.body.code, accountToken: fresher.token })).status).toBe(200);

    expect((await ops.whoami(db, { leagueId: lg.id, token: fresher.token })).body.teamId).toBe(oldTeam);
    expect((await ops.whoami(db, { leagueId: lg.id, token: old.token })).status).not.toBe(200);
    const after = await lg.view();
    expect(after.teams.map((t) => t.name)).toContain("Gone Fishing");
    expect(after.activityLog.some((e) => /Gone Fishing has a new manager/.test(e.text))).toBe(true);
    await cleanup();
  });

  it("keeps the commissioner on their team through a league save", async () => {
    /* A rename or Add Team writes the whole league. If it ever re-made the team rows,
     * league_members.team_id would be set null and My Team would quietly vanish. */
    const lg = await makeSeason();
    const before = await ops.whoami(db, { leagueId: lg.id, token: lg.boss.token });
    expect((await ops.addTeam(db, { leagueId: lg.id, token: lg.boss.token, name: "A Second Team" })).status).toBe(200);
    const after = await ops.whoami(db, { leagueId: lg.id, token: lg.boss.token });
    expect(after.body.teamId).toBe(before.body.teamId);
    await cleanup();
  });
});

/* Deleting a league, OQ-18.
 *
 * The property that matters is not that the row goes - it is that NOTHING is left
 * behind. Every league-scoped table cascades from `leagues`, which is a schema promise
 * rather than code, and a table added later without `on delete cascade` would break it
 * silently: the league would vanish from the app while its rows sat in the database
 * forever. So this counts the rows rather than trusting the statement.
 *
 * Each test works on a league of its own. Deleting the DEMO league behaves identically,
 * and would leave every later block in this file pointed at an id that no longer exists.
 */
gate()("deleting a league", () => {
  beforeEach(() => resetDemo());

  /* The creator's ACCOUNT token is also its commissioner session - a role is a
   * league_members row, and createLeague writes one. */
  const aLeague = async (email, name) => {
    const { token } = await accountFor(email);
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: token, name, year: 2035 });
    expect(r.status).toBe(200);
    return { token, id: r.body.leagueId, name };
  };

  const countIn = async (table, id) => {
    const { count } = await db.from(table).select("*", { count: "exact", head: true }).eq("league_id", id);
    return count;
  };

  it("removes the league and everything that hung off it", async () => {
    const lg = await aLeague("deleter@example.test", "Doomed League");
    /* The join link - it names no team. */
    await ops.createInvite(db, { leagueId: lg.id, token: lg.token, role: "manager" });

    expect(await countIn("players", lg.id)).toBeGreaterThan(100);
    expect(await countIn("league_members", lg.id)).toBe(1);
    expect(await countIn("invites", lg.id)).toBe(1);

    const r = await ops.deleteLeague(db, { leagueId: lg.id, token: lg.token, confirmName: "Doomed League" });
    expect(r.status).toBe(200);

    const { data: gone } = await db.from("leagues").select("id").eq("id", lg.id).maybeSingle();
    expect(gone).toBeNull();
    for (const table of ["players", "league_members", "invites", "seasons", "teams"]) {
      expect(await countIn(table, lg.id)).toBe(0);
    }
    // And it is off the creator's own list, not merely unreachable.
    const mine = await ops.myLeagues(db, { accountToken: lg.token });
    expect(mine.body.leagues.map((l) => l.name)).not.toContain("Doomed League");
  });

  /* These two run against the DEMO league rather than a fresh one, and must: a manager
   * membership needs a team to point at (league_members' own check constraint), and a
   * league this test just created has none. They are refusals, so the demo league is
   * still standing at the end - which is itself the assertion. */
  it("refuses a manager - deleting is the commissioner's", async () => {
    const token = await asManager(T1);
    const r = await ops.deleteLeague(db, {
      leagueId, token, confirmName: "Pigskin Poker (Demo League)",
    });
    expect(r.status).toBe(403);
    expect(r.body.error).toMatch(/commissioner/i);
    const { data } = await db.from("leagues").select("id").eq("id", leagueId).maybeSingle();
    expect(data).toBeTruthy();
  });

  it("refuses a stranger, and anyone with no credential at all", async () => {
    const outsider = await accountFor("outsider@example.test"); // signed in, member of nothing
    const name = "Pigskin Poker (Demo League)";

    expect((await ops.deleteLeague(db, { leagueId, token: null, confirmName: name })).status).toBe(401);
    expect((await ops.deleteLeague(db, { leagueId, token: outsider.token, confirmName: name })).status).toBe(401);
    expect((await ops.deleteLeague(db, { leagueId, token: "f".repeat(64), confirmName: name })).status).toBe(401);

    const { data } = await db.from("leagues").select("id").eq("id", leagueId).maybeSingle();
    expect(data).toBeTruthy();
  });

  it("refuses when the name typed is not this league's, so a wrong id cannot delete a real season", async () => {
    /* The whole point of asking for the name. Every other write here is corrected by
     * writing again; this one is not, so the id is never the only thing aimed at it. */
    const lg = await aLeague("careful@example.test", "The Sunday Boys");

    for (const typed of ["", "   ", "the sunday boy", "Some Other League"]) {
      const r = await ops.deleteLeague(db, { leagueId: lg.id, token: lg.token, confirmName: typed });
      expect(r.status).toBe(400);
    }
    const { data } = await db.from("leagues").select("id").eq("id", lg.id).maybeSingle();
    expect(data).toBeTruthy();

    // Case and stray spaces are transcription, not intent - those are accepted.
    const ok = await ops.deleteLeague(db, { leagueId: lg.id, token: lg.token, confirmName: "  the sunday BOYS " });
    expect(ok.status).toBe(200);
  });
});

gate()("invites and redemption", () => {
  beforeEach(() => resetDemo());

  const issue = async (over = {}) => {
    const token = await asCommissioner();
    return ops.createInvite(db, { leagueId, token, teamId: T1, role: "manager", ...over });
  };

  it("issues a code, and that code lets an account join as the invited team", async () => {
    const made = await issue();
    expect(made.status).toBe(200);
    expect(typeof made.body.code).toBe("string");

    const { token: jwt, userId } = await makeAccount("invitee@example.test");
    const r = await ops.redeemInvite(db, { code: made.body.code, accountToken: jwt });
    expect(r.status).toBe(200);
    expect(r.body.alreadyMember).toBe(false);

    const { data: member } = await db
      .from("league_members").select("role, team_id").eq("user_id", userId).single();
    expect(member.role).toBe("manager");
    const { data: team } = await db
      .from("teams").select("id").eq("legacy_id", T1).eq("league_id", leagueId).single();
    expect(member.team_id).toBe(team.id);
  });

  it("and the redeemed membership actually authorizes that team", async () => {
    // The point of the whole exercise: a redeemed invite is indistinguishable from a
    // membership minted any other way.
    const made = await issue();
    const { token: jwt } = await makeAccount("player@example.test");
    await ops.redeemInvite(db, { code: made.body.code, accountToken: jwt });

    const own = await ops.swapLineupSlot(db, { leagueId, token: jwt, teamId: T1, slot: "QB", benchIndex: 0 });
    expect(own.status).not.toBe(401);
    expect(own.status).not.toBe(403);
    const other = await ops.swapLineupSlot(db, { leagueId, token: jwt, teamId: T2, slot: "QB", benchIndex: 0 });
    expect(other.status).toBe(403);
  });

  it("requires a signed-in account - the code alone is not a login", async () => {
    /* THE INVERSION, asserted. A join code IS a session; an invite is only permission to
     * become a member, and a member is a person. */
    const made = await issue();
    const r = await ops.redeemInvite(db, { code: made.body.code, accountToken: null });
    expect(r.status).toBe(401);
  });

  it("is idempotent - redeeming twice does not make a second membership or burn a use", async () => {
    const made = await issue({ maxUses: 5 });
    const { token: jwt, userId } = await makeAccount("twice@example.test");
    await ops.redeemInvite(db, { code: made.body.code, accountToken: jwt });
    const again = await ops.redeemInvite(db, { code: made.body.code, accountToken: jwt });
    expect(again.status).toBe(200);
    expect(again.body.alreadyMember).toBe(true);

    const { data: rows } = await db.from("league_members").select("id").eq("user_id", userId);
    expect(rows).toHaveLength(1);
    // "Did that work?" is the most natural reason to press it again; it must not cost a use.
    const { data: invite } = await db.from("invites").select("uses").eq("code_ref", made.body.code.split("-")[0]).single();
    expect(invite.uses).toBe(1);
  });

  /* The join link is multi-use - one code in a group chat ("joining a season with the
   * invite link" redeems one eleven times). An invite that NAMES a team is a hand-over
   * since 2026-12-17, so it is for one person: a second use would take the team straight
   * back off the first. */
  it("is single-use when it hands over a team", async () => {
    const made = await issue();
    const { token: first } = await makeAccount("chat-a@example.test");
    expect((await ops.redeemInvite(db, { code: made.body.code, accountToken: first })).status).toBe(200);
    const { token: second } = await makeAccount("chat-b@example.test");
    expect((await ops.redeemInvite(db, { code: made.body.code, accountToken: second })).status).toBe(410);
    const { data } = await db
      .from("league_members").select("id").eq("league_id", leagueId).eq("role", "manager");
    expect(data.length).toBe(1);
  });

  it("will not invite a commissioner from outside - one is named from inside", async () => {
    const token = await asCommissioner();
    const r = await ops.createInvite(db, { leagueId, token, role: "commissioner" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/named from inside/);
  });

  it("honours max_uses, and says so distinctly from a wrong code", async () => {
    const made = await issue({ maxUses: 1 });
    const { token: first } = await makeAccount("first@example.test");
    expect((await ops.redeemInvite(db, { code: made.body.code, accountToken: first })).status).toBe(200);

    const { token: second } = await makeAccount("second@example.test");
    const r = await ops.redeemInvite(db, { code: made.body.code, accountToken: second });
    // 410, not 401: "used up" is something the person can act on - ask for another -
    // while a 401 would send them hunting for a typo that is not there.
    expect(r.status).toBe(410);
    expect(r.body.error).toMatch(/used/i);
  });

  it("honours expiry", async () => {
    const made = await issue({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    const { token } = await makeAccount("late@example.test");
    const r = await ops.redeemInvite(db, { code: made.body.code, accountToken: token });
    expect(r.status).toBe(410);
    expect(r.body.error).toMatch(/expired/i);
  });

  it("honours revocation, and revoking does NOT sign out anyone who already joined", async () => {
    const made = await issue();
    const { token: early } = await makeAccount("early@example.test");
    await ops.redeemInvite(db, { code: made.body.code, accountToken: early });

    const comm = await asCommissioner();
    const list = await ops.listInvites(db, { leagueId, token: comm });
    const rev = await ops.revokeInvite(db, { leagueId, token: comm, inviteId: list.body.invites[0].id });
    expect(rev.status).toBe(200);

    const { token: late } = await makeAccount("toolate@example.test");
    expect((await ops.redeemInvite(db, { code: made.body.code, accountToken: late })).status).toBe(410);

    /* The payoff of the whole design: an invite authorizes a join, it does not sustain
     * access. Revoking one is not a lockout, which is exactly what rotating a join code
     * always was. */
    const still = await ops.swapLineupSlot(db, { leagueId, token: early, teamId: T1, slot: "QB", benchIndex: 0 });
    expect(still.status).not.toBe(401);
  });

  it("gives the same answer for a wrong reference and a wrong secret", async () => {
    /* Otherwise the public half becomes an oracle: "invalid reference" vs "wrong secret"
     * would let someone enumerate which invites are live. */
    const made = await issue();
    const [ref] = made.body.code.split("-");
    const wrongSecret = await ops.redeemInvite(db, {
      code: ref + "-ZZZZZZZZZZ", accountToken: (await makeAccount("o1@example.test")).token,
    });
    const wrongRef = await ops.redeemInvite(db, {
      code: "ZZZZZZ-ZZZZZZZZZZ", accountToken: (await makeAccount("o2@example.test")).token,
    });
    expect(wrongSecret.status).toBe(wrongRef.status);
    expect(wrongSecret.body.error).toBe(wrongRef.body.error);
  });

  it("is commissioner-only to issue, and never reads a code back", async () => {
    const mgr = await asManager(T1);
    expect((await ops.createInvite(db, { leagueId, token: mgr, teamId: T1 })).status).toBe(403);

    const comm = await asCommissioner();
    await ops.createInvite(db, { leagueId, token: comm, teamId: T1 });
    const list = await ops.listInvites(db, { leagueId, token: comm });
    // The list shows the public reference so two invites can be told apart. Never a code.
    const body = JSON.stringify(list.body);
    expect(list.body.invites[0].ref).toHaveLength(6);
    expect(body).not.toMatch(/code_hash|scrypt/);
  });
});

gate()("membership and commissioner transfer", () => {
  beforeEach(() => resetDemo());

  /* A commissioner is written straight in: there are no commissioner invites since
   * 2026-12-17 (Scott) - a co-commissioner is named from inside the league. */
  const joinAs = async (email, role = "manager", teamLegacy = T1) => {
    const comm = await asCommissioner();
    const acct = await makeAccount(email);
    if (role === "commissioner") {
      await db.from("league_members").insert({ league_id: leagueId, user_id: acct.userId, role: "commissioner", team_id: null });
      return acct;
    }
    const made = await ops.createInvite(db, { leagueId, token: comm, teamId: teamLegacy, role });
    await ops.redeemInvite(db, { code: made.body.code, accountToken: acct.token });
    return acct;
  };

  it("can promote a manager to commissioner - a second one, not a replacement", async () => {
    const boss = await joinAs("boss@example.test", "commissioner");
    const hand = await joinAs("hand@example.test", "manager");

    const r = await ops.setMemberRole(db, {
      leagueId, token: boss.token, userId: hand.userId, role: "commissioner",
    });
    expect(r.status).toBe(200);

    const { data } = await db
      .from("league_members").select("role").eq("league_id", leagueId).eq("role", "commissioner");
    expect(data.length).toBeGreaterThanOrEqual(2);
  });

  it("REFUSES to demote or remove the last commissioner", async () => {
    /* A league with no commissioner cannot deal a week, add a team, or issue an invite.
     * No screen in the app could repair it, so the guard makes it impossible rather than
     * merely discouraged - transfer is promote-then-demote, in that order. */
    const only = await joinAs("solo@example.test", "commissioner");
    /* joinAs leaves the demo commissioner in too. Remove them, or "the last
       commissioner" is not what is being tested. */
    await db.from("league_members").delete()
      .eq("league_id", leagueId).eq("role", "commissioner").neq("user_id", only.userId);

    const demote = await ops.setMemberRole(db, {
      leagueId, token: only.token, userId: only.userId, role: "manager",
    });
    expect(demote.status).toBe(409);
    expect(demote.body.error).toMatch(/only commissioner/i);

    const remove = await ops.setMemberRole(db, {
      leagueId, token: only.token, userId: only.userId, role: "remove",
    });
    expect(remove.status).toBe(409);
  });

  it("allows a full transfer once there are two", async () => {
    const outgoing = await joinAs("outgoing@example.test", "commissioner");
    const incoming = await joinAs("incoming@example.test", "manager");

    await ops.setMemberRole(db, { leagueId, token: outgoing.token, userId: incoming.userId, role: "commissioner" });
    const stepDown = await ops.setMemberRole(db, {
      leagueId, token: outgoing.token, userId: outgoing.userId, role: "manager",
    });
    // The outgoing commissioner has no team, so stepping down needs one first - which is
    // a real answer, not a refusal to transfer.
    expect([200, 400]).toContain(stepDown.status);

    const { data } = await db
      .from("league_members").select("role").eq("league_id", leagueId).eq("user_id", incoming.userId).single();
    expect(data.role).toBe("commissioner");
  });

  it("is commissioner-only, so a manager cannot promote themselves", async () => {
    await joinAs("realboss@example.test", "commissioner");
    const sneaky = await joinAs("sneaky@example.test", "manager");
    const r = await ops.setMemberRole(db, {
      leagueId, token: sneaky.token, userId: sneaky.userId, role: "commissioner",
    });
    expect(r.status).toBe(403);
  });

  it("lets a commissioner change league visibility", async () => {
    const comm = await asCommissioner();
    expect((await ops.setLeagueVisibility(db, { leagueId, token: comm, visibility: "members" })).status).toBe(200);
    const { data } = await db.from("leagues").select("visibility").eq("id", leagueId).single();
    expect(data.visibility).toBe("members");

    const mgr = await asManager(T1);
    expect((await ops.setLeagueVisibility(db, { leagueId, token: mgr, visibility: "public" })).status).toBe(403);
  });
});

/* The pool refresh, against real Postgres.
 *
 * The plan itself is covered without a database in tests/pool.test.js. What can only be
 * checked here is how it REACHES the database: the outcome was always correct, it just
 * used one request per changed player, which is invisible locally and a few hundred
 * sequential round trips from a Netlify function on a 10-second timeout. So this asserts
 * the writes are batched AND that batching them changed none of the rules.
 */
gate()("the pool refresh writes in batches", () => {
  beforeEach(() => resetDemo());

  const AT = "2026-08-29T12:00:00Z";

  /* A feed built from the league's OWN players, so nearly every row matches and needs a
   * write - which is exactly the first-live-refresh case that provoked this. */
  const feedOf = (rows) => ({
    fetchDepthChart: async () => ({
      snapshotAt: AT,
      players: rows.map((p, i) => ({
        name: p.name,
        position: p.position,
        team: p.nfl_team,
        depthRank: 1,
        externalIds: { gsis: "g" + i },
      })),
    }),
    fetchHeadCoaches: async () => ({ season: 2026, coaches: new Map() }),
    buildPool: ({ depthPlayers }) => ({ players: depthPlayers, gaps: [] }),
  });

  /* Counts what actually reaches PostgREST. The old loop issued one request per row;
   * nothing about the resulting rows could tell you that, which is why it survived. */
  const counting = (client) => {
    const calls = [];
    return { calls, auth: client.auth, from: (t) => (calls.push(t), client.from(t)) };
  };

  async function poolFixture() {
    const { data: season } = await db
      .from("seasons").select("id").eq("league_id", leagueId).single();
    // The refresh is pre-deal only; the demo league sits in week 2 stats.
    await db.from("periods").update({ phase: "pre-deal" })
      .eq("season_id", season.id).eq("number", 2);
    const { data: players } = await db
      .from("players").select("*").eq("league_id", leagueId).order("legacy_id");
    return players;
  }

  it("refreshes the whole pool in a handful of requests, not one per player", async () => {
    const token = await asCommissioner();
    const players = await poolFixture();
    const claimed = players.slice(0, 100); // the rest are no longer starters

    const wrapped = counting(db);
    const r = await refreshPool(wrapped, leagueId, { feed: feedOf(claimed) });
    expect(r.status).toBe(200);

    const playerWrites = wrapped.calls.filter((t) => t === "players").length;
    // Two reads and a couple of upserts. The old loop made well over two hundred.
    expect(playerWrites).toBeLessThan(10);

    /* Everything the feed did not claim is retired, except the rows the seed plants to
     * be protected: one the commissioner added himself, one whose status he set, one the
     * feed had already retired. See the fixture suite below for what each of them means.
     *
     * HEAD COACHES JOINED THAT LIST on 2026-09-04 (OQ-4d). The refresh does not touch a
     * Coach row whatever its source, so the unclaimed coaches here are not retired
     * either - which is most of the difference this assertion used to count. */
    const protectedRows = players.filter(
      (p) => !claimed.includes(p) &&
        (p.position === "Coach" ||
          p.source === "manual" || p.status_source === "manual" || p.feed_status === "OUT")
    ).length;
    expect(r.body.report.retired).toBe(players.length - claimed.length - protectedRows);
    expect(r.body.report.retired).toBeGreaterThan(100); // it really did do the work
  });

  it("still leaves the commissioner's decisions alone when it batches them", async () => {
    const token = await asCommissioner();
    const players = await poolFixture();
    const sidelined = players[0];
    const hisOwn = players[1];
    await db.from("players")
      .update({ status: "IR", status_source: "manual" }).eq("id", sidelined.id);
    await db.from("players").update({ source: "manual" }).eq("id", hisOwn.id);

    const claimed = players.slice(0, 100);
    const r = await refreshPool(db, leagueId, { feed: feedOf(claimed) });
    expect(r.status).toBe(200);

    const { data: after } = await db.from("players").select("*").eq("league_id", leagueId);
    const byId = new Map(after.map((p) => [p.id, p]));

    // A status he set by hand: untouched, and the disagreement reported instead.
    expect(byId.get(sidelined.id).status).toBe("IR");
    expect(byId.get(sidelined.id).status_source).toBe("manual");
    // A player he added himself: not restyled at all.
    expect(byId.get(hisOwn.id).source).toBe("manual");
    expect(byId.get(hisOwn.id).depth_rank).toBe(null);

    // An ordinary seeded row: corrected, with its provider id attached.
    const corrected = byId.get(players[5].id);
    expect(corrected.source).toBe("feed");
    expect(corrected.external_ids.gsis).toBeTruthy();
    expect(corrected.version).toBe(players[5].version); // a refresh is not an edit

    // One the feed did not claim: retired, never deleted.
    const gone = byId.get(players[150].id);
    expect(gone.status).toBe("OUT");
    expect(gone.status_source).toBe("feed");
    expect(gone.id).toBeTruthy();
  });
});

/* The refresh against the RECORDED feed - the whole point of the fixture.
 *
 * Every assertion here was previously impossible to make: the live feed retires whoever
 * the depth chart moved this morning, so the numbers changed daily and the interesting
 * rows only existed if somebody had hand-edited them first. The seed now plants three
 * provenance cases against the same recording (scripts/generate-seed.mjs), so this is
 * the same run on every machine.
 */
gate()("the pool refresh, against the recorded fixture", () => {
  beforeEach(() => resetDemo());

  let feed;
  beforeEach(async () => {
    feed = await import("../server/feed/fixture.js");
  });

  const preDeal = async () => {
    const { data: season } = await db
      .from("seasons").select("id").eq("league_id", leagueId).single();
    await db.from("periods").update({ phase: "pre-deal" })
      .eq("season_id", season.id).eq("number", 2);
  };

  const players = async () => {
    const { data } = await db.from("players").select("*").eq("league_id", leagueId);
    return data;
  };

  it("plants the three provenance cases the screens exist to show", async () => {
    const rows = await players();
    expect(rows.filter((p) => p.status_source === "manual")).toHaveLength(1);
    expect(rows.filter((p) => p.source === "manual")).toHaveLength(1);
    expect(rows.filter((p) => p.feed_status === "OUT")).toHaveLength(1);

    // League week is not NFL week, but in the demo league they coincide.
    const { data: periods } = await db.from("periods").select("number, nfl_week, type");
    for (const p of periods.filter((x) => x.type === "week")) expect(p.nfl_week).toBe(p.number);
  });

  it("corrects the pool, and reports the same thing twice running", async () => {
    const token = await asCommissioner();
    await preDeal();

    const first = await refreshPool(db, leagueId, { feed });
    expect(first.status).toBe(200);
    const r1 = first.body.report;
    expect(r1.gaps).toEqual([]);
    expect(r1.added.length).toBeGreaterThan(0);   // starters the 2025 pool never had
    expect(r1.retired).toBeGreaterThan(0);        // and players who are not starters now

    /* Idempotent: everything the feed wanted is now in place, so a second press adds
     * nothing and retires nothing. Against the live feed this could only ever be
     * "probably". */
    const second = await refreshPool(db, leagueId, { feed });
    expect(second.status).toBe(200);
    expect(second.body.report.added).toEqual([]);
    expect(second.body.report.retired).toBe(0);
  });

  it("leaves both of the commissioner's decisions alone, and says why", async () => {
    const before = await players();
    const sidelined = before.find((p) => p.status_source === "manual");
    const hisOwn = before.find((p) => p.source === "manual");
    const token = await asCommissioner();
    await preDeal();

    const r = await refreshPool(db, leagueId, { feed });
    const untouched = r.body.report.untouched.map((u) => u.name);
    expect(untouched).toContain(sidelined.name);
    expect(untouched).toContain(hisOwn.name);

    const after = await players();
    const stillOut = after.find((p) => p.id === sidelined.id);
    expect(stillOut.status).toBe("OUT");
    expect(stillOut.status_source).toBe("manual");
    // The feed's opinion is recorded BESIDE his, which is what the disagreement shows.
    expect(stillOut.feed_status).toBe("Active");

    const untouchedRow = after.find((p) => p.id === hisOwn.id);
    expect(untouchedRow.source).toBe("manual");
    expect(untouchedRow.depth_rank).toBe(null);
  });

  it("does not retire a player the feed already retired", async () => {
    const alreadyOut = (await players()).find((p) => p.feed_status === "OUT");
    const token = await asCommissioner();
    await preDeal();

    const r = await refreshPool(db, leagueId, { feed });
    expect(r.body.report.untouched.map((u) => u.name)).not.toContain(alreadyOut.name);

    const after = (await players()).find((p) => p.id === alreadyOut.id);
    expect(after.status).toBe("OUT");
    expect(after.feed_updated_at).toBe(alreadyOut.feed_updated_at); // not rewritten
  });
});

/* ------------------------------------------------------------------------ *
 * The deal refreshes the pool first.
 *
 * Scott, 2026-09-06: "when a deal is dealt, i want the rosters to be live each time."
 * The refresh runs BEFORE the lifecycle rather than inside it, because persistBlob
 * rewrites the whole players table from a blob built before the refresh - so a refresh
 * inside the callback would be silently reverted. That is what the first test here
 * actually guards: not that the refresh was called, but that the deal DEALT FROM IT.
 * ------------------------------------------------------------------------ */
gate()("the deal refreshes the pool first", () => {
  beforeEach(() => resetDemo());

  const preDeal = async () => {
    const { data: season } = await db
      .from("seasons").select("id").eq("league_id", leagueId).single();
    await db.from("periods").update({ phase: "pre-deal" })
      .eq("season_id", season.id).eq("number", 2);
  };

  const dealLogText = (view) =>
    view.activityLog.filter((a) => a.type === "deal").slice(-1)[0].text;

  it("survives the blob write - a player the feed retired is not dealt", async () => {
    const token = await asCommissioner();
    await preDeal();

    const { data: before } = await db
      .from("players").select("*").eq("league_id", leagueId).order("legacy_id");
    /* A feed that claims everything EXCEPT five ordinary players. Those five are the
     * only ones it retires, so the pool stays deep enough to deal a full 12 to every
     * team - and those five must not appear on any roster. Retiring most of the pool
     * would just make the deal fail for want of players, which proves nothing. */
    const droppable = before.filter(
      (pl) => pl.position !== "Coach" && pl.source !== "manual" && pl.status_source !== "manual"
    );
    const dropped = droppable.slice(-5);
    const droppedIds = new Set(dropped.map((pl) => pl.id));
    const claimed = before.filter((pl) => !droppedIds.has(pl.id));
    expect(dropped).toHaveLength(5);
    const feed = {
      fetchDepthChart: async () => ({
        snapshotAt: "2026-09-06T12:00:00Z",
        players: claimed.map((pl, i) => ({
          name: pl.name, position: pl.position, team: pl.nfl_team,
          depthRank: 1, externalIds: { gsis: "deal" + i },
        })),
      }),
      buildPool: ({ depthPlayers }) => ({ players: depthPlayers, gaps: [] }),
    };

    const r = await deal(leagueId, { feed });
    expect(r.status).toBe(200);

    const { data: after } = await db.from("players").select("*").eq("league_id", leagueId);
    const byId = new Map(after.map((pl) => [pl.id, pl]));
    for (const pl of dropped) expect(byId.get(pl.id).status).toBe("OUT");

    /* THE ASSERTION THAT MATTERS. If the refresh ran inside the lifecycle, persistBlob
     * would have put these statuses back to Active from a blob built before the refresh,
     * and they would be dealable again - retired, then silently un-retired. */
    const retiredIds = new Set(dropped.map((pl) => pl.legacy_id));
    const dealtIds = [];
    for (const t of r.body.view.teams) {
      if (!t.roster) continue;
      dealtIds.push(...Object.values(t.roster.starters).filter(Boolean));
      dealtIds.push(...t.roster.bench.filter(Boolean));
    }
    expect(dealtIds.length).toBeGreaterThan(0);
    expect(dealtIds.filter((id) => retiredIds.has(id))).toEqual([]);
  });

  it("says what the refresh did, so the pool never changes invisibly", async () => {
    const token = await asCommissioner();
    await preDeal();
    const feed = await import("../server/feed/fixture.js");

    const r = await deal(leagueId, { feed });
    expect(r.status).toBe(200);
    expect(dealLogText(r.body.view)).toMatch(/Pool refreshed first/);
  });

  it("deals anyway when the feed is down, and says so", async () => {
    const token = await asCommissioner();
    await preDeal();
    const feed = {
      fetchDepthChart: async () => { throw new Error("nflverse is having a bad morning"); },
      buildPool: () => ({ players: [], gaps: [] }),
    };

    const r = await deal(leagueId, { feed });
    /* The week starts. A feed outage must never be able to stop it - that is the whole
     * reason the refresh is allowed to fail on its own. */
    expect(r.status).toBe(200);
    expect(r.body.view.currentPeriod.phase).toBe("dealt");
    expect(r.body.view.teams.every((t) => t.roster !== null)).toBe(true);
    expect(dealLogText(r.body.view)).toMatch(/Pool NOT refreshed/);
    expect(dealLogText(r.body.view)).toMatch(/bad morning/);
  });

  /* No commissioner's Deal since 2026-12-10 (OQ-41): the clock deals, or a site admin
   * from Tools. A commissioner or a manager is refused before the pool is touched. */
  it("deals for nobody but a site admin, and touches nothing when it refuses", async () => {
    await preDeal();
    expect(ops.dealPeriod).toBeUndefined();
    expect(ops.processSchemes).toBeUndefined();
    const feed = await import("../server/feed/fixture.js");
    for (const accountToken of [await asCommissioner(), await asManager(T1), undefined]) {
      const r = await ops.adminStep(db, { accountToken, leagueId, step: "deal", feed });
      expect(r.status).toBe(403);
      const proc = await ops.adminStep(db, { accountToken, leagueId, step: "processSchemes" });
      expect(proc.status).toBe(403);
    }

    const { data: periods } = await db.from("periods").select("phase, number, type");
    expect(periods.find((x) => x.number === 2 && x.type === "week").phase).toBe("pre-deal");
  });

  /* OQ-25, Scott 2026-09-08: nobody whose NFL team has no game is dealt.
   *
   * THIS IS THE TEST FOR THE ORDERING, not for the rule - the rule itself is unit-tested in
   * tests/availability.test.js. The week's kickoffs used to be read in `afterPersist`, AFTER
   * the deal, which was harmless while they were only for the lineup lock. Left there, the
   * deal would have filtered against LAST week's schedule and this rule would silently never
   * have fired on the first deal of a new week - which is every deal. Nothing in the engine
   * could catch that; only this can. */
  it("does not deal a player whose NFL team is on a bye", async () => {
    const token = await asCommissioner();
    await preDeal();
    const feed = await import("../server/feed/fixture.js");

    /* NFL week 11 is the fixture's thinnest: 13 games, so six teams are sitting out. The
     * demo league's own week 2 is a full 16-game week and would prove nothing. */
    const { data: season } = await db
      .from("seasons").select("id, year").eq("league_id", leagueId).single();
    await db.from("periods").update({ nfl_week: 11 })
      .eq("season_id", season.id).eq("number", 2);

    const { kickoffs } = await feed.fetchKickoffs({ season: season.year, week: 11 });
    const playing = new Set(Object.keys(kickoffs));
    expect(playing.size).toBe(26);

    const r = await deal(leagueId, { feed });
    expect(r.status).toBe(200);

    const byId = new Map(r.body.view.playerPool.map((p) => [p.id, p]));
    const dealt = [];
    for (const t of r.body.view.teams) {
      if (!t.roster) continue;
      dealt.push(...Object.values(t.roster.starters).filter(Boolean));
      dealt.push(...t.roster.bench.filter(Boolean));
    }
    expect(dealt.length).toBe(r.body.view.teams.length * 12);

    const satOut = dealt.map((id) => byId.get(id)).filter((p) => p && !playing.has(p.team));
    expect(satOut.map((p) => p.name + " (" + p.team + ")")).toEqual([]);

    /* And the times the deal filtered against are the ones it stored - one reading, not two,
     * so a roster and the lock that freezes it cannot disagree about a flexed game. */
    const { data: period } = await db
      .from("periods").select("kickoffs").eq("season_id", season.id).eq("number", 2).single();
    expect(Object.keys(period.kickoffs)).toHaveLength(26);
  });
});

/* ------------------------------------------------------------------------ *
 * Stage 3: which NFL week a league period plays.
 *
 * League week is not NFL week, and until now nothing in the app wrote the mapping -
 * only the demo seed did, which is why a stats pull had no week to ask the feed for.
 * The rule itself is unit-tested in tests/schedule.test.js; what is asserted here is
 * that the column is actually written, and - the part worth having - that the ordinary
 * blob path does not wipe it.
 * ------------------------------------------------------------------------ */
gate()("the NFL week mapping", () => {
  beforeEach(() => resetDemo());

  const periods = async () => {
    const { data } = await db
      .from("periods").select("id, type, number, nfl_week").order("number");
    return data;
  };
  const current = async () => (await periods()).find((p) => p.number === 2 && p.type === "week");

  it("gives a period created by finalize its NFL week", async () => {
    /* Week 3 does not exist until finalize creates it, and decompose does not carry
     * the column on purpose (server/schedule.js). Without the afterPersist hook the row
     * would be born null and stay null forever. */
    const token = await asCommissioner();
    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);

    const week3 = (await periods()).find((p) => p.number === 3 && p.type === "week");
    expect(week3.nfl_week).toBe(3);
    expect(fin.body.view._meta.nflWeek).toBe(3);
  });

  it("carries a correction forward into every week after it", async () => {
    /* The reason the default counts from the existing mapping rather than from the
     * league's week number: correct it once and the rest of the season follows. */
    const token = await asCommissioner();
    const set = await setNflWeek(leagueId, 7);
    expect(set.status).toBe(200);
    expect(set.body.view._meta.nflWeek).toBe(7);

    await finalize(leagueId);
    const week3 = (await periods()).find((p) => p.number === 3 && p.type === "week");
    expect(week3.nfl_week).toBe(8);
  });

  it("SURVIVES AN ORDINARY BLOB WRITE", async () => {
    /* THE REGRESSION THIS BLOCK EXISTS FOR.
     *
     * Every lifecycle step rewrites the period row through decompose, and `external_ids`
     * was silently cleared for weeks by exactly that path (docs/PHASE-4-HANDOFF.md).
     * nfl_week is kept out of decompose so the column is never in the upsert's SET list
     * - but "never" is a claim, and this is what checks it against a real PostgREST
     * rather than against a reading of the code. */
    const token = await asCommissioner();
    const before = (await current()).nfl_week;
    expect(before).toBe(2);

    await finalize(leagueId);   // rewrites week 2 as historical
    await deal(leagueId, { refresh: false }); // rewrites the new week
    await runSchemes(leagueId);   // and again

    expect((await current()).nfl_week).toBe(before);
    const week3 = (await periods()).find((p) => p.number === 3 && p.type === "week");
    expect(week3.nfl_week).toBe(3);
  });

  /* A site admin's since 2026-12-11 (OQ-41, #8c): no commissioner or manager sets it. */
  it("lets a site admin unmap a week, and nobody else touch it at all", async () => {
    expect(ops.setNflWeek).toBeUndefined();
    const cleared = await setNflWeek(leagueId, null);
    expect(cleared.status).toBe(200);
    expect(cleared.body.view._meta.nflWeek).toBe(null);
    expect((await current()).nfl_week).toBe(null);
    expect(cleared.body.view.activityLog.some((e) => e.text === "A Week to Week admin set Week 2 to no NFL week (it was NFL week 2).")).toBe(true);

    for (const accountToken of [await asCommissioner(), await asManager(T1), undefined]) {
      expect((await ops.adminSetNflWeek(db, { accountToken, leagueId, nflWeek: 4 })).status).toBe(403);
    }
    expect((await current()).nfl_week).toBe(null);
  });

  it("refuses a week the column would refuse, with a message a person can act on", async () => {
    /* Better here than as a check-constraint violation from Postgres, which arrives as
     * unreadable SQL on the commissioner's screen. */
    const token = await asCommissioner();
    for (const bad of [0, 24, 2.5, "soon"]) {
      const r = await setNflWeek(leagueId, bad);
      expect(r.status).toBe(400);
      expect(r.body.error).toMatch(/1 to 23/);
    }
    expect((await current()).nfl_week).toBe(2);
  });

  it("maps a brand new league's first week at creation", async () => {
    const { token: jwt } = await makeAccount("kickoff@example.test");
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: jwt, name: "Kickoff League", year: 2033 });
    expect(r.status).toBe(200);

    const { data: season } = await db
      .from("seasons").select("id").eq("league_id", r.body.leagueId).single();
    const { data: made } = await db
      .from("periods").select("number, nfl_week").eq("season_id", season.id);
    // Opening weekend is the only thing a blank league can assume, and it is correctable.
    expect(made).toHaveLength(1);
    expect(made[0]).toEqual({ number: 1, nfl_week: 1 });

    await db.from("leagues").delete().eq("name", "Kickoff League");
  });
});

/* The lineup lock, against real Postgres.
 *
 * The rule itself is unit-tested without a database (tests/lineupLock.test.js). What
 * can only be checked here is that the SERVER refuses the write - the browser greys the
 * row out, but a client that ignores the UI is exactly what a lock is for - and that
 * the two policies are per-league rather than global.
 *
 * The kickoff times are written straight onto the period rather than fetched, so these
 * assertions do not depend on what day the suite is run. The fetching half is covered
 * by the fixture cases at the end.
 */
gate()("the lineup lock", () => {
  beforeEach(() => resetDemo());

  const HOUR = 3600 * 1000;
  const past = () => new Date(Date.now() - HOUR).toISOString();
  const future = () => new Date(Date.now() + HOUR).toISOString();

  const currentPeriod = async () => {
    const { data } = await db
      .from("periods").select("*").eq("type", "week").eq("number", 2).maybeSingle();
    return data;
  };

  /* The demo's current week sits in 'stats', where no lineup may be changed at all.
   * Wind it back to the phase a manager actually swaps in, so what is being tested is
   * the lock rather than the phase guard. */
  const openForSwaps = async (periodId) =>
    db.from("periods").update({ phase: "schemes-processed" }).eq("id", periodId);

  const setKickoffs = async (periodId, kickoffs) =>
    db.from("periods").update({ kickoffs }).eq("id", periodId);

  const setMode = async (mode) => {
    const { data: season } = await db.from("seasons").select("id").eq("league_id", leagueId).single();
    await db.from("seasons").update({ lineup_lock: mode }).eq("id", season.id);
  };

  /** One team's slots for this period, with the NFL team each player belongs to. */
  const rosterOf = async (periodId, teamLegacy) => {
    const { data: team } = await db
      .from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", teamLegacy).single();
    const { data: slots } = await db
      .from("roster_slots").select("*").eq("period_id", periodId).eq("team_id", team.id);
    const { data: players } = await db.from("players").select("id, name, nfl_team, position").eq("league_id", leagueId);
    const byId = new Map(players.map((p) => [p.id, p]));
    return slots.map((r) => ({ ...r, player: byId.get(r.player_id) ?? null }));
  };

  /** A starter and a bench player who may legally swap (OQ-33: the server now checks). */
  const fittingPair = (roster, ok = () => true) => {
    for (const starter of roster.filter((r) => r.area === "starter" && r.player && ok(r))) {
      const bench = roster.find(
        (r) => r.area === "bench" && r.player && ok(r) && slotAcceptsPosition(starter.slot, r.player.position)
      );
      if (bench) return { starter, bench };
    }
    return {};
  };

  /* Scott, 2026-12-10 (OQ-41 d): every league is gametime and no commissioner can change
   * it; a site admin can, from the console's Tools tab, to fix one league. */
  const LOCK_ADMIN = "lock-admin@example.test";
  const asLockAdmin = async () => {
    const acct = await accountFor(LOCK_ADMIN);
    await db.from("site_admins").upsert({ email: LOCK_ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  afterAll(async () => { await db.from("site_admins").delete().eq("email", LOCK_ADMIN); });

  it("defaults every league to gametime, and lets an admin switch one to weekly", async () => {
    const { data: before } = await db.from("seasons").select("lineup_lock").eq("league_id", leagueId).single();
    expect(before.lineup_lock).toBe("gametime");

    const token = await asLockAdmin();
    const r = await ops.adminSetLineupLock(db, { accountToken: token, leagueId, mode: "weekly" });
    expect(r.status).toBe(200);
    expect(r.body.view._meta.lineupLock).toBe("weekly");
    expect(r.body.view.activityLog.some((e) => /admin changed the lineup lock/.test(e.text))).toBe(true);

    const { data: after } = await db.from("seasons").select("lineup_lock").eq("league_id", leagueId).single();
    expect(after.lineup_lock).toBe("weekly");
  });

  it("is no commissioner's to set - only a site admin's", async () => {
    expect(ops.setLineupLock).toBeUndefined();
    for (const accountToken of [await asCommissioner(), await asManager(T1), null]) {
      const refused = await ops.adminSetLineupLock(db, { accountToken, leagueId, mode: "weekly" });
      expect(refused.status).toBe(403);
    }
    const token = await asLockAdmin();
    const nonsense = await ops.adminSetLineupLock(db, { accountToken: token, leagueId, mode: "whenever" });
    expect(nonsense.status).toBe(400);

    const { data } = await db.from("seasons").select("lineup_lock").eq("league_id", leagueId).single();
    expect(data.lineup_lock).toBe("gametime");
  });

  it("gametime: refuses a starter whose game has kicked off", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    const roster = await rosterOf(period.id, T1);
    const qb = roster.find((r) => r.slot === "QB");
    await setKickoffs(period.id, { [qb.player.nfl_team]: past() });

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, { leagueId, token, teamId: T1, slot: "QB", benchIndex: 0 });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("locked");
    expect(r.body.error).toMatch(/game has started/i);

    // Refused means unchanged, not half-applied.
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === "QB").player_id).toBe(qb.player_id);
  });

  it("gametime: still allows a swap between two players who have not played", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    const roster = await rosterOf(period.id, T1);
    const qb = roster.find((r) => r.slot === "QB");
    /* Lock only the quarterback's team, then find a starter and a bench player who are
     * on neither that team nor each other's - the late-window swap the whole policy
     * exists to allow. */
    const kicked = qb.player.nfl_team;
    const { starter: openStarter, bench: openBench } = fittingPair(roster, (r) => r.player.nfl_team !== kicked);
    expect(openStarter && openBench).toBeTruthy();
    await setKickoffs(period.id, { [kicked]: past() });

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, {
      leagueId, token, teamId: T1, slot: openStarter.slot, benchIndex: openBench.bench_index,
    });
    expect(r.status).toBe(200);

    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === openStarter.slot).player_id).toBe(openBench.player_id);
  });

  it("gametime: refuses the BENCH half too - a finished player cannot be promoted", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    const roster = await rosterOf(period.id, T1);
    const starter = roster.find((r) => r.slot === "TE");
    const bench = roster.find(
      (r) => r.area === "bench" && r.player && r.player.nfl_team !== starter.player.nfl_team
    );
    await setKickoffs(period.id, { [bench.player.nfl_team]: past() });

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, {
      leagueId, token, teamId: T1, slot: "TE", benchIndex: bench.bench_index,
    });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain(bench.player.name);
  });

  it("weekly: one kickoff closes every lineup, whoever is playing when", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await setMode("weekly");
    const roster = await rosterOf(period.id, T1);
    const { starter, bench } = fittingPair(roster);
    /* One team's game has started; nobody else's has. Under gametime this swap would be
     * allowed - that is the difference between the two leagues. */
    await setKickoffs(period.id, { "Kansas City Chiefs": past(), "Green Bay Packers": future() });

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, {
      leagueId, token, teamId: T1, slot: starter.slot, benchIndex: bench.bench_index,
    });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/first kickoff/i);
  });

  it("weekly: leaves the week open right up to that kickoff", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await setMode("weekly");
    const roster = await rosterOf(period.id, T1);
    const { starter, bench } = fittingPair(roster);
    await setKickoffs(period.id, { "Kansas City Chiefs": future() });

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, {
      leagueId, token, teamId: T1, slot: starter.slot, benchIndex: bench.bench_index,
    });
    expect(r.status).toBe(200);
  });

  it("a week with no kickoff times locks nobody on the clock", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await setMode("weekly");
    await setKickoffs(period.id, null);
    const roster = await rosterOf(period.id, T1);
    const { starter, bench } = fittingPair(roster);

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, {
      leagueId, token, teamId: T1, slot: starter.slot, benchIndex: bench.bench_index,
    });
    expect(r.status).toBe(200);
  });

  it("the commissioner's manual lock still holds, whatever the schedule says", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await setKickoffs(period.id, {});
    const roster = await rosterOf(period.id, T1);
    const starter = roster.find((r) => r.slot === "WR");
    await db.from("roster_slots").update({ locked: true }).eq("id", starter.id);

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, { leagueId, token, teamId: T1, slot: "WR", benchIndex: 0 });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("locked");
  });

  it("OQ-33: a bench TE can be started in the FLEX", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await setKickoffs(period.id, {});
    const roster = await rosterOf(period.id, T1);
    const benchTe = roster.find((r) => r.area === "bench" && r.player?.position === "TE");

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, { leagueId, token, teamId: T1, slot: "FLEX", benchIndex: benchTe.bench_index });
    expect(r.status).toBe(200);
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === "FLEX").player_id).toBe(benchTe.player_id);
  });

  it("refuses a player who does not fit the slot - a QB cannot start in the FLEX", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await setKickoffs(period.id, {});
    const roster = await rosterOf(period.id, T1);
    const flex = roster.find((r) => r.slot === "FLEX");
    const benchQb = roster.find((r) => r.area === "bench" && r.player?.position === "QB");

    const token = await asManager(T1);
    const r = await ops.swapLineupSlot(db, { leagueId, token, teamId: T1, slot: "FLEX", benchIndex: benchQb.bench_index });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/can't play FLEX/);
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === "FLEX").player_id).toBe(flex.player_id);
  });

  /* OQ-34 (Scott, 2026-10-30): starters trading places, and the three-way TE-to-FLEX.
   *
   * The demo seed has the week's stat lines already entered, and a move between two
   * starters is refused once either slot has one (lines are filed by slot) - so each of
   * these clears the team's lines first, and the stat-line test adds back just the one
   * it is about. */
  const clearLines = async (periodId, teamLegacy) => {
    const { data: team } = await db
      .from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", teamLegacy).single();
    await db.from("stat_lines").delete().eq("period_id", periodId).eq("team_id", team.id);
  };
  const flexTradePartner = (roster) => {
    const flex = roster.find((r) => r.slot === "FLEX");
    const partner = roster.find((r) => r.area === "starter" && r.slot === flex.player?.position);
    return { flex, partner };
  };

  it("OQ-34: the FLEX starter trades places with the starter at his own position", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await clearLines(period.id, T1);
    await setKickoffs(period.id, {});
    const roster = await rosterOf(period.id, T1);
    const { flex, partner } = flexTradePartner(roster);
    expect(partner).toBeTruthy();

    const token = await asManager(T1);
    const r = await ops.swapStarterSlots(db, { leagueId, token, teamId: T1, fromSlot: "FLEX", toSlot: partner.slot });
    expect(r.status).toBe(200);
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === partner.slot).player_id).toBe(flex.player_id);
    expect(after.find((x) => x.slot === "FLEX").player_id).toBe(partner.player_id);
  });

  it("OQ-34: the starting TE into the FLEX, the bench TE to TE, the FLEX player to the bench", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await clearLines(period.id, T1);
    await setKickoffs(period.id, {});
    const roster = await rosterOf(period.id, T1);
    const te = roster.find((r) => r.slot === "TE");
    const flex = roster.find((r) => r.slot === "FLEX");
    const benchTe = roster.find((r) => r.area === "bench" && r.player?.position === "TE");
    expect(flex.player.position).not.toBe("TE");

    const token = await asManager(T1);
    const r = await ops.swapStarterSlots(db, {
      leagueId, token, teamId: T1, fromSlot: "TE", toSlot: "FLEX", benchIndex: benchTe.bench_index,
    });
    expect(r.status).toBe(200);
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === "FLEX").player_id).toBe(te.player_id);
    expect(after.find((x) => x.slot === "TE").player_id).toBe(benchTe.player_id);
    expect(after.find((x) => x.area === "bench" && x.bench_index === benchTe.bench_index).player_id).toBe(flex.player_id);
  });

  it("OQ-34: refuses a straight trade where one of them does not fit - a WR cannot play TE", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await clearLines(period.id, T1);
    await setKickoffs(period.id, {});
    const roster = await rosterOf(period.id, T1);
    const te = roster.find((r) => r.slot === "TE");

    const token = await asManager(T1);
    const r = await ops.swapStarterSlots(db, { leagueId, token, teamId: T1, fromSlot: "TE", toSlot: "FLEX" });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/can't play TE/);
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === "TE").player_id).toBe(te.player_id);
  });

  it("OQ-34: refuses once either slot has a stat line, because lines are filed under the slot", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await clearLines(period.id, T1);
    await setKickoffs(period.id, {});
    const roster = await rosterOf(period.id, T1);
    const { flex, partner } = flexTradePartner(roster);
    const line = await statLine(leagueId, T1, "FLEX", { rushYards: "40", recYards: "0" });
    expect(line.status).toBe(200);

    const token = await asManager(T1);
    const r = await ops.swapStarterSlots(db, { leagueId, token, teamId: T1, fromSlot: "FLEX", toSlot: partner.slot });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/stats are already in/i);
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === "FLEX").player_id).toBe(flex.player_id);
  });

  it("OQ-34: the clock locks every player in the move, the bench TE included", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    await clearLines(period.id, T1);
    const roster = await rosterOf(period.id, T1);
    const te = roster.find((r) => r.slot === "TE");
    const flex = roster.find((r) => r.slot === "FLEX");
    const benchTe = roster.find((r) => r.area === "bench" && r.player?.position === "TE");
    await setKickoffs(period.id, { [benchTe.player.nfl_team]: past() });

    const token = await asManager(T1);
    const r = await ops.swapStarterSlots(db, {
      leagueId, token, teamId: T1, fromSlot: "TE", toSlot: "FLEX", benchIndex: benchTe.bench_index,
    });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("locked");
    // Whoever is named, the bench TE's own kickoff is what locked the move.
    const sharesTeam = [te, flex].some((x) => x.player.nfl_team === benchTe.player.nfl_team);
    if (!sharesTeam) expect(r.body.error).toContain(benchTe.player.name);
    const after = await rosterOf(period.id, T1);
    expect(after.find((x) => x.slot === "TE").player_id).toBe(te.player_id);
  });

  it("OQ-34: a manager cannot move another team's starters", async () => {
    const period = await currentPeriod();
    await openForSwaps(period.id);
    const token = await asManager(T1);
    const r = await ops.swapStarterSlots(db, { leagueId, token, teamId: T2, fromSlot: "FLEX", toSlot: "WR" });
    expect(r.status).toBe(403);
  });

  it("reads the week's kickoff times when it deals, and hands them to the browser", async () => {
    const feed = await import("../server/feed/fixture.js");
    const token = await asCommissioner();
    await finalize(leagueId);          // week 3, mapped to NFL week 3
    const dealt = await deal(leagueId, { feed });
    expect(dealt.status).toBe(200);

    const { data: week3 } = await db
      .from("periods").select("kickoffs, kickoffs_read_at").eq("type", "week").eq("number", 3).single();
    expect(Object.keys(week3.kickoffs)).toHaveLength(32);
    expect(week3.kickoffs_read_at).toBeTruthy();
    // The browser decides what to grey out from these, so they have to travel.
    expect(Object.keys(dealt.body.view._meta.kickoffs)).toHaveLength(32);
  });

  /* Off the commissioner's screen since 2026-12-10: an admin re-reads them from Tools. */
  const KICK_ADMIN = "kickoff-admin@example.test";
  const asKickAdmin = async () => {
    const acct = await accountFor(KICK_ADMIN);
    await db.from("site_admins").upsert({ email: KICK_ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  const rereadKickoffs = async (feed) =>
    ops.adminStep(db, { accountToken: await asKickAdmin(), leagueId, step: "refreshKickoffs", feed });
  afterAll(async () => { await db.from("site_admins").delete().eq("email", KICK_ADMIN); });

  /* Scott, 2026-12-10: a game moved after the deal must lock at its new time without
   * anybody pressing a button. The hourly job re-reads every week in play. */
  it("re-reads them every few hours by itself, and never moves a game under way", async () => {
    const now = Date.parse("2026-09-13T19:00:00Z"); // Sunday 3pm ET
    const started = "2026-09-13T17:00:00Z";
    const flexedFrom = "2026-09-13T20:25:00Z";
    const flexedTo = "2026-09-14T00:20:00Z";
    const period = await currentPeriod();
    await db.from("periods").update({
      phase: "dealt",
      kickoffs: {
        "Buffalo Bills": { at: started, opp: "MIA", home: true },
        "Dallas Cowboys": { at: flexedFrom, opp: "NYG", home: true },
      },
      kickoffs_read_at: "2026-09-13T08:00:00Z",
    }).eq("id", period.id);
    const feed = {
      fetchKickoffs: async () => ({
        kickoffs: {
          "Buffalo Bills": { at: flexedTo, opp: "MIA", home: true }, // under way: ignored
          "Dallas Cowboys": { at: flexedTo, opp: "NYG", home: true }, // flexed to the night
          "Kansas City Chiefs": { at: flexedTo, opp: "DEN", home: true },
        },
      }),
    };

    const r = await ops.scheduledKickoffRefresh(db, { now, feed });
    expect(r.status).toBe(200);
    const after = await currentPeriod();
    expect(after.kickoffs["Buffalo Bills"].at).toBe(started);
    expect(after.kickoffs["Dallas Cowboys"].at).toBe(flexedTo);
    expect(after.kickoffs["Kansas City Chiefs"].at).toBe(flexedTo);
    expect(Date.parse(after.kickoffs_read_at)).toBe(now);

    // The league is told, in its own activity log.
    const log = hydrate(await fetchLeagueRows(db, leagueId)).activityLog;
    expect(log.some((e) => /^Kickoff time moved: Dallas Cowboys now kick off Sun 8:20pm/.test(e.text))).toBe(true);
    expect(log.filter((e) => /Kickoff time moved/.test(e.text))).toHaveLength(1);

    // An hour later the times are fresh, so it does not read again.
    let calls = 0;
    const counting = { fetchKickoffs: async () => { calls += 1; return feed.fetchKickoffs(); } };
    await ops.scheduledKickoffRefresh(db, { now: now + 3600_000, feed: counting });
    expect(calls).toBe(0);
  });

  it("re-reads them on demand, from an admin's Tools tab - and for nobody else", async () => {
    const feed = await import("../server/feed/fixture.js");
    expect(ops.refreshKickoffs).toBeUndefined();
    const r = await rereadKickoffs(feed);
    expect(r.status).toBe(200);
    expect(r.body.report.teams).toBe(32);
    expect(r.body.report.nflWeek).toBe(2);

    for (const accountToken of [await asCommissioner(), await asManager(T1)]) {
      expect((await ops.adminStep(db, { accountToken, leagueId, step: "refreshKickoffs", feed })).status).toBe(403);
    }
  });

  it("refuses to read them for a week nobody has mapped, and changes nothing", async () => {
    const feed = await import("../server/feed/fixture.js");
    const token = await asCommissioner();
    await setNflWeek(leagueId, null, { feed });

    const r = await rereadKickoffs(feed);
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("kickoffs");

    const period = await currentPeriod();
    expect(period.kickoffs).toBe(null);
  });

  it("brings this week's times with a corrected NFL week", async () => {
    /* The mapping is what says WHICH week's kickoffs apply, so a correction that left
     * the old times behind would lock the league on the wrong Thursday. */
    const feed = await import("../server/feed/fixture.js");
    const token = await asCommissioner();
    await rereadKickoffs(feed);
    const before = (await currentPeriod()).kickoffs;

    const set = await setNflWeek(leagueId, 5, { feed });
    expect(set.status).toBe(200);
    const after = (await currentPeriod()).kickoffs;
    /* Week 5 has byes in it, so this is deliberately not "32" - a team that is not
     * playing has no kickoff, and its players stay changeable all week. */
    expect(Object.keys(after).length).toBeGreaterThan(24);
    expect(after).not.toEqual(before);
  });

  it("SURVIVES AN ORDINARY BLOB WRITE, like nfl_week before it", async () => {
    /* Same regression, same reasoning: `kickoffs` is written by direct update and left
     * out of decompose, so a lifecycle step that rewrites the period row must not clear
     * it. Asserted against a real PostgREST rather than against a reading of the code. */
    const feed = await import("../server/feed/fixture.js");
    const token = await asCommissioner();
    await rereadKickoffs(feed);
    const before = (await currentPeriod()).kickoffs;
    expect(Object.keys(before)).toHaveLength(32);

    await statLine(leagueId, T1, "QB", { passYards: "10", passTds: "1" });
    await setRosters(leagueId, false);
    await setRosters(leagueId, true);

    expect((await currentPeriod()).kickoffs).toEqual(before);
  });
});

/* The stats pull, against real Postgres.
 *
 * The planner is covered without a database in tests/stats.test.js. What can only be
 * checked here is what actually reaches the table: that a manual line survives a pull
 * through a real PostgREST upsert, that the feed mirrors land in the columns the split
 * migration added for them, and that each refusal leaves the week untouched rather than
 * half-written. "The planner returns the right rows" is a claim about code; "the
 * commissioner's 84 is still 84 afterwards" is a claim about the database.
 */
gate()("the stats pull", () => {
  beforeEach(() => resetDemo());

  const current = async () => {
    const { data: season } = await db
      .from("seasons").select("id").eq("league_id", leagueId).single();
    const { data } = await db
      .from("periods").select("*").eq("season_id", season.id).eq("number", 2).single();
    return data;
  };

  const startersOf = async (periodId) => {
    const { data } = await db
      .from("roster_slots").select("*, players(*)")
      .eq("period_id", periodId).eq("area", "starter");
    return data;
  };

  /* A feed built from the league's OWN starters, so every slot matches and the rules
   * are what is being tested rather than the matching. */
  const feedOf = (starters, over = {}) => ({
    fetchWeeklyStats: async () => ({
      lines: starters
        .filter((s) => s.players && s.players.position !== "Coach")
        .map((s) => ({
          gsis: s.players.external_ids?.gsis,
          name: s.players.name,
          passYards: 0, passTds: 0, rushYards: 0, rushTds: 0,
          recYards: 91, recTds: 1,
        }))
        .filter((l) => l.gsis),
      stoppedEarly: true,
    }),
    fetchGameResults: async () => ({
      results: new Map(
        starters
          .filter((s) => s.players && s.players.position === "Coach")
          .map((s) => [s.players.nfl_team, "Win"])
      ),
    }),
    ...over,
  });

  /* Two things about the demo league shape these, and neither is worth asserting by
   * accident: the pool is the artifact's hand-typed one, so only the names the recorded
   * feed also knows carry a gsis; and week 2 already has stat lines typed for about half
   * its slots, every one of them source 'manual'. So a test picks the CASE it is about -
   * an empty slot to fill, or a typed one to leave alone - rather than a slot name. */
  const withGsis = (starters) =>
    starters.filter((s) => s.players && s.players.position !== "Coach" && s.players.external_ids?.gsis);

  const pick = async (periodId, starters, { typed }) => {
    const existing = await lines(periodId);
    const has = (s) => existing.some((l) => l.team_id === s.team_id && l.slot === s.slot);
    const found = withGsis(starters).find((s) => (typed ? has(s) : !has(s)));
    if (!found) throw new Error("no " + (typed ? "typed" : "empty") + " slot in the demo league");
    return found;
  };

  /* Ordered: compared before and after, and an unordered read can come back shuffled
   * (it failed CI once on 2026-12-17 with the same rows in a different order). */
  const lines = async (periodId) => {
    const { data } = await db.from("stat_lines").select("*").eq("period_id", periodId).order("id");
    return data;
  };

  it("fills the boxes in and records the feed's numbers beside them", async () => {
    const token = await asCommissioner();
    const period = await current();
    const starters = await startersOf(period.id);
    const scorer = await pick(period.id, starters, { typed: false });
    const existingBefore = await lines(period.id);

    const r = await pull(leagueId, { feed: feedOf(starters) });
    expect(r.status).toBe(200);
    expect(r.body.report.nflWeek).toBe(2);
    expect(r.body.report.filled.length).toBeGreaterThan(0);

    const written = await lines(period.id);
    const line = written.find((s) => s.team_id === scorer.team_id && s.slot === scorer.slot);
    expect(line.rec_yards).toBe(91);
    expect(line.feed_rec_yards).toBe(91); // the mirror the split migration added for this
    expect(line.source).toBe("feed");
    expect(line.feed_provider).toBe("nflverse");

    /* The Coach slot has no player id to match on at all - it resolves by team - so it
     * is worth asserting separately from the skill players. An untyped one, for the same
     * reason as above: the seed has already typed some. */
    const before = existingBefore.filter((l) => l.slot === "Coach").map((l) => l.team_id);
    const coachSlot = starters.find((s) => s.slot === "Coach" && !before.includes(s.team_id));
    const coach = written.find((s) => s.team_id === coachSlot.team_id && s.slot === "Coach");
    expect(coach.coach_result).toBe("Win");
    expect(coach.feed_coach_result).toBe("Win");
  });

  /* THE ONE THAT MATTERS, and the reason this suite exists at all: an upsert writes
   * whole rows, so "the planner preserved his numbers" is only half the claim - the
   * other half is that the round trip did not quietly replace them. */
  it("LEAVES A NUMBER SET BY HAND EXACTLY AS IT WAS SET", async () => {
    const token = await asCommissioner();
    const period = await current();
    const starters = await startersOf(period.id);
    const his = await pick(period.id, starters, { typed: true });
    const { data: team } = await db
      .from("teams").select("legacy_id, name").eq("id", his.team_id).single();

    const typed = await statLine(leagueId, team.legacy_id, his.slot, { recYards: 84, recTds: 1 });
    expect(typed.status).toBe(200);

    const r = await pull(leagueId, { feed: feedOf(starters) });
    expect(r.status).toBe(200);

    const written = (await lines(period.id)).find(
      (s) => s.team_id === his.team_id && s.slot === his.slot
    );
    expect(written.rec_yards).toBe(84); // his
    expect(written.feed_rec_yards).toBe(91); // the feed's, beside it
    expect(written.source).toBe("manual");

    /* By team AND slot: the seed has typed lines on other teams too, and one in the same
     * slot can come first in the report. */
    const kept = r.body.report.kept.find((k) => k.slot === his.slot && k.team === team.name);
    expect(kept.differences).toContainEqual({
      field: "recYards", label: "Rec Yds", yours: 84, feed: 91,
    });
  });

  it("refuses when the period is not mapped to an NFL week, and changes nothing", async () => {
    const token = await asCommissioner();
    const period = await current();
    await db.from("periods").update({ nfl_week: null }).eq("id", period.id);
    const before = await lines(period.id);

    const r = await pull(leagueId, { feed: feedOf(await startersOf(period.id)) });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("unmapped");
    expect(await lines(period.id)).toEqual(before);
  });

  /* Same rule a correction obeys (OQ-E): stats are keyed by slot, so a lineup change
   * after a pull would move these numbers to a different player silently. */
  it("refuses while the rosters are unlocked, and changes nothing", async () => {
    const token = await asCommissioner();
    const period = await current();
    await db.from("periods").update({ roster_locked: false }).eq("id", period.id);
    const before = await lines(period.id);

    const r = await pull(leagueId, { feed: feedOf(await startersOf(period.id)) });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("unlocked");
    expect(await lines(period.id)).toEqual(before);
  });

  it("says so when the feed has nothing for the week, rather than reporting success", async () => {
    const token = await asCommissioner();
    const r = await pull(leagueId, {
      feed: {
        fetchWeeklyStats: async () => ({ lines: [], stoppedEarly: false }),
        fetchGameResults: async () => ({ results: new Map() }),
      },
    });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("feed-empty");
    expect(r.body.error).toMatch(/week 2/);
  });

  it("leaves the week alone when the feed is down", async () => {
    const token = await asCommissioner();
    const period = await current();
    const before = await lines(period.id);
    const r = await pull(leagueId, {
      feed: {
        fetchWeeklyStats: async () => { throw new Error("HTTP 503"); },
        fetchGameResults: async () => ({ results: new Map() }),
      },
    });
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/unchanged/);
    expect(await lines(period.id)).toEqual(before);
  });

  it("is the site admins' alone - no commissioner or manager pulls", async () => {
    for (const accountToken of [await asCommissioner(), await asManager(T1)]) {
      const r = await ops.adminStep(db, { accountToken, leagueId, step: "pullStats", feed: feedOf([]) });
      expect(r.status).toBe(403);
    }
  });

  /* End to end on the recording, which is the whole point of having one: the demo
   * league sits in week 2 and the fixture now carries it. */
  it("works against the recorded fixture, start to finish", async () => {
    const token = await asCommissioner();
    const fixture = await import("../server/feed/fixture.js");

    const r = await pull(leagueId, { feed: fixture });
    expect(r.status).toBe(200);
    expect(r.body.report.filled.length + r.body.report.missing.length).toBeGreaterThan(0);
    expect(r.body.report.nflWeek).toBe(2);
  });

  /* OQ-28: the same pull keeps every pool player's line, every week so far - the bench
   * and free-agent points and the season averages. Display only; nothing scores from it. */
  const weekLines = async () => {
    const { data } = await db.from("player_week_lines").select("*").eq("league_id", leagueId);
    return data;
  };

  it("keeps every pool player's line for every week so far, not just the starters", async () => {
    const token = await asCommissioner();
    const fixture = await import("../server/feed/fixture.js");
    const period = await current();
    const starterIds = new Set((await startersOf(period.id)).map((s) => s.player_id));

    const r = await pull(leagueId, { feed: fixture });
    expect(r.status).toBe(200);
    expect(r.body.report.history.written).toBeGreaterThan(0);

    const rows = await weekLines();
    expect(new Set(rows.map((x) => x.nfl_week))).toEqual(new Set([1, 2])); // through week 2, no further
    expect(rows.some((x) => !starterIds.has(x.player_id))).toBe(true); // bench and free agents too
    expect(Object.keys(r.body.view._meta.playerWeeks).length).toBeGreaterThan(0);

    /* Pulling again is a correction, not a duplicate. */
    await pull(leagueId, { feed: fixture });
    expect((await weekLines()).length).toBe(rows.length);
  });

  it("still fills the season in on a day this week has nothing yet", async () => {
    const token = await asCommissioner();
    const fixture = await import("../server/feed/fixture.js");
    const r = await pull(leagueId, {
      feed: {
        ...fixture,
        fetchWeeklyStats: async () => ({ lines: [], stoppedEarly: false }),
        fetchGameResults: async () => ({ results: new Map() }),
      },
    });
    expect(r.body.reason).toBe("feed-empty");
    expect((await weekLines()).length).toBeGreaterThan(0);
  });

  it("does not move a single stat line, whether or not the history is written", async () => {
    const token = await asCommissioner();
    const fixture = await import("../server/feed/fixture.js");
    const period = await current();
    const { fetchSeasonStats, fetchSeasonResults, ...noHistory } = fixture;

    await pull(leagueId, { feed: noHistory });
    const without = await lines(period.id);
    await pull(leagueId, { feed: fixture });
    const strip = (ls) => ls.map(({ updated_at, feed_updated_at, version, ...rest }) => rest)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(strip(await lines(period.id))).toEqual(strip(without));
  });

  /* ------------------------ stage 7: the scheduled pull ------------------------
   *
   * The unit half of this - which leagues are eligible and why not - is in
   * tests/autoPull.test.js and runs anywhere. What needs a real PostgREST is the part
   * that cannot be reasoned about: that the scheduler writes THE SAME LINES the button
   * writes, and that the opt-in genuinely gates it.
   */

  const setAutoPull = async (enabled) =>
    db.from("leagues").update({ auto_pull_stats: enabled }).eq("id", leagueId);

  it("does nothing at all to a league that has not opted in", async () => {
    await setAutoPull(false);
    const period = await current();
    const before = await lines(period.id);

    const r = await ops.scheduledStatsPull(db, { feed: feedOf(await startersOf(period.id)) });
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(r.body.pulled).toBe(0);
    expect(await lines(period.id)).toEqual(before);
  });

  it("writes the same lines the button writes, once opted in", async () => {
    await setAutoPull(true);
    const period = await current();
    const starters = await startersOf(period.id);
    const scorer = await pick(period.id, starters, { typed: false });

    const r = await ops.scheduledStatsPull(db, { feed: feedOf(starters) });
    expect(r.status).toBe(200);
    expect(r.body.pulled).toBe(1);

    const written = await lines(period.id);
    const line = written.find((s) => s.team_id === scorer.team_id && s.slot === scorer.slot);
    expect(line.rec_yards).toBe(91);
    expect(line.source).toBe("feed");
    await setAutoPull(false);
  });

  /* The guard that matters most, and the reason the scheduler is not simply a cron on
   * the button: numbers arriving while a lineup can still move land on whoever occupies
   * the slot afterwards. A SKIP, not a failure - an unlocked week on a Thursday is the
   * ordinary state of the world. */
  it("skips an unlocked week rather than failing the run", async () => {
    await setAutoPull(true);
    const period = await current();
    await db.from("periods").update({ roster_locked: false }).eq("id", period.id);
    const before = await lines(period.id);

    const r = await ops.scheduledStatsPull(db, { feed: feedOf(await startersOf(period.id)) });
    expect(r.body.ok).toBe(true);
    expect(r.body.pulled).toBe(0);
    expect(r.body.skipped).toBe(1);
    expect(r.body.leagues[0].why).toContain("not locked");
    expect(await lines(period.id)).toEqual(before);

    await db.from("periods").update({ roster_locked: true }).eq("id", period.id);
    await setAutoPull(false);
  });

  it("never overwrites a line the commissioner typed", async () => {
    await setAutoPull(true);
    const period = await current();
    const starters = await startersOf(period.id);
    const typed = await pick(period.id, starters, { typed: true });
    const was = (await lines(period.id)).find(
      (l) => l.team_id === typed.team_id && l.slot === typed.slot
    );

    await ops.scheduledStatsPull(db, { feed: feedOf(starters) });

    const now = (await lines(period.id)).find(
      (l) => l.team_id === typed.team_id && l.slot === typed.slot
    );
    expect(now.source).toBe("manual");
    expect(now.rec_yards).toBe(was.rec_yards);
    expect(now.feed_rec_yards).toBe(91); // the mirror still records what the feed said
    await setAutoPull(false);
  });

  /* Off the commissioner's screen since 2026-12-10 (OQ-41): an admin switches it. */
  const PULL_ADMIN = "pull-admin@example.test";
  const asPullAdmin = async () => {
    const acct = await accountFor(PULL_ADMIN);
    await db.from("site_admins").upsert({ email: PULL_ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  afterAll(async () => { await db.from("site_admins").delete().eq("email", PULL_ADMIN); });

  it("only a site admin can switch the stats pull", async () => {
    expect(ops.setAutoPullStats).toBeUndefined();
    const commissioner = await asCommissioner();
    expect((await ops.adminSetClock(db, { leagueId, accountToken: commissioner, pullStats: true })).status).toBe(403);

    const accountToken = await asPullAdmin();
    const r = await ops.adminSetClock(db, { leagueId, accountToken, pullStats: true });
    expect(r.status).toBe(200);
    expect(r.body.view._meta.autoPullStats).toBe(true);

    const off = await ops.adminSetClock(db, { leagueId, accountToken, pullStats: false });
    expect(off.body.view._meta.autoPullStats).toBe(false);
  });

  /* The same family as the `nfl_week` and `external_ids` regressions above: a
   * server-owned column must survive an ordinary blob write, or a deal would quietly
   * turn the setting off. */
  it("SURVIVES AN ORDINARY BLOB WRITE", async () => {
    const token = await asCommissioner();
    await setAutoPull(true);

    await setRosters(leagueId, false);
    await setRosters(leagueId, true);

    const { data } = await db.from("leagues").select("auto_pull_stats").eq("id", leagueId).single();
    expect(data.auto_pull_stats).toBe(true);
    await setAutoPull(false);
  });
});

/* ======================================================================== */
/*  OQ-29 - the NFL injury report                                           */
/* ======================================================================== */
/*
 * The unit half - dating a reading, merging the days, what the screen draws - is in
 * tests/injuries.test.js. What needs a real database is that the rows land, that a second
 * pull merges rather than duplicates, that the browser can read them back, and that the
 * report touches nothing the game is played from.
 */
gate()("the injury report", () => {
  beforeEach(() => resetDemo());

  const INJURY_ADMIN = "injury-admin@example.test";
  const asInjuryAdmin = async () => {
    const acct = await accountFor(INJURY_ADMIN);
    await db.from("site_admins").upsert({ email: INJURY_ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  afterAll(async () => { await db.from("site_admins").delete().eq("email", INJURY_ADMIN); });

  const injuries = async () => {
    const { data } = await db.from("player_injuries").select("*").eq("league_id", leagueId);
    return data;
  };
  const playersSnapshot = async () => {
    const { data } = await db.from("players").select("id, status, active").eq("league_id", leagueId).order("id");
    return data;
  };

  it("reads the recorded report onto the league's players, for this week and the one before", async () => {
    const token = await asInjuryAdmin();
    const fixture = await import("../server/feed/fixture.js");
    const r = await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture });
    expect(r.status).toBe(200);
    expect(r.body.report.matched).toBeGreaterThan(0);
    expect(r.body.report.weeks).toEqual([1, 2]);

    const rows = await injuries();
    expect(rows.length).toBe(r.body.report.matched);
    expect(new Set(rows.map((x) => x.nfl_week))).toEqual(new Set([1, 2]));
    expect(rows.some((x) => x.game_status)).toBe(true);
    expect(Object.keys(r.body.view._meta.injuries).length).toBeGreaterThan(0);
  });

  it("merges on a second read rather than duplicating, and says nothing changed", async () => {
    const token = await asInjuryAdmin();
    const fixture = await import("../server/feed/fixture.js");
    await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture });
    const first = await injuries();
    const again = await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture });
    expect(again.body.report.changed).toBe(0);
    const second = await injuries();
    expect(second.length).toBe(first.length);
    const stamp = (rs) => rs.map((x) => x.player_id + x.nfl_week + x.updated_at).sort();
    expect(stamp(second)).toEqual(stamp(first));
  });

  it("does not touch a single player's status - the field the deal reads", async () => {
    const token = await asInjuryAdmin();
    const fixture = await import("../server/feed/fixture.js");
    const before = await playersSnapshot();
    await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture });
    expect(await playersSnapshot()).toEqual(before);
  });

  /* Off the commissioner's screen since 2026-12-10: the hourly pull reads it for every
   * league, and the "now" button is the site admins', on the Tools tab. */
  it("is a site admin's button - no commissioner or manager may press it", async () => {
    const fixture = await import("../server/feed/fixture.js");
    expect(ops.refreshInjuries).toBeUndefined();
    for (const accountToken of [await asCommissioner(), await asManager(T1)]) {
      const r = await ops.adminRefreshInjuries(db, { leagueId, accountToken, feed: fixture });
      expect(r.status).toBe(403);
    }
  });

  it("changes nothing when the feed is down", async () => {
    const token = await asInjuryAdmin();
    const r = await ops.adminRefreshInjuries(db, {
      leagueId, accountToken: token, feed: { fetchInjuries: async () => { throw new Error("HTTP 503"); } },
    });
    expect(r.status).toBe(502);
    expect(await injuries()).toEqual([]);
  });

  it("runs on the schedule for every league, opted in or not, and downloads once", async () => {
    const fixture = await import("../server/feed/fixture.js");
    let downloads = 0;
    const feed = { ...fixture, fetchInjuries: async (a) => { downloads += 1; return fixture.fetchInjuries(a); } };
    await db.from("leagues").update({ auto_pull_stats: false }).eq("id", leagueId);
    const r = await ops.scheduledInjuryPull(db, { feed });
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(r.body.pulled).toBeGreaterThan(0);
    expect(downloads).toBe(1);
    expect((await injuries()).length).toBeGreaterThan(0);
  });

  /* ---- the unofficial news (balldontlie ALL-STAR, 2026-12-07) ---- */

  const news = async () => {
    const { data } = await db.from("player_news").select("*").eq("league_id", leagueId);
    return data;
  };
  /* A news client built from two of this league's own players, so the names match. */
  const newsAbout = async () => {
    const { data } = await db
      .from("players")
      .select("id, name, position, nfl_team, external_ids")
      .eq("league_id", leagueId)
      .in("position", ["QB", "WR"])
      .not("external_ids->>gsis", "is", null)
      .order("id")
      .limit(2);
    const items = data.map((p, i) => {
      const [first, ...rest] = p.name.split(" ");
      return {
        player: { first_name: first, last_name: rest.join(" "), position_abbreviation: p.position, team: { full_name: p.nfl_team } },
        status: i === 0 ? "Questionable" : "Out",
        comment: p.name + " news",
        date: "2026-12-03T17:00:00Z",
      };
    });
    return { ids: data.map((p) => p.id), items };
  };

  it("writes the news beside the report, and the browser's view carries it", async () => {
    const token = await asInjuryAdmin();
    const fixture = await import("../server/feed/fixture.js");
    const { ids, items } = await newsAbout();
    const r = await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture, newsClient: { injuries: async () => items } });
    expect(r.status).toBe(200);
    expect(r.body.report.news).toMatchObject({ ok: true, matched: 2, changed: 2 });
    expect((await news()).map((x) => x.player_id).sort()).toEqual([...ids].sort());
    expect(Object.keys(r.body.view._meta.injuryNews)).toHaveLength(2);
  });

  it("clears a player who dropped off the list, and keeps everybody's news when a read fails", async () => {
    const token = await asInjuryAdmin();
    const fixture = await import("../server/feed/fixture.js");
    const { ids, items } = await newsAbout();
    await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture, newsClient: { injuries: async () => items } });

    const failing = { injuries: async () => { throw new Error("HTTP 503"); } };
    const r = await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture, newsClient: failing });
    /* The official report still succeeded; only the news says it could not be read. */
    expect(r.status).toBe(200);
    expect(r.body.report.news.ok).toBe(false);
    expect((await news()).length).toBe(2);

    await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture, newsClient: { injuries: async () => items.slice(0, 1) } });
    expect((await news()).map((x) => x.player_id)).toEqual([ids[0]]);
  });

  it("is off, with no request, when there is no key", async () => {
    const token = await asInjuryAdmin();
    const fixture = await import("../server/feed/fixture.js");
    const saved = process.env.BALLDONTLIE_API_KEY;
    delete process.env.BALLDONTLIE_API_KEY;
    try {
      const r = await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture });
      expect(r.body.report.news.ok).toBe(false);
      expect(await news()).toEqual([]);
    } finally {
      if (saved !== undefined) process.env.BALLDONTLIE_API_KEY = saved;
    }
  });

  it("reads the news once on the schedule, for every league", async () => {
    const fixture = await import("../server/feed/fixture.js");
    const { items } = await newsAbout();
    let reads = 0;
    const r = await ops.scheduledInjuryPull(db, {
      feed: fixture,
      newsClient: { injuries: async () => { reads += 1; return items; } },
    });
    expect(r.body.ok).toBe(true);
    expect(reads).toBe(1);
    expect((await news()).length).toBe(2);
  });

  it("does not touch a player's status or a stat line", async () => {
    const token = await asInjuryAdmin();
    const fixture = await import("../server/feed/fixture.js");
    const { items } = await newsAbout();
    const before = await playersSnapshot();
    const lines = async () => (await db.from("stat_lines").select("*").order("id")).data;
    const linesBefore = await lines();
    await ops.adminRefreshInjuries(db, { leagueId, accountToken: token, feed: fixture, newsClient: { injuries: async () => items } });
    expect(await playersSnapshot()).toEqual(before);
    expect(await lines()).toEqual(linesBefore);
  });
});

/* ======================================================================== */
/*  SITE ADMIN - the head-coach list (issue #40)                            */
/* ======================================================================== */
/*
 * The first authorization in this app that is not a `league_members` row, and the first
 * write that deliberately crosses a league boundary. Both need proving here rather than
 * in a unit test: the rule is enforced by a table and a query, not by a pure function.
 *
 * The safety argument for crossing the boundary is that a coach's NAME cannot move a
 * point - see server/coaches.js and tests/coaches.test.js. The last test in this block
 * is that claim checked against a real database rather than asserted.
 */
gate()("site admin: head coaches", () => {
  const ADMIN = "site-admin@example.test";
  const templateBefore = new Map();

  const asAdmin = async () => {
    const acct = await accountFor(ADMIN);
    await db.from("site_admins").upsert({ email: ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };

  beforeEach(async () => {
    await resetDemo();
    if (!templateBefore.size) {
      const { data } = await db.from("player_pool").select("legacy_id, name").eq("position", "Coach");
      for (const r of data ?? []) templateBefore.set(r.legacy_id, r.name);
    }
  });

  /* `player_pool` is GLOBAL - resetDemo rebuilds the demo league and does not touch it -
   * so a test that renames a coach would otherwise leave the template changed for every
   * later run. Put back exactly what was there. */
  afterAll(async () => {
    for (const [legacy_id, name] of templateBefore) {
      await db.from("player_pool").update({ name }).eq("legacy_id", legacy_id);
    }
    await db.from("site_admins").delete().eq("email", ADMIN);
    /* And rebuild the demo league, because the LAST test in this block leaves a coach
     * renamed in it - beforeEach cleans up for the next test but not for the developer
     * who runs the suite and then opens the app. */
    if (available) await resetDemo().catch(() => {});
  });

  const coachRow = async (team) => {
    const { data } = await db
      .from("players").select("id, name, retired")
      .eq("league_id", leagueId).eq("position", "Coach").eq("nfl_team", team).eq("active", true);
    return (data ?? []).filter((r) => !r.retired)[0] ?? null;
  };
  const teamOfSomeCoach = async () => {
    const { data } = await db
      .from("players").select("nfl_team").eq("league_id", leagueId).eq("position", "Coach").limit(1);
    return data[0].nfl_team;
  };

  it("tells an ordinary account it is not an admin, and never lists the admins", async () => {
    const acct = await accountFor("nobody-special@example.test");
    const r = await ops.adminWhoami(db, { accountToken: acct.token });
    expect(r.status).toBe(200);
    expect(r.body.admin).toBe(false);
    // The answer is about the caller. Nothing here names anybody else.
    expect(JSON.stringify(r.body)).not.toContain("@pigskin");
  });

  it("refuses a signed-out caller", async () => {
    expect((await ops.adminWhoami(db, { accountToken: null })).status).toBe(401);
    expect((await ops.listCoaches(db, { accountToken: null })).status).toBe(403);
  });

  it("A COMMISSIONER IS NOT AN ADMIN", async () => {
    /* The whole point of the new role. Running a league is not the same as owning the
     * list every league is built from. */
    const acct = await accountFor("commissioner@example.test");
    await db.from("league_members").upsert(
      { league_id: leagueId, user_id: acct.userId, role: "commissioner", team_id: null },
      { onConflict: "league_id,user_id" }
    );
    expect((await ops.adminWhoami(db, { accountToken: acct.token })).body.admin).toBe(false);
    expect((await ops.listCoaches(db, { accountToken: acct.token })).status).toBe(403);
    expect((await ops.setCoach(db, { accountToken: acct.token, team: "Chicago Bears", name: "X" })).status).toBe(403);
    expect((await ops.syncCoaches(db, { accountToken: acct.token })).status).toBe(403);
  });

  it("lists all 32 teams for an admin", async () => {
    const token = await asAdmin();
    expect((await ops.adminWhoami(db, { accountToken: token })).body.admin).toBe(true);
    const r = await ops.listCoaches(db, { accountToken: token });
    expect(r.status).toBe(200);
    expect(r.body.coaches).toHaveLength(32);
    expect(r.body.leagueCount).toBeGreaterThanOrEqual(1);
  });

  it("renames the template AND the league in one call", async () => {
    const token = await asAdmin();
    const team = await teamOfSomeCoach();
    const before = await coachRow(team);

    const r = await ops.setCoach(db, { accountToken: token, team, name: "Norman Testington" });
    expect(r.status).toBe(200);
    expect(r.body.report.templateChanged).toBe(true);
    expect(r.body.report.leaguesUpdated).toBe(1);

    const { data: tpl } = await db
      .from("player_pool").select("name").eq("position", "Coach").eq("nfl_team", team).single();
    expect(tpl.name).toBe("Norman Testington");
    expect((await coachRow(team)).name).toBe("Norman Testington");
    expect((await coachRow(team)).id).toBe(before.id); // renamed, never replaced
  });

  it("refuses a name that is blank and a team that is not in the NFL", async () => {
    const token = await asAdmin();
    expect((await ops.setCoach(db, { accountToken: token, team: "Chicago Bears", name: "   " })).status).toBe(400);
    expect((await ops.setCoach(db, { accountToken: token, team: "London Jaguars", name: "Y" })).status).toBe(400);
  });

  it("pushes the whole list into a league a commissioner had edited", async () => {
    const token = await asAdmin();
    const team = await teamOfSomeCoach();
    const { data: tpl } = await db
      .from("player_pool").select("name").eq("position", "Coach").eq("nfl_team", team).single();

    const row = await coachRow(team);
    await db.from("players").update({ name: "Wrong Man" }).eq("id", row.id);

    const r = await ops.syncCoaches(db, { accountToken: token });
    expect(r.status).toBe(200);
    expect(r.body.report.rowsUpdated).toBeGreaterThanOrEqual(1);
    expect((await coachRow(team)).name).toBe(tpl.name);

    /* And the whole league now agrees, which is the actual promise. The demo seed's
     * coaches are the artifact's hand-typed names and the template's are the 08-29
     * ones, so this legitimately corrects several teams at once - that mismatch is
     * exactly the state issue #40 describes in the leagues people are playing. */
    const { data: after } = await db
      .from("players").select("name, nfl_team, retired")
      .eq("league_id", leagueId).eq("position", "Coach").eq("active", true);
    const { data: master } = await db
      .from("player_pool").select("name, nfl_team").eq("position", "Coach");
    const byTeam = new Map(master.map((m) => [m.nfl_team, m.name]));
    for (const row of after.filter((x) => !x.retired)) {
      expect(row.name).toBe(byTeam.get(row.nfl_team));
    }
  });

  it("A RENAME CANNOT MOVE A POINT", async () => {
    /* The claim the whole cross-league write rests on, checked rather than asserted:
     * every stat line and every finalized result in the league is byte-identical either
     * side of a coach being renamed. Scoring reads `nfl_team`, never the name. */
    const token = await asAdmin();
    const team = await teamOfSomeCoach();
    const snapshot = async () => {
      const [lines, results, totals] = await Promise.all([
        db.from("stat_lines").select("*").order("id"),
        db.from("period_results").select("*").order("id"),
        db.from("team_totals").select("*").order("id"),
      ]);
      return JSON.stringify([lines.data, results.data, totals.data]);
    };

    const before = await snapshot();
    await ops.setCoach(db, { accountToken: token, team, name: "Somebody Else Entirely" });
    expect(await snapshot()).toBe(before);
  });
});

/* ============================ the scheduled cycle ==========================
 *
 * Issue #52 / OQ-14: the weekly flow on a clock. The unit half - which leagues are due
 * and why not - is tests/autoCycle.test.js and runs anywhere. What needs a real
 * PostgREST is what cannot be reasoned about: that the scheduler runs THE SAME
 * OPERATIONS the commissioner's buttons run and leaves the same rows behind, that the
 * opt-in genuinely gates it, and that a refusal leaves the week exactly as it was
 * rather than half-advanced.
 *
 * The demo league sits in week 2 with rosters dealt, so the clock is moved rather than
 * the league: every test picks an instant, which is what the real job does anyway.
 */
gate()("the scheduled weekly cycle", () => {
  beforeEach(() => resetDemo());

  const season = async () => {
    const { data } = await db.from("seasons").select("*").eq("league_id", leagueId).single();
    return data;
  };
  const current = async () => {
    const { data } = await db
      .from("periods").select("*").eq("season_id", (await season()).id).eq("number", 2).single();
    return data;
  };
  const periodsOf = async () => {
    const { data } = await db
      .from("periods").select("*").eq("season_id", (await season()).id).order("number");
    return data;
  };
  const setSwitches = (patch) => db.from("leagues").update(patch).eq("id", leagueId);

  /* Tuesday 10am ET in the week the demo league was dealt; Thursday noon ET after it. */
  const TUESDAY = Date.parse("2026-10-20T14:00:00Z");
  const THURSDAY = Date.parse("2026-10-15T16:00:00Z");
  const DEALT_AT = "2026-10-13T14:00:00Z";

  /* Put the current week where a given step would find it. */
  const stage = async (patch) => {
    const period = await current();
    await db.from("periods").update({ dealt_at: DEALT_AT, ...patch }).eq("id", period.id);
    return current();
  };

  /* Every team in the week has a result, so `weekIsComplete` is satisfied. */
  const feedAllDone = async (periodId) => {
    const { data } = await db
      .from("roster_slots").select("players(nfl_team)").eq("period_id", periodId);
    const teams = [...new Set((data ?? []).map((r) => r.players?.nfl_team).filter(Boolean))];
    return {
      fetchGameResults: async () => ({ results: new Map(teams.map((t) => [t, "Win"])) }),
      fetchWeeklyStats: async () => ({ lines: [], stoppedEarly: false }),
      fetchDepthChart: async () => { throw new Error("feed down"); },
      fetchKickoffs: async () => ({ kickoffs: {} }),
      fetchWeekStarts: async () => ({ weekStarts: {} }),
    };
  };

  /* Kickoffs for exactly the teams that will have results, so the week reads complete. */
  const kickoffsForWeek = async (periodId) => {
    const { data } = await db
      .from("roster_slots").select("players(nfl_team)").eq("period_id", periodId);
    const out = {};
    for (const row of data ?? []) {
      if (row.players?.nfl_team) out[row.players.nfl_team] = "2026-10-18T17:00:00Z";
    }
    return out;
  };

  /* ------------------------------ the opt-in ------------------------------ */

  it("does nothing at all to a league that has not opted in", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: false });
    const before = await periodsOf();

    const r = await ops.scheduledWeeklyCycle(db, { now: THURSDAY });
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(r.body.considered).toBe(0);
    expect(await periodsOf()).toEqual(before);
  });

  /* ------------------------- Thursday: the schemes ------------------------ */

  it("processes schemes once the Thursday deadline has passed", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false });
    const period = await stage({ phase: "dealt" });

    const r = await ops.scheduledWeeklyCycle(db, { now: THURSDAY });
    expect(r.body.ok).toBe(true);
    expect(r.body.acted).toBe(1);

    const after = (await periodsOf()).find((p) => p.id === period.id);
    expect(after.phase).toBe("schemes-processed");
    /* Same as the button: scheme resolution locks the rosters, which is what opens the
     * stats window (see applyProcessSchemes, and OQ-12). */
    expect(after.roster_locked).toBe(true);
    expect(after.scheme_seed).toBeTruthy();
  });

  it("says so in the activity log, because nobody pressed anything", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false });
    await stage({ phase: "dealt" });

    await ops.scheduledWeeklyCycle(db, { now: THURSDAY });

    const { data: rows } = await db
      .from("events").select("text, type").eq("season_id", (await season()).id);
    expect(rows.some((r) => r.type === "auto" && /processed automatically/i.test(r.text))).toBe(true);
  });

  it("waits when the deadline has not come round yet", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false });
    const period = await stage({ phase: "dealt" });

    // Wednesday: dealt on Tuesday, Thursday 3am is still ahead.
    const r = await ops.scheduledWeeklyCycle(db, { now: Date.parse("2026-10-14T16:00:00Z") });
    expect(r.body.ok).toBe(true);
    expect(r.body.acted).toBe(0);
    expect(r.body.skipped).toBe(1);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("dealt");
  });

  it("does nothing twice - a second run in the same hour is a skip", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false });
    const period = await stage({ phase: "dealt" });

    await ops.scheduledWeeklyCycle(db, { now: THURSDAY });
    const { data: once } = await db.from("periods").select("*").eq("id", period.id).single();

    const again = await ops.scheduledWeeklyCycle(db, { now: THURSDAY + 3600 * 1000 });
    expect(again.body.acted).toBe(0);
    const { data: twice } = await db.from("periods").select("*").eq("id", period.id).single();
    expect(twice.scheme_seed).toBe(once.scheme_seed);
  });

  /* --------------------- Tuesday: finalize, then deal --------------------- */

  it("finalizes a finished week and deals the next one", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true, auto_pull_stats: false });
    const period = await stage({
      phase: "stats", roster_locked: true, nfl_week: 6, kickoffs: await kickoffsForWeek((await current()).id),
    });

    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: await feedAllDone(period.id) });
    expect(r.body.ok).toBe(true);
    expect(r.body.acted).toBe(1);

    const after = await periodsOf();
    expect(after.find((p) => p.id === period.id).phase).toBe("finalized");
    const next = after.find((p) => p.number === 3 && p.type === "week");
    expect(next).toBeTruthy();
    expect(next.phase).toBe("dealt");
    expect(next.deal_seed).toBeTruthy();
  });

  /* THE GUARD THAT MATTERS MOST. finalizePeriod will happily commit a week of zeros;
   * this is what stops an unattended one doing it while a game is still to be played. */
  it("REFUSES to finalize while a game of the week is unfinished", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const kickoffs = await kickoffsForWeek((await current()).id);
    const period = await stage({ phase: "stats", roster_locked: true, nfl_week: 6, kickoffs });

    const partial = {
      fetchGameResults: async () => ({ results: new Map() }), // nothing has finished
      fetchWeeklyStats: async () => ({ lines: [], stoppedEarly: false }),
    };
    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: partial });
    expect(r.body.ok).toBe(true);
    expect(r.body.acted).toBe(0);
    expect(r.body.leagues[0].why).toMatch(/not finished playing/);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("stats");
  });

  it("refuses when the week's kickoff times were never read", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const period = await stage({ phase: "stats", roster_locked: true, nfl_week: 6, kickoffs: {} });

    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: await feedAllDone(period.id) });
    expect(r.body.acted).toBe(0);
    expect(r.body.leagues[0].why).toMatch(/kickoff times/);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("stats");
  });

  it("refuses a week whose schemes were never processed", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const period = await stage({ phase: "dealt", kickoffs: await kickoffsForWeek((await current()).id) });

    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: await feedAllDone(period.id) });
    expect(r.body.acted).toBe(0);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("dealt");
  });

  /* THE STOP CONDITION. Nothing in the engine knows how long a regular season is, so
   * without this the clock would deal week 19, 20 and 21 into January. */
  it("finalizes week 18 but does not deal week 19", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const kickoffs = await kickoffsForWeek((await current()).id);
    const period = await stage({
      phase: "stats", roster_locked: true, nfl_week: 18, kickoffs,
    });

    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: await feedAllDone(period.id) });
    expect(r.body.ok).toBe(true);

    const after = await periodsOf();
    expect(after.find((p) => p.id === period.id).phase).toBe("finalized");
    const next = after.find((p) => p.number === 3 && p.type === "week");
    expect(next.phase).toBe("pre-deal"); // created, deliberately not dealt

    const { data: log } = await db.from("events").select("text").eq("season_id", (await season()).id);
    expect(log.some((l) => /last week of the regular season/i.test(l.text))).toBe(true);
  });

  it("does not repeat the end-of-season note on every hourly tick", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const kickoffs = await kickoffsForWeek((await current()).id);
    const period = await stage({ phase: "stats", roster_locked: true, nfl_week: 18, kickoffs });
    const feed = await feedAllDone(period.id);

    await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed });
    await ops.scheduledWeeklyCycle(db, { now: TUESDAY + 3600 * 1000, feed });

    const { data: log } = await db.from("events").select("text").eq("season_id", (await season()).id);
    expect(log.filter((l) => /last week of the regular season/i.test(l.text)).length).toBe(1);
  });

  /* THE CASE THAT SPLIT THE STEP IN TWO. A commissioner who finalizes himself on Monday
   * night leaves the week in `pre-deal` with nothing left to finalize. A job that could
   * only "finalize and then deal" would skip that league every Tuesday, forever, and
   * the league would simply never be dealt. */
  it("deals a week the commissioner finalized himself the night before", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const period = await current();
    // Week 2 finished by hand on Monday night; week 3 exists and is waiting.
    await db.from("periods")
      .update({ phase: "finalized", finalized_at: "2026-10-20T02:00:00Z" })
      .eq("id", period.id);
    const { data: season3 } = await db
      .from("periods").insert({
        season_id: (await season()).id, type: "week", number: 3, phase: "pre-deal", nfl_week: 7,
      }).select().single();

    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: await feedAllDone(period.id) });
    expect(r.body.ok).toBe(true);

    const { data: after } = await db.from("periods").select("*").eq("id", season3.id).single();
    expect(after.phase).toBe("dealt");
  });

  /* And NOT at 11pm on the Monday, because Scott asked for Tuesday morning. */
  it("does not deal on the Monday night the week ended", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const period = await current();
    await db.from("periods")
      .update({ phase: "finalized", finalized_at: "2026-10-20T02:00:00Z" })
      .eq("id", period.id);
    const { data: week3 } = await db
      .from("periods").insert({
        season_id: (await season()).id, type: "week", number: 3, phase: "pre-deal", nfl_week: 7,
      }).select().single();

    const mondayNight = Date.parse("2026-10-20T03:00:00Z"); // 11pm ET Monday
    await ops.scheduledWeeklyCycle(db, { now: mondayNight, feed: await feedAllDone(period.id) });

    const { data: after } = await db.from("periods").select("*").eq("id", week3.id).single();
    expect(after.phase).toBe("pre-deal");
  });

  /* -------------------------- the two together --------------------------- */

  /* A Tuesday run deals a fresh week, whose `dealt_at` is NOW - so the scheme step,
   * which runs second, must correctly leave it alone rather than processing schemes
   * that were submitted seconds ago. */
  it("does not process the schemes of a week it just dealt", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: true });
    const kickoffs = await kickoffsForWeek((await current()).id);
    const period = await stage({ phase: "stats", roster_locked: true, nfl_week: 6, kickoffs });

    await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: await feedAllDone(period.id) });

    const next = (await periodsOf()).find((p) => p.number === 3 && p.type === "week");
    expect(next.phase).toBe("dealt");
    expect(next.roster_locked).toBe(false);
  });

  /* ---------------- 2026-11-24: the week that was skipped ---------------- */

  /* THE INCIDENT. The clock checked that Week 11 was ready, then spent a while reading
   * results and pulling stats. Meanwhile Week 11 was finalized by somebody else, so when
   * the clock re-read the league the current week was an UNDEALT Week 12 - and it
   * finalized that: every team 0, the tiebreakers naming a winner, and then it dealt
   * Week 13. Reproduced here with the commissioner pressing Finalize while the clock is
   * inside its results read. */
  it("NEVER finalizes a week other than the one it checked", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true, auto_pull_stats: false });
    const kickoffs = await kickoffsForWeek((await current()).id);
    const period = await stage({ phase: "stats", roster_locked: true, nfl_week: 6, kickoffs });
    const done = await feedAllDone(period.id);
    const token = await asCommissioner();

    let pressed = false;
    const feed = {
      ...done,
      fetchGameResults: async (args) => {
        if (!pressed) {
          pressed = true;
          const byHand = await finalize(leagueId, { feed: done });
          expect(byHand.status).toBe(200);
        }
        return done.fetchGameResults(args);
      },
    };

    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed });
    expect(r.body.ok).toBe(true);

    const after = await periodsOf();
    expect(after.find((p) => p.id === period.id).phase).toBe("finalized");
    const week3 = after.find((p) => p.type === "week" && p.number === 3);
    /* Week 3 is the next week: dealt by the clock's deal step, NOT finalized. */
    expect(week3.phase).toBe("dealt");
    expect(after.some((p) => p.type === "week" && p.number === 4)).toBe(false);

    const { data: results } = await db.from("period_results").select("id").eq("period_id", week3.id);
    expect(results).toEqual([]);
  });

  /* The same gap in the deal step, and the table mismatch of Nov 10 onwards: a second
   * run that re-read a week already dealt used to deal it again and keep the second
   * roster, while the managers had been emailed the first. */
  it("NEVER deals a week that was dealt while it was refreshing the pool", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true });
    const period = await current();
    await db.from("periods")
      .update({ phase: "finalized", finalized_at: "2026-10-20T02:00:00Z" })
      .eq("id", period.id);
    const { data: week3 } = await db
      .from("periods").insert({
        season_id: (await season()).id, type: "week", number: 3, phase: "pre-deal", nfl_week: 7,
      }).select().single();

    const plain = await feedAllDone(period.id);
    let seedSeenByOther = null;
    const feed = {
      ...plain,
      /* The pool refresh is the slow read before a deal. While it is in flight, another
       * run deals the same week. */
      fetchDepthChart: async () => {
        if (seedSeenByOther == null) {
          seedSeenByOther = "pending";
          await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: plain });
          const { data } = await db.from("periods").select("deal_seed").eq("id", week3.id).single();
          seedSeenByOther = data.deal_seed;
        }
        throw new Error("feed down");
      },
    };

    const r = await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed });
    expect(r.body.ok).toBe(true);
    const { data: after } = await db.from("periods").select("*").eq("id", week3.id).single();
    expect(after.phase).toBe("dealt");
    expect(seedSeenByOther).toBeTruthy();
    expect(after.deal_seed).toBe(seedSeenByOther);
  });

  /* finalized_at is stamped after the blob is written and decompose cannot carry it, so
   * every later blob write used to wipe it - and dealWindowOpen reads it. */
  it("keeps a finished week's finalized_at through the next deal", async () => {
    await setSwitches({ auto_process_schemes: false, auto_advance_week: true, auto_pull_stats: false });
    const kickoffs = await kickoffsForWeek((await current()).id);
    const period = await stage({ phase: "stats", roster_locked: true, nfl_week: 6, kickoffs });

    await ops.scheduledWeeklyCycle(db, { now: TUESDAY, feed: await feedAllDone(period.id) });

    const after = await periodsOf();
    expect(after.find((p) => p.number === 3).phase).toBe("dealt");
    expect(after.find((p) => p.id === period.id).finalized_at).toBeTruthy();
  });

  /* THE REPAIR for a league it already happened to (scripts/repair-skipped-week.mjs).
   * Week 2 is finished properly; Week 3 is then finalized while still undealt - the bug,
   * done by hand since the code no longer allows it - and Week 4 is dealt. The repair
   * must leave the league exactly where it was after Week 2, ready to deal Week 3. */
  const stageSkippedWeek = async () => {
    const token = await asCommissioner();
    await stage({ phase: "stats", roster_locked: true, nfl_week: 6 });
    expect((await finalize(leagueId)).status).toBe(200);
    const totals = async () => {
      const { data } = await db.from("team_totals")
        .select("team_id, scope, standings_points, week_wins, coach_wins, total_tds, total_yards, best_player")
        /* Two rows per team (regular and playoff), so order by both: by team alone, the
         * database is free to return each pair either way round. */
        .eq("season_id", (await season()).id).order("team_id").order("scope");
      return data;
    };
    const afterWeek2 = await totals();

    const rows = await fetchLeagueRows(db, leagueId);
    const bogus = finalizeCurrentPeriod(hydrate(rows));
    await persistBlob(db, rows, bogus.state, { leagueKey: "demo", year: rows.seasons[0].year });
    const week3 = (await periodsOf()).find((p) => p.number === 3);
    await db.from("periods").update({ phase: "finalized", finalized_at: new Date().toISOString() }).eq("id", week3.id);
    expect((await deal(leagueId, { refresh: false })).status).toBe(200);
    expect((await periodsOf()).find((p) => p.number === 4).phase).toBe("dealt");
    expect(await totals()).not.toEqual(afterWeek2);
    return { token, totals, afterWeek2, week3 };
  };

  it("the repair puts a skipped week back exactly as it was, ready to deal", async () => {
    const { token, totals, afterWeek2, week3 } = await stageSkippedWeek();

    const dry = await repairSkippedWeek(db, { leagueId, week: 3, log: () => {} });
    expect(dry.ok).toBe(true);
    expect((await periodsOf()).some((p) => p.number === 4)).toBe(true); // dry run wrote nothing

    const out = await repairSkippedWeek(db, { leagueId, week: 3, apply: true, log: () => {} });
    expect(out.ok).toBe(true);

    const after = await periodsOf();
    expect(after.some((p) => p.number === 4)).toBe(false);
    const w3 = after.find((p) => p.number === 3);
    expect(w3.id).toBe(week3.id);
    expect(w3.phase).toBe("pre-deal");
    expect(w3.finalized_at).toBeNull();
    const { data: results } = await db.from("period_results").select("id").eq("period_id", w3.id);
    expect(results).toEqual([]);
    expect(await totals()).toEqual(afterWeek2);

    // And Week 3 deals as normal.
    expect((await deal(leagueId, { refresh: false })).status).toBe(200);
    expect((await periodsOf()).find((p) => p.number === 3).phase).toBe("dealt");
  });

  it("the repair refuses a league that does not look like the incident", async () => {
    // The demo league as seeded: Week 2 in play, nothing skipped.
    const before = await periodsOf();
    const out = await repairSkippedWeek(db, { leagueId, week: 1, apply: true, log: () => {} });
    expect(out.ok).toBe(false);
    expect(await periodsOf()).toEqual(before);
  });

  /* THE CHECKER (server/leagueCheck.js) on the same incident: it finds it, records it
   * once, and clears it once the league is repaired. It emails nobody (2026-11-30). */
  it("the league checker finds the skipped week, records it once, and clears it after the repair", async () => {
    await db.from("league_alerts").delete().eq("league_id", leagueId);
    await stageSkippedWeek();
    const feed = { fetchSeasonGames: async () => ({ games: [] }) };
    const env = { ...process.env, RESEND_API_KEY: "" };

    const first = await scheduledLeagueCheck(db, { feed, env });
    expect(first.ok).toBe(true);
    const { data: open } = await db.from("league_alerts").select("*").eq("league_id", leagueId).is("resolved_at", null);
    expect(open.map((a) => a.kind)).toContain("empty_week");
    expect(open.find((a) => a.kind === "empty_week").message).toMatch(/Week 3 .*every team on 0/);

    expect(first.new).toBeGreaterThan(0);

    // A second hour: still open, the same alert rather than a second one.
    const second = await scheduledLeagueCheck(db, { feed, env });
    expect(second.new).toBe(0);
    const { data: again } = await db.from("league_alerts").select("id").eq("league_id", leagueId).eq("kind", "empty_week");
    expect(again).toHaveLength(1);

    // Repaired: the alert is resolved on the next run.
    expect((await repairSkippedWeek(db, { leagueId, week: 3, apply: true, log: () => {} })).ok).toBe(true);
    await scheduledLeagueCheck(db, { feed, env });
    const { data: after } = await db.from("league_alerts").select("resolved_at").eq("league_id", leagueId).eq("kind", "empty_week");
    expect(after[0].resolved_at).toBeTruthy();
    await db.from("league_alerts").delete().eq("league_id", leagueId);
  });

  it("the league checker is unreachable from a browser", async () => {
    await db.from("league_alerts").insert({ league_id: leagueId, kind: "probe", key: "x", message: "probe" });
    const anon = createClient(dbUrl, dbPublishable, { auth: { persistSession: false } });
    const { data } = await anon.from("league_alerts").select("*");
    expect(data ?? []).toEqual([]);
    await db.from("league_alerts").delete().eq("league_id", leagueId).eq("kind", "probe");
  });

  /* OQ-40. A week with a Wednesday game closes schemes at 3am Wednesday. */
  it("processes a Wednesday-game week's schemes at 3am Wednesday", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false });
    const period = await stage({
      phase: "dealt",
      kickoffs: { "Dallas Cowboys": { at: "2026-10-14T23:15:00Z", opp: "NYG", home: true } },
    });

    // 3:30am Eastern Wednesday, the morning after the Tuesday deal.
    const r = await ops.scheduledWeeklyCycle(db, { now: Date.parse("2026-10-14T07:30:00Z") });
    expect(r.body.acted).toBe(1);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("schemes-processed");
  });

  it("leaves an ordinary week's schemes alone on Wednesday", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false });
    const period = await stage({
      phase: "dealt",
      kickoffs: { "Dallas Cowboys": { at: "2026-10-16T00:15:00Z", opp: "NYG", home: true } }, // Thu 8:15pm ET
    });
    const r = await ops.scheduledWeeklyCycle(db, { now: Date.parse("2026-10-14T07:30:00Z") });
    expect(r.body.acted).toBe(0);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("dealt");
  });

  /* ------------------------------ the switch ------------------------------ */

  /* Off the commissioner's screen since 2026-12-10 (OQ-41): every league runs on the
   * clock, and only a site admin can switch it, from the console's Tools tab. */
  const CLOCK_ADMIN = "clock-admin@example.test";
  const asClockAdmin = async () => {
    const acct = await accountFor(CLOCK_ADMIN);
    await db.from("site_admins").upsert({ email: CLOCK_ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  afterAll(async () => { await db.from("site_admins").delete().eq("email", CLOCK_ADMIN); });

  it("only a site admin can switch the clock, and it reaches the browser", async () => {
    expect(ops.setAutoCycle).toBeUndefined();
    const manager = await asManager(T1);
    const commissioner = await asCommissioner();
    for (const accountToken of [manager, commissioner, undefined]) {
      expect((await ops.adminSetClock(db, { leagueId, accountToken, processSchemes: true })).status).toBe(403);
    }

    await setSwitches({ auto_process_schemes: false, auto_advance_week: false });
    const accountToken = await asClockAdmin();
    const r = await ops.adminSetClock(db, { leagueId, accountToken, processSchemes: true, advanceWeek: true });
    expect(r.status).toBe(200);
    expect(r.body.view._meta.autoProcessSchemes).toBe(true);
    expect(r.body.view._meta.autoAdvanceWeek).toBe(true);

    // The league is told an admin did it, never which one; admin_actions knows.
    const log = r.body.view.activityLog;
    expect(log.some((e) => /^A Week to Week admin changed the league's clock: on - process schemes/.test(e.text))).toBe(true);
    expect(log.some((e) => e.text.includes(CLOCK_ADMIN))).toBe(false);
    const { data: pressed } = await db.from("admin_actions").select("admin_email, action").eq("league_id", leagueId).eq("action", "clock");
    expect(pressed.some((p) => p.admin_email === CLOCK_ADMIN)).toBe(true);

    const off = await ops.adminSetClock(db, { leagueId, accountToken, processSchemes: false, advanceWeek: false });
    expect(off.body.view._meta.autoProcessSchemes).toBe(false);
    expect(off.body.view._meta.autoAdvanceWeek).toBe(false);
  });

  it("changes only what it was sent, says nothing when nothing changed, and refuses junk", async () => {
    const accountToken = await asClockAdmin();
    await setSwitches({ auto_process_schemes: true, auto_advance_week: true });
    const r = await ops.adminSetClock(db, { leagueId, accountToken, advanceWeek: false });
    expect(r.body.view._meta.autoProcessSchemes).toBe(true);
    expect(r.body.view._meta.autoAdvanceWeek).toBe(false);

    const count = async () => (await db.from("admin_actions").select("id").eq("league_id", leagueId).eq("action", "clock")).data.length;
    const before = await count();
    await ops.adminSetClock(db, { leagueId, accountToken, processSchemes: true });
    expect(await count()).toBe(before);

    expect((await ops.adminSetClock(db, { leagueId, accountToken, processSchemes: "yes" })).status).toBe(400);
    expect((await ops.adminSetClock(db, { accountToken, processSchemes: true })).status).toBe(400);
  });

  /* The time zone's own setting (2026-12-01), separate from the clock switches. */
  it("setTimeZone is commissioner-only, changes only the zone, and refuses a made-up one", async () => {
    const manager = await asManager(T1);
    expect((await ops.setTimeZone(db, { leagueId, token: manager, tz: "America/Denver" })).status).toBe(403);

    const token = await asCommissioner();
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false });
    const r = await ops.setTimeZone(db, { leagueId, token, tz: "America/Denver" });
    expect(r.status).toBe(200);
    expect(r.body.view._meta.tz).toBe("America/Denver");
    expect(r.body.view._meta.autoProcessSchemes).toBe(true);
    expect(r.body.view._meta.autoAdvanceWeek).toBe(false);

    expect((await ops.setTimeZone(db, { leagueId, token, tz: "Mars/Olympus_Mons" })).status).toBe(400);
    expect((await ops.setTimeZone(db, { leagueId, token })).status).toBe(400);
  });

  /* Refused at the door rather than three hours later inside a cron, where the only
   * symptom would be a league that quietly stopped advancing. */
  it("refuses a timezone the runtime cannot use", async () => {
    const token = await asCommissioner();
    const r = await ops.setTimeZone(db, { leagueId, token, tz: "Mars/Olympus_Mons" });
    expect(r.status).toBe(400);
  });

  /* A league in California should not have its schemes processed at midnight because
   * the deadline was written in Eastern. */
  it("keeps the deadline in the league's own timezone", async () => {
    await setSwitches({ auto_process_schemes: true, auto_advance_week: false, tz: "America/Los_Angeles" });
    const period = await stage({ phase: "dealt" });

    // 3:30am Eastern on Thursday is 12:30am Pacific - the Pacific deadline is hours off.
    const early = await ops.scheduledWeeklyCycle(db, { now: Date.parse("2026-10-15T07:30:00Z") });
    expect(early.body.acted).toBe(0);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("dealt");

    // 3:30am Pacific.
    const due = await ops.scheduledWeeklyCycle(db, { now: Date.parse("2026-10-15T10:30:00Z") });
    expect(due.body.acted).toBe(1);
    expect((await periodsOf()).find((p) => p.id === period.id).phase).toBe("schemes-processed");
  });
});

/* ============================================================================
 *  TABLE MODE - issue #75, OQ-30.
 *
 *  A table is created with seats, its dealer sits at it, people join by an invite that
 *  names no team, and each player chooses hand by hand whether to be dealt in. What is
 *  asserted here is the part only the server can promise: seats are a hard limit, the
 *  door closes at the deal, and nobody but the player (or the dealer) moves their seat.
 * ==========================================================================*/

gate()("table mode", () => {
  beforeEach(() => resetDemo());
  const NAME = "Test Table";
  const cleanup = async () => { await db.from("leagues").delete().eq("name", NAME); };

  /** A table with a dealer, plus `joiners` players who redeemed its invite. */
  async function makeTable(seats, joiners = 0) {
    const dealer = await makeAccount("dealer-" + Math.random().toString(36).slice(2) + "@example.test");
    const made = await ops.createLeague(db, { now: inSeason(),
      accountToken: dealer.token, name: NAME, year: 2033, mode: "table", seats, teamName: "The House",
    });
    expect(made.body).toMatchObject({ ok: true });
    const id = made.body.leagueId;
    const inv = await ops.createInvite(db, { leagueId: id, token: dealer.token, teamId: null, role: "manager" });
    expect(inv.status).toBe(200);
    const players = [];
    for (let i = 0; i < joiners; i += 1) {
      const acct = await makeAccount("joiner" + i + "-" + Math.random().toString(36).slice(2) + "@example.test");
      const r = await ops.redeemInvite(db, { code: inv.body.code, accountToken: acct.token });
      players.push({ ...acct, status: r.status, body: r.body });
    }
    const view = async () => hydrate(await fetchLeagueRows(db, id));
    return { id, dealer, code: inv.body.code, players, view };
  }

  const legacyOf = async (leagueId, token) => (await ops.whoami(db, { leagueId, token })).body.teamId;

  it("is created with its seats, and seats its dealer", async () => {
    const t = await makeTable(6);
    const { data: league } = await db.from("leagues").select("mode, table_seats").eq("id", t.id).single();
    expect(league).toEqual({ mode: "table", table_seats: 6 });

    const v = await t.view();
    expect(v._meta.mode).toBe("table");
    expect(v.teams.map((x) => x.name)).toEqual(["The House"]);

    const me = await ops.whoami(db, { leagueId: t.id, token: t.dealer.token });
    expect(me.body.role).toBe("commissioner");
    expect(me.body.teamId).toBe(v.teams[0].id);
    await cleanup();
  });

  /* OQ-39 (Scott, 2026-11-12): 12, not 13. */
  it("refuses a hand size outside 2 to 12, and a season is still a season", async () => {
    const { token } = await makeAccount("seats-" + Math.random().toString(36).slice(2) + "@example.test");
    for (const seats of [1, 13, "lots", null]) {
      const r = await ops.createLeague(db, { now: inSeason(), accountToken: token, name: NAME, year: 2033, mode: "table", seats });
      expect(r.status).toBe(400);
    }
    const season = await ops.createLeague(db, { now: inSeason(), accountToken: token, name: NAME, year: 2033 });
    const { data } = await db.from("leagues").select("mode, table_seats").eq("id", season.body.leagueId).single();
    expect(data).toEqual({ mode: "season", table_seats: null });
    await cleanup();
  });

  /* Scott, 2026-12-16 (replacing OQ-39's line): the size counts MEMBERS. The invite fills
   * the league and then says it is full - there is no line to join - and whoever joins
   * mid-week is in from the next week dealt. A refusal does not use the invite up. */
  it("fills the league from the invite, then refuses - and a mid-week joiner is in from next week", async () => {
    const t = await makeTable(3, 4);
    expect(t.players.map((p) => p.status)).toEqual([200, 200, 409, 409]);
    expect(t.players[2].body.reason).toBe("full");
    expect(t.players[2].body.error).toMatch(/full - all 3 spots/);

    const v = await t.view();
    expect(v.teams).toHaveLength(3);
    const joiners = await Promise.all(t.players.slice(0, 2).map((p) => legacyOf(t.id, p.token)));
    expect(joiners.map((id) => v._meta.seats[id])).toEqual(["seated", "seated"]);
    expect(lobbyLine(v)).toEqual([]);

    const dealt = await deal(t.id, { refresh: false });
    expect(dealt.status).toBe(200);
    expect(dealt.body.view._meta.seatedTeamIds).toEqual([v.teams[0].id, ...joiners]);

    // Room for one more, mid-week: they join, are not in this week, are in the next.
    expect((await ops.setTableSeats(db, { leagueId: t.id, token: t.dealer.token, seats: 4 })).status).toBe(200);
    const late = await ops.redeemInvite(db, { code: t.code, accountToken: t.players[2].token });
    expect(late.status).toBe(200);
    const lateTeam = await legacyOf(t.id, t.players[2].token);
    const after = await t.view();
    expect(after._meta.seats[lateTeam]).toBe("seated");
    expect(periodTeamIds(after)).not.toContain(lateTeam);
    expect(nextHandTeamIds(after)).toContain(lateTeam);
    await cleanup();
  });

  it("will not let a table invite name a team", async () => {
    const t = await makeTable(4);
    const v = await t.view();
    const r = await ops.createInvite(db, { leagueId: t.id, token: t.dealer.token, teamId: v.teams[0].id, role: "manager" });
    expect(r.status).toBe(400);
    await cleanup();
  });

  it("lets a player sit out, but not move somebody else", async () => {
    const t = await makeTable(4, 2);
    const [a, b] = t.players;
    const aTeam = await legacyOf(t.id, a.token);
    const bTeam = await legacyOf(t.id, b.token);

    const mine = await ops.setSeat(db, { leagueId: t.id, token: a.token, teamId: aTeam, seat: "sitting_out" });
    expect(mine.status).toBe(200);
    expect(periodTeamIds(mine.body.view)).not.toContain(aTeam);

    const theirs = await ops.setSeat(db, { leagueId: t.id, token: a.token, teamId: bTeam, seat: "left" });
    expect(theirs.status).toBe(403);

    // The dealer can unseat anybody.
    const unseat = await ops.setSeat(db, { leagueId: t.id, token: t.dealer.token, teamId: bTeam, seat: "left" });
    expect(unseat.status).toBe(200);
    await cleanup();
  });

  it("deals only the seated, and the hand keeps its players whatever happens next", async () => {
    const t = await makeTable(5, 3);
    const teams = await Promise.all(t.players.map((p) => legacyOf(t.id, p.token)));
    await ops.setSeat(db, { leagueId: t.id, token: t.players[2].token, teamId: teams[2], seat: "sitting_out" });

    const dealt = await deal(t.id, { refresh: false });
    expect(dealt.status).toBe(200);
    const inHand = dealt.body.view._meta.seatedTeamIds;
    expect(inHand).toHaveLength(3); // the dealer and two of the three
    expect(inHand).not.toContain(teams[2]);
    expect(dealt.body.view.teams.find((x) => x.id === teams[2]).roster).toBeNull();

    // Sitting out mid-hand changes the NEXT hand, not this one.
    await ops.setSeat(db, { leagueId: t.id, token: t.players[0].token, teamId: teams[0], seat: "sitting_out" });
    expect((await t.view())._meta.seatedTeamIds).toEqual(inHand);

    // A commissioner's team save mid-hand cannot rewrite the hand.
    const replaced = await ops.addTeam(db, { leagueId: t.id, token: t.dealer.token, name: "Late Arrival" });
    expect(replaced.status).toBe(200);
    expect(replaced.body.view._meta.seatedTeamIds).toEqual(inHand);

    // And the player who sat out before the deal has no scheme to play.
    const scheme = await ops.submitScheme(db, {
      leagueId: t.id, token: t.players[2].token, teamId: teams[2], scheme: { type: "noaction" },
    });
    expect(scheme.status).toBe(409);
    await cleanup();
  });

  it("will not deal a hand of one", async () => {
    const t = await makeTable(4, 1);
    const me = await legacyOf(t.id, t.players[0].token);
    await ops.setSeat(db, { leagueId: t.id, token: t.players[0].token, teamId: me, seat: "sitting_out" });
    const r = await deal(t.id, { refresh: false });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/at least 2/);
    await cleanup();
  });

  /* Scott, 2026-12-16: sitting out keeps your spot. I'm Back puts you straight back in -
   * even in a full league - and the old "waiting" request means the same. Leaving gives
   * the spot up: coming back then needs one open. */
  it("keeps a sitter's spot, lets them straight back in, and makes a leaver wait for a spot", async () => {
    const t = await makeTable(3, 2);
    const [a, b] = t.players;
    const aTeam = await legacyOf(t.id, a.token);
    const bTeam = await legacyOf(t.id, b.token);

    // Full league, a sits out - nobody new can take the spot.
    expect((await ops.setSeat(db, { leagueId: t.id, token: a.token, teamId: aTeam, seat: "sitting_out" })).status).toBe(200);
    const stranger = await makeAccount("stranger-" + Math.random().toString(36).slice(2) + "@example.test");
    expect((await ops.redeemInvite(db, { code: t.code, accountToken: stranger.token })).body.reason).toBe("full");
    const back = await ops.setSeat(db, { leagueId: t.id, token: a.token, teamId: aTeam, seat: "seated" });
    expect(back.status).toBe(200);
    expect(back.body.view._meta.seats[aTeam]).toBe("seated");

    // The commissioner can sit b out and put them back, and "waiting" means come back in.
    expect((await ops.setSeat(db, { leagueId: t.id, token: t.dealer.token, teamId: bTeam, seat: "sitting_out" })).status).toBe(200);
    const putBack = await ops.setSeat(db, { leagueId: t.id, token: b.token, teamId: bTeam, seat: "waiting" });
    expect(putBack.status).toBe(200);
    expect(putBack.body.view._meta.seats[bTeam]).toBe("seated");
    expect(lobbyLine(putBack.body.view)).toEqual([]);

    // a leaves; the spot goes to the stranger; a cannot come back until one opens.
    await ops.setSeat(db, { leagueId: t.id, token: a.token, teamId: aTeam, seat: "left" });
    expect((await ops.redeemInvite(db, { code: t.code, accountToken: stranger.token })).status).toBe(200);
    const refused = await ops.setSeat(db, { leagueId: t.id, token: a.token, teamId: aTeam, seat: "seated" });
    expect(refused.status).toBe(409);
    expect(refused.body.reason).toBe("full");
    expect((await t.view()).teams.map((x) => x.id)).toContain(aTeam); // record kept
    await cleanup();
  });

  /* Scott, 2026-12-01: "if I originally set 10 teams, but now want an 11th, I should be
   * able to add max up to 12". Since 2026-12-16 the number is the league size: never
   * below the members, and a player sitting out still counts. */
  it("lets the commissioner change the league size, never below the members, and only them", async () => {
    const t = await makeTable(3, 2);
    const [a, b] = t.players;
    const bTeam = await legacyOf(t.id, b.token);

    expect((await ops.setTableSeats(db, { leagueId: t.id, token: a.token, seats: 4 })).status).toBe(403);
    expect((await ops.setTableSeats(db, { leagueId: t.id, token: t.dealer.token, seats: 13 })).status).toBe(400);
    expect((await ops.setTableSeats(db, { leagueId: t.id, token: t.dealer.token, seats: 1 })).status).toBe(400);

    const tooLow = await ops.setTableSeats(db, { leagueId: t.id, token: t.dealer.token, seats: 2 });
    expect(tooLow.status).toBe(409);
    expect(tooLow.body.reason).toBe("seated");

    // Sitting out keeps the spot, so it still counts...
    await ops.setSeat(db, { leagueId: t.id, token: b.token, teamId: bTeam, seat: "sitting_out" });
    expect((await ops.setTableSeats(db, { leagueId: t.id, token: t.dealer.token, seats: 2 })).status).toBe(409);
    // ...leaving gives it up.
    await ops.setSeat(db, { leagueId: t.id, token: b.token, teamId: bTeam, seat: "left" });
    const lowered = await ops.setTableSeats(db, { leagueId: t.id, token: t.dealer.token, seats: 2 });
    expect(lowered.status).toBe(200);
    expect(lowered.body.view._meta.tableSeats).toBe(2);

    const raised = await ops.setTableSeats(db, { leagueId: t.id, token: t.dealer.token, seats: 5 });
    expect(raised.status).toBe(200);
    expect(raised.body.view._meta.tableSeats).toBe(5);
    await cleanup();
  });

  /* The fill choice went with the line (2026-12-16). Creation still takes and checks it,
   * so a stale client cannot write nonsense, but nothing reads it. */
  it("still checks a fill choice sent at creation, and defaults it", async () => {
    const dealer = await makeAccount("fill-" + Math.random().toString(36).slice(2) + "@example.test");
    const bad = await ops.createLeague(db, { now: inSeason(), accountToken: dealer.token, name: NAME, year: 2033, mode: "table", seats: 4, fill: "dice" });
    expect(bad.status).toBe(400);
    const plain = await ops.createLeague(db, { now: inSeason(), accountToken: dealer.token, name: NAME, year: 2034, mode: "table", seats: 4 });
    expect(plain.status).toBe(200);
    expect(hydrate(await fetchLeagueRows(db, plain.body.leagueId))._meta.tableFill).toBe("line");
    await cleanup();
  });

  /* A league made under OQ-39 may still have somebody in line. They go in front first
   * as the week has room - whatever Hold Back or I'm In said - and cannot push past it. */
  it("deals in what is left of the old line, front first, Hold Back or not", async () => {
    const t = await makeTable(4, 3);
    const ids = await Promise.all(t.players.map((p) => legacyOf(t.id, p.token)));
    await db.from("teams").update({ seat: "waiting", lobby_order: 1, lobby_hold: true }).eq("league_id", t.id).eq("legacy_id", ids[2]);
    await db.from("teams").update({ seat: "waiting", lobby_order: 2, lobby_ready: false }).eq("league_id", t.id).eq("legacy_id", ids[1]);
    await db.from("leagues").update({ table_fill: "dealer" }).eq("id", t.id);
    const v = await t.view();
    expect(lobbyLine(v)).toEqual([ids[2], ids[1]]);
    expect(autoSeatIds(v)).toEqual([ids[2], ids[1]]);

    // A player in line cannot seat themselves; the deal does it.
    expect((await ops.setSeat(db, { leagueId: t.id, token: t.players[2].token, teamId: ids[2], seat: "seated" })).status).toBe(409);
    const dealt = await deal(t.id, { refresh: false });
    expect(dealt.status).toBe(200);
    expect(dealt.body.view._meta.seatedTeamIds).toEqual(expect.arrayContaining([ids[1], ids[2]]));
    expect(lobbyLine(dealt.body.view)).toEqual([]);
    await cleanup();
  });

  it("removes a player from the table and the league, keeps their record, and gives it back on a new invite", async () => {
    const t = await makeTable(3, 2);
    const [a] = t.players;
    const aTeam = await legacyOf(t.id, a.token);

    // Not the dealer's own seat.
    const own = await legacyOf(t.id, t.dealer.token);
    expect((await ops.removeFromTable(db, { leagueId: t.id, token: t.dealer.token, teamId: own })).status).toBe(400);
    expect((await ops.removeFromTable(db, { leagueId: t.id, token: a.token, teamId: aTeam })).status).toBe(403);

    const gone = await ops.removeFromTable(db, { leagueId: t.id, token: t.dealer.token, teamId: aTeam });
    expect(gone.status).toBe(200);
    expect(gone.body.view._meta.seats[aTeam]).toBe("left");
    expect(gone.body.view._meta.lobby[aTeam].removed).toBe(true);
    expect(gone.body.view.teams.map((x) => x.id)).toContain(aTeam); // the record stays
    expect((await ops.whoami(db, { leagueId: t.id, token: a.token })).status).not.toBe(200);

    // The dealer cannot put them back in line - they come back by redeeming the invite.
    expect((await ops.setSeat(db, { leagueId: t.id, token: t.dealer.token, teamId: aTeam, seat: "waiting" })).status).toBe(409);
    const back = await ops.redeemInvite(db, { code: t.code, accountToken: a.token });
    expect(back.status).toBe(200);
    expect(await legacyOf(t.id, a.token)).toBe(aTeam);
    const v = await t.view();
    expect(v._meta.seats[aTeam]).toBe("seated"); // straight in - the removal opened the spot
    expect(v._meta.lobby[aTeam].removed).toBe(false);
    await cleanup();
  });

  it("lets a player removed mid-hand play it out, and takes their membership at the finalize", async () => {
    const t = await makeTable(3, 2);
    const [a] = t.players;
    const aTeam = await legacyOf(t.id, a.token);
    const dealt = await deal(t.id, { refresh: false });
    expect(dealt.body.view._meta.seatedTeamIds).toContain(aTeam);

    const gone = await ops.removeFromTable(db, { leagueId: t.id, token: t.dealer.token, teamId: aTeam });
    expect(gone.status).toBe(200);
    // Still in this hand, and still a member while it plays out...
    expect(gone.body.view._meta.seatedTeamIds).toContain(aTeam);
    expect((await ops.whoami(db, { leagueId: t.id, token: a.token })).status).toBe(200);
    // ...but not in the next one.
    expect(nextHandTeamIds(gone.body.view)).not.toContain(aTeam);

    // The spot is open now, mid-week (Scott, 2026-12-16): a new team joins today and is
    // in from the next week, while the removed team plays this one out.
    const fresh = await makeAccount("fresh-" + Math.random().toString(36).slice(2) + "@example.test");
    expect((await ops.redeemInvite(db, { code: t.code, accountToken: fresh.token })).status).toBe(200);
    const freshTeam = await legacyOf(t.id, fresh.token);
    const midWeek = await t.view();
    expect(midWeek._meta.seatedTeamIds).toContain(aTeam);
    expect(midWeek._meta.seatedTeamIds).not.toContain(freshTeam);
    expect(nextHandTeamIds(midWeek)).toContain(freshTeam);

    expect((await runSchemes(t.id)).status).toBe(200);
    const fin = await finalize(t.id);
    expect(fin.status).toBe(200);
    expect((await ops.whoami(db, { leagueId: t.id, token: a.token })).status).not.toBe(200);
    expect(tableRecord(fin.body.view).find((r) => r.teamId === aTeam)).toMatchObject({ played: 1, removed: true });
    await cleanup();
  });

  it("has no seats to change in a season", async () => {
    const token = await asManager(T1);
    const r = await ops.setSeat(db, { leagueId, token, teamId: T1, seat: "sitting_out" });
    expect(r.status).toBe(400);
  });
});

/* OQ-31: the weekly recap. Written by the server at finalize, from moves it records when
 * the schemes run, and handed to every reader in `_meta.recaps`. Nothing in the game reads
 * it - these tests are about it being written, kept, and never getting in the way. */
gate()("OQ-31: the weekly recap", () => {
  beforeEach(() => resetDemo());

  const periodRow = async (number) => {
    const { data: season } = await db.from("seasons").select("id").eq("league_id", leagueId).maybeSingle();
    const { data } = await db.from("periods").select("*").eq("season_id", season.id).eq("type", "week").eq("number", number).maybeSingle();
    return data;
  };

  it("finalize writes one recap per team, and the league read hands them back", async () => {
    const token = await asCommissioner();
    const fin = await finalize(leagueId);
    expect(fin.status).toBe(200);

    const week2 = await periodRow(2);
    const { data: rows } = await db.from("weekly_recaps").select("*").eq("period_id", week2.id);
    const teams = fin.body.view.teams.length;
    expect(rows.length).toBe(teams);
    rows.forEach((r) => {
      expect(r.league_id).toBe(leagueId);
      expect(typeof r.recap.headline).toBe("string");
      expect(r.recap.week).toBe(2);
      expect(JSON.stringify(r.recap)).not.toMatch(/\{\w+\}/);
    });

    /* The demo's Week 2 schemes ran before moves were recorded, so nobody knows who sat
     * one out - and the recap must not say anyone did. */
    rows.forEach((r) => expect(r.recap.notes.map((n) => n.title)).not.toContain("No scheme"));

    // The places and scores are the week's real result, not a second calculation.
    const results = fin.body.view.weeklyResults.filter((r) => r.period.type === "week" && r.period.number === 2);
    const box = fin.body.view._meta.recaps;
    expect(box.week).toBe(2);
    results.forEach((res) => {
      expect(box.byTeam[res.teamId].place).toBe(res.rank);
      expect(box.byTeam[res.teamId].score).toBe(res.rawScore);
    });

    // The deck is kept, so next week does not repeat a line.
    const { data: season } = await db.from("seasons").select("recap_deck").eq("league_id", leagueId).maybeSingle();
    expect(Object.keys(season.recap_deck.used || {}).length).toBeGreaterThan(0);

    // And a plain re-read carries them too.
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    expect(view._meta.recaps.week).toBe(2);
  });

  it("records what a steal did when schemes run, and the next recap uses it without repeating a line", async () => {
    const token = await asCommissioner();
    await finalize(leagueId);                  // week 2 -> week 3
    const dealt = await deal(leagueId, { refresh: false });
    expect(dealt.status).toBe(200);

    const mgr = await asManager(T1);
    const qb = dealt.body.view.teams.find((t) => t.id === T1).roster.starters.QB;
    expect((await ops.submitScheme(db, {
      leagueId, token: mgr, teamId: T1, scheme: { type: "steal", position: "QB", playerId: qb },
    })).status).toBe(200);

    const proc = await runSchemes(leagueId);
    expect(proc.status).toBe(200);
    const week3 = await periodRow(3);
    const steal = (week3.scheme_moves || []).find((m) => m.teamId === T1);
    expect(steal).toBeTruthy();
    expect(steal.type).toBe("steal");
    expect(steal.playerId).toBe(qb);
    const nowQb = proc.body.view.teams.find((t) => t.id === T1).roster.starters.QB;
    expect(steal.gotId).toBe(nowQb);

    const { data: deckBefore } = await db.from("seasons").select("recap_deck").eq("league_id", leagueId).maybeSingle();
    expect((await finalize(leagueId)).status).toBe(200);

    const { data: rows } = await db.from("weekly_recaps").select("*").eq("league_id", leagueId);
    const w2 = rows.filter((r) => r.recap.week === 2);
    const w3 = rows.filter((r) => r.recap.week === 3);
    expect(w3.length).toBe(w2.length);

    /* No line of Week 3 was used in Week 2. Headlines and stories are whole lines (or a
     * line with the numbers filled in), so an exact match would be a repeat. */
    const said = new Set(w2.flatMap((r) => [r.recap.headline, ...r.recap.notes.map((n) => n.text)]));
    w3.forEach((r) => expect(said.has(r.recap.headline)).toBe(false));

    const { data: deckAfter } = await db.from("seasons").select("recap_deck").eq("league_id", leagueId).maybeSingle();
    const count = (d) => Object.values(d.recap_deck.used || {}).reduce((n, v) => n + v.length, 0);
    expect(count(deckAfter)).toBeGreaterThan(count(deckBefore));

    // Only the latest finalized week is read, and the league read moves on with it.
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    expect(view._meta.recaps.week).toBe(3);
  });

  it("a manager can read the recaps of their own league", async () => {
    const token = await asCommissioner();
    await finalize(leagueId);
    const mgr = await asManager(T2);
    const browser = createClient(dbUrl, dbPublishable, { auth: { persistSession: false }, global: { headers: { Authorization: "Bearer " + mgr } } });
    const { data, error } = await browser.from("weekly_recaps").select("team_id").eq("league_id", leagueId);
    expect(error).toBeNull();
    expect(data.length).toBeGreaterThan(0);
  });
});

/* ============================================================================
 *  LAST DIGIT - OQ-37.
 *
 *  A game where each player holds one NFL team. What only the server can promise: one
 *  join link fills it up to 32, a player arrives with no team, only the commissioner hands
 *  teams out, no NFL team is held twice, and the door - joining AND handing out - shuts
 *  at kickoff. The scores themselves are the engine's (tests/lastDigit.test.js); here the
 *  feed is a stand-in, so nothing depends on what nflverse says today.
 * ==========================================================================*/

gate()("last digit", () => {
  beforeEach(() => resetDemo());
  const NAME = "Test Last Digit";
  const cleanup = async () => { await db.from("leagues").delete().eq("name", NAME); };
  const rand = () => Math.random().toString(36).slice(2);

  /* A schedule with one game in Week 3, kicking off at `kick`. */
  const feedWith = (kick, extra = []) => ({
    fetchSeasonGames: async ({ season }) => ({
      season,
      games: [{ week: 3, home: "DET", away: "GB", homeScore: null, awayScore: null, kickoff: kick }, ...extra],
    }),
  });
  const FUTURE = feedWith("2099-09-13T17:00:00.000Z");

  async function makeGame({ draw = "random", joiners = 0, startWeek = 3 } = {}) {
    const boss = await makeAccount("ld-boss-" + rand() + "@example.test");
    const made = await ops.createLeague(db, { now: inSeason(),
      accountToken: boss.token, name: NAME, year: 2033, mode: "lastdigit", startWeek, teamDraw: draw, teamName: "Scott",
    });
    expect(made.body).toMatchObject({ ok: true, mode: "lastdigit" });
    const id = made.body.leagueId;
    const inv = await ops.createInvite(db, { leagueId: id, token: boss.token, teamId: null, role: "manager" });
    expect(inv.status).toBe(200);
    const players = [];
    for (let i = 0; i < joiners; i += 1) {
      const acct = await makeAccount("ld-p" + i + "-" + rand() + "@example.test");
      const r = await ops.redeemInvite(db, { code: inv.body.code, accountToken: acct.token, teamName: "Player " + i, feed: FUTURE });
      players.push({ ...acct, status: r.status, body: r.body });
    }
    const view = async () => hydrate(await fetchLeagueRows(db, id));
    return { id, boss, code: inv.body.code, players, view };
  }

  it("is created with its start week and draw, holds no player pool, and the commissioner plays", async () => {
    const g = await makeGame({ draw: "manual", startWeek: 5 });
    const { data: league } = await db.from("leagues").select("mode, start_week, team_draw, table_seats").eq("id", g.id).single();
    expect(league).toEqual({ mode: "lastdigit", start_week: 5, team_draw: "manual", table_seats: null });
    const { count } = await db.from("players").select("id", { count: "exact", head: true }).eq("league_id", g.id);
    expect(count).toBe(0);

    const v = await g.view();
    expect(v._meta).toMatchObject({ mode: "lastdigit", startWeek: 5, teamDraw: "manual", seasonYear: 2033 });
    expect(v.teams.map((t) => t.name)).toEqual(["Scott"]);
    expect(Object.values(v._meta.nflTeams)).toEqual([null]);
    expect((await ops.whoami(db, { leagueId: g.id, token: g.boss.token })).body.role).toBe("commissioner");
    await cleanup();
  });

  it("refuses a start week outside 1 to 18 and a draw it does not know", async () => {
    const { token } = await makeAccount("ld-bad-" + rand() + "@example.test");
    for (const startWeek of [0, 19, "soon", null]) {
      const r = await ops.createLeague(db, { now: inSeason(), accountToken: token, name: NAME, year: 2033, mode: "lastdigit", startWeek, teamDraw: "random" });
      expect(r.status).toBe(400);
    }
    const r = await ops.createLeague(db, { now: inSeason(), accountToken: token, name: NAME, year: 2033, mode: "lastdigit", startWeek: 1, teamDraw: "hat" });
    expect(r.status).toBe(400);
    await cleanup();
  });

  it("lets everyone in through one link, with no team yet, and stops at 32", async () => {
    const g = await makeGame({ joiners: 2 });
    expect(g.players.map((p) => p.status)).toEqual([200, 200]);
    const v = await g.view();
    expect(v.teams).toHaveLength(3);
    expect(Object.values(v._meta.nflTeams)).toEqual([null, null, null]);

    // Fill the game to 32 directly, then one more person tries the link.
    await db.from("teams").insert(Array.from({ length: 29 }, (_, i) => ({ league_id: g.id, name: "Filler " + i, legacy_id: "team_fill" + i + rand() })));
    const late = await makeAccount("ld-late-" + rand() + "@example.test");
    const r = await ops.redeemInvite(db, { code: g.code, accountToken: late.token, feed: FUTURE });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/full/);
    await cleanup();
  });

  it("deals a different NFL team to everyone waiting - and only the commissioner can", async () => {
    const g = await makeGame({ joiners: 3 });
    const manager = g.players[0].token;
    expect((await ops.dealLastDigitTeams(db, { leagueId: g.id, token: manager, feed: FUTURE })).status).toBe(403);

    const dealt = await ops.dealLastDigitTeams(db, { leagueId: g.id, token: g.boss.token, feed: FUTURE });
    expect(dealt.status).toBe(200);
    const held = Object.values(dealt.body.view._meta.nflTeams);
    expect(held.every(Boolean)).toBe(true);
    expect(new Set(held).size).toBe(4);

    // Nobody is waiting now, so there is nothing to deal.
    expect((await ops.dealLastDigitTeams(db, { leagueId: g.id, token: g.boss.token, feed: FUTURE })).status).toBe(409);
    await cleanup();
  });

  it("lets the commissioner pick one team per player, and never the same team twice", async () => {
    const g = await makeGame({ draw: "manual", joiners: 1 });
    const v = await g.view();
    const [mine, theirs] = v.teams.map((t) => t.id);

    const a = await ops.setLastDigitTeam(db, { leagueId: g.id, token: g.boss.token, teamId: mine, nflTeam: "DET", feed: FUTURE });
    expect(a.status).toBe(200);
    expect(a.body.view._meta.nflTeams[mine]).toBe("DET");

    const twice = await ops.setLastDigitTeam(db, { leagueId: g.id, token: g.boss.token, teamId: theirs, nflTeam: "DET", feed: FUTURE });
    expect(twice.status).toBe(409);
    expect((await ops.setLastDigitTeam(db, { leagueId: g.id, token: g.boss.token, teamId: theirs, nflTeam: "XYZ", feed: FUTURE })).status).toBe(400);
    expect((await ops.setLastDigitTeam(db, { leagueId: g.id, token: g.players[0].token, teamId: theirs, nflTeam: "BUF", feed: FUTURE })).status).toBe(403);

    const cleared = await ops.setLastDigitTeam(db, { leagueId: g.id, token: g.boss.token, teamId: mine, nflTeam: null, feed: FUTURE });
    expect(cleared.body.view._meta.nflTeams[mine]).toBeNull();
    await cleanup();
  });

  it("shuts joining and handing out at kickoff - but a team whose player quit can still be handed on", async () => {
    const g = await makeGame({ draw: "manual", joiners: 1 });
    const v = await g.view();
    const theirs = v.teams[1].id;
    await ops.setLastDigitTeam(db, { leagueId: g.id, token: g.boss.token, teamId: theirs, nflTeam: "KC", feed: FUTURE });

    // The game was made in 2020, and its first game kicked off in 2021: it has started.
    await db.from("leagues").update({ created_at: "2020-01-01T00:00:00Z" }).eq("id", g.id);
    const KICKED = feedWith("2021-09-13T17:00:00.000Z");

    const pick = await ops.setLastDigitTeam(db, { leagueId: g.id, token: g.boss.token, teamId: v.teams[0].id, nflTeam: "DET", feed: KICKED });
    expect(pick.status).toBe(409);
    expect(pick.body.reason).toBe("locked");
    expect((await ops.dealLastDigitTeams(db, { leagueId: g.id, token: g.boss.token, feed: KICKED })).status).toBe(409);

    const late = await makeAccount("ld-after-" + rand() + "@example.test");
    const join = await ops.redeemInvite(db, { code: g.code, accountToken: late.token, feed: KICKED });
    expect(join.status).toBe(409);
    expect(join.body.error).toMatch(/kicked off/);

    // The team-specific invite is how a quitter's team goes to somebody new, lock or no lock.
    const handOn = await ops.createInvite(db, { leagueId: g.id, token: g.boss.token, teamId: theirs, role: "manager" });
    const taker = await makeAccount("ld-taker-" + rand() + "@example.test");
    const took = await ops.redeemInvite(db, { code: handOn.body.code, accountToken: taker.token, feed: KICKED });
    expect(took.status).toBe(200);
    expect((await ops.whoami(db, { leagueId: g.id, token: taker.token })).body.teamId).toBe(theirs);
    await cleanup();
  });

  it("serves its members the season's games, and nobody else", async () => {
    const g = await makeGame({ joiners: 1 });
    const r = await ops.lastDigitGames(db, { leagueId: g.id, token: g.players[0].token, feed: FUTURE });
    expect(r.status).toBe(200);
    expect(r.body.season).toBe(2033);
    expect(r.body.games[0]).toMatchObject({ week: 3, home: "DET", away: "GB" });

    const stranger = await makeAccount("ld-stranger-" + rand() + "@example.test");
    expect((await ops.lastDigitGames(db, { leagueId: g.id, token: stranger.token, feed: FUTURE })).status).toBe(401);
    await cleanup();
  });

  it("leaves a season alone: no NFL teams to hand out, and no board of scores", async () => {
    const token = await asCommissioner();
    expect((await ops.setLastDigitTeam(db, { leagueId, token, teamId: T1, nflTeam: "DET", feed: FUTURE })).status).toBe(400);
    expect((await ops.dealLastDigitTeams(db, { leagueId, token, feed: FUTURE })).status).toBe(400);
    expect((await ops.lastDigitGames(db, { leagueId, token, feed: FUTURE })).status).toBe(400);
    expect(hydrate(await fetchLeagueRows(db, leagueId))._meta.mode).toBe("season");
  });

  /* A player's sheet (Scott, 2026-12-20) reads the same games in a poker league, to show
   * who he played and what is left. Members only, like the board. */
  it("serves a season's members the NFL schedule for a player's sheet, and nobody else", async () => {
    const token = await asCommissioner();
    const r = await ops.nflSchedule(db, { leagueId, token, feed: FUTURE });
    expect(r.status).toBe(200);
    expect(r.body.games[0]).toMatchObject({ week: 3, home: "DET", away: "GB" });
    const stranger = await makeAccount("sched-stranger-" + rand() + "@example.test");
    expect((await ops.nflSchedule(db, { leagueId, token: stranger.token, feed: FUTURE })).status).toBe(401);
  });
});

/* THE ADMIN CONSOLE, part 1 (server/adminConsole.js, docs/PLAN-AUTOMATIC-LEAGUES.md step
 * 4). The second place, after the head coaches, where `site_admins` and not a
 * `league_members` row decides what an account may see - and this time what it may see is
 * OTHER PEOPLE'S LEAGUES, whole. So the refusals are the tests that matter most. */
gate()("site admin: the admin console", () => {
  const ADMIN = "console-admin@example.test";
  const asAdmin = async () => {
    const acct = await accountFor(ADMIN);
    await db.from("site_admins").upsert({ email: ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  beforeEach(async () => { await resetDemo(); });
  afterAll(async () => {
    await db.from("site_admins").delete().eq("email", ADMIN);
    await db.from("league_alerts").delete().eq("league_id", leagueId);
  });

  it("refuses a signed-out caller, a manager and a commissioner", async () => {
    const calls = (token) => [
      adminConsole.adminLeagues(db, { accountToken: token }),
      adminConsole.adminAlerts(db, { accountToken: token }),
      adminConsole.adminLeague(db, { accountToken: token, leagueId }),
      adminConsole.adminPeople(db, { accountToken: token }),
      feedback.adminFeedback(db, { accountToken: token }),
      feedback.adminFeedbackDone(db, { accountToken: token, id: "00000000-0000-0000-0000-000000000000" }),
      usage.adminUsage(db, { accountToken: token }),
      traffic.adminTraffic(db, { accountToken: token }),
    ];
    for (const r of await Promise.all(calls(null))) expect(r.status).toBe(403);

    const comm = await accountFor("console-commish@example.test");
    await db.from("league_members").upsert(
      { league_id: leagueId, user_id: comm.userId, role: "commissioner", team_id: null },
      { onConflict: "league_id,user_id" });
    for (const r of await Promise.all(calls(comm.token))) {
      expect(r.status).toBe(403);
      expect(JSON.stringify(r.body)).not.toContain("Demo League"); // not a byte of anybody's league
    }
  });

  const addCommissioner = async () => {
    const comm = await accountFor("console-commish2@example.test");
    await db.from("league_members").upsert(
      { league_id: leagueId, user_id: comm.userId, role: "commissioner", team_id: null },
      { onConflict: "league_id,user_id" });
  };

  /* Player profiles (2026-12-15): People and Overview. */
  it("lists every person with their email, name and leagues, and counts who is playing", async () => {
    const token = await asAdmin();
    const who = await accountFor("console-person@example.test");
    const { data: team } = await db.from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", T1).single();
    await member("console-person@example.test", "manager", team.id);
    const saved = await profiles.saveProfile(db, { accountToken: who.token, profile: { firstName: "Pat", lastName: "Quinn" } });
    expect(saved.status).toBe(200);

    const r = await adminConsole.adminPeople(db, { accountToken: token });
    expect(r.status).toBe(200);
    const pat = r.body.people.find((p) => p.userId === who.userId);
    expect(pat).toMatchObject({ email: "console-person@example.test", firstName: "Pat", lastName: "Quinn" });
    expect(pat.leagues).toEqual([expect.objectContaining({ leagueId, role: "manager", mode: "season", team: expect.any(String) })]);
    expect(r.body.totals.playing).toBeGreaterThanOrEqual(1);
    expect(r.body.totals.leaguesRunning).toBeGreaterThanOrEqual(1);
  });

  /* The Feedback button (Scott, 2026-12-15). */
  it("takes feedback from anyone signed in, names the league only for a member, and caps an hour", async () => {
    await db.from("feedback").delete().not("id", "is", null);
    const who = await accountFor("feedback-sender@example.test");
    const note = { topic: "game", body: "  The swap did not stick.  ", screen: "My Team", weekLabel: "Week 15", device: "phone", leagueId };
    expect((await feedback.sendFeedback(db, { accountToken: null, feedback: note })).status).toBe(401);
    expect((await feedback.sendFeedback(db, { accountToken: who.token, feedback: { ...note, topic: "rant" } })).status).toBe(400);
    expect((await feedback.sendFeedback(db, { accountToken: who.token, feedback: { ...note, body: "x".repeat(501) } })).status).toBe(400);

    // Not a member of the demo league: the note is kept, the league is not.
    expect((await feedback.sendFeedback(db, { accountToken: who.token, feedback: note })).status).toBe(200);
    let { data: rows } = await db.from("feedback").select("*").eq("user_id", who.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ topic: "game", body: "The swap did not stick.", screen: "My Team", week_label: "Week 15", device: "phone", league_id: null });

    const { data: team } = await db.from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", T1).single();
    await member("feedback-sender@example.test", "manager", team.id);
    await feedback.sendFeedback(db, { accountToken: who.token, feedback: note });
    ({ data: rows } = await db.from("feedback").select("league_id").eq("user_id", who.userId).order("created_at"));
    expect(rows[1].league_id).toBe(leagueId);

    for (let i = 2; i < 10; i++) await feedback.sendFeedback(db, { accountToken: who.token, feedback: { topic: "general", body: "n" + i } });
    expect((await feedback.sendFeedback(db, { accountToken: who.token, feedback: { topic: "general", body: "eleventh" } })).status).toBe(429);
    await db.from("feedback").delete().not("id", "is", null);
  });

  /* The homepage game previews (Scott, 2026-12-20). The one write with no sign-in. */
  it("counts a preview open signed out or in, refuses an unknown game, and stops counting a busy device", async () => {
    await db.from("preview_opens").delete().not("id", "is", null);
    const token = await asAdmin();
    const who = await accountFor("preview-viewer@example.test");
    expect((await previews.logPreviewOpen(db, { game: "poker", visitor: "device-aaaa1111" })).status).toBe(400);
    expect((await previews.logPreviewOpen(db, { game: "season", visitor: "device-aaaa1111" })).status).toBe(200);
    expect((await previews.logPreviewOpen(db, { game: "lastdigit", visitor: "device-bbbb2222", accountToken: who.token })).status).toBe(200);
    // A junk device id is not stored, but the open still counts.
    expect((await previews.logPreviewOpen(db, { game: "table", visitor: "<script>" })).status).toBe(200);

    const { data: rows } = await db.from("preview_opens").select("game, visitor, signed_in, user_id").order("created_at");
    expect(rows).toEqual([
      { game: "season", visitor: "device-aaaa1111", signed_in: false, user_id: null },
      { game: "lastdigit", visitor: "device-bbbb2222", signed_in: true, user_id: who.userId },
      { game: "table", visitor: null, signed_in: false, user_id: null },
    ]);

    for (let i = 1; i < 30; i++) await previews.logPreviewOpen(db, { game: "season", visitor: "device-aaaa1111" });
    expect((await previews.logPreviewOpen(db, { game: "season", visitor: "device-aaaa1111" })).status).toBe(200);
    const { count } = await db.from("preview_opens").select("id", { count: "exact", head: true }).eq("visitor", "device-aaaa1111");
    expect(count).toBe(30);

    const r = await traffic.adminTraffic(db, { accountToken: token });
    expect(r.status).toBe(200);
    expect(r.body.previews.season).toEqual({ total: 30, thisWeek: 30, devices: 1, signedOut: 30 });
    expect(r.body.previews.lastdigit).toEqual({ total: 1, thisWeek: 1, devices: 1, signedOut: 0 });
    await db.from("preview_opens").delete().not("id", "is", null);
  });

  /* The Traffic tab (Scott, 2026-12-20): every page shown, signed out too. */
  it("counts page views signed out and in, keeps a league only on a league page, and reports them without the admins", async () => {
    await db.from("page_views").delete().not("id", "is", null);
    const token = await asAdmin();
    const who = await accountFor("traffic-visitor@example.test");
    expect((await traffic.logPageView(db, { page: "nowhere", visitor: "device-cccc3333" })).status).toBe(400);
    expect((await traffic.logPageView(db, { page: "home", visitor: "device-cccc3333", source: "facebook" })).status).toBe(200);
    expect((await traffic.logPageView(db, { page: "league", leagueId, visitor: "device-dddd4444", accountToken: who.token })).status).toBe(200);
    expect((await traffic.logPageView(db, { page: "home", leagueId, visitor: "device-dddd4444", accountToken: who.token })).status).toBe(200);
    // The admin's own visit is stored but never counted.
    expect((await traffic.logPageView(db, { page: "league", leagueId, visitor: "device-admin999", accountToken: token })).status).toBe(200);

    const { data: rows } = await db.from("page_views").select("page, league_id, signed_in, user_id, source").order("created_at");
    expect(rows[0]).toEqual({ page: "home", league_id: null, signed_in: false, user_id: null, source: "facebook" });
    expect(rows[1]).toEqual({ page: "league", league_id: leagueId, signed_in: true, user_id: who.userId, source: null });
    expect(rows[2].league_id).toBeNull();

    const r = await traffic.adminTraffic(db, { accountToken: token });
    expect(r.status).toBe(200);
    expect(r.body.week).toMatchObject({ visits: 3, devices: 2, homeVisits: 2, homeSignedOut: 1, leagueOpens: 1 });
    expect(r.body.sources).toEqual([{ source: "facebook", visits: 1, devices: 1 }]);
    expect(r.body.leagues).toEqual([expect.objectContaining({ leagueId, opens: 1, devices: 1 })]);
    await db.from("page_views").delete().not("id", "is", null);
  });

  /* "Email me when new leagues open" (Scott, 2026-12-20). */
  it("keeps the leagues-open tick off until ticked, and sends its email once a year to who ticked it before June 1", async () => {
    const who = await accountFor("news-reader@example.test");
    const late = await accountFor("news-late@example.test");
    await db.from("notification_prefs").delete().in("user_id", [who.userId, late.userId]);

    let r = await profiles.saveProfile(db, { accountToken: who.token, profile: { firstName: "Lee", lastName: "Park" } });
    expect(r.body.profile.news_emails).toBe(false);
    const may = Date.parse("2027-05-10T12:00:00Z");
    r = await profiles.saveProfile(db, { accountToken: who.token, profile: { newsEmails: true }, now: may });
    expect(r.status).toBe(200);
    expect(r.body.profile.news_emails).toBe(true);
    expect(r.body.profile.first_name).toBe("Lee"); // the name is untouched
    // Saving it on again later does not move when it was ticked.
    await profiles.saveProfile(db, { accountToken: who.token, profile: { newsEmails: true }, now: Date.parse("2027-06-10T12:00:00Z") });
    const { data: pref } = await db.from("notification_prefs").select("site_news, site_news_at").eq("user_id", who.userId).single();
    expect(pref.site_news).toBe(true);
    expect(Date.parse(pref.site_news_at)).toBe(may);
    // Ticked after June 1: they can see leagues are open for themselves.
    await profiles.saveProfile(db, { accountToken: late.token, profile: { newsEmails: true }, now: Date.parse("2027-06-05T12:00:00Z") });

    const env = { NOTIFY_SIGNING_SECRET: "s".repeat(32) }; // no NOTIFY_FROM: captured, not sent
    expect((await sendLeaguesOpenNews(db, { now: Date.parse("2027-05-31T12:00:00Z"), env })).due).toBe(false);
    const june = Date.parse("2027-06-08T12:00:00Z");
    const first = await sendLeaguesOpenNews(db, { now: june, env });
    expect(first).toMatchObject({ due: true, year: 2027 });
    const { data: after } = await db.from("notification_prefs").select("user_id, news_sent_year").in("user_id", [who.userId, late.userId]);
    expect(after.find((x) => x.user_id === who.userId).news_sent_year).toBe(2027);
    expect(after.find((x) => x.user_id === late.userId).news_sent_year).toBeNull();
    // A second hour sends nobody it already sent.
    const again = await sendLeaguesOpenNews(db, { now: june + 3600000, env });
    expect(again.claimed ?? 0).toBe(0);

    // Unticked, they are off the list.
    r = await profiles.saveProfile(db, { accountToken: who.token, profile: { newsEmails: false } });
    expect(r.body.profile.news_emails).toBe(false);
    await db.from("notification_prefs").delete().in("user_id", [who.userId, late.userId]);
  });

  /* The Usage tab (2026-12-19). */
  it("keeps screen time from anyone signed in, names the league only for a member, and reports it to the admins", async () => {
    await db.from("screen_time").delete().not("id", "is", null);
    const token = await asAdmin();
    const who = await accountFor("usage-person@example.test");
    const startedAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const entry = { screen: "myteam", leagueId, startedAt, seconds: 120 };

    expect((await usage.logScreenTime(db, { accountToken: null, entries: [entry] })).status).toBe(401);
    // Not a member: the time is kept, the league is not.
    expect((await usage.logScreenTime(db, { accountToken: who.token, entries: [entry, { ...entry, screen: "nope" }] })).body.saved).toBe(1);
    const { data: team } = await db.from("teams").select("id").eq("league_id", leagueId).eq("legacy_id", T1).single();
    await member("usage-person@example.test", "manager", team.id);
    await usage.logScreenTime(db, { accountToken: who.token, entries: [entry] });
    const { data: rows } = await db.from("screen_time").select("league_id, screen, seconds").eq("user_id", who.userId).order("id");
    expect(rows).toEqual([
      { league_id: null, screen: "myteam", seconds: 120 },
      { league_id: leagueId, screen: "myteam", seconds: 120 },
    ]);

    // An admin's own time is left out of the report.
    const admin = await accountFor(ADMIN);
    await usage.logScreenTime(db, { accountToken: admin.token, entries: [{ ...entry, screen: "homepage" }] });
    const r = await usage.adminUsage(db, { accountToken: token, days: 7 });
    expect(r.status).toBe(200);
    expect(r.body.screenTimeReady).toBe(true);
    const me = r.body.people.find((p) => p.userId === who.userId);
    expect(me).toMatchObject({ email: "usage-person@example.test", totalMinutes: 4 });
    expect(r.body.people.some((p) => p.userId === admin.userId)).toBe(false);
    expect(r.body.chat).toEqual(expect.objectContaining({ messages: expect.any(Number), byMove: expect.any(Array) }));
    await db.from("screen_time").delete().not("id", "is", null);
  });

  /* Advanced Stats clicks (Scott, 2026-12-21): totals by part, admins left out. */
  it("counts Advanced Stats clicks by part, from people signed in, and totals them for the admins", async () => {
    await db.from("stat_clicks").delete().not("id", "is", null);
    const token = await asAdmin();
    const who = await accountFor("stats-clicker@example.test");
    const other = await accountFor("stats-clicker-2@example.test");
    const admin = await accountFor(ADMIN);

    expect((await usage.logStatClick(db, { accountToken: null, leagueId, part: "open" })).status).toBe(401);
    expect((await usage.logStatClick(db, { accountToken: who.token, leagueId, part: "nope" })).status).toBe(400);
    for (const part of ["open", "mine", "leaders", "leaders"]) await usage.logStatClick(db, { accountToken: who.token, leagueId, part });
    await usage.logStatClick(db, { accountToken: other.token, leagueId, part: "leaders" });
    await usage.logStatClick(db, { accountToken: admin.token, leagueId, part: "leaders" });
    // Not a member of the demo league: the click is kept, the league is not.
    const { data: rows } = await db.from("stat_clicks").select("league_id").eq("user_id", who.userId);
    expect(rows.every((r) => r.league_id === null)).toBe(true);

    const r = await usage.adminUsage(db, { accountToken: token, days: 7 });
    const adv = r.body.advancedStats;
    expect(adv).toMatchObject({ people: 2, clicks: 5 });
    const part = (p) => adv.parts.find((x) => x.part === p);
    expect(part("leaders")).toEqual({ part: "leaders", clicks: 3, people: 2 });
    expect(part("open")).toEqual({ part: "open", clicks: 1, people: 1 });
    expect(part("records")).toEqual({ part: "records", clicks: 0, people: 0 });
    await db.from("stat_clicks").delete().not("id", "is", null);
  });

  it("shows the admins each note with its sender, and counts the new ones until marked done", async () => {
    await db.from("feedback").delete().not("id", "is", null);
    const token = await asAdmin();
    const who = await accountFor("feedback-reader@example.test");
    await profiles.saveProfile(db, { accountToken: who.token, profile: { firstName: "Robin", lastName: "Hale" } });
    await feedback.sendFeedback(db, { accountToken: who.token, feedback: { topic: "general", body: "Love it." } });

    expect((await ops.adminWhoami(db, { accountToken: token })).body.newFeedback).toBe(1);
    let r = await feedback.adminFeedback(db, { accountToken: token });
    expect(r.status).toBe(200);
    expect(r.body.counts).toEqual({ new: 1, done: 0 });
    expect(r.body.items[0]).toMatchObject({ topic: "general", body: "Love it.", name: "Robin H.", email: "feedback-reader@example.test" });

    expect((await feedback.adminFeedbackDone(db, { accountToken: token, id: r.body.items[0].id })).status).toBe(200);
    expect((await ops.adminWhoami(db, { accountToken: token })).body.newFeedback).toBe(0);
    r = await feedback.adminFeedback(db, { accountToken: token, show: "done" });
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0].doneAt).toBeTruthy();
    // A manager asking whoami learns nothing of it.
    expect((await ops.adminWhoami(db, { accountToken: who.token })).body.newFeedback).toBeUndefined();
    await db.from("feedback").delete().not("id", "is", null);
  });

  it("saves a profile: checked, merged per game for colours, and refused signed out", async () => {
    const who = await accountFor("profile-saver@example.test");
    expect((await profiles.saveProfile(db, { accountToken: null, profile: { firstName: "X", lastName: "Y" } })).status).toBe(401);
    expect((await profiles.saveProfile(db, { accountToken: who.token, profile: { firstName: "  " } })).status).toBe(400);
    expect((await profiles.saveProfile(db, { accountToken: who.token, profile: { favoriteTeam: "XYZ" } })).status).toBe(400);
    expect((await profiles.saveProfile(db, { accountToken: who.token, profile: { bio: "x".repeat(141) } })).status).toBe(400);

    await profiles.saveProfile(db, { accountToken: who.token, profile: { firstName: "Mike", lastName: "Dawson", favoriteTeam: "buf" } });
    await profiles.saveProfile(db, { accountToken: who.token, profile: { colorSchemes: { weekly: "midnight" } } });
    const r = await profiles.saveProfile(db, { accountToken: who.token, profile: { colorSchemes: { season: "game-day" } } });
    expect(r.status).toBe(200);
    // Picking Full Season's colours never forgot Weekly's, and never touched the name.
    expect(r.body.profile).toMatchObject({
      first_name: "Mike", last_name: "Dawson", favorite_team: "BUF",
      color_schemes: { weekly: "midnight", season: "game-day" },
    });
  });

  it("starts a new joiner's team as their first name's, once they have given it", async () => {
    const boss = await member("profile-boss@example.test", "commissioner", null);
    const invite = await ops.createInvite(db, { leagueId, token: boss, role: "manager" });
    const joiner = await accountFor("profile-joiner-" + Date.now() + "@example.test");
    await profiles.saveProfile(db, { accountToken: joiner.token, profile: { firstName: "Dana", lastName: "Kim" } });
    const j = await ops.redeemInvite(db, { code: invite.body.code, accountToken: joiner.token });
    if (j.status !== 200) return; // the demo season may already be under way; the rule is the one line above
    const { data: m } = await db.from("league_members").select("team_id").eq("league_id", leagueId).eq("user_id", joiner.userId).single();
    const { data: t } = await db.from("teams").select("name").eq("id", m.team_id).single();
    expect(t.name).toBe("Dana's Team");
  });

  it("lists every league, including one the admin is not a member of", async () => {
    const token = await asAdmin();
    await addCommissioner();
    const { data: mine } = await db.from("league_members").select("league_id")
      .eq("user_id", (await accountFor(ADMIN)).userId);
    expect(mine ?? []).toEqual([]); // the admin belongs to no league at all

    const r = await adminConsole.adminLeagues(db, { accountToken: token });
    expect(r.status).toBe(200);
    const demo = r.body.leagues.find((l) => l.id === leagueId);
    expect(demo).toBeTruthy();
    expect(demo.mode).toBe("season");
    expect(demo.week).toMatchObject({ type: "week", number: 2 });
    expect(demo.teams).toBeGreaterThan(0);
    expect(demo.commissioners).toContain("console-commish2@example.test");
    expect(demo.problems).toBe(0);
  });

  it("counts a league's open problems, and lists them with its name", async () => {
    const token = await asAdmin();
    await db.from("league_alerts").insert([
      { league_id: leagueId, kind: "empty_week", key: "a", message: "Week 3 finished with every team on 0." },
      { league_id: leagueId, kind: "probe", key: "b", message: "Cleared one.", resolved_at: new Date().toISOString() },
    ]);
    const list = await adminConsole.adminLeagues(db, { accountToken: token });
    expect(list.body.leagues.find((l) => l.id === leagueId).problems).toBe(1);
    // The count on the Admin button - the console's only alarm, since it emails nobody.
    expect((await ops.adminWhoami(db, { accountToken: token })).body.openProblems).toBeGreaterThanOrEqual(1);
    const nobody = await accountFor("console-nobody@example.test");
    expect((await ops.adminWhoami(db, { accountToken: nobody.token })).body).not.toHaveProperty("openProblems");

    const r = await adminConsole.adminAlerts(db, { accountToken: token });
    expect(r.status).toBe(200);
    const open = r.body.open.filter((a) => a.leagueId === leagueId);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ kind: "empty_week", leagueName: expect.stringMatching(/Demo League/) });
    expect(r.body.cleared.some((a) => a.leagueId === leagueId && a.kind === "probe")).toBe(true);
    await db.from("league_alerts").delete().eq("league_id", leagueId);
  });

  it("opens one league whole, read-only - the same view a member is drawn from", async () => {
    const token = await asAdmin();
    await addCommissioner();
    const before = await fetchLeagueRows(db, leagueId);
    const r = await adminConsole.adminLeague(db, { accountToken: token, leagueId });
    expect(r.status).toBe(200);
    expect(r.body.view).toEqual(hydrate(before));
    expect(r.body.league).toMatchObject({ id: leagueId, mode: "season" });
    expect(r.body.members.some((m) => m.role === "commissioner" && m.email === "console-commish2@example.test")).toBe(true);
    expect(r.body.clock.map((p) => p.number)).toEqual([1, 2]);
    expect(r.body.clock[0].phase).toBe("finalized");
    // And it wrote nothing.
    expect(await fetchLeagueRows(db, leagueId)).toEqual(before);
  });

  it("says so plainly for a league that does not exist", async () => {
    const token = await asAdmin();
    expect((await adminConsole.adminLeague(db, { accountToken: token, leagueId: "not-a-uuid" })).status).toBe(404);
    expect((await adminConsole.adminLeague(db, {
      accountToken: token, leagueId: "00000000-0000-0000-0000-000000000000",
    })).status).toBe(404);
  });
});

/* THE ADMIN CONSOLE, part 2: the step buttons (adminStep in server/operations.js). The
 * same steps the commissioner and the clock press, so what is tested here is what is
 * NEW: who may press them, that they still refuse what the phase rules refuse, that two
 * presses at once deal once, and that the admin's name goes in admin_actions and never
 * in the league's own log. */
gate()("site admin: the step buttons", () => {
  const ADMIN = "buttons-admin@example.test";
  const asAdmin = async () => {
    const acct = await accountFor(ADMIN);
    await db.from("site_admins").upsert({ email: ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  const actions = async () => {
    const { data } = await db.from("admin_actions").select("*").eq("league_id", leagueId).order("created_at");
    return data ?? [];
  };
  const phaseNow = async () => hydrate(await fetchLeagueRows(db, leagueId)).currentPeriod;
  beforeEach(async () => {
    await resetDemo();
    await db.from("admin_actions").delete().eq("league_id", leagueId);
  });
  afterAll(async () => {
    await db.from("site_admins").delete().eq("email", ADMIN);
    await db.from("admin_actions").delete().eq("league_id", leagueId);
    if (available) await resetDemo().catch(() => {});
  });

  it("refuses everybody who is not a site admin, and changes nothing", async () => {
    const before = await fetchLeagueRows(db, leagueId);
    const comm = await asCommissioner();
    const acct = await accountFor("buttons-nobody@example.test");
    for (const accountToken of [null, acct.token, comm]) {
      const r = await ops.adminStep(db, { accountToken, leagueId, step: "finalize" });
      expect(r.status).toBe(403);
    }
    expect(await fetchLeagueRows(db, leagueId)).toEqual(before);
    expect(await actions()).toEqual([]);
  });

  it("runs a whole week: finalize, deal, process schemes", async () => {
    const token = await asAdmin();
    const fixture = await import("../server/feed/fixture.js");

    const fin = await ops.adminStep(db, { accountToken: token, leagueId, step: "finalize", feed: fixture });
    expect(fin.status).toBe(200);
    expect(await phaseNow()).toMatchObject({ number: 3, phase: "pre-deal" });

    const deal = await ops.adminStep(db, { accountToken: token, leagueId, step: "deal", feed: fixture });
    expect(deal.status).toBe(200);
    expect(await phaseNow()).toMatchObject({ number: 3, phase: "dealt" });

    const proc = await ops.adminStep(db, { accountToken: token, leagueId, step: "processSchemes" });
    expect(proc.status).toBe(200);
    expect(await phaseNow()).toMatchObject({ number: 3, phase: "schemes-processed" });

    // The league's log says an admin did it - and never which one.
    const log = hydrate(await fetchLeagueRows(db, leagueId)).activityLog;
    expect(log.some((e) => /by a Week to Week admin/.test(e.text) && e.type === "deal")).toBe(true);
    expect(log.some((e) => /Schemes for Week 3 were processed by a Week to Week admin/.test(e.text))).toBe(true);
    expect(JSON.stringify(log)).not.toContain(ADMIN);

    // The record does name them.
    const rec = await actions();
    expect(rec.map((a) => a.action)).toEqual(["finalize", "deal", "processSchemes"]);
    expect(rec.every((a) => a.ok && a.admin_email === ADMIN)).toBe(true);
    expect(rec[0].message).toBe("Finalize - Week 2 -> Week 3");
  });

  it("pulls stats and refreshes the pool, each in the phase it belongs to", async () => {
    const token = await asAdmin();
    const fixture = await import("../server/feed/fixture.js");
    // The demo's Week 2 sits in 'stats' with rosters locked: a pull fits.
    const pull = await ops.adminStep(db, { accountToken: token, leagueId, step: "pullStats", feed: fixture });
    expect(pull.status).toBe(200);
    expect(pull.body.report.nflWeek).toBe(2);
    // The pool only before a deal.
    expect((await ops.adminStep(db, { accountToken: token, leagueId, step: "refreshPool", feed: fixture })).status).toBe(409);
    await ops.adminStep(db, { accountToken: token, leagueId, step: "finalize", feed: fixture });
    expect((await ops.adminStep(db, { accountToken: token, leagueId, step: "refreshPool", feed: fixture })).status).toBe(200);
    expect((await actions()).map((a) => [a.action, a.ok])).toEqual([
      ["pullStats", true], ["refreshPool", false], ["finalize", true], ["refreshPool", true],
    ]);
  });

  /* Fix It's stat correction (Scott, 2026-12-01): the week being played only, kept through
   * the stats pull, handed back to the feed on request, and shown in the league's log. */
  it("corrects one starter's line, keeps it through a pull, and hands it back to the feed", async () => {
    const fixture = await import("../server/feed/fixture.js");
    const view0 = hydrate(await fetchLeagueRows(db, leagueId));
    const team = view0.teams.find((t) => t.roster && t.roster.starters.QB);
    const line = { passYards: 300, passTds: 2 };

    const comm = await asCommissioner();
    expect((await ops.adminStatLine(db, { accountToken: comm, leagueId, teamId: team.id, slot: "QB", line })).status).toBe(403);

    const token = await asAdmin();
    expect((await ops.adminStatLine(db, { accountToken: token, leagueId, teamId: team.id, slot: "QB", line: { passYards: 1.5 } })).status).toBe(400);
    const r = await ops.adminStatLine(db, { accountToken: token, leagueId, teamId: team.id, slot: "QB", line });
    expect(r.status).toBe(200);
    expect(r.body.after).toBe(20); // 300 / 25 + 2 x 4 at the default rates
    expect(r.body.view.statsEntry[team.id].QB).toMatchObject({ passYards: "300", passTds: "2" });

    const row = async () => {
      const rows = await fetchLeagueRows(db, leagueId);
      const uuid = rows.teams.find((t) => t.legacy_id === team.id).id;
      return rows.stat_lines.find((x) => x.team_id === uuid && x.slot === "QB" && x.period_id === hydrate(rows)._meta.periodId);
    };
    expect(await row()).toMatchObject({ source: "manual", pass_yards: 300, pass_tds: 2 });

    // Shown in the league's own log, saying an admin - never which one.
    const log = hydrate(await fetchLeagueRows(db, leagueId)).activityLog;
    const note = log.find((e) => e.type === "correction");
    expect(note.text).toMatch(/^Stat correction by a Week to Week admin: .* -> 20.0 points.$/);
    expect(JSON.stringify(log)).not.toContain(ADMIN);
    expect((await actions()).map((x) => [x.action, x.ok, x.admin_email])).toEqual([["statCorrection", true, ADMIN]]);

    // The pull keeps it, and records what the feed says beside it.
    expect((await ops.adminStep(db, { accountToken: token, leagueId, step: "pullStats", feed: fixture })).status).toBe(200);
    const kept = await row();
    expect(kept).toMatchObject({ source: "manual", pass_yards: 300, pass_tds: 2 });

    // Handed back: the feed's numbers go in.
    const back = await ops.adminStatLine(db, { accountToken: token, leagueId, teamId: team.id, slot: "QB", revert: true });
    expect(back.status).toBe(200);
    const after = await row();
    expect(after.source).toBe("feed");
    // The feed's numbers, or an empty line where it has reported nothing for him.
    expect(after.pass_yards).toBe(kept.feed_pass_yards ?? null);
    expect(after.pass_tds).toBe(kept.feed_pass_tds ?? null);
    expect((await ops.adminStatLine(db, { accountToken: token, leagueId, teamId: team.id, slot: "QB", revert: true })).status).toBe(409);

    // Not once the week is finalized.
    await ops.adminStep(db, { accountToken: token, leagueId, step: "finalize", feed: fixture });
    const late = await ops.adminStatLine(db, { accountToken: token, leagueId, teamId: team.id, slot: "QB", line });
    expect(late.status).toBe(409);
    expect(late.body.reason).toBe("phase");
    // The notes outlive the finalize, which rewrites the league.
    const kept2 = hydrate(await fetchLeagueRows(db, leagueId)).activityLog.filter((e) => e.type === "correction");
    expect(kept2).toHaveLength(2);
  });

  it("still refuses a step the week is not ready for, and records the refusal", async () => {
    const token = await asAdmin();
    const before = await fetchLeagueRows(db, leagueId);
    // The demo's Week 2 is in 'stats': nothing to deal, no schemes to process.
    expect((await ops.adminStep(db, { accountToken: token, leagueId, step: "deal" })).status).toBe(409);
    expect((await ops.adminStep(db, { accountToken: token, leagueId, step: "processSchemes" })).status).toBe(409);
    expect(await fetchLeagueRows(db, leagueId)).toEqual(before);
    const rec = await actions();
    expect(rec).toHaveLength(2);
    expect(rec.every((a) => a.ok === false)).toBe(true);
  });

  it("refuses a press drawn from a screen that is out of date", async () => {
    const token = await asAdmin();
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    const stale = { period: view._meta.versions.period };
    expect((await ops.adminStep(db, { accountToken: token, leagueId, step: "finalize", expect: stale })).status).toBe(200);
    // The same screen, pressed again after the week moved on.
    const again = await ops.adminStep(db, { accountToken: token, leagueId, step: "finalize", expect: stale });
    expect(again.status).toBe(409);
    expect(await phaseNow()).toMatchObject({ number: 3, phase: "pre-deal" });
  });

  it("two presses at the same moment run the step once - the Week 12 race, from the console", async () => {
    const token = await asAdmin();
    const fixture = await import("../server/feed/fixture.js");
    await ops.adminStep(db, { accountToken: token, leagueId, step: "finalize", feed: fixture });
    await ops.adminStep(db, { accountToken: token, leagueId, step: "deal", feed: fixture });
    const [a, b] = await Promise.all([
      ops.adminStep(db, { accountToken: token, leagueId, step: "processSchemes" }),
      ops.adminStep(db, { accountToken: token, leagueId, step: "processSchemes" }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await phaseNow()).toMatchObject({ number: 3, phase: "schemes-processed" });
  });

  it("checks a skipped-week repair without writing, and refuses a league that is not the incident", async () => {
    const token = await asAdmin();
    const before = await fetchLeagueRows(db, leagueId);
    const r = await ops.adminStep(db, { accountToken: token, leagueId, step: "repairWeek", week: 1 });
    expect(r.status).toBe(409);
    expect(await fetchLeagueRows(db, leagueId)).toEqual(before);
    expect(await actions()).toEqual([]); // a check is not a press
  });

  it("the record of presses is unreachable from a browser", async () => {
    await db.from("admin_actions").insert({ league_id: leagueId, admin_email: ADMIN, action: "probe", ok: true, message: "probe" });
    const anon = createClient(dbUrl, dbPublishable, { auth: { persistSession: false } });
    const { data } = await anon.from("admin_actions").select("*");
    expect(data ?? []).toEqual([]);
  });
});

/* START WEEKS (OQ-41 section 3, Scott 2026-11-30; server/seasonStart.js). A season names
 * the NFL week it starts in and how many teams it takes; the clock deals Week 1 at that
 * week's Tuesday 6am with whoever has joined, or moves the start back a week with fewer
 * than two. The schedule is a stub: 2031, Thursday-night openers a week apart. */
gate()("a season that starts itself", () => {
  const NAME = "Starts Itself League";
  const weekStarts = {};
  for (let w = 1; w <= 18; w++) {
    weekStarts[w] = new Date(Date.parse("2031-09-05T00:20:00Z") + (w - 1) * 7 * 864e5).toISOString();
  }
  const feed = {
    fetchWeekStarts: async () => ({ weekStarts }),
    fetchSeasonGames: async () => ({ games: [] }),
    fetchKickoffs: async () => { throw new Error("no schedule in this test"); },
    fetchDepthCharts: async () => { throw new Error("no depth charts in this test"); },
  };
  const FRIDAY_WEEK3 = Date.parse("2031-09-19T16:00:00Z");
  const TUE_WEEK4 = Date.parse("2031-09-23T10:30:00Z");
  const TUE_WEEK5 = Date.parse("2031-09-30T10:30:00Z");

  beforeEach(async () => { await resetDemo(); await db.from("leagues").delete().eq("name", NAME); });
  afterAll(async () => { await db.from("leagues").delete().eq("name", NAME); });

  const make = async (over = {}) => {
    const { token } = await makeAccount("starter@example.test");
    const r = await ops.createLeague(db, {
      accountToken: token, name: NAME, year: 2031, startWeek: 4, maxTeams: 3, feed, now: FRIDAY_WEEK3, ...over,
    });
    return { token, r, leagueId: r.body?.leagueId };
  };
  const leagueRow = async (id) => (await db.from("leagues").select("*").eq("id", id).single()).data;
  /* The league's first week - numbered as its start week, so a league starting in NFL
   * week 4 opens on Week 4 (Scott, 2026-11-30). There is only one week row until it is
   * dealt and finished. */
  const week1 = async (id) => {
    const rows = await fetchLeagueRows(db, id);
    return rows.periods.find((p) => p.type === "week");
  };
  const addTeam = (id, n) => db.from("teams").insert({ league_id: id, name: "Joiner " + n, legacy_id: "team_join" + n + Date.now() });
  const lines = (v) => v.activityLog.map((e) => e.text);

  it("refuses a start week that is already too late to deal", async () => {
    const { r } = await make({ startWeek: 3 });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/earliest .* NFL week 4/);
  });

  it("is born with its start week, its team limit, the whole clock and live numbers on", async () => {
    const { r, leagueId } = await make();
    expect(r.status).toBe(200);
    const l = await leagueRow(leagueId);
    /* live_stats since 2026-12-11 (Scott): on for every new league, off only by an admin. */
    expect(l).toMatchObject({
      season_start_week: 4, max_teams: 3,
      auto_process_schemes: true, auto_advance_week: true, auto_pull_stats: true, live_stats: true,
    });
    expect(await week1(leagueId)).toMatchObject({ number: 4, nfl_week: 4 });
    const view = hydrate(await fetchLeagueRows(db, leagueId));
    expect(view._meta).toMatchObject({ seasonStartWeek: 4, maxTeams: 3 });
    expect(view.currentPeriod).toMatchObject({ type: "week", number: 4, phase: "pre-deal" });
  });

  it("moves itself back a week when only the commissioner has joined, then deals with two", async () => {
    const { leagueId } = await make();

    // Before Tuesday 6am of week 4: nothing.
    await ops.scheduledWeeklyCycle(db, { now: TUE_WEEK4 - 3600_000, feed });
    expect((await week1(leagueId)).phase).toBe("pre-deal");

    // Tuesday, one team: the start moves to week 5, and the league is told why.
    await ops.scheduledWeeklyCycle(db, { now: TUE_WEEK4, feed });
    expect((await leagueRow(leagueId)).season_start_week).toBe(5);
    expect((await week1(leagueId))).toMatchObject({ phase: "pre-deal", number: 5, nfl_week: 5 });
    const log = hydrate(await fetchLeagueRows(db, leagueId)).activityLog;
    expect(log.some((e) => /did not start in Week 4 - fewer than 2 teams.*now starts in Week 5/.test(e.text))).toBe(true);

    // A second team joins; next Tuesday it deals.
    await addTeam(leagueId, 2);
    await ops.scheduledWeeklyCycle(db, { now: TUE_WEEK5, feed });
    const w1 = await week1(leagueId);
    expect(w1).toMatchObject({ number: 5, phase: "dealt" });
    expect(w1.dealt_at).toBeTruthy();
    // And the week after it is Week 6, in step with the NFL.
    const { token: t } = await makeAccount("starter@example.test");
    await db.from("periods").update({ phase: "schemes-processed" }).eq("id", w1.id);
    expect((await finalize(leagueId, { feed })).status).toBe(200);
    expect(hydrate(await fetchLeagueRows(db, leagueId)).currentPeriod).toMatchObject({ type: "week", number: 6 });
  });

  it("lets the commissioner move the start later - never earlier, never after the deal", async () => {
    const { token, leagueId } = await make();
    expect((await ops.setSeasonStart(db, { leagueId, token, startWeek: 6, feed, now: FRIDAY_WEEK3 })).status).toBe(200);
    expect((await leagueRow(leagueId)).season_start_week).toBe(6);
    expect(await week1(leagueId)).toMatchObject({ number: 6, nfl_week: 6 });

    const early = await ops.setSeasonStart(db, { leagueId, token, startWeek: 3, feed, now: FRIDAY_WEEK3 });
    expect(early.status).toBe(400);

    // Team limit: not below the teams already in.
    await addTeam(leagueId, 2);
    expect((await ops.setSeasonStart(db, { leagueId, token, maxTeams: 1 })).status).toBe(400);
    expect((await ops.setSeasonStart(db, { leagueId, token, maxTeams: 2 })).status).toBe(200);

    await deal(leagueId, { refresh: false, feed });
    const after = await ops.setSeasonStart(db, { leagueId, token, startWeek: 7, feed, now: FRIDAY_WEEK3 });
    expect(after.status).toBe(409);
  });

  /* OQ-51 (Scott, 2026-12-20): the standings points and the playoffs are chosen when the
   * league is made, may change until Week 1 is dealt, and are then fixed - except by a
   * site admin, from Tools. */
  it("is born with the standings points and playoffs its commissioner chose", async () => {
    const { r, leagueId } = await make({
      standingsLadder: "custom", customLadder: [10, 6, 3],
      playoffs: { startNflWeek: 16, bracketSize: 2, advancement: [2, 1] },
    });
    expect(r.status).toBe(200);
    const season = (await db.from("seasons").select("*").eq("league_id", leagueId).single()).data;
    expect(season).toMatchObject({
      standings_ladder: "custom", standings_points_override: [10, 6, 3],
      playoff_start_nfl_week: 16, playoff_bracket_size: 2, playoff_advancement: [2, 1],
    });
    const v = hydrate(await fetchLeagueRows(db, leagueId));
    expect(v._meta.standingsLadder).toBe("custom");
    expect(v.playoffConfig).toMatchObject({ startNflWeek: 16, bracketSize: 2, advancement: [2, 1] });
  });

  it("is born with the scoring its commissioner chose, in either poker game", async () => {
    const scoring = { passYardsPerPoint: 20, rushYardsPerPoint: 10, recYardsPerPoint: 10, pointsPerPassTD: 6, pointsPerRushTD: 6, pointsPerRecTD: 6, coachWin: 3, coachTie: 1, coachLoss: 0 };
    const { r, leagueId } = await make({ scoring });
    expect(r.status).toBe(200);
    expect(hydrate(await fetchLeagueRows(db, leagueId)).scoringConfig).toMatchObject(scoring);
    await db.from("leagues").delete().eq("name", NAME);
    const t = await make({ mode: "table", seats: 4, maxTeams: undefined, scoring: { ...scoring, coachWin: 5 } });
    expect(t.r.status).toBe(200);
    expect(hydrate(await fetchLeagueRows(db, t.leagueId)).scoringConfig.coachWin).toBe(5);
    await db.from("leagues").delete().eq("name", NAME);
    expect((await make({ scoring: { ...scoring, coachWin: "lots" } })).r.status).toBe(400);
  });

  it("refuses a bad ladder or playoffs at creation, and makes nothing", async () => {
    expect((await make({ standingsLadder: "custom", customLadder: [10, 6] })).r.status).toBe(400);
    expect((await make({ standingsLadder: "custom", customLadder: [3, 6, 10] })).r.status).toBe(400);
    expect((await make({ standingsLadder: "top_heavy" })).r.status).toBe(400);
    expect((await make({ playoffs: { startNflWeek: 16, bracketSize: 4, advancement: [4, 2, 1] } })).r.status).toBe(400); // 4 of 3 teams
    expect((await make({ playoffs: { startNflWeek: 4, bracketSize: 2, advancement: [2, 1] } })).r.status).toBe(400); // not after the start
    expect((await make({ playoffs: { startNflWeek: 13, bracketSize: 2, advancement: [2, 1] } })).r.status).toBe(400); // before Week 14
    expect((await make({ playoffs: { startNflWeek: 17, bracketSize: 3, advancement: [3, 2, 1] } })).r.status).toBe(200); // over by 18
    await db.from("leagues").delete().eq("name", NAME);
    expect((await make({ playoffs: { startNflWeek: 18, bracketSize: 3, advancement: [3, 2, 1] } })).r.status).toBe(400); // runs past 18
    expect((await make({ playoffs: { startNflWeek: 14, bracketSize: 3, advancement: [3, 1] } })).r.status).toBe(200); // a preset
    await db.from("leagues").delete().eq("name", NAME);
    expect((await db.from("leagues").select("id").eq("name", NAME)).data).toEqual([]);
  });

  it("lets the commissioner change the standings points and playoffs until Week 1 is dealt, then fixes them", async () => {
    const { token, leagueId } = await make();
    const set = await ops.setStandingsLadder(db, { leagueId, token, kind: "top3_bonus" });
    expect(set.status).toBe(200);
    expect(set.body.view._meta.standingsLadder).toBe("top3_bonus");
    expect(lines(set.body.view).some((l) => l.startsWith("The commissioner set the standings points: Top 3 Bonus"))).toBe(true);
    expect((await ops.setPlayoffSettings(db, { leagueId, token, startNflWeek: 15, bracketSize: 2, advancement: [2, 1] })).status).toBe(200);

    // A second team, so there is a league to deal.
    const a = await makeAccount("ladder-mgr@example.test");
    const inv = await ops.createInvite(db, { leagueId, token });
    expect((await ops.redeemInvite(db, { code: inv.body.code, accountToken: a.token, feed })).status).toBe(200);

    await deal(leagueId, { refresh: false, feed });
    const late = await ops.setStandingsLadder(db, { leagueId, token, kind: "standard" });
    expect(late.status).toBe(409);
    expect(late.body.error).toMatch(/fixed for the season/);
    expect((await ops.setPlayoffSettings(db, { leagueId, token, startNflWeek: 15, bracketSize: 3, advancement: [3, 1] })).status).toBe(409);
    expect((await ops.setPlayoffSettings(db, { leagueId, token, startNflWeek: 16, bracketSize: 2, advancement: [2, 1] })).status).toBe(409);
    const v = hydrate(await fetchLeagueRows(db, leagueId));
    expect(v._meta.standingsLadder).toBe("top3_bonus");
    expect(v.playoffConfig).toMatchObject({ startNflWeek: 15, bracketSize: 2 });

    // A site admin still can, and the league is told an admin did it.
    const adminToken = await stepAdmin();
    expect((await ops.adminSetStandingsLadder(db, { accountToken: token, leagueId, kind: "standard" })).status).toBe(403);
    const fixed = await ops.adminSetStandingsLadder(db, { accountToken: adminToken, leagueId, kind: "custom", custom: [5, 3, 1] });
    expect(fixed.status).toBe(200);
    expect(fixed.body.view._meta.standingsLadder).toBe("custom");
    expect(fixed.body.view.standingsPointsOverride).toEqual([5, 3, 1]);
    expect(lines(fixed.body.view).some((l) => l.startsWith("A Week to Week admin set the standings points: Custom"))).toBe(true);
  });

  it("has no standings points to set in a Weekly league", async () => {
    const { token, leagueId } = await make({ mode: "table", seats: 4, maxTeams: undefined });
    expect((await ops.setStandingsLadder(db, { leagueId, token, kind: "top3_bonus" })).status).toBe(400);
  });

  it("closes the door at its team limit", async () => {
    const { token, leagueId } = await make({ maxTeams: 2 });
    const inv = await ops.createInvite(db, { leagueId, token });
    const a = await makeAccount("joiner-a@example.test");
    const b = await makeAccount("joiner-b@example.test");
    expect((await ops.redeemInvite(db, { code: inv.body.code, accountToken: a.token, feed })).status).toBe(200);
    const full = await ops.redeemInvite(db, { code: inv.body.code, accountToken: b.token, feed });
    expect(full.status).toBe(409);
    expect(full.body.reason).toBe("full");
  });

  /* A WEEKLY TABLE TOO (Scott, 2026-12-01: "start week for weekly should mimic the way
   * season league is done"). Same clock and the same at-least-two rule, counting who would
   * be dealt in; after the first deal the lobby keeps taking people. */
  it("starts a Weekly table the same way, and keeps taking players after", async () => {
    const { token, r, leagueId } = await make({ mode: "table", seats: 4, maxTeams: undefined });
    expect(r.status).toBe(200);
    expect(await leagueRow(leagueId)).toMatchObject({
      mode: "table", season_start_week: 4, table_seats: 4,
      auto_process_schemes: true, auto_advance_week: true, auto_pull_stats: true, live_stats: true,
    });
    expect(await week1(leagueId)).toMatchObject({ number: 4, nfl_week: 4, phase: "pre-deal" });
    expect(hydrate(await fetchLeagueRows(db, leagueId))._meta).toMatchObject({ mode: "table", seasonStartWeek: 4 });

    // A Weekly league's size moves on the Players screen, not here.
    expect((await ops.setSeasonStart(db, { leagueId, token, maxTeams: 6 })).status).toBe(400);

    // Only the dealer: the start moves to week 5.
    await ops.scheduledWeeklyCycle(db, { now: TUE_WEEK4, feed });
    expect((await leagueRow(leagueId)).season_start_week).toBe(5);
    expect(await week1(leagueId)).toMatchObject({ phase: "pre-deal", number: 5 });

    // One player joins; next Tuesday it deals to the two of them.
    const inv = await ops.createInvite(db, { leagueId, token });
    const a = await makeAccount("table-a@example.test");
    expect((await ops.redeemInvite(db, { code: inv.body.code, accountToken: a.token, feed })).status).toBe(200);
    await ops.scheduledWeeklyCycle(db, { now: TUE_WEEK5, feed });
    const w1 = await week1(leagueId);
    expect(w1).toMatchObject({ number: 5, phase: "dealt" });
    expect(w1.participant_team_ids).toHaveLength(2);

    // After the deal people still join, up to the size, for a later week.
    const b = await makeAccount("table-b@example.test");
    expect((await ops.redeemInvite(db, { code: inv.body.code, accountToken: b.token, feed })).status).toBe(200);
    expect((await ops.setSeasonStart(db, { leagueId, token, startWeek: 7, feed, now: FRIDAY_WEEK3 })).status).toBe(409);
  });

  it("leaves a league made without a start week exactly as before - its commissioner deals Week 1", async () => {
    const { token } = await makeAccount("starter@example.test");
    const r = await ops.createLeague(db, { accountToken: token, name: NAME, year: 2031, feed, now: FRIDAY_WEEK3 });
    const l = await leagueRow(r.body.leagueId);
    expect(l).toMatchObject({ season_start_week: null, max_teams: null, auto_advance_week: false });
  });
});

/* THE PUBLIC CUT-OFF (OQ-44, Scott 2026-12-09; server/seasonStart.js). A new Full Season
 * league or Last Digit game may only start in NFL weeks 1 to 10 unless an admin makes it;
 * a Weekly table is never closed. Same stub schedule as above: week 10's Tuesday 6am deal
 * is 2031-11-04 at 11:00Z (EST by then), so the Monday is open and the Wednesday closed. */
gate()("the public cut-off (OQ-44)", () => {
  const NAME = "Cut Off League";
  const ADMIN = "cutoff-admin@example.test";
  const weekStarts = {};
  for (let w = 1; w <= 18; w++) {
    weekStarts[w] = new Date(Date.parse("2031-09-05T00:20:00Z") + (w - 1) * 7 * 864e5).toISOString();
  }
  const feed = {
    fetchWeekStarts: async () => ({ weekStarts }),
    fetchSeasonGames: async () => ({ games: [] }),
    fetchKickoffs: async () => { throw new Error("no schedule in this test"); },
    fetchDepthCharts: async () => { throw new Error("no depth charts in this test"); },
  };
  const FRIDAY_WEEK3 = Date.parse("2031-09-19T16:00:00Z");
  const MONDAY_WEEK10 = Date.parse("2031-11-03T16:00:00Z");
  const WEDNESDAY_WEEK10 = Date.parse("2031-11-05T16:00:00Z");

  beforeEach(async () => { await resetDemo(); await db.from("leagues").delete().eq("name", NAME); });
  afterAll(async () => {
    await db.from("leagues").delete().eq("name", NAME);
    await db.from("site_admins").delete().eq("email", ADMIN);
  });

  const player = async () => (await makeAccount("cutoff-" + Date.now() + "@example.test")).token;
  const admin = async () => {
    const acct = await accountFor(ADMIN);
    await db.from("site_admins").upsert({ email: ADMIN, note: "test" }, { onConflict: "email" });
    return acct.token;
  };
  const create = (token, over) => ops.createLeague(db, { now: inSeason(), accountToken: token, name: NAME, year: 2031, feed, ...over });
  const count = async () => (await db.from("leagues").select("id").eq("name", NAME)).data.length;

  it("closes a Full Season league and a Last Digit game once week 10's deal has gone, and writes nothing", async () => {
    const token = await player();
    const season = await create(token, { startWeek: 11, maxTeams: 4, now: WEDNESDAY_WEEK10 });
    expect(season.status).toBe(403);
    expect(season.body.reason).toBe("closed");
    expect(season.body.error).toMatch(/Week 10/);
    // The old no-start-week path is not a way round it.
    expect((await create(token, { now: WEDNESDAY_WEEK10 })).status).toBe(403);
    expect((await create(token, { mode: "lastdigit", startWeek: 3, teamDraw: "random", now: WEDNESDAY_WEEK10 })).status).toBe(403);
    expect(await count()).toBe(0);
  });

  it("is still open on the Monday, for a start in week 10 and no later", async () => {
    const token = await player();
    expect((await create(token, { startWeek: 11, maxTeams: 4, now: MONDAY_WEEK10 })).status).toBe(400);
    expect((await create(token, { mode: "lastdigit", startWeek: 11, teamDraw: "random", now: MONDAY_WEEK10 })).status).toBe(400);
    expect((await create(token, { startWeek: 10, maxTeams: 4, now: MONDAY_WEEK10 })).status).toBe(200);
  });

  it("never closes a Weekly table", async () => {
    const r = await create(await player(), { mode: "table", seats: 4, startWeek: 12, now: WEDNESDAY_WEEK10 });
    expect(r.status).toBe(200);
  });

  /* OQ-52 (Scott, 2026-12-20). Week 18 kicks off 2032-01-02 00:20Z, so its Tuesday 6am
   * deal is 2031-12-30 at 11:00Z: the Monday is open and the Wednesday closed. */
  const MONDAY_WEEK18 = Date.parse("2031-12-29T16:00:00Z");
  const WEDNESDAY_WEEK18 = Date.parse("2031-12-31T16:00:00Z");

  it("closes a Weekly league to everybody once the Week 18 deal has gone out, admins too (OQ-52)", async () => {
    const token = await player();
    const r = await create(token, { mode: "table", seats: 4, startWeek: 18, now: WEDNESDAY_WEEK18 });
    expect(r.status).toBe(403);
    expect(r.body.reason).toBe("closed");
    expect(r.body.error).toMatch(/Week 18/);
    // No start week named is not a way round it, and neither is being an admin.
    expect((await create(token, { mode: "table", seats: 4, now: WEDNESDAY_WEEK18 })).status).toBe(403);
    expect((await create(await admin(), { mode: "table", seats: 4, startWeek: 18, now: WEDNESDAY_WEEK18 })).status).toBe(403);
    expect(await count()).toBe(0);
    // The Monday before, Week 18 is still a week to start in.
    expect((await create(token, { mode: "table", seats: 4, startWeek: 18, now: MONDAY_WEEK18 })).status).toBe(200);
  });

  it("tells the create screen a Weekly league is closed after the Week 18 deal (OQ-52)", async () => {
    const before = await ops.seasonStartOptions(db, { accountToken: await player(), year: 2031, feed, now: MONDAY_WEEK18 });
    expect(before.body.weeklyClosedMessage).toBeNull();
    const after = await ops.seasonStartOptions(db, { accountToken: await admin(), year: 2031, feed, now: WEDNESDAY_WEEK18 });
    expect(after.body.weeklyClosedMessage).toMatch(/Week 18/);
  });

  it("stops anybody joining a Weekly league once the Week 18 deal has gone out, and keeps the invite (OQ-52)", async () => {
    const boss = await player();
    const made = await create(boss, { mode: "table", seats: 6, startWeek: 12, now: WEDNESDAY_WEEK10 });
    expect(made.status).toBe(200);
    const leagueId = made.body.leagueId;
    const inv = await ops.createInvite(db, { leagueId, token: boss, teamId: null, role: "manager" });
    expect(inv.status).toBe(200);
    const teams = async () => (await db.from("teams").select("id").eq("league_id", leagueId)).data.length;
    const usesNow = async () => (await db.from("invites").select("uses").eq("league_id", leagueId)).data[0].uses;

    const late = await player();
    const r = await ops.redeemInvite(db, { code: inv.body.code, accountToken: late, feed, now: WEDNESDAY_WEEK18 });
    expect(r.status).toBe(409);
    expect(r.body.reason).toBe("closed");
    expect(r.body.error).toMatch(/renewed/);
    expect(await teams()).toBe(1);
    expect(await usesNow()).toBe(0);
    const { data: member } = await db.from("league_members").select("id").eq("league_id", leagueId).neq("role", "commissioner");
    expect(member).toHaveLength(0);

    // The Monday before, the same invite still lets them in.
    expect((await ops.redeemInvite(db, { code: inv.body.code, accountToken: late, feed, now: MONDAY_WEEK18 })).status).toBe(200);
    expect(await teams()).toBe(2);
  });

  it("lets an admin make either game after the cut-off, starting any week", async () => {
    const token = await admin();
    expect((await create(token, { startWeek: 12, maxTeams: 4, now: WEDNESDAY_WEEK10 })).status).toBe(200);
    await db.from("leagues").delete().eq("name", NAME); // one account, one name: a league key each
    expect((await create(token, { mode: "lastdigit", startWeek: 14, teamDraw: "random", now: WEDNESDAY_WEEK10 })).status).toBe(200);
  });

  it("tells the create screen, and tells an admin nothing", async () => {
    const closed = await ops.seasonStartOptions(db, { accountToken: await player(), year: 2031, feed, now: WEDNESDAY_WEEK10 });
    expect(closed.body).toMatchObject({ publicLatest: 10 });
    expect(closed.body.closedMessage).toMatch(/Week 10/);
    const open = await ops.seasonStartOptions(db, { accountToken: await player(), year: 2031, feed, now: FRIDAY_WEEK3 });
    expect(open.body).toMatchObject({ publicLatest: 10, closedMessage: null });
    const boss = await ops.seasonStartOptions(db, { accountToken: await admin(), year: 2031, feed, now: WEDNESDAY_WEEK10 });
    expect(boss.body).toMatchObject({ publicLatest: null, closedMessage: null });
    /* Scott, 2026-12-20: each start week comes with its deal date, a Tuesday before that
     * week's first kickoff, so the screen can name the day. */
    for (const w of open.body.weeks) {
      const at = Date.parse(open.body.dealsAt[w]);
      expect(new Date(at).getUTCDay()).toBe(2);
      expect(at).toBeLessThan(Date.parse(weekStarts[w]));
    }
  });

  it("is closed in the off-season, when this year's schedule is not out but last year's is", async () => {
    const offSeason = { ...feed, fetchWeekStarts: async ({ season }) => ({ weekStarts: season === 2031 ? weekStarts : {} }) };
    const r = await ops.createLeague(db, { accountToken: await player(), name: NAME, year: 2032, feed: offSeason, now: Date.parse("2032-02-15T16:00:00Z") });
    expect(r.status).toBe(403);
  });

  it("is closed to every game before June 1, Weekly included, and open to an admin (OQ-48)", async () => {
    const MAY_31 = Date.parse("2031-05-31T16:00:00Z");
    const token = await player();
    for (const over of [{ startWeek: 1, maxTeams: 4 }, { mode: "table", seats: 4, startWeek: 1 }, { mode: "lastdigit", startWeek: 1, teamDraw: "random" }]) {
      const r = await create(token, { ...over, now: MAY_31 });
      expect(r.status).toBe(403);
      expect(r.body.error).toMatch(/June 1/);
    }
    expect(await count()).toBe(0);
    const options = await ops.seasonStartOptions(db, { accountToken: token, year: 2031, feed, now: MAY_31 });
    expect(options.body.offSeasonMessage).toMatch(/June 1/);
    expect((await create(await admin(), { mode: "table", seats: 4, startWeek: 1, now: MAY_31 })).status).toBe(200);
  });

  it("will not let a commissioner move the start past week 10", async () => {
    const token = await player();
    const made = await create(token, { startWeek: 4, maxTeams: 4, now: FRIDAY_WEEK3 });
    const leagueId = made.body.leagueId;
    const late = await ops.setSeasonStart(db, { leagueId, token, startWeek: 11, feed, now: FRIDAY_WEEK3 });
    expect(late.status).toBe(400);
    expect(late.body.error).toMatch(/Week 10/);
    expect((await ops.setSeasonStart(db, { leagueId, token, startWeek: 10, feed, now: FRIDAY_WEEK3 })).status).toBe(200);
  });
});

/* OQ-42: live, unofficial in-game numbers, against real Postgres.
 *
 * The rules are covered without a database in tests/liveStats.test.js. What only a real
 * PostgREST can show is the promise the whole pilot rests on: the minute job writes its
 * snapshot and NOTHING ELSE - not one stat line moves - and the opt-in genuinely gates
 * both the job and the read.
 */
gate()("live stats (OQ-42)", () => {
  beforeEach(() => resetDemo());

  const NOW = Date.now();
  const at = (t) => new Date(t).toISOString();

  /* The league's current week, opened up for live numbers: a skill starter who carries a
   * gsis, the coach starter, and a kickoff an hour ago for both their teams. */
  const scene = async () => {
    const rows = await fetchLeagueRows(db, leagueId);
    const view = hydrate(rows);
    const period = rows.periods.find((p) => p.id === view._meta.periodId);
    const { data: slots } = await db
      .from("roster_slots").select("*, players(*)").eq("period_id", period.id).eq("area", "starter");
    const skill = slots.find((s) => s.players && s.players.position !== "Coach" && s.players.external_ids?.gsis);
    const coach = slots.find((s) => s.players && s.players.position === "Coach");
    if (!skill || !coach) throw new Error("the demo week has no gsis starter and coach to test with");
    const kickoffs = {
      [skill.players.nfl_team]: { at: at(NOW - 60 * 60 * 1000) },
      [coach.players.nfl_team]: { at: at(NOW - 60 * 60 * 1000) },
    };
    await db.from("periods").update({ phase: "stats", nfl_week: 2, kickoffs }).eq("id", period.id);
    const year = rows.seasons.find((s) => s.id === period.season_id).year;
    return { period, year, skill: skill.players, coach: coach.players };
  };

  const fakeClient = ({ skill, coach }) => {
    const calls = { games: 0, stats: 0 };
    const [first, ...rest] = skill.name.split(" ");
    return {
      calls,
      requests: () => calls.games + calls.stats,
      games: async () => {
        calls.games++;
        return [{
          id: 77, status_state: "in_progress", status: "2nd Quarter",
          home_team: { full_name: coach.nfl_team }, visitor_team: { full_name: "Nowhere Ghosts" },
          home_team_score: 10, visitor_team_score: 3,
        }];
      },
      stats: async () => {
        calls.stats++;
        return [{
          player: { first_name: first, last_name: rest.join(" "), position_abbreviation: skill.position },
          team: { full_name: skill.nfl_team },
          game: { id: 77 },
          passing_yards: 123, passing_touchdowns: 1, rushing_yards: 4, rushing_touchdowns: 0,
          receiving_yards: 61, receiving_touchdowns: 0,
        }];
      },
    };
  };

  const setLive = (enabled) => db.from("leagues").update({ live_stats: enabled }).eq("id", leagueId);
  const statLines = async (periodId) =>
    (await db.from("stat_lines").select("*").eq("period_id", periodId).order("id")).data;
  const clearSnapshots = (year) => db.from("live_stat_snapshots").delete().eq("season", year);

  it("does nothing - no request, no write - for a league that has not opted in", async () => {
    const sc = await scene();
    await setLive(false);
    await clearSnapshots(sc.year);
    const client = fakeClient(sc);

    const r = await scheduledLivePull(db, { client, now: NOW });
    expect(r.ok).toBe(true);
    expect(client.calls).toEqual({ games: 0, stats: 0 });
    const { data } = await db.from("live_stat_snapshots").select("*").eq("season", sc.year);
    expect(data).toEqual([]);

    const token = await asManager(T1);
    const read = await ops.liveStats(db, { leagueId, token });
    expect(read.status).toBe(200);
    expect(read.body.on).toBe(false);
  });

  it("is off entirely with no key, whatever the leagues say", async () => {
    const sc = await scene();
    await setLive(true);
    const r = await scheduledLivePull(db, { key: null, now: NOW });
    expect(r).toMatchObject({ ok: true, requests: 0 });
    expect(r.why).toContain("BALLDONTLIE_API_KEY");
    await setLive(false);
    await clearSnapshots(sc.year);
  });

  it("writes the snapshot, moves NOT ONE stat line, and hands members their own players", async () => {
    const sc = await scene();
    await setLive(true);
    await clearSnapshots(sc.year);
    const before = await statLines(sc.period.id);

    const r = await scheduledLivePull(db, { client: fakeClient(sc), now: NOW });
    expect(r.ok).toBe(true);
    expect(r.weeks).toEqual([expect.objectContaining({ season: sc.year, week: 2, status: "read", lines: 1 })]);

    /* The pilot's one promise: display only. */
    expect(await statLines(sc.period.id)).toEqual(before);

    const token = await asManager(T1);
    const read = await ops.liveStats(db, { leagueId, token });
    expect(read.status).toBe(200);
    expect(read.body.on).toBe(true);
    const skillLegacy = (await db.from("players").select("legacy_id").eq("league_id", leagueId).eq("name", sc.skill.name).eq("nfl_team", sc.skill.nfl_team).single()).data.legacy_id;
    expect(read.body.lines[skillLegacy]).toEqual({ passYards: 123, passTds: 1, rushYards: 4, rushTds: 0, recYards: 61, recTds: 0 });
    expect(read.body.teams[sc.coach.nfl_team]).toMatchObject({ result: null, score: 10, oppScore: 3, status: "2nd Quarter" }); // a coach waits for the final (Scott, 2026-12-20)
    expect(JSON.stringify(read.body)).not.toContain(String(sc.skill.external_ids.gsis));

    await setLive(false);
    await clearSnapshots(sc.year);
  });

  it("reads nothing when no game of the week is on", async () => {
    const sc = await scene();
    await setLive(true);
    await db.from("periods").update({ kickoffs: { [sc.skill.nfl_team]: { at: at(NOW + 24 * 60 * 60 * 1000) } } }).eq("id", sc.period.id);
    const client = fakeClient(sc);
    const r = await scheduledLivePull(db, { client, now: NOW });
    expect(r).toMatchObject({ ok: true, why: "no game on" });
    expect(client.calls.games).toBe(0);
    await setLive(false);
  });

  /* The site admins' since 2026-12-11 (OQ-41, #8b). */
  it("only a site admin switches the live numbers, and it survives an ordinary write", async () => {
    for (const accountToken of [await asManager(T1), await asCommissioner()]) {
      expect((await ops.adminSetLiveStats(db, { leagueId, accountToken, enabled: true })).status).toBe(403);
    }
    const accountToken = await stepAdmin();
    const r = await ops.adminSetLiveStats(db, { leagueId, accountToken, enabled: true });
    expect(r.status).toBe(200);
    expect(r.body.view._meta.liveStats).toBe(true);
    expect(r.body.view.activityLog.some((e) => e.text === "A Week to Week admin turned live in-game numbers on.")).toBe(true);
    expect((await ops.adminSetLiveStats(db, { leagueId, accountToken, enabled: "yes" })).status).toBe(400);

    await setRosters(leagueId, false);
    await setRosters(leagueId, true);
    const { data } = await db.from("leagues").select("live_stats").eq("id", leagueId).single();
    expect(data.live_stats).toBe(true);

    const off = await ops.adminSetLiveStats(db, { leagueId, accountToken, enabled: false });
    expect(off.body.view._meta.liveStats).toBe(false);
  });
});

/* RENEWING A LEAGUE (OQ-48, Scott 2026-12-17; server/offseason.js for the dates). The
 * 2031 season's Super Bowl is week 22, 2032-02-06; it closes two weeks later. Renewal for
 * 2032 opens June 1 and ends at week 10's deal. */
gate()("renewing a league for next season (OQ-48)", () => {
  const NAME = "Renewal League";
  const DAY = 864e5;
  const sched = (firstThursday) => {
    const out = {};
    for (let w = 1; w <= 22; w++) out[w] = new Date(Date.parse(firstThursday) + (w - 1) * 7 * DAY).toISOString();
    return out;
  };
  const S = { 2031: sched("2031-09-05T00:20:00Z"), 2032: sched("2032-09-10T00:20:00Z"), 2033: sched("2033-09-09T00:20:00Z") };
  const feed = {
    fetchWeekStarts: async ({ season }) => ({ weekStarts: S[season] ?? {} }),
    fetchSeasonGames: async () => ({ games: [] }),
    fetchKickoffs: async () => { throw new Error("no kickoffs in this test"); },
    fetchDepthCharts: async () => { throw new Error("no depth charts in this test"); },
  };
  const AUGUST = Date.parse("2031-08-15T16:00:00Z");
  const CLOSE = Date.parse(S[2031][22]) + 14 * DAY;
  const APRIL = Date.parse("2032-04-10T16:00:00Z");
  const JUNE = Date.parse("2032-06-02T16:00:00Z");
  const WEEK10_2032 = Date.parse(S[2032][10]); // after that Tuesday's deal

  beforeEach(async () => { await resetDemo(); await db.from("leagues").delete().like("name", NAME + "%"); });
  afterAll(async () => {
    await db.from("leagues").delete().like("name", NAME + "%");
    await db.from("season_finishes").delete().like("league_name", NAME + "%");
  });

  /* A Full Season league of two: the commissioner's team and one manager's. */
  async function league(over = {}) {
    const boss = await makeAccount("renew-boss-" + Date.now() + "@example.test");
    const r = await ops.createLeague(db, { accountToken: boss.token, name: NAME, year: 2031, feed, now: AUGUST, startWeek: 1, maxTeams: 4, teamName: "Boss Team", ...over });
    expect(r.status).toBe(200);
    const leagueId = r.body.leagueId;
    const mgr = await makeAccount("renew-mgr-" + Date.now() + "@example.test");
    if ((over.mode ?? "season") === "season") {
      const added = await ops.addTeam(db, { leagueId, token: boss.token, name: "Second Team" });
      expect(added.status).toBe(200);
      const { data: team } = await db.from("teams").select("id").eq("league_id", leagueId).eq("name", "Second Team").single();
      await db.from("league_members").insert({ league_id: leagueId, user_id: mgr.userId, role: "manager", team_id: team.id });
      await db.from("profiles").upsert({ user_id: mgr.userId, first_name: "Dana", last_name: "Kowalski" }, { onConflict: "user_id" });
    }
    return { leagueId, boss, mgr };
  }
  const seasonOf = async (leagueId) => (await db.from("seasons").select("*").eq("league_id", leagueId)).data;
  const finishesOf = async (leagueId) => (await db.from("season_finishes").select("*").eq("league_id", leagueId)).data;

  it("lets a manager leave a renewed league before the first deal, keeping their trophies, and not after", async () => {
    const { leagueId, boss, mgr } = await league();
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    expect((await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: JUNE })).status).toBe(200);
    expect((await ops.leaveLeague(db, { leagueId, token: boss.token, feed, now: JUNE })).status).toBe(409);
    const r = await ops.leaveLeague(db, { leagueId, token: mgr.token, feed, now: JUNE });
    expect(r.status).toBe(200);
    const { data: teams } = await db.from("teams").select("name").eq("league_id", leagueId);
    expect(teams.map((t) => t.name)).toEqual(["Boss Team"]);
    const { data: kept } = await db.from("season_finishes").select("team_name").eq("user_id", mgr.userId);
    expect(kept).toEqual([{ team_name: "Second Team" }]);
    expect((await ops.leaveLeague(db, { leagueId, token: mgr.token, feed, now: JUNE })).status).toBeGreaterThanOrEqual(400);
  });

  it("does not close before two weeks after the Super Bowl", async () => {
    const { leagueId } = await league();
    const r = await ops.closeSeason(db, { leagueId, feed, now: CLOSE - 1 });
    expect(r.closed).toBe(false);
    expect((await seasonOf(leagueId))[0].closed_at).toBeNull();
  });

  it("closes once: every team's finish written for its manager, as First L., never twice", async () => {
    const { leagueId, mgr } = await league();
    const r = await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    expect(r).toMatchObject({ closed: true, rows: 2 });
    expect((await seasonOf(leagueId))[0].closed_at).not.toBeNull();
    const rows = await finishesOf(leagueId);
    expect(rows).toHaveLength(2);
    const dana = rows.find((x) => x.user_id === mgr.userId);
    expect(dana).toMatchObject({ league_name: NAME, game: "season", season_year: 2031, team_name: "Second Team", owner_name: "Dana K.", team_count: 2 });
    expect((await ops.closeSeason(db, { leagueId, feed, now: CLOSE + DAY })).why).toBe("already closed");
    expect(await finishesOf(leagueId)).toHaveLength(2);
  });

  it("will not renew before June 1, or for anyone but the commissioner", async () => {
    const { leagueId, boss, mgr } = await league();
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    const early = await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: APRIL });
    expect(early.status).toBe(409);
    expect(early.body.error).toMatch(/June 1/);
    expect((await ops.renewLeague(db, { leagueId, token: mgr.token, feed, now: JUNE })).status).toBe(403);
    expect((await seasonOf(leagueId))[0].year).toBe(2031);
  });

  it("renews: a fresh 2032 season, pre-deal from Week 1, same teams and settings, trophies kept", async () => {
    const { leagueId, boss } = await league();
    await db.from("seasons").update({ scoring_next: { yardsPerPoint: 20, pointsPerTD: 6, coachWin: 2, coachTie: 1, coachLoss: 0 } }).eq("league_id", leagueId);
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    const r = await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: JUNE });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ year: 2032, startWeek: 1 });

    const seasons = await seasonOf(leagueId);
    expect(seasons).toHaveLength(1);
    expect(seasons[0]).toMatchObject({ year: 2032, closed_at: null, playoff_completed: false, champion_team_id: null, scoring_next: null });
    expect(seasons[0].renewed_at).not.toBeNull();
    expect(seasons[0].scoring_config.yardsPerPoint).toBe(20);
    const { data: periods } = await db.from("periods").select("type, number, phase").eq("season_id", seasons[0].id);
    expect(periods).toEqual([{ type: "week", number: 1, phase: "pre-deal" }]);
    expect(r.body.view.teams.map((t) => t.name).sort()).toEqual(["Boss Team", "Second Team"]);
    expect(r.body.view._meta.renewedAt).not.toBeNull();
    expect(await finishesOf(leagueId)).toHaveLength(2);
    // Teams are unlocked again until the first deal (OQ-47).
    expect((await ops.addTeam(db, { leagueId, token: boss.token, name: "Third Team" })).status).toBe(200);
    // And it cannot be renewed a second time.
    expect((await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: JUNE })).status).toBe(409);
  });

  it("lets the commissioner pick a later start week, and not one past week 10", async () => {
    const { leagueId, boss } = await league();
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    expect((await ops.renewLeague(db, { leagueId, token: boss.token, startWeek: 11, feed, now: JUNE })).status).toBe(400);
    const r = await ops.renewLeague(db, { leagueId, token: boss.token, startWeek: 3, feed, now: JUNE });
    expect(r.body.startWeek).toBe(3);
    expect((await db.from("leagues").select("season_start_week").eq("id", leagueId).single()).data.season_start_week).toBe(3);
  });

  it("cannot be renewed once week 10's deal has gone", async () => {
    const { leagueId, boss } = await league();
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    const late = await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: WEEK10_2032 });
    expect(late.status).toBe(409);
    expect(late.body.error).toMatch(/Week 10/);
  });

  it("hands Last Digit's NFL teams out afresh", async () => {
    const { leagueId, boss } = await league({ mode: "lastdigit", startWeek: 1, teamDraw: "random", maxTeams: undefined });
    await db.from("teams").update({ nfl_team: "DET" }).eq("league_id", leagueId);
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    const r = await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: JUNE });
    expect(r.status).toBe(200);
    const { data: teams } = await db.from("teams").select("nfl_team").eq("league_id", leagueId);
    expect(teams.every((t) => t.nfl_team === null)).toBe(true);
  });

  it("shows your trophy case, another player's card, and the league's Past Champions - names as First L.", async () => {
    const { leagueId, boss, mgr } = await league();
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    const mine = await trophies.myTrophies(db, { accountToken: mgr.token });
    expect(mine.body.trophies).toEqual([expect.objectContaining({ year: 2031, league: NAME, team: "Second Team", of: 2 })]);
    expect(JSON.stringify(mine.body)).not.toMatch(/user_id|@example/);

    const { data: team } = await db.from("teams").select("legacy_id").eq("league_id", leagueId).eq("name", "Second Team").single();
    const card = await trophies.playerCard(db, { leagueId, token: boss.token, teamId: team.legacy_id });
    expect(card.body.player).toMatchObject({ name: "Dana K.", initials: "DK" });
    expect(card.body.trophies).toHaveLength(1);
    expect(JSON.stringify(card.body)).not.toMatch(/Kowalski|@example/);
    // Not a member: nothing.
    const stranger = await makeAccount("renew-stranger-" + Date.now() + "@example.test");
    expect((await trophies.playerCard(db, { leagueId, token: stranger.token, teamId: team.legacy_id })).status).toBe(401);

    const history = await trophies.leagueHistory(db, { leagueId, token: boss.token });
    expect(history.body.year).toBe(2031);
    expect(history.body.top.length).toBeGreaterThan(0);
    expect(history.body.champions.every((c) => c.year === 2031)).toBe(true);
  });

  it("the hourly job closes, emails the commissioner once, and removes a league not renewed - trophies kept", async () => {
    const { leagueId } = await league();
    let run = await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: CLOSE });
    expect(run.body.ok).toBe(true);
    expect((await seasonOf(leagueId))[0].closed_at).not.toBeNull();

    await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: JUNE });
    expect(Object.keys((await seasonOf(leagueId))[0].renewal_notices)).toEqual(["renew_open"]);
    run = await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: JUNE + DAY });
    expect(run.body.leagues.filter((l) => l.step === "remind")).toHaveLength(0);

    // Not renewed: removed at the 2032 season's close, and not before.
    const nextClose = Date.parse(S[2032][22]) + 14 * DAY;
    await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: nextClose - DAY });
    expect((await db.from("leagues").select("id").eq("id", leagueId)).data).toHaveLength(1);
    await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: nextClose });
    expect((await db.from("leagues").select("id").eq("id", leagueId)).data).toHaveLength(0);
    const kept = (await db.from("season_finishes").select("league_id, league_name").eq("league_name", NAME)).data;
    expect(kept.length).toBeGreaterThanOrEqual(2);
    expect(kept.every((k) => k.league_id === null)).toBe(true);
    await db.from("season_finishes").delete().eq("league_name", NAME);
  });

  it("renews without a team nobody holds any more, in a Full Season league too", async () => {
    const { leagueId, boss, mgr } = await league();
    await db.from("league_members").delete().eq("league_id", leagueId).eq("user_id", mgr.userId);
    await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
    expect((await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: JUNE })).status).toBe(200);
    const { data: teams } = await db.from("teams").select("name").eq("league_id", leagueId);
    expect(teams.map((t) => t.name)).toEqual(["Boss Team"]);
  });

  describe("the safety net: saved copies, and putting a league back", () => {
    afterAll(async () => { await db.from("league_snapshots").delete().like("league_name", NAME + "%"); });

    it("a copy covers every table that holds a league's rows", async () => {
      const { leagueId } = await league();
      const id = await safetyNet.saveCopy(db, leagueId, "deleted");
      const { data } = await db.from("league_snapshots").select("data").eq("id", id).single();
      expect(data.data.unlisted).toEqual([]);
      expect(data.data.teams).toHaveLength(2);
      expect(data.data.league_members.length).toBeGreaterThanOrEqual(2);
    });

    it("only a site admin lists or puts back copies", async () => {
      const { leagueId, boss } = await league();
      const id = await safetyNet.saveCopy(db, leagueId, "deleted");
      expect((await safetyNet.adminSavedCopies(db, { accountToken: boss.token })).status).toBe(403);
      expect((await safetyNet.adminRestoreCopy(db, { accountToken: boss.token, snapshotId: id })).status).toBe(403);
    });

    it("puts a removed league back - teams, members, trophies - and the hourly job leaves it alone", async () => {
      const { leagueId, mgr } = await league();
      await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: CLOSE });
      const nextClose = Date.parse(S[2032][22]) + 14 * DAY;
      await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: nextClose });
      expect((await db.from("leagues").select("id").eq("id", leagueId)).data).toHaveLength(0);

      const admin = await stepAdmin();
      const list = await safetyNet.adminSavedCopies(db, { accountToken: admin, query: NAME });
      const copy = list.body.copies.find((c) => c.leagueId === leagueId && c.reason === "removed");
      expect(copy).toMatchObject({ stillThere: false, teams: 2, season: 2031 });

      const r = await safetyNet.adminRestoreCopy(db, { accountToken: admin, snapshotId: copy.id });
      expect(r.status).toBe(200);
      const { data: teams } = await db.from("teams").select("name").eq("league_id", leagueId).order("name");
      expect(teams.map((t) => t.name)).toEqual(["Boss Team", "Second Team"]);
      const { data: member } = await db.from("league_members").select("role").eq("league_id", leagueId).eq("user_id", mgr.userId);
      expect(member).toEqual([{ role: "manager" }]);
      expect((await finishesOf(leagueId)).length).toBe(2);

      await ops.scheduledOffseason(db, { feed, leagueIds: [leagueId], now: nextClose + 3600e3 });
      expect((await db.from("leagues").select("id").eq("id", leagueId)).data).toHaveLength(1);
      await db.from("season_finishes").delete().eq("league_name", NAME);
    });

    it("undoes a renewal: last season back, and the renewed one saved in case", async () => {
      const { leagueId, boss } = await league();
      await ops.closeSeason(db, { leagueId, feed, now: CLOSE });
      expect((await ops.renewLeague(db, { leagueId, token: boss.token, feed, now: JUNE })).status).toBe(200);
      expect((await seasonOf(leagueId))[0].year).toBe(2032);

      const admin = await stepAdmin();
      const list = await safetyNet.adminSavedCopies(db, { accountToken: admin, query: NAME });
      const before = list.body.copies.find((c) => c.leagueId === leagueId && c.reason === "renewed");
      expect(before.stillThere).toBe(true);
      expect((await safetyNet.adminRestoreCopy(db, { accountToken: admin, snapshotId: before.id })).status).toBe(200);

      const seasons = await seasonOf(leagueId);
      expect(seasons).toHaveLength(1);
      expect(seasons[0].year).toBe(2031);
      expect(seasons[0].closed_at).not.toBeNull();
      const again = await safetyNet.adminSavedCopies(db, { accountToken: admin, query: NAME });
      expect(again.body.copies.some((c) => c.leagueId === leagueId && c.reason === "restore" && c.season === 2032)).toBe(true);
      await db.from("season_finishes").delete().eq("league_name", NAME);
    });
  });
});
