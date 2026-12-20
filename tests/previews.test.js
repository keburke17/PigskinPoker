/* The homepage game previews (Scott, 2026-12-20): the counter's rules, and the preview's
 * own content. The database half is in tests/server.test.js and tests/rls.test.js. */

import { describe, it, expect } from "vitest";
import { cleanPreviewOpen, previewSummary, PREVIEW_GAMES } from "../src/storage/previews.js";
import { PREVIEWS } from "../src/components/gamePreview.jsx";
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

  it("adds up opens, this week's, devices and signed-out per game and in all", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    const day = 24 * 60 * 60 * 1000;
    const at = (d) => new Date(now - d * day).toISOString();
    const s = previewSummary([
      { game: "season", visitor: "aaaaaaaa", signed_in: false, created_at: at(1) },
      { game: "season", visitor: "aaaaaaaa", signed_in: false, created_at: at(10) },
      { game: "season", visitor: "bbbbbbbb", signed_in: true, created_at: at(2) },
      { game: "lastdigit", visitor: "aaaaaaaa", signed_in: false, created_at: at(3) },
      { game: "table", visitor: null, signed_in: false, created_at: at(0) },
      { game: "nonsense", visitor: "cccccccc", signed_in: false, created_at: at(0) },
    ], now);
    expect(s.games.season).toEqual({ total: 3, thisWeek: 2, devices: 2, signedOut: 2 });
    expect(s.games.lastdigit).toEqual({ total: 1, thisWeek: 1, devices: 1, signedOut: 1 });
    expect(s.games.table).toEqual({ total: 1, thisWeek: 1, devices: 0, signedOut: 1 });
    expect(s.all).toEqual({ total: 5, thisWeek: 4, devices: 2, signedOut: 4 });
  });

  it("is all zeros with nothing counted", () => {
    expect(previewSummary([]).all).toEqual({ total: 0, thisWeek: 0, devices: 0, signedOut: 0 });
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
