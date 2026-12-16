/**
 * Your score and place on the homepage's My Leagues rows (Scott, 2026-12-16).
 *
 * The claim worth pinning is that these are not a second opinion: each number is the one
 * the league's own screen shows, from the same engine call - the Scoreboard's
 * projectCurrentPeriod, the Standings tab's ranking, the Last Digit board. So most of
 * these compare homeScore against that call on the same state.
 */

import { describe, it, expect } from "vitest";
import { lastDigitBoard, projectCurrentPeriod } from "../src/engine/index.js";
import { homeScore } from "../server/homeScores.js";
import { scoreStats } from "../src/components/LandingScreen.jsx";
import { baseState, dealtState, fillStats } from "./helpers/fixtures.js";

const scored = (n = 4, seed = 3) => {
  const s = dealtState(n, seed);
  fillStats(s, s.teams.map((t) => t.id), seed + 1);
  s.currentPeriod.phase = "stats";
  return s;
};

describe("homeScore - Full Season", () => {
  it("gives this week's score and place exactly as the Scoreboard ranks them", () => {
    const s = scored(5);
    const board = projectCurrentPeriod(s).rows;
    for (const row of board) {
      const h = homeScore(s, row.teamId);
      expect(h.kind).toBe("season");
      expect(h.week.score).toBe(row.rawScore);
      expect(h.week.place).toBe(row.rank);
      expect(h.week.of).toBe(5);
    }
  });

  it("places you in the season standings by standings points, then the tiebreakers", () => {
    const s = scored(3);
    s.teams[0].cumulative.standingsPoints = 4;
    s.teams[1].cumulative.standingsPoints = 9;
    s.teams[2].cumulative.standingsPoints = 6;
    expect(homeScore(s, "team_1").standings).toEqual({ place: 1, tied: false, of: 3 });
    expect(homeScore(s, "team_2").standings.place).toBe(2);
    expect(homeScore(s, "team_0").standings.place).toBe(3);
  });

  it("shares a place when teams are level on everything, and says so", () => {
    const s = baseState(2);
    const h = homeScore(s, "team_0");
    expect(h.standings).toEqual({ place: 1, tied: true, of: 2 });
  });

  it("has no score for a week not dealt yet - not a zero", () => {
    const s = baseState(4);
    const h = homeScore(s, "team_0");
    expect(h.week).toBeNull();
    expect(h.standings.of).toBe(4);
  });
});

describe("homeScore - Weekly", () => {
  it("gives the score and the place it puts you this week, and no season place", () => {
    const s = scored(4);
    s._meta = { ...(s._meta || {}), mode: "table" };
    const row = projectCurrentPeriod(s).rows[0];
    const h = homeScore(s, row.teamId);
    expect(h.kind).toBe("table");
    expect(h.week).toEqual({ score: row.rawScore, place: row.rank, tied: expect.any(Boolean), of: 4 });
    expect(h.standings).toBeUndefined();
  });
});

describe("homeScore - Last Digit", () => {
  const kick = (week) => new Date(Date.UTC(2026, 8, 6 + 7 * (week - 1), 17)).toISOString();
  const games = [{ week: 1, home: "DET", away: "BUF", homeScore: 27, awayScore: 19, kickoff: kick(1) }];
  const view = {
    _meta: { mode: "lastdigit", startWeek: 1, nflTeams: { a: "DET", b: "BUF", c: null } },
    teams: [{ id: "a", name: "Kyle" }, { id: "b", name: "Scott" }, { id: "c", name: "Dana" }],
  };
  const now = Date.parse(kick(1)) + 86400e3;

  it("gives your points and place off the same board the game draws", () => {
    const board = lastDigitBoard({ games, entries: [{ teamId: "a", name: "Kyle", nflTeam: "DET" }, { teamId: "b", name: "Scott", nflTeam: "BUF" }], startWeek: 1, now });
    for (const row of board.rows) {
      expect(homeScore(view, row.teamId, { games, now })).toEqual({ kind: "lastdigit", points: row.total, place: row.rank, tied: false, of: 2 });
    }
    // BUF's 19 is a 9, DET's 27 a 7.
    expect(homeScore(view, "b", { games, now })).toMatchObject({ points: 9, place: 1 });
    expect(homeScore(view, "a", { games, now })).toMatchObject({ points: 7, place: 2 });
  });

  it("has nothing for a player still waiting for a team, or with no games read", () => {
    expect(homeScore(view, "c", { games, now })).toBeNull();
    expect(homeScore(view, "a", {})).toBeNull();
  });
});

describe("scoreStats - the words on the row", () => {
  it("Full Season: this week's score and the overall place", () => {
    expect(scoreStats({ kind: "season", week: { score: 112.4, place: 2, of: 10 }, standings: { place: 3, tied: false, of: 10 } }))
      .toEqual([{ num: "112.4", label: "this week" }, { num: "3rd", label: "of 10 overall" }]);
  });

  it("Weekly: the score and the place this week", () => {
    expect(scoreStats({ kind: "table", week: { score: 98.6, place: 2, tied: true, of: 8 } }))
      .toEqual([{ num: "98.6", label: "this week" }, { num: "T-2nd", label: "of 8 this week" }]);
  });

  it("Last Digit: points and place", () => {
    expect(scoreStats({ kind: "lastdigit", points: 41, place: 4, tied: false, of: 12 }))
      .toEqual([{ num: "41", label: "points" }, { num: "4th", label: "of 12" }]);
  });

  it("leaves off what is not known, and shows nothing with no numbers", () => {
    expect(scoreStats({ kind: "season", week: null, standings: { place: 1, tied: false, of: 6 } }))
      .toEqual([{ num: "1st", label: "of 6 overall" }]);
    expect(scoreStats({ kind: "table", week: null })).toEqual([]);
    expect(scoreStats(undefined)).toEqual([]);
  });
});
