/* The playoffs and the consolation group (Scott, 2026-11-26 and 2026-12-14; OQ-46).
 *
 * Every team is dealt every playoff week. The bracket advances on fantasy score alone;
 * everybody else plays for final place, and final places come in groups by how far a team
 * got. A stat correction moves teams between groups with no re-deal. */

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { MyTeamTab } from "../src/components/MyTeamTab.jsx";
import { SeasonChampionCard } from "../src/components/championBanner.jsx";
import {
  consolationGroups,
  dealRosters,
  finalizeCurrentPeriod,
  periodTeamIds,
  playoffMoveWords,
  playoffGroupTitle,
  playoffPicture,
  processSchemes,
  projectCurrentPeriod,
  rescoreFinishedWeek,
  seededRng,
  settlePlayoffGroups,
  startPlayoffs,
} from "../src/engine/index.js";
import { seasonWriteUps } from "../src/recap/season.js";
import { baseState, fillStats, team } from "./helpers/fixtures.js";

/* Twelve teams whose regular season finished team_0 first .. team_11 last. */
function twelve() {
  const s = baseState(12);
  s.teams.forEach((t, i) => {
    t.cumulative.standingsPoints = 200 - i * 10;
  });
  return startPlayoffs(s, 8, [8, 4, 2, 1], seededRng(1));
}

/* Deal everybody, then score the round with the scores given (teamId -> points),
 * entered as the QB's rushing... simplest: overwrite statsEntry with a coach-free line. */
function playRound(s, scores, seed = 7) {
  const ids = periodTeamIds(s);
  const dealt = dealRosters(s, ids, seededRng(seed));
  if (dealt.error) throw new Error(dealt.error);
  Object.entries(dealt.rosters).forEach(([id, roster]) => {
    team(s, id).roster = roster;
  });
  s.currentPeriod.phase = "stats";
  s.statsEntry = {};
  ids.forEach((id) => {
    /* 10 yards a point at the default scoring: score*10 passing yards on the QB. */
    s.statsEntry[id] = { QB: { passYards: String((scores[id] || 0) * 10) } };
  });
  const out = finalizeCurrentPeriod(s, seededRng(seed + 1));
  if (out.error) throw new Error(out.error);
  return out.state;
}

const ids12 = Array.from({ length: 12 }, (_, i) => "team_" + i);
const scoresOf = (list) => Object.fromEntries(ids12.map((id, i) => [id, list[i]]));

