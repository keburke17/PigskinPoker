/* The hourly league checker: read every league, find what is wrong, tell the admins.
 *
 * docs/PLAN-AUTOMATIC-LEAGUES.md, step 3. The rules - what counts as wrong - are in
 * server/leagueHealth.js and are pure. This file is the reading and the writing:
 *
 *   1. read every league, its season, its periods, the current period in full, the
 *      last finished week's results, team counts and roster-email times - in a fixed
 *      number of queries however many leagues there are (paged, and chunked by id);
 *   2. read the NFL schedule ONCE per season year, through the shared feed;
 *   3. ask leagueHealth.js what is wrong with each league;
 *   4. record each problem in `league_alerts`, one row per (league, kind, key), and mark
 *      anything no longer found as resolved;
 *   5. NOT email anybody. The problems show on the admin console - a count on the Admin
 *      button, and the Problems tab - which is where Scott chose to look (2026-11-30):
 *      "I can just check the admin page to see if there are any issues". The admin email
 *      this used to send is gone; `league_alerts.emailed_at` stays, unused, and a send
 *      could come back as one function if they ever want it.
 *
 * READ-ONLY TOWARDS THE GAME. It never deals, processes, finalizes or repairs anything:
 * it only writes `league_alerts`. Fixing a league stays a decision a person makes.
 */

import { selectAll } from "../src/storage/selectAll.js";
import { NFL_PLAYOFFS } from "../src/engine/nflPlayoffs.js";
import { selectFeed } from "./feed/index.js";
import { sharedFeed } from "./feed/shared.js";
import { currentPeriodOf, findLeagueProblems, lastFinalizedOf } from "./leagueHealth.js";

