/**
 * OQ-42: live, unofficial in-game numbers (docs/LIVE-STATS-PILOT.md).
 *
 * Two halves, both pure. The server's rules - when to read, how a provider row finds its
 * player, how a run folds into the week's snapshot - and the browser's overlay, whose
 * whole job is to be display only: it must never change the state it was given, never
 * cover a saved line, and never reach finalize. The database half is in server.test.js.
 */

import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildSnapshot,
  gameIdsToRead,
  liveForLeague,
  liveWindowOpen,
  matchRow,
  buildIndex,
  provisionalResult,
  roundGames,
  weeksToRead,
} from "../server/liveStats.js";
import { balldontlie, balldontlieKey, LiveFeedStopped } from "../server/feed/balldontlie.js";
import {
  finalizeCurrentPeriod,
  getPlayer,
  liveGameOn,
  liveStatsOn,
  shortGameStatus,
  projectCurrentPeriod,
  showingLive,
  withLiveStats,
} from "../src/engine/index.js";
import { dealtState, setStats, team } from "./helpers/fixtures.js";
import { RosterHubTab } from "../src/components/RosterHubTab.jsx";
import { AllRostersTab, FreeAgentsTab, RosterGridTab } from "../src/components/rosterTabs.jsx";

const NOW = Date.parse("2026-12-06T19:00:00Z"); // a Sunday, 2pm Eastern
const HOUR = 60 * 60 * 1000;
const iso = (t) => new Date(t).toISOString();

/* ------------------------------------------------------------- provider rows -- */

const NE = { full_name: "New England Patriots", abbreviation: "NE" };
const BUF = { full_name: "Buffalo Bills", abbreviation: "BUF" };

const game = (id, state, home = NE, away = BUF, hs = 14, as = 10) => ({
  id,
  status_state: state,
  status: state === "in_progress" ? "3rd Quarter" : state,
  home_team: home,
  visitor_team: away,
  home_team_score: hs,
  visitor_team_score: as,
});

const statRow = (first, last, pos, team, gameId, f = {}) => ({
  player: { first_name: first, last_name: last, position_abbreviation: pos },
  team,
  game: { id: gameId },
  passing_yards: null,
  passing_touchdowns: null,
  rushing_yards: null,
  rushing_touchdowns: null,
  receiving_yards: null,
  receiving_touchdowns: null,
  ...f,
});

const people = [
  { name: "Drake Maye", nfl_team: "New England Patriots", position: "QB", external_ids: { gsis: "00-0039851" } },
  { name: "Marvin Harrison Jr.", nfl_team: "Arizona Cardinals", position: "WR", external_ids: { gsis: "00-0039900" } },
  { name: "Chris Brown", nfl_team: "Buffalo Bills", position: "RB", external_ids: { gsis: "A" } },
  { name: "Chris Brown", nfl_team: "Dallas Cowboys", position: "RB", external_ids: { gsis: "B" } },
  { name: "Nobody Id", nfl_team: "Buffalo Bills", position: "TE", external_ids: {} },
];

describe("when the job reads", () => {
  it("reads from just before a kickoff until five hours after it", () => {
    const k = { "New England Patriots": { at: iso(NOW) } };
    expect(liveWindowOpen(k, NOW - 60 * 1000)).toBe(true);
    expect(liveWindowOpen(k, NOW - 10 * 60 * 1000)).toBe(false);
    expect(liveWindowOpen(k, NOW + 4.9 * HOUR)).toBe(true);
    expect(liveWindowOpen(k, NOW + 5.1 * HOUR)).toBe(false);
  });

  it("reads both shapes of kickoff entry, and nothing for an empty week", () => {
    expect(liveWindowOpen({ X: iso(NOW - HOUR) }, NOW)).toBe(true);
    expect(liveWindowOpen({}, NOW)).toBe(false);
    expect(liveWindowOpen(null, NOW)).toBe(false);
  });

  it("reads each NFL week once however many leagues play it, and skips weeks not being played", () => {
    const on = { "New England Patriots": { at: iso(NOW - HOUR) } };
    const weeks = weeksToRead(
      [
        { season: 2026, nfl_week: 14, phase: "stats", kickoffs: on },
        { season: 2026, nfl_week: 14, phase: "schemes-processed", kickoffs: on },
        { season: 2026, nfl_week: 13, phase: "finalized", kickoffs: on },
        { season: 2026, nfl_week: 15, phase: "pre-deal", kickoffs: on },
        { season: 2026, nfl_week: null, phase: "stats", kickoffs: on },
        { season: 2026, nfl_week: 12, phase: "stats", kickoffs: {} },
      ],
      NOW
    );
    expect(weeks).toEqual([{ season: 2026, week: 14, kickoffs: on }]);
  });
});

