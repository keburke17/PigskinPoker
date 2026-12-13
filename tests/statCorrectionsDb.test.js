/**
 * Stat corrections until Thursday 3am (OQ-45), against the real local Postgres.
 *
 * What only a database can prove: that apply_stat_corrections writes the stat line, the
 * week's results, the season totals, the grey bench and free-agent lines, the record and
 * the activity lines TOGETHER; that a correction re-ranks the week the way finalize would
 * have; that running it again changes nothing; that a closed week is left alone; and that
 * a pass which lost the race to the clock writes nothing at all.
 *
 * It builds its own scored week inside the demo league - a period numbered far past the
 * season, with two teams, their starters and a bench player - so it does not depend on
 * where the demo league happens to be, and takes it all away afterwards.
 *
 * Skips itself when the local stack isn't running:  npx supabase start
 */

import { describe, it, expect, afterAll, beforeEach } from "vitest";
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import * as ops from "../server/operations.js";
import { fetchLeagueRows, hydrate } from "../server/league.js";
import { scoreFinishedWeek } from "../src/engine/index.js";

const WEEK = 97; // far past any real week, so it is "after" every result the demo has
const NFL_WEEK = 17;
let db, available = false, skipReason = "", leagueId, season, teams, built = null, localUrl, publishable;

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
  if (!env?.url || !env.secret) {
    skipReason = skipReason || "local Supabase env incomplete";
    return;
  }
  db = createClient(env.url, env.secret, { auth: { persistSession: false } });
  localUrl = env.url;
  publishable = env.publishable;
  const { data: league } = await db.from("leagues").select("id").eq("name", "Pigskin Poker (Demo League)").maybeSingle();
  if (!league) {
    skipReason = "demo league not seeded - run `npm run db:reset`";
    return;
  }
  leagueId = league.id;
  const { error: missing } = await db.from("stat_corrections").select("id").limit(1);
  if (missing) {
    skipReason = "the stat_corrections table is missing - run `npm run dev` or `npm run db:reset`";
    return;
  }
  const { data: s } = await db.from("seasons").select("*").eq("league_id", leagueId).order("year", { ascending: false }).limit(1).maybeSingle();
  season = s;
  const { data: t } = await db.from("teams").select("*").eq("league_id", leagueId).order("created_at").order("id");
  teams = t;
  available = Boolean(season && teams && teams.length >= 2);
  if (!available) skipReason = "the demo league has no season or teams - run `npm run db:reset`";
}
await setup();
if (!available) {
  console.warn("\n[statCorrectionsDb.test.js] SKIPPED: " + skipReason + "\n  Run: npx supabase start && npm run db:reset\n");
}
const gate = () => (available ? describe : describe.skip);

const SLOTS = ["Coach", "QB", "WR", "RB", "TE", "FLEX"];
const POS = { Coach: "Coach", QB: "QB", WR: "WR", RB: "RB", TE: "TE", FLEX: "WR" };

/** A feed that reports exactly the given lines (gsis -> split fields) and coach results. */
function feedOf(lines, results) {
  return {
    fetchWeeklyStats: async () => ({
      stoppedEarly: false,
      lines: Object.entries(lines).map(([gsis, f]) => ({
        gsis, passYards: 0, passTds: 0, rushYards: 0, rushTds: 0, recYards: 0, recTds: 0, ...f,
      })),
    }),
    fetchGameResults: async () => ({ results: new Map(Object.entries(results)) }),
  };
}

/**
 * Two teams, each with six starters and one bench WR, a feed-sourced stat line on every
 * starter, and results that finalize would have written - worked out by the engine from
 * those very lines, so the week reproduces.
 */
