/* The admin console's Usage tab (2026-12-19): who uses the app, when in the week, and
 * how the league chat is used.
 *
 * TWO SOURCES, and only one of them is new.
 *
 *   - `chat_messages` already says who posted what, where and when. Everything about
 *     POSTING is read from it as it stands.
 *   - `screen_time` (20261220000000) is new: stretches of time a person had a screen in
 *     front of them, sent by src/hooks/useScreenTime.js. It is the only way to see
 *     READING - time on My Team, watching scores, and opening Chat without posting.
 *
 * THE WEEK'S WINDOWS ARE DRAWN WHEN THE REPORT IS READ, never stored, from each league's
 * own `periods` row - the same three facts the clock runs on:
 *
 *   schemes  from the deal to the scheme deadline (Thursday 3am, or Wednesday 3am in a
 *            week with a Wednesday game - schemeDeadlineOfPeriod, server/autoCycle.js)
 *   lineup   from the deadline to the week's first kickoff
 *   games    from the first kickoff until the week is scored (finalized_at)
 *   between  anything else: between weeks, the offseason, Last Digit, a week with no
 *            deal time
 *
 * Homepage time belongs to no league, so it takes the window of the first of the
 * person's leagues that has a week in play at that moment.
 *
 * SITE ADMINS ARE LEFT OUT of every number, so Scott and Kyle testing does not read as
 * players playing.
 *
 * READ-ONLY apart from logScreenTime, and behind verifySiteAdmin like the rest of the
 * console. Nothing in the game reads any of this.
 */

import { selectAll } from "../src/storage/selectAll.js";
import { shortName } from "../src/storage/profile.js";
import { firstKickoff } from "../src/engine/lineupLock.js";
import { PLAYBOOK, REVENGE, TRASH_PER_DAY } from "../src/chat/moves.js";
import { SCREEN_KEYS, MAX_SCREEN_SECONDS, cleanScreenTime } from "../src/storage/screenTime.js";
import { STAT_PARTS, STAT_CLICKS_PER_HOUR } from "../src/storage/statClicks.js";
import { verifyAccount, verifySiteAdmin, AUTH_ERRORS } from "./auth.js";
import { schemeDeadlineOfPeriod, zoneOf } from "./autoCycle.js";
import { nextLocalDeadline, wallClock } from "./tz.js";
import { allUsers } from "./adminConsole.js";

const fail = (status, error, extra = {}) => ({ status, body: { ok: false, error, ...extra } });
const good = (body) => ({ status: 200, body: { ok: true, ...body } });
const refuse = () => fail(AUTH_ERRORS.notSiteAdmin.status, AUTH_ERRORS.notSiteAdmin.error);

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/* A week with no finalize yet is still in play - but not for ever: a week stuck in play
 * for a fortnight should not swallow everything after it. */
const LONGEST_WEEK = 9 * DAY;
/* Rows one person may send in an hour. The app sends one per screen every few minutes;
 * this is far above that and only there to stop a loop filling the table. */
export const SCREEN_ROWS_PER_HOUR = 120;

export const WINDOWS = ["schemes", "lineup", "games", "between"];

/* ------------------------------------------------------------- writing -- */

