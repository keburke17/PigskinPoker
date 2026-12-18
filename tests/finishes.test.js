/* Where each team finished a season (src/engine/finishes.js, OQ-48). The claim worth
 * pinning: a trophy says the same place the league's own Final Standings, Leaderboard or
 * board said - the same engine calls, not a second opinion. */
import { describe, expect, it } from "vitest";
import {
  dealRosters, finalizeCurrentPeriod, periodTeamIds, playoffPicture, rankTeamsWithTiebreak, seasonFinishes,
  seasonStandingsRows, seededRng, startPlayoffs, topFinishes,
} from "../src/engine/index.js";
import { baseState, team } from "./helpers/fixtures.js";

function playRound(s, scores, seed) {
  const ids = periodTeamIds(s);
  const dealt = dealRosters(s, ids, seededRng(seed));
  Object.entries(dealt.rosters).forEach(([id, roster]) => { team(s, id).roster = roster; });
  s.currentPeriod.phase = "stats";
  s.statsEntry = {};
  ids.forEach((id) => { s.statsEntry[id] = { QB: { passYards: String((scores[id] || 0) * 10) } }; });
  return finalizeCurrentPeriod(s, seededRng(seed + 1)).state;
}

describe("Full Season", () => {
  it("uses the regular-season standings when there were no playoffs", () => {
    const s = baseState(4);
    [5, 9, 7, 1].forEach((p, i) => { s.teams[i].cumulative.standingsPoints = p; });
    const f = seasonFinishes(s);
    expect(f.game).toBe("season");
    const ranked = rankTeamsWithTiebreak(seasonStandingsRows(s));
    for (const row of f.rows) expect(row.place).toBe(ranked.find((r) => r.teamId === row.teamId).rank);
    expect(f.rows[0]).toMatchObject({ teamId: "team_1", place: 1, of: 4, champion: true, detail: { seasonPlace: 1, standingsPoints: 9 } });
    expect(f.rows.filter((r) => r.champion)).toHaveLength(1);
  });

  it("uses the playoff picture's final places once a champion is crowned", () => {
    const ids = ["team_0", "team_1", "team_2", "team_3"];
    let s = baseState(4);
    s.teams.forEach((t, i) => { t.cumulative.standingsPoints = 40 - i * 10; });
    s = startPlayoffs(s, 2, [2, 1], seededRng(1));
    s = playRound(s, Object.fromEntries(ids.map((id, i) => [id, [10, 90, 5, 6][i]])), 11);
    expect(s.playoffConfig.completed).toBe(true);
    const f = seasonFinishes(s);
    const pic = playoffPicture(s, { live: false });
    expect(f.rows.map((r) => [r.teamId, r.place])).toEqual(pic.places.map((x) => [x.teamId, x.place]));
    expect(f.rows[0]).toMatchObject({ teamId: s.playoffConfig.champion, champion: true });
    // The 2nd seed won it: "2nd after the regular season" is on the trophy.
    expect(f.rows[0].detail.seasonPlace).toBe(2);
  });
});

describe("Weekly", () => {
  const weekly = (records) => {
    const s = baseState(records.length);
    s._meta = { mode: "table" };
    s.weeklyResults = [];
    records.forEach(([won, lost], i) => {
      for (let w = 0; w < won + lost; w++) {
        s.weeklyResults.push({ teamId: "team_" + i, rank: w < won ? 1 : 2, period: { type: "week", number: w + 1 } });
      }
    });
    return s;
  };

  it("ranks by weeks won, then fewest lost, and leaves out anyone who never played", () => {
    const f = seasonFinishes(weekly([[2, 5], [4, 3], [0, 0], [2, 1]]));
    expect(f.game).toBe("table");
    expect(f.rows.map((r) => [r.teamId, r.place])).toEqual([["team_1", 1], ["team_3", 2], ["team_0", 3]]);
    expect(f.rows[0]).toMatchObject({ of: 3, champion: true, detail: { weeksWon: 4, weeksPlayed: 7 } });
  });

  it("shares a place when two records are identical", () => {
    const f = seasonFinishes(weekly([[3, 2], [3, 2], [1, 4]]));
    expect(f.rows.map((r) => r.place)).toEqual([1, 1, 3]);
    expect(f.rows.filter((r) => r.champion)).toHaveLength(2);
  });
});

describe("Last Digit", () => {
  const kick = new Date(Date.UTC(2026, 8, 6, 17)).toISOString();
  const games = [{ week: 1, home: "DET", away: "BUF", homeScore: 27, awayScore: 19, kickoff: kick }];
  const view = {
    _meta: { mode: "lastdigit", startWeek: 1, nflTeams: { a: "DET", b: "BUF", c: null } },
    teams: [{ id: "a", name: "Kyle" }, { id: "b", name: "Scott" }, { id: "c", name: "Dana" }],
  };

  it("is the board's order, with the NFL team held", () => {
    const f = seasonFinishes(view, { games, now: Date.parse(kick) + 864e5 });
    expect(f.rows).toEqual([
      { teamId: "b", name: "Scott", place: 1, of: 2, champion: true, detail: { points: 9, nflTeam: "BUF" } },
      { teamId: "a", name: "Kyle", place: 2, of: 2, champion: false, detail: { points: 7, nflTeam: "DET" } },
    ]);
  });

  it("is nothing without the games", () => {
    expect(seasonFinishes(view)).toBeNull();
  });
});

describe("topFinishes", () => {
  it("keeps the top 3 places, shared places included", () => {
    const f = { rows: [1, 2, 2, 4].map((place, i) => ({ teamId: "t" + i, place })) };
    expect(topFinishes(f).map((r) => r.teamId)).toEqual(["t0", "t1", "t2"]);
    expect(topFinishes(null)).toEqual([]);
  });
});