async function buildWeek() {
  const { data: players } = await db.from("players").select("*").eq("league_id", leagueId).eq("active", true);
  const byPos = (pos) => players.filter((p) => p.position === pos && (pos === "Coach" || p.external_ids?.gsis));
  const used = new Set();
  const take = (pos) => {
    const p = byPos(pos).find((x) => !used.has(x.id) && (pos !== "Coach" || x.nfl_team));
    if (!p) throw new Error("no spare " + pos + " in the demo pool");
    used.add(p.id);
    return p;
  };
  const [a, b] = teams;
  const periodId = randomUUID();
  const closes = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
  /* Other suites score the demo league's weeks and stamp them open too; a pass applies one
   * week at a time, so close theirs and this one is the only week in its window. */
  await db.from("periods").update({ corrections_close_at: null }).eq("season_id", season.id).throwOnError();
  await db.from("periods").insert({
    id: periodId, season_id: season.id, type: "week", number: WEEK, phase: "finalized",
    roster_locked: true, nfl_week: NFL_WEEK, finalized_at: new Date().toISOString(), corrections_close_at: closes,
  }).throwOnError();

  const slots = [];
  const lines = [];
  const feed = {};
  const results = {};
  const yardsFor = { [a.id]: 120, [b.id]: 100 };
  for (const team of [a, b]) {
    for (const slot of SLOTS) {
      const p = take(POS[slot]);
      slots.push({ id: randomUUID(), period_id: periodId, team_id: team.id, area: "starter", slot, player_id: p.id });
      if (slot === "Coach") {
        results[p.nfl_team] = "Loss";
        lines.push({ id: randomUUID(), period_id: periodId, team_id: team.id, slot, player_id: p.id, source: "feed", coach_result: "Loss", feed_coach_result: "Loss" });
      } else {
        const y = slot === "QB" ? yardsFor[team.id] : 0;
        const col = slot === "QB" ? "pass_yards" : "rec_yards";
        feed[p.external_ids.gsis] = slot === "QB" ? { passYards: y } : {};
        lines.push({ id: randomUUID(), period_id: periodId, team_id: team.id, slot, player_id: p.id, source: "feed", [col]: y, ["feed_" + col]: y });
      }
    }
  }
  const bench = take("WR");
  slots.push({ id: randomUUID(), period_id: periodId, team_id: a.id, area: "bench", slot: null, bench_index: 0, player_id: bench.id });
  feed[bench.external_ids.gsis] = { recYards: 40 };
  await db.from("roster_slots").insert(slots).throwOnError();
  await db.from("stat_lines").insert(lines).throwOnError();
  await db.from("player_week_lines").upsert({
    season_id: season.id, player_id: bench.id, league_id: leagueId, nfl_week: NFL_WEEK, rec_yards: 40,
  }, { onConflict: "season_id,nfl_week,player_id" }).throwOnError();

  /* The results finalize would have written, from those lines. */
  const view = hydrate(await fetchLeagueRows(db, leagueId));
  const past = view._meta.pastPeriods.find((p) => p.type === "week" && p.number === WEEK);
  const legacy = new Map(teams.map((t) => [t.legacy_id, t.id]));
  const stub = { ...view, weeklyResults: view.weeklyResults.concat(
    [a, b].map((t) => ({ period: { type: "week", number: WEEK }, teamId: t.legacy_id, rank: 0, rawScore: 0 }))
  ) };
  const { rows } = scoreFinishedWeek(stub, { type: "week", number: WEEK }, past.rosters, past.statsEntry);
  await db.from("period_results").insert(rows.map((r) => ({
    id: randomUUID(), period_id: periodId, team_id: legacy.get(r.teamId), rank: r.rank, raw_score: r.rawScore,
    standings_points: r.standingsPoints, coach_result: r.coachResult, tds: r.tds, yards: r.yards, best_player: r.bestThisPeriod,
  }))).throwOnError();

  const { data: totals } = await db.from("team_totals").select("*").eq("season_id", season.id).eq("scope", "regular");
  built = { periodId, a, b, feed, results, bench, totals, qbA: slots.find((s) => s.team_id === a.id && s.slot === "QB"), qbB: slots.find((s) => s.team_id === b.id && s.slot === "QB") };
  return built;
}

async function teardown() {
  if (!built) return;
  await db.from("events").delete().ilike("text", "%Week " + WEEK + "%");
  await db.from("periods").delete().eq("id", built.periodId);
  for (const t of built.totals) {
    const { id, ...rest } = t;
    await db.from("team_totals").update(rest).eq("id", id);
  }
  await db.from("player_week_lines").delete().eq("season_id", season.id).eq("nfl_week", NFL_WEEK).eq("player_id", built.bench.id);
  built = null;
}

const run = async (feed) =>
  ops.runStatCorrections(db, { leagueId, rows: await fetchLeagueRows(db, leagueId), feed });
const results = async () => (await db.from("period_results").select("*").eq("period_id", built.periodId)).data;
const corrections = async () => (await db.from("stat_corrections").select("*").eq("period_id", built.periodId)).data;