/** The app's batch of screen time. Quietly keeps what it can and drops the rest. */
export async function logScreenTime(db, { accountToken, entries = [], now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in first.");
  const rows = cleanScreenTime(entries, now);
  if (!rows.length) return good({ saved: 0 });

  const since = new Date(now - HOUR).toISOString();
  const { count, error: countError } = await db.from("screen_time")
    .select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", since);
  if (countError) return fail(500, countError.message);
  const room = SCREEN_ROWS_PER_HOUR - (count ?? 0);
  if (room <= 0) return good({ saved: 0 });

  /* A league is kept only if they are in it - the id comes from the browser. */
  const leagueIds = [...new Set(rows.map((r) => r.leagueId).filter(Boolean))];
  let mine = new Set();
  if (leagueIds.length) {
    const { data } = await db.from("league_members").select("league_id").eq("user_id", user.id).in("league_id", leagueIds);
    mine = new Set((data ?? []).map((m) => m.league_id));
  }
  const insert = rows.slice(0, room).map((r) => ({
    user_id: user.id,
    league_id: r.leagueId && mine.has(r.leagueId) ? r.leagueId : null,
    screen: r.screen,
    started_at: r.startedAt,
    seconds: r.seconds,
  }));
  const { error } = await db.from("screen_time").insert(insert);
  if (error) return fail(500, error.message);
  return good({ saved: insert.length });
}

/** One click on League -> Advanced Stats (Scott, 2026-12-21). Quietly dropped when it
 * cannot be kept - this must never get in the way of the game. */
export async function logStatClick(db, { accountToken, leagueId, part, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in first.");
  if (!STAT_PARTS.includes(part)) return fail(400, "Unknown part.");
  const { count, error: countError } = await db.from("stat_clicks")
    .select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", new Date(now - HOUR).toISOString());
  if (countError) return fail(500, countError.message);
  if ((count ?? 0) >= STAT_CLICKS_PER_HOUR) return good({ saved: 0 });
  /* A league is kept only if they are in it - the id comes from the browser. */
  let league = null;
  if (typeof leagueId === "string" && leagueId) {
    const { data } = await db.from("league_members").select("league_id").eq("user_id", user.id).eq("league_id", leagueId).limit(1);
    if (data && data.length) league = leagueId;
  }
  const { error } = await db.from("stat_clicks").insert({ user_id: user.id, league_id: league, part });
  if (error) return fail(500, error.message);
  return good({ saved: 1 });
}

/** The Usage card: for each part, how many people and how many clicks. Admins left out. */
export function statClickSummary(rows = [], admins = new Set()) {
  const parts = Object.fromEntries(STAT_PARTS.map((p) => [p, { clicks: 0, people: new Set() }]));
  const people = new Set();
  let clicks = 0;
  for (const r of rows) {
    if (admins.has(r.user_id) || !parts[r.part]) continue;
    parts[r.part].clicks += 1;
    parts[r.part].people.add(r.user_id);
    people.add(r.user_id);
    clicks += 1;
  }
  return {
    people: people.size,
    clicks,
    parts: STAT_PARTS.map((p) => ({ part: p, clicks: parts[p].clicks, people: parts[p].people.size })),
  };
}

/* ------------------------------------------------------------- windows -- */

/**
 * One week's windows as instants, or null when the week was never dealt.
 * @returns {{dealt, deadline, kickoff, end}|null} epoch ms; kickoff may be null
 */
export function weekWindows(league, period) {
  const dealt = Date.parse(period?.dealt_at ?? "");
  if (!Number.isFinite(dealt)) return null;
  const tz = zoneOf(league);
  const deadline = nextLocalDeadline(dealt, tz, schemeDeadlineOfPeriod(league, period));
  const kick = Date.parse(firstKickoff(period?.kickoffs ?? {}) ?? "");
  const finalized = Date.parse(period?.finalized_at ?? "");
  const end = Math.min(Number.isFinite(finalized) ? finalized : Infinity, dealt + LONGEST_WEEK);
  return { dealt, deadline, kickoff: Number.isFinite(kick) ? kick : null, end };
}

/** Which window an instant falls in for one week. */
export function windowIn(w, t) {
  if (!w || t < w.dealt || t >= w.end) return "between";
  if (t < w.deadline) return "schemes";
  /* No kickoff times known: everything after the deadline is game days. */
  if (w.kickoff == null || t >= w.kickoff) return "games";
  return "lineup";
}

/**
 * A classifier for every league at once: (leagueId, t) -> window.
 * @param {Array} leagues  `leagues` rows (id, tz)
 * @param {Array} periods  `periods` rows with `league_id` attached
 */
export function windowFinder(leagues, periods) {
  const leagueOf = new Map(leagues.map((l) => [l.id, l]));
  const weeks = new Map();
  for (const p of periods) {
    const w = weekWindows(leagueOf.get(p.league_id) ?? {}, p);
    if (!w) continue;
    if (!weeks.has(p.league_id)) weeks.set(p.league_id, []);
    weeks.get(p.league_id).push(w);
  }
  for (const list of weeks.values()) list.sort((a, b) => a.dealt - b.dealt);
  return (leagueId, t) => {
    const list = weeks.get(leagueId);
    if (!list) return "between";
    /* The latest week dealt at or before t. */
    let hit = null;
    for (const w of list) { if (w.dealt <= t) hit = w; else break; }
    return windowIn(hit, t);
  };
}

/* --------------------------------------------------------------- report -- */

const zeroWindows = () => ({ schemes: 0, lineup: 0, games: 0, between: 0 });
const minutes = (s) => Math.round((s / 60) * 10) / 10;
const mins = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, minutes(v)]));

