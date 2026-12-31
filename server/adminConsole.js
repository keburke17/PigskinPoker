/* The admin console, part 1: look, don't touch.
 *
 * docs/PLAN-AUTOMATIC-LEAGUES.md, step 4 (OQ-41, section 6). Scott and Kyle - the
 * `site_admins` rows - can list every league on the site, read the checker's problem list,
 * and open any league read-only, including leagues they are not a member of.
 *
 * WHY THIS MAY READ OTHER PEOPLE'S LEAGUES. Everything else in the app reaches a league
 * through a `league_members` row, and Row Level Security keeps the browser to the leagues
 * it belongs to. These three operations go round that on purpose, through the secret key,
 * and the ONLY thing standing in front of them is `verifySiteAdmin` - the same gate the
 * head-coach screen has used since issue #40. `tests/server.test.js` asserts each one
 * refuses a commissioner, a manager and a signed-out caller.
 *
 * READ-ONLY. Nothing in this file writes anything. The step buttons (part 2) are
 * `adminStep` in server/operations.js, beside the shared steps they press.
 *
 * SCALE. `adminLeagues` reads in a fixed number of paged queries however many leagues
 * there are (it shares readLeaguesForCheck with the hourly checker), except for the
 * account emails, which come from Supabase Auth's paged user list. That is fine for the
 * hundreds; somewhere in the thousands the list wants paging on the screen too.
 */

import { selectAll } from "../src/storage/selectAll.js";
import { FEED_COLUMN, SPLIT_STAT_FIELDS } from "../src/storage/statLine.js";
import { AUTH_ERRORS, verifySiteAdmin } from "./auth.js";
import { fetchLeagueRows, hydrate } from "./league.js";
import { readLeaguesForCheck } from "./leagueCheck.js";

const fail = (status, error, extra = {}) => ({ status, body: { ok: false, error, ...extra } });
const good = (body) => ({ status: 200, body: { ok: true, ...body } });
const refuse = () => fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);

const must = ({ data, error }, what) => {
  if (error) throw new Error("Could not read " + what + ": " + error.message);
  return data ?? [];
};

/** user id -> email, for the ids asked about. Paged through Supabase Auth. */
async function emailsFor(db, ids) {
  const wanted = new Set(ids.filter(Boolean));
  const out = new Map();
  if (!wanted.size) return out;
  /* A handful: one lookup each. Many: walk the user list once. */
  if (wanted.size <= 25) {
    for (const id of wanted) {
      const { data } = await db.auth.admin.getUserById(id);
      if (data?.user) out.set(id, data.user.email ?? null);
    }
    return out;
  }
  const perPage = 1000;
  for (let page = 1; page < 1000; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error("Could not read accounts: " + error.message);
    const users = data?.users ?? [];
    for (const u of users) if (wanted.has(u.id)) out.set(u.id, u.email ?? null);
    if (users.length < perPage || out.size === wanted.size) break;
  }
  return out;
}

const weekOf = (p) => (p ? { type: p.type, number: p.number, phase: p.phase, nflWeek: p.nfl_week ?? null } : null);

/**
 * Every league on the site, one line each.
 *
 * @returns {{leagues: Array<{id, name, mode, createdAt, year, week, teams, members,
 *           commissioners, auto, notify, problems}>}}
 */
export async function adminLeagues(db, { accountToken }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();

  const items = await readLeaguesForCheck(db);
  const [alerts, members] = await Promise.all([
    selectAll(() => db.from("league_alerts").select("league_id").is("resolved_at", null).order("id")),
    selectAll(() => db.from("league_members").select("league_id, user_id, role").order("league_id")),
  ]);
  const open = new Map();
  for (const a of must(alerts, "league_alerts")) open.set(a.league_id, (open.get(a.league_id) ?? 0) + 1);

  const memberRows = must(members, "league_members");
  const commIds = memberRows.filter((m) => m.role === "commissioner").map((m) => m.user_id);
  const emails = await emailsFor(db, commIds);
  const memberCount = new Map();
  const commissioners = new Map();
  for (const m of memberRows) {
    memberCount.set(m.league_id, (memberCount.get(m.league_id) ?? 0) + 1);
    if (m.role === "commissioner") {
      if (!commissioners.has(m.league_id)) commissioners.set(m.league_id, []);
      commissioners.get(m.league_id).push(emails.get(m.user_id) ?? "(account gone)");
    }
  }

  const leagues = items.map(({ league, season, current, teamCount }) => ({
    id: league.id,
    name: league.name,
    mode: league.mode ?? "season",
    createdAt: league.created_at ?? null,
    year: season?.year ?? null,
    playoffsDone: !!season?.playoff_completed,
    week: weekOf(current),
    teams: teamCount,
    members: memberCount.get(league.id) ?? 0,
    commissioners: commissioners.get(league.id) ?? [],
    auto: {
      processSchemes: !!league.auto_process_schemes,
      advanceWeek: !!league.auto_advance_week,
      pullStats: !!league.auto_pull_stats,
    },
    notify: !!league.notify_members,
    problems: open.get(league.id) ?? 0,
  }));
  return good({ leagues });
}

