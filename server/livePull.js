/* The minute job behind live stats, and the read behind the screen (OQ-42).
 *
 * The rules are in server/liveStats.js; this file only reads rows, calls the provider and
 * writes one snapshot per NFL week. See docs/LIVE-STATS-PILOT.md.
 *
 * EVERY GUARD IS A REASON TO DO NOTHING, checked BEFORE anything is fetched:
 *   - no BALLDONTLIE_API_KEY          -> the pilot is off; no request, no write
 *   - no league has live_stats on     -> nobody is looking
 *   - no game on in any of their weeks -> Tuesday, Wednesday, most of every day
 * So the provider is only called while somebody who asked for live numbers has a game
 * being played - the same guard-before-fetch rule as server/autoPull.js.
 *
 * It writes ONLY live_stat_snapshots. It cannot touch a league, a stat line, a roster or
 * a standing; the only thing it shares with the game is the players' names and gsis ids,
 * which it reads.
 */

import { balldontlie, balldontlieKey, LiveFeedStopped } from "./feed/balldontlie.js";
import { buildSnapshot, gameIdsToRead, LIVE_PHASES, liveForLeague, roundGames, weeksToRead } from "./liveStats.js";

/** Netlify stops a scheduled function at about 30 seconds. Start no request after 20. */
const RUN_BUDGET_MS = 20 * 1000;

/**
 * One run of the minute job.
 *
 * @param {object} db  a secret-key client
 * @param {{ client?: object, key?: string|null, now?: number, fetchImpl?: Function }} opts
 *   `client` is injected by tests; otherwise one is built from the key.
 * @returns {{ ok: boolean, why?: string, weeks: Array, requests: number }}
 */
export async function scheduledLivePull(db, { client, key = balldontlieKey(), now = Date.now(), fetchImpl } = {}) {
  if (!client && !key) return { ok: true, why: "no BALLDONTLIE_API_KEY - live stats are off", weeks: [], requests: 0 };

  const leagues = await db.from("leagues").select("id").eq("live_stats", true);
  if (leagues.error) return { ok: false, why: "could not list leagues: " + leagues.error.message, weeks: [], requests: 0 };
  const leagueIds = (leagues.data || []).map((l) => l.id);
  if (!leagueIds.length) return { ok: true, why: "no league has live stats on", weeks: [], requests: 0 };

  const seasons = await db.from("seasons").select("id, year").in("league_id", leagueIds);
  if (seasons.error) return { ok: false, why: "could not read seasons: " + seasons.error.message, weeks: [], requests: 0 };
  const yearOf = new Map((seasons.data || []).map((s) => [s.id, s.year]));

  const periods = await db
    .from("periods")
    .select("season_id, nfl_week, phase, kickoffs")
    .in("season_id", [...yearOf.keys()])
    .in("phase", LIVE_PHASES);
  if (periods.error) return { ok: false, why: "could not read weeks: " + periods.error.message, weeks: [], requests: 0 };

  const weeks = weeksToRead(
    (periods.data || []).map((p) => ({ ...p, season: yearOf.get(p.season_id) })),
    now
  );
  if (!weeks.length) return { ok: true, why: "no game on", weeks: [], requests: 0 };

  /* Everyone the opted-in leagues could field, to match the provider's names against. */
  const people = await db
    .from("players")
    .select("name, nfl_team, position, external_ids")
    .in("league_id", leagueIds)
    .eq("active", true)
    .neq("position", "Coach");
  if (people.error) return { ok: false, why: "could not read players: " + people.error.message, weeks: [], requests: 0 };

  const bdl = client || balldontlie({ key, fetchImpl, deadline: now + RUN_BUDGET_MS });
  const out = [];
  let ok = true;

  for (const { season, week, kickoffs } of weeks) {
    const where = { season, week };
    const prev = await db
      .from("live_stat_snapshots")
      .select("*")
      .eq("season", season)
      .eq("nfl_week", week)
      .maybeSingle();
    if (prev.error) {
      ok = false;
      out.push({ ...where, status: "failed", why: prev.error.message });
      continue;
    }

    let games = [];
    let stats = [];
    let stopped = null;
    try {
      games = roundGames(await bdl.games({ season, week }), week, kickoffs);
      const ids = gameIdsToRead(games, prev.data);
      stats = await bdl.stats({ gameIds: ids });
    } catch (err) {
      if (err instanceof LiveFeedStopped) {
        /* A pause, not a failure: keep what we have and carry on next minute. */
        stopped = err.message;
      } else {
        ok = false;
        out.push({ ...where, status: "failed", why: err.message });
        continue;
      }
    }

    const snap = buildSnapshot({ games, stats, people: people.data, previous: prev.data });
    const write = await db.from("live_stat_snapshots").upsert(
      {
        season,
        nfl_week: week,
        read_at: new Date(now).toISOString(),
        games: snap.games,
        lines: snap.lines,
        unmatched: snap.unmatched,
      },
      { onConflict: "season,nfl_week" }
    );
    if (write.error) {
      ok = false;
      out.push({ ...where, status: "failed", why: write.error.message });
      continue;
    }
    out.push({
      ...where,
      status: stopped ? "partial" : "read",
      why: stopped || undefined,
      games: games.length,
      statRows: stats.length,
      lines: Object.keys(snap.lines).length,
      unmatched: snap.unmatched.length,
    });
  }

  return { ok, weeks: out, requests: bdl.requests ? bdl.requests() : 0 };
}

/**
 * The live numbers for one league's current week, as that league's players.
 *
 * @param {object} db
 * @param {{ rows: object, view: object, period: object|null }} ctx  from operations.js
 * @returns {object} `{ on: false }` when the league has not opted in; otherwise
 *   `{ on: true, readAt, lines, teams }`, empty when there is nothing to show yet.
 */
export async function readLiveForLeague(db, ctx) {
  const league = ctx.rows.leagues[0];
  if (!league || !league.live_stats) return { on: false };
  const period = ctx.period;
  /* The year of the season the current week belongs to. Not `_meta.seasonYear`, which
   * only a table or Last Digit league carries. */
  const seasonRow = period ? (ctx.rows.seasons || []).find((s) => s.id === period.season_id) : null;
  const season = seasonRow ? seasonRow.year : null;
  const empty = { on: true, readAt: null, lines: {}, teams: {} };
  if (!period || !LIVE_PHASES.includes(period.phase) || !Number.isInteger(period.nfl_week) || !season) return empty;

  const snap = await db
    .from("live_stat_snapshots")
    .select("*")
    .eq("season", season)
    .eq("nfl_week", period.nfl_week)
    .maybeSingle();
  if (snap.error) throw new Error(snap.error.message);
  return { on: true, ...liveForLeague(snap.data, ctx.rows.players) };
}
