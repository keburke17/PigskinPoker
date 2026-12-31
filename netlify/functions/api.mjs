/* The HTTP boundary. Deliberately thin.
 *
 * All the logic lives in server/operations.js, which is plain async functions taking a
 * Supabase client - so it is unit-tested directly against a real Postgres
 * (tests/server.test.js) without needing the Netlify runtime. This file only maps HTTP
 * to those functions. Keep it that way: anything with a decision in it belongs in
 * server/, where it can be tested.
 *
 * THE SECRET KEY IS READ HERE AND NEVER LEAVES. It comes from Netlify's environment
 * variables (and .env.local in development). It is not prefixed VITE_, so Vite cannot
 * expose it to the browser even by accident.
 */

import { createSecretClient } from "../../server/supabase.js";
import * as ops from "../../server/operations.js";
import * as adminConsole from "../../server/adminConsole.js";
import * as profiles from "../../server/profiles.js";
import * as feedback from "../../server/feedback.js";
import * as previews from "../../server/previews.js";
import * as traffic from "../../server/traffic.js";
import * as usage from "../../server/usage.js";
import * as chat from "../../server/chat.js";
import * as safetyNet from "../../server/safetyNet.js";
import * as champ from "../../server/champ.js";
import * as trophies from "../../server/trophies.js";

const json = (status, body) => ({
  statusCode: status,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify(body),
});

/* `scheduledStatsPull` is DELIBERATELY ABSENT from this table, and must stay absent.
 * It is the one operation with no session behind it - it acts on every opted-in league
 * at once - and it is safe precisely because the only thing that can call it is our own
 * scheduled function, which already holds the secret key
 * (netlify/functions/pull-stats-scheduled.mjs). Routing it here would turn "no new
 * credential" into "an unauthenticated route that writes to every league", which is the
 * opposite of what stage 7 was designed to avoid. */

