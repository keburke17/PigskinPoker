/* The Week screen in two tabs (OQ-54, Scott 2026-12-21): which tab and which week it
 * opens on, the playing / left counts, Your Week's lines, and that the screens say what
 * he asked for - and nothing he asked to have taken off.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { finalizeCurrentPeriod, getPlayer, processSchemes, dealRosters, seededRng } from "../src/engine/index.js";
import { ScoreboardTab } from "../src/components/ScoreboardTab.jsx";
import { RosterHubTab } from "../src/components/RosterHubTab.jsx";
import { WeekByWeekScoreboard, scoreboardPages } from "../src/components/weekByWeek.jsx";
import { lastFinish } from "../src/components/scoreboard.jsx";
import { weekMoves } from "../src/components/weekMoves.js";
import { defaultPageIndex, defaultWeekTab, movedPlayerPoints, startersInPlay, yourMoves } from "../src/components/weekView.js";
import { dealtState, fillStats, starter } from "./helpers/fixtures.js";

const NOW = Date.now();
const HOUR = 3600 * 1000;
const at = (h) => new Date(NOW + h * HOUR).toISOString();
const html = (el) => renderToStaticMarkup(el);
const h = React.createElement;
const noop = () => {};

/* Every NFL team in the pool kicks off at the same time, unless told otherwise. */
function withKickoffs(s, iso, except = {}) {
  const kickoffs = {};
  s.playerPool.forEach((p) => { if (p.team) kickoffs[p.team] = { at: iso, opp: "OPP", home: true }; });
  Object.assign(kickoffs, except);
  return { ...s, _meta: { ...(s._meta || {}), kickoffs, nflWeek: s.currentPeriod.number } };
}

/* One finished week, then the next one dealt. */
function secondWeek(phase = "dealt") {
  const one = dealtState(4, 21);
  fillStats(one, one.teams.map((t) => t.id), 5);
  one.currentPeriod.phase = "stats";
  const s = finalizeCurrentPeriod(one, seededRng(4)).state;
  const res = dealRosters(s, s.teams.map((t) => t.id), seededRng(31));
  Object.entries(res.rosters).forEach(([id, roster]) => { s.teams.find((t) => t.id === id).roster = roster; });
  s.currentPeriod.phase = phase;
  s.statsEntry = {};
  return s;
}

describe("what the Week screen opens on", () => {
  it("Tuesday and Wednesday: the scoreboard, on last week, with the new week one tap away", () => {
    const s = withKickoffs(secondWeek("dealt"), at(48));
    const pages = scoreboardPages(s);
    expect(defaultWeekTab(s, NOW)).toBe("score");
    expect(pages.map((p) => p.number)).toEqual([1, 2]);
    expect(pages[defaultPageIndex(s, pages, NOW)]).toEqual({ type: "week", number: 1, live: false });
  });

  it("schemes run: Activity, and the scoreboard has moved to the new week", () => {
    const s = withKickoffs(secondWeek("schemes-processed"), at(17));
    const pages = scoreboardPages(s);
    expect(defaultWeekTab(s, NOW)).toBe("activity");
    expect(pages[defaultPageIndex(s, pages, NOW)].number).toBe(2);
  });

  it("from the first kickoff: the scoreboard, on the new week", () => {
    const s = withKickoffs(secondWeek("schemes-processed"), at(-1));
    const pages = scoreboardPages(s);
    expect(defaultWeekTab(s, NOW)).toBe("score");
    expect(pages[defaultPageIndex(s, pages, NOW)].number).toBe(2);
  });

  it("a week whose games are on shows itself even if schemes never ran", () => {
    const s = withKickoffs(secondWeek("dealt"), at(-1));
    const pages = scoreboardPages(s);
    expect(pages[defaultPageIndex(s, pages, NOW)].number).toBe(2);
  });

  it("no kickoff times read: the scoreboard, never stuck on Activity all week", () => {
    expect(defaultWeekTab(secondWeek("schemes-processed"), NOW)).toBe("score");
  });

  it("a league's first week has no last week to show", () => {
    const s = withKickoffs(dealtState(4, 2), at(48));
    const pages = scoreboardPages(s);
    expect(pages[defaultPageIndex(s, pages, NOW)]).toMatchObject({ number: 1, live: true });
  });
});

describe("playing and left", () => {
  it("counts from the kickoffs, and from the live feed when there is one", () => {
    const s = withKickoffs(secondWeek("schemes-processed"), at(5));
    expect(startersInPlay(s, "team_0", NOW)).toEqual({ playing: 0, left: 6 });

    const slots = ["QB", "WR", "RB", "TE", "FLEX", "Coach"];
    const nfl = slots.map((slot) => getPlayer(s, starter(s, "team_0", slot)).team);
    const games = { [nfl[0]]: { state: "in_progress" } };
    const other = nfl.find((t) => t !== nfl[0]);
    games[other] = { state: "final" };
    const live = { ...s, _meta: { ...s._meta, liveGames: games } };
    expect(startersInPlay(live, "team_0", NOW)).toEqual({
      playing: nfl.filter((t) => t === nfl[0]).length,
      left: nfl.filter((t) => t !== nfl[0] && t !== other).length,
    });
  });

  it("without the live feed a started game is not left, and is not called playing", () => {
    expect(startersInPlay(withKickoffs(secondWeek("schemes-processed"), at(-1)), "team_0", NOW)).toEqual({ playing: 0, left: 0 });
  });

  it("a player with no game this week is not left to play, and no schedule means no count", () => {
    const s = secondWeek("schemes-processed");
    expect(startersInPlay(s, "team_0", NOW)).toBe(null);
    const team = getPlayer(s, starter(s, "team_0", "QB")).team;
    const k = withKickoffs(s, at(5));
    delete k._meta.kickoffs[team];
    expect(startersInPlay(k, "team_0", NOW).left).toBeLessThan(6);
  });
});