describe("every team plays every playoff week", () => {
  it("deals the bracket first and then everybody else", () => {
    const s = twelve();
    expect(s.playoffConfig.activeTeamIds).toEqual(ids12.slice(0, 8));
    expect(periodTeamIds(s)).toEqual(ids12);
  });

  it("advances the top fantasy scores in the bracket, whatever the seed", () => {
    let s = twelve();
    /* The 8th seed scores most; the 1st seed least of the bracket. */
    s = playRound(s, scoresOf([10, 20, 30, 40, 50, 60, 70, 80, 99, 98, 97, 96]));
    expect(s.playoffConfig.activeTeamIds).toEqual(["team_7", "team_6", "team_5", "team_4"]);
    const r1 = s.weeklyResults.filter((r) => r.period.type === "playoff" && r.period.number === 1);
    expect(r1).toHaveLength(12);
    /* The consolation group ranks after the bracket however high it scored. */
    expect(r1.find((r) => r.teamId === "team_8").rank).toBe(9);
    expect(r1.every((r) => r.standingsPoints === 0)).toBe(true);
    expect(s.activityLog.some((e) => /Top consolation score: Team I/.test(e.text))).toBe(true);
  });

  it("breaks a dead-level cut by regular-season finish", () => {
    let s = twelve();
    s = playRound(s, scoresOf([50, 50, 50, 50, 50, 50, 50, 50, 1, 1, 1, 1]));
    expect(s.playoffConfig.activeTeamIds).toEqual(["team_0", "team_1", "team_2", "team_3"]);
  });

  it("crowns the top of the final and places everyone in groups", () => {
    let s = twelve();
    s = playRound(s, scoresOf([80, 70, 60, 50, 40, 30, 20, 10, 5, 6, 7, 8]), 11);
    s = playRound(s, scoresOf([10, 90, 80, 20, 1, 2, 3, 4, 5, 6, 7, 8]), 21);
    expect(s.playoffConfig.activeTeamIds).toEqual(["team_1", "team_2"]);
    s = playRound(s, scoresOf([9, 70, 75, 9, 30, 20, 10, 40, 1, 2, 3, 50]), 31);
    expect(s.playoffConfig.completed).toBe(true);
    expect(s.playoffConfig.champion).toBe("team_2");

    const pic = playoffPicture(s);
    expect(pic.groups.map((g) => [g.kind, g.from, g.to])).toEqual([
      ["final", 1, 2],
      ["out", 3, 4],
      ["out", 5, 8],
      ["missed", 9, 12],
    ]);
    expect(pic.places.map((x) => x.teamId)).toEqual([
      "team_2", "team_1",
      /* out in round 2: team_0 (round 3: 9), team_3 (9) - level, so the round-2 score: 20 beats 10 */
      "team_3", "team_0",
      /* out in round 1, rounds 2+3: team_4 1+30, team_5 2+20, team_6 3+10, team_7 4+40 */
      "team_7", "team_4", "team_5", "team_6",
      /* missed, all three rounds: 8: 5+5+1, 9: 6+6+2, 10: 7+7+3, 11: 8+8+50 */
      "team_11", "team_10", "team_9", "team_8",
    ]);
    const own = s.weeklyResults.filter((r) => r.teamId === "team_7" && r.period.type === "playoff" && r.period.number > 1);
    expect(pic.byTeam.team_7.total).toBeCloseTo(own.reduce((a, r) => a + r.rawScore, 0), 5);
  });
});