/* Grab Bag - Playoffs (OQ-55). The provider does not say what week number it gives a playoff
 * game, so the job never asks by one: it reads the whole postseason and keeps the round. */
describe("a playoff round's games", () => {
  const KC = { full_name: "Kansas City Chiefs" }, SF = { full_name: "San Francisco 49ers" };
  const at = (h) => ({ at: iso(NOW + h * HOUR) });
  const kickoffs = { [NE.full_name]: at(-1), [BUF.full_name]: at(-1), [KC.full_name]: at(3), [SF.full_name]: at(3) };
  const post = (g, week) => ({ ...g, postseason: true, week });

  it("asks for the postseason, with no week number in it", async () => {
    const urls = [];
    const client = balldontlie({ key: "k", fetchImpl: async (url) => {
      urls.push(decodeURIComponent(url));
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [] }) };
    } });
    await client.games({ season: 2026, week: 20 });
    await client.games({ season: 2026, week: 18 });
    expect(urls[0]).toContain("/games?seasons[]=2026&season_types[]=3&");
    expect(urls[0]).not.toContain("weeks[]");
    expect(urls[1]).toContain("weeks[]=18");
  });

  it.each([[2, "1 to 4"], [20, "19 to 22"]])("finds this round's games when the provider calls it week %i (%s)", (week) => {
    const games = [
      post(game(1, "final", NE, { full_name: "Miami Dolphins" }), week - 1), // last round: the loser is not in ours
      post(game(2, "in_progress"), week),
      post(game(3, "scheduled", KC, SF), week),
      post(game(4, "scheduled", NE, KC), week + 1), // next round, already on their schedule
      { ...game(5, "final"), postseason: false, week: 6 }, // the same two teams back in October
    ];
    expect(roundGames(games, 20, kickoffs).map((g) => g.id)).toEqual([2, 3]);
  });

  it("leaves a regular week exactly as it came", () => {
    const games = [game(1, "final"), game(2, "in_progress", KC, SF)];
    expect(roundGames(games, 14, {})).toBe(games);
  });
});

describe("matching a provider row to a player", () => {
  const index = buildIndex(people);

  it("matches on name, team and position, through punctuation and suffixes", () => {
    expect(matchRow(statRow("Drake", "Maye", "QB", NE, 1), index).gsis).toBe("00-0039851");
    expect(matchRow(statRow("Marvin", "Harrison", "WR", { full_name: "Arizona Cardinals" }, 1), index).gsis).toBe("00-0039900");
  });

  it("falls back to name and position when exactly one player fits (a trade one side has not caught)", () => {
    expect(matchRow(statRow("Drake", "Maye", "QB", BUF, 1), index).gsis).toBe("00-0039851");
  });

  it("guesses nobody when two players fit, or none", () => {
    expect(matchRow(statRow("Chris", "Brown", "RB", NE, 1), index).gsis).toBeNull();
    expect(matchRow(statRow("Nobody", "Id", "TE", BUF, 1), index).gsis).toBeNull();
  });

  it("ignores defence and kickers outright", () => {
    expect(matchRow(statRow("Some", "Linebacker", "LB", NE, 1), index)).toEqual({ gsis: null, skill: false });
  });
});

describe("the coach's live result", () => {
  /* Scott, 2026-12-20: a coach scores nothing until his game is over - a lead is not a Win. */
  it("waits for the final whistle, whoever is ahead", () => {
    expect(provisionalResult({ state: "in_progress", score: 14, oppScore: 10 })).toBeNull();
    expect(provisionalResult({ state: "in_progress", score: 3, oppScore: 10 })).toBeNull();
    expect(provisionalResult({ state: "final", score: 14, oppScore: 10 })).toBe("Win");
    expect(provisionalResult({ state: "final", score: 3, oppScore: 10 })).toBe("Loss");
    expect(provisionalResult({ state: "final", score: 17, oppScore: 17 })).toBe("Tie");
    expect(provisionalResult({ state: "scheduled", score: 0, oppScore: 0 })).toBeNull();
    expect(provisionalResult(null)).toBeNull();
  });
});

