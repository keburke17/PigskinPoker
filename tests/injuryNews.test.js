/* The unofficial injury news - balldontlie's ALL-STAR list (2026-12-07).
 *
 * The rules that matter: a player is matched by name, team and position or not at all;
 * absence from a COMPLETE read clears his news; the "new" dot moves only when something a
 * manager can see changed; and the news never becomes the official report - the pill,
 * the practice days, the recap's "Questionable", the deal or a score.
 *
 * The database half (rows land, the official pull survives the news failing) is in
 * tests/server.test.js.
 */

import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { balldontlie, LiveFeedStopped } from "../server/feed/balldontlie.js";
import { planNewsRows } from "../server/injuryNews.js";
import { hydrateLeague } from "../src/storage/hydrate.js";
import { injuryTag, isPlayerAvailable, playerInjury, playerNews, teamPeriodScore } from "../src/engine/index.js";
import { useInjuryNotes } from "../src/components/injury.jsx";

const players = [
  { id: "u-qb", name: "Joe Burrow", position: "QB", nfl_team: "Cincinnati Bengals", external_ids: { gsis: "00-1" } },
  { id: "u-wr", name: "DeVonta Smith", position: "WR", nfl_team: "Philadelphia Eagles", external_ids: { gsis: "00-2" } },
  { id: "u-te", name: "Hand Added", position: "TE", nfl_team: "Chicago Bears", external_ids: {} },
  { id: "u-hc", name: "Some Coach", position: "Coach", nfl_team: "Chicago Bears", external_ids: { gsis: "00-9" } },
];

const item = (first, last, pos, team, status, comment, date) => ({
  player: { first_name: first, last_name: last, position_abbreviation: pos, team: { full_name: team, abbreviation: "X" } },
  status,
  comment,
  date,
});

const FEED = [
  item("Joe", "Burrow", "QB", "Cincinnati Bengals", "Questionable", "Burrow (toe) was limited Wednesday.", "2026-12-03T17:00:00.000Z"),
  item("DeVonta", "Smith", "WR", "Philadelphia Eagles", "Out", "Smith (glute) has been ruled out.", "2026-12-05T19:00:00.000Z"),
  item("Hand", "Added", "TE", "Chicago Bears", "Out", "no gsis to match on", "2026-12-05T19:00:00.000Z"),
  item("Nobody", "Weknow", "RB", "Chicago Bears", "Out", "not in this league", "2026-12-05T19:00:00.000Z"),
  item("Big", "Lineman", "OT", "Chicago Bears", "Out", "not a skill player", "2026-12-05T19:00:00.000Z"),
];

const AT = "2026-12-07T12:00:00.000Z";

describe("planNewsRows", () => {
  it("writes one row per matched skill player, and counts the ones it could not place", () => {
    const { upserts, deletes, report } = planNewsRows({ players, feedRows: FEED, existing: [], at: AT, leagueId: "L" });
    expect(upserts.map((r) => r.player_id).sort()).toEqual(["u-qb", "u-wr"]);
    expect(upserts.find((r) => r.player_id === "u-qb")).toMatchObject({
      league_id: "L",
      status: "Questionable",
      comment: "Burrow (toe) was limited Wednesday.",
      reported_at: "2026-12-03T17:00:00.000Z",
      feed_provider: "balldontlie",
      updated_at: AT,
    });
    expect(deletes).toEqual([]);
    /* The hand-added TE (no gsis) and the stranger; the lineman is not counted at all. */
    expect(report).toMatchObject({ matched: 2, changed: 2, removed: 0, unmatched: 2 });
  });

  it("matches across a Jr. and an accent, and falls back to name + position when the team differs", () => {
    const feed = [item("Devonta", "Smith Jr.", "WR", "Somewhere Else", "Out", "traded", "2026-12-05T19:00:00Z")];
    const { upserts } = planNewsRows({ players, feedRows: feed, existing: [], at: AT, leagueId: "L" });
    expect(upserts.map((r) => r.player_id)).toEqual(["u-wr"]);
  });

  it("keeps the newest item when the list names a player twice", () => {
    const feed = [
      item("Joe", "Burrow", "QB", "Cincinnati Bengals", "Out", "newer", "2026-12-05T00:00:00Z"),
      item("Joe", "Burrow", "QB", "Cincinnati Bengals", "Questionable", "older", "2026-12-01T00:00:00Z"),
    ];
    const { upserts } = planNewsRows({ players, feedRows: feed, existing: [], at: AT, leagueId: "L" });
    expect(upserts).toHaveLength(1);
    expect(upserts[0].comment).toBe("newer");
  });

  it("leaves updated_at alone when nothing a manager can see changed", () => {
    const first = planNewsRows({ players, feedRows: FEED, existing: [], at: AT, leagueId: "L" });
    /* What the database hands back: the same instant, spelled its own way. */
    const existing = first.upserts.map((r) => ({ ...r, reported_at: r.reported_at.replace(".000Z", "+00:00") }));
    const again = planNewsRows({ players, feedRows: FEED, existing, at: "2026-12-07T15:00:00Z", leagueId: "L" });
    expect(again.report.changed).toBe(0);
    expect(again.upserts.every((r) => r.updated_at === AT)).toBe(true);
  });

  it("moves updated_at when the status or the note changes", () => {
    const first = planNewsRows({ players, feedRows: FEED, existing: [], at: AT, leagueId: "L" });
    const feed = FEED.map((r) => (r.player.last_name === "Burrow" ? { ...r, status: "Doubtful" } : r));
    const later = "2026-12-07T15:00:00.000Z";
    const again = planNewsRows({ players, feedRows: feed, existing: first.upserts, at: later, leagueId: "L" });
    expect(again.report.changed).toBe(1);
    expect(again.upserts.find((r) => r.player_id === "u-qb").updated_at).toBe(later);
    expect(again.upserts.find((r) => r.player_id === "u-wr").updated_at).toBe(AT);
  });

  it("clears the news of a player who has dropped off the list", () => {
    const first = planNewsRows({ players, feedRows: FEED, existing: [], at: AT, leagueId: "L" });
    const feed = FEED.filter((r) => r.player.last_name !== "Smith");
    const again = planNewsRows({ players, feedRows: feed, existing: first.upserts, at: AT, leagueId: "L" });
    expect(again.deletes).toEqual(["u-wr"]);
    expect(again.report.removed).toBe(1);
  });
});

