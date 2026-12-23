/* The site's traffic and the leagues-open email (Scott, 2026-12-20): the pure rules.
 * The database half is in tests/server.test.js and tests/rls.test.js. */

import { describe, it, expect } from "vitest";
import { cleanPageView, dayOf, pageOfRoute, sourceOf, trafficSummary } from "../src/storage/traffic.js";
import { leaguesOpenNewsDue, NEWS_WINDOW_DAYS } from "../server/news.js";
import { renderLeaguesOpen } from "../server/email/templates.js";
import { NEWS, ALL, mintToken, readToken, prefUpdateFor, kindWords } from "../server/email/unsubscribe.js";

const LEAGUE = "11111111-2222-3333-4444-555555555555";

describe("a page view", () => {
  it("names the page from the route", () => {
    expect(pageOfRoute({ name: "landing" })).toBe("home");
    expect(pageOfRoute({ name: "league", leagueId: LEAGUE })).toBe("league");
    expect(pageOfRoute({ name: "join", code: "X" })).toBe("join");
    expect(pageOfRoute({ name: "admin" })).toBe("admin");
    expect(pageOfRoute({ name: "unsubscribe" })).toBe("other");
  });

  it("keeps a league only on a league page, and only a real id", () => {
    expect(cleanPageView({ page: "league", leagueId: LEAGUE }).row.league_id).toBe(LEAGUE);
    expect(cleanPageView({ page: "home", leagueId: LEAGUE }).row.league_id).toBeNull();
    expect(cleanPageView({ page: "league", leagueId: "'; drop table" }).row.league_id).toBeNull();
    expect(cleanPageView({ page: "nowhere" }).error).toBeTruthy();
  });

  it("takes an ad's utm_source first, else the referring site, never our own", () => {
    expect(sourceOf("https://www.week2week.games/?utm_source=Facebook&utm_campaign=x", "https://l.facebook.com/", "www.week2week.games")).toBe("facebook");
    expect(sourceOf("https://www.week2week.games/", "https://www.reddit.com/r/fantasyfootball/comments/abc", "www.week2week.games")).toBe("reddit.com");
    expect(sourceOf("https://www.week2week.games/l/1", "https://www.week2week.games/", "www.week2week.games")).toBeNull();
    expect(sourceOf("https://www.week2week.games/", "", "www.week2week.games")).toBeNull();
    expect(cleanPageView({ page: "home", source: "<b>Evil</b> site!" }).row.source).toBe("bevilbsite");
  });
});