describe("which games a run reads", () => {
  it("reads games in progress, and a finished game once", () => {
    const games = [game(1, "in_progress"), game(2, "final"), game(3, "scheduled"), game(4, "final")];
    const previous = { games: { "New England Patriots": { gameId: 4, state: "final" }, "Buffalo Bills": { gameId: 2, state: "in_progress" } } };
    expect(gameIdsToRead(games, previous)).toEqual([1, 2]);
    expect(gameIdsToRead(games, null)).toEqual([1, 2, 4]);
  });
});

describe("the week's snapshot", () => {
  it("keeps the six stats for matched skill players, as numbers", () => {
    const snap = buildSnapshot({
      games: [game(1, "in_progress")],
      stats: [statRow("Drake", "Maye", "QB", NE, 1, { passing_yards: 211, passing_touchdowns: 2, rushing_yards: 14 })],
      people,
      previous: null,
    });
    expect(snap.lines["00-0039851"]).toEqual({
      team: "New England Patriots",
      gameId: 1,
      passYards: 211,
      passTds: 2,
      rushYards: 14,
      rushTds: 0,
      recYards: 0,
      recTds: 0,
    });
    expect(snap.games["New England Patriots"]).toMatchObject({ state: "in_progress", score: 14, oppScore: 10, opp: "Buffalo Bills", home: true });
    expect(snap.games["Buffalo Bills"]).toMatchObject({ score: 10, oppScore: 14, home: false });
  });

  it("keeps lines from games it did not read this run, so a finished game or a cut-short run loses nothing", () => {
    const previous = { lines: { OLD: { passYards: 300 } }, games: { X: { gameId: 9, state: "final" } }, unmatched: [] };
    const snap = buildSnapshot({ games: [], stats: [], people, previous });
    expect(snap.lines.OLD).toEqual({ passYards: 300 });
    expect(snap.games).toEqual(previous.games);
  });

  it("lists players it could not place rather than guessing, and forgets them once they match", () => {
    const row = statRow("Chris", "Brown", "RB", NE, 1, { rushing_yards: 40 });
    const snap = buildSnapshot({ games: [], stats: [row], people, previous: null });
    expect(snap.unmatched).toEqual([{ key: "Chris Brown|New England Patriots", name: "Chris Brown", team: "New England Patriots", pos: "RB" }]);
    expect(Object.keys(snap.lines)).toEqual([]);
  });
});

describe("the snapshot, as one league's players", () => {
  const players = [
    { legacy_id: "p_qb", active: true, position: "QB", nfl_team: "New England Patriots", external_ids: { gsis: "G1" } },
    { legacy_id: "p_gone", active: false, position: "WR", nfl_team: "Buffalo Bills", external_ids: { gsis: "G2" } },
    { legacy_id: "p_coach", active: true, position: "Coach", nfl_team: "Buffalo Bills", external_ids: {} },
  ];
  const snapshot = {
    read_at: "2026-12-06T19:00:00Z",
    lines: { G1: { team: "New England Patriots", gameId: 1, passYards: 100, passTds: 1, rushYards: 0, rushTds: 0, recYards: 0, recTds: 0 }, G2: { recYards: 50 } },
    games: { "Buffalo Bills": { gameId: 1, state: "in_progress", status: "3rd Quarter", opp: "New England Patriots", score: 10, oppScore: 14 } },
  };

  it("keys lines by the league's own player id and hands the browser no provider ids", () => {
    const out = liveForLeague(snapshot, players);
    expect(out.lines).toEqual({ p_qb: { passYards: 100, passTds: 1, rushYards: 0, rushTds: 0, recYards: 0, recTds: 0 } });
    expect(out.teams["Buffalo Bills"]).toMatchObject({ result: null, status: "3rd Quarter", score: 10, oppScore: 14 });
    expect(JSON.stringify(out)).not.toContain("G1");
    expect(out.readAt).toBe("2026-12-06T19:00:00Z");
  });

  it("is empty, not broken, before the first read of the week", () => {
    expect(liveForLeague(null, players)).toEqual({ readAt: null, lines: {}, teams: {} });
  });
});

/* ------------------------------------------------------------ the client -- */

