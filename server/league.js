/* Loading and persisting the normalized league, server-side.
 *
 * Reuses src/storage/hydrate.js and src/storage/decompose.js rather than
 * reimplementing the mapping - so the engine that runs here is literally the code the
 * parity tests cover, and the row shapes are literally the ones the round-trip test
 * pins. A second implementation would be free to drift; this one cannot.
 */

import { hydrateLeague, recapPeriodId } from "../src/storage/hydrate.js";
import { decomposeLeague } from "../src/storage/decompose.js";
import { selectAll } from "../src/storage/selectAll.js";

/* Every table hydrate() needs. `schemes` is selected by explicit columns because the
 * secret key can read submitted_at but we keep the shape identical to the client's. */
const TABLES = [
  "leagues", "seasons", "teams", "team_totals", "players",
  "periods", "roster_slots", "stat_lines", "schemes", "period_results", "events",
];

export async function fetchLeagueRows(db, leagueId) {
  const rows = {};
  const league = await db.from("leagues").select("*").eq("id", leagueId).maybeSingle();
  if (league.error) throw new Error("leagues: " + league.error.message);
  if (!league.data) return null;
  rows.leagues = [league.data];

  const seasons = await db.from("seasons").select("*").eq("league_id", leagueId);
  if (seasons.error) throw new Error("seasons: " + seasons.error.message);
  rows.seasons = seasons.data;
  const seasonIds = seasons.data.map((s) => s.id);

  /* ORDERED, exactly as the client's read is (src/storage/supabase.js), and for the same
   * two reasons - which is the point: every write returns a freshly hydrated league that
   * the client adopts wholesale, so an unordered read here shuffles the cards under a
   * commissioner mid-entry and the ordered re-read a moment later shuffles them back.
   * That was issue #60. Rows move in the heap as they are rewritten, so "whatever
   * PostgREST hands back" changes on every save.
   *
   * The half that outlives the flicker is that `state.teams` order is load-bearing in
   * the engine: rankTeamsWithTiebreak leaves teams it cannot separate in INPUT order, so
   * a dead tie at the playoff cut or on the champion is sliced by array order. Finalize
   * runs HERE, on these rows - so this is the read that decides it, and ordering by
   * created_at is what makes OQ-A's "whichever team joined first" true rather than
   * aspirational. The client fix for issue #29 never reached this side.
   *
   * `players` is ordered for the same reason twice over: it is the pool and free-agent
   * lists on screen, and dealRosters shuffles it, so a seeded deal is only replayable
   * from a stable input order. `id` is the tiebreak of last resort so the order is
   * total. */
  const [teams, players] = await Promise.all([
    selectAll(() => db.from("teams").select("*").eq("league_id", leagueId).order("created_at").order("id")),
    selectAll(() => db.from("players").select("*").eq("league_id", leagueId).order("created_at").order("id")),
  ]);
  rows.teams = teams.data ?? [];
  rows.players = players.data ?? [];

  const periods = await selectAll(() => db.from("periods").select("*").in("season_id", seasonIds).order("id"));
  rows.periods = periods.data ?? [];
  const periodIds = rows.periods.map((p) => p.id);
  const inPeriods = (t) =>
    periodIds.length
      ? selectAll(() => db.from(t).select("*").in("period_id", periodIds).order("id"))
      : { data: [] };

  const [totals, slots, stats, schemes, results, events] = await Promise.all([
    selectAll(() => db.from("team_totals").select("*").in("season_id", seasonIds).order("id")),
    inPeriods("roster_slots"),
    inPeriods("stat_lines"),
    inPeriods("schemes"),
    inPeriods("period_results"),
    selectAll(() => db.from("events").select("*").in("season_id", seasonIds).order("id")),
  ]);
  rows.team_totals = totals.data ?? [];
  rows.roster_slots = slots.data ?? [];
  rows.stat_lines = stats.data ?? [];
  rows.schemes = schemes.data ?? [];
  rows.period_results = results.data ?? [];
  rows.events = events.data ?? [];

  /* OQ-28: every pool player's feed line, every week - display only. DELIBERATELY NOT IN
   * `TABLES`, because that list is also what persistBlob writes back, and nothing about a
   * deal or a finalize may touch these rows. An ERROR IS AN EMPTY LIST, not a failure: a
   * database that has not had the migration applied yet must still load the league, and
   * losing the grey numbers is the right price for that. */
  const weekLines = await selectAll(() =>
    db.from("player_week_lines").select("*").in("season_id", seasonIds).order("nfl_week").order("player_id")
  );
  rows.player_week_lines = weekLines.error ? [] : (weekLines.data ?? []);

  /* OQ-29: the NFL injury report on the league's players - display only, and out of
   * `TABLES` and forgiving of an error for exactly the reasons player_week_lines is. */
  const injuries = await selectAll(() =>
    db.from("player_injuries").select("*").in("season_id", seasonIds).order("nfl_week").order("player_id")
  );
  rows.player_injuries = injuries.error ? [] : (injuries.data ?? []);

  /* The unofficial injury news (balldontlie ALL-STAR, 2026-12-07). One row per player, not
   * per week. Out of `TABLES` and forgiving of an error for the same reasons - a database
   * without the table yet costs the news line and nothing else. */
  const news = await selectAll(() =>
    db.from("player_news").select("*").eq("league_id", leagueId).order("player_id")
  );
  rows.player_news = news.error ? [] : (news.data ?? []);

  /* OQ-45: every stat correction a finished week took before its Thursday 3am. Display
   * only, out of `TABLES` (persistBlob must never write or delete these) and forgiving of
   * an error for the same reasons - a database without the table yet costs the Stat
   * Corrections tab and nothing else. */
  const corrections = await selectAll(() =>
    db.from("stat_corrections").select("*").eq("league_id", leagueId).order("created_at").order("id")
  );
  rows.stat_corrections = corrections.error ? [] : (corrections.data ?? []);

  /* OQ-31: the latest finalized week's recaps, so a write that hands its own hydrate back
   * does not take the pop-up away. Out of `TABLES` - persistBlob must never write or
   * delete these - and an error is an empty list, as above. */
  const recapPeriod = recapPeriodId(rows.seasons, rows.periods);
  const recaps = recapPeriod
    ? await db.from("weekly_recaps").select("*").eq("period_id", recapPeriod)
    : { data: [] };
  rows.weekly_recaps = recaps.error ? [] : (recaps.data ?? []);

  for (const t of TABLES) if (!rows[t]) rows[t] = [];
  return rows;
}

