/* The admin console's pure pieces (src/admin/console.js). The reads and the refusals are
 * in tests/server.test.js, against the real database. */
import { describe, expect, it } from "vitest";
import { clockWords, matchesLeague, sortLeagues, weekWords } from "../src/admin/console.js";

const L = (over) => ({ id: "aaaa-1111", name: "Sunday Crew", commissioners: ["scott@example.com"], problems: 0, ...over });

describe("search", () => {
  it("finds a league by name, id or commissioner, ignoring case", () => {
    expect(matchesLeague(L(), "sunday")).toBe(true);
    expect(matchesLeague(L(), "AAAA-11")).toBe(true);
    expect(matchesLeague(L(), "Scott@")).toBe(true);
    expect(matchesLeague(L(), "monday")).toBe(false);
  });
  it("an empty search shows everything", () => {
    expect(matchesLeague(L(), "  ")).toBe(true);
  });
});

describe("order", () => {
  it("puts leagues with problems first, then by name", () => {
    const out = sortLeagues([L({ id: "1", name: "B" }), L({ id: "2", name: "A" }), L({ id: "3", name: "Z", problems: 2 })]);
    expect(out.map((l) => l.id)).toEqual(["3", "2", "1"]);
  });
});

describe("words", () => {
  it("says where a week is", () => {
    expect(weekWords({ type: "week", number: 12, phase: "dealt" })).toBe("Week 12 - dealt, schemes open");
    expect(weekWords({ type: "playoff", number: 2, phase: "finalized" })).toBe("Playoff round 2 - finished");
    expect(weekWords(null)).toBe("No week yet");
  });
  it("says how the clock is set", () => {
    expect(clockWords({ processSchemes: true, advanceWeek: true, pullStats: true })).toBe("All automatic");
    expect(clockWords({ processSchemes: false, advanceWeek: false, pullStats: false })).toBe("Manual");
    expect(clockWords({ processSchemes: true, advanceWeek: false, pullStats: true })).toBe("Automatic: schemes, stats");
  });
});