/* PostgREST puts `in.(...)` in the URL, so long id lists go in chunks. */
const CHUNK = 150;
async function inChunks(ids, read) {
  const out = [];
  const list = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < list.length; i += CHUNK) {
    const { data, error } = await read(list.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}
const must = ({ data, error }, what) => {
  if (error) throw new Error("Could not read " + what + ": " + error.message);
  return data ?? [];
};

/** Read everything the rules need, for every league. */
export async function readLeaguesForCheck(db) {
  const leagues = must(await selectAll(() =>
    db.from("leagues")
      .select("id, name, mode, tz, auto_process_schemes, auto_advance_week, auto_pull_stats, notify_members, created_at, season_start_week")
      .order("id")), "leagues");

  const seasons = must(await selectAll(() =>
    db.from("seasons").select("id, league_id, year, status, playoff_completed, playoff_start_nfl_week").order("id")), "seasons");
  /* The active season, else the newest - the same choice the homepage makes. */
  const seasonOf = new Map();
  for (const s of seasons) {
    const had = seasonOf.get(s.league_id);
    if (!had || (s.status === "active" && had.status !== "active") ||
        (s.status === had.status && s.year > had.year)) seasonOf.set(s.league_id, s);
  }

  const seasonIds = [...seasonOf.values()].map((s) => s.id);
  const periods = await inChunks(seasonIds, (ids) =>
    db.from("periods")
      .select("id, season_id, type, number, phase, nfl_week, dealt_at, deal_seed, finalized_at, participant_team_ids")
      .in("season_id", ids));
  const periodsBySeason = new Map();
  for (const p of periods) {
    if (!periodsBySeason.has(p.season_id)) periodsBySeason.set(p.season_id, []);
    periodsBySeason.get(p.season_id).push(p);
  }

  const currentIds = [];
  const lastIds = [];
  for (const list of periodsBySeason.values()) {
    const cur = currentPeriodOf(list);
    if (cur) currentIds.push(cur.id);
    const last = lastFinalizedOf(list);
    if (last) lastIds.push(last.id);
  }

  const fullCurrent = await inChunks(currentIds, (ids) => db.from("periods").select("*").in("id", ids));
  const results = await inChunks(lastIds, (ids) =>
    db.from("period_results").select("period_id, raw_score").in("period_id", ids));
  const emails = await inChunks(currentIds, (ids) =>
    db.from("notifications").select("period_id, created_at").eq("kind", "week_dealt").in("period_id", ids));
  const leagueIds = leagues.map((l) => l.id);
  const teams = await inChunks(leagueIds, (ids) =>
    db.from("teams").select("league_id").eq("active", true).in("league_id", ids));

  const currentById = new Map(fullCurrent.map((p) => [p.id, p]));
  const resultsByPeriod = new Map();
  for (const r of results) {
    if (!resultsByPeriod.has(r.period_id)) resultsByPeriod.set(r.period_id, []);
    resultsByPeriod.get(r.period_id).push(r);
  }
  const firstEmail = new Map();
  for (const e of emails) {
    const had = firstEmail.get(e.period_id);
    if (!had || e.created_at < had) firstEmail.set(e.period_id, e.created_at);
  }
  const teamCount = new Map();
  for (const t of teams) teamCount.set(t.league_id, (teamCount.get(t.league_id) ?? 0) + 1);

  return leagues.map((league) => {
    const season = seasonOf.get(league.id) ?? null;
    const list = season ? (periodsBySeason.get(season.id) ?? []) : [];
    const light = currentPeriodOf(list);
    const current = light ? (currentById.get(light.id) ?? light) : null;
    const last = lastFinalizedOf(list);
    const playing = Array.isArray(current?.participant_team_ids) && current.participant_team_ids.length
      ? current.participant_team_ids.length
      : (teamCount.get(league.id) ?? 0);
    return {
      league,
      season,
      periods: list,
      current,
      lastResults: last ? (resultsByPeriod.get(last.id) ?? []) : [],
      teamCount: playing,
      dealtEmailAt: current ? (firstEmail.get(current.id) ?? null) : null,
    };
  });
}

/** The season's games, once per year, or null if the schedule cannot be read. */
async function gamesByYear(feed, years) {
  const out = new Map();
  for (const year of years) {
    try {
      const { games } = await feed.fetchSeasonGames({ season: year });
      out.set(year, games);
    } catch (err) {
      console.log("[league-check] schedule for " + year + " not read: " + err.message);
      out.set(year, null);
    }
  }
  return out;
}

/** Record what was found; returns how many problems are new this hour. */
async function recordAlerts(db, found, now) {
  const stamp = new Date(now).toISOString();
  const open = must(await selectAll(() =>
    db.from("league_alerts").select("*").is("resolved_at", null).order("id")), "league_alerts");
  const id = (a) => a.league_id + "|" + a.kind + "|" + a.key;
  const openById = new Map(open.map((a) => [id(a), a]));
  const foundIds = new Set(found.map(id));

  for (const a of found) {
    const had = openById.get(id(a));
    if (had) {
      const { error } = await db.from("league_alerts")
        .update({ last_seen: stamp, message: a.message }).eq("id", had.id);
      if (error) throw new Error("league_alerts update: " + error.message);
    } else {
      /* A problem seen before and resolved comes back as the same row, reopened, so it
       * is emailed again rather than lost behind the unique key. */
      const { error } = await db.from("league_alerts").upsert(
        { league_id: a.league_id, kind: a.kind, key: a.key, message: a.message,
          first_seen: stamp, last_seen: stamp, resolved_at: null, emailed_at: null },
        { onConflict: "league_id,kind,key" });
      if (error) throw new Error("league_alerts insert: " + error.message);
    }
  }
  const gone = open.filter((a) => !foundIds.has(id(a))).map((a) => a.id);
  if (gone.length) {
    const { error } = await db.from("league_alerts").update({ resolved_at: stamp }).in("id", gone);
    if (error) throw new Error("league_alerts resolve: " + error.message);
  }

  return found.filter((a) => !openById.has(id(a))).length;
}

/**
 * One run of the checker. Returns a summary for the log line.
 *
 * @param {object} db   a secret-key client
 * @param {object} opts { now, feed, env }
 */
export async function scheduledLeagueCheck(db, { now = Date.now(), feed: given, env = process.env } = {}) {
  const leagues = await readLeaguesForCheck(db);
  const feed = sharedFeed(given || (await selectFeed(env)));
  const years = [...new Set(leagues.map((l) => l.season?.year).filter(Boolean))];
  const games = await gamesByYear(feed, years);

  /* A playoffs league's rounds are on the calendar, not in the regular season's games. */
  const startsOf = new Map();
  for (const l of leagues.filter((x) => x.league.mode === NFL_PLAYOFFS)) {
    const year = l.season?.year;
    if (!year || startsOf.has(year)) continue;
    const read = await Promise.resolve(feed.fetchWeekStarts?.({ season: year })).catch(() => null);
    startsOf.set(year, read?.weekStarts ?? null);
  }

  const found = [];
  for (const item of leagues) {
    const problems = findLeagueProblems({
      ...item, games: games.get(item.season?.year) ?? null, weekStarts: startsOf.get(item.season?.year) ?? null, now,
    });
    for (const p of problems) found.push({ league_id: item.league.id, ...p });
  }

  const fresh = await recordAlerts(db, found, now);

  return {
    ok: true,
    leagues: leagues.length,
    problems: found.length,
    new: fresh,
    found: found.map((f) => ({ league: f.league_id, kind: f.kind })),
  };
}
