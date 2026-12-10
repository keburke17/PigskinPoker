/* The kickoff re-read (Scott, 2026-12-10): a game the NFL moves after the deal must lock
 * at its new time without anybody pressing a button. server/kickoffRefresh.js. */
import { describe, expect, it } from "vitest";
import { KICKOFF_REREAD_HOURS, kickoffRereadDue, mergeKickoffs } from "../server/kickoffRefresh.js";

const NOW = Date.parse("2026-12-13T19:00:00Z"); // Sunday 2pm ET
const PAST = "2026-12-13T18:00:00Z"; // 1pm ET, under way
const LATER = "2026-12-14T01:20:00Z"; // Sunday night
const EARLIER = "2026-12-13T21:25:00Z"; // 4:25pm ET
const game = (at, opp = "XXX") => ({ at, opp, home: true });

describe("when a week is re-read", () => {
  const week = (over = {}) => ({ phase: "dealt", nfl_week: 15, kickoffs_read_at: null, ...over });

  it("re-reads a week in play whose times are old or were never read", () => {
    expect(kickoffRereadDue(week(), NOW).due).toBe(true);
    const old = new Date(NOW - (KICKOFF_REREAD_HOURS + 1) * 3600_000).toISOString();
    expect(kickoffRereadDue(week({ kickoffs_read_at: old }), NOW).due).toBe(true);
  });
  it("leaves times read in the last few hours alone", () => {
    const fresh = new Date(NOW - 3600_000).toISOString();
    expect(kickoffRereadDue(week({ kickoffs_read_at: fresh }), NOW).due).toBe(false);
  });
  it("only while the week is being played", () => {
    expect(kickoffRereadDue(week({ phase: "pre-deal" }), NOW).due).toBe(false);
    expect(kickoffRereadDue(week({ phase: "finalized" }), NOW).due).toBe(false);
    expect(kickoffRereadDue(week({ phase: "schemes-processed" }), NOW).due).toBe(true);
    expect(kickoffRereadDue(week({ phase: "stats" }), NOW).due).toBe(true);
  });
  it("not for a week with no NFL week to read", () => {
    expect(kickoffRereadDue(week({ nfl_week: null }), NOW).due).toBe(false);
  });
});

describe("what a re-read changes", () => {
  it("moves a flexed game to its new time, and says so", () => {
    const { merged, moved } = mergeKickoffs({ "Dallas Cowboys": game(EARLIER) }, { "Dallas Cowboys": game(LATER) }, NOW);
    expect(merged["Dallas Cowboys"].at).toBe(LATER);
    expect(moved).toEqual([{ team: "Dallas Cowboys", from: EARLIER, to: LATER }]);
  });
  it("never touches a game already under way - its players stay locked", () => {
    const { merged, moved } = mergeKickoffs({ "Buffalo Bills": game(PAST) }, { "Buffalo Bills": game(LATER) }, NOW);
    expect(merged["Buffalo Bills"].at).toBe(PAST);
    expect(moved).toEqual([]);
  });
  it("takes a game moved EARLIER even when its new time has passed, so it locks", () => {
    const { merged, moved } = mergeKickoffs({ "Miami Dolphins": game(LATER) }, { "Miami Dolphins": game(PAST) }, NOW);
    expect(merged["Miami Dolphins"].at).toBe(PAST);
    expect(moved).toHaveLength(1);
  });
  it("keeps a team the schedule stopped naming rather than unlock it on a guess", () => {
    const { merged } = mergeKickoffs({ "Chicago Bears": game(LATER) }, { "Dallas Cowboys": game(LATER) }, NOW);
    expect(merged["Chicago Bears"].at).toBe(LATER);
    expect(merged["Dallas Cowboys"].at).toBe(LATER);
  });
  it("reports nothing when nothing moved, whatever the time's spelling", () => {
    const { moved } = mergeKickoffs({ "Dallas Cowboys": game("2026-12-14T01:20:00.000Z") }, { "Dallas Cowboys": game(LATER) }, NOW);
    expect(moved).toEqual([]);
  });
  it("reads the old bare-timestamp shape too", () => {
    const { merged, moved } = mergeKickoffs({ "Dallas Cowboys": EARLIER }, { "Dallas Cowboys": game(LATER) }, NOW);
    expect(merged["Dallas Cowboys"].at).toBe(LATER);
    expect(moved).toHaveLength(1);
  });
});
