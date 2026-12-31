/* Privileged operations. The ONLY place league state is written.
 *
 * Fixes P2. In the artifact these rules existed solely as UI conditionals - a client
 * that ignored the UI could write anything. Here every operation:
 *
 *   1. verifies the session token,
 *   2. authorizes it (commissioner-only, or manager-owns-this-team),
 *   3. checks the period is in a phase where the action is legal,
 *   4. checks the caller's write is based on the current version,
 *   5. and only then writes.
 *
 * Steps 3 and 4 do different jobs. A version catches "we both edited the same thing".
 * A phase check catches "the world moved on" - a finalize landing while someone is
 * mid-edit - which a version alone would miss.
 *
 * DEALING AND SCHEME RESOLUTION HAPPEN HERE, NOT IN THE BROWSER (fixes P5). The seed is
 * minted server-side and stored on the period, so a week can be replayed and audited,
 * and a client cannot re-roll a deal it did not like.
 */

import { randomBytes, randomUUID } from "node:crypto";
import { STARTER_SLOTS, computeStarterPoints, createDefaultState, isSeasonOpening, roundPoints, seasonFinishes, seasonTeamsLocked } from "../src/engine/index.js";
import { emptyCumulative, uid } from "../src/engine/helpers.js";
import { DEFAULT_SCORING } from "../src/engine/constants.js";
import {
  NFL_PLAYOFFS, PLAYOFFS_MIN_TEAMS, START_ROUNDS, isNflPlayoffs, mostTeams, pickableUnits, playoffFormatProblem, playoffPresets, startRoundOf,
  playoffSchemeProblem,
} from "../src/engine/nflPlayoffs.js";
import { roundPeriod } from "../src/engine/nflPlayoffsRounds.js";
import { nflSeasonOf, playoffsCreation, roundDealVerdict } from "./playoffsClock.js";
import { PLAYOFFS_POOL_DEPTH } from "./feed/nflverse.js";
import { savePlayoffSettings } from "../src/engine/playoffs.js";
import { LADDER, LADDER_LABELS, LADDER_MAX_PLACES, cleanLadder, ladderFor } from "../src/engine/standingsLadder.js";
import { playoffPlanProblem } from "../src/engine/playoffFormats.js";
import { finishedRound, recapsApply, schemeMoves, writeWeekRecaps } from "../src/recap/index.js";
import { decomposeLeague } from "../src/storage/decompose.js";
import { FEED_COLUMN, SPLIT_COLUMN, SPLIT_STAT_FIELDS, splitColumnsFor } from "../src/storage/statLine.js";
import { planPoolRefresh, poolWriteRows } from "./pool.js";
import { planSeasonLines, planStatsPull, statWriteRows } from "./stats.js";
import { planInjuryRows } from "./injuries.js";
import { planNewsRows } from "./injuryNews.js";
import { balldontlie, balldontlieKey } from "./feed/balldontlie.js";
import { pullEligibility, summarize } from "./autoPull.js";
import { readLiveForLeague } from "./livePull.js";
import { homeScore } from "./homeScores.js";
import {
  advanceEligibility,
  dealEligibility,
  deadlineWords,
  schemeDeadlineOfPeriod,
  schemesEligibility,
  summarize as summarizeCycle,
  zoneOf,
  reminderEligibility,
} from "./autoCycle.js";
import { isValidTimeZone } from "./tz.js";
import { touchLastSeen } from "./profiles.js";
import { correctionsCloseAt, openCorrectionPeriods, planStatCorrections } from "./statCorrections.js";
import { isValidNflWeek, nextNflWeek } from "./schedule.js";
import { selectFeed } from "./feed/index.js";
import { sharedFeed } from "./feed/shared.js";
import {
  LINEUP_LOCK,
  LINEUP_LOCK_MODES,
  dealRosters,
  finalizeCurrentPeriod,
  lockedByClock,
  normalizeLineupLock,
  newSeed,
  periodTeamIds,
  processSchemes as engineProcessSchemes,
  SEAT,
  SEAT_STATES,
  TABLE_SEATS_MAX,
  SEASON_TEAMS_MAX,
  TABLE_SEATS_MIN,
  LAST_DIGIT,
  LAST_DIGIT_DRAWS,
  LAST_DIGIT_MAX_PLAYERS,
  LAST_DIGIT_WEEKS,
  NFL_ABBRS,
  dealLastDigit,
  isLastDigit,
  lastDigitLockAt,
  isTable,
  periodTitle,
  autoSeatIds,
  lobbyLine,
  lobbyOf,
  seatOf,
  seatsFree,
  memberIds,
  spotsOpen,
  tableSeats,
  tableDealProblem,
  TABLE_FILLS,
  TABLE_FILL_DEFAULT,
  seedFromString,
  seededRng,
  slotAcceptsPosition,
} from "../src/engine/index.js";
import { vkey } from "../src/storage/hydrate.js";
import { fetchLeagueRows, hydrate, persistBlob } from "./league.js";
import { selectAll } from "../src/storage/selectAll.js";
import { shortName } from "../src/storage/profile.js";
import { newFeedbackCount } from "./feedback.js";
import { champFlagCount } from "./champ.js";
import { openChatReportCount } from "./chat.js";
import {
  generateInviteCode,
  hashInviteSecret,
  inviteProblem,
  parseInviteCode,
  verifyInviteSecret,
} from "./invites.js";
import {
  AUTH_ERRORS,
  canActForTeam,
  isCommissioner,
  verifyAccount,
  verifySession,
  verifySiteAdmin,
} from "./auth.js";
import { planCoachUpdate, summarizeCoaches, NFL_TEAM_NAMES } from "./coaches.js";
import { notifyLeague } from "./notify.js";
import { repairSkippedWeek } from "./repairSkippedWeek.js";
import { KICKOFF_OPEN_PHASES, kickoffRereadDue, mergeKickoffs } from "./kickoffRefresh.js";
import { kickoffWords } from "./notifyFacts.js";
import {
  CREATION_CLOSED, CUTOFF_MODES, earliestStartWeek, firstWeekVerdict, PUBLIC_START_LAST,
  publicCreationClosed, SEASON_START_LAST, SEASON_TEAMS_MIN, startDealAt, startWeekProblem,
  WEEKLY_CLOSED, WEEKLY_JOIN_CLOSED, weeklySeasonClosed,
} from "./seasonStart.js";
import {
  beforeOpening, closesAt, OFF_SEASON_CREATION, opensAt, removalVerdict, renewalReminderDue, renewalVerdict, SITE_TZ,
} from "./offseason.js";
import { sendEmail, siteUrl } from "./email/resend.js";
import { pruneCopies, removalSparedUntil, saveCopy } from "./safetyNet.js";

const PHASE_RULES = {
  dealPeriod: ["pre-deal"],
  submitScheme: ["dealt"],
  swapLineupSlot: ["dealt", "schemes-processed"],
  swapStarterSlots: ["dealt", "schemes-processed"],
  processSchemes: ["dealt"],
  /* The admin's locks (adminSetPlayerLock, adminSetRosterLock) - the commissioner's
   * until 2026-12-11, same phases. */
  setPlayerLock: ["schemes-processed", "stats"],
  setRosterLock: ["dealt", "schemes-processed", "stats"],
  finalizePeriod: ["schemes-processed", "stats"],
  /* Pre-deal only, and that is the whole safety argument. In pre-deal no rosters exist
   * for the week - finalize deletes them - so a refresh cannot move a player who is on
   * somebody's team. It is also what the designer asked for: a player who stops being a
   * starter finishes his week and is simply absent from the next deal. */
  refreshPlayerPool: ["pre-deal"],
  /* The same phases stat entry itself allows, for the same reason: a pull is stat entry
   * done quickly, and there is no week in which typing the numbers is legal but reading
   * them off the feed is not. */
  pullStats: ["schemes-processed", "stats"],
};

const fail = (status, error, extra = {}) => ({ status, body: { ok: false, error, ...extra } });
const good = (body) => ({ status: 200, body: { ok: true, ...body } });

/* ------------------------------- context -------------------------------- */

async function context(db, leagueId, token) {
  const session = await verifySession(db, token, { leagueId });
  // Distinguish "not signed in" from "signed in but not allowed". The client reacts
  // differently: a 401 means log in again, a 403 means you never could.
  if (!session) return { error: fail(AUTH_ERRORS.noSession.status, AUTH_ERRORS.noSession.error) };
  const rows = await fetchLeagueRows(db, leagueId);
  if (!rows) return { error: fail(404, "League not found.") };
  const view = hydrate(rows);
  const period = rows.periods.find((p) => p.id === view?._meta?.periodId) ?? null;
  return { session, rows, view, period };
}

/**
 * The same context, for a caller that is not a person.
 *
 * The SCHEDULED weekly cycle (issue #52) runs inside our own deployment on the secret
 * key, with no session to verify and nobody to return a 401 to. It gets the rows and
 * the view the same way every other operation does; what it does NOT get is a way past
 * any check - `server/autoCycle.js` re-asks every question `PHASE_RULES` asks, and the
 * league has to have opted in before it is even considered.
 *
 * Not exported. Nothing outside this file may build a context without a token.
 */
async function systemContext(db, leagueId) {
  const rows = await fetchLeagueRows(db, leagueId);
  if (!rows) return { error: fail(404, "League not found.") };
  const view = hydrate(rows);
  const period = rows.periods.find((p) => p.id === view?._meta?.periodId) ?? null;
  return { session: null, rows, view, period };
}

/**
 * WHAT A PERSON GETS BACK: everyone's schemes stay secret until they are processed (OQ-9).
 *
 * `fetchLeagueRows` reads on the secret key, so the rows behind `ctx.view` hold EVERY
 * team's unresolved scheme for the week - which the engine needs (processing schemes
 * reads them all), but no browser may see. The browser's own reads cannot: RLS
 * (`read_resolved_schemes`) shows only RESOLVED schemes, and `myScheme` hands a manager
 * his own pending one. Until 2026-12-16 every write route answered with the whole view,
 * so any manager could read every other team's Steal or Block in the network response
 * after any save. Nothing on screen showed it, which is why it lasted.
 *
 * So the view a write HANDS BACK goes through here, and only here: resolved schemes as
 * RLS allows, plus the caller's OWN team's pending one (`session.teamId`) - nobody
 * else's, the commissioner's own session included, which is the line `schemeStatus`
 * already draws (who has one in, never what). Filtering the rows rather than the view
 * drops `state.schemes` and the `scheme:<team>` keys in `_meta.versions` together.
 *
 * `session` null means no person is asking - the scheduled cycle, or a site admin from
 * the console (`adminLeagueContext` builds on `systemContext`) - and they get it whole.
 * `ctx.view` itself stays whole: routes compute from it. Return `viewFor(ctx)`, never
 * `ctx.view`, and `await freshView(...)`, never `hydrate(await fetchLeagueRows(...))`.
 */
function seenBy(rows, session) {
  if (!rows || !session) return rows;
  const own = session.teamId ?? null;
  return {
    ...rows,
    schemes: (rows.schemes ?? []).filter((s) => s.resolved_at != null || (own != null && s.team_id === own)),
  };
}

const viewFor = (ctx) => (ctx.session ? hydrate(seenBy(ctx.rows, ctx.session)) : ctx.view);

async function freshView(db, leagueId, ctx) {
  return hydrate(seenBy(await fetchLeagueRows(db, leagueId), ctx?.session ?? null));
}

/* Who pressed a lifecycle step, for its line in the league's activity log: the
 * commissioner (no words), "the schedule" (automatically), or a site admin from the
 * console. The admin's OWN name is never written there - managers read that log - it
 * goes in the server-only `admin_actions` instead (see adminStep). */
const BY_ADMIN = "admin";

function guard(ctx, opName, expect, keys) {
  const { view, period } = ctx;
  const allowed = PHASE_RULES[opName];
  if (allowed && period && !allowed.includes(period.phase)) {
    return fail(409, "This week has moved on (it is now '" + period.phase + "'). Your change wasn't saved.", {
      reason: "phase",
      phase: period.phase,
      view: viewFor(ctx),
    });
  }
  for (const key of keys ?? []) {
    if (expect == null || expect[key] == null) continue;
    const actual = view._meta.versions[key];
    if (actual != null && actual !== expect[key]) {
      return fail(409, "Someone else just updated the league - reloaded.", {
        reason: "stale",
        key,
        view: viewFor(ctx),
      });
    }
  }
  return null;
}

/**
 * The league's lineup-lock policy as a question you can ask about one roster row:
 * "is this player's game already under way?" Returns the sentence to refuse with, or
 * null when the swap is allowed.
 *
 * Reads the same two facts the browser reads - `seasons.lineup_lock` and this period's
 * `kickoffs` - and reaches the verdict with the same engine function, so the screen and
 * the server cannot drift apart. A player whose team has no kickoff (a bye, a week
 * whose times were never read) is never locked by the clock.
 */
function kickoffLock(ctx, now = Date.now()) {
  const mode = normalizeLineupLock(ctx.rows.seasons[0]?.lineup_lock);
  const kickoffs = ctx.period?.kickoffs ?? {};
  return (playerId) => {
    if (!playerId) return null;
    const player = ctx.rows.players.find((p) => p.id === playerId);
    if (!player) return null;
    if (!lockedByClock(mode, kickoffs, player.nfl_team, now)) return null;
    return mode === LINEUP_LOCK.WEEKLY
      ? "Lineups are locked - this league locks every lineup at the week's first kickoff."
      : player.name + "'s game has started, so that lineup slot is locked.";
  };
}

const teamRow = (rows, legacyId) => rows.teams.find((t) => t.legacy_id === legacyId) ?? null;
const playerRow = (rows, legacyId) =>
  legacyId == null ? null : (rows.players.find((p) => p.legacy_id === legacyId) ?? null);

/**
 * When each NFL week of this season starts, or null if the schedule cannot be read.
 *
 * BEST EFFORT ON PURPOSE. This only improves a DEFAULT that the commissioner can
 * already override (adminSetNflWeek, since 2026-12-11 a site admin's), so a feed that is down, slow or reshaped must not
 * fail the finalize or the league creation that asked for it - it falls back to the
 * behaviour that shipped before issue #45.
 */
/** OQ-44: is a new Full Season or Last Digit league closed to the public right now? Only
 * reads last season's schedule when this season's cannot be read (the off-season). */
async function creationClosedFor(season, weekStarts, now, tz, feed) {
  const priorWeekStarts = weekStarts ? null : await readWeekStarts(season - 1, feed);
  return publicCreationClosed({ weekStarts, priorWeekStarts, now, tz });
}

async function readWeekStarts(season, feed) {
  if (!season) return null;
  try {
    const source = feed || (await selectFeed());
    if (!source.fetchWeekStarts) return null;
    const { weekStarts } = await source.fetchWeekStarts({ season });
    return weekStarts && Object.keys(weekStarts).length ? weekStarts : null;
  } catch {
    return null;
  }
}

/**
 * Give a period the app just created its NFL week.
 *
 * A period is born unmapped: it is written by decompose along with the rest of the
 * blob, and decompose does not carry `nfl_week` on purpose (server/schedule.js explains
 * why at length). So without this nothing would ever set it, and a stats pull would
 * have no week to ask the feed for - which is exactly the state the app was in until
 * now, with only the demo seed filling the column.
 *
 * Runs AFTER the blob is persisted, because that is when the new row exists. Never
 * overwrites a mapping that is already there, which makes it safe to call twice and
 * keeps it away from a commissioner's correction.
 */
async function mapNewPeriod(client, seasonId, current, { season, feed } = {}) {
  if (!current) return;
  const { data: periods } = await client
    .from("periods")
    .select("id, type, number, nfl_week")
    .eq("season_id", seasonId);
  if (!periods) return;
  const row = periods.find((p) => p.type === current.type && p.number === current.number);
  if (!row || row.nfl_week != null) return;
  /* Only worth reading the schedule when nothing is mapped yet - once one period has a
   * week, the mapping counts forward from it and the calendar has no say (issue #45,
   * server/schedule.js). Skipping the fetch in the ordinary case keeps a finalize from
   * waiting on a 8.6 MB file it will not use. */
  const anyMapped = periods.some((p) => isValidNflWeek(p.nfl_week));
  const weekStarts = anyMapped ? null : await readWeekStarts(season, feed);
  const week = nextNflWeek({ periods, period: row, weekStarts });
  if (week == null) return;
  /* A failure here is not worth failing the deal or the finalize over: the week is
   * still playable, and the commissioner can set the mapping himself. */
  await client.from("periods").update({ nfl_week: week }).eq("id", row.id);
}

/**
 * Read this period's kickoff times from the schedule and store them on the period.
 *
 * WHAT IT IS FOR. The lineup lock fires on a clock, and this is where that clock comes
 * from: `periods.kickoffs` maps each NFL team to when it plays this week, and every
 * lock verdict - the server's refusal and the browser's greyed-out row alike - is read
 * off it. See src/engine/lineupLock.js.
 *
 * SERVER-OWNED, LIKE nfl_week. Written by direct update, never through the blob, so an
 * ordinary write cannot put null over a week's times (server/schedule.js, same rule).
 *
 * NEVER FAILS THE CALLER. A deal is not worth failing over a schedule file being slow:
 * no kickoffs means nothing locks on the clock, the commissioner's manual locks still
 * work exactly as they always have, and the hourly re-read (scheduledKickoffRefresh,
 * since 2026-12-10) picks it up a few hours later. The one caller that reports the
 * outcome is the admin Tools step `refreshKickoffs`.
 *
 * @returns {{ ok: boolean, count: number, error?: string }}
 */
async function readKickoffs(client, periodRow, season, feed) {
  const fetched = await fetchKickoffsFor(periodRow, season, feed);
  if (!fetched.ok) return { ok: false, count: 0, error: fetched.error };

  const { error } = await client
    .from("periods")
    .update({ kickoffs: fetched.kickoffs, kickoffs_read_at: new Date().toISOString() })
    .eq("id", periodRow.id);
  if (error) return { ok: false, count: 0, error: error.message };
  return { ok: true, count: fetched.count };
}

/**
 * The fetch half of the above, WITHOUT the write.
 *
 * SPLIT OUT FOR THE DEAL (OQ-25, 2026-09-08). Dealing has to know which teams are playing
 * before it deals, because a player whose team has no game is no longer dealt - and the
 * write half needs a database client that the operation body does not have (it only reaches
 * one in `afterPersist`, which runs after the deal has already happened). So `applyDeal`
 * fetches here, deals against the answer, and lets `afterPersist` do the storing.
 *
 * @returns {{ ok: boolean, count: number, kickoffs?: object, error?: string }}
 */
async function fetchKickoffsFor(periodRow, season, feed) {
  if (!periodRow) return { ok: false, count: 0, error: "no current week" };
  if (!isValidNflWeek(periodRow.nfl_week)) {
    return { ok: false, count: 0, error: "this week is not mapped to an NFL week yet" };
  }
  let kickoffs;
  try {
    const source = feed || (await selectFeed());
    ({ kickoffs } = await source.fetchKickoffs({ season, week: periodRow.nfl_week }));
  } catch (err) {
    return { ok: false, count: 0, error: err.message };
  }
  const count = Object.keys(kickoffs || {}).length;
  /* An empty answer is not written over times we already have. Before a schedule is
   * published the feed genuinely returns nothing, and replacing a good week's times
   * with {} would silently unlock a league mid-Sunday. */
  if (count === 0) return { ok: false, count: 0, error: "the schedule has no times for that week yet" };
  return { ok: true, count, kickoffs };
}

/**
 * Keep every week in play on the NFL's current kickoff times (Scott, 2026-12-10).
 *
 * Run hourly, after the weekly cycle, by netlify/functions/run-cycle-scheduled.mjs - for
 * EVERY league with a week in play, not only those with the clock on, because a lineup
 * lock is only as right as the time it fires on. A week is re-read once its times are a
 * few hours old (server/kickoffRefresh.js holds the rules). The schedule file is
 * downloaded once per run and shared by every league (server/feed/shared.js).
 *
 * A game already under way is never touched. A time that moved gets one line in that
 * league's activity log, so nobody wonders why a player locked when he did.
 */
export async function scheduledKickoffRefresh(db, { now = Date.now(), feed: given } = {}) {
  const feed = sharedFeed(given || (await selectFeed()));
  const { data: periods, error } = await db
    .from("periods")
    .select("id, season_id, phase, nfl_week, kickoffs, kickoffs_read_at")
    .in("phase", KICKOFF_OPEN_PHASES);
  if (error) return fail(500, "Could not list the weeks in play: " + error.message);

  const seasonIds = [...new Set((periods ?? []).map((p) => p.season_id))];
  const { data: seasons } = seasonIds.length
    ? await db.from("seasons").select("id, year, league_id").in("id", seasonIds)
    : { data: [] };
  const leagueIds = [...new Set((seasons ?? []).map((s) => s.league_id))];
  const { data: leagues } = leagueIds.length
    ? await db.from("leagues").select("id, name, mode, tz").in("id", leagueIds)
    : { data: [] };
  const seasonOf = new Map((seasons ?? []).map((s) => [s.id, s]));
  const leagueOf = new Map((leagues ?? []).map((l) => [l.id, l]));

  const outcomes = [];
  for (const period of periods ?? []) {
    const season = seasonOf.get(period.season_id);
    const league = season ? leagueOf.get(season.league_id) : null;
    if (!league || league.mode === LAST_DIGIT) continue;
    const where = { league: league.name, leagueId: league.id };
    const due = kickoffRereadDue(period, now);
    if (!due.due) {
      outcomes.push({ ...where, did: false, why: due.why });
      continue;
    }
    try {
      const fetched = await fetchKickoffsFor(period, season.year, feed);
      if (!fetched.ok) {
        outcomes.push({ ...where, did: false, why: fetched.error });
        continue;
      }
      const { merged, moved } = mergeKickoffs(period.kickoffs, fetched.kickoffs, now);
      const { error: writeError } = await db
        .from("periods")
        .update({ kickoffs: merged, kickoffs_read_at: new Date(now).toISOString() })
        .eq("id", period.id);
      if (writeError) {
        outcomes.push({ ...where, did: false, failed: true, why: writeError.message });
        continue;
      }
      for (const m of moved) {
        await db.from("events").insert({
          season_id: period.season_id,
          period_id: period.id,
          type: "auto",
          text: "Kickoff time moved: " + m.team + " now kick off " +
            (kickoffWords(m.to, zoneOf(league), now) || "at a time not yet known") +
            (m.from ? " (was " + kickoffWords(m.from, zoneOf(league), now) + ")" : "") +
            ". Their players lock at the new time.",
        });
      }
      outcomes.push({ ...where, did: true, why: moved.length ? moved.length + " kickoff(s) moved" : "no change", moved: moved.map((m) => m.team) });
    } catch (err) {
      outcomes.push({ ...where, did: false, failed: true, why: "unexpected: " + (err?.message ?? String(err)) });
    }
  }
  const failed = outcomes.filter((o) => o.failed).length;
  return failed
    ? fail(500, failed + " league(s) failed the kickoff re-read", { outcomes })
    : good({ checked: outcomes.length, reread: outcomes.filter((o) => o.did).length, outcomes });
}

/* ----------------------------- accounts ---------------------------------- */

/**
 * Who is this token, and what may it do IN THIS LEAGUE?
 *
 * Needed because an account does not carry its role: it is just a person until
 * `league_members` is consulted, and the browser cannot consult it (the policy there is
 * scoped to the reader's own rows, and the role must be the server's answer regardless).
 *
 * Returns the LEGACY team id, not the row uuid: the whole UI is written against legacy
 * ids, which is why ~90 components survived the port untouched.
 */
export async function whoami(db, { leagueId, token }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return fail(AUTH_ERRORS.noSession.status, AUTH_ERRORS.noSession.error);
  const rows = await fetchLeagueRows(db, leagueId);
  if (!rows) return fail(404, "League not found.");
  const team = session.teamId ? (rows.teams.find((t) => t.id === session.teamId) ?? null) : null;
  /* Opening a league is what "last seen" means on the admin console's People tab. */
  await touchLastSeen(db, session.userId);
  return good({ role: session.role, teamId: team?.legacy_id ?? null });
}

/* --------------------- leagues, invites, membership ---------------------- */

/**
 * Create a league. The creator becomes its commissioner.
 *
 * THIS RETIRES THE LAND-GRAB. The Artifact let the first person to type a code become
 * the commissioner, which was fine behind a private link and a free-for-all on a public
 * URL. `scripts/bootstrap-league.mjs` existed only to close that window by setting the
 * code before anyone could claim it; with league creation the commissioner is simply
 * whoever made the league, so the script was deleted along with codes themselves.
 *
 * Requires an ACCOUNT. There is deliberately no way to create a league with a join code:
 * a league whose owner is "whoever holds this string" is the thing this phase exists to
 * get away from.
 */
