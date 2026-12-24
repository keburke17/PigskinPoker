/**
 * The hand-written router.
 *
 * Written by hand rather than pulled in, per CLAUDE.md's rule that dependencies stay
 * boring - which makes these tests the thing standing in for a library's own test suite.
 * They run anywhere; no DOM, no stack, no network.
 */

import { describe, it, expect } from "vitest";
import { pageOfRoute } from "../src/storage/traffic.js";
import { DEFAULT_TAB, TABS, buildPath, parsePath } from "../src/routing/index.js";

describe("parsePath", () => {
  it("reads the landing page", () => {
    expect(parsePath("/")).toEqual({ name: "landing" });
    expect(parsePath("")).toEqual({ name: "landing" });
  });

  it("reads a league, defaulting to the scoreboard", () => {
    /* The default moved from "home" (season standings) to "results" (the week in
     * progress) with issues #29 and #30. Asserted through DEFAULT_TAB so the constant is
     * the single place the decision lives, and pinned literally on the line below so
     * changing it back is a deliberate edit to a test rather than a silent one. */
    expect(DEFAULT_TAB).toBe("results");
    expect(parsePath("/l/abc")).toEqual({ name: "league", leagueId: "abc", tab: DEFAULT_TAB });
  });

  it("reads a named tab", () => {
    expect(parsePath("/l/abc/comm")).toEqual({ name: "league", leagueId: "abc", tab: "comm" });
  });

  it("falls back to the default tab for one that does not exist", () => {
    // A stale bookmark or a typo should land somewhere real, not on a blank screen.
    expect(parsePath("/l/abc/not-a-tab").tab).toBe(DEFAULT_TAB);
  });

  it("reads Beat the Champ, the homepage's quick game, and builds it back", () => {
    expect(parsePath("/beat-the-champ")).toEqual({ name: "champ" });
    expect(buildPath({ name: "champ" })).toBe("/beat-the-champ");
    for (const r of [{ name: "admin", section: "champ" }, { name: "champ", view: "board" }, { name: "champ", view: "board", hand: "abc-123" }]) {
      expect(parsePath(buildPath(r))).toEqual(r);
    }
  });

  it("reads the leagues-open sign-up, which is counted as the homepage", () => {
    expect(parsePath("/notify")).toEqual({ name: "notify" });
    expect(buildPath({ name: "notify" })).toBe("/notify");
    expect(pageOfRoute({ name: "notify" })).toBe("home");
  });

  it("reads the site-admin screen, which is not inside a league", () => {
    /* /admin edits `player_pool`, which every league is copied from - so hanging it off
     * a league id would be a lie about what it changes (issue #40). Anyone may type the
     * URL; the screen asks the server whether they are an admin. */
    expect(parsePath("/admin")).toEqual({ name: "admin" });
    expect(parsePath("/admin/anything-else")).toEqual({ name: "admin" });
    expect(TABS).not.toContain("admin"); // never a league tab, whatever the nav draws
  });

  it("reads the admin console's places (docs/PLAN-AUTOMATIC-LEAGUES.md step 4)", () => {
    expect(parsePath("/admin/problems")).toEqual({ name: "admin", section: "problems" });
    expect(parsePath("/admin/coaches")).toEqual({ name: "admin", section: "coaches" });
    expect(parsePath("/admin/l/abc-123")).toEqual({ name: "admin", leagueId: "abc-123" });
    expect(parsePath("/admin/l")).toEqual({ name: "admin" }); // no id: the list
  });

  it("falls back to the landing page for anything unrecognised", () => {
    expect(parsePath("/nonsense")).toEqual({ name: "landing" });
    expect(parsePath("/l")).toEqual({ name: "landing" }); // no league id
  });

  it("reads an invite link, with and without a code", () => {
    // The texted-to-you flow. /join with no code is still the redeem screen.
    expect(parsePath("/join/ABC123-DEF4567890")).toEqual({ name: "join", code: "ABC123-DEF4567890" });
    expect(parsePath("/join")).toEqual({ name: "join", code: "" });
  });

  it("decodes a percent-encoded code", () => {
    expect(parsePath("/join/AB%20CD").code).toBe("AB CD");
  });

  it("ignores trailing and doubled slashes", () => {
    expect(parsePath("/l/abc/comm/")).toEqual({ name: "league", leagueId: "abc", tab: "comm" });
    expect(parsePath("//l//abc//")).toEqual({ name: "league", leagueId: "abc", tab: DEFAULT_TAB });
  });
});

describe("buildPath", () => {
  it("builds the admin path", () => {
    expect(buildPath({ name: "admin" })).toBe("/admin");
    expect(parsePath(buildPath({ name: "admin" }))).toEqual({ name: "admin" });
    for (const p of ["/admin/problems", "/admin/coaches", "/admin/l/abc-123"]) {
      expect(buildPath(parsePath(p))).toBe(p);
    }
  });

  it("is the inverse of parsePath for every shape", () => {
    // The two live next to each other precisely so they cannot drift; this is the check.
    const paths = ["/", "/join", "/join/ABC123-DEF4567890", "/l/abc", "/l/abc/comm", "/l/abc/rules", "/l/abc/home"];
    for (const p of paths) expect(buildPath(parsePath(p))).toBe(p);
  });

  it("omits the default tab, so the tidy URL is the one people copy", () => {
    expect(buildPath({ name: "league", leagueId: "abc", tab: DEFAULT_TAB })).toBe("/l/abc");
  });

  it("still names every non-default tab, including the old default", () => {
    /* /l/<id> used to mean the standings. It now means the scoreboard, and the standings
     * need their segment spelled out - which is the one URL this change alters the
     * meaning of, so it is asserted rather than assumed. */
    expect(buildPath({ name: "league", leagueId: "abc", tab: "home" })).toBe("/l/abc/home");
  });

  it("handles a missing route rather than throwing", () => {
    expect(buildPath(null)).toBe("/");
  });

  it("round-trips every tab the app has", () => {
    for (const tab of TABS) {
      expect(parsePath(buildPath({ name: "league", leagueId: "x", tab })).tab).toBe(tab);
    }
  });

  it("knows the tab keys App actually uses, including the one that does not match its label", () => {
    /* REGRESSION. This list started out as the tab LABELS lowercased, so "rosters" was
     * in it and `hub` - the real key behind the "Rosters" button - was not. The URL was
     * written as /hub quite happily and then parsed back as "home", so the address bar
     * and the screen disagreed and a shared link landed on the wrong tab. Nothing threw.
     *
     * Pinned literally rather than imported from App, which would make the two agree by
     * construction and prove nothing. If a tab is added, this fails and asks for both. */
    expect(TABS).toEqual(["home", "myteam", "hub", "results", "rules", "comm", "schedule", "chat"]);
    expect(parsePath("/l/x/hub").tab).toBe("hub");
    /* `schedule` is Last Digit's NFL schedule (OQ-37). Its board is `results`, the same
     * default tab as everyone else's, so a bare /l/<id> lands on the board. */
    expect(parsePath("/l/x/schedule").tab).toBe("schedule");
    /* `help` was a tab from issue #25 until 2026-11-14, when Scott folded it into Rules.
     * The welcome overlay used to deep-link to it, so old links still land on Rules. */
    expect(parsePath("/l/x/help").tab).toBe("rules");
  });
});