gate()("stat corrections until Thursday 3am", () => {
  beforeEach(async () => {
    await teardown();
    await buildWeek();
  });
  afterAll(teardown);

  it("does nothing when the feed agrees with the week", async () => {
    const out = await run(feedOf(built.feed, built.results));
    expect(out.every((o) => !o.error)).toBe(true);
    expect(await corrections()).toEqual([]);
  });

  it("re-ranks the week, moves the totals, and records it, in one go", async () => {
    const before = await results();
    const rankOf = (rows, team) => rows.find((r) => r.team_id === team.id).rank;
    expect(rankOf(before, built.a)).toBe(1);
    const totalB = (await db.from("team_totals").select("*").eq("season_id", season.id).eq("team_id", built.b.id).eq("scope", "regular").single()).data;

    const feed = { ...built.feed };
    const { data: qbB } = await db.from("players").select("*").eq("id", built.qbB.player_id).single();
    feed[qbB.external_ids.gsis] = { passYards: 300 }; // b now outscores a
    const { data: bench } = await db.from("players").select("*").eq("id", built.bench.id).single();
    feed[bench.external_ids.gsis] = { recYards: 47 }; // and a bench line moves too

    const out = await run(feedOf(feed, built.results));
    expect(out[0].error).toBeUndefined();
    expect(out[0].rescored).toBe(true);

    const after = await results();
    expect(rankOf(after, built.b)).toBe(1);
    expect(rankOf(after, built.a)).toBe(2);
    const totalB2 = (await db.from("team_totals").select("*").eq("id", totalB.id).single()).data;
    expect(totalB2.week_wins).toBe(totalB.week_wins + 1);
    expect(totalB2.standings_points).toBe(totalB.standings_points + (after.find((r) => r.team_id === built.b.id).standings_points - before.find((r) => r.team_id === built.b.id).standings_points));

    const line = (await db.from("stat_lines").select("*").eq("period_id", built.periodId).eq("team_id", built.b.id).eq("slot", "QB").single()).data;
    expect(line.pass_yards).toBe(300);

    const rec = await corrections();
    const starter = rec.find((c) => c.role === "starter");
    expect(starter.player_id).toBe(qbB.id);
    expect(starter.effect).toMatch(/move up 2nd to 1st and take the week/);
    expect(starter.changes).toEqual([{ stat: "Pass Yds", before: 100, after: 300 }]);
    const benchRow = rec.find((c) => c.role === "bench");
    expect(benchRow.player_id).toBe(bench.id);
    expect(Number(benchRow.points_after)).toBeGreaterThan(Number(benchRow.points_before));

    const grey = (await db.from("player_week_lines").select("*").eq("season_id", season.id).eq("nfl_week", NFL_WEEK).eq("player_id", bench.id).single()).data;
    expect(Number(grey.rec_yards)).toBe(47);

    const { data: events } = await db.from("events").select("*").eq("type", "correction").ilike("text", "%Week " + WEEK + "%");
    expect(events.some((e) => e.text.startsWith("Stat correction, Week " + WEEK + ": " + qbB.name))).toBe(true);
    expect(events.some((e) => /1 bench and free-agent player\. No team's score changes\./.test(e.text))).toBe(true);

    /* The same feed again is not a second correction. */
    await run(feedOf(feed, built.results));
    expect((await corrections()).length).toBe(rec.length);
  });

  it("leaves a week alone once its Thursday 3am has passed", async () => {
    await db.from("periods").update({ corrections_close_at: new Date(Date.now() - 1000).toISOString() }).eq("id", built.periodId);
    const { data: qbA } = await db.from("players").select("*").eq("id", built.qbA.player_id).single();
    const out = await run(feedOf({ ...built.feed, [qbA.external_ids.gsis]: { passYards: 5 } }, built.results));
    expect(out).toEqual([]);
    expect(await corrections()).toEqual([]);
  });

  it("writes nothing at all when the league moved on mid-pass", async () => {
    const rows = await fetchLeagueRows(db, leagueId);
    const view = hydrate(rows);
    const current = rows.periods.find((p) => p.id === view._meta.periodId);
    await db.from("periods").update({ version: current.version + 1 }).eq("id", current.id); // the clock got there first
    const { data: qbA } = await db.from("players").select("*").eq("id", built.qbA.player_id).single();
    const out = await ops.runStatCorrections(db, { leagueId, rows, feed: feedOf({ ...built.feed, [qbA.external_ids.gsis]: { passYards: 5 } }, built.results) });
    expect(out[0].error).toMatch(/stale/);
    expect(await corrections()).toEqual([]);
    const line = (await db.from("stat_lines").select("*").eq("period_id", built.periodId).eq("team_id", built.a.id).eq("slot", "QB").single()).data;
    expect(line.pass_yards).toBe(120);
  });

  it("cannot be called from a browser", async () => {
    const anon = createClient(localUrl, publishable, { auth: { persistSession: false } });
    const { error } = await anon.rpc("apply_stat_corrections", { payload: {} });
    expect(error).toBeTruthy();
    /* ...but the record itself is readable where the league is - and the demo league is. */
    const { error: readError } = await anon.from("stat_corrections").select("id").limit(1);
    expect(readError).toBeNull();
  });
});