export async function createLeague(db, { accountToken, name, year, visibility = "members", mode = "season", seats = null, fill = null, teamName = null, startWeek = null, teamDraw = null, maxTeams = null, tz = null, standingsLadder = null, customLadder = null, playoffs = null, scoring = null, format = null, startRound = 1, feed, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in to create a league.");
  /* The league's own time zone, chosen on the create screen (Scott, 2026-12-01). It is
   * what "Tuesday 6am" and "Thursday 3am" mean for this league. Optional at the API: a
   * caller that names none gets the column's default, Eastern, as before. */
  if (tz != null && !isValidTimeZone(tz)) return fail(400, "That is not a timezone this app knows.");

  const trimmed = String(name ?? "").trim();
  if (!trimmed) return fail(400, "Give your league a name.");
  if (trimmed.length > 80) return fail(400, "That league name is too long.");
  if (!["members", "public"].includes(visibility)) return fail(400, "Unknown visibility.");

  /* Issue #75. A table is chosen here and only here - nothing changes a league's mode
   * later, because a season's history means something a table's does not. Last Digit
   * (OQ-37) is chosen the same way, with its start week and how teams are handed out. */
  if (!["season", "table", LAST_DIGIT, NFL_PLAYOFFS].includes(mode)) return fail(400, "Unknown league type.");
  const table = mode === "table";
  const lastDigit = mode === LAST_DIGIT;
  const nflPlayoffs = mode === NFL_PLAYOFFS;
  if (nflPlayoffs) {
    if (!START_ROUNDS.includes(startRound)) return fail(400, "A playoffs league starts in the Wild Card or the Divisional round.");
    const problem = playoffFormatProblem(format, startRound);
    if (problem) return fail(400, problem);
  }
  const seatCount = table ? Number(seats) : null;
  if (table && !(Number.isInteger(seatCount) && seatCount >= TABLE_SEATS_MIN && seatCount <= TABLE_SEATS_MAX)) {
    return fail(400, "A weekly league is " + TABLE_SEATS_MIN + " to " + TABLE_SEATS_MAX + " teams.");
  }
  /* OQ-39's fill choice, still stored but no longer read or offered (Scott, 2026-12-16 -
   * there is no line). Optional, and the old default when left out. */
  const fillMode = table ? (fill == null ? TABLE_FILL_DEFAULT : fill) : null;
  if (table && !TABLE_FILLS.includes(fillMode)) return fail(400, "Unknown way to fill open spots.");
  const firstWeek = lastDigit ? Number(startWeek) : null;
  if (lastDigit && !(Number.isInteger(firstWeek) && firstWeek >= 1 && firstWeek <= LAST_DIGIT_WEEKS)) {
    return fail(400, "Pick a starting week from 1 to " + LAST_DIGIT_WEEKS + ".");
  }
  if (lastDigit && !LAST_DIGIT_DRAWS.includes(teamDraw)) {
    return fail(400, "Choose how teams are handed out: at random, or picked by you.");
  }
  /* Whoever creates a league plays in it: a dealer at their table, a commissioner in
   * their season (OQ-35). */
  const ownTeamName = cleanTeamName(teamName) || defaultTeamName(user);

  /* Grab Bag - Playoffs is played in January, by the season that began the September
   * before - so its year is worked out here rather than taken from the browser's calendar. */
  const seasonYear = nflPlayoffs ? nflSeasonOf(now) : Number(year) || new Date().getFullYear();

  /* A blank league: one season, week 1 pre-deal, and no teams yet - the creator's own
   * is added below, after the league row exists. Sharing
   * createDefaultState() rather than reimplementing it is what keeps a league made here
   * identical to one made anywhere else. */
  const blank = createDefaultState();
  blank.leagueName = trimmed;
  if (nflPlayoffs) {
    blank.currentPeriod = roundPeriod(startRound);
    blank.playoffConfig = { ...blank.playoffConfig, startNflWeek: startRound + 18, bracketSize: format[0], advancement: format.slice() };
  }
  const rows = decomposeLeague(blank, {
    leagueKey: trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ":" + seasonYear + ":" + user.id,
    year: seasonYear,
  });

  /* The blank league's week 1, mapped to an NFL week before it is written. decompose
   * does not carry the column (server/schedule.js), so this is the only chance to set
   * it at creation.
   *
   * SINCE ISSUE #45 IT ASKS THE CALENDAR rather than assuming opening weekend. A league
   * created in October now starts on the NFL week October is playing; it used to start
   * on week 1, which fetched the wrong stats and locked rosters against a schedule from
   * a month earlier. Still correctable with adminSetNflWeek, and a schedule that cannot be
   * read falls back to the old answer. */
  const weekStarts = await readWeekStarts(seasonYear, feed);

  /* OQ-44 (Scott, 2026-12-09). A Full Season league or Last Digit game may only start in
   * NFL weeks 1 to 10, unless an admin is making it - see server/seasonStart.js. Asked
   * BEFORE anything is written, and whether or not the caller named a start week, so the
   * API's old no-start-week path is not a way round it. */
  const creatorIsAdmin = !!(await verifySiteAdmin(db, accountToken));
  /* OQ-48 (Scott, 2026-12-17): nobody but a site admin makes a league of ANY game before
   * June 1 - the off-season, and a buffer after the NFL schedule comes out. */
  /* A playoffs league is this season's until its first round is dealt, New Year's Day or not -
   * and closed to everybody after it, admins included: there is no round to give them. */
  if (nflPlayoffs) {
    const can = playoffsCreation({ weekStarts, now, tz: tz ?? SITE_TZ, opensAt: creatorIsAdmin ? 0 : opensAt(seasonYear, tz ?? SITE_TZ) });
    if (!can.open) return fail(403, can.message, { reason: "closed" });
    if (!can.rounds.some((r) => r.number === startRound)) {
      return fail(403, "The Wild Card rosters have gone out. A league made now starts in the Divisional round.", { reason: "round" });
    }
  } else if (!creatorIsAdmin && beforeOpening(now, tz ?? SITE_TZ)) {
    return fail(403, OFF_SEASON_CREATION, { reason: "closed" });
  }
  if (CUTOFF_MODES.includes(mode) && !creatorIsAdmin) {
    const closed = await creationClosedFor(seasonYear, weekStarts, now, tz ?? "America/New_York", feed);
    if (closed) return fail(403, CREATION_CLOSED, { reason: "closed" });
    if (startWeek != null && Number(startWeek) > PUBLIC_START_LAST) {
      return fail(400, "The last week a league can start in is Week " + PUBLIC_START_LAST + ".");
    }
  }

  /* OQ-41 section 3 (Scott, 2026-11-30). A season names the NFL week it starts in and
   * how many teams it takes, and then runs itself: the clock deals Week 1 at that week's
   * Tuesday 6am (server/seasonStart.js) and every step after it. Optional at the API, so
   * a caller that names neither gets the league it always got - the commissioner deals
   * Week 1 and turns the clock on himself. The create screen always names both.
   *
   * A WEEKLY TABLE TOO since 2026-12-01 (Scott: "start week for weekly should mimic the
   * way season league is done"). Same rule, same clock; its team limit is table_seats,
   * and after the first deal its lobby keeps taking people as it always has. */
  /* OQ-52 (Scott, 2026-12-20): no new Weekly league once the Week 18 deal has gone out -
   * for anybody, admins included, and whether or not a start week was named, so the
   * API's no-start-week path is not a way round it. */
  if (table && weeklySeasonClosed({ weekStarts, now, tz: tz ?? "America/New_York" })) {
    return fail(403, WEEKLY_CLOSED, { reason: "closed" });
  }
  const seasonStart = (mode === "season" || table) && startWeek != null;
  if (seasonStart) {
    const problem = startWeekProblem(startWeek, weekStarts, now, tz ?? "America/New_York");
    if (problem) return fail(400, problem);
  }
  const cap = mode === "season" && maxTeams != null ? Number(maxTeams) : null;
  if (cap != null && !(Number.isInteger(cap) && cap >= SEASON_TEAMS_MIN && cap <= SEASON_TEAMS_MAX)) {
    return fail(400, "A league takes " + SEASON_TEAMS_MIN + " to " + SEASON_TEAMS_MAX + " teams.");
  }

  /* OQ-51 (Scott, 2026-12-20): a Full Season league's standings ladder and its whole
   * playoff setup are chosen HERE, and fixed from the first deal - "it's not fair" for a
   * week's winner to have been paid 10 and the next week's 20. Both optional at the API,
   * so a caller naming neither gets the league it always got: the standard ladder, and
   * no playoff week (OQ-16's trap, which the create screen closes by always asking). */
  let ladder = null;
  let playoffPlan = null;
  if (mode === "season") {
    if (standingsLadder != null) {
      ladder = cleanLadder(standingsLadder, customLadder, cap ?? LADDER_MAX_PLACES);
      if (ladder.error) return fail(400, ladder.error);
    }
    if (playoffs != null) {
      playoffPlan = savePlayoffSettings(blank, {
        startNflWeek: playoffs.startNflWeek,
        bracketSize: playoffs.bracketSize,
        advancement: playoffs.advancement,
      });
      if (playoffPlan.error) return fail(400, playoffPlan.error);
      const pc = playoffPlan.playoffConfig;
      /* Weeks 14 to 18, and over by Week 18 (Scott, 2026-12-20) - unless an admin makes it. */
      const plan = creatorIsAdmin ? null : playoffPlanProblem(pc.startNflWeek, pc.advancement);
      if (plan) return fail(400, plan);
      if (pc.bracketSize > (cap ?? SEASON_TEAMS_MAX)) {
        return fail(400, "More teams make the playoffs than the league can hold - " + (cap ?? SEASON_TEAMS_MAX) + ".");
      }
      if (pc.startNflWeek != null && seasonStart && pc.startNflWeek <= Number(startWeek)) {
        return fail(400, "The playoffs have to start after the season does, in Week " + Number(startWeek) + ".");
      }
    }
  }
  /* Scoring, chosen on the create screen of both poker games (Scott, 2026-12-20). The same
   * check as the Commish tab's Scoring save; optional, and the defaults when left out. */
  if (scoring != null && mode !== LAST_DIGIT) {
    const clean = cleanScoring(scoring);
    if (clean.error) return fail(400, clean.error);
    rows.seasons[0].scoring_config = clean.config;
  }
  if (ladder || playoffPlan) {
    const s0 = rows.seasons[0];
    if (playoffPlan) {
      s0.playoff_start_nfl_week = playoffPlan.playoffConfig.startNflWeek;
      s0.playoff_bracket_size = playoffPlan.playoffConfig.bracketSize;
      s0.playoff_advancement = playoffPlan.playoffConfig.advancement;
    }
    /* Only a non-standard ladder names the column, so a database that has not had the
     * standings_ladder migration still makes standard leagues exactly as before. */
    if (ladder && ladder.kind !== LADDER.STANDARD) {
      s0.standings_ladder = ladder.kind;
      s0.standings_points_override = ladder.custom;
    }
  }

  /* A league that starts in NFL week 13 numbers its first week 13 - "consistent with the
   * week that is being played" (Scott, 2026-11-30) - and every week after counts on from
   * there, so the league's week and the NFL's are always the same number. */
  rows.periods = (rows.periods ?? []).map((p) => (
    nflPlayoffs ? { ...p, nfl_week: startRound + 18 }
    : seasonStart && p.type === "week" && p.number === 1
      ? { ...p, number: Number(startWeek), nfl_week: Number(startWeek) }
      : { ...p, nfl_week: nextNflWeek({ periods: [], period: p, weekStarts }) }
  ));

  /* PLAYERS ARE NOT IN THAT LIST any more. They are copied from `player_pool` in one
   * statement instead of being shipped as 223 rows of JSON per league, which also means
   * a pool corrected in the database is picked up by the next league without a deploy.
   * The blob still carries a pool - the engine state shape is the artifact's and parity
   * depends on it - so this drops it rather than persisting it twice. */
  for (const table of ["leagues", "seasons", "periods"]) {
    const data = rows[table] ?? [];
    if (!data.length) continue;
    const { error } = await db.from(table).insert(data);
    if (error) return fail(500, "Could not create the league: " + error.message);
  }

  const leagueId = rows.leagues[0].id;

  /* LAST DIGIT DEALS NO PLAYERS, so it is not stocked with any: its board is the NFL
   * teams' own scores. A season and a table are stocked exactly as before. */
  const { data: copied, error: poolError } = lastDigit
    ? { data: true, error: null }
    : await db.rpc("copy_player_pool_into", { target_league: leagueId });
  if (poolError || !copied) {
    /* A league with no players cannot deal a week, and no screen in the app can add
     * them. Better to leave nothing behind than something unusable. */
    await db.from("leagues").delete().eq("id", leagueId);
    return fail(500, "Could not stock the player pool: " + (poolError?.message ?? "the pool is empty"));
  }
  /* A season writes exactly what it always did. The table columns are only named for a
   * table, so a season league is created the same way whether or not the table-mode
   * migration has reached this database yet. */
  const { error: visError } = await db
    .from("leagues")
    .update({
      ...(table ? {
        visibility, mode, table_seats: seatCount, table_fill: fillMode,
        /* As a season with a start week: the clock deals the first week and every step
         * after it. League email stays the dealer's choice. */
        ...(seasonStart ? {
          season_start_week: Number(startWeek),
          auto_process_schemes: true,
          auto_advance_week: true,
          auto_pull_stats: true,
        } : {}),
      }
        : lastDigit ? { visibility, mode, start_week: firstWeek, team_draw: teamDraw }
        : nflPlayoffs ? {
          visibility, mode, max_teams: format[0],
          auto_process_schemes: true, auto_advance_week: true, auto_pull_stats: true,
          /* Its emails are part of the game (Scott, 2026-12-30): four rounds in a month,
           * each with a deal and a result to hear about. The commissioner can switch it off. */
          notify_members: true,
        }
        : seasonStart
          ? {
            visibility,
            season_start_week: Number(startWeek),
            max_teams: cap ?? SEASON_TEAMS_MAX,
            /* Fully automatic from the first deal: deal, schemes, stats and finalize all on
             * the clock. League email stays the commissioner's choice. */
            auto_process_schemes: true,
            auto_advance_week: true,
            auto_pull_stats: true,
          }
          : { visibility }),
      ...(tz != null ? { tz } : {}),
    })
    .eq("id", leagueId);
  if (visError) {
    /* Nobody is a member yet, so a league left here could be reached by nobody. Same
     * undo as the two failures below. */
    await db.from("leagues").delete().eq("id", leagueId);
    return fail(500, visError.message);
  }
  /* LIVE NUMBERS ON FROM BIRTH, like the clock (Scott, 2026-12-11: "it will always be on
   * for every new league created"; an admin may switch it off on Tools). Display only -
   * nothing scores from them. A write of its own, and a failure is NOT fatal: a database
   * that has not had 20261202000000_live_stats.sql has no column to set, and a league
   * without live numbers is still a whole league. Last Digit has no players to show. */
  if (!lastDigit) {
    const { error: liveError } = await db.from("leagues").update({ live_stats: true }).eq("id", leagueId);
    if (liveError) console.warn("createLeague: live numbers left off - " + liveError.message);
  }

  /* THE DEALER PLAYS. A table is a home game, and the person who set it up takes a seat
   * at it like everybody else - and can sit out a hand like everybody else. Their
   * membership is still the commissioner role underneath; it simply has a team too.
   *
   * A SEASON COMMISSIONER gets the same since OQ-35: a team made here and tied to their
   * membership, so they have a My Team tab like any manager. Commissioner powers are
   * unchanged - they still act for every team. */
  const made = await insertTeam(db, leagueId, ownTeamName);
  if (made.error) {
    await db.from("leagues").delete().eq("id", leagueId);
    return fail(500, (table ? "Could not add you to the league: " : "Could not make your team: ") + made.error);
  }
  const ownTeamId = made.id;

  const { error: memberError } = await db.from("league_members").insert({
    league_id: leagueId, user_id: user.id, role: "commissioner", team_id: ownTeamId,
  });
  if (memberError) {
    /* Without a commissioner row the league would exist and be reachable by nobody -
     * an orphan that only a database console could fix. Undo it. */
    await db.from("leagues").delete().eq("id", leagueId);
    return fail(500, "Could not make you the commissioner: " + memberError.message);
  }

  await db.from("profiles").upsert({ user_id: user.id }, { onConflict: "user_id" });
  return good({ leagueId, name: trimmed, visibility, mode });
}

/* ------------------------------ table mode ------------------------------- */
/*
 * Issue #75, OQ-30. A table's teams are made by people sitting down, not by the dealer
 * typing names: the dealer gets one at creation, and every redeemed table invite makes
 * another. Each is a plain team row, so everything downstream - the deal, schemes,
 * scoring, finalize - treats it exactly as a season's team.
 */

const cleanTeamName = (name) => String(name ?? "").trim().slice(0, 40);

/* A name to start with, from the part of the address before the @. Renamable later; it
 * only has to be recognisable on the first scoreboard. */
const defaultTeamName = (user) => {
  const local = String(user?.email ?? "").split("@")[0].replace(/[^A-Za-z0-9 ._-]/g, "").trim();
  return (local || "Player").slice(0, 30);
};

/* Also the season commissioner's own team: `seat` is a table's column, and a season never
 * reads it, so the default it is born with is harmless there. `extra` is a table joiner's
 * place in the lobby (OQ-39). */
async function insertTeam(db, leagueId, name, extra = {}) {
  /* The legacy id is the team's identity everywhere the engine looks - the same
   * "team_" + hex shape the commissioner's Add Team makes in the browser. */
  const legacy = "team_" + randomBytes(5).toString("hex");
  const { data, error } = await db
    .from("teams")
    .insert({ league_id: leagueId, name, legacy_id: legacy, seat: SEAT.SEATED, ...extra })
    .select("id, legacy_id")
    .single();
  if (error) return { error: error.message };
  return { id: data.id, legacyId: data.legacy_id };
}

/* How many teams a season league takes: what its commissioner chose (OQ-41, 2026-11-30),
 * or the old fixed 12 for a league made before the choice existed. */
const seasonCap = (league) => league?.max_teams ?? SEASON_TEAMS_MAX;

/* OQ-39. The back of the line: one past the highest place anybody waiting holds. */
function backOfLine(view) {
  const places = lobbyLine(view).map((id) => lobbyOf(view, id).order).filter((o) => o != null);
  return places.length ? Math.max(...places) + 1 : 1;
}

/* Out of the lobby entirely - seated, sitting out or gone. */
const OFF_THE_LINE = { lobby_order: null, lobby_ready: false, lobby_hold: false };

/**
 * In, sit out, come back, leave.
 *
 * Scott, 2026-12-16, replacing OQ-39's line: `table_seats` is the LEAGUE SIZE - the most
 * members, every team that has not left - and sitting out keeps your spot. So:
 *
 *   seated       in the next week. A player sitting out comes straight back here (I'm
 *                Back), by their own tap or the commissioner's Put Back In.
 *   sitting_out  out from the next week not yet dealt, spot kept. The player's own
 *                choice, or the commissioner's.
 *   left         gone, record kept, membership kept. Coming back from here takes a
 *                spot, so it is refused when the league is full. See removeFromTable
 *                for the commissioner taking somebody out of the league as well.
 *   waiting      only what is left of the old line (src/engine/table.js). Asking for it
 *                is read as asking to come back in, which is what the old I'm Back and
 *                Back in Line buttons meant. Somebody lands here only when the week has
 *                no room for them, which a league within its size never hits.
 *
 * Any phase. The week in progress is the snapshot the deal took, so a change made
 * mid-week applies from the next deal, and nobody is pulled out of a roster they hold.
 */
export async function setSeat(db, { leagueId, token, teamId, seat }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isTable(ctx.view)) return fail(400, "Only a weekly league has this.");
  if (!SEAT_STATES.includes(seat)) return fail(400, "Unknown seat.");
  const team = teamRow(ctx.rows, teamId);
  if (!team || !team.active) return fail(404, "Unknown player.");
  if (!canActForTeam(ctx.session, team.id)) {
    return fail(AUTH_ERRORS.notYourTeam.status, AUTH_ERRORS.notYourTeam.error);
  }
  const dealer = isCommissioner(ctx.session);
  if (team.removed_at) {
    return fail(409, dealer
      ? "The commissioner removed this player. Send them the invite - they come back with their wins when they redeem it."
      : "The commissioner removed you from this league.", { reason: "removed" });
  }
  const from = seatOf(ctx.view, teamId);
  const want = seat === SEAT.WAITING ? SEAT.SEATED : seat;
  if (from === want) return good({ view: viewFor(ctx) });

  let update;
  if (want === SEAT.SEATED) {
    if (from === SEAT.WAITING && !dealer) {
      return fail(409, "You're in as soon as next week has room - nothing to do until then.", { reason: "full" });
    }
    if (from === SEAT.LEFT && spotsOpen(ctx.view) < 1) {
      const size = tableSeats(ctx.view);
      return fail(409, "The league is full - all " + size + " spots are taken.", { reason: "full" });
    }
    if (seatsFree(ctx.view) >= 1) update = { seat: SEAT.SEATED, ...OFF_THE_LINE };
    else if (from === SEAT.WAITING) return fail(409, "Next week is full - sit somebody out first.", { reason: "full" });
    else update = { seat: SEAT.WAITING, lobby_order: backOfLine(ctx.view), lobby_ready: true, lobby_hold: false };
  } else {
    update = { seat: want, ...OFF_THE_LINE };
  }

  const { error } = await db.from("teams").update(update).eq("id", team.id);
  if (error) return fail(500, error.message);

  const verb = update.seat === SEAT.WAITING ? "came back, and is in as soon as a week has room"
    : update.seat === SEAT.SEATED ? (from === SEAT.LEFT ? "came back" : from === SEAT.SITTING_OUT ? "is back in" : "was put in")
      : update.seat === SEAT.SITTING_OUT ? "is sitting out"
        : "left the league";
  await logSeat(db, ctx, team, verb);
  return good({ view: await freshView(db, leagueId, ctx) });
}

async function logSeat(db, ctx, team, verb) {
  const byDealer = ctx.session.teamId !== team.id;
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    period_id: ctx.period?.id ?? null,
    type: "seat",
    text: team.name + " " + verb + (byDealer ? " (the commissioner)" : "") +
      (ctx.view.currentPeriod.phase === "pre-deal" ? "." : " from next week."),
  });
}

/* Dealer-only table operations share their opening. */
async function dealerContext(db, leagueId, token) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return { error: ctx.error };
  if (!isTable(ctx.view)) return { error: fail(400, "Only a weekly league has this.") };
  if (!isCommissioner(ctx.session)) {
    return { error: fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error) };
  }
  return { ctx };
}

/**
 * The league size, changed after it opened (Scott, 2026-12-01): "if I originally set 10
 * teams, but now want an 11th, I should be able to add max up to 12". Since 2026-12-16
 * it counts members, not players a week, so raising it opens spots for invites, and it
 * never touches the week being played - that week's players are the deal's snapshot.
 *
 * It cannot go below the members already in: a player sitting out keeps their spot, so
 * only somebody leaving brings the count down. Weekly only - a season's team count is
 * OQ-35's and closes at its first deal.
 */
export async function setTableSeats(db, { leagueId, token, seats }) {
  const { ctx, error: refused } = await dealerContext(db, leagueId, token);
  if (refused) return refused;
  const n = Number(seats);
  if (!(Number.isInteger(n) && n >= TABLE_SEATS_MIN && n <= TABLE_SEATS_MAX)) {
    return fail(400, "A weekly league is " + TABLE_SEATS_MIN + " to " + TABLE_SEATS_MAX + " teams.");
  }
  /* Since 2026-12-16 the number is the league size, so it cannot go below the members -
   * sitting out keeps a spot, so they count. Only a team leaving brings it down. */
  const members = memberIds(ctx.view).length;
  if (n < members) {
    return fail(409, "The league has " + members + " teams - one has to leave before going down to " + n + ".", { reason: "seated" });
  }
  const before = tableSeats(ctx.view);
  if (n === before) return good({ view: viewFor(ctx) });
  const { error } = await db.from("leagues").update({ table_seats: n }).eq("id", leagueId);
  if (error) return fail(500, error.message);
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    period_id: ctx.period?.id ?? null,
    type: "seat",
    text: "League size: " + before + " -> " + n + " teams.",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * OQ-39. The dealer removes a player from the table, and from the league.
 *
 * THEIR RECORD STAYS - their team row is kept, marked removed, and shows greyed in the
 * table's record. Their account is noted on it, so redeeming a new invite gives them the
 * same team back, record and all.
 *
 * A PLAYER IN THE HAND ON THE TABLE PLAYS IT OUT. They are not in the next hand from this
 * moment, but they keep their membership - lineup, scheme - until this hand is finalized,
 * when finalize takes it away. Anybody not in the hand loses it now.
 *
 * Not the dealer's own team, and not another commissioner's: take that role away first.
 */
export async function removeFromTable(db, { leagueId, token, teamId }) {
  const { ctx, error: refused } = await dealerContext(db, leagueId, token);
  if (refused) return refused;
  const team = teamRow(ctx.rows, teamId);
  if (!team || !team.active) return fail(404, "Unknown player.");
  if (team.removed_at) return good({ view: viewFor(ctx) });
  if (ctx.session.teamId === team.id) return fail(400, "That is your own team - sit out instead.");

  const { data: members, error: memberError } = await db
    .from("league_members").select("id, user_id, role").eq("league_id", leagueId).eq("team_id", team.id);
  if (memberError) return fail(500, memberError.message);
  if ((members ?? []).some((m) => m.role === "commissioner")) {
    return fail(409, "That player is a commissioner here too. Make them a player first.");
  }

  const inHand = ctx.view.currentPeriod.phase !== "pre-deal" && periodTeamIds(ctx.view).includes(teamId);
  await saveCopy(db, leagueId, "team_removed", team.name);
  const { error } = await db.from("teams").update({
    seat: SEAT.LEFT,
    ...OFF_THE_LINE,
    removed_at: new Date().toISOString(),
    removed_user_id: members?.[0]?.user_id ?? null,
  }).eq("id", team.id);
  if (error) return fail(500, error.message);

  if (!inHand && members?.length) {
    const { error: delError } = await db.from("league_members").delete().in("id", members.map((m) => m.id));
    if (delError) return fail(500, delError.message);
  }
  await logSeat(db, ctx, team, inHand ? "was removed from the league, after this week" : "was removed from the league");
  return good({ view: await freshView(db, leagueId, ctx) });
}

/* OQ-39. Finalize is when a player removed mid-hand loses their membership. Called from
 * applyFinalize's afterPersist, so the clock's finalize does it too. Best effort: a miss
 * leaves a removed player able to see a table they are no longer dealt into, and the next
 * finalize tries again. */
async function dropRemovedMembers(client, ctx) {
  if (!isTable(ctx.view)) return;
  const removed = (ctx.rows.teams ?? []).filter((t) => t.removed_at).map((t) => t.id);
  if (!removed.length) return;
  const { error } = await client.from("league_members").delete()
    .eq("league_id", ctx.rows.leagues[0].id).in("team_id", removed);
  if (error) console.log("[table] removed members not dropped -", error.message);
}

/* ------------------------------ Last Digit ------------------------------- */
/*
 * OQ-37. A player is a team row with an NFL team on it (`teams.nfl_team`). The board is
 * NOT stored: it is src/engine/lastDigit.js run over the season's real scores, which the
 * browser asks for with lastDigitGames and draws itself. So the only writes here are who
 * holds which NFL team - dealt at random, or picked one at a time by the commissioner.
 *
 * Both close at the same moment joining does (lastDigitLockAt): the first kickoff, in the
 * start week or later, after the game was made. After that the teams are fixed for the
 * season, which is the whole fairness of the game - nobody can pick a team once its
 * score is known.
 */

/* One read of games.csv serves every Last Digit game of the season for a few minutes. The
 * file is ~2MB and changes a handful of times a week (docs/LIVE-DATA.md has nflverse's
 * real cadence), so reading it on every board open would be pure waste. A test passes
 * its own feed and is never cached. */
const GAMES_TTL_MS = 5 * 60 * 1000;
const gamesCache = new Map();

async function seasonGames(season, feed) {
  if (!feed) {
    const hit = gamesCache.get(season);
    if (hit && Date.now() - hit.at < GAMES_TTL_MS) return hit.games;
  }
  const source = feed ?? (await selectFeed());
  if (!source.fetchSeasonGames) return [];
  const { games } = await source.fetchSeasonGames({ season });
  if (!feed) gamesCache.set(season, { at: Date.now(), games });
  return games;
}

/** When this game's teams locked, or null while they are still open (or unknowable). */
async function lastDigitClosedAt(view, feed, now = Date.now()) {
  try {
    const games = await seasonGames(view._meta.seasonYear, feed);
    const at = lastDigitLockAt({ games, startWeek: view._meta.startWeek, createdAt: view._meta.createdAt });
    return at != null && now >= Date.parse(at) ? at : null;
  } catch {
    /* A schedule we cannot read never locks anybody out - the commissioner can still set
     * the game up, and the next read that works closes it. */
    return null;
  }
}

/** The season's games, for the board. Any member may read them. */
export async function lastDigitGames(db, { leagueId, token, feed }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isLastDigit(ctx.view)) return fail(400, "Only a Last Digit game has a board of NFL scores.");
  const season = ctx.view._meta.seasonYear;
  try {
    const games = await seasonGames(season, feed);
    return good({ season, games, readAt: new Date().toISOString() });
  } catch (e) {
    return fail(502, "The NFL scores could not be read just now - try again in a minute. (" + (e?.message || "no reason given") + ")");
  }
}

/**
 * This season's NFL schedule and scores, for a player's sheet in any game (Scott,
 * 2026-12-20: who he played, and his games still to come). The same cached read of
 * games.csv Last Digit's board makes, handed to anyone who can open the league. Read only.
 */
export async function nflSchedule(db, { leagueId, token, feed }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const season = ctx.view._meta.seasonYear;
  try {
    const games = await seasonGames(season, feed);
    return good({ season, games });
  } catch (e) {
    return fail(502, "The NFL schedule could not be read just now - try again in a minute. (" + (e?.message || "no reason given") + ")");
  }
}

async function lastDigitGuard(db, leagueId, token, feed) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return { error: ctx.error };
  if (!isCommissioner(ctx.session)) {
    return { error: fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error) };
  }
  if (!isLastDigit(ctx.view)) return { error: fail(400, "Only a Last Digit game hands out NFL teams.") };
  const closed = await lastDigitClosedAt(ctx.view, feed);
  if (closed) {
    return { error: fail(409, "The game has kicked off, so the teams are fixed for the season.", { reason: "locked", lockedAt: closed }) };
  }
  return { ctx };
}

/**
 * Random draw: every player still waiting for a team gets one nobody holds. Players who
 * already have a team keep it, so pressing it again after a late join deals only the
 * newcomer. The seed is minted here, as the poker deal's is, so a browser cannot re-roll.
 */