describe("the balldontlie client", () => {
  const reply = (status, body, headers = {}) => ({
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (k) => headers[k] ?? null },
    json: async () => body,
  });

  it("follows the cursor and sends the key as the Authorization header", async () => {
    const seen = [];
    const pages = [
      reply(200, { data: [{ id: 1 }], meta: { next_cursor: 7 } }),
      reply(200, { data: [{ id: 2 }], meta: {} }),
    ];
    const fetchImpl = async (url, init) => {
      seen.push({ url, auth: init.headers.Authorization });
      return pages.shift();
    };
    const rows = await balldontlie({ key: "k", fetchImpl }).stats({ gameIds: [5, 6] });
    expect(rows).toEqual([{ id: 1 }, { id: 2 }]);
    expect(seen[0].url).toContain("game_ids%5B%5D=5&game_ids%5B%5D=6");
    expect(seen[1].url).toContain("cursor=7");
    expect(seen.every((s) => s.auth === "k")).toBe(true);
  });

  it("stops - without waiting - on a 429, an exhausted limit, or the run's deadline", async () => {
    const limited = balldontlie({ key: "k", fetchImpl: async () => reply(429, {}) });
    await expect(limited.games({ season: 2026, week: 14 })).rejects.toBeInstanceOf(LiveFeedStopped);

    let calls = 0;
    const spent = balldontlie({
      key: "k",
      fetchImpl: async () => {
        calls++;
        return reply(200, { data: [], meta: { next_cursor: 1 } }, { "x-ratelimit-remaining": "0" });
      },
    });
    await expect(spent.games({ season: 2026, week: 14 })).rejects.toBeInstanceOf(LiveFeedStopped);
    expect(calls).toBe(1);

    const late = balldontlie({ key: "k", fetchImpl: async () => reply(200, { data: [] }), deadline: Date.now() - 1 });
    await expect(late.games({ season: 2026, week: 14 })).rejects.toBeInstanceOf(LiveFeedStopped);
  });

  it("treats a refused key as a failure, not a pause", async () => {
    const bad = balldontlie({ key: "k", fetchImpl: async () => reply(401, {}) });
    await expect(bad.games({ season: 2026, week: 14 })).rejects.not.toBeInstanceOf(LiveFeedStopped);
  });

  it("is off when the key is missing or blank", () => {
    expect(balldontlieKey({})).toBeNull();
    expect(balldontlieKey({ BALLDONTLIE_API_KEY: "  " })).toBeNull();
    expect(balldontlieKey({ BALLDONTLIE_API_KEY: " abc " })).toBe("abc");
  });
});

/* ----------------------------------------------------------- the overlay -- */

/** A dealt week, opted in, with live numbers for team_0's QB and its coach's team. */
function scene() {
  const s = dealtState(2, 5);
  s.currentPeriod.phase = "schemes-processed";
  s._meta = { ...(s._meta || {}), liveStats: true, kickoffs: {} };
  const t0 = team(s, "team_0");
  const qb = getPlayer(s, t0.roster.starters.QB);
  const coach = getPlayer(s, t0.roster.starters.Coach);
  const live = {
    readAt: "2026-12-06T19:00:00Z",
    lines: { [qb.id]: { passYards: 200, passTds: 2, rushYards: 0, rushTds: 0, recYards: 0, recTds: 0 } },
    teams: { [coach.team]: { state: "in_progress", status: "3rd Quarter", score: 21, oppScore: 7, result: "Win" } },
  };
  return { s, qb, coach, live };
}

describe("the overlay - display only", () => {
  it("fills blank slots, marks them live, and leaves the state it was given untouched", () => {
    const { s, live } = scene();
    const before = JSON.stringify(s);
    const shown = withLiveStats(s, live);

    expect(JSON.stringify(s)).toBe(before);
    expect(shown).not.toBe(s);
    expect(shown.statsEntry.team_0.QB).toMatchObject({ passYards: 200, passTds: 2, live: true });
    expect(shown.statsEntry.team_0.Coach).toEqual({ result: "Win", live: true });
    expect(showingLive(shown)).toBe(true);
    expect(showingLive(s)).toBe(false);
  });

  it("never covers a saved line - typed, pulled, or a coach's real result", () => {
    const { s, live } = scene();
    setStats(s, "team_0", { QB: { passYards: "50", passTds: "0" }, Coach: { result: "Loss" } });
    const shown = withLiveStats(s, live);
    expect(shown.statsEntry).toBe(s.statsEntry); // nothing left to add
    expect(showingLive(shown)).toBe(false);
    /* The game still rides along, for the row's scoreboard (Scott, 2026-12-20). */
    expect(shown._meta.liveGames).toEqual(live.teams);
    expect(shown.statsEntry.team_0.QB.passYards).toBe("50");
    expect(shown.statsEntry.team_0.Coach.result).toBe("Loss");
  });

  it("does nothing for a league that has not opted in, or a week not being played", () => {
    const { s, live } = scene();
    expect(withLiveStats({ ...s, _meta: { ...s._meta, liveStats: false } }, live).statsEntry).toBe(s.statsEntry);
    const fin = { ...s, currentPeriod: { ...s.currentPeriod, phase: "finalized" } };
    expect(withLiveStats(fin, live)).toBe(fin);
    expect(withLiveStats(s, null)).toBe(s);
  });

  it("moves the projection - and the projection only", () => {
    const { s, live } = scene();
    const shown = withLiveStats(s, live);
    const row = (st) => projectCurrentPeriod(st).rows.find((r) => r.teamId === "team_0");
    expect(row(shown).rawScore).toBeGreaterThan(row(s).rawScore);

    /* Finalize, run on the REAL state, is exactly what it would have been with no live
     * numbers at all: they were never in it. */
    const fresh = scene().s;
    const standings = (st) => finalizeCurrentPeriod(st).state.teams.map((t) => [t.id, t.cumulative]);
    expect(standings(s)).toEqual(standings(fresh));
  });

  it("knows when to ask", () => {
    const { s } = scene();
    expect(liveStatsOn(s)).toBe(true);
    expect(liveStatsOn({ ...s, _meta: { ...s._meta, liveStats: false } })).toBe(false);
    const k = { _meta: { kickoffs: { X: { at: iso(NOW - HOUR) } } } };
    expect(liveGameOn(k, NOW)).toBe(true);
    expect(liveGameOn(k, NOW + 6 * HOUR)).toBe(false);
  });
});

