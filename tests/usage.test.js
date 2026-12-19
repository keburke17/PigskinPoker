/* The Usage tab's rules (server/usage.js, src/storage/screenTime.js): which part of the
 * week a minute falls in, what a batch from the browser may hold, and the counting.
 * Pure - the database half is in tests/server.test.js. */

import { describe, it, expect } from "vitest";
import { weekWindows, windowIn, windowFinder, usageSummary } from "../server/usage.js";
import { cleanScreenTime, MAX_SCREEN_SECONDS, MAX_SCREEN_BATCH } from "../src/storage/screenTime.js";

const ET = { id: "L1", name: "Gridiron", mode: "season", tz: "America/New_York" };
/* Week dealt Tue Dec 15 2026 6am ET (11:00Z). Thursday game Dec 17 8:15pm ET (Fri 01:15Z),
 * Sunday games, finalized Tue Dec 22 6am ET. */
const WEEK = {
  league_id: "L1",
  dealt_at: "2026-12-15T11:00:00Z",
  finalized_at: "2026-12-22T11:00:00Z",
  kickoffs: { KC: { at: "2026-12-18T01:15:00Z" }, DEN: { at: "2026-12-18T01:15:00Z" }, BUF: { at: "2026-12-20T18:00:00Z" } },
};
const at = (iso) => Date.parse(iso);

describe("the week's windows", () => {
  it("runs deal > Thursday 3am > first kickoff > scored", () => {
    const w = weekWindows(ET, WEEK);
    expect(new Date(w.deadline).toISOString()).toBe("2026-12-17T08:00:00.000Z"); // Thu 3am ET
    expect(windowIn(w, at("2026-12-15T10:59:00Z"))).toBe("between");
    expect(windowIn(w, at("2026-12-16T20:00:00Z"))).toBe("schemes");
    expect(windowIn(w, at("2026-12-17T12:00:00Z"))).toBe("lineup");
    expect(windowIn(w, at("2026-12-18T02:00:00Z"))).toBe("games");
    expect(windowIn(w, at("2026-12-21T03:00:00Z"))).toBe("games"); // Sunday night
    expect(windowIn(w, at("2026-12-22T12:00:00Z"))).toBe("between");
  });

  it("moves the deadline to Wednesday 3am in a week with a Wednesday game", () => {
    const wed = { ...WEEK, kickoffs: { ...WEEK.kickoffs, NYG: { at: "2026-12-16T21:30:00Z" } } };
    const w = weekWindows(ET, wed);
    expect(new Date(w.deadline).toISOString()).toBe("2026-12-16T08:00:00.000Z");
    expect(windowIn(w, at("2026-12-16T12:00:00Z"))).toBe("lineup");
    expect(windowIn(w, at("2026-12-16T22:00:00Z"))).toBe("games");
  });

  it("counts a week not yet scored as in play, but not for ever", () => {
    const w = weekWindows(ET, { ...WEEK, finalized_at: null });
    expect(windowIn(w, at("2026-12-22T12:00:00Z"))).toBe("games");
    expect(windowIn(w, at("2027-01-05T12:00:00Z"))).toBe("between");
  });

  it("calls everything after the deadline game days when kickoffs are unknown, and an undealt week nothing", () => {
    const w = weekWindows(ET, { ...WEEK, kickoffs: null });
    expect(windowIn(w, at("2026-12-17T12:00:00Z"))).toBe("games");
    expect(weekWindows(ET, { ...WEEK, dealt_at: null })).toBeNull();
  });

  it("finds the right week of several, and nothing for a league with none", () => {
    const next = { ...WEEK, dealt_at: "2026-12-22T11:00:00Z", finalized_at: null };
    const find = windowFinder([ET], [next, WEEK]);
    expect(find("L1", at("2026-12-16T20:00:00Z"))).toBe("schemes");
    expect(find("L1", at("2026-12-23T20:00:00Z"))).toBe("schemes");
    expect(find("L2", at("2026-12-16T20:00:00Z"))).toBe("between");
  });
});

describe("a batch from the browser", () => {
  const NOW = at("2026-12-19T12:00:00Z");
  const ok = { screen: "myteam", leagueId: "11111111-2222-3333-4444-555555555555", startedAt: "2026-12-19T11:50:00Z", seconds: 120 };

  it("keeps good rows and quietly drops the rest", () => {
    const rows = cleanScreenTime([
      ok,
      { ...ok, screen: "admin" },
      { ...ok, seconds: 0 },
      { ...ok, startedAt: "2026-12-10T00:00:00Z" }, // too old
      { ...ok, startedAt: "2026-12-20T00:00:00Z" }, // the future
      { ...ok, seconds: 5000 },
      { ...ok, leagueId: "not-a-uuid" },
      { screen: "homepage", leagueId: ok.leagueId, startedAt: ok.startedAt, seconds: 30 },
    ], NOW);
    expect(rows).toEqual([
      { screen: "myteam", leagueId: ok.leagueId, startedAt: "2026-12-19T11:50:00.000Z", seconds: 120 },
      { screen: "myteam", leagueId: ok.leagueId, startedAt: "2026-12-19T11:50:00.000Z", seconds: MAX_SCREEN_SECONDS },
      { screen: "myteam", leagueId: null, startedAt: "2026-12-19T11:50:00.000Z", seconds: 120 },
      { screen: "homepage", leagueId: null, startedAt: "2026-12-19T11:50:00.000Z", seconds: 30 },
    ]);
    expect(cleanScreenTime(Array(50).fill(ok), NOW)).toHaveLength(MAX_SCREEN_BATCH);
    expect(cleanScreenTime("nope", NOW)).toEqual([]);
  });
});