describe("the Traffic tab's numbers", () => {
  const now = Date.parse("2026-12-20T17:00:00Z"); // noon in New York
  const H = 60 * 60 * 1000;
  const at = (hoursAgo) => new Date(now - hoursAgo * H).toISOString();

  it("counts visits, the signed-out homepage, league opens, sources and new accounts, leaving the admins out", () => {
    const s = trafficSummary({
      now,
      views: [
        { page: "home", visitor: "aaaaaaaa", signed_in: false, user_id: null, source: "facebook", created_at: at(1) },
        { page: "home", visitor: "aaaaaaaa", signed_in: false, user_id: null, source: null, created_at: at(2) },
        { page: "home", visitor: "bbbbbbbb", signed_in: true, user_id: "u1", source: "reddit.com", created_at: at(30) },
        { page: "league", league_id: LEAGUE, visitor: "bbbbbbbb", signed_in: true, user_id: "u1", source: null, created_at: at(30) },
        { page: "league", league_id: LEAGUE, visitor: "cccccccc", signed_in: true, user_id: "u2", source: null, created_at: at(3) },
        { page: "home", visitor: "dddddddd", signed_in: false, user_id: null, source: "facebook", created_at: at(24 * 10) },
        { page: "league", league_id: LEAGUE, visitor: "admin123", signed_in: true, user_id: "admin", source: null, created_at: at(1) },
      ],
      previews: [{ game: "season", visitor: "aaaaaaaa", signed_in: false, user_id: null, created_at: at(1) }],
      users: [{ id: "u1", created_at: at(5) }, { id: "u2", created_at: at(24 * 20) }, { id: "admin", created_at: at(1) }],
      admins: new Set(["admin"]),
      leagueNames: { [LEAGUE]: "The Sunday Boys" },
      newsList: 4,
    });
    expect(s.week).toEqual({
      visits: 5, devices: 3, homeVisits: 3, homeSignedOut: 2, homeSignedOutDevices: 1,
      leagueOpens: 2, previewOpens: 1, newAccounts: 1, champOpens: 0, champDevices: 0, champHands: 0,
    });
    expect(s.today).toMatchObject({ day: "2026-12-20", visits: 3, homeOut: 2, leagueOpens: 1, previews: 1, newAccounts: 1, devices: 2 });
    expect(s.daily).toHaveLength(14);
    expect(s.daily[1]).toMatchObject({ day: "2026-12-19", visits: 2, homeIn: 1, leagueOpens: 1 });
    expect(s.sources).toEqual([
      { source: "facebook", visits: 2, devices: 2 },
      { source: "reddit.com", visits: 1, devices: 1 },
    ]);
    expect(s.leagues).toEqual([{ leagueId: LEAGUE, name: "The Sunday Boys", opens: 2, devices: 2 }]);
    expect(s.previews.season).toEqual({ thisWeek: 1, total: 1, devices: 1, signedOut: 1 });
    expect(s.newsList).toBe(4);
  });

  it("puts a late-evening visit on New York's day, not London's", () => {
    expect(dayOf("2026-12-21T03:00:00Z")).toBe("2026-12-20");
  });
});

describe("the leagues-open email", () => {
  it("is due from June 1 in New York for a month, and not otherwise", () => {
    expect(leaguesOpenNewsDue(Date.parse("2027-05-31T12:00:00Z"))).toBeNull();
    expect(leaguesOpenNewsDue(Date.parse("2027-06-01T03:59:00Z"))).toBeNull(); // still May 31 in New York
    expect(leaguesOpenNewsDue(Date.parse("2027-06-01T04:00:00Z"))).toMatchObject({ year: 2027 });
    expect(leaguesOpenNewsDue(Date.parse("2027-06-20T12:00:00Z"))).toMatchObject({ year: 2027 });
    expect(leaguesOpenNewsDue(Date.parse("2027-06-01T04:00:00Z") + NEWS_WINDOW_DAYS * 86400000)).toBeNull();
    expect(leaguesOpenNewsDue(Date.parse("2026-12-20T12:00:00Z"))).toBeNull();
  });

  it("says Week to Week, names the three games, and carries its own way out", () => {
    const m = renderLeaguesOpen({ year: 2027, site: "https://www.week2week.games", unsubscribeUrl: "https://www.week2week.games/unsubscribe?t=abc" });
    expect(m.subject).toBe("Week to Week is open for 2027");
    for (const part of [m.text, m.html]) {
      expect(part).toContain("Last Digit");
      expect(part).toContain("unsubscribe?t=abc");
      expect(part).not.toMatch(/pigskin|poker/i);
    }
    expect(m.text).toContain("you asked to hear when leagues open");
  });

  it("has an unsubscribe link that turns off this email and nothing else", () => {
    const env = { NOTIFY_SIGNING_SECRET: "x".repeat(32) };
    const read = readToken(mintToken("user-1", NEWS, env), env);
    expect(read).toEqual({ ok: true, userId: "user-1", kind: NEWS });
    expect(prefUpdateFor(NEWS)).toEqual({ site_news: false });
    expect(prefUpdateFor(ALL)).not.toHaveProperty("site_news"); // "all league email" stays about leagues
    expect(kindWords(NEWS)).toContain("new leagues");
  });
});