/**
 * The checker's list: every open problem, and what cleared in the last 30 days.
 */
export async function adminAlerts(db, { accountToken, now = Date.now() }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();

  const since = new Date(now - 30 * 24 * 3600 * 1000).toISOString();
  const [open, cleared, leagues] = await Promise.all([
    selectAll(() => db.from("league_alerts").select("*").is("resolved_at", null).order("first_seen", { ascending: false }).order("id")),
    selectAll(() => db.from("league_alerts").select("*").gte("resolved_at", since).order("resolved_at", { ascending: false }).order("id")),
    selectAll(() => db.from("leagues").select("id, name").order("id")),
  ]);
  const names = new Map(must(leagues, "leagues").map((l) => [l.id, l.name]));
  const shape = (a) => ({
    id: a.id,
    leagueId: a.league_id,
    leagueName: names.get(a.league_id) ?? "(league gone)",
    kind: a.kind,
    message: a.message,
    firstSeen: a.first_seen,
    lastSeen: a.last_seen,
    resolvedAt: a.resolved_at,
    emailedAt: a.emailed_at,
  });
  return good({
    open: must(open, "open alerts").map(shape),
    cleared: must(cleared, "cleared alerts").map(shape),
  });
}

/**
 * One league, whole, read-only: the same view a member's screen is drawn from, plus what
 * only an admin needs - who is in it, its problems, and when each week was dealt,
 * finished and emailed.
 */