/** action -> handler. Anything not listed here is not reachable. */
const ROUTES = {
  whoami: (db, p) => ops.whoami(db, p),

  /* Phase 3d. `createLeague`, `myLeagues` and `redeemInvite` take an ACCOUNT rather than
   * a league session, so they are the only routes that work with no leagueId at all. */
  createLeague: (db, p) => ops.createLeague(db, { ...p, feed: undefined, now: undefined }),
  /* OQ-41: the weeks a new season league may start in, for the create screen. */
  seasonStartOptions: (db, p) => ops.seasonStartOptions(db, { accountToken: p.accountToken, year: p.year, tz: p.tz }),
  setSeasonStart: (db, p) => ops.setSeasonStart(db, { leagueId: p.leagueId, token: p.token, startWeek: p.startWeek, maxTeams: p.maxTeams }),
  myLeagues: (db, p) => ops.myLeagues(db, p),
  /* OQ-48 (Scott, 2026-12-17): renewing a league for next season, and the trophy case.
   * Renew is the commissioner's, from June 1 to the league's deadline; the date rules are
   * the server's (server/offseason.js), never the caller's - no `now` or `feed` passes. */
  renewalStatus: (db, p) => ops.renewalStatus(db, { leagueId: p.leagueId, token: p.token }),
  renewLeague: (db, p) => ops.renewLeague(db, { leagueId: p.leagueId, token: p.token, startWeek: p.startWeek ?? null }),
  myTrophies: (db, p) => trophies.myTrophies(db, { accountToken: p.accountToken }),
  playerCard: (db, p) => trophies.playerCard(db, { leagueId: p.leagueId, token: p.token, teamId: p.teamId }),
  leagueHistory: (db, p) => trophies.leagueHistory(db, { leagueId: p.leagueId, token: p.token }),
  leaveLeague: (db, p) => ops.leaveLeague(db, { leagueId: p.leagueId, token: p.token }),
  /* Your score and place in each league, for the homepage rows (2026-12-16). */
  myLeagueScores: (db, p) => ops.myLeagueScores(db, { accountToken: p.accountToken }),
  /* Player profiles (Scott, 2026-12-15): the person's own name, bio and colours. */
  saveProfile: (db, p) => profiles.saveProfile(db, { accountToken: p.accountToken, profile: p.profile }),
  /* The Weekly join close (OQ-52) is the server's clock, never the caller's. */
  redeemInvite: (db, p) => ops.redeemInvite(db, { ...p, feed: undefined, now: undefined }),
  createInvite: (db, p) => ops.createInvite(db, p),
  listInvites: (db, p) => ops.listInvites(db, p),
  revokeInvite: (db, p) => ops.revokeInvite(db, p),
  listMembers: (db, p) => ops.listMembers(db, p),
  setMemberRole: (db, p) => ops.setMemberRole(db, p),
  setLeagueVisibility: (db, p) => ops.setLeagueVisibility(db, p),

  /* The one route that removes a league rather than changing one. Commissioner-only and
   * name-confirmed in server/operations.js - it is listed here beside its neighbours
   * because it is a league-scoped write like any other, not because it is ordinary. */
  deleteLeague: (db, p) => ops.deleteLeague(db, p),

  /* Issue #40. The only routes authorized by `site_admins` rather than by a
   * league_members row - the head-coach list is one table shared by every league, so it
   * has no league to resolve a role against. They take an accountToken like createLeague
   * does. */
  adminWhoami: (db, p) => ops.adminWhoami(db, p),
  sendFeedback: (db, p) => feedback.sendFeedback(db, { accountToken: p.accountToken, feedback: p.feedback }),
  /* The homepage game previews (Scott, 2026-12-20). previewOpened and pageViewed (below) are
   * the routes that write with NO sign-in (with Beat the Champ's, below) - the visitors it counts have no account yet. It writes one
   * row to a server-only counter and nothing else; see server/previews.js. */
  previewOpened: (db, p) => previews.logPreviewOpen(db, { game: p.game, visitor: p.visitor, accountToken: p.accountToken }),
  /* The site's traffic (Scott, 2026-12-20). pageViewed is the other route with no sign-in:
   * the homepage's visitors mostly have no account. One row to a server-only counter. */
  pageViewed: (db, p) => traffic.logPageView(db, { page: p.page, leagueId: p.leagueId, visitor: p.visitor, source: p.source, accountToken: p.accountToken }),
  /* Beat the Champ (Scott, 2026-12-22). All but setChampName and claimChampHands work with no sign-in, like the two
   * counters above: most people who play have no account. They write one row to a
   * server-only table, and none of them accepts a score - server/champ.js deals, draws and
   * scores. `now` and `rng` are never taken from the browser. */
  champBoard: (db, p) => champ.champBoard(db, { accountToken: p.accountToken, top: p.top }),
  dealChampHand: (db, p) => champ.dealChampHand(db, { version: p.version, after: p.after, visitor: p.visitor }),
  redrawChampCard: (db, p) => champ.redrawChampCard(db, { handId: p.handId, give: p.give, take: p.take, drop: p.drop }),
  finishChampHand: (db, p) => champ.finishChampHand(db, { handId: p.handId, moves: p.moves, accountToken: p.accountToken }),
  setChampName: (db, p) => champ.setChampName(db, { accountToken: p.accountToken, name: p.name }),
  claimChampHands: (db, p) => champ.claimChampHands(db, { accountToken: p.accountToken, handIds: p.handIds }),
  adminChampNames: (db, p) => champ.adminChampNames(db, { accountToken: p.accountToken, query: p.query, sort: p.sort, limit: p.limit }),
  adminClearChampName: (db, p) => champ.adminClearChampName(db, { accountToken: p.accountToken, name: p.name }),
  adminChampUsage: (db, p) => champ.adminChampUsage(db, { accountToken: p.accountToken }),
  adminRemoveChampName: (db, p) => champ.adminRemoveChampName(db, { accountToken: p.accountToken, name: p.name, allow: p.allow === true }),
  adminTraffic: (db, p) => traffic.adminTraffic(db, { accountToken: p.accountToken }),
  adminFeedback: (db, p) => feedback.adminFeedback(db, { accountToken: p.accountToken, show: p.show }),
  adminSavedCopies: (db, p) => safetyNet.adminSavedCopies(db, { accountToken: p.accountToken, query: p.query }),
  adminRestoreCopy: (db, p) => safetyNet.adminRestoreCopy(db, { accountToken: p.accountToken, snapshotId: p.snapshotId }),
  adminFeedbackDone: (db, p) => feedback.adminFeedbackDone(db, { accountToken: p.accountToken, id: p.id, done: p.done !== false }),
  /* League chat (OQ-49). The first four are league routes, a member's session token; the
   * last two are the admins' Chat Reports tab. `now` is never taken from the browser. */
  chatFeed: (db, p) => chat.chatFeed(db, { leagueId: p.leagueId, token: p.token, playerId: p.playerId }),
  sendChat: (db, p) => chat.sendChat(db, { leagueId: p.leagueId, token: p.token, message: p.message }),
  removeChatMessage: (db, p) => chat.removeChatMessage(db, { leagueId: p.leagueId, token: p.token, id: p.id }),
  reportChatMessage: (db, p) => chat.reportChatMessage(db, { leagueId: p.leagueId, token: p.token, id: p.id }),
  adminChatReports: (db, p) => chat.adminChatReports(db, { accountToken: p.accountToken, show: p.show }),
  adminChatReportDone: (db, p) => chat.adminChatReportDone(db, { accountToken: p.accountToken, id: p.id, remove: p.remove === true }),
  listCoaches: (db, p) => ops.listCoaches(db, p),
  setCoach: (db, p) => ops.setCoach(db, p),
  syncCoaches: (db, p) => ops.syncCoaches(db, p),
  /* The admin console, part 1 (docs/PLAN-AUTOMATIC-LEAGUES.md step 4). Read-only, and
   * gated by site_admins alone: every league on the site, the checker's problem list,
   * and any one league whole. */
  adminLeagues: (db, p) => adminConsole.adminLeagues(db, p),
  adminAlerts: (db, p) => adminConsole.adminAlerts(db, { accountToken: p.accountToken }),
  /* Every person on the site, and the counts on the Overview tab (Scott, 2026-12-15). */
  adminPeople: (db, p) => adminConsole.adminPeople(db, { accountToken: p.accountToken }),
  logScreenTime: (db, p) => usage.logScreenTime(db, { accountToken: p.accountToken, entries: p.entries }),
  adminUsage: (db, p) => usage.adminUsage(db, { accountToken: p.accountToken, days: p.days }),
  /* A click on League -> Advanced Stats, counted by part for the Usage tab (Scott, 2026-12-21). */
  statClick: (db, p) => usage.logStatClick(db, { accountToken: p.accountToken, leagueId: p.leagueId, part: p.part }),
  adminLeague: (db, p) => adminConsole.adminLeague(db, p),
  /* Part 2: one step in one league - the same steps the commissioner and the clock
   * press, gated by site_admins, every press recorded in admin_actions. */
  adminRefreshInjuries: (db, p) => ops.adminRefreshInjuries(db, { accountToken: p.accountToken, leagueId: p.leagueId }),
  adminSetLineupLock: (db, p) => ops.adminSetLineupLock(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, mode: p.mode,
  }),
  adminSetClock: (db, p) => ops.adminSetClock(db, {
    accountToken: p.accountToken, leagueId: p.leagueId,
    processSchemes: p.processSchemes, advanceWeek: p.advanceWeek, pullStats: p.pullStats,
  }),
  adminStatLine: (db, p) => ops.adminStatLine(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, teamId: p.teamId, slot: p.slot,
    line: p.line ?? null, revert: !!p.revert,
  }),
  adminStep: (db, p) => ops.adminStep(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, step: p.step,
    expect: p.expect, week: p.week, apply: p.apply,
  }),
  /* #8b (2026-12-11): the locks and the live-numbers switch, off the commissioner's
   * Enter Stats tab. */
  adminSetRosterLock: (db, p) => ops.adminSetRosterLock(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, locked: p.locked,
  }),
  adminSetPlayerLock: (db, p) => ops.adminSetPlayerLock(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, teamId: p.teamId, playerId: p.playerId, locked: p.locked,
  }),
  /* Scott, 2026-12-17: a league whose commissioner vanished gets a new one from Tools. */
  adminSetCommissioner: (db, p) => ops.adminSetCommissioner(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, teamId: p.teamId,
  }),
  adminSetLiveStats: (db, p) => ops.adminSetLiveStats(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, enabled: p.enabled,
  }),
  /* OQ-41, step #8c (2026-12-11): the NFL week and the player pool, off the commissioner. */
  adminSetNflWeek: (db, p) => ops.adminSetNflWeek(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, nflWeek: p.nflWeek,
  }),
  /* OQ-41, step #9 (2026-12-11): a team's lineup or scheme, from Tools. */
  adminManageRoster: (db, p) => ops.adminManageRoster(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, teamId: p.teamId, kind: p.kind,
    slot: p.slot, benchIndex: p.benchIndex, fromSlot: p.fromSlot, toSlot: p.toSlot, scheme: p.scheme,
  }),
  adminSetPlayoffSettings: (db, p) => ops.adminSetPlayoffSettings(db, {
    accountToken: p.accountToken, leagueId: p.leagueId,
    startNflWeek: p.startNflWeek, bracketSize: p.bracketSize, advancement: p.advancement,
  }),
  /* OQ-51 (2026-12-20): the standings ladder, from Tools, at any time. */
  adminSetStandingsLadder: (db, p) => ops.adminSetStandingsLadder(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, kind: p.kind, custom: p.custom,
  }),
  adminPoolPlayer: (db, p) => ops.adminPoolPlayer(db, {
    accountToken: p.accountToken, leagueId: p.leagueId, action: p.action, playerId: p.playerId,
    name: p.name, position: p.position, team: p.team, status: p.status,
  }),

  /* No setStatLine, toggleSlotLock, toggleRosterLock, finalizePeriod, pullStats or
   * setLiveStats since 2026-12-11 (OQ-41, step #8b): stats come from the feed, the clock
   * finalizes, and a site admin does the rest from Tools. */
  swapLineupSlot: (db, p) => ops.swapLineupSlot(db, p),
  swapStarterSlots: (db, p) => ops.swapStarterSlots(db, p),
  submitScheme: (db, p) => ops.submitScheme(db, p),
  renameTeam: (db, p) => ops.renameTeam(db, p),
  schemeStatus: (db, p) => ops.schemeStatus(db, p),
  myScheme: (db, p) => ops.myScheme(db, p),

  /* No dealPeriod or processSchemes since 2026-12-10 (OQ-41): the clock deals and runs
   * the schemes, and a site admin presses either from Tools (adminStep). */

  /* No replaceLeague since 2026-12-11 (OQ-41, step #10): one save each instead. */
  addTeam: (db, p) => ops.addTeam(db, p),
  removeTeam: (db, p) => ops.removeTeam(db, p),
  nameCoCommissioner: (db, p) => ops.nameCoCommissioner(db, p),
  setScoring: (db, p) => ops.setScoring(db, p),
  setPlayoffSettings: (db, p) => ops.setPlayoffSettings(db, p),
  setPlayoffsFormat: (db, p) => ops.setPlayoffsFormat(db, { leagueId: p.leagueId, token: p.token, format: p.format, startRound: p.startRound ?? null }),
  setStandingsLadder: (db, p) => ops.setStandingsLadder(db, { leagueId: p.leagueId, token: p.token, kind: p.kind, custom: p.custom }),
  /* No refreshPlayerPool or setNflWeek since 2026-12-11 (OQ-41, #8c): adminStep
   * "refreshPool" and adminSetNflWeek above. */
  /* OQ-42: live, unofficial in-game numbers. Display only - see server/livePull.js. */
  liveStats: (db, p) => ops.liveStats(db, p),
  setNotifyMembers: (db, p) => ops.setNotifyMembers(db, p),
  setTimeZone: (db, p) => ops.setTimeZone(db, p),
  /* Issue #75: sit out, come back, leave or rejoin a table. */
  setSeat: (db, p) => ops.setSeat(db, p),
  /* The Weekly league's size and the commissioner removing a player. The line's routes
   * (fill choice, reorder, I'm In, Hold Back) went with the line, Scott 2026-12-16. */
  setTableSeats: (db, p) => ops.setTableSeats(db, p),
  removeFromTable: (db, p) => ops.removeFromTable(db, p),
  /* OQ-37, Last Digit: read the season's NFL scores for the board, and hand out teams -
   * at random, or one player at a time. The last two are commissioner-only on the server. */
  lastDigitGames: (db, p) => ops.lastDigitGames(db, p),
  nflSchedule: (db, p) => ops.nflSchedule(db, p),
  dealLastDigitTeams: (db, p) => ops.dealLastDigitTeams(db, p),
  setLastDigitTeam: (db, p) => ops.setLastDigitTeam(db, p),
};

export async function handler(event) {
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "Use POST." });

  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { ok: false, error: "Body is not valid JSON." });
  }

  const route = ROUTES[payload.action];
  if (!route) return json(404, { ok: false, error: "Unknown action." });

  /* The session token travels in the Authorization header, not the body, so it never
   * ends up in a URL, a log line, or a browser history entry. */
  const auth = event.headers?.authorization || event.headers?.Authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;

  let db;
  try {
    db = createSecretClient();
  } catch (e) {
    // Misconfiguration, not a user error - say so plainly rather than 500-ing blankly.
    return json(500, { ok: false, error: "Server is not configured: " + e.message });
  }

  try {
    const result = await route(db, { ...(payload.params || {}), token });
    return json(result.status, result.body);
  } catch (e) {
    return json(500, { ok: false, error: e?.message || "Unexpected server error." });
  }
}