/**
 * Everything the Usage tab shows. Pure, so the counting rules are tested without a
 * database.
 *
 * @param {object} input
 * @param {Array} input.screen    screen_time rows (user_id, league_id, screen, started_at, seconds)
 * @param {Array} input.messages  chat_messages rows in the range
 * @param {Array} input.reports   chat_reports rows in the range
 * @param {Array} input.members   league_members rows (league_id, user_id)
 * @param {Array} input.leagues   leagues rows (id, name, mode, tz)
 * @param {Array} input.periods   periods rows with league_id
 * @param {Array} input.profiles  profiles rows (user_id, first_name, last_name)
 * @param {Map}   input.emails    user id -> email
 * @param {Set}   input.admins    user ids to leave out
 */
export function usageSummary({ screen = [], messages = [], reports = [], members = [], leagues = [], periods = [], profiles = [], emails = new Map(), admins = new Set(), from, to }) {
  const windowOf = windowFinder(leagues, periods);
  const leagueOf = new Map(leagues.map((l) => [l.id, l]));
  const profileOf = new Map(profiles.map((p) => [p.user_id, p]));
  const realMembers = members.filter((m) => m.user_id && !admins.has(m.user_id) && leagueOf.has(m.league_id));
  const leaguesOfUser = new Map();
  for (const m of realMembers) {
    if (!leaguesOfUser.has(m.user_id)) leaguesOfUser.set(m.user_id, []);
    leaguesOfUser.get(m.user_id).push(m.league_id);
  }

  /* --- screen time --- */
  const byScreen = Object.fromEntries([...SCREEN_KEYS].map((k) => [k, zeroWindows()]));
  const people = new Map();
  const person = (id) => {
    if (!people.has(id)) {
      const p = profileOf.get(id);
      people.set(id, {
        userId: id,
        name: shortName(p?.first_name, p?.last_name),
        email: emails.get(id) ?? null,
        leagues: (leaguesOfUser.get(id) ?? []).length,
        myTeam: zeroWindows(),
        app: zeroWindows(),
        chatSeconds: 0,
        posts: 0,
        moves: 0,
        days: new Set(),
      });
    }
    return people.get(id);
  };
  for (const r of screen) {
    if (!r.user_id || admins.has(r.user_id)) continue;
    const t = Date.parse(r.started_at) + (r.seconds * 1000) / 2;
    let win = "between";
    if (r.league_id) win = windowOf(r.league_id, t);
    else {
      for (const id of leaguesOfUser.get(r.user_id) ?? []) {
        const w = windowOf(id, t);
        if (w !== "between") { win = w; break; }
      }
    }
    const s = Math.min(r.seconds, MAX_SCREEN_SECONDS);
    if (byScreen[r.screen]) byScreen[r.screen][win] += s;
    const p = person(r.user_id);
    p.app[win] += s;
    if (r.screen === "myteam") p.myTeam[win] += s;
    if (r.screen === "chat") p.chatSeconds += s;
    p.days.add(new Date(t).toISOString().slice(0, 10));
  }

  /* --- chat --- */
  const moveCounts = new Map([...PLAYBOOK, ...REVENGE].map((m) => [m.id, { id: m.id, head: m.head, revenge: REVENGE.includes(m), uses: 0, senders: new Set() }]));
  const chat = {
    messages: 0, text: 0, moves: 0, revenge: 0, aboutPlayers: 0, replies: 0,
    atEveryone: 0, atOneTeam: 0, removed: 0, reports: reports.length,
    byWindow: zeroWindows(), byWeekday: [0, 0, 0, 0, 0, 0, 0],
  };
  const movesPerDay = new Map();
  const perLeague = new Map();
  const posters = new Set();
  for (const m of messages) {
    if (!m.user_id || admins.has(m.user_id)) continue;
    const t = Date.parse(m.created_at);
    chat.messages += 1;
    if (m.removed_at) chat.removed += 1;
    if (m.reply_to) chat.replies += 1;
    if (m.player_id) chat.aboutPlayers += 1;
    if (m.kind === "move") {
      chat.moves += 1;
      if (m.target_all) chat.atEveryone += 1; else if (m.target_team_id) chat.atOneTeam += 1;
      const mc = moveCounts.get(m.move_id);
      if (mc) { mc.uses += 1; mc.senders.add(m.user_id); if (mc.revenge) chat.revenge += 1; }
      const tz = zoneOf(leagueOf.get(m.league_id));
      const w = wallClock(t, tz);
      const key = m.user_id + "|" + m.league_id + "|" + w.year + "-" + w.month + "-" + w.day;
      movesPerDay.set(key, (movesPerDay.get(key) ?? 0) + 1);
    } else chat.text += 1;
    chat.byWindow[windowOf(m.league_id, t)] += 1;
    chat.byWeekday[wallClock(t, zoneOf(leagueOf.get(m.league_id))).weekday] += 1;
    posters.add(m.user_id);
    const p = person(m.user_id);
    p.posts += 1;
    if (m.kind === "move") p.moves += 1;
    if (!perLeague.has(m.league_id)) perLeague.set(m.league_id, { messages: 0, moves: 0, posters: new Set(), last: null });
    const pl = perLeague.get(m.league_id);
    pl.messages += 1;
    if (m.kind === "move") pl.moves += 1;
    pl.posters.add(m.user_id);
    if (!pl.last || m.created_at > pl.last) pl.last = m.created_at;
  }

  /* Readers: anybody with time on the Chat tab. */
  const readers = new Set([...people.values()].filter((p) => p.chatSeconds > 0).map((p) => p.userId));
  const membersOf = new Map();
  for (const m of realMembers) {
    if (!membersOf.has(m.league_id)) membersOf.set(m.league_id, new Set());
    membersOf.get(m.league_id).add(m.user_id);
  }
  const inLeagues = new Set(realMembers.map((m) => m.user_id));
  const chatLeagues = [...perLeague.keys()];
  const inChatLeagues = new Set(chatLeagues.flatMap((id) => [...(membersOf.get(id) ?? [])]));

  const active = [...people.values()].filter((p) => Object.values(p.app).some((s) => s > 0) || p.posts > 0);
  const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);

  return {
    from, to,
    screenTime: {
      recorded: screen.length > 0,
      people: [...people.values()].filter((p) => total(p.app) > 0).length,
      minutes: minutes([...people.values()].reduce((a, p) => a + total(p.app), 0)),
      byScreen: Object.fromEntries(Object.entries(byScreen).map(([k, v]) => [k, mins(v)])),
    },
    people: active.map((p) => ({
      userId: p.userId,
      name: p.name,
      email: p.email,
      leagues: p.leagues,
      daysUsed: p.days.size,
      myTeam: mins(p.myTeam),
      app: mins(p.app),
      totalMinutes: minutes(total(p.app)),
      chatMinutes: minutes(p.chatSeconds),
      posts: p.posts,
      moves: p.moves,
    })).sort((a, b) => b.totalMinutes - a.totalMinutes || b.posts - a.posts),
    neverSeen: [...inLeagues].filter((id) => !people.has(id)).length,
    peopleInLeagues: inLeagues.size,
    chat: {
      ...chat,
      posters: posters.size,
      readers: readers.size,
      readOnly: [...readers].filter((id) => !posters.has(id)).length,
      leaguesWithChat: chatLeagues.length,
      leaguesInAll: leagues.length,
      membersOfChatLeagues: inChatLeagues.size,
      dailyLimitHits: [...movesPerDay.values()].filter((n) => n >= TRASH_PER_DAY).length,
      byMove: [...moveCounts.values()].map((m) => ({ id: m.id, head: m.head, revenge: m.revenge, uses: m.uses, senders: m.senders.size }))
        .sort((a, b) => b.uses - a.uses || a.head.localeCompare(b.head)),
      leagues: chatLeagues.map((id) => {
        const pl = perLeague.get(id);
        const l = leagueOf.get(id);
        return {
          leagueId: id,
          name: l?.name ?? "(deleted league)",
          mode: l?.mode ?? null,
          members: membersOf.get(id)?.size ?? 0,
          posters: pl.posters.size,
          messages: pl.messages,
          moves: pl.moves,
          lastAt: pl.last,
        };
      }).sort((a, b) => b.messages - a.messages),
    },
  };
}

