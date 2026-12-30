/**
 * The homepage (Scott, 2026-11-04): your leagues with what each is doing this week, then
 * every game the site offers, two of them coming soon.
 *
 * Three layers, each pinned on its own: the server's facts about a league
 * (`leagueHomeFacts`, pure, no database), the words made from them (homeStatus.js), and
 * the screen (rendered to markup - this suite has no DOM, like leagueSwitch.test.js).
 */
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { leagueHomeFacts } from "../server/operations.js";
import { leagueStatus, leagueSubtitle } from "../src/components/homeStatus.js";
import { GAMES } from "../src/components/games.jsx";
import { LandingScreen } from "../src/components/LandingScreen.jsx";
import { gameDoor } from "../src/components/gameDoor.js";
import { publicCreationClosed, startDealAt, weeklySeasonClosed } from "../server/seasonStart.js";
import { beforeOpening } from "../server/offseason.js";

const SEASON = { id: "s1", league_id: "L", year: 2026, status: "active", playoff_completed: false };

describe("leagueHomeFacts - which week the homepage talks about", () => {
  const periods = [
    { season_id: "s1", type: "week", number: 1, phase: "finalized" },
    { season_id: "s1", type: "week", number: 2, phase: "dealt" },
    { season_id: "s1", type: "week", number: 3, phase: "pre-deal" },
  ];

  it("picks the first week not yet finalized, as the league's own screens do", () => {
    const f = leagueHomeFacts({ league: { mode: "season" }, seasons: [SEASON], periods });
    expect(f.period).toMatchObject({ type: "week", number: 2, phase: "dealt" });
    expect(f.game).toBe("season");
    expect(f.seats).toBe(null);
  });

  it("falls back to the last period when every one is finalized, playoffs after weeks", () => {
    const done = [
      { season_id: "s1", type: "playoff", number: 1, phase: "finalized" },
      { season_id: "s1", type: "week", number: 18, phase: "finalized" },
    ];
    const f = leagueHomeFacts({ league: { mode: "season" }, seasons: [SEASON], periods: done });
    expect(f.period).toMatchObject({ type: "playoff", number: 1, phase: "finalized" });
  });

  it("ignores another season's periods, and prefers the active season", () => {
    const old = { id: "s0", league_id: "L", year: 2025, status: "complete", playoff_completed: true };
    const f = leagueHomeFacts({
      league: { mode: "season" },
      seasons: [old, SEASON],
      periods: [{ season_id: "s0", type: "week", number: 9, phase: "dealt" }, ...periods],
    });
    expect(f.period.number).toBe(2);
    expect(f.seasonOver).toBe(false);
  });

  it("reports a table's seats, and carries the scheme clock and timezone", () => {
    const f = leagueHomeFacts({
      league: { mode: "table", table_seats: 8, auto_process_schemes: true, tz: "America/Chicago" },
      seasons: [SEASON],
      periods,
      seated: 6,
    });
    expect(f).toMatchObject({ game: "table", seats: 8, seated: 6, autoProcessSchemes: true, tz: "America/Chicago" });
  });

  it("has no period at all for a league with no season yet", () => {
    expect(leagueHomeFacts({ league: { mode: "season" } }).period).toBe(null);
  });
});