describe("balldontlie().injuries()", () => {
  const reply = (body) => ({ ok: true, status: 200, json: async () => body, headers: { get: () => null } });

  it("follows the cursor to the end of the list", async () => {
    const urls = [];
    const fetchImpl = async (url) => {
      urls.push(url);
      return urls.length === 1
        ? reply({ data: [{ status: "Out" }], meta: { next_cursor: 7 } })
        : reply({ data: [{ status: "Questionable" }], meta: { next_cursor: null } });
    };
    const rows = await balldontlie({ key: "k", fetchImpl }).injuries();
    expect(rows).toHaveLength(2);
    expect(urls[0]).toMatch(/\/player_injuries\?per_page=100$/);
    expect(urls[1]).toMatch(/\/player_injuries\?per_page=100&cursor=7$/);
  });

  it("refuses to hand back part of the list - an absence read from it would clear real news", async () => {
    const fetchImpl = async () => reply({ data: [{}], meta: { next_cursor: 1 } });
    await expect(balldontlie({ key: "k", fetchImpl }).injuries()).rejects.toBeInstanceOf(LiveFeedStopped);
  });
});

/* ------------------------------------------------- what the screen does -- */

const rows = (extra) => ({
  leagues: [{ id: "L", name: "Test" }],
  seasons: [{ id: "S", league_id: "L", year: 2026, lineup_lock: "gametime" }],
  teams: [{ id: "t1", league_id: "L", legacy_id: "team_1", name: "One", active: true }],
  players: [
    { id: "u-qb", league_id: "L", legacy_id: "qb", name: "Q", position: "QB", nfl_team: "Buffalo Bills", status: "Active", active: true },
  ],
  periods: [{ id: "P", season_id: "S", type: "week", number: 1, phase: "stats", nfl_week: 1, roster_locked: true }],
  team_totals: [],
  roster_slots: [{ period_id: "P", team_id: "t1", area: "starter", slot: "QB", player_id: "u-qb" }],
  stat_lines: [{ period_id: "P", team_id: "t1", slot: "QB", player_id: "u-qb", pass_yards: 200, pass_tds: 1 }],
  schemes: [],
  period_results: [],
  events: [],
  ...extra,
});
const NEWS = {
  player_news: [
    { player_id: "u-qb", league_id: "L", status: "Out", comment: "Q (knee) is out.", reported_at: "2026-12-05T19:00:00Z", updated_at: "2026-12-05T19:05:00Z" },
    { player_id: "someone-else", league_id: "L", status: "Out" },
  ],
};
const qbOf = (v) => v.playerPool.find((p) => p.id === "qb");

describe("hydrate and playerNews", () => {
  it("carries the news into _meta by legacy id", () => {
    const v = hydrateLeague(rows(NEWS));
    expect(v._meta.injuryNews).toEqual({
      qb: { status: "Out", comment: "Q (knee) is out.", reportedAt: "2026-12-05T19:00:00Z", updatedAt: "2026-12-05T19:05:00Z" },
    });
    expect(playerNews(v, qbOf(v))).toMatchObject({ status: "Out", comment: "Q (knee) is out." });
  });

  it("loads with no news at all - a database without the table yet", () => {
    const v = hydrateLeague(rows({}));
    expect(v._meta.injuryNews).toEqual({});
    expect(playerNews(v, qbOf(v))).toBe(null);
  });

  /* Since OQ-53 (Scott, 2026-12-20) the news may set the PILL when it is the newest word
   * on a player, and the deal follows the pill - tests/injuredDeal.test.js. It is still not
   * the official report (no practice days, no recap status) and still scores nothing. */
  it("is NOT the official report: no recap status, no change to a status or a score", () => {
    const without = hydrateLeague(rows({}));
    const withNews = hydrateLeague(rows(NEWS));
    expect(playerInjury(withNews, qbOf(withNews))).toBe(null);
    expect(qbOf(withNews).status).toBe("Active");
    expect(injuryTag(withNews, qbOf(withNews))).toMatchObject({ pill: "OUT", source: "news" });
    expect(isPlayerAvailable(without, qbOf(without))).toBe(true);
    expect(isPlayerAvailable(withNews, qbOf(withNews))).toBe(false);
    const team = (v) => v.teams.find((t) => t.id === "team_1");
    expect(teamPeriodScore(withNews, team(withNews))).toBe(teamPeriodScore(without, team(without)));
  });

  it("gives a player who is only on the news the notepad, and the news's pill", () => {
    const v = hydrateLeague(rows(NEWS));
    function Row() {
      const { tag } = useInjuryNotes(v, qbOf(v));
      return React.createElement("div", null, tag);
    }
    const html = renderToStaticMarkup(React.createElement(Row));
    expect(html).toContain("pp-inj-pad");
    expect(html).toContain("pp-inj-pill pp-inj-out");
  });
});