export async function adminLeague(db, { accountToken, leagueId }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  if (!leagueId || typeof leagueId !== "string") return fail(400, "Which league?");

  let rows;
  try {
    rows = await fetchLeagueRows(db, leagueId);
  } catch (e) {
    /* A malformed id is a 400 from Postgres ("invalid input syntax for type uuid"). */
    if (/uuid/i.test(e.message)) return fail(404, "No league with that id.");
    throw e;
  }
  if (!rows) return fail(404, "No league with that id.");

  const periodIds = rows.periods.map((p) => p.id);
  const [members, alerts, sends, actions] = await Promise.all([
    db.from("league_members").select("user_id, role, team_id, created_at").eq("league_id", leagueId),
    selectAll(() => db.from("league_alerts").select("*").eq("league_id", leagueId)
      .order("first_seen", { ascending: false }).order("id")),
    periodIds.length
      ? selectAll(() => db.from("notifications").select("period_id, kind, status, created_at")
        .eq("league_id", leagueId).order("id"))
      : { data: [] },
    /* Part 2's record of who pressed what. Read softly: a database the migration has not
     * reached yet shows an empty list rather than breaking the page. */
    db.from("admin_actions").select("admin_email, action, ok, message, created_at")
      .eq("league_id", leagueId).order("created_at", { ascending: false }).limit(50),
  ]);

  const memberRows = must(members, "league_members");
  const emails = await emailsFor(db, memberRows.map((m) => m.user_id));
  const teamName = new Map(rows.teams.map((t) => [t.id, t.name]));
  const teamLegacy = new Map(rows.teams.map((t) => [t.id, t.legacy_id]));

  /* Per week and kind: when the first message was queued, and how many went. */
  const mail = new Map();
  for (const n of must(sends, "notifications")) {
    const k = n.period_id + "|" + n.kind;
    const had = mail.get(k) ?? { first: null, sent: 0, other: 0 };
    if (!had.first || n.created_at < had.first) had.first = n.created_at;
    if (n.status === "sent") had.sent += 1; else had.other += 1;
    mail.set(k, had);
  }
  const season = rows.seasons.find((s) => s.status === "active") ??
    rows.seasons.slice().sort((a, b) => b.year - a.year)[0] ?? null;
  const order = (p) => (p.type === "playoff" ? 1000 : 0) + p.number;
  const clock = rows.periods
    .filter((p) => !season || p.season_id === season.id)
    .sort((a, b) => order(a) - order(b))
    .map((p) => ({
      id: p.id,
      ...weekOf(p),
      dealtAt: p.dealt_at,
      finalizedAt: p.finalized_at,
      createdAt: p.created_at,
      emails: Object.fromEntries(["week_dealt", "scheme_reminder", "schemes_processed", "round_result"]
        .map((kind) => [kind, mail.get(p.id + "|" + kind) ?? null])),
    }));

  /* Fix It's stat correction (2026-12-01) needs two things the members' view does not
   * carry: whether each line of the week being played was set by hand or by the feed,
   * and what the feed last said - so a correction can show both, and be handed back. */
  const view = hydrate(rows);
  const legacy = new Map(rows.teams.map((t) => [t.id, t.legacy_id]));
  const statSources = {};
  for (const s of rows.stat_lines.filter((x) => x.period_id === view._meta?.periodId)) {
    const team = legacy.get(s.team_id);
    if (!team) continue;
    const feed = { result: s.feed_coach_result ?? null };
    for (const f of SPLIT_STAT_FIELDS) feed[f] = s[FEED_COLUMN[f]] ?? null;
    const hasFeed = feed.result != null || SPLIT_STAT_FIELDS.some((f) => feed[f] != null);
    (statSources[team] || (statSources[team] = {}))[s.slot] = { source: s.source ?? null, feed: hasFeed ? feed : null };
  }

  const league = rows.leagues[0];
  return good({
    league: {
      id: league.id,
      name: league.name,
      mode: league.mode ?? "season",
      createdAt: league.created_at,
      tz: league.tz ?? null,
      visibility: league.visibility ?? null,
      year: season?.year ?? null,
      auto: {
        processSchemes: !!league.auto_process_schemes,
        advanceWeek: !!league.auto_advance_week,
        pullStats: !!league.auto_pull_stats,
      },
      notify: !!league.notify_members,
    },
    members: memberRows
      .map((m) => ({
        email: emails.get(m.user_id) ?? "(account gone)",
        role: m.role,
        team: m.team_id ? (teamName.get(m.team_id) ?? null) : null,
        /* The team's id as the league's screens know it - what Make Commissioner sends. */
        teamId: m.team_id ? (teamLegacy.get(m.team_id) ?? null) : null,
        joinedAt: m.created_at ?? null,
      }))
      .sort((a, b) => (a.role === b.role ? String(a.team).localeCompare(String(b.team)) : a.role === "commissioner" ? -1 : 1)),
    alerts: must(alerts, "league_alerts").map((a) => ({
      id: a.id, kind: a.kind, message: a.message, firstSeen: a.first_seen,
      lastSeen: a.last_seen, resolvedAt: a.resolved_at, emailedAt: a.emailed_at,
    })),
    clock,
    actions: (actions?.error ? [] : (actions?.data ?? [])).map((a) => ({
      admin: a.admin_email, action: a.action, ok: a.ok, message: a.message, at: a.created_at,
    })),
    statSources,
    view,
  });
}

/* ------------------------------- people --------------------------------- */
/*
 * The Overview and People tabs (Scott, 2026-12-15): "a tracker for how many players are
 * currently playing the game ... so i can view how many leagues and players are
 * playing", and every person with their email and the leagues they are in.
 *
 * Read-only, and behind verifySiteAdmin like everything else in this file. Emails come
 * from Supabase Auth; names from `profiles`. The counting is `peopleSummary`, pure, so the
 * rules for "playing" and "active" are testable without a database.
 */

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const later = (a, b) => (!a ? b ?? null : !b ? a : (a > b ? a : b));

/**
 * @param {{users: Array<{id, email, created_at, last_sign_in_at}>, profiles: Array,
 *          members: Array<{league_id, user_id, role, team_id}>, leagues: Array<{id, name, mode, created_at}>,
 *          seasons: Array<{league_id, status, playoff_completed}>, teams: Array<{id, name}>, now: number}} input
 */
