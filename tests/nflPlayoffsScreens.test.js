/* Grab Bag - Playoffs on screen (OQ-55): the 1-for-1 reminder is where Scott asked for it,
 * the picker spells the trade out, and no screen says a name it must not. */

import { createElement } from "react";
import { readFileSync, readdirSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  NFL_TEAM_ABBR, ONE_FOR_ONE_TITLE, createDefaultState, dealRosters, isChampionship, pickableUnits, playoffsTable, processSchemes, roundPeriod, seededRng,
} from "../src/engine/index.js";
import { WeekActivityCard } from "../src/components/activity.jsx";
import { PlayoffsChampionCard } from "../src/components/championBanner.jsx";
import { gameDoor } from "../src/components/gameDoor.js";
import { gameNameParts, leagueStatus } from "../src/components/homeStatus.js";
import { LeagueHomeTab } from "../src/components/LeagueHomeTab.jsx";
import { KnockedOutCard, NextRoundCard, nextDealWords, PlayoffFormatPicker, PlayoffSchemeForm, PlayoffsWelcome } from "../src/components/nflPlayoffs.jsx";
import { RulesTab } from "../src/components/RulesTab.jsx";
import { weekMoves } from "../src/components/weekMoves.js";

const NFL = Object.keys(NFL_TEAM_ABBR);
const html = (el) => renderToStaticMarkup(el).replace(/&#x27;/g, "'");

function league(number, nTeams, nflTeams, format = [8, 6, 4, 2, 1]) {
  const playerPool = [];
  const depthRanks = {};
  NFL.slice(0, nflTeams).forEach((team, t) => Object.entries({ Coach: 1, QB: 2, RB: 3, WR: 4, TE: 2 }).forEach(([position, deep]) => {
    for (let i = 1; i <= deep; i++) {
      const id = position + i + "_" + t;
      playerPool.push({ id, name: NFL_TEAM_ABBR[team] + " " + position + i, position, team, status: "Active", retired: false });
      if (position !== "Coach") depthRanks[id] = i;
    }
  }));
  const base = createDefaultState();
  const teams = Array.from({ length: nTeams }, (_, i) => ({ id: "t" + i, name: "Team " + i, roster: null }));
  const state = {
    ...base, leagueName: "Test", playerPool, teams, currentPeriod: { ...roundPeriod(number), phase: "dealt" },
    playoffConfig: { ...base.playoffConfig, bracketSize: format[0], advancement: format, activeTeamIds: teams.map((t) => t.id) },
    _meta: { mode: "playoffs", depthRanks, pastPeriods: [], playerWeeks: {}, chatLog: [], autoProcessSchemes: true, autoAdvanceWeek: true,
      kickoffs: Object.fromEntries(NFL.slice(0, nflTeams).map((t) => [t, { at: "2030-01-16T21:30:00.000Z", opp: "XXX", home: true }])) },
  };
  const out = dealRosters(state, teams.map((t) => t.id), seededRng(5));
  expect(out.error).toBeUndefined();
  return { ...state, teams: teams.map((t) => ({ ...t, roster: out.rosters[t.id] })), _meta: { ...state._meta, playoffDeal: out.deal } };
}
const spot = (s, team, name) => pickableUnits(s, team.roster).find((u) => u.spot === name).id;

describe("the 1-for-1 reminder", () => {
  const final = league(4, 2, 2);
  const before = { ...final, currentPeriod: { ...final.currentPeriod, phase: "pre-deal" }, teams: final.teams.map((t) => ({ ...t, roster: null })) };

  it("is in the welcome, the rules, before the Championship, in the picker and with its results", () => {
    const early = league(1, 8, 12);
    const props = { role: "manager", team: early.teams[0], leagueName: "Test", onClose() {}, onGoTo() {} };
    expect(html(createElement(PlayoffsWelcome, { state: early, ...props }))).toContain("steals are 1 for 1");
    expect(html(createElement(RulesTab, { state: early, role: "manager" }))).toContain(ONE_FOR_ONE_TITLE);
    expect(html(createElement(NextRoundCard, { state: before, team: before.teams[0] }))).toContain(ONE_FOR_ONE_TITLE);
    expect(html(createElement(LeagueHomeTab, { state: before, myTeam: before.teams[0] }))).toContain(ONE_FOR_ONE_TITLE);
    expect(html(createElement(PlayoffSchemeForm, { state: final, team: final.teams[0], onSubmit() {} }))).toContain(ONE_FOR_ONE_TITLE);
    const picks = (t) => ({ type: "double", playerId: spot(final, t, "QB"), stealPlayerId: spot(final, t, "WR1"), secondPlayerId: spot(final, t, "RB1") });
    const ran = processSchemes({ ...final, schemes: { t0: picks(final.teams[0]), t1: picks(final.teams[1]) } }, seededRng(1));
    const results = { ...ran, _meta: { ...ran._meta, chatLog: [{ type: "playoff", number: 4, moves: ran._meta.schemeMoves }] } };
    const text = html(createElement(WeekActivityCard, { state: results, myTeam: results.teams[0] }));
    expect(text).toContain(ONE_FOR_ONE_TITLE);
    expect(text).toContain("you both picked WR1, so one trade");
  });

  it("is not in an ordinary round's picker, where a steal is random", () => {
    const s = league(1, 8, 12);
    const text = html(createElement(PlayoffSchemeForm, { state: s, team: s.teams[0], onSubmit() {} }));
    expect(text).not.toContain(ONE_FOR_ONE_TITLE);
    /* A second choice, but at another position - that is what makes every steal happen. */
    expect(text).toContain("Choose a player at another position");
  });

  it("names both players in the Championship picker", () => {
    expect(isChampionship(final)).toBe(true);
    const [me, them] = final.teams;
    const s = { ...final, schemes: { t0: { type: "double", playerId: spot(final, me, "QB"), stealPlayerId: spot(final, me, "WR1"), secondPlayerId: spot(final, me, "RB1") } } };
    /* The form fills itself from what is saved once it is on screen, so seed it the same way. */
    const text = html(createElement(PlayoffSchemeForm, { state: s, team: me, onSubmit() {} }));
    const name = (t, k) => s.playerPool.find((p) => p.id === spot(s, t, k)).name;
    expect(text).toContain("You get <b>" + name(them, "WR1") + "</b>. They get <b>" + name(me, "WR1") + "</b>.");
    expect(text).toContain("You get <b>" + name(them, "RB1") + "</b>. They get <b>" + name(me, "RB1") + "</b>.");
  });
});

describe("what a week's moves say", () => {
  it("shows a block, and both sides of a trade", () => {
    const s = league(1, 8, 12);
    const schemes = { t0: { type: "double", playerId: spot(s, s.teams[0], "QB"), stealPlayerId: spot(s, s.teams[0], "RB1") } };
    const done = processSchemes({ ...s, schemes }, seededRng(3));
    const state = { ...done, _meta: { ...done._meta, chatLog: [{ type: "playoff", number: 1, moves: done._meta.schemeMoves }] } };
    const { teams } = weekMoves(state);
    const mine = teams.find((t) => t.teamId === "t0");
    expect(mine.scheme).toBe("steal");
    expect(mine.lines.map((l) => l.tag || l.kind)).toEqual(["block", "add", "GAVE"]);
    const robbed = teams.filter((t) => t.hit);
    expect(robbed).toHaveLength(1);
    expect(robbed[0].lines.map((l) => l.tag || l.kind)).toEqual(["stolen", "GOT"]);
  });
});

describe("names", () => {
  it("calls the rounds by name, never week or round 2", () => {
    expect(playoffsTable(league(2, 6, 8)).round).toBe(2);
    expect(leagueStatus({ game: "playoffs", role: "manager", team: "A", period: { type: "playoff", number: 2, phase: "pre-deal" } }, Date.now())).toMatch(/^Divisional/);
    expect(gameNameParts("playoffs").join(" ")).toMatch(/Grab Bag.*Playoffs/);
  });

  it("never says Super Bowl on a screen, and never puts NFL in the game's name", () => {
    const dir = new URL("../src/components/", import.meta.url);
    readdirSync(dir).filter((f) => /\.jsx?$/.test(f)).forEach((f) => {
      const code = readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(code, f).not.toMatch(/super bowl/i);
      expect(code, f).not.toMatch(/NFL Playoffs/);
    });
  });
});

describe("the cut and the names (Scott, 2026-12-30)", () => {
  it("draws the line through the standings and says how far each team is from it", () => {
    const dealt = league(3, 4, 4, [8, 6, 4, 2, 1]);
    const s = { ...dealt, currentPeriod: { ...dealt.currentPeriod, phase: "stats" }, statsEntry: Object.fromEntries(dealt.teams.map((t, i) => [t.id, { QB: { passYards: 100 + i * 100, passTds: 0, rushYards: 0, rushTds: 0, recYards: 0, recTds: 0 } }])) };
    const table = html(createElement(LeagueHomeTab, { state: s, myTeam: s.teams[0] }));
    expect(table).toMatch(/Top 2 go through/);
    expect(table).toMatch(/above the line/);
    expect(table).toMatch(/below the line/);
  });

  it("names both players in every Championship trade", () => {
    const s = league(4, 2, 2, [8, 6, 4, 2, 1]);
    const me = s.teams[0];
    const page = html(createElement(PlayoffSchemeForm, { state: s, team: me, onSubmit: async () => ({ ok: true }) }));
    expect(page).toMatch(/WR1 - get [A-Z]+ WR\d, give [A-Z]+ WR\d/);
    expect(html(createElement(PlayoffSchemeForm, { state: league(3, 4, 4), team: league(3, 4, 4).teams[0], onSubmit: async () => ({ ok: true }) }))).not.toMatch(/ - get /);
  });
});

describe("making one", () => {
  it("lists the presets, and says what a no-cut round does", () => {
    const text = html(createElement(PlayoffFormatPicker, { value: [8, 8, 4, 2, 1], onChange() {} }));
    expect(text).toContain("nobody goes home, scores carry over");
    expect(text).toContain("Custom...");
  });

  it("stays open until the Divisional deal, and is back June 1", () => {
    expect(gameDoor("playoffs", Date.parse("2027-01-14T12:00:00Z")).open).toBe(true);
    expect(gameDoor("playoffs", Date.parse("2027-01-16T12:00:00Z")).open).toBe(true);
    expect(gameDoor("playoffs", Date.parse("2027-01-23T12:00:00Z")).open).toBe(false);
    expect(gameDoor("playoffs", Date.parse("2027-06-02T12:00:00Z")).open).toBe(true);
    /* and it has not reopened anything else */
    expect(gameDoor("table", Date.parse("2027-01-14T12:00:00Z")).open).toBe(false);
  });
});

describe("the date of the next deal", () => {
  it("is Wild Card's Friday, and two weeks after Conference for the Championship", () => {
    const at = (number) => nextDealWords({ ...league(1, 8, 12), currentPeriod: roundPeriod(number), _meta: { mode: "playoffs", seasonYear: 2026, timeZone: "America/New_York" } });
    expect(at(1)).toMatch(/^Friday, Jan 15 at 6am/);
    expect(at(3)).toMatch(/^Friday, Jan 29 at 6am/);
    expect(at(4)).toMatch(/^Friday, Feb 12 at 6am/);
  });
});

describe("the champion's banner", () => {
  const won = (a, b) => {
    const s = league(4, 2, 2);
    const period = { type: "playoff", number: 4 };
    const row = (teamId, rank, rawScore) => ({ id: teamId, period, teamId, teamName: teamId, rank, rawScore, bestPlayer: { name: "Star " + teamId, position: "WR", points: 31.2 } });
    return {
      ...s, currentPeriod: { ...s.currentPeriod, phase: "finalized" }, weeklyResults: [row("t1", 1, a), row("t0", 2, b)],
      playoffConfig: { ...s.playoffConfig, completed: true, champion: "t1", activeTeamIds: ["t0", "t1"] },
    };
  };
  const banner = (s, i) => html(createElement(PlayoffsChampionCard, { state: s, myTeam: s.teams[i] }));

  it("celebrates on the winner's screen and names the winner on everybody else's", () => {
    const s = won(120.4, 101.1);
    expect(banner(s, 1)).toContain("You won it all");
    expect(banner(s, 1)).toContain("pp-champ-confetti");
    expect(banner(s, 0)).not.toContain("You won it all");
    expect(banner(s, 0)).not.toContain("pp-champ-confetti");
    for (const i of [0, 1]) {
      expect(banner(s, i)).toContain("Team 1");
      expect(banner(s, i)).toContain("Won the Championship by 19.3");
      expect(banner(s, i)).toContain("Star t1");
    }
  });

  it("says a level final was won on a tiebreaker", () => {
    expect(banner(won(99, 99), 1)).toContain("on a tiebreaker");
  });

  it("is on the winner's My Team, and nobody else's", () => {
    const s = won(120.4, 101.1);
    const mine = (i) => html(createElement(KnockedOutCard, { state: s, team: s.teams[i] }));
    expect(mine(1)).toContain("You won it all");
    expect(mine(0)).toContain("You played for the championship");
  });
});