describe("the consolation groups on the Week screen", () => {
  it("keeps teams knocked out together apart from the ones that missed the cut", () => {
    let s = twelve();
    s = playRound(s, scoresOf([80, 70, 60, 50, 40, 30, 20, 10, 5, 6, 7, 90]), 11);
    s = playRound(s, scoresOf([10, 90, 80, 20, 1, 2, 3, 4, 50, 6, 7, 8]), 21);
    const show = (n) => consolationGroups(s, n).map((g) => [playoffGroupTitle(g), g.teams.map((t) => t.teamId)]);
    /* Round 1 as it was: nobody was out yet. */
    expect(show(1)).toEqual([["Missed the cut - playing for 9th - 12th", ["team_11", "team_10", "team_9", "team_8"]]]);
    /* Round 2: team_8 outscored every knocked-out team and is still behind all of them. */
    expect(show(2)).toEqual([
      ["Out in Round 1 - playing for 5th - 8th", ["team_7", "team_6", "team_5", "team_4"]],
      ["Missed the cut - playing for 9th - 12th", ["team_11", "team_8", "team_10", "team_9"]],
    ]);
    expect(consolationGroups(s, 2).flatMap((g) => g.teams.map((t) => t.place))).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("agrees with the playoff picture in the round being played", () => {
    let s = twelve();
    s = playRound(s, scoresOf([80, 70, 60, 50, 40, 30, 20, 10, 5, 6, 7, 8]), 11);
    const pic = playoffPicture(s).groups.filter((g) => g.kind !== "alive");
    const own = consolationGroups(s, 2);
    expect(own.map((g) => [g.from, g.to, g.teams.map((t) => t.teamId)]))
      .toEqual(pic.map((g) => [g.from, g.to, g.teams.map((t) => t.teamId)]));
  });
});

describe("one-way steals", () => {
  it("never lets a consolation team steal from the bracket", () => {
    let s = twelve();
    const ids = periodTeamIds(s);
    const dealt = dealRosters(s, ids, seededRng(3));
    Object.entries(dealt.rosters).forEach(([id, roster]) => {
      team(s, id).roster = roster;
    });
    s.currentPeriod.phase = "dealt";
    for (let k = 0; k < 20; k++) {
      const t = team(s, "team_11");
      s.schemes = { team_11: { type: "steal", position: "QB", playerId: t.roster.starters.QB, submittedAt: "x" } };
      const after = processSchemes(s, seededRng(100 + k));
      const line = after.activityLog.find((e) => e.type === "steal");
      expect(line).toBeTruthy();
      const victim = line.text.match(/ from (Team [A-Z]) /)[1];
      expect(["Team I", "Team J", "Team K"]).toContain(victim);
    }
  });
});

describe("the live scoreboard in a playoff round", () => {
  it("ranks the bracket first and awards no standings points", () => {
    const s = twelve();
    const dealt = dealRosters(s, periodTeamIds(s), seededRng(5));
    Object.entries(dealt.rosters).forEach(([id, roster]) => {
      team(s, id).roster = roster;
    });
    s.currentPeriod.phase = "stats";
    s.statsEntry = { team_11: { QB: { passYards: "900" } } };
    const rows = projectCurrentPeriod(s).rows;
    expect(rows[8].teamId).toBe("team_11");
    expect(rows[8].inPlayoffs).toBe(false);
    expect(rows.every((r) => r.standingsPoints === null)).toBe(true);
  });
});

describe("stat corrections move teams between groups, never re-deal", () => {
  it("re-scores a playoff round and changes who moved on", () => {
    let s = twelve();
    const before = s;
    s = playRound(s, scoresOf([80, 70, 60, 50, 40, 30, 20, 10, 0, 0, 0, 0]), 41);
    expect(s.playoffConfig.activeTeamIds).toContain("team_3");
    /* Round 1's rosters, as they were dealt. */
    const dealt = dealRosters(before, periodTeamIds(before), seededRng(41));
    const oldStats = {};
    const newStats = {};
    const sc = scoresOf([80, 70, 60, 50, 40, 30, 20, 10, 0, 0, 0, 0]);
    ids12.forEach((id) => {
      oldStats[id] = { QB: { passYards: String(sc[id] * 10) } };
      newStats[id] = { QB: { passYards: String(sc[id] * 10) } };
    });
    newStats.team_4 = { QB: { passYards: "550" } };
    const out = rescoreFinishedWeek({
      state: s,
      period: { type: "playoff", number: 1 },
      rosters: dealt.rosters,
      oldStats,
      newStats,
    });
    expect(out.error).toBeUndefined();
    expect(out.state.playoffConfig.activeTeamIds).toEqual(["team_0", "team_1", "team_2", "team_4"]);
    expect(out.moves).toEqual([{ round: 2, in: ["team_4"], out: ["team_3"] }]);
    const words = playoffMoveWords(out.moves, out.champion, { team_4: "Team E", team_3: "Team D" });
    expect(words).toBe("Team E is now in Playoff Round 2, and Team D drops to the consolation group.");
  });

  it("re-seeds round 1 when the last regular week moves the cut, with no re-deal", () => {
    const s = twelve();
    team(s, "team_8").cumulative.standingsPoints = 500;
    const out = settlePlayoffGroups(s);
    expect(out.state.playoffConfig.activeTeamIds[0]).toBe("team_8");
    expect(out.state.playoffConfig.activeTeamIds).not.toContain("team_7");
    expect(out.moves).toEqual([{ round: 1, in: ["team_8"], out: ["team_7"] }]);
  });
});

/* The season write-ups (Scott, 2026-12-14: "make sure the write ups make sense and are fun
 * ... there could be 4 teams ... all the way up to 12. all teams could make the playoffs or
 * only a few can"). Every shape a commissioner can pick, played to a champion: every team
 * gets a write-up with every blank filled, and no two teams in a league share a headline. */
describe("season write-ups", () => {
  const shapes = [
    [4, 4, [4, 2, 1]], [4, 2, [2, 1]], [5, 4, [4, 2, 1]], [6, 6, [6, 3, 1]], [7, 4, [4, 2, 1]],
    [8, 4, [4, 1]], [8, 8, [8, 4, 2, 1]], [9, 6, [6, 3, 1]], [10, 8, [8, 4, 2, 1]],
    [11, 8, [8, 4, 2, 1]], [12, 12, [12, 6, 3, 1]], [12, 6, [6, 4, 2, 1]], [12, 8, [8, 4, 2, 1]],
  ];
  shapes.forEach(([n, size, ladder], k) => {
    it(n + " teams, " + size + " in the bracket, " + ladder.join("-"), () => {
      let s = baseState(n);
      s._meta = { seasonId: "season-" + k };
      const r0 = seededRng(100 + k);
      s.teams.forEach((t, i) => {
        t.cumulative.standingsPoints = 200 - i * 10;
        t.cumulative.weekWins = Math.max(0, Math.round(((n - i) / n) * 4 + r0() * 2 - 1));
        t.cumulative.bestPlayer = { name: "Player " + i, position: "QB", points: 18 + Math.floor(r0() * 25), periodLabel: "Week " + (1 + i) };
      });
      s = startPlayoffs(s, size, ladder, seededRng(k));
      while (!s.playoffConfig.completed) {
        const ids = periodTeamIds(s);
        const d = dealRosters(s, ids, seededRng(200 + k + s.currentPeriod.number));
        Object.entries(d.rosters).forEach(([id, r]) => { s.teams.find((t) => t.id === id).roster = r; });
        s.currentPeriod.phase = "stats";
        const rng = seededRng(300 + k + s.currentPeriod.number);
        s.statsEntry = {};
        ids.forEach((id) => {
          s.statsEntry[id] = {
            QB: { passYards: String(150 + Math.floor(rng() * 250)), passTds: String(Math.floor(rng() * 4)) },
            RB: { rushYards: String(Math.floor(rng() * 120)) },
            WR: { recYards: String(Math.floor(rng() * 130)) },
          };
        });
        s = finalizeCurrentPeriod(s, seededRng(400 + k)).state;
      }
      const w = seasonWriteUps(s);
      const headlines = new Set();
      s.teams.forEach((t) => {
        const x = w[t.id];
        expect(x).toBeTruthy();
        expect(x.headline + " " + x.text).not.toMatch(/\{\w+\}|undefined|null|NaN|\bseed/i);
        expect(x.text).not.toMatch(/ 1 points/);
        headlines.add(x.headline);
      });
      expect(headlines.size).toBe(n);
    });
  });
});

describe("the champion's banner", () => {
  /* team_3 wins every round; the final is team_3 over team_0. */
  const played = () => {
    let s = twelve();
    for (let round = 1; round <= 3; round++) s = playRound(s, scoresOf([40, 12, 11, 50, 9, 8, 7, 6, 5, 4, 3, 2]), round * 10);
    return s;
  };
  const banner = (s, id) => renderToStaticMarkup(createElement(SeasonChampionCard, { state: s, myTeam: team(s, id) }));

  it("says nothing before there is a champion", () => {
    expect(banner(twelve(), "team_3")).toBe("");
  });

  it("celebrates for the winner and names the winner to everybody else", () => {
    const s = played();
    expect(s.playoffConfig).toMatchObject({ completed: true, champion: "team_3" });
    const [mine, other] = [banner(s, "team_3"), banner(s, "team_0")];
    expect(mine).toContain("You won it all");
    expect(mine).toContain("pp-champ-confetti");
    expect(other).not.toContain("You won it all");
    expect(other).not.toContain("pp-champ-confetti");
    const names = playoffPicture(s).places.map((p) => p.name);
    for (const html of [mine, other]) {
      expect(html).toContain("<b>20</b> to <b>16</b> over " + team(s, "team_0").name);
      expect(html.match(/Round \d|Week \d+/g)).toHaveLength(3);
      names.slice(0, 3).forEach((n) => expect(html).toContain(n));
    }
  });

  it("is on the winner's My Team, and nobody else's", () => {
    const s = played();
    const tab = (id) => renderToStaticMarkup(createElement(MyTeamTab, { state: s, team: team(s, id) }));
    expect(tab("team_3")).toContain("You won it all");
    expect(tab("team_0")).not.toContain("pp-champ");
  });
});
