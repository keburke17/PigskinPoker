/* OQ-47 (Scott, 2026-12-17): a Full Season league's teams are locked in from the first
 * deal on, and stay locked after the champion is crowned, until a new season begins. A Weekly league and Last Digit are never locked by
 * it. The server's refusal is tested in tests/server.test.js; this is the rule itself. */
import { describe, expect, it } from "vitest";
import { createDefaultState, seasonTeamsLocked } from "../src/engine/index.js";

function season(patch = {}) {
  const s = createDefaultState();
  s.currentPeriod = { type: "week", number: 1, phase: "pre-deal" };
  s.weeklyResults = [];
  return Object.assign(s, patch);
}

describe("seasonTeamsLocked", () => {
  it("is open before the first deal", () => {
    expect(seasonTeamsLocked(season())).toBe(false);
  });

  it("locks once the first week is dealt, and stays locked between weeks", () => {
    expect(seasonTeamsLocked(season({ currentPeriod: { type: "week", number: 1, phase: "dealt" } }))).toBe(true);
    expect(seasonTeamsLocked(season({ currentPeriod: { type: "week", number: 2, phase: "pre-deal" }, weeklyResults: [{}] }))).toBe(true);
    expect(seasonTeamsLocked(season({ currentPeriod: { type: "playoff", number: 1, phase: "stats" }, weeklyResults: [{}] }))).toBe(true);
  });

  it("stays locked once the champion is crowned - the final standings cannot be erased", () => {
    const s = season({ currentPeriod: { type: "playoff", number: 3, phase: "finalized" }, weeklyResults: [{}] });
    s.playoffConfig = { ...s.playoffConfig, completed: true };
    expect(seasonTeamsLocked(s)).toBe(true);
  });

  it("never locks a Weekly league or a Last Digit game", () => {
    const dealt = { currentPeriod: { type: "week", number: 4, phase: "dealt" }, weeklyResults: [{}] };
    expect(seasonTeamsLocked(season({ ...dealt, _meta: { mode: "table" } }))).toBe(false);
    expect(seasonTeamsLocked(season({ ...dealt, _meta: { mode: "lastdigit" } }))).toBe(false);
  });
});