export async function dealLastDigitTeams(db, { leagueId, token, feed }) {
  const { ctx, error } = await lastDigitGuard(db, leagueId, token, feed);
  if (error) return error;
  const active = ctx.rows.teams.filter((t) => t.active);
  const seed = newSeed();
  const dealt = dealLastDigit(
    active.map((t) => ({ teamId: t.id, nflTeam: t.nfl_team ?? null })),
    seededRng(seedFromString(seed))
  );
  if (dealt.error) return fail(409, dealt.error);

  for (const [teamUuid, abbr] of Object.entries(dealt.assign)) {
    /* `is null` so a team picked by hand a moment ago is never overwritten by this. */
    const { error: writeError } = await db.from("teams").update({ nfl_team: abbr }).eq("id", teamUuid).is("nfl_team", null);
    if (writeError) return fail(409, "Two people changed the teams at once - reload and deal again. (" + writeError.message + ")");
  }
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    type: "deal",
    text: "Teams dealt: " + Object.entries(dealt.assign)
      .map(([id, abbr]) => (active.find((t) => t.id === id)?.name ?? "a player") + " " + abbr)
      .join(", ") + ".",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Individual draw: give one player an NFL team, or take theirs away (`nflTeam: null`).
 * One player per NFL team - the database's unique index says so too.
 */
export async function setLastDigitTeam(db, { leagueId, token, teamId, nflTeam = null, feed }) {
  const { ctx, error } = await lastDigitGuard(db, leagueId, token, feed);
  if (error) return error;
  const team = teamRow(ctx.rows, teamId);
  if (!team || !team.active) return fail(404, "Unknown player.");
  const abbr = nflTeam == null || nflTeam === "" ? null : String(nflTeam).toUpperCase();
  if (abbr != null && !NFL_ABBRS.includes(abbr)) return fail(400, "That is not an NFL team.");
  if (abbr != null) {
    const holder = ctx.rows.teams.find((t) => t.nfl_team === abbr && t.id !== team.id);
    if (holder) return fail(409, holder.name + " already has " + abbr + ".", { reason: "taken" });
  }
  if ((team.nfl_team ?? null) === abbr) return good({ view: viewFor(ctx) });

  const { error: writeError } = await db.from("teams").update({ nfl_team: abbr }).eq("id", team.id);
  if (writeError) {
    return String(writeError.message).includes("duplicate key")
      ? fail(409, "Someone else just took " + abbr + ".", { reason: "taken" })
      : fail(500, writeError.message);
  }
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    type: "deal",
    text: abbr ? team.name + " holds " + abbr + "." : team.name + " no longer holds " + team.nfl_team + ".",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/** Every league this account belongs to. The landing page's "your leagues" door. */
export async function myLeagues(db, { accountToken }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in to see your leagues.");

  const { data: members, error } = await db
    .from("league_members").select("league_id, role, team_id").eq("user_id", user.id);
  if (error) return fail(500, error.message);
  if (!members?.length) return good({ leagues: [] });

  const leagueIds = members.map((m) => m.league_id);
  const { data: leagues } = await db
    .from("leagues")
    .select("id, name, visibility, mode, table_seats, start_week, auto_process_schemes, tz")
    .in("id", leagueIds);
  const { data: teams } = await db
    .from("teams").select("id, name").in("id", members.map((m) => m.team_id).filter(Boolean));

  /* THE HOMEPAGE'S STATUS LINE (Scott, 2026-11-04): "Week 9 - Schemes due Thursday 3am",
   * under each league. Three more reads, each one query for ALL the caller's leagues
   * rather than one per league, and none of them a blob - the home screen is opened far
   * more often than any one league, and must not cost a full hydrate per row. A failure
   * here costs the line, never the list: the facts come back empty and the row still
   * opens the league. */
  /* closed_at / renewed_at arrived with OQ-48's migration; a database without it still
   * gets every other fact on the line. */
  let { data: seasons, error: seasonsError } = await db
    .from("seasons").select("id, league_id, year, status, playoff_completed, champion_team_id, closed_at, renewed_at").in("league_id", leagueIds);
  if (seasonsError) {
    ({ data: seasons } = await db
      .from("seasons").select("id, league_id, year, status, playoff_completed, champion_team_id").in("league_id", leagueIds));
  }
  const seasonIds = (seasons ?? []).map((s) => s.id);
  const { data: periods } = seasonIds.length
    ? await db.from("periods").select("season_id, type, number, phase, kickoffs, dealt_at, nfl_week, corrections_close_at").in("season_id", seasonIds)
    : { data: [] };
  const tableIds = (leagues ?? []).filter((l) => l.mode === "table").map((l) => l.id);
  const { data: seatedTeams } = tableIds.length
    ? await db.from("teams").select("league_id").in("league_id", tableIds).eq("seat", "seated").eq("active", true)
    : { data: [] };

  return good({
    leagues: members.map((m) => {
      const league = leagues?.find((l) => l.id === m.league_id);
      return {
        id: m.league_id,
        name: league?.name ?? "(unavailable)",
        visibility: league?.visibility ?? null,
        role: m.role,
        teamName: teams?.find((t) => t.id === m.team_id)?.name ?? null,
        /* My Account's "titles" count (2026-12-15): did this person's team win it. */
        champion: !!m.team_id && (seasons ?? []).some((x) => x.league_id === m.league_id && x.champion_team_id === m.team_id),
        /* OQ-48: closed for the off-season (the row says "thanks for playing", and a
         * commissioner's carries Renew), and the season it is or was. */
        closed: (seasons ?? []).some((x) => x.league_id === m.league_id && x.closed_at),
        seasonYear: (seasons ?? []).find((x) => x.league_id === m.league_id)?.year ?? null,
        ...leagueHomeFacts({
          league,
          seasons: (seasons ?? []).filter((x) => x.league_id === m.league_id),
          periods: periods ?? [],
          seated: (seatedTeams ?? []).filter((t) => t.league_id === m.league_id).length,
        }),
      };
    }),
  });
}

/**
 * Your score and place in each of your leagues, for the homepage's My Leagues rows
 * (Scott, 2026-12-16). READ ONLY. The numbers are server/homeScores.js's, which makes the
 * league screens' own engine calls - see the note there.
 *
 * A SEPARATE ROUTE FROM myLeagues ON PURPOSE. This one hydrates each league (a full read,
 * as opening it would) and, for Last Digit, reads the NFL's games; myLeagues stays the
 * cheap read that draws the list at once, and these numbers fill in after. One league
 * failing costs that league's numbers, never the others' or the list.
 *
 * Only leagues where the caller has a team: a commissioner with no team has no score.
 */
export async function myLeagueScores(db, { accountToken, feed }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in to see your leagues.");
  const { data: members, error } = await db
    .from("league_members").select("league_id, team_id").eq("user_id", user.id);
  if (error) return fail(500, error.message);

  const scores = {};
  await Promise.all(
    (members ?? []).filter((m) => m.team_id).map(async (m) => {
      try {
        const rows = await fetchLeagueRows(db, m.league_id);
        if (!rows) return;
        const view = hydrate(rows);
        const team = rows.teams.find((t) => t.id === m.team_id);
        if (!view || !team) return;
        const period = rows.periods.find((p) => p.id === view?._meta?.periodId) ?? null;
        let live = null;
        let games = null;
        if (isLastDigit(view)) {
          games = await seasonGames(view._meta.seasonYear, feed);
        } else {
          try { live = await readLiveForLeague(db, { rows, period }); } catch { live = null; }
        }
        const score = homeScore(view, team.legacy_id, { live, games });
        if (score) scores[m.league_id] = score;
      } catch {
        /* No numbers for this league - the row still shows its name and status. */
      }
    })
  );
  return good({ scores });
}

/**
 * What the homepage says about one league, from rows already read. Pure, so it is tested
 * without a database (tests/homepage.test.js); the WORDS are the browser's
 * (src/components/homeStatus.js), so this only reports facts.
 *
 * The current period is chosen exactly as hydrate.js chooses it - the first one not yet
 * finalized, weeks before playoff rounds, else the last - so the home screen and the
 * league's own Week tab cannot disagree about which week it is.
 *
 * The season is the active one, else the newest. `autoProcessSchemes` and `tz` travel
 * with it because a deadline is only promised to a league whose clock is switched on
 * (server/notifyFacts.js says the same, for the same reason).
 */
export function leagueHomeFacts({ league, seasons = [], periods = [], seated = 0 }) {
  const table = league?.mode === "table";
  const season =
    seasons.find((x) => x.status === "active") ??
    seasons.slice().sort((a, b) => b.year - a.year)[0] ??
    null;
  const own = season
    ? periods
        .filter((p) => p.season_id === season.id)
        .slice()
        .sort((a, b) => (a.type === b.type ? a.number - b.number : a.type === "week" ? -1 : 1))
    : [];
  const current = own.find((p) => p.phase !== "finalized") ?? own[own.length - 1] ?? null;
  return {
    game: table ? "table" : [LAST_DIGIT, NFL_PLAYOFFS].includes(league?.mode) ? league.mode : "season",
    startWeek: league?.mode === LAST_DIGIT ? (league?.start_week ?? null) : null,
    seats: table ? (league?.table_seats ?? null) : null,
    seated: table ? seated : null,
    /* kickoffs and dealtAt so the homepage names THIS week's scheme deadline - Wednesday
     * 3am in a week with a Wednesday game (OQ-40) - rather than always Thursday. */
    period: current
      ? {
          type: current.type, number: current.number, phase: current.phase,
          /* A Weekly table's weeks are named by the NFL week they play (2026-12-01). */
          nflWeek: current.nfl_week ?? null,
          kickoffs: current.kickoffs ?? {}, dealtAt: current.dealt_at ?? null,
          /* OQ-45: a scored week is not "Final" until its corrections close. */
          correctionsCloseAt: current.corrections_close_at ?? null,
        }
      : null,
    seasonOver: Boolean(season?.playoff_completed),
    autoProcessSchemes: Boolean(league?.auto_process_schemes),
    tz: league?.tz ?? null,
  };
}

/**
 * Issue an invite. Commissioner only. The code is returned ONCE and never stored.
 *
 * Multi-use and non-expiring by default, because the actual social flow is pasting one
 * code into a group chat - a single-use code would mean issuing six and tracking who
 * used which. It is revocable, which is the control that matters, and revoking one now
 * costs nobody their access.
 */
export async function createInvite(db, { leagueId, token, teamId = null, role = "manager", expiresAt = null, maxUses = null }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  if (!["commissioner", "manager"].includes(role)) return fail(400, "Unknown role.");
  /* NO COMMISSIONER INVITES (Scott, 2026-12-17). A commissioner from outside would arrive
   * with no team, in a league that may already be full. A co-commissioner is somebody
   * already playing, named from inside the league (nameCoCommissioner). */
  if (role === "commissioner") {
    return fail(400, "A co-commissioner is named from inside the league - Commish -> Invite -> Name a Co-Commissioner.");
  }

  let teamUuid = null;
  /* A TABLE INVITE NAMES NO TEAM (issue #75): whoever redeems it sits down, and their
   * team is made for them. Many people can redeem one, up to the seats there are.
   *
   * A SEASON INVITE USUALLY NAMES NONE EITHER since OQ-35: it is the league's join link,
   * and whoever redeems it makes a team of their own. Naming a team is still allowed -
   * it is how a team whose manager quit is handed to somebody new. */
  if (role === "manager" && isTable(ctx.view)) {
    if (teamId != null) return fail(400, "In a weekly league, an invite is for a player, not a team.");
  } else if (role === "manager" && teamId != null) {
    const team = teamRow(ctx.rows, teamId);
    if (!team) return fail(404, "That team is not in this league.");
    teamUuid = team.id;
    /* A commissioner's own team is handed over only with a co-commissioner lined up
     * (Scott, 2026-12-17): the hand-over takes the outgoing commissioner out of the
     * league altogether, and a league must never be left without one. */
    const { data: holders } = await db.from("league_members")
      .select("user_id, role, team_id").eq("league_id", leagueId).eq("role", "commissioner");
    const onTeam = (holders ?? []).filter((m) => m.team_id === team.id);
    if (onTeam.length > 0 && (holders ?? []).length - onTeam.length < 1) {
      return fail(409, "Name a co-commissioner first, so the league still has a commissioner once this team is handed over.");
    }
    /* A hand-over is for ONE person: a second use would take the team straight back off
     * the first. The join link stays multi-use. */
    if (maxUses == null) maxUses = 1;
  }

  const { code, ref, secret } = generateInviteCode();
  const { error } = await db.from("invites").insert({
    league_id: leagueId,
    team_id: teamUuid,
    role,
    code_ref: ref,
    code_hash: hashInviteSecret(secret),
    created_by: ctx.session.userId ?? null,
    expires_at: expiresAt,
    max_uses: maxUses,
  });
  if (error) return fail(500, error.message);

  // Shown once. There is no route that reads it back, by design - reissuing is free.
  return good({ code, role, teamId: role === "manager" ? teamId : null });
}

/** Invites a commissioner can see - never the codes, which are not recoverable. */
export async function listInvites(db, { leagueId, token }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  const { data, error } = await db
    .from("invites")
    .select("id, team_id, role, code_ref, created_at, expires_at, max_uses, uses, revoked_at")
    .eq("league_id", leagueId)
    .order("created_at", { ascending: false });
  if (error) return fail(500, error.message);

  return good({
    invites: (data ?? []).map((i) => ({
      id: i.id,
      role: i.role,
      // The public half only. Enough to tell two invites apart in a list; useless alone.
      ref: i.code_ref,
      teamId: ctx.rows.teams.find((t) => t.id === i.team_id)?.legacy_id ?? null,
      createdAt: i.created_at,
      expiresAt: i.expires_at,
      maxUses: i.max_uses,
      uses: i.uses,
      revoked: !!i.revoked_at,
    })),
  });
}

export async function revokeInvite(db, { leagueId, token, inviteId }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  const { error } = await db
    .from("invites")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", inviteId)
    .eq("league_id", leagueId); // scoped, so one league cannot revoke another's invites
  if (error) return fail(500, error.message);
  // Deliberately does NOT sign anyone out: an invite authorizes a join, it does not
  // sustain access. Removing a person is `league_members`, a different act.
  return good({ revoked: true });
}

/**
 * Redeem an invite. The only genuinely new flow in Phase 3d.
 *
 * Requires a signed-in account, because redemption mints a MEMBERSHIP and a membership
 * belongs to a person. This is the "type the code first, then sign in" door: the code is
 * what gets texted to you, so it must not be gated behind a sign-in wall - but it cannot
 * complete without one either.
 *
 * Idempotent. Redeeming twice is a no-op rather than a second membership or an error,
 * which matters because "did that work?" is the most natural reason to press it again.
 */
export async function redeemInvite(db, { code, accountToken, teamName = null, feed, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in to redeem an invite.");

  const parsed = parseInviteCode(code);
  if (!parsed) return fail(400, "That does not look like an invite code.");

  const { data: invite } = await db
    .from("invites")
    .select("id, league_id, team_id, role, code_hash, expires_at, max_uses, uses, revoked_at")
    .eq("code_ref", parsed.ref)
    .maybeSingle();

  /* A wrong REFERENCE and a wrong SECRET must be indistinguishable from outside,
   * otherwise the reference half becomes an oracle for enumerating live invites. Both
   * paths return the same message. */
  if (!invite || !verifyInviteSecret(parsed.secret, invite.code_hash)) {
    return fail(401, "That invite code is not valid.");
  }
  const problem = inviteProblem(invite);
  if (problem) return fail(410, problem);
  /* Commissioner invites are retired (Scott, 2026-12-17) - one made before then is
   * refused rather than slipping a teamless commissioner into a full league. */
  if (invite.role === "commissioner") {
    return fail(410, "Commissioner invites are no longer used. Ask the commissioner to name you co-commissioner from inside the league.");
  }

  const { data: existing } = await db
    .from("league_members")
    .select("id, role")
    .eq("league_id", invite.league_id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) {
    // Already in. Not an error, and the use is NOT counted - a multi-use invite should
    // not be burned down by one person pressing the button twice.
    return good({ leagueId: invite.league_id, role: existing.role, alreadyMember: true });
  }

  await db.from("profiles").upsert({ user_id: user.id }, { onConflict: "user_id" });
  /* A new team starts as "Mike's Team" when the person has given their name (2026-12-15),
   * else as the front of their email address. They rename it on the very next screen. */
  const { data: me } = await db.from("profiles").select("first_name, last_name").eq("user_id", user.id).maybeSingle();
  const startName = cleanTeamName(teamName) || (me?.first_name ? cleanTeamName(me.first_name + "'s Team") : "") || defaultTeamName(user);

  /* AN INVITE THAT NAMES NO TEAM MAKES ONE. In a Weekly league that takes one of the
   * league's spots (Scott, 2026-12-16 - it used to join a line, OQ-39), so it is refused
   * when the league is full; the new team is in from the next week dealt. Somebody the
   * commissioner removed gets their old team back, record and all. In a season (OQ-35)
   * it is joining the league, refused at
   * SEASON_TEAMS_MAX and once Week 1 has been dealt - the standings ladder is worth as
   * many points as there are teams, so a team arriving mid-season would change what
   * every later week is worth. A refusal does not use the invite up. */
  let teamId = invite.team_id;
  if (invite.role === "manager" && teamId == null) {
    const rows = await fetchLeagueRows(db, invite.league_id);
    const view = rows ? hydrate(rows) : null;
    if (!view) return fail(410, "That invite has no team to give you - ask for a new one.");
    if (isTable(view)) {
      /* OQ-52 (Scott, 2026-12-20): nobody joins once the Week 18 deal has gone out -
       * there is no next week to play in. The invite is not used up, so it works again
       * once the league is renewed for next season. */
      const weekStarts = await readWeekStarts(rows.seasons?.[0]?.year, feed);
      if (weeklySeasonClosed({ weekStarts, now, tz: zoneOf(rows.leagues?.[0]) })) {
        return fail(409, WEEKLY_JOIN_CLOSED, { reason: "closed" });
      }
      if (spotsOpen(view) < 1) {
        const size = tableSeats(view);
        return fail(409, "That league is full - all " + size + " spots are taken. Ask the commissioner to tell you when one opens; this invite will still work then.", { reason: "full" });
      }
      const back = (rows.teams ?? []).find((t) => t.removed_user_id === user.id);
      /* In from the next week dealt. Straight in, unless the week somehow has no room
       * (a league still carrying somebody from the old line), when they wait for one. */
      const place = seatsFree(view) >= 1
        ? { seat: SEAT.SEATED, ...OFF_THE_LINE }
        : { seat: SEAT.WAITING, lobby_order: backOfLine(view), lobby_ready: true, lobby_hold: false };
      if (back) {
        const { error: backError } = await db.from("teams")
          .update({ ...place, removed_at: null, removed_user_id: null }).eq("id", back.id);
        if (backError) return fail(500, backError.message);
        teamId = back.id;
      } else {
        const made = await insertTeam(db, invite.league_id, startName, place);
        if (made.error) return fail(500, made.error);
        teamId = made.id;
      }
    } else if (isLastDigit(view)) {
      /* OQ-37: one player per NFL team, and the door shuts at kickoff - after that the
       * teams are fixed, and a player arriving would have nothing to be dealt. */
      if (view.teams.length >= LAST_DIGIT_MAX_PLAYERS) {
        return fail(409, "That game is full - all " + LAST_DIGIT_MAX_PLAYERS + " NFL teams are spoken for.", { reason: "full" });
      }
      if (await lastDigitClosedAt(view, feed)) {
        return fail(409, "That game has kicked off, so it is not taking new players. Ask the commissioner.", { reason: "started" });
      }
    } else {
      const cap = seasonCap(rows.leagues[0]);
      if (view.teams.length >= cap) {
        return fail(409, "That league is full - it has " + cap + " teams.", { reason: "full" });
      }
      if (!isSeasonOpening(view)) {
        return fail(409, "That league's season has started, so it is not taking new teams. Ask the commissioner.", { reason: "started" });
      }
    }
    if (!isTable(view)) {
      /* In Last Digit the board line is the PLAYER ("Your Name" when the game is made),
       * so it starts as "Dana K." rather than "Dana's Team" (Scott, 2026-12-15). */
      const ldName = isLastDigit(view) && !cleanTeamName(teamName) && me?.first_name
        ? cleanTeamName(shortName(me.first_name, me.last_name)) : "";
      const made = await insertTeam(db, invite.league_id, ldName || startName);
      if (made.error) return fail(500, made.error);
      teamId = made.id;
    }
  }

  const { error } = await db.from("league_members").insert({
    league_id: invite.league_id,
    user_id: user.id,
    role: invite.role,
    team_id: teamId,
  });
  if (error && !String(error.message).includes("duplicate key")) return fail(500, error.message);

  /* An invite to an EXISTING team is a hand-over: the newcomer takes it, the old manager
   * goes. Only after the insert above, so a failed join never leaves a team unmanaged. */
  if (invite.role === "manager" && invite.team_id != null) {
    await handOverTeam(db, invite.league_id, invite.team_id, user.id);
  }

  await db.from("invites").update({ uses: invite.uses + 1 }).eq("id", invite.id);
  return good({ leagueId: invite.league_id, role: invite.role, alreadyMember: false });
}

/**
 * THE AUTOMATIC HAND-OVER (Scott, 2026-12-17). A commissioner replaces a defunct manager
 * by inviting someone new to that existing team. Until now the old manager stayed on it
 * too - both could set the lineup and the scheme, last one in won - and no screen let the
 * commissioner remove them. Now accepting the invite takes everyone else off the team and
 * out of the league - a commissioner included: "they would no longer be a commissioner
 * at all", the co-commissioner they named first carries on alone. The team itself - name,
 * record, standings, roster - is untouched. One activity line says so, naming nobody.
 *
 * createInvite will not make an invite for a commissioner's team without another
 * commissioner, so the last one cannot be taken out here. Should one get through anyway
 * (an invite made before the co-commissioner was removed by hand), they stay
 * commissioner, without the team, rather than leave the league with none.
 *
 * Weekly leagues never get here: an invite there is for a player, not a team
 * (createInvite), and Scott kept that as it is.
 */
async function handOverTeam(db, leagueId, teamId, newUserId) {
  const { data: others } = await db.from("league_members")
    .select("id, role").eq("league_id", leagueId).eq("team_id", teamId).neq("user_id", newUserId);
  if (!others || others.length === 0) return;
  const { data: comms } = await db.from("league_members")
    .select("id").eq("league_id", leagueId).eq("role", "commissioner");
  const leaving = new Set(others.map((m) => m.id));
  const staying = (comms ?? []).filter((c) => !leaving.has(c.id)).length;
  for (const m of others) {
    if (m.role === "commissioner" && staying < 1) {
      await db.from("league_members").update({ team_id: null }).eq("id", m.id);
    } else {
      await db.from("league_members").delete().eq("id", m.id);
    }
  }
  const [{ data: team }, { data: season }] = await Promise.all([
    db.from("teams").select("name").eq("id", teamId).maybeSingle(),
    db.from("seasons").select("id").eq("league_id", leagueId).order("year", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (season) {
    await db.from("events").insert({
      season_id: season.id,
      type: "seat",
      text: (team?.name ?? "A team") + " has a new manager.",
    });
  }
}

/**
 * Make the manager of one team a commissioner too, keeping their team. Shared by the
 * commissioner's Name a Co-Commissioner and the site admins' Make Commissioner.
 */
async function promoteTeamManager(db, rows, leagueId, teamId) {
  const team = teamRow(rows, teamId);
  if (!team) return { error: fail(404, "That team is not in this league.") };
  const { data: holders } = await db.from("league_members")
    .select("id, role").eq("league_id", leagueId).eq("team_id", team.id);
  if (!holders || holders.length === 0) {
    return { error: fail(409, "Nobody manages " + team.name + " right now.") };
  }
  if (holders.some((m) => m.role === "commissioner")) {
    return { error: fail(409, team.name + "'s manager is already a commissioner.") };
  }
  const { error } = await db.from("league_members").update({ role: "commissioner" }).in("id", holders.map((m) => m.id));
  if (error) return { error: fail(500, error.message) };
  return { team };
}

/**
 * NAME A CO-COMMISSIONER (Scott, 2026-12-17): the commissioner picks somebody already
 * playing, who becomes a commissioner and keeps their team. It is the first step of
 * stepping down - name a co-commissioner, who then hands the old commissioner's team to
 * somebody new (createInvite / handOverTeam), leaving one commissioner.
 */
export async function nameCoCommissioner(db, { leagueId, token, teamId }) {
  const ctx = await commissionerContext(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const made = await promoteTeamManager(db, ctx.rows, leagueId, teamId);
  if (made.error) return made.error;
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    period_id: ctx.period?.id ?? null,
    type: "seat",
    text: made.team.name + "'s manager is now a co-commissioner.",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * MAKE COMMISSIONER, as a site admin (Scott, 2026-12-17): for a league whose commissioner
 * has disappeared without naming a co-commissioner. The member keeps their team; the new
 * commissioner can then hand the old one's team to somebody new. Any game, Last Digit
 * included.
 */
export async function adminSetCommissioner(db, { accountToken, leagueId, teamId }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  if (!leagueId || typeof leagueId !== "string") return fail(400, "Which league?");
  let ctx;
  try {
    ctx = await systemContext(db, leagueId);
  } catch (e) {
    if (/uuid/i.test(e.message)) return fail(404, "League not found.");
    throw e;
  }
  if (ctx.error) return ctx.error;
  const made = await promoteTeamManager(db, ctx.rows, leagueId, teamId);
  if (made.error) return made.error;
  await adminNote(db, {
    admin, ctx, leagueId,
    action: "makeCommissioner",
    text: "A Week to Week admin made " + made.team.name + "'s manager a commissioner.",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Change a member's role, or remove them.
 *
 * Commissioner transfer and second commissioners both live here, because both are the
 * same act: a role on a row. That is the point of putting the role there.
 *
 * THE LAST COMMISSIONER CANNOT STEP DOWN OR BE REMOVED. A league with no commissioner
 * cannot deal a week, add a team, or issue an invite - it is unadministrable, and no
 * screen in the app could fix it. Transfer is therefore promote-then-demote, in that
 * order, and the guard makes the wrong order impossible rather than merely discouraged.
 */
export async function setMemberRole(db, { leagueId, token, userId, role }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  if (!["commissioner", "manager", "remove"].includes(role)) return fail(400, "Unknown role.");

  const { data: target } = await db
    .from("league_members").select("id, role, team_id")
    .eq("league_id", leagueId).eq("user_id", userId).maybeSingle();
  if (!target) return fail(404, "That person is not in this league.");

  if (target.role === "commissioner" && role !== "commissioner") {
    const { data: commissioners } = await db
      .from("league_members").select("id").eq("league_id", leagueId).eq("role", "commissioner");
    if ((commissioners?.length ?? 0) <= 1) {
      return fail(409, "This is the league's only commissioner. Make someone else a commissioner first.");
    }
  }

  if (role === "remove") {
    const { error } = await db.from("league_members").delete().eq("id", target.id);
    if (error) return fail(500, error.message);
    return good({ removed: true });
  }

  // A commissioner acts for every team, so demoting to manager needs a team to act for.
  if (role === "manager" && !target.team_id) {
    return fail(400, "Give them a team before making them a manager.");
  }
  const { error } = await db
    .from("league_members")
    .update({ role, team_id: role === "commissioner" ? target.team_id : target.team_id })
    .eq("id", target.id);
  if (error) return fail(500, error.message);
  return good({ role });
}

/** Who is in this league. Commissioner only - it is a list of real people. */
export async function listMembers(db, { leagueId, token }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  const { data: members, error } = await db
    .from("league_members").select("user_id, role, team_id").eq("league_id", leagueId);
  if (error) return fail(500, error.message);

  const out = [];
  for (const m of members ?? []) {
    const { data: userData } = await db.auth.admin.getUserById(m.user_id);
    out.push({
      userId: m.user_id,
      email: userData?.user?.email ?? null,
      role: m.role,
      teamId: ctx.rows.teams.find((t) => t.id === m.team_id)?.legacy_id ?? null,
    });
  }
  return good({ members: out });
}

/** Public, or members-only. The decision from the plan, as a setting. */
export async function setLeagueVisibility(db, { leagueId, token, visibility }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  if (!["members", "public"].includes(visibility)) return fail(400, "Unknown visibility.");
  const { error } = await db.from("leagues").update({ visibility }).eq("id", leagueId);
  if (error) return fail(500, error.message);
  return good({ visibility });
}

/**
 * Delete a league, and everything that was ever in it.
 *
 * Scott asked for this on 2026-09-08 (OQ-18). The live site had collected test leagues
 * from him learning the app, and nothing in the product could be rid of one - the only
 * way was a database console, which is Kyle's.
 *
 * IT IS THE ONE OPERATION WITH NOTHING BEHIND IT. Every league-scoped table hangs off
 * `leagues` with `on delete cascade` (supabase/migrations/20260818000000_initial_schema.sql),
 * so deleting the row takes the teams, players, rosters, schemes, stat lines, results,
 * standings, invites, memberships and the activity log with it, in one statement. There
 * is no bin and no undo. `npm run db:backup` is the only copy there is, and it is Kyle's
 * - so a league deleted between backups is gone.
 *
 * THE COMMISSIONER MUST NAME THE LEAGUE. The screen makes him type it and this checks it
 * again, deliberately twice. Everywhere else here, a write aimed at the wrong league is
 * corrected by writing again; this one cannot be, so the id is not allowed to be the only
 * thing pointing at what dies.
 *
 * Deliberately NOT built on `context()`. That hydrates the whole league to reach a role,
 * and the league most likely to be deleted is the one that has gone wrong - a league too
 * broken to load should still be removable. The role comes from `league_members`, which
 * is the only authority on it anyway.
 */
export async function deleteLeague(db, { leagueId, token, confirmName }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return fail(AUTH_ERRORS.noSession.status, AUTH_ERRORS.noSession.error);
  if (!isCommissioner(session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }

  const { data: league, error: readError } = await db
    .from("leagues").select("name").eq("id", leagueId).maybeSingle();
  if (readError) return fail(500, readError.message);
  if (!league) return fail(404, "League not found.");

  const typed = String(confirmName ?? "").trim().toLowerCase();
  if (!typed || typed !== String(league.name ?? "").trim().toLowerCase()) {
    return fail(400, "Type the league's name exactly - " + league.name + " - to delete it.");
  }

  await saveCopy(db, leagueId, "deleted");
  const { error } = await db.from("leagues").delete().eq("id", leagueId);
  if (error) return fail(500, "Could not delete the league: " + error.message);
  return good({ leagueId, name: league.name });
}

/* -------------------- fine-grained writes: the hot path ------------------- */

/* No commissioner's stat typing since 2026-12-11 (OQ-41, step #8b; Scott: "stats are auto,
 * kyle and I if we need to adjust a stat have the power in our admin tools, the
 * commissioners do not"). The feed fills every line (runStatsPull); a site admin corrects
 * one from Tools (adminStatLine). */

/**
 * Write one stat line of the week being played, compare-and-swap on its version.
 * Used by the admin's correction (and by the commissioner's typing until 2026-12-11), so it saves the same
 * way. Returns null on success, or the failure to return.
 */
async function writeStatLine(db, ctx, leagueId, team, teamId, slot, fields) {
  const slotRow = ctx.rows.roster_slots.find(
    (r) => r.period_id === ctx.period.id && r.team_id === team.id && r.slot === slot
  );
  const existing = ctx.rows.stat_lines.find(
    (s) => s.period_id === ctx.period.id && s.team_id === team.id && s.slot === slot
  );

  const payload = {
    period_id: ctx.period.id,
    team_id: team.id,
    slot,
    player_id: slotRow?.player_id ?? null,
    ...fields,
    updated_at: new Date().toISOString(),
  };

  if (existing) {
    // Compare-and-swap: zero rows updated means someone else moved first.
    const { data, error } = await db
      .from("stat_lines")
      .update({ ...payload, version: existing.version + 1 })
      .eq("id", existing.id)
      .eq("version", existing.version)
      .select();
    if (error) return fail(500, error.message);
    if (!data || data.length === 0) {
      const fresh = await freshView(db, leagueId, ctx);
      return fail(409, "Someone else just updated the league - reloaded.", {
        reason: "stale",
        key: vkey.statLine(teamId, slot),
        view: fresh,
      });
    }
  } else {
    const { error } = await db.from("stat_lines").insert({ ...payload, version: 1 });
    if (error) return fail(500, error.message);
  }
  return null;
}

/* A COMMISSIONER MAY STILL SET ANOTHER TEAM'S LINEUP AND SCHEME - IN THE OPEN (OQ-41 step
 * #9, Scott 2026-12-11). Scott kept Manage Rosters for a commissioner helping a manager
 * who cannot get in ("if for whatever reason ... they are having connectivity issues"),
 * against the risk of a bad one. So every change a commissioner makes to a team that is
 * not his own puts a line in the league's activity log, which every manager reads. A
 * scheme's line says only that one was submitted - its contents stay secret until it
 * resolves, the commissioner's included. A site admin does the same from Tools
 * (adminManageRoster) and is logged as "a Week to Week admin". */
async function noteRosterHelp(db, ctx, team, out, kind) {
  const { note, ...res } = out;
  const s = ctx.session;
  if (res.status !== 200 || !s || s.role !== "commissioner" || s.teamId === team.id) return res;
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    period_id: ctx.period?.id ?? null,
    type: "lineup",
    text: kind === "scheme"
      ? "The commissioner submitted " + team.name + "'s scheme."
      : "The commissioner changed " + team.name + "'s lineup: " + note + ".",
  });
  return good({ view: await freshView(db, ctx.rows.leagues[0].id, ctx) });
}

const nameOfRow = (ctx, row) => ctx.rows.players.find((p) => p.id === row?.player_id)?.name ?? "nobody";

export async function swapLineupSlot(db, { leagueId, token, teamId, slot, benchIndex, expect }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const team = teamRow(ctx.rows, teamId);
  if (!team) return fail(404, "Unknown team.");
  if (!canActForTeam(ctx.session, team.id)) {
    return fail(AUTH_ERRORS.notYourTeam.status, AUTH_ERRORS.notYourTeam.error);
  }
  return noteRosterHelp(db, ctx, team, await swapLineupWith(db, leagueId, ctx, team, { teamId, slot, benchIndex, expect }), "lineup");
}

/* The swap once the caller may act for the team - a manager, his commissioner, or a site
 * admin. Returns the response plus `note`, the move in words for the activity log. */
async function swapLineupWith(db, leagueId, ctx, team, { teamId, slot, benchIndex, expect }) {
  const bad = guard(ctx, "swapLineupSlot", expect, [
    vkey.starterSlot(teamId, slot),
    vkey.benchSlot(teamId, benchIndex),
  ]);
  if (bad) return bad;

  const starter = ctx.rows.roster_slots.find(
    (r) => r.period_id === ctx.period.id && r.team_id === team.id && r.area === "starter" && r.slot === slot
  );
  const bench = ctx.rows.roster_slots.find(
    (r) => r.period_id === ctx.period.id && r.team_id === team.id && r.area === "bench" && r.bench_index === benchIndex
  );
  if (!starter || !bench) return fail(404, "That roster slot doesn't exist.");
  if (starter.locked || bench.locked) return fail(409, "That player is locked.", { reason: "locked" });

  /* The league's lineup-lock policy, enforced HERE rather than only on screen. The
   * browser greys the row out from the same kickoff times, but a client that ignores
   * the UI must not be able to move a player whose game has started - that is the whole
   * point of a lock. Manual locks are checked above; this is the clock.
   *
   * Both ends of the swap are checked. Under `gametime` the bench player matters as
   * much as the starter: benching a receiver whose game is over to promote one who has
   * not played is exactly the move the lock exists to prevent. */
  const clockLock = kickoffLock(ctx);
  const refusal = clockLock(starter.player_id) || clockLock(bench.player_id);
  if (refusal) return fail(409, refusal, { reason: "locked", view: viewFor(ctx) });

  /* Each player must fit the slot he lands in: the bench player in the starter's slot,
   * and the starter back into the bench, which takes anyone. Until OQ-33 only the screen
   * checked this, so a hand-made request could start a QB in the FLEX. */
  const incoming = ctx.rows.players.find((p) => p.id === bench.player_id);
  if (incoming && !slotAcceptsPosition(slot, incoming.position)) {
    return fail(400, incoming.name + " is a " + incoming.position + " and can't play " + slot + ".");
  }

  const a = await db
    .from("roster_slots")
    .update({ player_id: bench.player_id, version: starter.version + 1 })
    .eq("id", starter.id)
    .eq("version", starter.version)
    .select();
  if (a.error) return fail(500, a.error.message);
  if (!a.data?.length) {
    return fail(409, "Someone else just updated the league - reloaded.", {
      reason: "stale",
      view: await freshView(db, leagueId, ctx),
    });
  }
  const b = await db
    .from("roster_slots")
    .update({ player_id: starter.player_id, version: bench.version + 1 })
    .eq("id", bench.id)
    .eq("version", bench.version)
    .select();
  if (b.error || !b.data?.length) {
    // Put the first half back rather than leaving a duplicated player.
    await db.from("roster_slots").update({ player_id: starter.player_id, version: starter.version + 2 }).eq("id", starter.id);
    return fail(409, "Someone else just updated the league - reloaded.", {
      reason: "stale",
      view: await freshView(db, leagueId, ctx),
    });
  }
  return {
    ...good({ view: await freshView(db, leagueId, ctx) }),
    note: nameOfRow(ctx, bench) + " into " + slot + ", " + nameOfRow(ctx, starter) + " to the bench",
  };
}

/* Two starters trading places, or the three-way TE-to-FLEX move (OQ-34, Scott
 * 2026-10-30; the rules are in src/engine/lineupMoves.js). The starter in `fromSlot`
 * goes to `toSlot`. With `benchIndex` null whoever held `toSlot` comes back to
 * `fromSlot`; with a bench index, that bench player takes `fromSlot` and the displaced
 * starter goes to the bench.
 *
 * Every check swapLineupSlot makes, on every player who moves, plus one more: a STAT
 * LINE IS FILED UNDER ITS SLOT, not its player, so two starters trading places after
 * their lines are in would each score the other's week. The lock normally makes that
 * impossible - a player with stats has played - but a week with no kickoff times read
 * locks nobody on the clock, so it is refused here rather than trusted. */
export async function swapStarterSlots(db, { leagueId, token, teamId, fromSlot, toSlot, benchIndex = null, expect }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const team = teamRow(ctx.rows, teamId);
  if (!team) return fail(404, "Unknown team.");
  if (!canActForTeam(ctx.session, team.id)) {
    return fail(AUTH_ERRORS.notYourTeam.status, AUTH_ERRORS.notYourTeam.error);
  }
  return noteRosterHelp(db, ctx, team, await swapStartersWith(db, leagueId, ctx, team, { teamId, fromSlot, toSlot, benchIndex, expect }), "lineup");
}

async function swapStartersWith(db, leagueId, ctx, team, { teamId, fromSlot, toSlot, benchIndex = null, expect }) {
  if (fromSlot === toSlot) return fail(400, "Pick a different slot.");
  const keys = [vkey.starterSlot(teamId, fromSlot), vkey.starterSlot(teamId, toSlot)];
  if (benchIndex != null) keys.push(vkey.benchSlot(teamId, benchIndex));
  const bad = guard(ctx, "swapStarterSlots", expect, keys);
  if (bad) return bad;

  const mine = ctx.rows.roster_slots.filter((r) => r.period_id === ctx.period.id && r.team_id === team.id);
  const from = mine.find((r) => r.area === "starter" && r.slot === fromSlot);
  const to = mine.find((r) => r.area === "starter" && r.slot === toSlot);
  const bench = benchIndex == null ? null : mine.find((r) => r.area === "bench" && r.bench_index === benchIndex);
  if (!from || !to || (benchIndex != null && !bench)) return fail(404, "That roster slot doesn't exist.");
  const moving = [from, to, bench].filter(Boolean);
  if (moving.some((r) => r.locked)) return fail(409, "That player is locked.", { reason: "locked" });

  const clockLock = kickoffLock(ctx);
  const refusal = moving.map((r) => clockLock(r.player_id)).find(Boolean);
  if (refusal) return fail(409, refusal, { reason: "locked", view: viewFor(ctx) });

  const hasLine = ctx.rows.stat_lines.some(
    (s) => s.period_id === ctx.period.id && s.team_id === team.id && (s.slot === fromSlot || s.slot === toSlot)
  );
  if (hasLine) {
    return fail(409, "Stats are already in for one of those slots, so those two can't trade places this week.", {
      reason: "locked",
    });
  }

  /* Each player must fit where he lands. The bench takes anyone. */
  const player = (r) => ctx.rows.players.find((p) => p.id === r.player_id) ?? null;
  const fits = (r, slot) => {
    const p = player(r);
    return !p || slotAcceptsPosition(slot, p.position) ? null : p.name + " is a " + p.position + " and can't play " + slot + ".";
  };
  const misfit = fits(from, toSlot) || fits(bench ?? to, fromSlot);
  if (misfit) return fail(400, misfit);

  /* Two or three compare-and-swap writes. If one finds its row moved underneath it, the
   * ones already made are put back rather than leaving a player on the roster twice. */
  const plan = bench
    ? [[to, from.player_id], [from, bench.player_id], [bench, to.player_id]]
    : [[to, from.player_id], [from, to.player_id]];
  const done = [];
  for (const [row, playerId] of plan) {
    const w = await db
      .from("roster_slots")
      .update({ player_id: playerId, version: row.version + 1 })
      .eq("id", row.id)
      .eq("version", row.version)
      .select();
    if (w.error || !w.data?.length) {
      for (const prev of done) {
        await db.from("roster_slots").update({ player_id: prev.player_id, version: prev.version + 2 }).eq("id", prev.id);
      }
      if (w.error) return fail(500, w.error.message);
      return fail(409, "Someone else just updated the league - reloaded.", {
        reason: "stale",
        view: await freshView(db, leagueId, ctx),
      });
    }
    done.push(row);
  }
  return {
    ...good({ view: await freshView(db, leagueId, ctx) }),
    note: bench
      ? nameOfRow(ctx, from) + " to " + toSlot + ", " + nameOfRow(ctx, bench) + " into " + fromSlot + ", " + nameOfRow(ctx, to) + " to the bench"
      : nameOfRow(ctx, from) + " to " + toSlot + ", " + nameOfRow(ctx, to) + " to " + fromSlot,
  };
}

export async function submitScheme(db, { leagueId, token, teamId, scheme, expect }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const team = teamRow(ctx.rows, teamId);
  if (!team) return fail(404, "Unknown team.");
  if (!canActForTeam(ctx.session, team.id)) {
    return fail(AUTH_ERRORS.notYourTeam.status, AUTH_ERRORS.notYourTeam.error);
  }
  return noteRosterHelp(db, ctx, team, await submitSchemeWith(db, leagueId, ctx, team, { teamId, scheme, expect }), "scheme");
}

async function submitSchemeWith(db, leagueId, ctx, team, { teamId, scheme, expect }) {
  if (!scheme || typeof scheme !== "object") return fail(400, "Which scheme?");
  const bad = guard(ctx, "submitScheme", expect, [vkey.scheme(teamId)]);
  if (bad) return bad;
  if (ctx.period.roster_locked) return fail(409, "Schemes are locked.", { reason: "locked" });
  /* At a table, only the players dealt into this hand have a scheme to play. A season is
   * not asked - its scheme rules are exactly what they were. */
  if (isTable(ctx.view) && !periodTeamIds(ctx.view).includes(teamId)) {
    return fail(409, "You are not playing this week.", { reason: "not-in-hand" });
  }
  /* Grab Bag - Playoffs (OQ-55): a Block and a Steal in one, checked by the engine. */
  let double = null;
  if (isNflPlayoffs(ctx.view) && !periodTeamIds(ctx.view).includes(teamId)) {
    return fail(409, "Your season is over, so there is no scheme to play.", { reason: "knocked-out" });
  }
  if (isNflPlayoffs(ctx.view) && scheme.type !== "noaction") {
    const mine = ctx.view.teams.find((t) => t.id === teamId);
    const pick = { playerId: scheme.playerId || null, stealPlayerId: scheme.stealPlayerId || null, secondPlayerId: scheme.secondPlayerId || null };
    const problem = playoffSchemeProblem(ctx.view, mine, pick);
    if (problem) return fail(400, problem);
    const unit = pickableUnits(ctx.view, mine.roster).find((u) => u.ids.includes(pick.playerId || pick.stealPlayerId));
    const idOf = (id) => (id ? playerRow(ctx.rows, id)?.id ?? null : null);
    double = {
      type: "double", position: unit.position, player_id: idOf(pick.playerId),
      steal_player_id: idOf(pick.stealPlayerId), second_player_id: idOf(pick.secondPlayerId),
    };
  } else if (scheme.type === "double") return fail(400, "Unknown scheme.");

  /* OQ-B: a Block must protect one of your OWN players. The artifact's form allowed
   * nothing else but the engine never re-checked, which stops being harmless the
   * moment a request can be crafted by hand. It was "your own starters" until OQ-36
   * (Scott, 2026-11-05) made the bench stealable - from then on anyone on your roster
   * can be at risk, so anyone on your roster can be blocked. Still never a coach. */
  if (scheme.type === "block") {
    const player = playerRow(ctx.rows, scheme.playerId);
    const owned = ctx.rows.roster_slots.find(
      (r) =>
        r.period_id === ctx.period.id &&
        r.team_id === team.id &&
        r.player_id === player?.id
    );
    if (!owned) return fail(400, "You can only block a player on your own roster.");
  }

  const existing = ctx.rows.schemes.find(
    (s) => s.period_id === ctx.period.id && s.team_id === team.id && s.resolved_at == null
  );
  const payload = {
    period_id: ctx.period.id,
    team_id: team.id,
    type: scheme.type,
    position: scheme.type === "noaction" ? null : scheme.position,
    player_id: scheme.type === "noaction" ? null : (playerRow(ctx.rows, scheme.playerId)?.id ?? null),
    submitted_at: new Date().toISOString(),
    ...(double ?? {}),
  };
  if (existing) {
    const { data, error } = await db
      .from("schemes")
      .update({ ...payload, version: existing.version + 1 })
      .eq("id", existing.id)
      .eq("version", existing.version)
      .select();
    if (error) return fail(500, error.message);
    if (!data?.length) {
      return fail(409, "Someone else just updated the league - reloaded.", {
        reason: "stale",
        view: await freshView(db, leagueId, ctx),
      });
    }
  } else {
    const { error } = await db.from("schemes").insert({ ...payload, version: 1 });
    if (error) return fail(500, error.message);
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Rename a team.
 *
 * A manager's OWN team, or any team in the league when the commissioner asks - the same
 * `canActForTeam` question the lineup and the scheme ask, so one route serves both the
 * button on My Team and the field on Manage Teams.
 *
 * IT NEEDED A ROUTE AT ALL because both of those buttons used to go through
 * `ops.mutate`, which sends the whole league blob to `replaceLeague`. That is
 * commissioner-only on purpose - the blob can rewrite the pool, the scoring and every
 * team - so a MANAGER renaming his own team was refused every single time, and the
 * refusal was then dropped by the client rather than shown: the editor closed, the old
 * name came back, and nothing said why. Found on 2026-09-09. The other half of that bug
 * is in src/hooks/opError.js.
 *
 * NO PHASE RULE, deliberately. There is no week in which naming your own team is
 * illegal, and a name cannot move a point - it is not roster state, so a rename
 * mid-week takes nothing with it.
 *
 * NO VERSION KEY either, for the same reason a coach's name has none (see setCoach):
 * last writer wins on a label, and two people renaming one team in the same second is
 * not a race worth a column.
 */
export async function renameTeam(db, { leagueId, token, teamId, name }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const team = teamRow(ctx.rows, teamId);
  if (!team) return fail(404, "Unknown team.");
  if (!canActForTeam(ctx.session, team.id)) {
    return fail(AUTH_ERRORS.notYourTeam.status, AUTH_ERRORS.notYourTeam.error);
  }

  const trimmed = String(name ?? "").trim();
  if (!trimmed) return fail(400, "Give your team a name.");
  if (trimmed.length > 80) return fail(400, "That team name is too long.");

  const { error } = await db
    .from("teams")
    .update({ name: trimmed, version: team.version + 1 })
    .eq("id", team.id);
  if (error) return fail(500, error.message);
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * WHICH teams have a scheme in for the current week - and nothing else about it.
 *
 * The commissioner's Weeks panel has always offered to show "N of M teams have
 * submitted", but nothing on his screen could ever learn it. `read_resolved_schemes`
 * hides an UNRESOLVED scheme from every browser read (OQ-9, and
 * tests/rls.test.js asserts it), the commissioner's included, and `schemes` is
 * deliberately absent from the Realtime publication as well. The count only ever
 * appeared as a side effect of his OWN writes - those return a server-built view,
 * which is assembled with the secret key and so sees everything - which is exactly
 * why his own submissions counted and no manager's ever did.
 *
 * So the count has to be ASKED for, by someone entitled to it. This is deliberately
 * the narrowest thing that answers the question: a list of team ids. Not the type,
 * not the position, not the player. A scheme's CONTENTS stay secret until they
 * resolve - that is the rule the game is built on, and the commissioner is not an
 * exception to it.
 */
export async function schemeStatus(db, { leagueId, token }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  if (!ctx.period) return good({ submittedTeamIds: [] });
  /* Legacy ids, not row uuids - the whole UI is written against legacy ids. */
  const submittedTeamIds = ctx.rows.schemes
    .filter((s) => s.period_id === ctx.period.id && s.resolved_at == null)
    .map((s) => ctx.rows.teams.find((t) => t.id === s.team_id)?.legacy_id)
    .filter((id) => id != null);
  return good({ submittedTeamIds });
}

/**
 * YOUR OWN scheme for the week, and nobody else's.
 *
 * Found by Scott on 2026-12-16: a manager picked a scheme, the ticket at the top of the
 * screen showed it, and after leaving and coming back the screen said "Pick your
 * scheme" - while the commissioner's panel showed the team had submitted. The scheme
 * was saved all along. `read_resolved_schemes` hides every UNRESOLVED scheme from every
 * browser read (OQ-9), the owner's included, so a page load could never see it; the
 * ticket only ever appeared because a write hands back a server-built view.
 *
 * So, like schemeStatus, it is ASKED for. The caller's own team only, never a team id
 * from the request - a manager cannot name someone else's team here. The rows come back
 * in the shape the browser's own schemes read returns, plus `version` and
 * `submitted_at`, so hydrate takes them exactly as if RLS had let them through. A
 * commissioner with no team, or a site admin looking in, gets nothing.
 *
 * Deliberately light - two small reads, not the whole league - because the client asks
 * on every load, including each Realtime refresh.
 */
export async function myScheme(db, { leagueId, token }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return fail(AUTH_ERRORS.noSession.status, AUTH_ERRORS.noSession.error);
  if (!session.teamId) return good({ schemes: [] });
  const { data, error } = await db
    .from("schemes")
    /* The whole row: it is the caller's own, and naming the playoffs columns here would
     * fail on a database that has not had their migration yet. */
    .select("*")
    .eq("team_id", session.teamId)
    .is("resolved_at", null)
    .order("id");
  if (error) return fail(500, error.message);
  return good({ schemes: data ?? [] });
}

/* The roster lock and the manual player lock are the site admins' since 2026-12-11
 * (OQ-41, step #8b): adminSetRosterLock and adminSetPlayerLock, below adminStatLine.
 * Processing schemes locks the rosters by itself, and each player locks at his own
 * kickoff, so neither is pressed in an ordinary week. */

/* ----------------- coarse: lifecycle, commissioner only ------------------ */

/**
 * A lifecycle step, with no opinion about who asked for it.
 *
 * Split out of `commissionerLifecycle` so the SCHEDULED cycle (issue #52) runs the same
 * code rather than a second implementation of it - the same reason `runStatsPull` was
 * split out of `pullStats`, and the same reason `src/engine/` is shared with the
 * server. Two implementations of "deal a week" would be a very quiet way to hand out
 * different rosters on a Tuesday morning than on a Tuesday afternoon.
 *
 * THE AUTHORIZATION AND THE PHASE GUARDS STAY WITH THE CALLERS, because they genuinely
 * differ. The button answers to a commissioner's session and returns 409s he reads on
 * screen; the scheduler answers to a cron and treats the same conditions as reasons to
 * skip a league quietly (server/autoCycle.js). What must NOT differ is what gets
 * written, which is everything below.
 */
/**
 * The phase rule, asked again INSIDE the shared step - whoever called it.
 *
 * 2026-11-24: a season league's Week 12 was finalized before it had been dealt. The
 * clock checked that Week 11 was ready, spent a while downloading results and pulling
 * stats, re-read the league - by which time something else had already finalized Week
 * 11 - and then finalized whatever week was current: an undealt Week 12, scored as all
 * zeros with the tiebreakers naming a winner. Then it dealt Week 13. The engine's
 * finalize has no phase rule of its own and the claim in runLifecycle only stops two
 * writers at once, so nothing caught it. The commissioner's buttons check the phase in
 * `guard`; this makes the step itself refuse, so no caller can forget.
 */
function wrongPhase(ctx, opName) {
  const allowed = PHASE_RULES[opName];
  const phase = ctx.period?.phase ?? ctx.view?.currentPeriod?.phase ?? null;
  if (!allowed || allowed.includes(phase)) return null;
  return "This week has moved on (it is now '" + phase + "'), so that step did not run.";
}

async function runLifecycle(db, leagueId, ctx, apply) {
  const outcome = await apply(ctx);
  if (outcome.error) return fail(400, outcome.error, { reason: "invalid", view: viewFor(ctx) });

  /* CLAIM THE WEEK BEFORE WRITING IT. Every caller checked the phase on a read it made
   * moments ago, and persistBlob writes unconditionally - so two runs that read the same
   * 'pre-deal' week both dealt it, and the second saved over the first. That happened on
   * 2026-11-10: a table's Week 3 was dealt twice by overlapping hourly runs, the managers
   * were emailed the first deal (the outbox sends once per person per week), and the game
   * kept the second. The tell was the second run's pool refresh hitting
   * players_league_gsis_uniq on the players the first had just added.
   *
   * One conditional update is the lock: it moves the period's version on only if nobody
   * has moved it since our read. Whoever claims first writes; anybody else is told the
   * week has moved on and writes nothing - no rosters, no standings, no email. Deal,
   * process schemes and finalize all come through here, so a double finalize is closed
   * by the same line. */
  let previous = ctx.rows;
  if (ctx.period) {
    const claimed = ctx.period.version + 1;
    const { data: won, error: claimError } = await db
      .from("periods")
      .update({ version: claimed })
      .eq("id", ctx.period.id)
      .eq("version", ctx.period.version)
      .eq("phase", ctx.period.phase)
      .select("id");
    if (claimError) return fail(500, claimError.message);
    if (!won?.length) {
      return fail(409, "This week has moved on - someone else just changed it. Your change wasn't saved.", {
        reason: "stale",
        key: "period",
        view: await freshView(db, leagueId, ctx),
      });
    }
    /* persistBlob carries versions forward from `previous`, so it must start from the
     * version we just claimed - otherwise a write that leaves the period row unchanged
     * would set its version back. */
    previous = {
      ...ctx.rows,
      periods: ctx.rows.periods.map((p) => (p.id === ctx.period.id ? { ...p, version: claimed } : p)),
    };
  }

  await persistBlob(db, previous, outcome.blob, {
    leagueKey: ctx.rows.leagues[0].name === "Pigskin Poker (Demo League)" ? "demo" : leagueId,
    year: ctx.rows.seasons[0].year,
  });
  if (outcome.afterPersist) await outcome.afterPersist(db, leagueId);

  const rows = await fetchLeagueRows(db, leagueId);
  const view = hydrate(rows);

  /* Issue #57. THE EMAIL IS SENT FROM HERE, which is the whole point of this function
   * existing: it is the one path both the commissioner's button and the scheduled cycle
   * take, so the clock cannot tell a league something the button would not, and neither
   * of them holds a second copy of the wording.
   *
   * AFTER THE WRITE, DELIBERATELY, AND NEVER ALLOWED TO UNDO IT. By this line the week
   * has happened: rosters are dealt, standings have moved, and the commissioner is
   * waiting on a response. `notifyLeague` swallows everything - an outage, a rate limit,
   * a league with no addresses - into a row the hourly drain retries and a line in the
   * log. A deal that 500s because a mail provider is having a bad morning would be a
   * far worse bug than a late email. */
  if (outcome.notify) {
    const told = await notifyLeague(db, { rows, view, kind: outcome.notify, aboutPeriodId: outcome.notifyAbout });
    if (told.status !== "skipped") console.log("[notify]", outcome.notify, "-", told.status, told.why);
  }

  /* The email above is written from the whole view; the caller gets only what they may see. */
  return good({ view: ctx.session ? hydrate(seenBy(rows, ctx.session)) : view });
}

/**
 * What the deal says about the refresh that ran before it.
 *
 * Always says something. A pool that changes with nobody pressing refresh must not
 * change invisibly, and "nothing changed" is itself worth reading on a Thursday - it
 * means the depth charts agree with the pool, not that the refresh failed to run.
 */
function poolRefreshNote(refresh) {
  if (!refresh) return "";
  if (!refresh.ok) {
    return " Pool NOT refreshed - " + refresh.why + " Dealt from the existing pool.";
  }
  const r = refresh.report;
  const added = r.added?.length ?? 0;
  const renamed = r.renamed?.length ?? 0;
  const sidelined = r.sidelined?.length ?? 0;
  const parts = [];
  if (added) parts.push(added + " added");
  if (r.retired) parts.push(r.retired + " retired");
  if (renamed) parts.push(renamed + " renamed");
  if (sidelined) parts.push(sidelined + " hurt, replaced by the next man up");
  return parts.length
    ? " Pool refreshed first: " + parts.join(", ") + "."
    : " Pool refreshed first - no changes.";
}

/* THE COMMISSIONER'S DEAL BUTTON IS GONE (OQ-41, Scott 2026-12-10: "no commish needs
 * these buttons since it is all automatic"). A week is dealt by the clock (dealIfDue)
 * or by a site admin from the console's Tools tab (adminStep), and both refresh the pool
 * first, for the reason Scott gave on 2026-09-06: "when a deal is dealt, i want the
 * rosters to be live each time." A feed outage is noted and the deal goes ahead; any
 * other failure stops it - see adminStep. */

/**
 * The deal itself, shared by the admin's button and by the clock (issue #52).
 *
 * `by` is the only thing that differs between the two, and it changes one word in the
 * activity log. THAT WORD MATTERS: a roster that appeared overnight with nobody
 * pressing anything must say so, in the one place the league reads its own history.
 * The same promise `poolRefreshNote` makes about a pool that changed by itself.
 *
 * @param {"commissioner"|"the schedule"} by
 */
function applyDeal({ poolRefresh, feed, by = "commissioner", now = null }) {
  return async (ctx) => {
    const wrong = wrongPhase(ctx, "dealPeriod");
    if (wrong) return { error: wrong };
    const v = ctx.view;
    const teamIds = periodTeamIds(v);
    /* OQ-39. Who the line fills into open seats - already counted in teamIds, and seated
     * for good once this deal is written, so they are regulars from here on. */
    const fromLine = isTable(v) ? autoSeatIds(v) : [];
    const tableProblem = tableDealProblem(v);
    if (tableProblem) return { error: tableProblem };
    if (teamIds.length === 0) return { error: "Add at least one team before dealing rosters." };
    const nflPlayoffs = isNflPlayoffs(v);
    if (nflPlayoffs && isSeasonOpening(v) && teamIds.length < PLAYOFFS_MIN_TEAMS) {
      return { error: "A playoffs league needs at least " + PLAYOFFS_MIN_TEAMS + " teams." };
    }

    /* THE SCHEDULE IS READ BEFORE THE DEAL, NOT AFTER (OQ-25, 2026-09-08). It used to be
     * read only in `afterPersist` below, which was fine when nothing about the deal
     * depended on it - the times were for the lineup lock, and the lock does not start
     * mattering until Thursday. Now a player whose NFL team has no game is not dealt, and a
     * week's own kickoffs are the only thing that knows who those players are. Left where
     * it was, the rule would have read LAST week's schedule and quietly never fired on the
     * first deal of a new week, which is every deal.
     *
     * BEST EFFORT, EXACTLY AS BEFORE. A schedule that is slow, unpublished or unreadable
     * leaves `_meta.kickoffs` as it was and the deal goes ahead dealing everybody, which is
     * the behaviour that shipped before this rule. A deal that refused forty players
     * because a CSV timed out would be far worse than the problem it solves - see the
     * "two ways to know nothing" note in src/engine/availability.js. */
    const schedule = await fetchKickoffsFor(ctx.period, ctx.rows.seasons[0]?.year, feed);
    const dealView = schedule.ok
      ? { ...v, _meta: { ...(v._meta || {}), kickoffs: schedule.kickoffs } }
      : v;

    // Minted HERE, server-side, and stored on the period: the deal can be replayed and
    // audited, and a client cannot re-roll one it did not like (P5).
    const seed = newSeed();
    const result = dealRosters(dealView, teamIds, seededRng(seedFromString(seed)));
    if (result.error) return { error: result.error };

    const blob = JSON.parse(JSON.stringify(v));
    Object.entries(result.rosters).forEach(([teamId, roster]) => {
      const t = blob.teams.find((x) => x.id === teamId);
      if (t) t.roster = roster;
    });
    blob.currentPeriod.phase = "dealt";
    /* A scoring change saved while last week was played starts HERE (OQ-41 step #10,
     * "from the next week dealt"). Cleared in afterPersist below. */
    const scoringNext = ctx.rows.seasons[0]?.scoring_next ?? null;
    if (scoringNext) {
      blob.scoringConfig = scoringNext;
      blob.activityLog.push({
        id: "act_scoring_" + blob.currentPeriod.type + blob.currentPeriod.number,
        period: { ...blob.currentPeriod },
        periodLabel: periodTitle(blob),
        ts: new Date().toISOString(),
        type: "rules",
        text: "The commissioner's new scoring starts with this week.",
      });
    }
    /* A table's hand is fixed at the deal: the snapshot decompose writes as the period's
     * participants, so nothing about the lobby afterwards can change who is in it. */
    if (isTable(v)) blob._meta = { ...(blob._meta || {}), seatedTeamIds: teamIds };
    /* The same for a playoffs league: whoever is dealt the first round is who is in it. */
    if (nflPlayoffs) blob.playoffConfig.activeTeamIds = teamIds;
    blob.schemes = {};
    blob.statsEntry = {};
    blob.lockedPlayerIds = {};
    blob.rosterLocked = false;
    /* periodTitle: a Weekly table names the NFL week (2026-12-01); a season is unchanged. */
    const label = periodTitle(blob);
    blob.activityLog.push({
      id: "act_deal_" + blob.currentPeriod.type + blob.currentPeriod.number,
      period: { ...blob.currentPeriod },
      periodLabel: label,
      ts: new Date().toISOString(),
      type: "deal",
      text:
        "Rosters dealt" + (by === "commissioner" ? "" : by === BY_ADMIN ? " by a Week to Week admin" : " automatically") + " for " + label +
        " (" + teamIds.length + " team" + (teamIds.length === 1 ? "" : "s") +
        (fromLine.length ? ", " + fromLine.length + " from the line" : "") + ")." +
        poolRefreshNote(poolRefresh),
    });

    return {
      blob,
      /* Issue #57. The week's roster is the one thing every manager has to act on, so
       * this is the message that matters most - and it carries last week's result with
       * it rather than arriving a second after a separate recap. Whether anybody
       * receives it is the league's switch and each member's own, both checked in
       * server/notify.js. */
      notify: "week_dealt",
      afterPersist: async (client) => {
        if (scoringNext) {
          await client.from("seasons").update({ scoring_next: null }).eq("id", ctx.rows.seasons[0].id);
        }
        if (fromLine.length) {
          await client.from("teams")
            .update({ seat: SEAT.SEATED, ...OFF_THE_LINE })
            .eq("league_id", ctx.rows.leagues[0].id)
            .in("legacy_id", fromLine);
        }
        await client
          .from("periods")
          /* `dealt_at` IS READ BACK AS A DEADLINE, not just recorded: every "has this
           * week's deadline passed" question in server/autoCycle.js compares against
           * it. So when the clock deals, it stamps its OWN now rather than the wall
           * clock - the same reason `rng` is injected into the engine. In production
           * the two are the same instant; in a test with a frozen clock they are not,
           * and a week dealt "now" must not immediately look overdue. */
          .update({
            deal_seed: seed, dealt_at: new Date(now ?? Date.now()).toISOString(),
            ...(nflPlayoffs ? { playoff_deal: result.deal } : {}),
          })
          .eq("id", ctx.period.id);
        /* Store the week's kickoff times, because dealing is when the week starts and the
         * lock needs a clock from that moment on. These are the SAME times the deal just
         * dealt against, kept from the fetch above rather than fetched a second time - so
         * the schedule a roster was built from and the schedule its lock fires on cannot
         * be two different readings of a flexed game. Best effort by design: a file that
         * was slow or not yet published leaves the period's existing times alone, and the
         * league locks nothing until the commissioner refreshes them. */
        if (schedule.ok) {
          await client
            .from("periods")
            .update({ kickoffs: schedule.kickoffs, kickoffs_read_at: new Date().toISOString() })
            .eq("id", ctx.period.id);
        }
      },
    };
  };
}

/* No commissioner's Process Schemes button since 2026-12-10 (OQ-41): the clock runs it at
 * the deadline, and a site admin can press it from the console's Tools tab (adminStep). */

/**
 * Scheme resolution, shared by the admin's button and by the clock (issue #52).
 *
 * Note what this does beyond resolving schemes: it sets `rosterLocked = true`, matching
 * the artifact (legacy line 2305). So automating the Thursday step also OPENS THE STATS
 * WINDOW in the ordinary case, and a league with `auto_pull_stats` on becomes eligible
 * for its scheduled pull without anyone pressing Lock Rosters. That is most of what
 * OQ-12 was asking about, arriving from a different direction; OQ-12 itself - whether
 * the LINEUP lock alone should be enough - stays open and unbuilt.
 *
 * A team with no scheme on file is skipped by the engine rather than erroring, which is
 * the whole reason 3am Thursday becomes a real deadline. See the header of
 * server/autoCycle.js.
 */
function applyProcessSchemes({ by = "commissioner" } = {}) {
  return async (ctx) => {
    const wrong = wrongPhase(ctx, "processSchemes");
    if (wrong) return { error: wrong };
    const seed = newSeed();
    const blob = engineProcessSchemes(ctx.view, seededRng(seedFromString(seed)));
    blob.currentPeriod.phase = "schemes-processed";
    /* OQ-31. The one moment both rosters exist: what each scheme did, for the weekly
     * recap. Never allowed to stop the schemes running. See src/recap/moves.js. */
    let moves = null;
    try {
      moves = schemeMoves(ctx.view, blob);
    } catch (e) {
      console.log("[recap] scheme moves not recorded -", e && e.message);
    }
    blob.rosterLocked = true;
    if (by !== "commissioner") {
      const label = periodTitle(blob);
      blob.activityLog.push({
        id: "act_autoschemes_" + blob.currentPeriod.type + blob.currentPeriod.number,
        period: { ...blob.currentPeriod },
        periodLabel: label,
        ts: new Date().toISOString(),
        type: "auto",
        text: by === BY_ADMIN
          ? "Schemes for " + label + " were processed by a Week to Week admin. Rosters are now locked."
          : "Schemes for " + label + " were processed automatically at the " +
            deadlineWords(schemeDeadlineOfPeriod(ctx.rows.leagues[0], ctx.period)) +
            " deadline. Rosters are now locked.",
      });
    }
    return {
      blob,
      /* Issue #57. Sent whether the commissioner pressed the button or the 3am clock
       * did, because the thing worth knowing is the same either way: the schemes have
       * run, your roster may have changed hands, and your lineup is now yours to set. */
      notify: "schemes_processed",
      afterPersist: async (client) => {
        await client.from("periods").update({ scheme_seed: seed }).eq("id", ctx.period.id);
        /* Its own write, so a database without the column yet costs the recap's scheme
         * jokes and nothing else - never the seed above. */
        if (moves) {
          const saved = await client.from("periods").update({ scheme_moves: moves }).eq("id", ctx.period.id);
          if (saved && saved.error) console.log("[recap] scheme moves not saved -", saved.error.message);
        }
        // Schemes are retained, not deleted (OQ-9): mark them resolved so the RLS
        // gate opens and the history becomes queryable.
        await client
          .from("schemes")
          .update({ resolved_at: new Date().toISOString(), outcome: "applied" })
          .eq("period_id", ctx.period.id)
          .is("resolved_at", null);
      },
    };
  };
}

/* No commissioner's Finalize since 2026-12-11 (OQ-41, step #8b): the clock finalizes on
 * Tuesday morning once every game is final, and a site admin can press it from Tools. */

/**
 * Finalize, shared by the button and by the clock (issue #52).
 *
 * THE ONE STEP WITH NO UNDO. It writes `cumulative` - "standings are updated" - and it
 * is legal from `schemes-processed` as well as from `stats`, which means it will score
 * a week of blank stat boxes as a week of zeros for everybody without complaining. The
 * guard against an unattended one doing that is entirely in `advanceEligibility`
 * (server/autoCycle.js), which refuses until every game of the mapped NFL week is
 * final. Nothing here is allowed to assume the caller checked.
 */
function applyFinalize({ feed, by = "commissioner" } = {}) {
  return async (ctx) => {
    const wrong = wrongPhase(ctx, "finalizePeriod");
    if (wrong) return { error: wrong };
    const result = finalizeCurrentPeriod(ctx.view);
    if (result.error) return { error: result.error };
    if (by !== "commissioner") {
      const done = ctx.view.currentPeriod;
      const label = periodTitle(ctx.view, done);
      result.state.activityLog.push({
        id: "act_autofinal_" + done.type + done.number,
        period: { ...done },
        periodLabel: label,
        ts: new Date().toISOString(),
        type: "auto",
        /* "Scored", never "final": a regular week takes stat corrections until Thursday
         * 3am, and Scott does not want it called final before then (OQ-45). */
        text: by === BY_ADMIN
          ? label + " was scored by a Week to Week admin."
          : label + " was scored automatically - every game of " +
            (isNflPlayoffs(ctx.view) ? "the round" : "NFL week " + ctx.period.nfl_week) + " is over.",
      });
    }
    const recaps = weekRecaps(ctx, result.state);
    return {
      /* OQ-55: how your round finished. A season's result rides with the next deal. */
      notify: isNflPlayoffs(ctx.view) ? "round_result" : null,
      notifyAbout: ctx.period.id,
      blob: result.state,
      afterPersist: async (client) => {
        const finalizedAt = new Date().toISOString();
        await client
          .from("periods")
          .update({ phase: "finalized", finalized_at: finalizedAt })
          .eq("id", ctx.period.id);
        /* OQ-45: a scored week keeps taking stat corrections until the first Thursday
         * 3am - and since 2026-12-14 a playoff round does too, which is how a round
         * settles (OQ-46). Its own write, so a database without the column yet still
         * finalizes. */
        if (ctx.period.type === "week" || ctx.period.type === "playoff") {
          const closes = correctionsCloseAt(finalizedAt, zoneOf(ctx.rows.leagues[0]));
          const stamped = await client.from("periods").update({ corrections_close_at: closes }).eq("id", ctx.period.id);
          if (stamped && stamped.error) console.log("[corrections] close time not saved -", stamped.error.message);
        }
        if (recaps) await saveWeekRecaps(client, ctx, recaps);
        await dropRemovedMembers(client, ctx);
        // Finalize advances to the next week, so a brand new period row now exists.
        await mapNewPeriod(client, ctx.rows.seasons[0].id, result.state.currentPeriod, {
          season: ctx.rows.seasons[0].year,
          feed,
        });
      },
    };
  };
}

/**
 * The weekly recap for every team, written as the week is finalized. OQ-31.
 *
 * NEVER ALLOWED TO STOP A FINALIZE, the same rule the email follows in runLifecycle: the
 * standings are the thing that matters, and a recap that cannot be written is a recap
 * nobody sees rather than a week that will not end. Pure up to here - the words are
 * decided before anything is written - and null when this week gets none (a playoff
 * round, a table's hand) or something went wrong.
 */
function weekRecaps(ctx, after) {
  try {
    if (!recapsApply(ctx.view) || !ctx.period) return null;
    const season = ctx.rows.seasons[0];
    return writeWeekRecaps({
      before: ctx.view,
      after,
      moves: Array.isArray(ctx.period.scheme_moves) ? ctx.period.scheme_moves : null,
      deckSeed: season.id,
      deckSaved: season.recap_deck || null,
    });
  } catch (e) {
    console.log("[recap] not written -", e && e.message);
    return null;
  }
}

/* One row per team, keyed on the database's ids rather than the view's, then the deck
 * so next week does not repeat a line. Errors are logged and swallowed: a database
 * without the table yet simply has no recaps. */
async function saveWeekRecaps(client, ctx, { recaps, deck }, periodId = ctx.period.id) {
  try {
    const uuidOf = new Map(ctx.rows.teams.map((t) => [t.legacy_id, t.id]));
    const leagueId = ctx.rows.leagues[0].id;
    const rows = Object.entries(recaps)
      .map(([teamId, recap]) => ({ period_id: periodId, team_id: uuidOf.get(teamId), league_id: leagueId, recap }))
      .filter((r) => r.team_id);
    if (!rows.length) return;
    const saved = await client.from("weekly_recaps").upsert(rows, { onConflict: "period_id,team_id" });
    if (saved && saved.error) {
      console.log("[recap] not saved -", saved.error.message);
      return;
    }
    const kept = await client.from("seasons").update({ recap_deck: deck }).eq("id", ctx.rows.seasons[0].id);
    if (kept && kept.error) console.log("[recap] deck not saved -", kept.error.message);
  } catch (e) {
    console.log("[recap] not saved -", e && e.message);
  }
}

/* A playoff round a stat correction re-scored has its write-ups written again, so none of
 * them says "through" to a team that no longer is (OQ-55). Same lines where nothing moved. */
async function rewriteRoundRecaps(db, leagueId, period) {
  try {
    const rows = await fetchLeagueRows(db, leagueId);
    const view = hydrate(rows);
    const before = finishedRound(view, period.number);
    if (!before) return;
    const season = rows.seasons[0];
    const again = writeWeekRecaps({ before, after: view, moves: period.scheme_moves, deckSeed: season.id, deckSaved: season.recap_deck });
    await saveWeekRecaps(db, { rows }, again, period.id);
  } catch (e) {
    console.log("[recap] not rewritten -", e && e.message);
  }
}

/* startPlayoffs was here until 2026-09-07 (OQ-16).
 *
 * It was the route behind the Start Playoffs button, and both are gone. A league now
 * nominates the NFL week its playoffs begin, and `finalizePeriod` seeds the bracket when
 * that week arrives - which is what makes the automatic weekly cycle safe. Leaving the
 * route in place would have left a way to start a bracket out of band, in a season whose
 * rosters the clock is already dealing.
 *
 * The bracket is still seeded by exactly the same engine code; `finalizeCurrentPeriod`
 * calls `seedPlayoffBracket` directly, and `mapNewPeriod` below still maps playoff round
 * 1 onto an NFL week the same way it always did - see the note in `finalizePeriod`.
 *
 * The settings themselves are written as an ordinary league blob update, like the scoring
 * config: they are a rule the commissioner sets, not a lifecycle step. */

/**
 * Correct which NFL week this period plays.
 *
 * The default is right for a league that opened on opening weekend and a guess for
 * every other one, so the commissioner gets the last word. Because the default counts
 * forward from the furthest-along mapping (server/schedule.js), correcting one week
 * carries through every week created after it - he sets it once, not every Sunday.
 *
 * Deliberately not phase-gated: the mapping only decides which week a stats pull asks
 * the feed for, so there is no point in the weekly flow where correcting it is unsafe.
 * Passing null unmaps the period, which makes a pull refuse rather than fetch a week
 * nobody vouched for.
 */
/* A site admin's since 2026-12-11 (OQ-41, step #8c). Every league made with a start week
 * sets it at creation and each week after counts on from it (server/schedule.js), so
 * this is only ever a correction - and a wrong number pulls the wrong week's stats, which
 * is why it is not a commissioner's. The admin console's Tools tab, adminSetNflWeek. */
async function setNflWeekWith(db, leagueId, ctx, nflWeek, expect, feed) {
  const bad = guard(ctx, "setNflWeek", expect, expect ? [vkey.period()] : []);
  if (bad) return bad;
  if (!ctx.period) return fail(404, "This league has no current week.");

  const week = nflWeek === null || nflWeek === "" || nflWeek === undefined ? null : Number(nflWeek);
  if (week !== null && !isValidNflWeek(week)) {
    return fail(400, "An NFL week is a whole number from 1 to 23.");
  }

  const { error } = await db.from("periods").update({ nfl_week: week }).eq("id", ctx.period.id);
  if (error) return fail(500, error.message);

  /* The mapping is what says which week's kickoffs this period locks on, so a
   * correction has to bring the times with it - otherwise the league would keep
   * locking on last week's Thursday. Unmapping clears them for the same reason: no
   * week, no clock, and a stale set of times would be worse than none. */
  if (week === null) {
    await db.from("periods").update({ kickoffs: null, kickoffs_read_at: null }).eq("id", ctx.period.id);
  } else {
    await readKickoffs(db, { ...ctx.period, nfl_week: week }, ctx.rows.seasons[0]?.year, feed);
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Re-read this week's kickoff times.
 *
 * Needed because the schedule moves: flex scheduling can turn a Sunday night game into
 * a one o'clock kickoff up to twelve days out, and a league locking on the old time
 * would let a manager move a player whose game has already started. Reading them again
 * is cheap and the commissioner is the one who knows a game moved.
 *
 * Unlike the read that happens at deal time, this one REPORTS what it found - it was
 * pressed on purpose, so "the schedule has no times for that week yet" is the answer,
 * not a silence.
 */
/* --------------------------- league administration ----------------------- */

/** Commissioner-only, low-frequency, genuinely league-wide (teams, pool, scoring). */
/**
 * Rebuild the player pool from each NFL team's current starters.
 *
 * The designer's answer to OQ-4b: the hand-typed pool was typed out of necessity, so the
 * pool becomes 1 QB, 2 RB, 2 WR and 1 TE per team - 192 rows - and tracks depth-chart
 * moves and injuries instead of going stale.
 *
 * HEAD COACHES ARE NOT IN THAT NUMBER. Scott looked at what the free coach data actually
 * said on 2026-09-04, did not recognise half of it, and made coaches his (OQ-4d). The
 * league still holds 224 rows; the refresh is responsible for 192 of them.
 *
 * Pre-deal only, never mid-week: run by the clock before each deal, or by a site admin
 * from Tools (the commissioner's button went 2026-12-11). It writes
 * over its own work and never over a person's: see server/pool.js for that rule, which
 * is where it is tested.
 *
 * Retiring means status OUT, not deletion - a deleted player would break the rosters,
 * stat lines and results that already reference him.
 */
/* NO COMMISSIONER BUTTON since 2026-12-11 (OQ-41, step #8c; Scott: "no commissioner
 * should have the ability to alter stats or player pools in their leagues"). The clock
 * refreshes the pool before every deal, and a site admin presses it from Tools
 * (adminStep "refreshPool"). This is that press once the caller is authorized. */
async function refreshPoolWith(db, leagueId, ctx, expect, feed) {
  const bad = guard(ctx, "refreshPlayerPool", expect, []);
  if (bad) return bad;

  const outcome = await runPoolRefresh(db, { leagueId, rows: ctx.rows, feed });
  if (outcome.error) {
    return fail(outcome.error.status, outcome.error.message, {
      reason: outcome.error.reason,
      view: viewFor(ctx),
    });
  }
  return good({ view: await freshView(db, leagueId, ctx), report: outcome.report });
}

/**
 * The refresh itself, with no opinion about who asked for it.
 *
 * Split out for the same reason `runStatsPull` was: the SCHEDULED deal (issue #52)
 * refreshes the pool first exactly as the commissioner's "Refresh Pool & Deal Rosters"
 * button does, and a second implementation of "what the depth charts say now" is the
 * last thing this project wants - it would be a very quiet way to deal from a different
 * pool on a Tuesday morning than on a Tuesday afternoon.
 *
 * AUTHORIZATION AND PHASE GUARDS STAY WITH THE CALLERS. What must not differ is what
 * gets written, which is everything below.
 *
 * @returns {{ report: object }|{ error: { status: number, message: string, reason: string } }}
 */
async function runPoolRefresh(db, { leagueId, rows, feed }) {
  const season = rows.seasons[0]?.year ?? new Date().getUTCFullYear();

  let snapshot;
  let injuries = { ok: false, reason: "not read" };
  try {
    /* `feed` is injected by tests. Otherwise the environment chooses, and it can only
     * ever choose the recorded fixture against a local database - see server/feed/index.js. */
    const source = feed || (await selectFeed());

    /* TWO FILES, ONE OF THEM OPTIONAL. The depth chart is the pool and a failure there
     * is fatal to the refresh. The roster file only adds injury status, is fifteen times
     * the size, and cannot be read a piece at a time (see ROSTER_URL) - so it is allowed
     * to fail on its own. Losing it costs a day or two of lag on a player ESPN has not
     * demoted yet; treating it as fatal would cost the refresh entirely.
     *
     * A source that cannot report roster status at all - the recorded fixture - simply
     * returns none, and every depth-chart player is treated as healthy. */
    const [chart, rosterStatus] = await Promise.all([
      source.fetchDepthChart({ season }),
      source.fetchRosterStatus
        ? source.fetchRosterStatus({ season }).then(
            (r) => {
              injuries = { ok: true, week: r.week };
              return r;
            },
            (err) => {
              injuries = { ok: false, reason: err.message };
              return null;
            }
          )
        : Promise.resolve(null),
    ]);
    snapshot = {
      at: chart.snapshotAt,
      ...source.buildPool({
        depthPlayers: chart.players, rosterStatus,
        ...(rows.leagues[0]?.mode === NFL_PLAYOFFS ? { depth: PLAYOFFS_POOL_DEPTH } : {}),
      }),
    };
  } catch (err) {
    /* A feed that is down, late, or has changed shape must not take the league with it.
     * The pool is left exactly as it was and the commissioner deals from what he has. */
    return {
      error: {
        status: 502,
        message: "Could not reach the stats feed - the pool is unchanged. " + err.message,
        reason: "feed",
      },
    };
  }

  if (!snapshot.players.length) {
    return {
      error: {
        status: 502,
        message: "The stats feed returned no players - the pool is unchanged.",
        reason: "feed-empty",
      },
    };
  }

  const leaguePlayers = rows.players.filter((p) => p.league_id === leagueId);
  const plan = planPoolRefresh({
    existing: leaguePlayers,
    wanted: snapshot.players,
    at: snapshot.at,
  });

  if (plan.inserts.length) {
    const inserts = plan.inserts.map((r, i) => ({
      ...r,
      league_id: leagueId,
      // legacy_id keeps the artifact-shaped view working; hydrate maps players by it.
      legacy_id: "pf" + Date.now().toString(36) + "_" + i,
      active: true,
      version: 1,
    }));
    const { error } = await db.from("players").insert(inserts);
    if (error) return { error: { status: 500, message: "Adding new players failed: " + error.message, reason: "write" } };
  }

  /* Batched deliberately: one request per changed player is a few hundred sequential
   * round trips from a Netlify function, and the first live refresh is the worst case
   * because every matched row gains its provider ids. See poolWriteRows. */
  for (const chunk of poolWriteRows({
    patches: plan.updates.concat(plan.retires),
    existing: leaguePlayers,
  })) {
    const { error } = await db.from("players").upsert(chunk, { onConflict: "id" });
    if (error) return { error: { status: 500, message: "Updating the pool failed: " + error.message, reason: "write" } };
  }

  return {
    report: {
      ...plan.report,
      gaps: snapshot.gaps,
      sidelined: snapshot.sidelined ?? [],
      injuries,
      season,
    },
  };
}

/**
 * Fill this week's stat lines in from the feed - pressed by a site admin from Tools
 * (adminStep); the clock runs the same pull every three hours (runStatsPull). No
 * commissioner's Pull Stats since 2026-12-11 (OQ-41, step #8b).
 *
 * The promise it has to keep is the one the pool refresh already keeps: it writes its own
 * work and never a person's. A line corrected by hand (an admin's, or a commissioner's
 * from before 2026-12-11) stays exactly as it was and the feed's opinion is recorded
 * beside it. server/stats.js holds that rule and is where it is tested. Nothing here
 * finalizes anything.
 *
 * THREE REFUSALS, all of which leave the week exactly as it was:
 *   - an unmapped period, because a pull needs a week of football to ask for and
 *     guessing one would write another week's numbers into this one;
 *   - unlocked rosters (OQ-E): stats are keyed by slot, so a lineup change after a pull
 *     would move these numbers to a different player with nothing on screen to say so;
 *   - a feed that is down, late, or 404 - which before the season's first game is the
 *     ordinary state of affairs rather than a fault.
 */
async function pullStatsWith(db, leagueId, ctx, expect, feed) {
  const bad = guard(ctx, "pullStats", expect, []);
  if (bad) return bad;
  if (!ctx.period) return fail(404, "This league has no current week.");

  const nflWeek = ctx.period.nfl_week;
  if (!isValidNflWeek(nflWeek)) {
    return fail(409, "This week is not mapped to an NFL week yet - set that first and the pull will know which week to ask for.", {
      reason: "unmapped",
      view: viewFor(ctx),
    });
  }
  if (!ctx.period.roster_locked) {
    return fail(409, "Lock the rosters before pulling stats - otherwise a lineup change would move these numbers to a different player.", {
      reason: "unlocked",
      view: viewFor(ctx),
    });
  }

  const outcome = await runStatsPull(db, {
    leagueId,
    rows: ctx.rows,
    period: ctx.period,
    feed,
  });
  if (outcome.error) {
    return fail(outcome.error.status, outcome.error.message, {
      reason: outcome.error.reason,
      view: viewFor(ctx),
    });
  }

  return good({
    view: await freshView(db, leagueId, ctx),
    report: outcome.report,
  });
}

/**
 * The pull itself, with no opinion about who asked for it.
 *
 * Split out of `pullStats` so the scheduled job (stage 7) runs the SAME code rather
 * than a second implementation of it - the thing this project has consistently refused
 * to have, for the same reason `src/engine/` is shared with the server. A second pull
 * that drifted from the first would be a very quiet way to write different numbers on
 * a Sunday night than on a Monday morning.
 *
 * The AUTHORIZATION and the PHASE GUARDS stay with the callers, because they genuinely
 * differ: the button answers to a commissioner's session and returns 409s he reads on
 * screen, while the scheduler answers to a cron and treats the same conditions as
 * reasons to skip a league silently (server/autoPull.js). What must NOT differ is what
 * gets written, which is everything below.
 *
 * @returns {{ report: object }|{ error: { status: number, message: string, reason: string } }}
 */
async function runStatsPull(db, { leagueId, rows, period, feed }) {
  const nflWeek = period.nfl_week;
  const season = rows.seasons[0]?.year ?? new Date().getUTCFullYear();

  let feedLines;
  let results;
  let stoppedEarly;
  try {
    /* `feed` is injected by tests. Otherwise the environment chooses, and it can only
     * ever choose the recorded fixture against a local database - see feed/index.js. */
    const source = feed || (await selectFeed());
    const [stats, games] = await Promise.all([
      source.fetchWeeklyStats({ season, week: nflWeek }),
      source.fetchGameResults({ season, week: nflWeek }),
    ]);
    feedLines = stats.lines;
    stoppedEarly = stats.stoppedEarly;
    results = games.results;
  } catch (err) {
    return {
      error: {
        status: 502,
        reason: "feed",
        message: "Could not reach the stats feed - this week is unchanged. " + err.message,
      },
    };
  }

  if (!feedLines.length && results.size === 0) {
    /* OQ-28: the WEEKS BEFORE this one still have lines, and a Thursday with nothing
     * played yet is exactly when a manager wants the averages - so they are written
     * anyway. This week's starters are untouched; there was nothing to write. */
    await writeSeasonLines(db, { leagueId, rows, season, nflWeek, feed });
    /* Not an error: before Sunday's games finish this is simply the truth, and saying
     * so is more use than an empty success. */
    return {
      error: {
        status: 409,
        reason: "feed-empty",
        message: "The feed has nothing for NFL week " + nflWeek + " yet - this week is unchanged.",
      },
    };
  }

  const starters = rows.roster_slots.filter(
    (r) => r.period_id === period.id && r.area === "starter"
  );
  const { writes, report } = planStatsPull({
    starters,
    players: rows.players.filter((p) => p.league_id === leagueId),
    teams: rows.teams,
    statLines: rows.stat_lines.filter((s) => s.period_id === period.id),
    feedLines,
    results,
    at: new Date().toISOString(),
    periodId: period.id,
  });

  for (const chunk of statWriteRows({ writes })) {
    const { error } = await db
      .from("stat_lines")
      .upsert(chunk, { onConflict: "period_id,team_id,slot" });
    if (error) {
      return {
        error: { status: 500, reason: "write", message: "Writing the stat lines failed: " + error.message },
      };
    }
  }

  const history = await writeSeasonLines(db, { leagueId, rows, season, nflWeek, feed });

  return { report: { ...report, season, nflWeek, stoppedEarly, history } };
}

/**
 * OQ-28: after the starters are written, keep every pool player's line for every week so
 * far - the bench and free-agent points, and the season averages, read these.
 *
 * AFTER THE STARTERS AND NEVER ABLE TO UNDO THEM. The six lines a week is scored from are
 * already written by the time this runs, and nothing here can fail the pull: a feed
 * hiccup, or a database that has not had `player_week_lines` applied yet, comes back as a
 * sentence in the report and a line in the log. The week's score cannot depend on the
 * grey numbers.
 *
 * WHOLE SEASON EVERY TIME, so the first pull after this ships fills in every week already
 * played, and a stat correction nflverse publishes on Wednesday lands on the next pull.
 *
 * @returns {{ written: number }|{ skipped: string }}
 */
async function writeSeasonLines(db, { leagueId, rows, season, nflWeek, feed }) {
  const seasonId = rows.seasons[0]?.id;
  if (!seasonId) return { skipped: "no season" };
  try {
    const source = feed || (await selectFeed());
    if (typeof source.fetchSeasonStats !== "function" || typeof source.fetchSeasonResults !== "function") {
      return { skipped: "this feed has no season history" };
    }
    const [stats, games] = await Promise.all([
      source.fetchSeasonStats({ season, throughWeek: nflWeek }),
      source.fetchSeasonResults({ season, throughWeek: nflWeek }),
    ]);
    /* OQ-45: A WEEK THIS LEAGUE HAS SCORED IS NOT REWRITTEN HERE. Until its Thursday 3am
     * the correction pass reads it, so every change is recorded and shown; after that it
     * is final for good, bench and free agents included, so a player's points never
     * drift from what the league saw. Only a line that is MISSING is filled in - a player
     * added to the pool mid-season still gets his earlier weeks. */
    const scored = new Set(
      rows.periods
        .filter((p) => p.season_id === seasonId && p.phase === "finalized" && p.nfl_week != null)
        .map((p) => Number(p.nfl_week))
    );
    const have = new Set(
      (rows.player_week_lines || [])
        .filter((r) => r.season_id === seasonId)
        .map((r) => r.nfl_week + "|" + r.player_id)
    );
    const lines = planSeasonLines({
      players: rows.players.filter((p) => p.league_id === leagueId),
      feedLines: stats.lines,
      byWeek: games.byWeek,
      leagueId,
      seasonId,
      at: new Date().toISOString(),
    }).filter((r) => !scored.has(Number(r.nfl_week)) || !have.has(r.nfl_week + "|" + r.player_id));
    for (let i = 0; i < lines.length; i += 500) {
      const { error } = await db
        .from("player_week_lines")
        .upsert(lines.slice(i, i + 500), { onConflict: "season_id,nfl_week,player_id" });
      if (error) throw new Error(error.message);
    }
    return { written: lines.length };
  } catch (err) {
    console.log("[stats] season history not written -", err.message);
    return { skipped: err.message };
  }
}

/* The live-numbers switch is the site admins' since 2026-12-11 (OQ-41, step #8b):
 * adminSetLiveStats, below adminStatLine. */

/**
 * OQ-42: the live numbers for this league's current week. READ ONLY - any member.
 *
 * Answers from the shared snapshot the minute job wrote; it never calls the provider, so
 * a hundred people refreshing a Sunday scoreboard cost the provider nothing. `on: false`
 * when the league has not opted in, which the browser takes as "show nothing".
 */
export async function liveStats(db, { leagueId, token }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  try {
    return good(await readLiveForLeague(db, ctx));
  } catch (e) {
    return fail(502, "Live numbers could not be read just now. (" + (e?.message || "no reason given") + ")");
  }
}

/**
 * Stage 7: pull every opted-in league's stats, on a schedule instead of a button.
 *
 * WHAT MAKES THIS SAFE IS THAT IT IS NOT NEW. It runs `runStatsPull` - the same code
 * the commissioner's button runs - behind the same guards, and inherits every promise
 * server/stats.js makes: a manual line is never overwritten, a player the feed has
 * nothing for is left blank rather than zeroed, and a coach whose game has not finished
 * is not given a result. Repeated runs are the point rather than a hazard: a `feed`
 * line may be corrected by a later pull, so Thursday's numbers are simply improved on
 * Sunday and again on Tuesday.
 *
 * NO NEW CREDENTIAL. This is called from a scheduled Netlify function that already
 * holds the secret key - it is a peer of netlify/functions/api.mjs, not a client of
 * it - so there is no scheduler token to mint, store, rotate or leak, and no new way
 * into the API. `verifySession` is untouched and there is still exactly one credential
 * in this system: an account.
 *
 * EVERY REFUSAL IS A SKIP. See server/autoPull.js for why each guard means "not yet"
 * rather than "something is wrong", and why the guards run before the feed is fetched.
 *
 * @param {object}  db     a secret-key client
 * @param {object}  feed   injected by tests; otherwise feed/index.js chooses
 * @returns {{ status, body }} an ops-shaped result whose body carries the run summary
 */
/**
 * OQ-45: read every scored week of this league that is still before its Thursday 3am,
 * and land whatever the NFL corrected since.
 *
 * ONE TRANSACTION PER WEEK. apply_stat_corrections writes the stat lines, the week's
 * results, the season totals, the bench and free-agent lines, the record and the activity
 * lines together, and claims the league's current week the way deal, process schemes and
 * finalize do - so it cannot interleave with one of them, and it cannot stop halfway.
 * A claim that loses is not an error: the next run, three hours on, reads again.
 *
 * Never throws. Each week's outcome comes back as a short object for the job's log.
 *
 * @returns {Array<{ week, starters, others, rescored, held, error? }>}
 */
export async function runStatCorrections(db, { leagueId, rows, feed, now = Date.now() }) {
  const out = [];
  const league = rows?.leagues?.[0];
  if (!league || (league.mode ?? "season") === "lastdigit") return out;
  const open = openCorrectionPeriods(rows, now);
  if (!open.length) return out;
  const view = hydrate(rows);
  const current = rows.periods.find((p) => p.id === view?._meta?.periodId) ?? null;
  if (!current) return out;
  const season = rows.seasons[0]?.year ?? new Date().getUTCFullYear();
  const source = feed || (await selectFeed());

  for (const period of open) {
    try {
      const [stats, games] = await Promise.all([
        source.fetchWeeklyStats({ season, week: Number(period.nfl_week) }),
        source.fetchGameResults({ season, week: Number(period.nfl_week) }),
      ]);
      if (!stats.lines.length) {
        out.push({ week: period.number, skipped: "the feed has nothing for NFL week " + period.nfl_week });
        continue;
      }
      const { payload, settle, summary } = planStatCorrections({
        rows,
        view,
        rehydrate: hydrate,
        period,
        feedLines: stats.lines,
        results: games.results,
        at: new Date(now).toISOString(),
        logPeriodId: current.id,
      });
      if (summary.held) console.log("[corrections]", league.name, summary.week, "- starters held:", summary.held);
      if (!payload) {
        out.push(summary);
        continue;
      }
      const { error } = await db.rpc("apply_stat_corrections", {
        payload: { ...payload, claim: { period_id: current.id, version: current.version } },
      });
      if (error) {
        out.push({ ...summary, error: error.message });
        continue;
      }
      /* The playoff groups a correction moved (OQ-46): the open round's bracket and the
       * champion. Written after the payload, which has already claimed the week. Nobody
       * is re-dealt - every team already holds a roster. */
      if (settle) {
        const uuidOf = new Map(rows.teams.map((t) => [t.legacy_id, t.id]));
        if (settle.activeTeamIds && current.type === "playoff") {
          const ids = settle.activeTeamIds.map((id) => uuidOf.get(id)).filter(Boolean);
          const { error: e1 } = await db.from("periods").update({ participant_team_ids: ids }).eq("id", current.id);
          if (e1) console.log("[corrections] playoff bracket not saved -", e1.message);
        }
        if (settle.champion !== undefined) {
          const { error: e2 } = await db
            .from("seasons")
            .update({ champion_team_id: settle.champion ? uuidOf.get(settle.champion) ?? null : null })
            .eq("id", rows.seasons[0].id);
          if (e2) console.log("[corrections] champion not saved -", e2.message);
        }
      }
      if (summary.rescored && isNflPlayoffs(view)) await rewriteRoundRecaps(db, league.id, period);
      out.push(summary);
      /* One week a pass. A second open week (a late-scored one overlapping the next) is
       * read again on the next run, from rows that include this one's writes. */
      break;
    } catch (err) {
      out.push({ week: period.number, error: err.message });
    }
  }
  return out;
}

export async function scheduledStatsPull(db, { feed: given } = {}) {
  /* One download of each NFL file for the whole run - see server/feed/shared.js. */
  const feed = sharedFeed(given || (await selectFeed()));
  const { data: leagues, error } = await db
    .from("leagues")
    .select("id, name, auto_pull_stats")
    .eq("auto_pull_stats", true);
  if (error) return fail(500, "Could not list leagues: " + error.message);

  const outcomes = [];
  for (const league of leagues ?? []) {
    const where = { leagueId: league.id, league: league.name };
    let rows;
    try {
      rows = await fetchLeagueRows(db, league.id);
    } catch (err) {
      outcomes.push({ ...where, status: "failed", why: "could not read the league: " + err.message });
      continue;
    }
    if (!rows) {
      outcomes.push({ ...where, status: "skipped", why: "no such league" });
      continue;
    }

    /* OQ-45: first, any scored week still before its Thursday 3am. Whatever happens
     * there is logged and never stops this week's own pull. */
    const corrections = await runStatCorrections(db, { leagueId: league.id, rows, feed });
    if (corrections.length) {
      console.log("[corrections]", league.name, JSON.stringify(corrections));
      if (corrections.some((c) => c.rescored || c.others)) {
        try {
          rows = await fetchLeagueRows(db, league.id);
        } catch (err) {
          outcomes.push({ ...where, status: "failed", why: "could not re-read the league: " + err.message });
          continue;
        }
      }
    }

    /* The same "current period" the button would act on, found the same way. */
    const view = hydrate(rows);
    const period = rows.periods.find((p) => p.id === view?._meta?.periodId) ?? null;

    const { eligible, why } = pullEligibility(league, period);
    if (!eligible) {
      outcomes.push({ ...where, status: "skipped", why });
      continue;
    }

    const outcome = await runStatsPull(db, { leagueId: league.id, rows, period, feed });
    if (outcome.error) {
      /* A feed that has nothing for this week yet is the ordinary state of a Thursday
       * afternoon, not a fault - the button says so on screen and the job says so in
       * its log. Anything else is worth surfacing as a failure. */
      const soft = outcome.error.reason === "feed-empty";
      outcomes.push({
        ...where,
        status: soft ? "skipped" : "failed",
        why: outcome.error.message,
      });
      continue;
    }

    const { filled, kept, missing } = outcome.report;
    outcomes.push({
      ...where,
      status: "pulled",
      why: why,
      filled: filled.length,
      kept: kept.length,
      missing: missing.length,
    });
  }

  return good(summarize(outcomes));
}

/* ------------------------------------------------------- injury report -- */

/**
 * OQ-29: refresh the NFL injury report on this league's players now, rather than waiting
 * for the next scheduled pull.
 *
 * Commissioner only, like every other button that reaches the feed, and NOT phase-gated:
 * the report is display-only and true in every phase of the week, and the scheduled pull
 * runs in all of them anyway. Shares `runInjuryPull` with that job, for the reason
 * `runStatsPull` is shared - one implementation of what gets written.
 */
export async function adminRefreshInjuries(db, { leagueId, accountToken, feed, newsClient }) {
  /* A SITE ADMIN's button since 2026-12-10 (Scott: off the commissioner's screen, kept in
   * the admin console's Tools tab "in the event I need to fix a specific league"). The
   * hourly pull does this for every league on its own; this is the backstop. */
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  if (!leagueId || typeof leagueId !== "string") return fail(400, "Which league?");
  let ctx;
  try {
    ctx = await systemContext(db, leagueId);
  } catch (e) {
    if (/uuid/i.test(e.message)) return fail(404, "League not found.");
    throw e;
  }
  if (ctx.error) return ctx.error;
  if (!ctx.period) return fail(404, "This league has no current week.");
  if (!isValidNflWeek(ctx.period.nfl_week)) {
    return fail(409, "This week is not mapped to an NFL week yet - set that first and the injury report will know which week to read.", {
      reason: "unmapped",
      view: viewFor(ctx),
    });
  }

  const news = await readInjuryNews({ client: newsClient });
  const outcome = await runInjuryPull(db, { leagueId, rows: ctx.rows, period: ctx.period, feed, news });
  await recordAdminAction(db, {
    league_id: leagueId,
    admin_email: admin.email.trim().toLowerCase(),
    action: "refreshInjuries",
    ok: !outcome.error,
    message: outcome.error ? outcome.error.message : "Refresh injury report - " + (outcome.report?.matched ?? 0) + " players",
  });
  if (outcome.error) {
    return fail(outcome.error.status, outcome.error.message, { reason: outcome.error.reason, view: viewFor(ctx) });
  }
  return good({ view: await freshView(db, leagueId, ctx), report: outcome.report });
}

/**
 * The injury pull itself, with no opinion about who asked for it.
 *
 * Writes THIS NFL week and the one before. This week's is the point; last week's is what
 * a manager sees on Tuesday and Wednesday, before the new week's first report exists
 * (src/engine/injuries.js explains why that stands in). Older weeks are history nobody
 * reads, and leaving them alone keeps the merge small.
 *
 * `report` is the already-fetched file, so the scheduled job downloads it once for every
 * league rather than once per league.
 */
async function runInjuryPull(db, { leagueId, rows, period, feed, report = null, news = null }) {
  const season = rows.seasons[0]?.year ?? new Date().getUTCFullYear();
  const seasonId = rows.seasons[0]?.id;
  if (!seasonId) return { error: { status: 404, reason: "season", message: "This league has no season." } };
  const week = Number(period.nfl_week);
  const weeks = week > 1 ? [week - 1, week] : [week];

  let file = report;
  if (!file) {
    try {
      const source = feed || (await selectFeed());
      file = await source.fetchInjuries({ season, weeks });
    } catch (err) {
      return {
        error: { status: 502, reason: "feed", message: "Could not reach the injury report - nothing was changed. " + err.message },
      };
    }
  }

  /* The kickoffs decide which three days count as practice days for each team. Every
   * period in the season carries its own, so last week's are as good as this week's. */
  const kickoffsByWeek = {};
  for (const p of rows.periods) {
    if (weeks.includes(Number(p.nfl_week)) && p.kickoffs) kickoffsByWeek[Number(p.nfl_week)] = p.kickoffs;
  }

  const at = new Date().toISOString();
  const { rows: writes, report: summary } = planInjuryRows({
    players: rows.players.filter((p) => p.league_id === leagueId),
    feedRows: file.rows,
    existing: (rows.player_injuries ?? []).filter((r) => r.season_id === seasonId && weeks.includes(r.nfl_week)),
    weeks,
    kickoffsByWeek,
    publishedAt: file.publishedAt,
    at,
    leagueId,
    seasonId,
  });

  for (let i = 0; i < writes.length; i += 500) {
    const { error } = await db
      .from("player_injuries")
      .upsert(writes.slice(i, i + 500), { onConflict: "season_id,nfl_week,player_id" });
    if (error) {
      return { error: { status: 500, reason: "write", message: "Writing the injury report failed: " + error.message } };
    }
  }

  /* The unofficial news rides along, and can never fail the official report: whatever
   * goes wrong with it is said in the report and the pull still succeeds. */
  const newsReport = news
    ? await writeInjuryNews(db, { leagueId, players: rows.players.filter((p) => p.league_id === leagueId), news, at })
    : { ok: false, why: "off - no BALLDONTLIE_API_KEY" };
  return { report: { ...summary, season, publishedAt: file.publishedAt, at, news: newsReport } };
}

/* ---------------------------------------------------- injury news (ALL-STAR) -- */

/** How long one read of the news list may take, so the scheduled run (about 30 seconds
 * of Netlify's time) still has room for every league's writes. */
const NEWS_BUDGET_MS = 12 * 1000;

/**
 * Read balldontlie's injury news list once - see server/injuryNews.js.
 *
 * @returns {null | { rows: Array } | { error: string }} null when there is no key, which
 *   is the off switch: no request is made.
 */
async function readInjuryNews({ client = null, key = balldontlieKey() } = {}) {
  if (!client && !key) return null;
  try {
    const bdl = client || balldontlie({ key, deadline: Date.now() + NEWS_BUDGET_MS });
    return { rows: await bdl.injuries() };
  } catch (err) {
    return { error: err.message };
  }
}

/**
 * Write one league's player_news from a read of the list. Never throws and never fails the
 * caller: a read that did not complete writes NOTHING - not even the deletes, which would
 * otherwise take everybody's news away on a bad minute - and says why.
 */
async function writeInjuryNews(db, { leagueId, players, news, at }) {
  if (news.error) return { ok: false, why: "could not read the news list: " + news.error };
  const existing = await db.from("player_news").select("*").eq("league_id", leagueId);
  if (existing.error) return { ok: false, why: "could not read player_news: " + existing.error.message };

  const plan = planNewsRows({ players, feedRows: news.rows, existing: existing.data || [], at, leagueId });
  for (let i = 0; i < plan.upserts.length; i += 500) {
    const { error } = await db.from("player_news").upsert(plan.upserts.slice(i, i + 500), { onConflict: "player_id" });
    if (error) return { ok: false, why: "writing the news failed: " + error.message };
  }
  if (plan.deletes.length) {
    const { error } = await db.from("player_news").delete().eq("league_id", leagueId).in("player_id", plan.deletes);
    if (error) return { ok: false, why: "clearing old news failed: " + error.message };
  }
  return { ok: true, ...plan.report };
}

/**
 * OQ-29: read the injury report onto every league's players, on a schedule.
 *
 * EVERY LEAGUE, NOT ONLY ONES THAT OPTED IN. The stats pull and the weekly clock are
 * switches because they do something a commissioner would otherwise do - write the
 * numbers a week is scored from, move the week. This writes nothing anybody plays from:
 * it is a label beside a name, and Scott asked for it on every roster.
 *
 * One download per run, whatever the number of leagues. A league with no current week,
 * or one not mapped to an NFL week, is skipped rather than failed - the same "not yet"
 * the stats job uses (server/autoPull.js).
 */
export async function scheduledInjuryPull(db, { feed: given, newsClient } = {}) {
  /* One download of each NFL file for the whole run - see server/feed/shared.js. */
  const feed = sharedFeed(given || (await selectFeed()));
  /* And one read of the news list, shared by every league for the same reason. */
  const news = await readInjuryNews({ client: newsClient });
  const { data: leagues, error } = await db.from("leagues").select("id, name");
  if (error) return fail(500, "Could not list leagues: " + error.message);

  const files = new Map();
  const outcomes = [];
  for (const league of leagues ?? []) {
    const where = { leagueId: league.id, league: league.name };
    let rows;
    try {
      rows = await fetchLeagueRows(db, league.id);
    } catch (err) {
      outcomes.push({ ...where, status: "failed", why: "could not read the league: " + err.message });
      continue;
    }
    if (!rows) {
      outcomes.push({ ...where, status: "skipped", why: "no such league" });
      continue;
    }
    const view = hydrate(rows);
    const period = rows.periods.find((p) => p.id === view?._meta?.periodId) ?? null;
    if (!period) {
      outcomes.push({ ...where, status: "skipped", why: "no current week" });
      continue;
    }
    if (!isValidNflWeek(period.nfl_week)) {
      outcomes.push({ ...where, status: "skipped", why: "the week is not mapped to an NFL week" });
      continue;
    }

    const season = rows.seasons[0]?.year ?? new Date().getUTCFullYear();
    if (!files.has(season)) {
      try {
        const source = feed || (await selectFeed());
        files.set(season, await source.fetchInjuries({ season }));
      } catch (err) {
        files.set(season, { error: err.message });
      }
    }
    const file = files.get(season);
    if (file.error) {
      outcomes.push({ ...where, status: "failed", why: "could not reach the injury report: " + file.error });
      continue;
    }

    const outcome = await runInjuryPull(db, { leagueId: league.id, rows, period, feed, report: file, news });
    if (outcome.error) {
      outcomes.push({ ...where, status: "failed", why: outcome.error.message });
      continue;
    }
    outcomes.push({
      ...where,
      status: "pulled",
      why: "NFL week " + period.nfl_week,
      matched: outcome.report.matched,
      changed: outcome.report.changed,
      reportDate: outcome.report.reportDate,
      news: outcome.report.news,
    });
  }
  return good(summarize(outcomes));
}

/**
 * The league's time zone, on its own (Scott, 2026-12-01). It decides what "Tuesday 6am"
 * and "Thursday 3am" mean for this league, and it is a league setting rather than part
 * of a clock switch: the switches are going (OQ-41), the time zone is not.
 * Commissioner-only, any time. Changing it mid-week moves this week's remaining
 * deadlines to the new zone's clock.
 */
export async function setTimeZone(db, { leagueId, token, tz }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  if (!isValidTimeZone(tz)) return fail(400, "That is not a timezone this app knows.");
  const { error } = await db.from("leagues").update({ tz }).eq("id", leagueId);
  if (error) return fail(500, error.message);
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Issue #57 / OQ-6: does this league tell its managers anything by email?
 *
 * OFF UNTIL THE COMMISSIONER SAYS OTHERWISE, like every other switch on `leagues`, and
 * here the default carries more weight than usual: turning it on means twelve people
 * who never asked for email start receiving it. That is his call to make for his own
 * league, not ours to make for everybody by deploying.
 *
 * ONE SWITCH, NOT THREE. A commissioner decides whether his league is emailed at all;
 * WHICH messages any individual gets is that person's own business, stored per account
 * in `notification_prefs` and reachable from the footer of every message without
 * signing in. Splitting the league switch by kind would put three checkboxes on a nav
 * OQ-8 already calls crowded, to answer a question nobody has asked.
 *
 * It does not reach into anybody's preferences, and turning it off does not clear them:
 * a league that goes quiet for a season and comes back finds everyone's own choices
 * where they left them.
 */
export async function setNotifyMembers(db, { leagueId, token, enabled }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  if (typeof enabled !== "boolean") return fail(400, "That switch must be true or false.");

  const { error } = await db.from("leagues").update({ notify_members: enabled }).eq("id", leagueId);
  if (error) return fail(500, error.message);

  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Issue #52: run the weekly cycle on a clock, for the leagues that asked for it.
 *
 * Scott's request in his own words, recorded as OQ-14: rosters dealt automatically on
 * Tuesday morning, schemes processed at 3am Thursday, standings updated when the
 * numbers are in.
 *
 * WHAT MAKES THIS SAFE IS THAT IT IS NOT NEW. Every step runs the SAME `apply` the
 * commissioner's button runs - `applyProcessSchemes`, `applyFinalize`, `applyDeal` -
 * through the same `runLifecycle` and the same `persistBlob`. There is no second
 * implementation of dealing a week or resolving a scheme, and there never will be.
 *
 * NO NEW CREDENTIAL. Called from a scheduled Netlify function that already holds the
 * secret key - a peer of netlify/functions/api.mjs, not a client of it - so there is no
 * scheduler token to mint, store, rotate or leak, no new route into the API, and
 * `verifySession` is untouched. Exactly the shape stage 7's stats pull took.
 *
 * EVERY REFUSAL IS A SKIP, and the guards run in cost order: the free ones first, the
 * feed only for a league that could actually act on it. Most hours of most weeks every
 * league fails an early guard and the job makes no outbound request at all.
 *
 * ORDER WITHIN A LEAGUE IS ADVANCE, THEN SCHEMES, and it is deliberate. On a Tuesday
 * the advance finalizes and deals, leaving the new week in `dealt` with `dealt_at` set
 * to now - which is AFTER the most recent Thursday deadline, so the scheme step
 * correctly skips it rather than processing an hours-old week's schemes on the spot.
 *
 * @param {object} db    a secret-key client
 * @param {number} now   epoch ms, injected so tests can freeze the clock
 * @param {object} feed  injected by tests; otherwise feed/index.js chooses
 */
export async function scheduledWeeklyCycle(db, { now = Date.now(), feed: given } = {}) {
  /* One download of each NFL file for the whole run, shared by every league in it
   * (server/feed/shared.js). Choosing the feed downloads nothing; the first league that
   * asks for a file fetches it, and every league after it gets that copy. */
  const feed = sharedFeed(given || (await selectFeed()));
  const { data: leagues, error } = await db
    .from("leagues")
    .select("id, name, mode, tz, auto_process_schemes, auto_advance_week, auto_pull_stats, notify_members, season_start_week")
    .or("auto_process_schemes.eq.true,auto_advance_week.eq.true");
  if (error) return fail(500, "Could not list leagues: " + error.message);

  const outcomes = [];
  for (const league of leagues ?? []) {
    const where = { leagueId: league.id, league: league.name, tz: zoneOf(league) };
    const steps = [];
    let failure = null;

    try {
      const advanced = await advanceOneLeague(db, { league, now, feed });
      steps.push(...advanced.steps);
      if (advanced.failure) failure = advanced.failure;

      if (!failure) {
        const processed = await processOneLeague(db, { league, now });
        steps.push(...processed.steps);
        if (processed.failure) failure = processed.failure;
      }

      /* Issue #57. LAST, and after the scheme step on purpose: if this tick is the one
       * that closes the week, the phase has already moved by now and the reminder
       * correctly finds nothing to do rather than emailing people about a deadline that
       * passed thirty seconds ago. */
      if (!failure) {
        const reminded = await remindOneLeague(db, { league, now });
        steps.push(...reminded.steps);
      }
    } catch (err) {
      failure = "unexpected: " + (err?.message ?? String(err));
    }

    if (failure) {
      outcomes.push({ ...where, status: "failed", why: failure, steps });
    } else {
      const acted = steps.filter((st) => st.did);
      outcomes.push({
        ...where,
        status: acted.length ? "acted" : "skipped",
        why: acted.length ? acted.map((st) => st.step).join(" + ") : steps.map((st) => st.why).join("; "),
        steps,
      });
    }
  }

  return good(summarizeCycle(outcomes));
}

/**
 * Tuesday morning: finalize the week just played, and deal the next one.
 *
 * TWO STEPS, NOT ONE, and either can happen without the other. The commissioner very
 * often finalizes himself on Monday night, which leaves the week in `pre-deal` with
 * nothing to finalize - a job that could only "finalize and then deal" would skip that
 * league forever. So the finalize is attempted, and then the deal is attempted
 * regardless of whether it ran. See `dealEligibility` in server/autoCycle.js.
 */
async function advanceOneLeague(db, { league, now, feed }) {
  const steps = [];
  const ctx = await systemContext(db, league.id);
  if (ctx.error) return { steps: [{ step: "advance", did: false, why: "no such league" }] };

  const finalize = await finalizeIfReady(db, { league, ctx, now, feed });
  steps.push(...finalize.steps);
  if (finalize.failure) return { steps, failure: finalize.failure };

  /* Re-read ONLY if the finalize actually moved something. On an ordinary hour - which
   * is almost every hour - nothing did, so the league we just read is still current and
   * the deal step is one more pure comparison rather than a second full read of every
   * table. That matters at 24 runs a day, per league, for a job that acts twice a week. */
  /* Also re-read when the finalize stood aside because the week moved under it - the
   * read we hold is then out of date, and the week in front of the league is new. */
  const acted = finalize.steps.some((st) => st.did || st.why === LOST_CLAIM);
  const deal = await dealIfDue(db, { league, now, feed, ctx: acted ? null : ctx });
  steps.push(...deal.steps);
  if (deal.failure) return { steps, failure: deal.failure };

  return { steps };
}

/* Phases the clock may finalize from. Mirrors PHASE_RULES.finalizePeriod. */
const FINALIZABLE = ["schemes-processed", "stats"];

/** Is the period we just re-read the one we checked, still in a phase we may act on? */
function samePeriodStill(checked, now, phases) {
  return Boolean(checked && now && checked.id === now.id && phases.includes(now.phase));
}

/* A run that lost the claim in runLifecycle did nothing because something else already
 * did it. That is the lock working, so it reads as a skip rather than a failed run. */
const LOST_CLAIM = "another run got to this week first";
const lostTheClaim = (out) => out.status === 409 && out.body?.reason === "stale";

/** Score the week just played - but only once its football is genuinely over. */
async function finalizeIfReady(db, { league, ctx, now, feed }) {
  const teamCount = periodTeamCount(ctx.view);

  /* The cheap guards first, and only then the feed - the same cost discipline
   * server/autoPull.js keeps. `needsResults` is the cue that everything else passed. */
  let verdict = advanceEligibility({ league, period: ctx.period, teamCount, now });
  if (!verdict.eligible && !verdict.needsResults) {
    return { steps: [{ step: "finalize", did: false, why: verdict.why }] };
  }

  let results;
  try {
    const source = feed || (await selectFeed());
    ({ results } = await source.fetchGameResults({
      season: ctx.rows.seasons[0]?.year,
      week: ctx.period.nfl_week,
    }));
  } catch (err) {
    /* A feed that is down on a Tuesday morning is a reason to try again in an hour, not
     * a reason to page anyone - and emphatically not a reason to finalize anyway. */
    return { steps: [{ step: "finalize", did: false, why: "could not read the results: " + err.message }] };
  }

  verdict = advanceEligibility({ league, period: ctx.period, teamCount, results, now });
  if (!verdict.eligible) return { steps: [{ step: "finalize", did: false, why: verdict.why }] };

  const steps = [];

  /* ONE LAST PULL BEFORE THE NUMBERS ARE COMMITTED, for a league that already asked for
   * automatic pulls. The three-hourly job may have last run some hours ago, and this is
   * the final chance for a corrected line to land before it becomes a standings point.
   * Best effort: it never overwrites a line the commissioner typed, and a failure here
   * is not a reason to hold the week up. */
  if (league.auto_pull_stats && ctx.period.roster_locked) {
    const pulled = await runStatsPull(db, {
      leagueId: league.id, rows: ctx.rows, period: ctx.period, feed,
    });
    steps.push({
      step: "final pull",
      did: !pulled.error,
      why: pulled.error ? pulled.error.message : pulled.report.filled.length + " line(s) filled",
    });
  }

  /* Re-read: the pull just wrote stat lines, and finalizing off a stale view would
   * score the week without them. */
  const fresh = await systemContext(db, league.id);
  if (fresh.error) return { steps, failure: "the league vanished mid-run" };

  /* THE WEEK WE FINALIZE MUST BE THE WEEK WE CHECKED. Everything above can take a while
   * (an 8 MB schedule file, a stats pull), and the commissioner or an overlapping run can
   * finalize the week in the meantime. Re-reading then hands us the NEXT week - undealt -
   * and finalizing it scores a week nobody played. That is exactly what happened to a
   * season league's Week 12 on 2026-11-24. Anything other than the same period, still in
   * a finalizable phase, means somebody else got here first. */
  if (!samePeriodStill(ctx.period, fresh.period, FINALIZABLE)) {
    return { steps: [...steps, { step: "finalize", did: false, why: LOST_CLAIM }] };
  }

  const finalized = await runLifecycle(db, league.id, fresh, applyFinalize({ feed, by: "the schedule" }));
  if (lostTheClaim(finalized)) return { steps: [...steps, { step: "finalize", did: false, why: LOST_CLAIM }] };
  if (finalized.status !== 200) {
    return { steps, failure: "finalize failed: " + (finalized.body?.error ?? finalized.status) };
  }
  steps.push({ step: "finalize", did: true, why: verdict.why });
  return { steps };
}

/** Deal the week in front of the league, if this is the morning to do it. */
async function dealIfDue(db, { league, now, feed, ctx: known = null }) {
  const ctx = known ?? (await systemContext(db, league.id));
  if (ctx.error) return { steps: [{ step: "deal", did: false, why: "no such league" }] };

  let verdict;
  /* A SEASON'S FIRST WEEK, for a league that picked a start week (OQ-41 section 3,
   * server/seasonStart.js). Every other week follows a finished one; this one follows
   * the calendar - the start week's Tuesday 6am - and moves itself back a week when fewer
   * than two teams have joined. A league made before start weeks existed has none, and
   * its commissioner deals Week 1 exactly as before. */
  if (league.season_start_week && seasonOpening(ctx)) {
    if (!league.auto_advance_week) return { steps: [{ step: "deal", did: false, why: "automatic week advance is off" }] };
    const weekStarts = await readWeekStarts(ctx.rows.seasons[0]?.year, feed);
    const first = firstWeekVerdict({
      league, period: ctx.period, teamCount: periodTeamCount(ctx.view), weekStarts, now,
    });
    if (first.act === "wait") return { steps: [{ step: "deal", did: false, why: first.why }] };
    if (first.act === "push") {
      const moved = await moveSeasonStart(db, ctx, league.id, league.season_start_week, first.to, first.why);
      return { steps: [{ step: "move start", did: moved, why: moved ? first.why + " - now NFL week " + first.to : LOST_CLAIM }] };
    }
    verdict = { eligible: true, why: first.why };
  } else if (league.mode === NFL_PLAYOFFS) {
    if (!league.auto_advance_week) return { steps: [{ step: "deal", did: false, why: "automatic week advance is off" }] };
    if (ctx.period?.phase !== "pre-deal") return { steps: [{ step: "deal", did: false, why: "no round is waiting to be dealt" }] };
    const round = roundDealVerdict({
      period: ctx.period,
      teamCount: periodTeamCount(ctx.view),
      weekStarts: await readWeekStarts(ctx.rows.seasons[0]?.year, feed),
      now, tz: zoneOf(league),
      completed: ctx.view?.playoffConfig?.completed === true,
      startRound: startRoundOf(ctx.view),
    });
    if (round.act === "push") {
      const moved = await pushToDivisional(db, ctx, league.id, round.why);
      return { steps: [{ step: "move start", did: moved, why: moved ? round.why + " - now the Divisional round" : LOST_CLAIM }] };
    }
    verdict = { eligible: round.act === "deal", why: round.why };
  } else {
    verdict = dealEligibility({
      league,
      next: ctx.period,
      teamCount: periodTeamCount(ctx.view),
      playoffsComplete: ctx.view?.playoffConfig?.completed === true,
      previousFinalizedAt: lastFinalizedAt(ctx.rows),
      now,
    });
  }
  if (!verdict.eligible) {
    if (verdict.endOfSeason) await noteEndOfSeason(db, ctx, league.id);
    return { steps: [{ step: "deal", did: false, why: verdict.why }] };
  }
  /* A table short of players is waiting for people, not broken - so it is a reason not
   * to deal, not a failed run to be retried every hour. */
  const tableProblem = tableDealProblem(ctx.view);
  if (tableProblem) return { steps: [{ step: "deal", did: false, why: tableProblem }] };

  /* Refresh the pool first, exactly as "Refresh Pool & Deal Rosters" does - Scott's
   * 2026-09-06 answer was that a deal should be off live rosters every time, and an
   * automatic deal is no less a deal. A feed failure notes itself and deals anyway. */
  const refreshed = await runPoolRefresh(db, { leagueId: league.id, rows: ctx.rows, feed });
  /* Not in a playoffs league (OQ-55): its pool is only as deep as its last refresh, and a
   * first round dealt from last summer's would be the wrong players. The clock tries again
   * every hour until the round kicks off. */
  if (refreshed.error && league.mode === NFL_PLAYOFFS) return { steps: [], failure: "deal waiting: " + refreshed.error.message };
  const poolRefresh = refreshed.error
    ? { ok: false, why: refreshed.error.message }
    : { ok: true, report: refreshed.report };

  /* Re-read, because the refresh just rewrote the players the deal is about to read. */
  const beforeDeal = await systemContext(db, league.id);
  if (beforeDeal.error) return { steps: [], failure: "the league vanished mid-run" };

  /* The same rule as the finalize: deal the week we checked, or nothing. The pool refresh
   * is slow, and a week another run dealt meanwhile is now `dealt` - the claim below
   * would happily accept that phase, re-deal it, and keep the second roster while the
   * managers had been emailed the first. That is the table mismatch of Nov 10 onwards. */
  if (!samePeriodStill(ctx.period, beforeDeal.period, ["pre-deal"])) {
    return { steps: [{ step: "deal", did: false, why: LOST_CLAIM }] };
  }

  const dealt = await runLifecycle(
    db, league.id, beforeDeal,
    applyDeal({ poolRefresh, feed, by: "the schedule", now })
  );
  if (lostTheClaim(dealt)) return { steps: [{ step: "deal", did: false, why: LOST_CLAIM }] };
  if (dealt.status !== 200) {
    return { steps: [], failure: "deal failed: " + (dealt.body?.error ?? dealt.status) };
  }
  return { steps: [{ step: "deal", did: true, why: verdict.why }] };
}

/** When the season's most recently finished week ended, or null if none has. */
function lastFinalizedAt(rows) {
  const stamps = (rows.periods ?? [])
    .map((p) => p.finalized_at)
    .filter(Boolean)
    .sort();
  return stamps.length ? stamps[stamps.length - 1] : null;
}

/** Thursday 3am: resolve every block, steal and redraw, and close the week's schemes. */
async function processOneLeague(db, { league, now }) {
  const ctx = await systemContext(db, league.id);
  if (ctx.error) return { steps: [{ step: "schemes", did: false, why: "no such league" }] };

  const verdict = schemesEligibility({
    league, period: ctx.period, teamCount: periodTeamCount(ctx.view), now,
  });
  if (!verdict.eligible) return { steps: [{ step: "schemes", did: false, why: verdict.why }] };

  const out = await runLifecycle(db, league.id, ctx, applyProcessSchemes({ by: "the schedule" }));
  if (lostTheClaim(out)) return { steps: [{ step: "schemes", did: false, why: LOST_CLAIM }] };
  if (out.status !== 200) {
    return { steps: [], failure: "process schemes failed: " + (out.body?.error ?? out.status) };
  }
  return { steps: [{ step: "schemes", did: true, why: verdict.why }] };
}

/**
 * Wednesday afternoon: tell whoever has not picked that the week is about to close.
 *
 * Issue #57. THE ONLY MESSAGE THAT NEEDS A SCHEDULE OF ITS OWN - the other two are sent
 * by the step that caused them, from `runLifecycle`. Nothing happens twelve hours before
 * a deadline, which is precisely why somebody has to be told.
 *
 * IT WRITES NOTHING TO THE LEAGUE. No phase moves, no blob is persisted, no version
 * changes: this step reads two tables and may insert rows into `notifications`. That is
 * what makes it safe to bolt onto an hourly job that otherwise only acts twice a week,
 * and it is why a failure here is reported as a skipped step rather than failing the
 * league's run - a missed reminder must never stop a week being finalized.
 *
 * WHO IS LEFT OUT is the whole point: anybody with a scheme row for this period, whether
 * they picked a block or explicitly picked No Action. Both are decisions, and reminding
 * somebody about a decision they have already made is how a sender gets filtered.
 */
async function remindOneLeague(db, { league, now }) {
  const ctx = await systemContext(db, league.id);
  if (ctx.error) return { steps: [{ step: "remind", did: false, why: "no such league" }] };

  const verdict = reminderEligibility({ league, period: ctx.period, now });
  if (!verdict.eligible) return { steps: [{ step: "remind", did: false, why: verdict.why }] };

  /* Every team that has submitted anything for this week. At `dealt` nothing is
   * resolved yet, so the presence of the row IS the submission. */
  const { data: schemes, error } = await db
    .from("schemes")
    .select("team_id")
    .eq("period_id", ctx.period.id);
  if (error) return { steps: [{ step: "remind", did: false, why: "could not read schemes: " + error.message }] };

  const told = await notifyLeague(db, {
    rows: ctx.rows,
    view: viewFor(ctx),
    kind: "scheme_reminder",
    now,
    skipTeamIds: (schemes ?? []).map((row) => row.team_id),
    extra: { hoursLeft: verdict.hoursLeft },
  });

  /* `queued` is the only outcome that counts as having done something. "Everybody has
   * already picked" and "already reminded this week" are both skips, and a Wednesday on
   * which every manager is organised should read as a quiet hour. */
  return {
    steps: [{ step: "remind", did: told.status === "queued", why: told.why ?? verdict.why }],
  };
}

/** Teams eligible for the period in front of us - all of them, or the survivors. */
function periodTeamCount(view) {
  if (!view || !view.currentPeriod) return 0;
  return periodTeamIds(view).length;
}

/**
 * Say in the app - not just in a log nobody reads - that the clock has run out of
 * regular season and it is the commissioner's move.
 *
 * Written once. The activity log's ids are deterministic elsewhere for the same reason:
 * an hourly job that appended this every hour would bury the week it belongs to.
 */
/** A season league or Weekly table still waiting for its first deal, with nothing
 * finished behind it. (Tables since 2026-12-01 - they have start weeks too.) */
function seasonOpening(ctx) {
  return ["season", "table"].includes(ctx.rows.leagues[0]?.mode ?? "season") &&
    isSeasonOpening(ctx.view) && !lastFinalizedAt(ctx.rows);
}

/**
 * Move a season's start to a later NFL week. The first week carries the start week's
 * number, so it is RENUMBERED as well as remapped: Week 13 becomes Week 14, the same row.
 * One line in the activity log says why. Through runLifecycle, so it claims the week like
 * any step - a deal racing it wins or loses cleanly. Returns whether it moved.
 */
async function moveSeasonStart(db, ctx, leagueId, from, to, why) {
  const blob = JSON.parse(JSON.stringify(ctx.view));
  blob.activityLog.push({
    id: "act_startmove_" + to,
    period: { ...blob.currentPeriod },
    periodLabel: "Week " + from,
    ts: new Date().toISOString(),
    type: "auto",
    text: why
      ? "The league did not start in Week " + from + " - " + why + ". It now starts in Week " + to +
        ", dealt that Tuesday at 6am."
      : "The commissioner moved the start to Week " + to + ", dealt that Tuesday at 6am.",
  });
  const out = await runLifecycle(db, leagueId, ctx, async () => ({
    blob,
    afterPersist: async (client) => {
      await client.from("leagues").update({ season_start_week: to }).eq("id", leagueId);
      await client.from("periods")
        .update({ number: to, nfl_week: to, kickoffs: null, kickoffs_read_at: null })
        .eq("id", ctx.period.id);
    },
  }));
  return out.status === 200;
}

/** A playoffs league that was short of teams when the Wild Card kicked off starts in the
 * Divisional round instead (server/playoffsClock.js). One line in the activity log says so. */
async function pushToDivisional(db, ctx, leagueId, why) {
  const blob = JSON.parse(JSON.stringify(ctx.view));
  blob.activityLog.push({
    id: "act_startmove_2",
    period: { ...blob.currentPeriod },
    periodLabel: periodTitle(blob),
    ts: new Date().toISOString(),
    type: "auto",
    text: "The league did not start in the Wild Card round - " + why + ". It now starts in the Divisional round, dealt Friday at 6am.",
  });
  const size = Math.min(mostTeams(2), blob.playoffConfig.advancement[0]);
  const out = await runLifecycle(db, leagueId, ctx, async () => ({
    blob,
    afterPersist: (client) => writePlayoffsFormat(client, { leagueId, season: ctx.rows.seasons[0].id, period: ctx.period.id, format: playoffPresets(size, 2)[0], startRound: 2 }),
  }));
  return out.status === 200;
}

/* A playoffs league's size, format and first round, wherever they are kept. */
async function writePlayoffsFormat(db, { leagueId, season, period, format, startRound }) {
  const writes = await Promise.all([
    db.from("seasons").update({ playoff_bracket_size: format[0], playoff_advancement: format, playoff_start_nfl_week: startRound + 18 }).eq("id", season),
    db.from("leagues").update({ max_teams: format[0] }).eq("id", leagueId),
    db.from("periods").update({ number: startRound, nfl_week: startRound + 18, kickoffs: null, kickoffs_read_at: null })
      .eq("id", period).eq("phase", "pre-deal").neq("number", startRound),
  ]);
  return writes.find((w) => w.error)?.error ?? null;
}

/** The weeks a season league may start in right now, for the create screen. */
export async function seasonStartOptions(db, { accountToken, year, tz = null, feed, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in first.");
  const season = Number(year) || new Date(now).getFullYear();
  const weekStarts = await readWeekStarts(season, feed);
  const earliest = earliestStartWeek(weekStarts, now, zoneOf({ tz }));
  /* OQ-44: the create screen also needs to know whether a Full Season league or Last
   * Digit game is closed to this person, and the last week it may start in. A Weekly
   * table ignores both. */
  const admin = !!(await verifySiteAdmin(db, accountToken));
  const closed = admin ? false : await creationClosedFor(season, weekStarts, now, zoneOf({ tz }), feed);
  /* OQ-55: Grab Bag - Playoffs has its own door - open until this season's Divisional deal,
   * when every other game is shut. */
  const playoffsYear = nflSeasonOf(now);
  const playoffsDoor = playoffsCreation({
    weekStarts: playoffsYear === season ? weekStarts : await readWeekStarts(playoffsYear, feed),
    now, tz: zoneOf({ tz }), opensAt: admin ? 0 : opensAt(playoffsYear, zoneOf({ tz })),
  });
  return good({
    playoffs: {
      closedMessage: playoffsDoor.message,
      rounds: playoffsDoor.rounds.map((r) => ({ number: r.number, dealsAt: r.dealsAt == null ? null : new Date(r.dealsAt).toISOString() })),
    },
    /* OQ-48: before June 1 every game is closed, Weekly included. */
    offSeasonMessage: !admin && beforeOpening(now, zoneOf({ tz })) ? OFF_SEASON_CREATION : null,
    earliest,
    latest: SEASON_START_LAST,
    weeks: earliest == null ? [] : Array.from({ length: SEASON_START_LAST - earliest + 1 }, (_, i) => earliest + i),
    /* When each of those weeks is dealt, so the create screen can say "Tuesday, Sep 22"
     * rather than "6am that Tuesday" (Scott, 2026-12-20). */
    dealsAt: earliest == null ? {} : Object.fromEntries(
      Array.from({ length: SEASON_START_LAST - earliest + 1 }, (_, i) => earliest + i)
        .map((w) => [w, startDealAt(weekStarts, w, zoneOf({ tz }))])
        .filter(([, at]) => Number.isFinite(at))
        .map(([w, at]) => [w, new Date(at).toISOString()])
    ),
    publicLatest: admin ? null : PUBLIC_START_LAST,
    closedMessage: closed ? CREATION_CLOSED : null,
    /* OQ-52: a Weekly league once the Week 18 deal has gone out - closed to everybody. */
    weeklyClosedMessage: weeklySeasonClosed({ weekStarts, now, tz: zoneOf({ tz }) }) ? WEEKLY_CLOSED : null,
  });
}

/**
 * The commissioner moves the start - later only, and only until Week 1 is dealt (Scott,
 * 2026-11-30: "if only 10 are joined before week 1 starts... the commish can move the week
 * to start in week 2"). Also how many teams the league takes, which may not drop below the
 * teams already in it.
 */
export async function setSeasonStart(db, { leagueId, token, startWeek, maxTeams, feed, now = Date.now() }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  const league = ctx.rows.leagues[0];
  if (!["season", "table"].includes(league.mode ?? "season")) return fail(400, "Only a season league or a Weekly table has a start week.");
  /* A table's limit is its Most players a week (setTableSeats), which moves any time. */
  if (league.mode === "table" && maxTeams != null) return fail(400, "Change a weekly league's limit with Players each week.");
  if (!league.season_start_week) return fail(409, "This league was made before start weeks - deal its first week yourself.");
  if (!seasonOpening(ctx)) return fail(409, "The season has started, so the start week is fixed.", { reason: "started" });

  if (maxTeams != null) {
    const n = Number(maxTeams);
    if (!(Number.isInteger(n) && n >= SEASON_TEAMS_MIN && n <= SEASON_TEAMS_MAX)) {
      return fail(400, "A league takes " + SEASON_TEAMS_MIN + " to " + SEASON_TEAMS_MAX + " teams.");
    }
    if (n < ctx.view.teams.length) return fail(409, "The league already has " + ctx.view.teams.length + " teams.");
    const { error } = await db.from("leagues").update({ max_teams: n }).eq("id", leagueId);
    if (error) return fail(500, error.message);
  }

  if (startWeek != null && Number(startWeek) !== league.season_start_week) {
    const weekStarts = await readWeekStarts(ctx.rows.seasons[0]?.year, feed);
    const problem = startWeekProblem(startWeek, weekStarts, now, zoneOf(league));
    if (problem) return fail(400, problem);
    /* OQ-44: a Full Season commissioner cannot move the start past Week 10 either, or
     * the cut-off would be one league and one click away. A Weekly table can. */
    if ((league.mode ?? "season") === "season" && Number(startWeek) > PUBLIC_START_LAST &&
        !(await verifySiteAdmin(db, token))) {
      return fail(400, "The last week a league can start in is Week " + PUBLIC_START_LAST + ".");
    }
    const moved = await moveSeasonStart(db, ctx, leagueId, league.season_start_week, Number(startWeek), null);
    if (!moved) return fail(409, "The first week moved on while you were changing it - reloaded.", { reason: "stale" });
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

async function noteEndOfSeason(db, ctx, leagueId) {
  const id = "act_seasonend_" + (ctx.view?.currentPeriod?.number ?? 0);
  if ((ctx.view?.activityLog ?? []).some((e) => e.id === id)) return;
  const blob = JSON.parse(JSON.stringify(ctx.view));
  blob.activityLog.push({
    id,
    period: { ...blob.currentPeriod },
    periodLabel: (blob.currentPeriod.type === "playoff" ? "Playoff Round " : "Week ") + blob.currentPeriod.number,
    ts: new Date().toISOString(),
    type: "auto",
    text:
      "That was the last week of the regular season, so nothing more will be dealt " +
      "automatically. Starting the playoffs is yours - Commissioner -> Playoffs.",
  });
  await runLifecycle(db, leagueId, ctx, async () => ({ blob }));
}

/* ======================================================================== */
/*  THE COMMISSIONER'S SETTINGS, ONE SAVE EACH (OQ-41 step #10, 2026-12-11)  */
/* ======================================================================== */
/*
 * Teams, scoring and playoff settings used to go through replaceLeague: the browser sent
 * back the WHOLE league and the server made the league look like it. A screen loaded on
 * Sunday and saved on Tuesday wrote Sunday's league back; Reset League broke on it; a
 * failed one left a league weeks ahead with nothing behind it. Each of these now says
 * only the one thing it changes, and the server builds the rest from its OWN copy.
 * replaceLeague refuses every caller since.
 */

/** Write a blob built from the server's own view - never from a browser's. */
async function writeServerBlob(db, ctx, leagueId, blob) {
  await persistBlob(db, ctx.rows, blob, {
    leagueKey: ctx.rows.leagues[0].name === "Pigskin Poker (Demo League)" ? "demo" : leagueId,
    year: ctx.rows.seasons[0].year,
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

async function commissionerContext(db, leagueId, token) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx;
  if (!isCommissioner(ctx.session)) {
    return { error: fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error) };
  }
  return ctx;
}

/* OQ-47 (Scott, 2026-12-17): a Full Season league's teams are fixed from the first deal
 * on - after the champion is crowned too, until a new season begins. Removing a team deletes its row, and with it every
 * finished week's result, its standings and its stat lines - the other teams' points
 * stay, but the team simply vanishes from the season. Adding one mid-season starts it on
 * nothing. The invite already closes at the first deal (redeemInvite). */
const TEAMS_LOCKED = "The season has started, so the teams are locked in until a new season begins.";

/** Add a team by hand, for a manager with no email (OQ-35) - up to the league's cap. */
export async function addTeam(db, { leagueId, token, name }) {
  const ctx = await commissionerContext(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (seasonTeamsLocked(ctx.view)) return fail(409, TEAMS_LOCKED);
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return fail(400, "Give the team a name.");
  if (trimmed.length > 80) return fail(400, "That team name is too long.");
  const cap = seasonCap(ctx.rows.leagues[0]);
  if (!isTable(ctx.view) && ctx.view.teams.length >= cap) {
    return fail(400, "This league takes at most " + cap + " teams.");
  }
  /* A Weekly league's size counts members since 2026-12-16, sitting out included. */
  if (isTable(ctx.view) && spotsOpen(ctx.view) < 1) {
    return fail(400, "This league is full - all " + tableSeats(ctx.view) + " spots are taken.");
  }
  const blob = JSON.parse(JSON.stringify(ctx.view));
  blob.teams.push({
    id: uid("team"),
    name: trimmed,
    roster: null,
    cumulative: emptyCumulative(),
    playoffCumulative: emptyCumulative(),
  });
  return writeServerBlob(db, ctx, leagueId, blob);
}

/** Remove one team - exactly what the old whole-league save did to it, and nothing else. */
export async function removeTeam(db, { leagueId, token, teamId }) {
  const ctx = await commissionerContext(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!ctx.view.teams.some((t) => t.id === teamId)) return fail(404, "Unknown team.");
  if (seasonTeamsLocked(ctx.view)) return fail(409, TEAMS_LOCKED);
  /* Its people go with it, as a Weekly removal does (removeFromTable). Left for the
   * database, league_members.team_id would be set null on a MANAGER row, which its check
   * constraint forbids - so removing any team somebody had actually joined failed
   * outright (found 2026-12-17). A commissioner on it stays commissioner, teamless. */
  const uuid = teamRow(ctx.rows, teamId)?.id;
  await saveCopy(db, leagueId, "team_removed", teamRow(ctx.rows, teamId)?.name ?? null);
  if (uuid) {
    const { data: on } = await db.from("league_members").select("id, role").eq("league_id", leagueId).eq("team_id", uuid);
    const managers = (on ?? []).filter((m) => m.role !== "commissioner").map((m) => m.id);
    const comms = (on ?? []).filter((m) => m.role === "commissioner").map((m) => m.id);
    if (managers.length) {
      const { error: e1 } = await db.from("league_members").delete().in("id", managers);
      if (e1) return fail(500, e1.message);
    }
    if (comms.length) {
      const { error: e2 } = await db.from("league_members").update({ team_id: null }).in("id", comms);
      if (e2) return fail(500, e2.message);
    }
  }
  const blob = JSON.parse(JSON.stringify(ctx.view));
  blob.teams = blob.teams.filter((t) => t.id !== teamId);
  delete blob.schemes[teamId];
  delete blob.statsEntry[teamId];
  blob.playoffConfig.activeTeamIds = (blob.playoffConfig.activeTeamIds || []).filter((id) => id !== teamId);
  return writeServerBlob(db, ctx, leagueId, blob);
}

/* The phases in which a week is being played, so a scoring change waits for the next
 * deal. In pre-deal nothing has been dealt under the old values; after the season's last
 * finalize nothing is left to score. */
const SCORING_WAITS_IN = new Set(["dealt", "schemes-processed", "stats"]);

/** A commissioner's scoring, checked field by field and built only from known keys. */
function cleanScoring(config) {
  if (!config || typeof config !== "object") return { error: "Which scoring?" };
  const out = {};
  for (const key of Object.keys(DEFAULT_SCORING)) {
    const raw = config[key] ?? DEFAULT_SCORING[key];
    const n = Number(raw);
    if (!Number.isFinite(n)) return { error: "Every scoring value has to be a number." };
    if (/YardsPerPoint$|^yardsPerPoint$/.test(key) && n <= 0) {
      return { error: "Yards per point has to be more than 0." };
    }
    out[key] = n;
  }
  return { config: out };
}

/**
 * Save the league's scoring. FROM THE NEXT WEEK DEALT (Scott, 2026-11-26, confirmed
 * 2026-12-11: "yes build it that way"): a change saved while a week is being played is
 * parked in `seasons.scoring_next` and the next deal puts it in force, so every team
 * plays a whole week under the values it started with, and a finished week never moves.
 * Saved with no week in play, it applies at once.
 */
export async function setScoring(db, { leagueId, token, config }) {
  const ctx = await commissionerContext(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (ctx.rows.leagues[0].mode === "lastdigit") return fail(400, "Last Digit has no scoring settings.");
  const clean = cleanScoring(config);
  if (clean.error) return fail(400, clean.error);
  const season = ctx.rows.seasons[0];
  const waits = SCORING_WAITS_IN.has(ctx.period?.phase);
  const same = JSON.stringify(clean.config) === JSON.stringify(cleanScoring(season.scoring_config).config);
  const update = waits
    ? { scoring_next: same ? null : clean.config }
    : { scoring_config: clean.config, scoring_next: null };
  const { error } = await db.from("seasons").update(update).eq("id", season.id);
  if (error) return fail(500, error.message);
  if (!same || !waits) {
    await db.from("events").insert({
      season_id: season.id,
      period_id: ctx.period?.id ?? null,
      type: "rules",
      text: waits
        ? "The commissioner changed the scoring. It starts with the next deal - this week keeps the scoring it was dealt under."
        : "The commissioner changed the scoring.",
    });
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Playoff settings - the start week, the bracket size and the ladder. The engine's own
 * checks (savePlayoffSettings), plus one more from Scott's settings table (plan section
 * 5): THE START WEEK IS FIXED ONCE THE SEASON BEGINS. Except that a league with no start
 * week may still SET one, because an unset week means the playoffs never start
 * (OQ-16) - and a site admin can still move it, from Tools.
 */
async function playoffSettingsWith(db, ctx, leagueId, { startNflWeek, bracketSize, advancement }, { admin = false } = {}) {
  if (isTable(ctx.view) || ctx.rows.leagues[0].mode === "lastdigit") return fail(400, "This league has no playoffs.");
  if (isNflPlayoffs(ctx.view)) return fail(400, "This league's rounds are the NFL's - change its format instead.");
  const next = savePlayoffSettings(ctx.view, { startNflWeek, bracketSize, advancement });
  if (next.error) return fail(409, next.error);
  const was = ctx.view.playoffConfig?.startNflWeek ?? null;
  const now = next.playoffConfig.startNflWeek;
  /* OQ-51 (Scott, 2026-12-20): THE WHOLE PLAYOFF SETUP is fixed from the first deal, not
   * just the start week - "a team that was in playoffs or on the outside looking in could
   * potentially be in or out with an edit. Right before playoffs too." The one gap left
   * is OQ-16's: a league that never set a start week would never have playoffs, so its
   * commissioner may still SET that week once - but not touch who gets in or how they
   * advance. A site admin can change any of it, from Tools. */
  /* A commissioner's playoffs start in Week 14 to 18 and are over by Week 18 (Scott,
   * 2026-12-20, src/engine/playoffFormats.js). A site admin is held only to the engine's
   * checks, so Tools can still fix any league. */
  if (!admin && now != null) {
    const plan = playoffPlanProblem(now, next.playoffConfig.advancement);
    if (plan) return fail(400, plan);
  }
  if (!admin && !seasonOpening(ctx)) {
    if (was != null) {
      return fail(409, PLAYOFFS_LOCKED, { reason: "started" });
    }
    const pc = ctx.view.playoffConfig || {};
    const sameBracket = next.playoffConfig.bracketSize === pc.bracketSize &&
      JSON.stringify(next.playoffConfig.advancement) === JSON.stringify(pc.advancement);
    if (!sameBracket) {
      return fail(409, "The season has started, so who makes the playoffs and how they advance are fixed. Only the start week can still be set.", { reason: "started" });
    }
  }
  const { error } = await db.from("seasons").update({
    playoff_start_nfl_week: now,
    playoff_bracket_size: next.playoffConfig.bracketSize,
    playoff_advancement: next.playoffConfig.advancement,
  }).eq("id", ctx.rows.seasons[0].id);
  if (error) return fail(500, error.message);
  return good({ view: await freshView(db, leagueId, ctx), was, now });
}

export async function setPlayoffSettings(db, { leagueId, token, startNflWeek, bracketSize, advancement }) {
  const ctx = await commissionerContext(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const out = await playoffSettingsWith(db, ctx, leagueId, { startNflWeek, bracketSize, advancement });
  if (out.status !== 200) return out;
  return good({ view: out.body.view });
}

/**
 * Grab Bag - Playoffs (OQ-55): how many teams the league takes and how many go through each
 * round - [8, 6, 4, 2, 1] - and which round it starts in. The commissioner's until the first deal, like every league's
 * playoff setup (OQ-51), and never smaller than the teams already in.
 */
export async function setPlayoffsFormat(db, { leagueId, token, format, startRound = null, feed, now = Date.now() }) {
  const ctx = await commissionerContext(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isNflPlayoffs(ctx.view)) return fail(400, "Only a Grab Bag - Playoffs league has a format.");
  if (!isSeasonOpening(ctx.view)) return fail(409, "The first rosters are out, so the format is fixed.", { reason: "started" });
  const from = startRoundOf(ctx.view);
  const round = startRound ?? from;
  if (!START_ROUNDS.includes(round)) return fail(400, "A playoffs league starts in the Wild Card or the Divisional round.");
  const problem = playoffFormatProblem(format, round);
  if (problem) return fail(400, problem);
  if (round < from) {
    const tz = zoneOf(ctx.rows.leagues[0]);
    const { rounds } = playoffsCreation({ weekStarts: await readWeekStarts(ctx.rows.seasons[0].year, feed), now, tz, opensAt: 0 });
    if (!rounds.some((r) => r.number === round)) return fail(409, "The Wild Card rosters have already gone out.", { reason: "started" });
  }
  if (format[0] < ctx.view.teams.length) return fail(409, "The league already has " + ctx.view.teams.length + " teams.");
  const error = await writePlayoffsFormat(db, { leagueId, season: ctx.rows.seasons[0].id, period: ctx.period.id, format, startRound: round });
  if (error) return fail(500, error.message);
  return good({ view: await freshView(db, leagueId, ctx) });
}

const PLAYOFFS_LOCKED = "The season has started, so the playoff settings are fixed for the season.";

/** The same settings from the admin console's Tools tab, start week included at any time. */
export async function adminSetPlayoffSettings(db, { accountToken, leagueId, startNflWeek, bracketSize, advancement }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no playoffs.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  const out = await playoffSettingsWith(db, ctx, leagueId, { startNflWeek, bracketSize, advancement }, { admin: true });
  if (out.status !== 200) return out;
  await adminNote(db, {
    admin, ctx, leagueId,
    action: "playoffSettings",
    text: out.body.was === out.body.now
      ? "A Week to Week admin changed the playoff settings."
      : "A Week to Week admin set the playoffs to start in NFL week " + (out.body.now ?? "(none)") + ".",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * The standings ladder (OQ-51, Scott 2026-12-20): what each finishing place is worth.
 * Chosen when the league is made, and the commissioner may change it until the first
 * deal - then it is fixed for the season, because a week already paid under one ladder
 * and the next under another is exactly the unfairness Scott closed. A renewed season
 * opens it again until its own first deal. A Full Season league only: Weekly keeps a
 * tally of weeks won, and Last Digit has no standings points.
 */
async function standingsLadderWith(db, ctx, { kind, custom }) {
  const league = ctx.rows.leagues[0];
  if ((league.mode ?? "season") !== "season") return { error: fail(400, "Only a Full Season league has standings points.") };
  const places = league.max_teams ?? LADDER_MAX_PLACES;
  const clean = cleanLadder(kind, custom, places);
  if (clean.error) return { error: fail(400, clean.error) };
  const season = ctx.rows.seasons[0];
  const { error } = await db.from("seasons")
    .update({ standings_ladder: clean.kind, standings_points_override: clean.custom })
    .eq("id", season.id);
  if (error) return { error: fail(500, error.message) };
  const teams = Math.max(ctx.view.teams.length, 1);
  return { words: LADDER_LABELS[clean.kind] + " (" + ladderFor(clean.kind, clean.custom, clean.kind === LADDER.CUSTOM ? places : teams).join(", ") + ")" };
}

export async function setStandingsLadder(db, { leagueId, token, kind, custom }) {
  const ctx = await commissionerContext(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if ((ctx.rows.leagues[0].mode ?? "season") === "season" && !seasonOpening(ctx)) {
    return fail(409, "The season has started, so the standings points are fixed for the season.", { reason: "started" });
  }
  const out = await standingsLadderWith(db, ctx, { kind, custom });
  if (out.error) return out.error;
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    period_id: ctx.period?.id ?? null,
    type: "rules",
    text: "The commissioner set the standings points: " + out.words + ". They are fixed once the first week is dealt.",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/** The same from the admin console's Tools tab, at any time - for fixing a league. */
export async function adminSetStandingsLadder(db, { accountToken, leagueId, kind, custom }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no standings points.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  const out = await standingsLadderWith(db, ctx, { kind, custom });
  if (out.error) return out.error;
  await adminNote(db, {
    admin, ctx, leagueId,
    action: "standingsLadder",
    text: "A Week to Week admin set the standings points: " + out.words + ". Weeks already scored keep what they were paid.",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/* replaceLeague - the whole-league save - is GONE since 2026-12-11 (OQ-41 step #10).
 * Nothing a browser sends can rewrite a whole league any more; see the block above. */

/* ======================================================================== */
/*  SITE ADMIN - the head-coach list                                        */
/* ======================================================================== */
/*
 * The only operations in this file that are not scoped to one league, and the only ones
 * authorized by anything other than a `league_members` row. They exist because
 * `player_pool` is shared by every league and its 32 Coach rows are one fact about the
 * NFL rather than 32 decisions each league gets to make - issue #40, and the reasoning
 * is written out at the top of server/coaches.js.
 *
 * Every one of them takes an ACCOUNT token, like createLeague and myLeagues, because
 * there is no league to resolve a role against.
 */

/** Everything the coaches screen needs to read the whole picture. */
async function coachTables(db) {
  /* PAGED, because the live coach rows are 32 per league across EVERY league: past ~31
   * leagues one read would stop at PostgREST's 1000 rows and a rename would silently skip
   * the leagues it never saw. See src/storage/selectAll.js. */
  const [template, leagues, coaches] = await Promise.all([
    selectAll(() => db.from("player_pool").select("legacy_id, name, nfl_team").eq("position", "Coach").order("legacy_id")),
    selectAll(() => db.from("leagues").select("id, name").order("id")),
    selectAll(() =>
      db.from("players").select("id, league_id, name, nfl_team, retired")
        .eq("position", "Coach").eq("active", true).order("id")
    ),
  ]);
  for (const r of [template, leagues, coaches]) {
    if (r.error) throw new Error(r.error.message);
  }
  return {
    templateRows: template.data ?? [],
    leagueRows: coaches.data ?? [],
    leagueNames: new Map((leagues.data ?? []).map((l) => [l.id, l.name])),
  };
}

/**
 * Am I a site admin?
 *
 * Answers for the CALLER ALONE and never lists anybody. That is what lets `site_admins`
 * be unreadable from the browser: the client needs one boolean to decide whether to
 * draw the Admin pill, not the table.
 *
 * Not folded into `whoami`, which resolves a role inside one league and would then need
 * a league it does not have.
 */
export async function adminWhoami(db, { accountToken }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, AUTH_ERRORS.noSession.error);
  const admin = await verifySiteAdmin(db, accountToken);
  /* The admin console's only signal (Scott, 2026-11-30 - no emails): how many problems
   * the hourly checker has open, for the count on the Admin button. Admins only. */
  let openProblems = 0;
  let newFeedback = 0;
  let chatReports = 0;
  let champFlags = 0;
  if (admin) {
    const { count } = await db.from("league_alerts")
      .select("id", { count: "exact", head: true }).is("resolved_at", null);
    openProblems = count ?? 0;
    // And the Feedback tab's notes nobody has marked done (2026-12-15).
    newFeedback = await newFeedbackCount(db);
    // And chat messages a member reported (OQ-49, 2026-12-17).
    chatReports = await openChatReportCount(db);
    /* Beat the Champ usernames that look doubtful. */
    champFlags = await champFlagCount(db);
  }
  return good({ admin: !!admin, email: user.email ?? null, ...(admin ? { openProblems, newFeedback, chatReports, champFlags } : {}) });
}

/** The 32 teams, the master name for each, and wherever a league disagrees. */
export async function listCoaches(db, { accountToken }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  const tables = await coachTables(db);
  return good(summarizeCoaches(tables));
}

/**
 * Set one team's head coach, everywhere.
 *
 * The template so new leagues are born right, and every existing league's live Coach row
 * so the season being played right now is right too. Reaching into another league's
 * `players` rows is a boundary this app otherwise never crosses; server/coaches.js
 * carries the argument for why a coach NAME is the one thing on the far side of it, and
 * the short version is that nothing scores off it.
 *
 * ONE CAVEAT WORTH KNOWING, because it will look like a bug. A commissioner with the
 * league already open on his screen holds a whole copy of the pool, and his next save
 * writes it back - old coach name included. He sees the new name as soon as he reloads,
 * and pressing it again fixes it. That is the same last-writer-wins the pool has always
 * had for a name (see replaceLeague); it is not worth a version column for a field that
 * cannot affect a point.
 */
export async function setCoach(db, { accountToken, team, name }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);

  const tables = await coachTables(db);
  const plan = planCoachUpdate({ team, name, ...tables });
  if (plan.error) return fail(400, plan.error);

  if (plan.template) {
    const { error } = await db
      .from("player_pool").update({ name: plan.report.name })
      .eq("legacy_id", plan.template.legacy_id);
    if (error) return fail(500, "Updating the shared pool failed: " + error.message);
  }

  if (plan.updates.length) {
    /* One statement for every league at once. The rows differ only in the column being
     * set, so there is nothing to upsert row by row - and an update by id list cannot
     * touch anything the plan did not choose. */
    const { error } = await db
      .from("players").update({ name: plan.report.name })
      .in("id", plan.updates.map((u) => u.id));
    if (error) return fail(500, "Updating the leagues failed: " + error.message);
  }

  const after = await coachTables(db);
  return good({ report: plan.report, ...summarizeCoaches(after) });
}

/**
 * Push the whole master list into every league.
 *
 * The one-press fix for a league that was born wrong - it is 32 setCoach calls with the
 * names already in the template, so it changes nothing that already agrees and reports
 * every league it could not touch. Nothing here reads a feed: the list is the admin's.
 */
export async function syncCoaches(db, { accountToken }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);

  const tables = await coachTables(db);
  const ids = [];
  const byName = new Map();
  const skipped = [];
  const teamsChanged = [];

  for (const team of NFL_TEAM_NAMES) {
    const tpl = tables.templateRows.find((r) => r.nfl_team === team);
    if (!tpl) {
      skipped.push({ team, reason: "the shared pool has no coach for this team" });
      continue;
    }
    const plan = planCoachUpdate({ team, name: tpl.name, ...tables });
    if (plan.error) {
      skipped.push({ team, reason: plan.error });
      continue;
    }
    for (const u of plan.updates) {
      ids.push(u.id);
      byName.set(u.id, tpl.name);
    }
    if (plan.updates.length) teamsChanged.push({ team, name: tpl.name, count: plan.updates.length });
    for (const s of plan.report.skipped) skipped.push({ team, ...s });
  }

  /* Grouped by the name being written, so this is at most 32 statements rather than one
   * per row - and usually far fewer, because most teams already agree everywhere. */
  const groups = new Map();
  for (const id of ids) {
    const n = byName.get(id);
    if (!groups.has(n)) groups.set(n, []);
    groups.get(n).push(id);
  }
  for (const [n, list] of groups) {
    const { error } = await db.from("players").update({ name: n }).in("id", list);
    if (error) return fail(500, "Updating the leagues failed: " + error.message);
  }

  const after = await coachTables(db);
  return good({
    report: { rowsUpdated: ids.length, teamsChanged, skipped },
    ...summarizeCoaches(after),
  });
}

/* ======================================================================== */
/*  SITE ADMIN - the step buttons, one league at a time                     */
/* ======================================================================== */
/*
 * The admin console, part 2 (docs/PLAN-AUTOMATIC-LEAGUES.md step 4, OQ-41 section 6).
 * Scott and Kyle press Deal, Process Schemes, Pull Stats, Refresh Pool or Finalize in a
 * league they may not belong to, or put back a week the clock skipped.
 *
 * NOTHING NEW IS WRITTEN HERE. Each step is the SAME function the commissioner's button
 * and the clock run - applyDeal, applyProcessSchemes, applyFinalize, runPoolRefresh,
 * runStatsPull through the same `guard` (phase and version) and the same runLifecycle
 * claim, so an admin pressing Deal at the moment the clock deals is the Week 12 race's
 * exact situation and is refused the same way: one of them deals, the other is told the
 * week moved on. The only differences are who is allowed (`verifySiteAdmin` instead of
 * a commissioner's membership) and one phrase in the activity log.
 *
 * EVERY PRESS IS RECORDED in `admin_actions` with the admin's email, whether it worked
 * or not - server-only, because the league's own activity log is read by its managers
 * and says only "a Week to Week admin". A failed record never stops the step: the
 * league's activity log already has the line that matters.
 */

export const ADMIN_STEPS = ["deal", "processSchemes", "pullStats", "refreshPool", "finalize", "repairWeek", "refreshKickoffs"];

/**
 * When this league's lineups lock - an ADMIN tool since 2026-12-10 (Scott: "each league
 * automatic and no commissioner can change that", with the tool kept for him and Kyle to
 * fix a specific league). Every league plays `gametime` - each player at his own kickoff
 * - unless an admin switches it from the console's Tools tab. Commissioners have no way
 * to change it (OQ-41 d).
 *
 * Not phase-gated: it is a league rule rather than a move in the week, and takes effect
 * at once - switching to `weekly` after the week's first kickoff locks every lineup
 * immediately. It never touches a manual lock. One line in the league's activity log
 * says an admin changed it; admin_actions says which.
 */
export async function adminSetLineupLock(db, { accountToken, leagueId, mode }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  if (!leagueId || typeof leagueId !== "string") return fail(400, "Which league?");
  if (!LINEUP_LOCK_MODES.includes(mode)) {
    return fail(400, "A lineup lock is either '" + LINEUP_LOCK_MODES.join("' or '") + "'.");
  }
  let ctx;
  try {
    ctx = await systemContext(db, leagueId);
  } catch (e) {
    if (/uuid/i.test(e.message)) return fail(404, "League not found.");
    throw e;
  }
  if (ctx.error) return ctx.error;
  if ((ctx.rows.leagues[0].mode ?? "season") === "lastdigit") return fail(400, "Last Digit has no lineups.");
  const season = ctx.rows.seasons[0];
  if (!season) return fail(404, "This league has no season.");
  const before = normalizeLineupLock(season.lineup_lock);
  if (before !== mode) {
    const { error } = await db
      .from("seasons")
      .update({ lineup_lock: mode, version: (season.version ?? 1) + 1 })
      .eq("id", season.id);
    if (error) return fail(500, error.message);
    const words = mode === LINEUP_LOCK.WEEKLY
      ? "every lineup locks at the week's first kickoff"
      : "each player locks at his own kickoff";
    await db.from("events").insert({
      season_id: season.id,
      period_id: ctx.period?.id ?? null,
      type: "auto",
      text: "A Week to Week admin changed the lineup lock: " + words + ".",
    });
    await recordAdminAction(db, {
      league_id: leagueId,
      admin_email: admin.email.trim().toLowerCase(),
      action: "lineupLock:" + mode,
      ok: true,
      message: "Lineup lock - " + before + " -> " + mode,
    });
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * The league's three clock switches, as a site admin (Scott, 2026-12-10, OQ-41).
 *
 * Every league runs on the clock and no commissioner can turn it off: the switches came
 * off his screen in this change, and they were never his to keep once the clock was the
 * rule. They are NOT deleted - he and Kyle keep them here, per league, to stop one that
 * has gone wrong, or to put an older league (made before start weeks, born with them
 * off) onto the clock.
 *
 *   processSchemes - schemes processed at the deadline (Thursday 3am, Wednesday 3am in
 *                    a week with a Wednesday game)
 *   advanceWeek    - the week finalized and the next dealt on Tuesday morning
 *   pullStats      - stats pulled from the feed every three hours
 *
 * Each is optional; only what is sent changes. The league's activity log says an admin
 * changed it, and never which one - admin_actions records that.
 */
const CLOCK_SWITCHES = [
  ["processSchemes", "auto_process_schemes", "process schemes at the deadline"],
  ["advanceWeek", "auto_advance_week", "finalize and deal on Tuesday morning"],
  ["pullStats", "auto_pull_stats", "pull stats every 3 hours"],
];

export async function adminSetClock(db, { accountToken, leagueId, ...wanted }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  if (!leagueId || typeof leagueId !== "string") return fail(400, "Which league?");
  let ctx;
  try {
    ctx = await systemContext(db, leagueId);
  } catch (e) {
    if (/uuid/i.test(e.message)) return fail(404, "League not found.");
    throw e;
  }
  if (ctx.error) return ctx.error;
  const league = ctx.rows.leagues[0];
  if ((league.mode ?? "season") === "lastdigit") return fail(400, "Last Digit has no weekly clock.");

  const patch = {};
  const said = [];
  for (const [key, column, words] of CLOCK_SWITCHES) {
    const value = wanted[key];
    if (value === undefined) continue;
    if (typeof value !== "boolean") return fail(400, "Each switch must be true or false.");
    if (Boolean(league[column]) === value) continue;
    patch[column] = value;
    said.push((value ? "on" : "off") + " - " + words);
  }
  if (said.length) {
    const { error } = await db.from("leagues").update(patch).eq("id", leagueId);
    if (error) return fail(500, error.message);
    const season = ctx.rows.seasons[0];
    if (season) {
      await db.from("events").insert({
        season_id: season.id,
        period_id: ctx.period?.id ?? null,
        type: "auto",
        text: "A Week to Week admin changed the league's clock: " + said.join("; ") + ".",
      });
    }
    await recordAdminAction(db, {
      league_id: leagueId,
      admin_email: admin.email.trim().toLowerCase(),
      action: "clock",
      ok: true,
      message: "Clock - " + said.join("; "),
    });
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

const COACH_RESULTS = ["Win", "Tie", "Loss"];
const pts = (n) => (Math.round(Number(n || 0) * 10) / 10).toFixed(1);

/**
 * Correct one starter's stat line, as a site admin (Scott, 2026-12-01). Once commissioners
 * stop typing stats (OQ-41) this is how a wrong number is put right: a figure the feed has
 * wrong and never fixes, a player it is missing, or a pull that never ran.
 *
 * THE WEEK BEING PLAYED ONLY - rosters locked, not yet finalized - because stats are keyed
 * by slot and a finished week's numbers have already become standings. Correcting a
 * finished week is the "until Thursday 3am" job in docs/PLAN-AUTOMATIC-LEAGUES.md.
 *
 * A correction is a hand-set line ('manual'), so the three-hourly pull keeps it and only
 * records the feed's opinion beside it. `revert` hands the line back to the feed: its
 * last numbers go in at once if it has any, and the next pull takes over either way.
 *
 * SHOWN, NOT HIDDEN: one line in the league's own activity log with the player and the
 * points before and after, saying "a Week to Week admin"; which admin is in admin_actions.
 */
export async function adminStatLine(db, { accountToken, leagueId, teamId, slot, line = null, revert = false }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  if (!leagueId || typeof leagueId !== "string") return fail(400, "Which league?");
  let ctx;
  try {
    ctx = await systemContext(db, leagueId);
  } catch (e) {
    if (/uuid/i.test(e.message)) return fail(404, "League not found.");
    throw e;
  }
  if (ctx.error) return ctx.error;
  if ((ctx.rows.leagues[0].mode ?? "season") === "lastdigit") return fail(400, "Last Digit has no stat lines.");
  if (!ctx.period || !["schemes-processed", "stats"].includes(ctx.period.phase) || !ctx.period.roster_locked) {
    return fail(409, "Stats can be corrected once schemes have run and rosters are locked, and until the week is finalized.", { reason: "phase" });
  }
  if (!STARTER_SLOTS.includes(slot)) return fail(400, "Pick one of the six starting slots.");
  const team = teamRow(ctx.rows, teamId);
  const viewTeam = ctx.view.teams.find((t) => t.id === teamId);
  if (!team || !viewTeam) return fail(404, "Unknown team.");
  const playerId = viewTeam.roster?.starters?.[slot] ?? null;
  const player = playerId ? ctx.view.playerPool.find((p) => p.id === playerId) : null;
  if (!player) return fail(409, "Nobody is in that slot this week.");
  const position = player.position;

  const existing = ctx.rows.stat_lines.find(
    (s) => s.period_id === ctx.period.id && s.team_id === team.id && s.slot === slot
  );
  let fields;
  if (revert) {
    if (!existing || existing.source !== "manual") return fail(409, "That line is already the stats feed's.", { reason: "not-manual" });
    /* The feed's view of the line goes in: its last numbers, or - when it has reported
     * nothing for him - an empty line, which scores 0 until a pull fills it. Keeping the
     * admin's numbers under a "feed" label would leave them standing for good if the feed
     * never reports him (a player who did not play). */
    fields = { source: "feed", yards: null, tds: null, coach_result: existing.feed_coach_result ?? null };
    for (const f of SPLIT_STAT_FIELDS) fields[SPLIT_COLUMN[f]] = existing[FEED_COLUMN[f]] ?? null;
  } else {
    if (!line || typeof line !== "object") return fail(400, "Send the corrected line.");
    if (position === "Coach") {
      if (line.result != null && !COACH_RESULTS.includes(line.result)) return fail(400, "A coach's result is Win, Tie or Loss.");
    } else {
      for (const f of SPLIT_STAT_FIELDS) {
        const v = line[f];
        if (v === "" || v == null) continue;
        if (!Number.isInteger(Number(v))) return fail(400, "Each box takes a whole number.");
      }
    }
    fields = position === "Coach"
      ? { ...splitColumnsFor(null), yards: null, tds: null, coach_result: line.result ?? null, source: "manual" }
      : { ...splitColumnsFor(line), yards: null, tds: null, coach_result: null, source: "manual" };
  }

  const before = roundPoints(computeStarterPoints(ctx.view, ctx.view.statsEntry?.[teamId]?.[slot] ?? null, position));
  const written = await writeStatLine(db, ctx, leagueId, team, teamId, slot, fields);
  if (written) return written;
  const view = await freshView(db, leagueId, ctx);
  const after = roundPoints(computeStarterPoints(view, view.statsEntry?.[teamId]?.[slot] ?? null, position));

  const label = periodTitle(view);
  const text = revert
    ? "Stat correction: " + player.name + " (" + viewTeam.name + "), " + label + ", handed back to the stats feed" +
      (after !== before ? " - " + pts(before) + " -> " + pts(after) + " points." : ".")
    : "Stat correction by a Week to Week admin: " + player.name + " (" + viewTeam.name + "), " + label + ", " +
      pts(before) + " -> " + pts(after) + " points.";
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    period_id: ctx.period.id,
    type: "correction",
    text,
  });
  await recordAdminAction(db, {
    league_id: leagueId,
    admin_email: admin.email.trim().toLowerCase(),
    action: revert ? "statRevert" : "statCorrection",
    ok: true,
    message: text,
  });
  return good({ view: await freshView(db, leagueId, ctx), before, after, text });
}

/* ----------------------- locks and live numbers (#8b) ----------------------- */

/* Off the commissioner's screen since 2026-12-11 (OQ-41, step #8b; Scott: "stats are auto,
 * kyle and I if we need to adjust a stat have the power in our admin tools, the
 * commissioners do not"). None of the three is pressed in an ordinary week: processing
 * schemes locks the rosters, each player locks at his own kickoff, and the live numbers
 * are a per-league display switch. They are here to fix a league. Like every admin
 * switch, the league's activity log says "a Week to Week admin" and admin_actions says
 * which one. */

/** The checks every one-league admin switch starts with. */
async function adminLeagueContext(db, accountToken, leagueId, lastDigitWords) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return { error: fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error) };
  if (!leagueId || typeof leagueId !== "string") return { error: fail(400, "Which league?") };
  let ctx;
  try {
    ctx = await systemContext(db, leagueId);
  } catch (e) {
    if (/uuid/i.test(e.message)) return { error: fail(404, "League not found.") };
    throw e;
  }
  if (ctx.error) return { error: ctx.error };
  if ((ctx.rows.leagues[0].mode ?? "season") === "lastdigit") return { error: fail(400, lastDigitWords) };
  return { admin, ctx };
}

/** One line in the league's activity log, and who it was in admin_actions. */
async function adminNote(db, { admin, ctx, leagueId, action, text }) {
  const season = ctx.rows.seasons[0];
  if (season) {
    await db.from("events").insert({
      season_id: season.id,
      period_id: ctx.period?.id ?? null,
      type: "auto",
      text,
    });
  }
  await recordAdminAction(db, {
    league_id: leagueId,
    admin_email: admin.email.trim().toLowerCase(),
    action,
    ok: true,
    message: text,
  });
}

/**
 * Lock or unlock the week's rosters, as a site admin. `locked` says which - not a toggle,
 * so a second press of a stale screen cannot undo the first.
 *
 * Locked is what lets stats in (OQ-E: stats are keyed by slot, so a lineup change after a
 * number lands would move it to a different player). Processing schemes locks them by
 * itself; unlocking is for putting a lineup right before the stats go in.
 */
export async function adminSetRosterLock(db, { accountToken, leagueId, locked }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no rosters to lock.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  if (typeof locked !== "boolean") return fail(400, "locked must be true or false.");
  if (!ctx.period) return fail(404, "This league has no current week.");
  const bad = guard(ctx, "setRosterLock", null, []);
  if (bad) return bad;
  if (Boolean(ctx.period.roster_locked) !== locked) {
    const { data, error } = await db
      .from("periods")
      .update({ roster_locked: locked, version: ctx.period.version + 1 })
      .eq("id", ctx.period.id)
      .eq("version", ctx.period.version)
      .select("id");
    if (error) return fail(500, error.message);
    if (!data?.length) return fail(409, "Someone else just updated the league - reloaded.", { reason: "stale" });
    await adminNote(db, {
      admin, ctx, leagueId,
      action: locked ? "rosterLock" : "rosterUnlock",
      text: "A Week to Week admin " + (locked ? "locked" : "unlocked") + " the rosters for " + periodWords(ctx.period) + ".",
    });
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Lock or unlock one player on one roster by hand, as a site admin. The manual half of the
 * lineup lock: a player locks at his own kickoff whatever this says, and a manual lock
 * holds him before it. `locked` says which.
 */
export async function adminSetPlayerLock(db, { accountToken, leagueId, teamId, playerId, locked }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no lineups.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  if (typeof locked !== "boolean") return fail(400, "locked must be true or false.");
  if (!ctx.period) return fail(404, "This league has no current week.");
  const bad = guard(ctx, "setPlayerLock", null, []);
  if (bad) return bad;
  const team = teamRow(ctx.rows, teamId);
  const player = playerRow(ctx.rows, playerId);
  const row = ctx.rows.roster_slots.find(
    (r) => r.period_id === ctx.period.id && r.team_id === team?.id && r.player_id === player?.id
  );
  if (!row) return fail(404, "That player isn't on that roster.");
  if (Boolean(row.locked) !== locked) {
    const { error } = await db
      .from("roster_slots")
      .update({ locked, version: row.version + 1 })
      .eq("id", row.id);
    if (error) return fail(500, error.message);
    await adminNote(db, {
      admin, ctx, leagueId,
      action: locked ? "playerLock" : "playerUnlock",
      text: "A Week to Week admin " + (locked ? "locked " : "unlocked ") + player.name + " on " + team.name + ".",
    });
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * OQ-42's live, unofficial in-game numbers, on or off for one league, as a site admin.
 * Display only - nothing scores from them (see server/liveStats.js).
 */
export async function adminSetLiveStats(db, { accountToken, leagueId, enabled }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no live numbers.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  if (typeof enabled !== "boolean") return fail(400, "enabled must be true or false.");
  if (Boolean(ctx.rows.leagues[0].live_stats) !== enabled) {
    const { error } = await db.from("leagues").update({ live_stats: enabled }).eq("id", leagueId);
    if (error) return fail(500, error.message);
    await adminNote(db, {
      admin, ctx, leagueId,
      action: enabled ? "liveStatsOn" : "liveStatsOff",
      text: "A Week to Week admin turned live in-game numbers " + (enabled ? "on" : "off") + ".",
    });
  }
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Correct which NFL week this league's current week plays, as a site admin (OQ-41, #8c).
 * Blank (null) unmaps it. The kickoff times come with it - see setNflWeekWith.
 */
export async function adminSetNflWeek(db, { accountToken, leagueId, nflWeek, feed }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no NFL week to set here - it runs from its start week.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  if (!ctx.period) return fail(404, "This league has no current week.");
  const before = ctx.period.nfl_week ?? null;
  const out = await setNflWeekWith(db, leagueId, ctx, nflWeek, null, feed);
  if (out.status === 200) {
    const after = out.body.view?._meta?.nflWeek ?? null;
    if (after !== before) {
      await adminNote(db, {
        admin, ctx, leagueId,
        action: "nflWeek",
        text: "A Week to Week admin set " + periodWords(ctx.period) + " to " +
          (after == null ? "no NFL week" : "NFL week " + after) + (before == null ? "." : " (it was NFL week " + before + ")."),
      });
      return good({ view: await freshView(db, leagueId, ctx) });
    }
  }
  return out;
}

const POOL_POSITIONS = ["QB", "RB", "WR", "TE", "Coach"];
const POOL_STATUSES = ["Active", "OUT", "IR", "BYE"];

/**
 * Change one league's player pool, as a site admin. The commissioner's Player Pool tab,
 * moved to Tools on 2026-12-11 (OQ-41, step #8c). `action` is one of:
 *   add     - { name, position, team }: a player the feed does not have. Saved as source
 *             'manual', so the pool refresh never retires him; the stats pull will not
 *             find him either, so his numbers are a Stat Correction.
 *   status  - { playerId, status }: Active, OUT, IR or BYE. Marked as set by hand, so the
 *             refresh leaves it.
 *   rename  - { playerId, name, team }
 *   restore - { playerId }: a player a refresh retired, back in the pool and Active.
 *   delete  - { playerId }: gone, and off every roster and scheme that named him.
 * Each is the same edit the commissioner's screen made through the whole-league save,
 * written the same way, so the pool's provenance rules (server/pool.js) are unchanged.
 */
export async function adminPoolPlayer(db, { accountToken, leagueId, action, playerId, name, position, team, status }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no player pool.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  const blob = JSON.parse(JSON.stringify(ctx.view));
  const clean = (s) => (typeof s === "string" ? s.trim() : "");
  let player = null;
  if (action !== "add") {
    player = blob.playerPool.find((p) => p.id === playerId);
    if (!player) return fail(404, "That player isn't in this league's pool.");
  }
  let text;
  if (action === "add") {
    if (!clean(name) || !clean(team)) return fail(400, "A player needs a name and an NFL team.");
    if (!POOL_POSITIONS.includes(position)) return fail(400, "Position is QB, RB, WR, TE or Coach.");
    const id = uid("pl");
    blob.playerPool.push({ id, name: clean(name), position, team: clean(team).toUpperCase(), status: "Active" });
    text = "A Week to Week admin added " + clean(name) + " (" + position + ", " + clean(team).toUpperCase() + ") to the player pool.";
  } else if (action === "status") {
    if (!POOL_STATUSES.includes(status)) return fail(400, "Status is Active, OUT, IR or BYE.");
    if (player.status === status) return good({ view: viewFor(ctx) });
    player.status = status;
    text = "A Week to Week admin marked " + player.name + " " + status + ".";
  } else if (action === "rename") {
    if (!clean(name) || !clean(team)) return fail(400, "A player needs a name and an NFL team.");
    const was = player.name + " (" + player.team + ")";
    player.name = clean(name);
    player.team = clean(team).toUpperCase();
    text = "A Week to Week admin changed " + was + " to " + player.name + " (" + player.team + ").";
  } else if (action === "restore") {
    if (!player.retired) return fail(400, player.name + " is not retired.");
    player.retired = false;
    player.status = "Active";
    text = "A Week to Week admin put " + player.name + " back in the player pool.";
  } else if (action === "delete") {
    blob.playerPool = blob.playerPool.filter((p) => p.id !== playerId);
    for (const t of blob.teams) {
      if (!t.roster) continue;
      for (const slot of Object.keys(t.roster.starters || {})) {
        if (t.roster.starters[slot] === playerId) t.roster.starters[slot] = null;
      }
      t.roster.bench = (t.roster.bench || []).map((id) => (id === playerId ? null : id));
    }
    for (const teamId of Object.keys(blob.schemes || {})) {
      if (blob.schemes[teamId] && blob.schemes[teamId].playerId === playerId) delete blob.schemes[teamId];
    }
    text = "A Week to Week admin deleted " + player.name + " from the player pool.";
  } else {
    return fail(400, "Unknown player pool change.");
  }
  await persistBlob(db, ctx.rows, blob, {
    leagueKey: ctx.rows.leagues[0].name === "Pigskin Poker (Demo League)" ? "demo" : leagueId,
    year: ctx.rows.seasons[0].year,
    /* Added by hand, so the pool refresh must never touch him. See server/pool.js. */
    newPlayerSource: "manual",
  });
  await adminNote(db, { admin, ctx, leagueId, action: "pool:" + action, text });
  return good({ view: await freshView(db, leagueId, ctx) });
}

/**
 * Set one team's lineup or scheme, as a site admin (OQ-41 step #9, 2026-12-11) - what a
 * commissioner does from Manage Rosters, from the admin console's Tools tab. `kind`:
 *   swap   - { slot, benchIndex }: a bench player into a starting slot
 *   move   - { fromSlot, toSlot, benchIndex? }: two starters trade places, or the
 *            three-way TE-to-FLEX move
 *   scheme - { scheme }: the team's scheme for this week
 * Every check the manager's own move makes - locks, kickoffs, positions, phase - is the
 * same, because it is the same code (swapLineupWith, swapStartersWith, submitSchemeWith).
 */
export async function adminManageRoster(db, { accountToken, leagueId, teamId, kind, slot, benchIndex, fromSlot, toSlot, scheme }) {
  const got = await adminLeagueContext(db, accountToken, leagueId, "Last Digit has no lineups.");
  if (got.error) return got.error;
  const { admin, ctx } = got;
  if (!ctx.period) return fail(404, "This league has no current week.");
  const team = teamRow(ctx.rows, teamId);
  if (!team) return fail(404, "Unknown team.");
  let out;
  if (kind === "swap") out = await swapLineupWith(db, leagueId, ctx, team, { teamId, slot, benchIndex });
  else if (kind === "move") out = await swapStartersWith(db, leagueId, ctx, team, { teamId, fromSlot, toSlot, benchIndex: benchIndex ?? null });
  else if (kind === "scheme") out = await submitSchemeWith(db, leagueId, ctx, team, { teamId, scheme });
  else return fail(400, "Unknown roster change.");
  const { note, ...res } = out;
  if (res.status !== 200) return res;
  await adminNote(db, {
    admin, ctx, leagueId,
    action: "roster:" + kind,
    text: kind === "scheme"
      ? "A Week to Week admin submitted " + team.name + "'s scheme."
      : "A Week to Week admin changed " + team.name + "'s lineup: " + note + ".",
  });
  return good({ view: await freshView(db, leagueId, ctx) });
}

const ADMIN_STEP_WORDS = {
  deal: "Deal",
  processSchemes: "Process Schemes",
  pullStats: "Pull Stats",
  refreshPool: "Refresh Pool",
  finalize: "Finalize",
  repairWeek: "Put back a skipped week",
  refreshKickoffs: "Refresh kickoff times",
};

async function recordAdminAction(db, entry) {
  try {
    const { error } = await db.from("admin_actions").insert(entry);
    if (error) console.log("[admin] action not recorded -", error.message);
  } catch (e) {
    console.log("[admin] action not recorded -", e?.message);
  }
}

const periodWords = (p) => (p ? (p.type === "playoff" ? "Playoff Round " : "Week ") + p.number : null);

/**
 * Press one step in one league, as a site admin.
 *
 * @param {object} p
 * @param {string} p.accountToken
 * @param {string} p.leagueId
 * @param {string} p.step       one of ADMIN_STEPS
 * @param {object} [p.expect]   the period version the admin's screen was drawn from
 * @param {number} [p.week]     repairWeek only
 * @param {boolean} [p.apply]   repairWeek only: false (the default) is a dry run
 */
export async function adminStep(db, { accountToken, leagueId, step, expect, feed, week, apply = false, now, refresh }) {
  const admin = await verifySiteAdmin(db, accountToken);
  if (!admin) return fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);
  if (!ADMIN_STEPS.includes(step)) return fail(400, "Unknown step.");
  if (!leagueId || typeof leagueId !== "string") return fail(400, "Which league?");

  let ctx;
  try {
    ctx = await systemContext(db, leagueId);
  } catch (e) {
    if (/uuid/i.test(e.message)) return fail(404, "League not found.");
    throw e;
  }
  if (ctx.error) return ctx.error;
  if ((ctx.rows.leagues[0].mode ?? "season") === "lastdigit") {
    return fail(400, "Last Digit has no weeks to deal, process or finalize.");
  }
  const before = periodWords(ctx.view?.currentPeriod);

  let out;
  if (step === "deal") {
    const bad = guard(ctx, "dealPeriod", expect, [vkey.period()]);
    if (bad) out = bad;
    else {
      /* The pool first, so the rosters are dealt from live depth charts: a feed outage is
       * noted and the deal goes ahead; anything else stops it. `refresh: false` is for
       * tests only - it deals from the pool as it stands - and the HTTP route cannot
       * send it (netlify/functions/api.mjs). */
      let poolRefresh = null;
      const refreshed = refresh === false
        ? null
        : await refreshPoolWith(db, leagueId, ctx, expect, feed);
      if (!refreshed) poolRefresh = null;
      else if (refreshed.status === 200) poolRefresh = { ok: true, report: refreshed.body.report };
      else if (refreshed.status === 502) poolRefresh = { ok: false, why: refreshed.body?.error ?? "the stats feed was unreachable" };
      else out = refreshed;
      if (!out) {
        const fresh = await systemContext(db, leagueId);
        if (fresh.error) out = fresh.error;
        else {
          out = guard(fresh, "dealPeriod", null, [])
            ?? await runLifecycle(db, leagueId, fresh, applyDeal({ poolRefresh, feed, by: BY_ADMIN, now }));
        }
      }
    }
  } else if (step === "processSchemes") {
    out = guard(ctx, "processSchemes", expect, [vkey.period()])
      ?? await runLifecycle(db, leagueId, ctx, applyProcessSchemes({ by: BY_ADMIN }));
  } else if (step === "finalize") {
    out = guard(ctx, "finalizePeriod", expect, [vkey.period()])
      ?? await runLifecycle(db, leagueId, ctx, applyFinalize({ feed, by: BY_ADMIN }));
  } else if (step === "pullStats") {
    out = await pullStatsWith(db, leagueId, ctx, expect, feed);
  } else if (step === "refreshPool") {
    out = await refreshPoolWith(db, leagueId, ctx, expect, feed);
  } else if (step === "refreshKickoffs") {
    /* Off the commissioner's screen since 2026-12-10 (Scott: "the auto timer should have
     * the schedule already"). The deal reads them; this re-reads them for the rare game
     * moved after the deal. */
    out = guard(ctx, "refreshKickoffs", expect, [vkey.period()]);
    if (!out && !ctx.period) out = fail(404, "This league has no current week.");
    if (!out) {
      const outcome = await readKickoffs(db, ctx.period, ctx.rows.seasons[0]?.year, feed);
      out = outcome.ok
        ? good({
          view: await freshView(db, leagueId, ctx),
          report: { teams: outcome.count, nflWeek: ctx.period.nfl_week, at: new Date().toISOString() },
        })
        : fail(409, "Could not read the kickoff times - " + outcome.error + ". This week's are unchanged.", { reason: "kickoffs" });
    }
  } else if (step === "repairWeek") {
    const n = Number(week);
    if (!Number.isInteger(n) || n < 1 || n > 18) out = fail(400, "Which week? A number from 1 to 18.");
    else {
      const lines = [];
      const r = await repairSkippedWeek(db, { leagueId, week: n, apply: !!apply, log: (l) => lines.push(l) });
      out = r.ok
        ? good({
          applied: !!r.applied,
          plan: r.plan,
          lines,
          view: r.view ?? await freshView(db, leagueId, ctx),
        })
        : fail(409, r.error, { reason: "refused" });
    }
  }

  /* A dry run of the repair changes nothing and is not worth a line in the record. */
  if (!(step === "repairWeek" && !apply)) {
    const after = out.body?.view?.currentPeriod ? periodWords(out.body.view.currentPeriod) : null;
    await recordAdminAction(db, {
      league_id: leagueId,
      admin_email: admin.email.trim().toLowerCase(),
      action: step + (step === "repairWeek" ? ":" + week : ""),
      ok: out.status === 200,
      message: out.status === 200
        ? ADMIN_STEP_WORDS[step] + " - " + (before ?? "?") + (after && after !== before ? " -> " + after : "")
        : String(out.body?.error ?? "failed"),
    });
  }
  return out;
}

/* =====================================================================================
 * THE OFF-SEASON AND RENEWAL (OQ-48, Scott 2026-12-17). The date rules are pure, in
 * server/offseason.js; the places are the engine's, in src/engine/finishes.js. This is
 * the reading and writing:
 *
 *   closeSeason        at the close (two weeks after the Super Bowl), write every team's
 *                      finish into season_finishes - everybody's trophy case - and stamp
 *                      seasons.closed_at. The league then shows "thanks for playing".
 *   renewLeague        the commissioner's Renew, from June 1 to the deadline: the old
 *                      season and everything in it goes, a fresh one starts pre-deal with
 *                      the same teams and settings.
 *   scheduledOffseason the hourly job: closes, renewal emails, and removing a league that
 *                      was not renewed. REMOVAL DELETES A LEAGUE WITH NO UNDO, and only
 *                      ever after its finishes are written.
 * ===================================================================================== */

/** This league's season row and the NFL season after it, with both schedules. */
async function offseasonFacts(season, feed, cache = new Map()) {
  const read = async (y) => {
    if (!cache.has(y)) cache.set(y, await readWeekStarts(y, feed));
    return cache.get(y);
  };
  const year = Number(season.year);
  return { year, weekStarts: await read(year), nextWeekStarts: await read(year + 1) };
}

/** Who holds each team, as user ids and "First L.", for the finishes. */
async function holdersOf(db, leagueId) {
  const { data: members } = await db
    .from("league_members").select("user_id, team_id").eq("league_id", leagueId).not("team_id", "is", null);
  const userIds = [...new Set((members ?? []).map((m) => m.user_id))];
  const { data: profiles } = userIds.length
    ? await db.from("profiles").select("user_id, first_name, last_name").in("user_id", userIds)
    : { data: [] };
  const nameOf = new Map((profiles ?? []).map((p) => [p.user_id, shortName(p.first_name, p.last_name)]));
  const byTeam = new Map();
  (members ?? []).forEach((m) => {
    if (!byTeam.has(m.team_id)) byTeam.set(m.team_id, []);
    byTeam.get(m.team_id).push({ userId: m.user_id, name: nameOf.get(m.user_id) ?? null });
  });
  return byTeam;
}

/**
 * Write this season's finishes and mark it closed. Idempotent: a season already closed is
 * left alone, and the unique key stops a retried hour writing a second trophy.
 *
 * @returns {{ closed: boolean, why: string, rows?: number }}
 */
export async function closeSeason(db, { leagueId, feed, now = Date.now() }) {
  const rows = await fetchLeagueRows(db, leagueId);
  if (!rows) return { closed: false, why: "no such league" };
  const season = rows.seasons[0];
  const league = rows.leagues[0];
  if (!season) return { closed: false, why: "no season" };
  if (season.closed_at) return { closed: false, why: "already closed" };
  const { year, weekStarts } = await offseasonFacts(season, feed);
  if (now < closesAt(year, weekStarts, zoneOf(league))) return { closed: false, why: "not yet two weeks after the Super Bowl" };

  const view = hydrate(rows);
  const games = league.mode === LAST_DIGIT ? await seasonGames(year, feed) : null;
  const finishes = seasonFinishes(view, { games, now });
  if (!finishes) return { closed: false, why: "the season's games could not be read" };

  const uuidOf = new Map(rows.teams.map((t) => [t.legacy_id, t.id]));
  const holders = await holdersOf(db, leagueId);
  const out = [];
  finishes.rows.forEach((f) => {
    const teamId = uuidOf.get(f.teamId) ?? null;
    const base = {
      league_id: leagueId,
      league_name: league.name,
      game: finishes.game,
      season_year: year,
      team_id: teamId,
      team_name: f.name || "A team",
      place: f.place,
      team_count: f.of,
      champion: !!f.champion,
      detail: f.detail ?? {},
    };
    const who = holders.get(teamId) ?? [];
    if (!who.length) out.push({ ...base, user_id: null, owner_name: null });
    who.forEach((h) => out.push({ ...base, user_id: h.userId, owner_name: h.name }));
  });
  if (out.length) {
    const { error } = await db.from("season_finishes")
      .upsert(out, { onConflict: "league_id,season_year,team_id,user_id", ignoreDuplicates: true });
    if (error) return { closed: false, why: "could not write the finishes: " + error.message };
  }
  const { error: stampError } = await db.from("seasons")
    .update({ closed_at: new Date(now).toISOString() }).eq("id", season.id).is("closed_at", null);
  if (stampError) return { closed: false, why: stampError.message };
  await db.from("events").insert({
    season_id: season.id,
    type: "season",
    text: "The " + year + " season is closed. Thanks for playing - see you next season.",
  });
  return { closed: true, why: "closed the " + year + " season", rows: out.length };
}

/** May the caller's league be renewed now, and from which week? For the homepage and Renew. */
async function renewalFor(league, season, feed, now, cache) {
  const { year, weekStarts, nextWeekStarts } = await offseasonFacts(season, feed, cache);
  const tz = zoneOf(league);
  const verdict = renewalVerdict({ mode: league.mode ?? "season", seasonYear: year, now, tz, weekStarts, nextWeekStarts });
  const earliest = verdict.can ? earliestStartWeek(nextWeekStarts, now, tz) : null;
  return { ...verdict, earliest, nextWeekStarts };
}

/**
 * Renew a closed league for next season (Scott: "the renew button can be for the
 * commissioner to renew"). Keeps the teams, their names, the members and every setting;
 * the start week is chosen again, defaulting to the earliest still ahead - Week 1 when
 * renewed before Week 1. Last Digit's NFL teams are handed out afresh.
 */
export async function renewLeague(db, { leagueId, token, startWeek = null, feed, now = Date.now() }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  if (!isCommissioner(ctx.session)) {
    return fail(AUTH_ERRORS.notCommissioner.status, AUTH_ERRORS.notCommissioner.error);
  }
  const league = ctx.rows.leagues[0];
  const old = ctx.rows.seasons[0];
  const mode = league.mode ?? "season";
  const tz = zoneOf(league);

  const can = await renewalFor(league, old, feed, now);
  if (!can.can) return fail(409, "This league can't be renewed: " + can.why + ".", { reason: "not-renewable" });
  if (!old.closed_at) {
    /* The hourly close has not reached it yet. Write the finishes now: renewing deletes
     * the season they come from. */
    const closed = await closeSeason(db, { leagueId, feed, now });
    if (!closed.closed && closed.why !== "already closed") return fail(500, "Could not save last season's finishes: " + closed.why);
  }

  const week = startWeek == null || startWeek === "" ? can.earliest : Number(startWeek);
  if (mode === LAST_DIGIT) {
    if (!(Number.isInteger(week) && week >= 1 && week <= PUBLIC_START_LAST)) {
      return fail(400, "Pick a starting week from 1 to " + PUBLIC_START_LAST + ".");
    }
  } else if (mode !== NFL_PLAYOFFS) {
    const problem = startWeekProblem(week, can.nextWeekStarts, now, tz);
    if (problem) return fail(400, problem);
  }
  if (mode !== "table" && mode !== NFL_PLAYOFFS && week > PUBLIC_START_LAST) {
    return fail(400, "The last week a league can start in is Week " + PUBLIC_START_LAST + ".");
  }

  /* The new season: the old row whole, so every setting carries (scoring - with any
   * change that was waiting for the next deal put in force - the playoff settings, the
   * lineup lock), and the season's own record wiped. */
  const year = can.year;
  const newSeason = {
    ...old,
    id: randomUUID(),
    year,
    label: year + " Season",
    status: "active",
    scoring_config: old.scoring_next ?? old.scoring_config,
    scoring_next: null,
    playoff_started: false,
    playoff_completed: false,
    playoff_round_index: 0,
    champion_team_id: null,
    recap_deck: {},
    closed_at: null,
    renewal_notices: {},
    renewed_at: new Date(now).toISOString(),
    version: 1,
    created_at: new Date(now).toISOString(),
  };

  /* A team nobody holds any more - its manager left, or was removed - is not carried into
   * the new season, in every game (Scott, 2026-12-18: "a renewed league will renew without
   * the teams that had previously left"). A team the commissioner made and never filled
   * goes too; he can add it again before the first deal. Everyone else comes back, and in
   * Weekly nobody is sitting out. */
  const members = (await db.from("league_members").select("team_id").eq("league_id", leagueId)).data ?? [];
  const held = new Set(members.map((m) => m.team_id).filter(Boolean));
  const gone = ctx.rows.teams
    .filter((t) => (mode === "table" && t.seat === SEAT.LEFT) || t.removed_at || !held.has(t.id))
    .map((t) => t.id);
  const staying = ctx.rows.teams.filter((t) => t.active && !gone.includes(t.id)).map((t) => t.id);

  const firstWeek = mode === LAST_DIGIT
    ? { number: 1, nfl_week: nextNflWeek({ periods: [], period: { type: "week", number: 1 }, weekStarts: can.nextWeekStarts, now }) }
    : mode === NFL_PLAYOFFS ? { number: startRoundOf(ctx.view), nfl_week: startRoundOf(ctx.view) + 18 }
    : { number: week, nfl_week: week };
  await saveCopy(db, leagueId, "renewed", String(old.year));
  const { error: swapError } = await db.rpc("pp_renew_league", {
    old_season: old.id,
    new_season: newSeason,
    first_period: { ...firstWeek, participant_team_ids: mode === "table" ? [] : staying },
  });
  if (swapError) {
    if (/is not there any more/.test(swapError.message)) {
      return fail(409, "This league was just renewed.", { reason: "renewed", view: await freshView(db, leagueId, ctx) });
    }
    return fail(500, "Could not renew the league: " + swapError.message);
  }

  /* The renewal step opens a season on a week; a playoffs league opens on its first round. */
  if (mode === NFL_PLAYOFFS) {
    const { error: roundError } = await db.from("periods").update({ type: "playoff" }).eq("season_id", newSeason.id);
    if (roundError) return fail(500, "Could not open the first round: " + roundError.message);
  }

  /* The league itself: its start week, and the clock on - a renewed league is born like a
   * new one (OQ-41), whatever it was before start weeks existed. */
  const leagueUpdate = mode === LAST_DIGIT
    ? { start_week: week }
    : mode === NFL_PLAYOFFS ? { auto_process_schemes: true, auto_advance_week: true, auto_pull_stats: true }
    : { season_start_week: week, auto_process_schemes: true, auto_advance_week: true, auto_pull_stats: true };
  const { error: leagueError } = await db.from("leagues").update(leagueUpdate).eq("id", leagueId);
  if (leagueError) console.warn("renewLeague: start week not written - " + leagueError.message);

  if (gone.length) await db.from("teams").delete().in("id", gone);
  if (mode === "table" && staying.length) {
    await db.from("teams").update({ seat: SEAT.SEATED, ...OFF_THE_LINE, removed_at: null, removed_user_id: null }).in("id", staying);
  }
  if (mode === LAST_DIGIT && staying.length) {
    await db.from("teams").update({ nfl_team: null }).in("id", staying);
  }
  await db.from("events").insert({
    season_id: newSeason.id,
    type: "season",
    text: "The league was renewed for " + year + ". Welcome back!",
  });
  return good({ view: await freshView(db, leagueId, ctx), year, startWeek: week });
}

/** Where Renew stands for one league, for the homepage and the commissioner's screen. */
export async function renewalStatus(db, { leagueId, token, feed, now = Date.now() }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const league = ctx.rows.leagues[0];
  const season = ctx.rows.seasons[0];
  if (!season?.closed_at) return good({ closed: false, can: false });
  const r = await renewalFor(league, season, feed, now);
  return good({
    closed: true,
    can: r.can && isCommissioner(ctx.session),
    why: r.why,
    year: r.year,
    earliest: r.earliest,
    latest: league.mode === "table" ? SEASON_START_LAST : PUBLIC_START_LAST,
  });
}

/* ------------------------------------------------------------- the emails -- */

const REMINDER_WORDS = {
  renew_open: (l, y) => ({
    subject: l + " - renew for " + y,
    lead: "Leagues are open for the " + y + " season. Renew " + l + " to bring everybody back - every team returns with its name, and the standings start fresh.",
  }),
  renew_week1: (l, y) => ({
    subject: l + " - Week 1 is two weeks away",
    lead: "Week 1 of the " + y + " season is two weeks away, and " + l + " has not been renewed yet. Renew now to have everybody set up in time.",
  }),
  renew_week10: (l, y) => ({
    subject: l + " - last chance to renew",
    lead: l + " has not been renewed for " + y + ". The last week a league can start is Week " + PUBLIC_START_LAST + ", a week from now. After that it can't be renewed, and it is removed in the off-season.",
  }),
};

async function sendRenewalReminder(db, { league, season, kind, year, now, env = process.env }) {
  const { data: bosses } = await db
    .from("league_members").select("user_id").eq("league_id", league.id).eq("role", "commissioner");
  const words = REMINDER_WORDS[kind](league.name, year);
  const link = siteUrl(env) + "/";
  const text = words.lead + "\n\nRenew it from My Leagues on the homepage:\n" + link + "\n";
  const html = "<p>" + escapeHtml(words.lead) + "</p><p><a href=\"" + link + "\">Renew it from My Leagues</a></p>";
  /* Marked first, so a retried hour never mails a commissioner twice. A send that then
   * fails is not retried - a missed reminder is better than a repeated one. */
  const notices = { ...(season.renewal_notices ?? {}), [kind]: new Date(now).toISOString() };
  const { error } = await db.from("seasons").update({ renewal_notices: notices }).eq("id", season.id);
  if (error) return { sent: 0, why: error.message };
  let sent = 0;
  for (const b of bosses ?? []) {
    try {
      const { data } = await db.auth.admin.getUserById(b.user_id);
      const to = data?.user?.email;
      if (!to) continue;
      const r = await sendEmail({ to, subject: words.subject, text, html }, { idempotencyKey: season.id + ":" + kind + ":" + b.user_id, env });
      if (r.ok) sent++;
    } catch (e) {
      console.warn("renewal reminder: " + (e?.message ?? e));
    }
  }
  return { sent, why: kind };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]);
}

/* ---------------------------------------------------------- the hourly job -- */

/**
 * Every league, once an hour: close what is due, remind commissioners, remove what was
 * not renewed. One league failing never stops the others.
 */
export async function scheduledOffseason(db, { feed, now = Date.now(), env = process.env, leagueIds = null } = {}) {
  const source = feed ?? sharedFeed(await selectFeed());
  /* leagueIds narrows a run to some leagues - the tests' way of not sweeping up the
   * shared demo league. The scheduled job passes nothing and reads every league. */
  let query = db.from("leagues").select("id, name, mode, tz");
  if (leagueIds) query = query.in("id", leagueIds);
  const { data: leagues, error } = await query;
  if (error) return good({ ok: false, error: error.message, leagues: [] });
  const { data: seasons, error: seasonError } = await db
    .from("seasons").select("id, league_id, year, closed_at, renewal_notices");
  if (seasonError) return good({ ok: false, error: seasonError.message, leagues: [] });
  const spared = await removalSparedUntil(db);
  if (!leagueIds) await pruneCopies(db, now);
  const cache = new Map();
  const out = [];
  let failed = 0;
  for (const league of leagues ?? []) {
    const season = (seasons ?? []).find((s) => s.league_id === league.id);
    if (!season) continue;
    try {
      const { year, weekStarts, nextWeekStarts } = await offseasonFacts(season, source, cache);
      const tz = zoneOf(league);
      const closeAt = closesAt(year, weekStarts, tz);
      if (now < closeAt) continue;
      let closedAt = season.closed_at;
      if (!closedAt) {
        const c = await closeSeason(db, { leagueId: league.id, feed: source, now });
        out.push({ league: league.name, step: "close", ...c });
        if (!c.closed) { failed++; continue; }
        closedAt = new Date(now).toISOString();
      }
      /* Removal - only ever with the finishes already written. */
      const { data: periods } = await db.from("periods").select("phase, dealt_at").eq("season_id", season.id);
      const dealtAny = (periods ?? []).some((p) => p.dealt_at || p.phase !== "pre-deal");
      const gone = removalVerdict({
        mode: league.mode ?? "season", seasonYear: year, now, closeAt,
        nextCloseAt: closesAt(year + 1, nextWeekStarts, tz), dealtAny,
      });
      /* A league a site admin put back is not removed again at the same moment: only once
       * the next removal moment comes round. */
      const sparedTo = spared.get(league.id);
      if (gone.remove && closedAt && !(sparedTo != null && gone.at != null && gone.at <= sparedTo)) {
        await saveCopy(db, league.id, "removed", gone.why, gone.at);
        const { error: delError } = await db.from("leagues").delete().eq("id", league.id);
        if (delError) { failed++; out.push({ league: league.name, step: "remove", why: delError.message }); continue; }
        console.log("[offseason] REMOVED league " + league.id + " (" + league.name + "): " + gone.why);
        out.push({ league: league.name, step: "remove", why: gone.why });
        continue;
      }
      const kind = renewalReminderDue({ mode: league.mode ?? "season", seasonYear: year, now, tz, weekStarts, nextWeekStarts });
      if (kind && !(season.renewal_notices ?? {})[kind]) {
        const r = await sendRenewalReminder(db, { league, season, kind, year: year + 1, now, env });
        out.push({ league: league.name, step: "remind", ...r });
      }
    } catch (e) {
      failed++;
      out.push({ league: league.name, step: "failed", why: e?.message ?? String(e) });
    }
  }
  return good({ ok: failed === 0, failed, leagues: out });
}

/**
 * A manager leaves a Full Season or Last Digit league before its season starts (OQ-48,
 * Scott 2026-12-17: "teams will have the ability to remove themselves once the league re
 * opens if it is renewed"). Their team goes with them - it has played nothing this season
 * yet - and their trophies stay. A Weekly player already leaves from My Team (setSeat).
 *
 * Not a commissioner: a commissioner steps down by naming a co-commissioner first (OQ-47).
 */
export async function leaveLeague(db, { leagueId, token, feed, now = Date.now() }) {
  const ctx = await context(db, leagueId, token);
  if (ctx.error) return ctx.error;
  const league = ctx.rows.leagues[0];
  const mode = league.mode ?? "season";
  if (mode === "table") return fail(400, "Leave a Weekly league from My Team.");
  if (isCommissioner(ctx.session)) {
    return fail(409, "A commissioner can't leave - name a co-commissioner first, and they can hand your team on.", { reason: "commissioner" });
  }
  const team = ctx.rows.teams.find((t) => t.id === ctx.session.teamId);
  if (!team) return fail(404, "You don't have a team here.");
  if (mode === LAST_DIGIT) {
    const weekStarts = await readWeekStarts(ctx.rows.seasons[0]?.year, feed);
    const kickoff = Date.parse(weekStarts?.[league.start_week ?? 1] ?? "");
    if (!Number.isFinite(kickoff) || now >= kickoff) {
      return fail(409, "The game has started, so the teams are set for the season.", { reason: "started" });
    }
  } else if (seasonTeamsLocked(ctx.view)) {
    return fail(409, "The season has started, so the teams are set for the season.", { reason: "started" });
  }
  await saveCopy(db, leagueId, "team_left", team.name);
  const { error: memberError } = await db.from("league_members").delete().eq("league_id", leagueId).eq("team_id", team.id);
  if (memberError) return fail(500, memberError.message);
  const { count } = await db.from("league_members").select("id", { count: "exact", head: true }).eq("team_id", team.id);
  if (!count) await db.from("teams").delete().eq("id", team.id);
  await db.from("events").insert({
    season_id: ctx.rows.seasons[0].id,
    type: "seat",
    text: team.name + " left the league.",
  });
  return good({ left: true });
}
