/* The site's traffic (Scott, 2026-12-20) - the rules both sides share.
 *
 * "Show me the amount of traffic the site is getting, how many times leagues are clicked
 * on ... I want to see if the homepage is getting traffic as well." Every page the app
 * shows is one row in `page_views`, signed out as well as in; the admin console's
 * Traffic tab adds them up.
 *
 * Pure, so the server's check and the numbers can be tested without a database.
 */

import { PREVIEW_GAMES } from "./previews.js";

export const PAGES = ["home", "league", "join", "admin", "champ", "other"];

/* More than this from one device in an hour is not counted - far above a real person
 * moving between screens, and a ceiling on a script. */
export const VIEWS_PER_HOUR = 120;

const VISITOR_RE = /^[A-Za-z0-9_-]{8,40}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page the app is on, as the traffic counts it, from a route. */
export function pageOfRoute(route) {
  const name = route?.name;
  if (name === "home" || name === "landing" || name === "notify" || name == null) return "home";
  if (name === "league") return "league";
  if (name === "join") return "join";
  if (name === "admin") return "admin";
  if (name === "champ") return "champ";
  return "other";
}

/**
 * Where a visitor came from, on their first page: an ad's `utm_source` if the link
 * carried one, otherwise the referring site's name ("facebook.com"), otherwise null.
 * Our own site is not a source. Nothing else from either URL is kept.
 */
export function sourceOf(href, referrer, ownHost) {
  try {
    const utm = new URL(href).searchParams.get("utm_source");
    if (utm) return cleanSource(utm);
  } catch { /* no URL, no utm */ }
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, "").toLowerCase();
    if (!host || (ownHost && host === String(ownHost).replace(/^www\./, "").toLowerCase())) return null;
    return cleanSource(host);
  } catch {
    return null;
  }
}

function cleanSource(v) {
  const s = String(v).toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 60);
  return s || null;
}

/**
 * Check one page view before it is saved.
 * @returns {{row: object} | {error: string}}
 */
export function cleanPageView({ page, leagueId, visitor, source } = {}) {
  if (!PAGES.includes(page)) return { error: "Which page?" };
  return {
    row: {
      page,
      league_id: page === "league" && UUID_RE.test(String(leagueId ?? "")) ? String(leagueId) : null,
      visitor: VISITOR_RE.test(String(visitor ?? "")) ? String(visitor) : null,
      source: source ? cleanSource(source) : null,
    },
  };
}

/** "2026-12-20", the day an instant falls on in the site's time zone. */
export function dayOf(iso, tz = "America/New_York") {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(iso));
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * The Traffic tab's numbers.
 *
 * @param {object} p
 * @param {Array} p.views     page_views rows: { page, league_id, visitor, signed_in, user_id, source, created_at }
 * @param {Array} p.previews  preview_opens rows: { game, visitor, signed_in, user_id, created_at }
 * @param {Array} p.users     every account: { id, created_at }
 * @param {Set<string>} p.admins  user ids left out of every number (Scott and Kyle)
 * @param {Object<string,string>} p.leagueNames  league id -> name
 * @param {number} p.champHands  Beat the Champ hands played to the end in the last 7 days
 * @param {number} p.newsList  how many people asked to be emailed when leagues open
 */
export function trafficSummary({ views = [], previews = [], users = [], admins = new Set(), leagueNames = {}, newsList = 0, champHands = 0, now = Date.now(), days = 14, tz = "America/New_York" }) {
  const keep = (r) => !(r.user_id && admins.has(r.user_id));
  const v = views.filter(keep);
  const pv = previews.filter(keep);
  const people = users.filter((u) => !admins.has(u.id));
  const weekAgo = now - 7 * DAY;
  const recent = (r) => new Date(r.created_at).getTime() >= weekAgo;
  const devices = (rows) => new Set(rows.map((r) => r.visitor).filter(Boolean)).size;

  /* Day by day, newest first. */
  const dayList = [];
  for (let i = 0; i < days; i++) dayList.push(dayOf(new Date(now - i * DAY).toISOString(), tz));
  const byDay = Object.fromEntries(dayList.map((d) => [d, { day: d, visits: 0, homeOut: 0, homeIn: 0, leagueOpens: 0, previews: 0, newAccounts: 0, _dev: new Set() }]));
  for (const r of v) {
    const b = byDay[dayOf(r.created_at, tz)];
    if (!b) continue;
    b.visits += 1;
    if (r.visitor) b._dev.add(r.visitor);
    if (r.page === "home") r.signed_in ? (b.homeIn += 1) : (b.homeOut += 1);
    if (r.page === "league") b.leagueOpens += 1;
  }
  for (const r of pv) { const b = byDay[dayOf(r.created_at, tz)]; if (b) b.previews += 1; }
  for (const u of people) { const b = u.created_at && byDay[dayOf(u.created_at, tz)]; if (b) b.newAccounts += 1; }
  const daily = dayList.map((d) => { const { _dev, ...rest } = byDay[d]; return { ...rest, devices: _dev.size }; });

  const week = v.filter(recent);
  const homeWeek = week.filter((r) => r.page === "home");
  const homeOutWeek = homeWeek.filter((r) => !r.signed_in);
  const champWeek = week.filter((r) => r.page === "champ");
  const leagueWeek = week.filter((r) => r.page === "league");

  /* Where people came from, over everything read (30 days). */
  const src = new Map();
  for (const r of v) {
    if (!r.source) continue;
    const s = src.get(r.source) ?? { source: r.source, visits: 0, _dev: new Set() };
    s.visits += 1;
    if (r.visitor) s._dev.add(r.visitor);
    src.set(r.source, s);
  }
  const sources = [...src.values()].map(({ _dev, ...s }) => ({ ...s, devices: _dev.size }))
    .sort((a, b) => b.devices - a.devices || b.visits - a.visits).slice(0, 10);

  /* The leagues opened most this week. */
  const lg = new Map();
  for (const r of leagueWeek) {
    if (!r.league_id) continue;
    const l = lg.get(r.league_id) ?? { leagueId: r.league_id, name: leagueNames[r.league_id] ?? "(deleted league)", opens: 0, _dev: new Set() };
    l.opens += 1;
    if (r.visitor) l._dev.add(r.visitor);
    lg.set(r.league_id, l);
  }
  const leagues = [...lg.values()].map(({ _dev, ...l }) => ({ ...l, devices: _dev.size }))
    .sort((a, b) => b.opens - a.opens).slice(0, 10);

  /* Previews by game, this week and in all that was read. */
  const previewsByGame = Object.fromEntries(PREVIEW_GAMES.map((g) => {
    const rows = pv.filter((r) => r.game === g);
    return [g, { thisWeek: rows.filter(recent).length, total: rows.length, devices: devices(rows), signedOut: rows.filter((r) => !r.signed_in).length }];
  }));

  return {
    week: {
      visits: week.length,
      devices: devices(week),
      homeVisits: homeWeek.length,
      homeSignedOut: homeOutWeek.length,
      homeSignedOutDevices: devices(homeOutWeek),
      leagueOpens: leagueWeek.length,
      previewOpens: pv.filter(recent).length,
      champOpens: champWeek.length,
      champDevices: devices(champWeek),
      champHands,
      newAccounts: people.filter((u) => u.created_at && new Date(u.created_at).getTime() >= weekAgo).length,
    },
    today: daily[0],
    daily,
    sources,
    leagues,
    previews: previewsByGame,
    newsList,
  };
}

/* The same random device id the previews use, so one person is one device in both. */
export { previewVisitorId as visitorId } from "./previews.js";