describe("the status line", () => {
  const base = { game: "season", period: { type: "week", number: 9, phase: "dealt" } };

  it("names the deadline only when the league's scheme clock is on", () => {
    const at = Date.UTC(2026, 10, 4, 12);
    expect(leagueStatus({ ...base, autoProcessSchemes: true, tz: "America/New_York" }, at))
      .toBe("Week 9 - Schemes due Thursday 3am EST");
    expect(leagueStatus({ ...base, autoProcessSchemes: false }, at)).toBe("Week 9 - Schemes open");
  });

  /* A Weekly table says Week, by the NFL week it plays (Scott, 2026-12-01) - it said
   * "Hand 4" until then. Its own count is the fallback when the NFL week is unknown. */
  it("says Week for a table, by its NFL week, and names the playoff round", () => {
    expect(leagueStatus({ game: "table", period: { type: "week", number: 4, phase: "pre-deal", nflWeek: 13 } }))
      .toBe("Week 13 - Waiting on the deal");
    expect(leagueStatus({ game: "table", period: { type: "week", number: 4, phase: "pre-deal" } }))
      .toBe("Week 4 - Waiting on the deal");
    expect(leagueStatus({ game: "table", period: { type: "week", number: 4, phase: "dealt" } }))
      .toBe("Week 4 - Schemes open");
    expect(leagueStatus({ game: "season", period: { type: "playoff", number: 2, phase: "stats" } }))
      .toBe("Playoffs round 2 - Scores coming in");
  });

  it("says the season is over once there is a champion", () => {
    expect(leagueStatus({ ...base, seasonOver: true })).toBe("Season over");
  });

  it("says nothing rather than something wrong when the facts did not arrive", () => {
    expect(leagueStatus({ name: "Old server row" })).toBe(null);
  });

  it("subtitles a league by game, role and team, and a table by its seats", () => {
    expect(leagueSubtitle({ game: "season", role: "manager", teamName: "Gridiron Gang" }))
      .toBe("Grab Bag \u00b7 Full Season - Gridiron Gang");
    expect(leagueSubtitle({ game: "table", role: "commissioner", teamName: "The House", seats: 8, seated: 6 }))
      .toBe("Grab Bag \u00b7 Weekly - Commissioner - The House - 6 of 8 in");
  });
});

describe("the homepage screen", () => {
  const props = {
    leaguesLoading: false,
    onSignInWithEmail: () => {},
    onRedeemInvite: () => {},
    onCreateLeague: () => {},
    onOpenLeague: () => {},
    onSignOut: () => {},
    error: null,
    setError: () => {},
  };

  it("lists each league with its status line", () => {
    const html = renderToStaticMarkup(
      React.createElement(LandingScreen, {
        ...props,
        account: { email: "scott@example.com" },
        leagues: [{ id: "a", name: "Sunday Crew", role: "manager", teamName: "Gridiron Gang", ...{ game: "season", period: { type: "week", number: 9, phase: "schemes-processed" } } }],
      }),
    );
    expect(html).toContain("Sunday Crew");
    expect(html).toContain("Week 9 - Schemes are in");
    expect(html).toContain("Log Out");
  });

  /* Early in the season, when every game is open to new leagues. */
  const OPEN = Date.UTC(2026, 8, 20);
  /* Christmas Eve: only Weekly can still be started. */
  const LATE = Date.UTC(2026, 11, 24);
  const draw = (more) => renderToStaticMarkup(React.createElement(LandingScreen, { ...props, account: null, leagues: [], ...more }));

  it("offers every live game with a PLAY button, and coming-soon games without one", () => {
    const html = draw({ now: OPEN });
    const live = GAMES.filter((g) => !g.comingSoon);
    const soon = GAMES.filter((g) => g.comingSoon);
    for (const g of live) expect(html).toContain('aria-label="Play ' + g.name + '"');
    expect((html.match(/>PLAY</g) || []).length).toBe(live.length);
    expect((html.match(/>Coming soon</g) || []).length).toBe(soon.length);
    // Signed out, the games are still there - looking around needs no email.
    expect(html).toContain("How it plays");
    expect(html).not.toContain("Log Out");
    expect(html).not.toContain("Notify me when leagues open");
  });

  /* Scott, 2026-12-24: not a PLAY that leads to a dead end, but when it is back - and a
   * way to be told. */
  it("says a closed game is closed and when it is back, and keeps its preview", () => {
    const html = draw({ now: LATE });
    expect(html).toContain('aria-label="Play Grab Bag \u00b7 Weekly"');
    expect(html).not.toContain('aria-label="Play Grab Bag \u00b7 Full Season"');
    expect(html).not.toContain('aria-label="Play Last Digit"');
    /* OQ-55: the playoff game is open until its own first deal, in January. */
    expect(html).toContain('aria-label="Play Grab Bag \u00b7 Playoffs"');
    expect((html.match(/new leagues open June 1/g) || []).length).toBe(2);
    expect((html.match(/>How it plays /g) || []).length).toBe(4);
    expect(html).toContain("Notify me when leagues open");
    expect(html).toContain("I have an invite code");
    expect(html).toContain("create an account");
  });

  it("still lets a site admin start a closed game, and stops asking somebody on the list", () => {
    const html = draw({ now: LATE, account: { email: "a@example.com" }, siteAdmin: true, profile: { newsEmails: true }, onNotifyMe: () => {} });
    expect(html).toContain("Start one anyway");
    expect(html).toContain("on the list for when leagues open");
    expect(html).not.toContain("Notify me when leagues open");
  });

  it("puts the weekly game first, as a league game, apart from Beat the Champ", () => {
    const html = draw({ now: LATE, onPlayChamp: () => {} });
    const at = (t) => html.indexOf(t);
    expect(at("Quick game, just for fun")).toBeGreaterThan(-1);
    expect(at("Quick game, just for fun")).toBeLessThan(at("The weekly game, with your friends"));
    expect(at("The weekly game, with your friends")).toBeLessThan(at("More games"));
  });

  /* Signed up and still choosing: the pictures stay until there is a league to show. */
  it("keeps the pictures for somebody signed in with no league, and only for them", () => {
    const me = { account: { email: "a@example.com" } };
    const tour = "Tuesday, a new team";
    const none = draw({ now: LATE, ...me });
    expect(none).toContain(tour);
    expect(none).toContain("You are not in a league yet");
    expect(draw({ now: LATE, ...me, leagues: [{ id: "a", name: "Sunday Crew", role: "manager", game: "table" }] })).not.toContain(tour);
    expect(draw({ now: LATE, ...me, leaguesLoading: true })).not.toContain(tour);
    expect(draw({ now: LATE, ...me, leaguesFailed: true })).not.toContain(tour);
  });

  it("shows the sign-in card as the leagues-open sign-up when that is what they asked for", () => {
    const html = draw({ initialMode: "signin", initialNotify: true });
    expect(html).toContain("Get An Email When Leagues Open");
    // Signed in, the card has nothing left to ask.
    expect(draw({ initialMode: "signin", account: { email: "a@example.com" } })).not.toContain("Email Me A Link");
  });

  it("puts the football on the title, not the card suits", () => {
    const html = renderToStaticMarkup(React.createElement(LandingScreen, { ...props, account: null, leagues: [] }));
    expect(html).toContain("Week to Week");
    expect(html).not.toMatch(/[♠♦]/);
  });
});