/* Rosters too (2026-12-04): the Roster Grid and Full Rosters draw the same live copy the
 * Scoreboard does, for the week being played - and never for a finished week. */
describe("live numbers on the Rosters tab", () => {
  const html = (el) => renderToStaticMarkup(el);
  const pills = (markup) => (markup.match(/pp-live-pill/g) || []).length;

  it("tags each live starter on the Roster Grid and on Full Rosters", () => {
    const { s, live } = scene();
    const shown = withLiveStats(s, live);
    const mine = team(shown, "team_0");
    expect(pills(html(React.createElement(RosterGridTab, { state: shown, myTeam: mine })))).toBe(2); // QB and Coach
    expect(pills(html(React.createElement(AllRostersTab, { state: shown, myTeam: mine })))).toBe(2); // own card opens itself
    expect(pills(html(React.createElement(RosterGridTab, { state: s, myTeam: mine })))).toBe(0);
  });

  it("the hub draws the live copy when it is handed one, and the plain state otherwise", () => {
    const { s, live } = scene();
    const shown = withLiveStats(s, live);
    expect(pills(html(React.createElement(RosterHubTab, { state: s, liveState: shown, myTeam: team(s, "team_0") })))).toBe(2);
    expect(pills(html(React.createElement(RosterHubTab, { state: s, myTeam: team(s, "team_0") })))).toBe(0);
  });
});

/* The bench too (2026-12-04): a bench player's live line goes into a COPY of the feed's
 * per-player lines for this NFL week, never over a line the pull already wrote. */
