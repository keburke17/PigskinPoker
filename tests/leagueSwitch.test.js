/**
 * Moving between leagues - the blank screen of 2026-09-08.
 *
 * THE BUG, because these assertions only make sense next to it.
 *
 * Scott reported a white screen when he signed in, cured by a reload. It was a crash:
 * React unmounted the whole tree, and `body` has no background of its own - the felt is
 * on `.pp-root` - so what is left is the browser's blank page. Three things had to line
 * up, and getting a second league lined the last one up for him:
 *
 *   1. The store is BUILT from the URL you arrived at (App.jsx, useMemo with no deps).
 *      Arrive at `/` and it has no league pinned, so `loadLeague` falls back to scanning
 *      - and with two leagues visible it cannot choose. It says so, and that answer is
 *      not a league.
 *   2. On the landing page there is no league for `whoami` to ask about, so it 401s and
 *      App keeps the role it already had - correct for a blip, and here it means the
 *      role left in localStorage by the last league is still on screen.
 *   3. Tapping a league re-renders BEFORE the effect that repoints the store has run.
 *      The URL says league B, the state in hand is A's or nobody's, and a truthy role
 *      walks the render past the sign-in gate into `state.teams.find(...)`.
 *
 * `state.teams` was undefined. As commissioner it died one line further on, in
 * `currentPeriod.phase`, which is the same bug wearing a different stack.
 *
 * WHAT IS COVERED HERE: the two predicates the fix turns on, and the store no longer
 * naming a league it has not read yet. The render gate in App.jsx that consumes the
 * first predicate is NOT covered - this suite has no DOM (vite.config.js sets
 * `environment: "node"`), and it is not worth a jsdom dependency in a bug fix. It was
 * checked by hand against the real stack, both roles, before and after.
 */

import { describe, it, expect, afterEach } from "vitest";
import { isAmbiguousRead, viewLeagueId } from "../src/storage/types.js";
import { createSupabaseStore } from "../src/storage/supabase.js";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountMenu, LeagueMenu } from "../src/components/leagueHeader.jsx";
import { LandingScreen } from "../src/components/LandingScreen.jsx";

const LEAGUE = "8ea81188-8bb6-5aae-bef2-fba50410aa24";

describe("an ambiguous read is not a league", () => {
  it("recognises the shape the store returns when it cannot choose", () => {
    const read = { _ambiguous: [{ id: "a", name: "One" }, { id: "b", name: "Two" }] };
    expect(isAmbiguousRead(read)).toBe(true);
  });

  it("does not mistake a real league for one", () => {
    /* The field that killed it. A view always has teams; the refusal never does. */
    expect(isAmbiguousRead({ teams: [], _meta: { leagueId: LEAGUE } })).toBe(false);
  });

  it("does not mistake nothing for one - that is the no-league screen's answer", () => {
    expect(isAmbiguousRead(null)).toBe(false);
    expect(isAmbiguousRead(undefined)).toBe(false);
  });
});

describe("a view knows which league it describes", () => {
  it("reports the league it was hydrated from", () => {
    expect(viewLeagueId({ teams: [], _meta: { leagueId: LEAGUE } })).toBe(LEAGUE);
  });

  it("reports null for an empty view, so an unloaded screen never claims a league", () => {
    expect(viewLeagueId(null)).toBe(null);
  });

  it("reports null for a refusal to choose", () => {
    /* This is the comparison the render gate makes. Anything but the league in the URL
     * has to mean "not yet", or the crash is back. */
    expect(viewLeagueId({ _ambiguous: [{ id: "a", name: "One" }] })).toBe(null);
    expect(viewLeagueId({ _ambiguous: [] }) === LEAGUE).toBe(false);
  });
});

describe("the store names its league from the moment it is built", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  /** Capture what the next server call posts, without letting it leave the machine. */
  function captureOneCall() {
    const sent = [];
    globalThis.fetch = async (_url, init) => {
      sent.push(JSON.parse(init.body));
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };
    return sent;
  }

  it("asks whoami about the pinned league without waiting for the first read", async () => {
    /* THE RACE. `call()` reads the league synchronously, and the id used to be assigned
     * only once the league read came back - so on a fresh /l/<id> load, whoami went out
     * naming no league about half the time. verifySession cannot resolve a role without
     * one, so the answer was 401, which App reads as "a blip, keep what we had". What it
     * kept was the previous league's role. No read is performed here on purpose: that is
     * exactly the window this is about. */
    const store = createSupabaseStore({
      url: "http://127.0.0.1:54321",
      publishableKey: "sb_publishable_not_a_real_key",
      leagueId: LEAGUE,
    });
    const sent = captureOneCall();

    await store.whoami();

    expect(sent).toHaveLength(1);
    expect(sent[0].action).toBe("whoami");
    expect(sent[0].params.leagueId).toBe(LEAGUE);
  });

  it("still names nothing when nothing was pinned - the landing page has no league", async () => {
    const store = createSupabaseStore({
      url: "http://127.0.0.1:54321",
      publishableKey: "sb_publishable_not_a_real_key",
    });
    const sent = captureOneCall();

    await store.whoami();

    expect(sent[0].params.leagueId).toBe(null);
  });
});

/* The switcher in the header (2026-10-28). Before it, Log Out was the only way from one
 * league to another, and signing back in costs a magic link. No DOM here, so each button's
 * own onClick is called directly - that is the whole of what a pick does. */