/** The Usage tab. `days`: how far back, 1-90. */
export async function adminUsage(db, { accountToken, days = 7, now = Date.now() }) {
  if (!(await verifySiteAdmin(db, accountToken))) return refuse();
  const span = Math.min(90, Math.max(1, Math.round(Number(days) || 7)));
  const from = new Date(now - span * DAY).toISOString();
  const to = new Date(now).toISOString();
  /* Weeks dealt up to LONGEST_WEEK before the range can still be in play inside it. */
  const periodsFrom = new Date(now - span * DAY - LONGEST_WEEK).toISOString();

  const must = (r, what) => {
    if (r.error) throw new Error("Could not read " + what + ": " + r.error.message);
    return r.data ?? [];
  };
  /* The table arrives with 20261220000000; before then the tab still shows chat. */
  const readScreen = async () => {
    const r = await selectAll(() => db.from("screen_time").select("id, user_id, league_id, screen, started_at, seconds")
      .gte("started_at", from).order("id"));
    return r.error ? { rows: [], missing: true } : { rows: r.data ?? [], missing: false };
  };
  const readChat = async () => {
    const r = await selectAll(() => db.from("chat_messages")
      .select("id, league_id, user_id, kind, move_id, target_team_id, target_all, reply_to, player_id, created_at, removed_at")
      .gte("created_at", from).order("id"));
    return r.error ? [] : (r.data ?? []);
  };
  /* The table arrives with 20261223000000; before then the card says so. */
  const readStatClicks = async () => {
    const r = await selectAll(() => db.from("stat_clicks").select("id, user_id, part").gte("created_at", from).order("id"));
    return r.error ? null : (r.data ?? []);
  };
  const readReports = async () => {
    const r = await db.from("chat_reports").select("id").gte("created_at", from).limit(5000);
    return r.error ? [] : (r.data ?? []);
  };

  const [statClicks, screen, messages, reports, members, leagues, seasons, users, profiles, adminRows] = await Promise.all([
    readStatClicks(),
    readScreen(),
    readChat(),
    readReports(),
    selectAll(() => db.from("league_members").select("id, league_id, user_id").order("id")).then((r) => must(r, "league_members")),
    selectAll(() => db.from("leagues").select("id, name, mode, tz").order("id")).then((r) => must(r, "leagues")),
    selectAll(() => db.from("seasons").select("id, league_id").order("id")).then((r) => must(r, "seasons")),
    allUsers(db),
    selectAll(() => db.from("profiles").select("user_id, first_name, last_name").order("user_id")).then((r) => r.data ?? []),
    db.from("site_admins").select("email").then((r) => r.data ?? []),
  ]);
  const seasonLeague = new Map(seasons.map((s) => [s.id, s.league_id]));
  const periodRows = must(await selectAll(() => db.from("periods")
    .select("id, season_id, dealt_at, finalized_at, kickoffs")
    .gte("dealt_at", periodsFrom).order("id")), "periods");
  const periods = periodRows.map((p) => ({ ...p, league_id: seasonLeague.get(p.season_id) })).filter((p) => p.league_id);

  const adminEmails = new Set(adminRows.map((a) => String(a.email).toLowerCase()));
  const admins = new Set(users.filter((u) => u.email && adminEmails.has(u.email.toLowerCase())).map((u) => u.id));
  const emails = new Map(users.map((u) => [u.id, u.email]));

  return good({
    days: span,
    screenTimeReady: !screen.missing,
    advancedStats: statClicks ? statClickSummary(statClicks, admins) : null,
    ...usageSummary({ screen: screen.rows, messages, reports, members, leagues, periods, profiles, emails, admins, from, to }),
  });
}