describe("live numbers on the bench", () => {
  function benchScene() {
    const { s, live } = scene();
    s._meta = { ...s._meta, nflWeek: 13, playerWeeks: {} };
    const t0 = team(s, "team_0");
    const benchers = t0.roster.bench.map((id) => getPlayer(s, id));
    const skill = benchers.find((p) => p.position !== "Coach");
    const coach = benchers.find((p) => p.position === "Coach");
    live.lines[skill.id] = { passYards: 0, passTds: 0, rushYards: 40, rushTds: 1, recYards: 0, recTds: 0 };
    live.teams[coach.team] = { state: "in_progress", status: "2nd Quarter", score: 3, oppScore: 10, result: "Loss" };
    return { s, live, skill, coach };
  }

  it("fills a bench player's line for this NFL week, marked live, in a copy", () => {
    const { s, live, skill, coach } = benchScene();
    const before = JSON.stringify(s);
    const shown = withLiveStats(s, live);
    expect(JSON.stringify(s)).toBe(before);
    expect(shown._meta.playerWeeks[skill.id][13]).toMatchObject({ rushYards: 40, rushTds: 1, live: true });
    expect(shown._meta.playerWeeks[coach.id][13]).toEqual({ result: "Loss", live: true });
    expect(s._meta.playerWeeks).toEqual({});
  });

  it("never covers a line the stats pull already wrote", () => {
    const { s, live, skill } = benchScene();
    s._meta.playerWeeks = { [skill.id]: { 13: { rushYards: 5, rushTds: 0, passYards: 0, passTds: 0, recYards: 0, recTds: 0 } } };
    const shown = withLiveStats(s, live);
    expect(shown._meta.playerWeeks[skill.id][13].rushYards).toBe(5);
    expect(shown._meta.playerWeeks[skill.id][13].live).toBeUndefined();
  });

  it("fills a free agent too, and shows him LIVE on the Free Agents tab", () => {
    const { s, live } = benchScene();
    const rostered = new Set(s.teams.flatMap((t) => (t.roster ? Object.values(t.roster.starters).concat(t.roster.bench) : [])));
    const fa = s.playerPool.find((p) => !rostered.has(p.id) && p.position === "QB" && !p.retired && p.status === "Active");
    live.lines[fa.id] = { passYards: 150, passTds: 1, rushYards: 80, rushTds: 0, recYards: 0, recTds: 0 };
    const shown = withLiveStats(s, live);
    expect(shown._meta.playerWeeks[fa.id][13]).toMatchObject({ rushYards: 80, live: true });
    const markup = renderToStaticMarkup(React.createElement(FreeAgentsTab, { state: shown }));
    expect(markup).toContain("pp-live-pill");
  });

  it("tags the bench boxes on the grid and the bench rows on Full Rosters", () => {
    const { s, live } = benchScene();
    const shown = withLiveStats(s, live);
    const mine = team(shown, "team_0");
    const pills = (el) => (renderToStaticMarkup(el).match(/pp-live-pill/g) || []).length;
    expect(pills(React.createElement(RosterGridTab, { state: shown, myTeam: mine }))).toBe(4); // QB, Coach, two bench
    expect(pills(React.createElement(AllRostersTab, { state: shown, myTeam: mine }))).toBe(4);
  });
});

/* Scott, 2026-12-20 (live-tracker mockups, option B): once a player's game is on, his
 * row shows the game - a small scoreboard with both teams, the score and the quarter - in
 * place of the kickoff; once it is over it says "Final"; and LIVE shows only while the
 * game is being played. */
describe("the game on the row", () => {
  function gameScene(state) {
    const { s, qb, coach, live } = scene();
    live.teams = {
      [qb.team]: { state, status: state === "final" ? "Final" : "3rd Quarter", opp: "Minnesota Vikings", home: false, score: 17, oppScore: 14, result: provisionalResult({ state, score: 17, oppScore: 14 }) },
    };
    return { s, qb, coach, live };
  }
  const markup = (shown) => renderToStaticMarkup(React.createElement(AllRostersTab, { state: shown, myTeam: team(shown, "team_0") }));

  it("shortens the feed's status for a row", () => {
    expect(shortGameStatus("3rd Quarter")).toBe("Q3");
    expect(shortGameStatus("1st Quarter")).toBe("Q1");
    expect(shortGameStatus("Halftime")).toBe("Half");
    expect(shortGameStatus("Q4 - 2:00")).toBe("Q4 - 2:00");
    expect(shortGameStatus(null)).toBe("");
  });

  it("draws the scoreboard while the game is on, with LIVE", () => {
    const { s, live } = gameScene("in_progress");
    const html = markup(withLiveStats(s, live));
    expect(html).toContain("pp-scorebug");
    expect(html).toContain("MIN <b>14</b>");
    expect(html).toContain("Q3");
    expect(html).toContain("pp-live-pill");
  });

  it("says Final once it is over, and the LIVE pill goes", () => {
    const { s, qb, live } = gameScene("final");
    const shown = withLiveStats(s, live);
    expect(shown.statsEntry.team_0.QB.live).toBe(true); // still the feed's numbers...
    const html = markup(shown);
    expect(html).not.toContain("pp-scorebug");
    expect(html).toContain("Final, W 17-14");
    /* ...but no pill on his row. The coach's team is not in this scene's games. */
    const qbRow = html.split('title="' + qb.name + '"')[1].split("pp-roster-slot\"")[0];
    expect(qbRow).not.toContain("pp-live-pill");
  });

  it("gives a coach nothing while his game is on, and says why", () => {
    const { s, coach, live } = scene();
    live.teams = { [coach.team]: { state: "in_progress", status: "2nd Quarter", opp: "Chicago Bears", score: 21, oppScore: 7, result: provisionalResult({ state: "in_progress", score: 21, oppScore: 7 }) } };
    const shown = withLiveStats(s, live);
    expect(shown.statsEntry.team_0.Coach).toBeUndefined();
    expect(markup(shown)).toContain("Scores when the game ends");
  });
});