export function hydrate(rows) {
  return hydrateLeague(rows);
}

/**
 * Persist an engine-produced blob back to the database.
 *
 * Used only by the COARSE lifecycle operations (deal, process schemes, finalize, start
 * playoffs), which legitimately rewrite most of the league. The fine-grained
 * operations never come through here - they update one row and bump its version, which
 * is what keeps stat entry cheap and conflict-free.
 *
 * Versions are carried forward and bumped only where content actually changed, so a
 * client holding a pre-deal view is correctly told it is stale.
 */
export async function persistBlob(db, previous, blob, opts) {
  const next = decomposeLeague(blob, {
    leagueKey: opts.leagueKey,
    year: opts.year,
    newPlayerSource: opts.newPlayerSource,
    hashCode: () => "unused-secrets-are-not-rewritten",
    // Identity comes from what is already in the database, not from leagueKey. See the
    // long comment in decompose.js - getting this wrong deletes the league.
    existing: previous,
  });

  const VERSIONED = new Set([
    "seasons", "teams", "players", "periods", "roster_slots", "stat_lines", "schemes", "team_totals",
  ]);
  // Never touch secrets from a blob write - they are not derivable from app state.
  const WRITABLE = TABLES;

  /* Deleting a league cascades to EVERYTHING, including its league_members rows -
   * i.e. it locks the commissioner out permanently. No ordinary state write should ever
   * remove one, so the delete pass simply refuses to consider these tables. Belt and
   * braces alongside the identity fix in decompose.js. */
  const NEVER_DELETE_FROM = new Set(["leagues", "seasons"]);

  /* WHAT THE BLOB CAN ACTUALLY SPEAK FOR - issue #56.
   *
   * The delete pass below removes every row of a writable table that is absent from the
   * decomposed picture, on the reasoning that absence means the commissioner deleted it.
   * That reasoning is inherited from the artifact, where persistence was one key holding
   * the whole state (`window.storage.set(KEY, JSON.stringify(state))`, legacy line 2187)
   * and absence really did mean gone. On tables whose rows outlive a single write it is
   * simply false, and it was destroying data on the ORDINARY path, not just the unusual
   * one:
   *
   *   - `decomposeLeague` emits roster_slots and stat_lines for the CURRENT period only.
   *     The app-state shape has nowhere to put a finalized week's per-slot detail - see
   *     the header of decompose.js - and `finalizeCurrentPeriod` clears statsEntry and
   *     wipes every roster as it rolls to the next week. So on a finalize the picture
   *     legitimately contained zero of both, and the delete pass read that as "delete
   *     them all". Eighteen stat lines to none, every week, in every league, keeping only
   *     the aggregates in period_results - so there was no way to check or correct what
   *     an individual player scored in a finished week.
   *
   *   - `schemes` are worse than incomplete, they are invisible. Their RLS policy opens
   *     only once `resolved_at` is set (OQ-9), so a blob built in the browser - which is
   *     every replaceLeague call - can never carry an unresolved scheme, and hydrate()
   *     drops the resolved ones on purpose. No blob from any caller can speak for a
   *     scheme row, which is why they are not deletable through here at all.
   *
   * So deletion is scoped to what the picture is actually authoritative for. Anything
   * belonging to a finalized period is outside what a blob write knows about, and a
   * scheme is outside it entirely.
   *
   * Rows still go when they should: teams, players and stat/roster rows for the current
   * period are all fully carried by the blob, and removing a team or a player CASCADES
   * to its period-scoped rows in the database (see the foreign keys in
   * 20260818000000_initial_schema.sql) rather than relying on this pass. */
  const CURRENT_PERIOD_ONLY = new Set(["roster_slots", "stat_lines"]);
  const BLOB_CANNOT_SPEAK_FOR = new Set(["schemes"]);

  /* The current period's row id, as `next` knows it. decomposeLeague always emits a row
   * for state.currentPeriod - freshly, or as the historical one when the two coincide -
   * so this is a lookup rather than a second derivation of the id. */
  const curKey = blob.currentPeriod
    ? blob.currentPeriod.type + "-" + blob.currentPeriod.number
    : null;
  const curPeriodId = curKey
    ? next.periods.find((p) => p.type + "-" + p.number === curKey)?.id ?? null
    : null;

  for (const table of WRITABLE) {
    const before = new Map((previous?.[table] ?? []).map((r) => [r.id, r]));
    const rows = (next[table] ?? []).map((row) => {
      const prev = before.get(row.id);
      /* `finalized_at` is stamped by the finalize step AFTER the blob is written, and
       * decompose cannot know it - so it emits null, and every later blob write used to
       * wipe it from every finished week. The clock reads it to decide whether a week may
       * be dealt (`dealWindowOpen` in server/autoCycle.js), so a commissioner who finalized
       * on Monday night and then edited anything saw no Tuesday deal. Carry it forward
       * for a week that is still finalized. */
      if (table === "periods" && row.phase === "finalized" && row.finalized_at == null && prev?.finalized_at) {
        row = { ...row, finalized_at: prev.finalized_at };
      }
      if (!VERSIONED.has(table)) return row;
      const changed =
        !prev ||
        JSON.stringify({ ...prev, version: 0 }) !== JSON.stringify({ ...row, version: 0 });
      return { ...row, version: (prev?.version ?? 0) + (changed ? 1 : 0) || 1 };
    });

    if (rows.length) {
      const { error } = await db.from(table).upsert(rows, { onConflict: "id" });
      if (error) throw new Error("upsert " + table + ": " + error.message);
    }

    // Delete rows that no longer exist (e.g. a removed team, a deleted player).
    if (NEVER_DELETE_FROM.has(table)) continue;
    if (BLOB_CANNOT_SPEAK_FOR.has(table)) continue;
    const keep = new Set(rows.map((r) => r.id));
    let absent = (previous?.[table] ?? []).filter((r) => !keep.has(r.id));
    if (CURRENT_PERIOD_ONLY.has(table)) {
      // Absent AND outside this period means unseen, not deleted. Leave it alone.
      if (!curPeriodId) continue;
      /* A FINISHED current period is the same: its rosters and stat lines are history, not
       * the blob's. This is the last playoff round once the champion is crowned - the one
       * finalize that opens no next week - whose blob carries no rosters, so this pass used
       * to delete the title round's rosters and every player's line in it (OQ-46,
       * 2026-12-14), leaving the Rosters tab empty and a stat correction nothing to fix. */
      if (blob.currentPeriod && blob.currentPeriod.phase === "finalized") continue;
      absent = absent.filter((r) => r.period_id === curPeriodId);
    }
    const gone = absent.map((r) => r.id);
    if (gone.length) {
      const { error } = await db.from(table).delete().in("id", gone);
      if (error) throw new Error("delete " + table + ": " + error.message);
    }
  }
}
