/* The homepage game previews (Scott, 2026-12-20): the counter's rules, and the preview's
 * own content. The database half is in tests/server.test.js and tests/rls.test.js. */

import { describe, it, expect } from "vitest";
import { cleanPreviewOpen, PREVIEW_GAMES } from "../src/storage/previews.js";
import { PREVIEWS } from "../src/components/gamePreview.jsx";
import { SAMPLE_ROWS } from "../src/preview/sampleRows.js";
import { TEAM_ROWS } from "../src/data/teamRows.js";
import { GAMES } from "../src/components/games.jsx";

describe("counting a preview open", () => {
  it("takes the three games and nothing else", () => {
    for (const g of PREVIEW_GAMES) expect(cleanPreviewOpen({ game: g, visitor: "abcdef123456" }).row.game).toBe(g);
    expect(cleanPreviewOpen({ game: "poker" }).error).toBeTruthy();
    expect(cleanPreviewOpen({}).error).toBeTruthy();
  });

  it("keeps a plain device id and drops anything else", () => {
    expect(cleanPreviewOpen({ game: "season", visitor: "a1b2c3d4e5f6" }).row.visitor).toBe("a1b2c3d4e5f6");
    for (const bad of [null, "", "short", "<script>alert(1)</script>", "x".repeat(41), "has space here"]) {
      expect(cleanPreviewOpen({ game: "season", visitor: bad }).row.visitor).toBeNull();
    }
  });
});

describe("the previews themselves", () => {
  it("has one for every game a visitor can PLAY, each with a few screens", () => {
    for (const g of GAMES.filter((x) => !x.comingSoon)) {
      expect(PREVIEWS[g.mode]?.length).toBeGreaterThanOrEqual(3);
      for (const s of PREVIEWS[g.mode]) {
        expect(s.head).toBeTruthy();
        expect(s.text.length).toBeGreaterThan(40);
        expect(s.draw).toBeTruthy();
      }
    }
  });
});

/* Scott, 2026-12-24: a player on a team he had left was in the sample league, because it was
 * dealt from the artifact's hand-typed list. It has its own list now. */
describe("the sample league's players", () => {
  it("covers all 32 teams at every spot, and never borrows the artifact's list", () => {
    expect(SAMPLE_ROWS.map((r) => r[0]).sort()).toEqual(TEAM_ROWS.map((r) => r[0]).sort());
    for (const [team, coach, qb, rbs, wrs, tes] of SAMPLE_ROWS) {
      expect(coach && qb && rbs.length && wrs.length && tes.length, team).toBeTruthy();
    }
    expect(JSON.stringify(SAMPLE_ROWS)).not.toContain("Slayton");
  });
});