describe("the league switcher", () => {
  /* Since 2026-12-20 it is the league NAME at the top of the screen: tap it and every
   * league you are in drops down, then Home (src/components/leagueHeader.jsx). It used to
   * be a <select> in the "Signed in as" bar, which the header cleanup removed. */
  const leagues = [
    { id: "a", name: "Sunday Crew", role: "manager", teamName: "Gridiron Gang" },
    { id: "b", name: "Weekly Table", role: "commissioner" },
  ];

  /** Every button in an element tree, with its text, so a press can be made without a DOM. */
  function buttons(el, out = []) {
    if (el == null || typeof el !== "object") return out;
    if (Array.isArray(el)) { el.forEach((c) => buttons(c, out)); return out; }
    if (el.type === "button") out.push({ text: renderToStaticMarkup(el).replace(/<[^>]+>/g, ""), press: el.props.onClick });
    buttons(el.props && el.props.children, out);
    return out;
  }

  it("lists every league by the team held there, with the current one ticked", () => {
    const html = renderToStaticMarkup(
      React.createElement(LeagueMenu, { leagues, currentLeagueId: "b", onSwitchLeague: () => {}, onHome: () => {} }),
    );
    expect(html).toContain("Sunday Crew<small>Gridiron Gang</small>");
    expect(html).toContain("Weekly Table<small>Commissioner</small>");
    expect(html).toContain("All leagues on Home");
    expect(html).toMatch(/aria-current="true"[^>]*>.*Weekly Table/);
    expect(html).not.toMatch(/aria-current="true"[^>]*>.*Sunday Crew.*Weekly Table/);
  });

  it("still opens with one league, because Home is somewhere to go", () => {
    const html = renderToStaticMarkup(
      React.createElement(LeagueMenu, { leagues: leagues.slice(0, 1), currentLeagueId: "a", onSwitchLeague: () => {}, onHome: () => {} }),
    );
    expect(html).toContain("Sunday Crew");
    expect(html).toContain("All leagues on Home");
  });

  it("moves to the league picked, stays put for the one you are in, and goes Home", () => {
    const went = [];
    let home = 0;
    let closed = 0;
    const el = LeagueMenu({ leagues, currentLeagueId: "a", onSwitchLeague: (id) => went.push(id), onHome: () => { home++; }, onClose: () => { closed++; } });
    const bs = buttons(el);
    bs.find((b) => b.text.startsWith("Weekly Table")).press();
    bs.find((b) => b.text.startsWith("Sunday Crew")).press(); // already here - no reload
    bs.find((b) => b.text === "All leagues on Home").press();
    expect(went).toEqual(["b"]);
    expect(closed).toBe(1);
    expect(home).toBe(1);
  });

  it("the initials menu says whose account it is, then Profile, Settings, Home, Log Out", () => {
    const me = { initials: "SB", name: "Scott Bee", roleLine: "Gridiron Gang - Commissioner", email: "scott@example.test" };
    const pressed = [];
    const props = {
      me,
      onProfile: () => pressed.push("profile"), onSettings: () => pressed.push("settings"),
      onHome: () => pressed.push("home"), onLogout: () => pressed.push("logout"),
    };
    const html = renderToStaticMarkup(React.createElement(AccountMenu, props));
    expect(html).toContain("Scott Bee");
    expect(html).toContain("Gridiron Gang - Commissioner");
    expect(html).toContain("scott@example.test");
    const labels = buttons(AccountMenu(props)).map((b) => b.text);
    expect(labels.map((t) => t.split(/[A-Z][a-z]+, |Team name|Back to/)[0])).toEqual(["My Profile", "Settings", "Home", "Log Out"]);
    buttons(AccountMenu(props)).forEach((b) => b.press());
    expect(pressed).toEqual(["profile", "settings", "home", "logout"]);
    expect(html).not.toContain("Admin Console");
  });

  it("carries the Admin Console, with its count, for a site admin only", () => {
    const me = { initials: "K", name: "Kyle", roleLine: "", email: null };
    const html = renderToStaticMarkup(
      React.createElement(AccountMenu, { me, onSettings: () => {}, onHome: () => {}, onLogout: () => {}, adminCount: 3, onAdmin: () => {} }),
    );
    expect(html).toContain("Admin Console");
    expect(html).toContain('<span class="pp-admin-count">3</span>');
  });
});

/* Home, not Log Out (Scott, 2026-11-04). Inside a league, Home goes to the
 * front page signed in; Log Out moved to the front page, below the leagues - and since
 * 2026-12-20 it is also at the bottom of the initials menu inside a league (pinned above).
 * What is pinned here is the front page's half: signed in, Log Out is there; signed out,
 * it is not drawn. */
describe("the front page's Log Out", () => {
  const base = {
    leagues: [{ id: "a", name: "Sunday Crew", role: "manager", teamName: "Gridiron Gang" }],
    leaguesLoading: false,
    onSignInWithEmail: () => {},
    onRedeemInvite: () => {},
    onCreateLeague: () => {},
    onOpenLeague: () => {},
    onSignOut: () => {},
    error: null,
    setError: () => {},
  };

  it("is offered to a signed-in account, with the address it would sign out", () => {
    const html = renderToStaticMarkup(
      React.createElement(LandingScreen, { ...base, account: { email: "scott@example.com" } }),
    );
    expect(html).toContain("Log Out");
    expect(html).toContain("Signed in as scott@example.com");
    expect(html).toContain("Sunday Crew");
  });

  it("is not drawn for somebody who is not signed in", () => {
    const html = renderToStaticMarkup(React.createElement(LandingScreen, { ...base, account: null }));
    expect(html).not.toContain("Log Out");
  });
});