describe("Your Week", () => {
  it("says who you took and who was taken, with what each is scoring", () => {
    const s = dealtState(4, 3);
    const dropped = starter(s, "team_0", "QB");
    s.schemes = { team_0: { type: "steal", position: "QB", playerId: dropped, submittedAt: "2026-10-16T12:00:00.000Z" } };
    const next = processSchemes(s, seededRng(11));
    const got = getPlayer(next, starter(next, "team_0", "QB"));
    const tms = weekMoves(next).teams;
    expect(yourMoves(tms.find((t) => t.teamId === "team_0"))).toMatchObject([{ label: "Stole", player: got.name }]);
    const victim = tms.find((t) => t.hit);
    expect(yourMoves(victim)).toMatchObject([{ label: "Lost", player: got.name, note: "to Team A" }]);

    expect(movedPlayerPoints(next, got.name, "QB")).toBe(null);
    next.statsEntry = { team_0: { QB: { passYards: 250, passTDs: 2, rushYards: 0, rushTDs: 0, recYards: 0, recTDs: 0 } } };
    expect(movedPlayerPoints(next, got.name, "QB")).toBeGreaterThan(0);
  });

  it("before schemes run it says how you finished last week", () => {
    const s = withKickoffs(secondWeek("dealt"), at(48));
    const won = s.weeklyResults.find((r) => r.rank === 1);
    expect(lastFinish(s, won.teamId)).toEqual({ label: "Wk 1", text: "You finished 1st of 4", score: won.rawScore });
    const out = html(h(ScoreboardTab, { state: s, myTeam: s.teams.find((t) => t.id === won.teamId) }));
    expect(out).toContain("You finished 1st of 4");
    expect(out).toContain("Week 2 is dealt");
    expect(out).toContain("Last week");
  });
});

describe("the scoreboard", () => {
  const board = (s, props = {}) => html(h(WeekByWeekScoreboard, { state: s, myTeam: s.teams[0], onPick: noop, onOpenTeam: noop, ...props }));

  it("a finished week has one trophy, beside its winner; a week being played has none", () => {
    const s = withKickoffs(secondWeek("dealt"), at(48));
    const last = board(s);
    expect(last.split("pp-sb-trophy").length - 1).toBe(s.weeklyResults.filter((r) => r.rank === 1).length);
    const winner = s.weeklyResults.find((r) => r.rank === 1).teamName;
    expect(last).toContain(winner + '<span class="pp-sb-trophy"');
    const live = board(s, { picked: { type: "week", number: 2 } });
    expect(live).not.toContain("pp-sb-trophy");
    expect(live).toContain("Kicks off");
    expect(live).toContain("6 left");
  });

  it("carries none of what Scott took off it", () => {
    const s = withKickoffs(secondWeek("stats"), at(-1));
    fillStats(s, s.teams.map((t) => t.id), 9);
    const all = board(s) + board(s, { picked: { type: "week", number: 1 } });
    ["Best Player", "Wk Win", "Won the week<", "unofficial"].forEach((w) => expect(all).not.toContain(w));
    expect(all).toContain("In progress");
  });

  it("a Weekly league has no standings points and no season view", () => {
    const s = withKickoffs(secondWeek("dealt"), at(48));
    const out = board({ ...s, _meta: { ...s._meta, mode: "table" } });
    expect(out).not.toContain(">Std<");
    expect(out).not.toContain("Season through this week");
    expect(out).toContain("pp-sb-trophy");
  });

  it("names are plain text where there is no roster to open", () => {
    const s = withKickoffs(secondWeek("dealt"), at(48));
    expect(board(s, { onOpenTeam: null })).not.toContain("pp-team-tap");
    expect(board(s)).toContain("pp-team-tap");
  });
});

describe("a team opened from the Week screen", () => {
  it("shows that team alone, with the way back", () => {
    const s = withKickoffs(secondWeek("schemes-processed"), at(5));
    const team = s.teams[2];
    const out = html(h(RosterHubTab, { state: s, liveState: s, myTeam: s.teams[0], peek: { teamId: team.id, period: null, backTo: "the Scoreboard" }, onPeekBack: noop }));
    expect(out).toContain("Back to the Scoreboard");
    expect(out).toContain(team.name);
    expect(out).toContain("6 left to play");
    expect(out).not.toContain(s.teams[1].name);
    expect(out).not.toContain("Roster Grid");
  });

  it("a finished week opens that week's roster, not this one's", () => {
    const s = withKickoffs(secondWeek("dealt"), at(48));
    const old = dealtState(4, 21);
    s._meta.pastPeriods = [{ type: "week", number: 1, nflWeek: 1, kickoffs: {}, statsEntry: {}, rosters: Object.fromEntries(old.teams.map((t) => [t.id, t.roster])) }];
    const out = html(h(RosterHubTab, { state: s, liveState: s, myTeam: null, peek: { teamId: "team_1", period: { type: "week", number: 1 }, backTo: "the Scoreboard" }, onPeekBack: noop }));
    const short = (id) => getPlayer(s, id).name;
    expect(out).toContain('title="' + short(old.teams[1].roster.starters.QB).replace("'", "&#x27;") + '"');
    expect(out).toContain("Week 1");
  });
});