/* The homepage works out what is closed from the calendar, because a visitor is signed out
 * and the server only answers people who are not. They must not disagree. */
describe("what is closed, against the server's own rules", () => {
  const tz = "America/New_York";
  // The 2026 season: Thursday nights from September 10.
  const weekStarts = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [i + 1, new Date(Date.UTC(2026, 8, 11, 0, 20) + i * 7 * 864e5).toISOString()]));

  it("agrees at every hour around each opening and closing", () => {
    const moments = [Date.UTC(2026, 5, 1, 4), startDealAt(weekStarts, 10, tz), startDealAt(weekStarts, 18, tz)];
    for (const m of moments) {
      for (let h = -30; h <= 30; h++) {
        const now = m + h * 36e5;
        const early = beforeOpening(now, tz) && now < Date.UTC(2026, 6, 1);
        const closed = early || publicCreationClosed({ weekStarts, priorWeekStarts: null, now, tz });
        expect(gameDoor("season", now).open, "season " + new Date(now).toISOString()).toBe(!closed);
        expect(gameDoor("lastdigit", now).open).toBe(!closed);
        expect(gameDoor("table", now).open, "weekly " + new Date(now).toISOString()).toBe(!(early || weeklySeasonClosed({ weekStarts, now, tz })));
      }
    }
  });

  it("stays closed through the winter and spring", () => {
    for (const now of [Date.UTC(2027, 0, 6), Date.UTC(2027, 2, 1), Date.UTC(2027, 4, 31)]) {
      for (const mode of ["season", "table", "lastdigit"]) expect(gameDoor(mode, now).open).toBe(false);
    }
    expect(gameDoor("table", Date.UTC(2027, 5, 2)).open).toBe(true);
  });
});