describe("the report", () => {
  const base = {
    leagues: [ET, { id: "L2", name: "Quiet", mode: "table", tz: "America/New_York" }],
    periods: [WEEK],
    members: [
      { league_id: "L1", user_id: "u1" }, { league_id: "L1", user_id: "u2" },
      { league_id: "L1", user_id: "admin" }, { league_id: "L2", user_id: "u3" },
    ],
    profiles: [{ user_id: "u1", first_name: "Pat", last_name: "Quinn" }],
    emails: new Map([["u1", "pat@example.test"]]),
    admins: new Set(["admin"]),
  };
  const row = (user, screen, iso, seconds, league = "L1") => ({ user_id: user, league_id: screen === "homepage" ? null : league, screen, started_at: iso, seconds });

  it("splits My Team and the whole app by window, gives homepage time its league's window, and leaves admins out", () => {
    const r = usageSummary({
      ...base,
      screen: [
        row("u1", "myteam", "2026-12-16T20:00:00Z", 600),   // schemes
        row("u1", "myteam", "2026-12-17T12:00:00Z", 300),   // lineup
        row("u1", "results", "2026-12-20T19:00:00Z", 900),  // games
        row("u1", "homepage", "2026-12-20T20:00:00Z", 120), // games, by L1
        row("u2", "chat", "2026-12-16T20:00:00Z", 60),
        row("admin", "myteam", "2026-12-16T20:00:00Z", 900),
      ],
      messages: [],
    });
    const pat = r.people.find((p) => p.userId === "u1");
    expect(pat).toMatchObject({ name: "Pat Q.", email: "pat@example.test", daysUsed: 3, totalMinutes: 32 });
    expect(pat.myTeam).toEqual({ schemes: 10, lineup: 5, games: 0, between: 0 });
    expect(pat.app).toEqual({ schemes: 10, lineup: 5, games: 17, between: 0 });
    expect(r.screenTime.byScreen.myteam).toEqual({ schemes: 10, lineup: 5, games: 0, between: 0 });
    expect(r.screenTime.byScreen.homepage.games).toBe(2);
    expect(r.people.some((p) => p.userId === "admin")).toBe(false);
    expect(r.screenTime.people).toBe(2);
    expect(r.peopleInLeagues).toBe(3);
    expect(r.neverSeen).toBe(1); // u3
  });

  it("counts chat: posters and readers who never post, moves used and unused, the daily limit, and when", () => {
    const msg = (user, extra = {}) => ({ league_id: "L1", user_id: user, kind: "text", created_at: "2026-12-16T20:00:00Z", ...extra });
    const r = usageSummary({
      ...base,
      screen: [row("u1", "chat", "2026-12-16T20:00:00Z", 60), row("u2", "chat", "2026-12-16T20:00:00Z", 60)],
      messages: [
        msg("u1"),
        msg("u1", { reply_to: "m0" }),
        msg("u1", { kind: "move", move_id: "flag", target_all: true }),
        msg("u1", { kind: "move", move_id: "flag", target_team_id: "t2" }),
        msg("u1", { kind: "move", move_id: "remorse", target_team_id: "t2", created_at: "2026-12-16T21:00:00Z" }),
        msg("u1", { created_at: "2026-12-20T19:00:00Z", removed_at: "2026-12-20T19:05:00Z" }),
        msg("admin"),
      ],
      reports: [{ id: "r1" }],
    });
    const c = r.chat;
    expect(c).toMatchObject({
      messages: 6, text: 3, moves: 3, revenge: 1, replies: 1, atEveryone: 1, atOneTeam: 2,
      removed: 1, reports: 1, posters: 1, readers: 2, readOnly: 1,
      leaguesWithChat: 1, membersOfChatLeagues: 2, dailyLimitHits: 1,
    });
    expect(c.byWindow).toEqual({ schemes: 5, lineup: 0, games: 1, between: 0 });
    expect(c.byWeekday[3]).toBe(5); // Wednesday, Eastern
    expect(c.byMove[0]).toMatchObject({ id: "flag", uses: 2, senders: 1 });
    expect(c.byMove.find((m) => m.id === "doink").uses).toBe(0);
    expect(c.leagues).toEqual([expect.objectContaining({ leagueId: "L1", name: "Gridiron", members: 2, posters: 1, messages: 6, moves: 3 })]);
  });
});