export function peopleSummary({ users = [], profiles = [], members = [], leagues = [], seasons = [], teams = [], now = Date.now() }) {
  const weekAgo = new Date(now - WEEK_MS).toISOString();
  const profileOf = new Map(profiles.map((p) => [p.user_id, p]));
  const leagueOf = new Map(leagues.map((l) => [l.id, l]));
  const teamName = new Map(teams.map((t) => [t.id, t.name]));

  /* A league is FINISHED when its current season has crowned a champion. A Weekly table
   * and a Last Digit game never do, so they count as running while they exist. */
  const finished = new Set();
  for (const s of seasons) if (s.playoff_completed) finished.add(s.league_id);

  const byUser = new Map();
  for (const m of members) {
    const l = leagueOf.get(m.league_id);
    if (!l) continue;
    if (!byUser.has(m.user_id)) byUser.set(m.user_id, []);
    byUser.get(m.user_id).push({
      leagueId: l.id,
      name: l.name,
      mode: l.mode ?? "season",
      role: m.role,
      team: m.team_id ? (teamName.get(m.team_id) ?? null) : null,
      finished: finished.has(l.id),
    });
  }

  const people = users.map((u) => {
    const p = profileOf.get(u.id) ?? null;
    const first = p?.first_name ?? "";
    const last = p?.last_name ?? "";
    const leaguesIn = (byUser.get(u.id) ?? []).sort((a, b) => a.name.localeCompare(b.name));
    return {
      userId: u.id,
      email: u.email ?? null,
      firstName: first,
      lastName: last,
      favoriteTeam: p?.favorite_team ?? null,
      joinedAt: u.created_at ?? p?.created_at ?? null,
      lastSeenAt: later(p?.last_seen_at ?? null, u.last_sign_in_at ?? null),
      leagues: leaguesIn,
    };
  }).sort((a, b) => String(b.lastSeenAt ?? "").localeCompare(String(a.lastSeenAt ?? "")));

  const playing = people.filter((p) => p.leagues.some((l) => !l.finished));
  const running = leagues.filter((l) => !finished.has(l.id));
  const byMode = { season: 0, table: 0, lastdigit: 0 };
  for (const l of running) byMode[l.mode ?? "season"] = (byMode[l.mode ?? "season"] ?? 0) + 1;

  return {
    totals: {
      accounts: people.length,
      playing: playing.length,
      activeThisWeek: people.filter((p) => p.lastSeenAt && p.lastSeenAt >= weekAgo).length,
      newPeopleThisWeek: people.filter((p) => p.joinedAt && p.joinedAt >= weekAgo).length,
      leaguesRunning: running.length,
      leaguesFinished: leagues.length - running.length,
      leaguesByMode: byMode,
      newLeaguesThisWeek: leagues.filter((l) => l.created_at && l.created_at >= weekAgo).length,
      noNameYet: people.filter((p) => !p.firstName).length,
    },
    people,
  };
}

/** Every account, paged through Supabase Auth. Also read by server/usage.js. */
export async function allUsers(db) {
  const out = [];
  const perPage = 1000;
  for (let page = 1; page < 1000; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error("Could not read accounts: " + error.message);
    const users = data?.users ?? [];
    out.push(...users.map((u) => ({ id: u.id, email: u.email ?? null, created_at: u.created_at ?? null, last_sign_in_at: u.last_sign_in_at ?? null })));
    if (users.length < perPage) break;
  }
  return out;
}

/** Every person on the site and the Overview counts. */
export async function adminPeople(db, { accountToken, now = Date.now() }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  /* The profile's newer columns arrive with 20261215000000; before then read what exists,
   * so the tab still lists everybody (with no names) rather than failing. */
  const readProfiles = async () => {
    const full = await selectAll(() => db.from("profiles").select("user_id, first_name, last_name, favorite_team, last_seen_at, created_at").order("user_id"));
    if (!full.error) return full.data ?? [];
    return must(await selectAll(() => db.from("profiles").select("user_id, created_at").order("user_id")), "profiles");
  };
  const [users, profiles, members, leagues, seasons, teams] = await Promise.all([
    allUsers(db),
    readProfiles(),
    selectAll(() => db.from("league_members").select("league_id, user_id, role, team_id").order("id")).then((r) => must(r, "league_members")),
    selectAll(() => db.from("leagues").select("id, name, mode, created_at").order("id")).then((r) => must(r, "leagues")),
    selectAll(() => db.from("seasons").select("league_id, status, playoff_completed").order("id")).then((r) => must(r, "seasons")),
    selectAll(() => db.from("teams").select("id, name").order("id")).then((r) => must(r, "teams")),
  ]);
  return good(peopleSummary({ users, profiles, members, leagues, seasons, teams, now }));
}
