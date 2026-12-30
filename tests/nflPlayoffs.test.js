/* Grab Bag - Playoffs (OQ-55): the deal, the schemes, the 1-for-1 Championship and who
 * goes through. Every league here is played on a made-up pool of the right shape. */

import { describe, expect, it } from "vitest";
import {
  FINAL_SPOTS, PLAYOFF_ROUNDS, createDefaultState, customAfterDivisional, customAfterWildCard, dealRosters,
  finalizeCurrentPeriod, getPlayer, isSeasonOpening, periodLabel, periodTeamIds, pickableUnits, playoffFormatProblem,
  playoffPresets, playoffSchemeProblem, playoffsTable, processSchemes, projectCurrentPeriod, rescoreFinishedWeek,
  rosterPlaces, roundPeriod, schemeDeadlineWords, seasonFinishes, seasonTeamsLocked, seededRng, unitAtSpot, usesPackages,
} from "../src/engine/index.js";
import { NFL_TEAM_ABBR } from "../src/engine/nflTeams.js";
import { schemeMoves } from "../src/recap/moves.js";

const NFL = Object.keys(NFL_TEAM_ABBR).slice(0, 12);
const DEPTH = { Coach: 1, QB: 3, RB: 4, WR: 5, TE: 3 };

function league(n, format) {
  const playerPool = [];
  const depthRanks = {};
  NFL.forEach((team, t) => Object.entries(DEPTH).forEach(([position, deep]) => {
    for (let i = 1; i <= deep; i++) {
      const id = position + i + "_" + t;
      playerPool.push({ id, name: NFL_TEAM_ABBR[team] + " " + position + i, position, team, status: "Active", retired: false });
      if (position !== "Coach") depthRanks[id] = i;
    }
  }));
  const state = createDefaultState();
  return {
    ...state,
    leagueName: "Test",
    playerPool,
    teams: Array.from({ length: n }, (_, i) => ({ id: "t" + i, name: "Team " + i, roster: null })),
    currentPeriod: roundPeriod(1),
    playoffConfig: { ...state.playoffConfig, bracketSize: n, advancement: format, activeTeamIds: [] },
    _meta: { mode: "playoffs", depthRanks, kickoffs: {}, pastPeriods: [], playerWeeks: {} },
  };
}

/* The NFL teams playing a round, as the schedule would say it. */
const withGames = (state) => {
  const { nflTeams } = PLAYOFF_ROUNDS[state.currentPeriod.number - 1];
  const kickoffs = Object.fromEntries(NFL.slice(0, nflTeams).map((t) => [t, { at: "2027-01-16T21:30:00.000Z", opp: "XXX", home: true }]));
  return { ...state, _meta: { ...state._meta, kickoffs, nflWeek: 18 + state.currentPeriod.number } };
};

function deal(state, rng) {
  const s = withGames(state);
  const ids = periodTeamIds(s);
  const out = dealRosters(s, ids, rng);
  if (out.error) return out;
  return {
    ...s,
    currentPeriod: { ...s.currentPeriod, phase: "dealt" },
    playoffConfig: { ...s.playoffConfig, activeTeamIds: ids },
    teams: s.teams.map((t) => ({ ...t, roster: out.rosters[t.id] || null })),
    _meta: { ...s._meta, playoffDeal: out.deal },
  };
}

const playing = (s) => s.teams.filter((t) => t.roster);
const idsOf = (t) => rosterPlaces(t.roster).map((x) => x.id);
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

/* Everybody submits a legal scheme at random. */
function withSchemes(s, rng) {
  const schemes = {};
  playing(s).forEach((t) => {
    const units = pickableUnits(s, t.roster);
    const order = units.map((u) => [rng(), u.id]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    schemes[t.id] = { type: "double", playerId: order[0], stealPlayerId: order[1], 
      secondPlayerId: order.slice(2).find((id) => s.currentPeriod.number === 4 || getPlayer(s, id).position !== getPlayer(s, order[1]).position) };
    expect(playoffSchemeProblem(s, t, schemes[t.id])).toBe(null);
  });
  return { ...s, schemes };
}

function withStats(s, rng) {
  const statsEntry = {};
  playing(s).forEach((t) => {
    const line = () => ({ passYards: 0, passTds: 0, rushYards: Math.floor(rng() * 120), rushTds: rng() < 0.3 ? 1 : 0, recYards: 0, recTds: 0 });
    statsEntry[t.id] = { Coach: { result: rng() < 0.5 ? "Win" : "Loss" }, QB: line(), WR: line(), RB: line(), TE: line(), FLEX: line() };
  });
  return { ...s, statsEntry, currentPeriod: { ...s.currentPeriod, phase: "stats" } };
}

/* What finalize leaves behind, plus the finished round's rosters as hydrate would add them. */
function finish(s) {
  const { state, error } = finalizeCurrentPeriod(s, seededRng(1));
  expect(error).toBeUndefined();
  const past = { type: "playoff", number: s.currentPeriod.number, rosters: Object.fromEntries(playing(s).map((t) => [t.id, t.roster])), statsEntry: s.statsEntry };
  return { ...state, _meta: { ...state._meta, pastPeriods: s._meta.pastPeriods.concat(past) } };
}

function checkDeal(s) {
  const n = playing(s).length;
  const m = PLAYOFF_ROUNDS[s.currentPeriod.number - 1].nflTeams;
  const alive = new Set(NFL.slice(0, m));
  const { packages, spots } = s._meta.playoffDeal;
  expect(packages).toBe(usesPackages(m, n));
  const all = playing(s).flatMap(idsOf);
  expect(all.length).toBe(n * 10);
  expect(new Set(all).size).toBe(all.length);
  const dealt3 = all.some((id) => spots[id] === "WR3");
  const left12 = NFL.slice(0, m).length * 4 - all.filter((id) => ["WR1", "WR2", "RB1", "RB2"].includes(spots[id])).length;
  if (dealt3) expect(left12).toBe(0);
  playing(s).forEach((t) => {
    const P = (id) => getPlayer(s, id);
    const { starters: st, bench } = t.roster;
    expect(idsOf(t).every((id) => alive.has(P(id).team))).toBe(true);
    expect(["Coach", "QB", "WR", "RB", "TE"].map((k) => P(st[k]).position)).toEqual(["Coach", "QB", "WR", "RB", "TE"]);
    expect([P(bench[0]).position, P(bench[3]).position]).toEqual(["QB", "TE"]);
    expect([P(st.FLEX).position, P(bench[1]).position].sort()).toEqual(["RB", "WR"]);
    expect(P(st.QB).team === P(bench[0]).team).toBe(packages);
    expect(P(st.TE).team === P(bench[3]).team).toBe(packages);
    const skill = idsOf(t).filter((id) => ["WR", "RB"].includes(P(id).position));
    const tags = skill.map((id) => spots[id]);
    expect(tags.filter((x) => x === "WR1").length).toBeGreaterThanOrEqual(1);
    expect(tags.filter((x) => x === "RB1").length).toBeGreaterThanOrEqual(1);
    expect(tags.every((x) => /^(WR[123]|RB[12])$/.test(x))).toBe(true);
    const count = {};
    skill.forEach((id) => { count[P(id).team] = (count[P(id).team] || 0) + 1; });
    const v = Object.values(count);
    if (m >= 5) expect(Math.max(...v)).toBe(1);
    if (m === 4) expect(Math.max(...v) <= 2 && v.filter((k) => k > 1).length <= 1).toBe(true);
    if (m === 2) {
      expect(Math.max(...v)).toBe(3);
      expect(pickableUnits(s, t.roster).map((u) => u.spot).sort()).toEqual([...FINAL_SPOTS].sort());
      expect(P(skill.find((id) => spots[id] === "WR1")).team).not.toBe(P(skill.find((id) => spots[id] === "RB1")).team);
    }
  });
}

function checkSchemes(before, after) {
  const has = (s) => new Map(playing(s).flatMap((t) => idsOf(t).map((id) => [id, t.id])));
  const was = has(before);
  const now = has(after);
  /* A straight trade: the same players, and nobody from free agency. */
  expect([...now.keys()].sort()).toEqual([...was.keys()].sort());
  const { packages } = before._meta.playoffDeal;
  const steals = schemeMoves(before, after).filter((m) => m.type === "steal");
  /* Every steal gets somebody (Scott: "it needs to be 0"). */
  expect(steals.length).toBe(playing(before).length);
  expect(steals.some((m) => m.skipped || m.gotId === m.playerId)).toBe(false);
  const final = before.currentPeriod.number === 4;
  if (!final) {
    const robbed = steals.filter((m) => !m.swap).map((m) => m.fromTeamId);
    expect(new Set(robbed).size).toBe(robbed.length);
  }
  playing(before).forEach((t) => {
    const { playerId: block } = before.schemes[t.id];
    if (!(final && steals.some((m) => m.same))) expect(now.get(block)).toBe(t.id);
    const t2 = after.teams.find((x) => x.id === t.id);
    expect(getPlayer(after, t2.roster.starters.QB).position).toBe("QB");
    ["QB", "TE"].forEach((pos) => {
      const mates = idsOf(t2).filter((id) => getPlayer(after, id).position === pos);
      expect(mates.length).toBe(2);
      if (packages) expect(getPlayer(after, mates[0]).team).toBe(getPlayer(after, mates[1]).team);
    });
  });
  steals.forEach((m) => {
    expect(now.get(m.gotId)).toBe(m.teamId);
    expect(now.get(m.playerId)).toBe(m.swap ? m.toTeamId : m.fromTeamId);
    expect(getPlayer(after, m.gotId).position).toBe(getPlayer(after, m.playerId).position);
  });
  if (final) {
    expect(steals.length).toBe(2);
    playing(after).forEach((t) => expect(pickableUnits(after, t.roster).map((u) => u.spot).sort()).toEqual([...FINAL_SPOTS].sort()));
  }
}

const everyFormat = [];
for (let n = 5; n <= 12; n++) {
  customAfterWildCard(n).forEach((a) => customAfterDivisional(a).forEach((b) => everyFormat.push([n, a, b, 2, 1])));
}

describe("the formats", () => {
  it("offers only formats that can be played, for every league size", () => {
    for (let n = 5; n <= 12; n++) {
      const presets = playoffPresets(n);
      expect(presets[0]).toEqual([n, Math.min(8, n), 4, 2, 1]);
      presets.concat(everyFormat.filter((f) => f[0] === n)).forEach((f) => expect(playoffFormatProblem(f)).toBe(null));
    }
    expect(playoffPresets(12)).toEqual([[12, 8, 4, 2, 1], [12, 6, 4, 2, 1], [12, 6, 3, 2, 1]]);
    expect(playoffPresets(5)).toEqual([[5, 5, 4, 2, 1], [5, 5, 3, 2, 1], [5, 4, 3, 2, 1]]);
  });

  it("refuses the ones football cannot supply", () => {
    [[4, 4, 4, 2, 1], [13, 8, 4, 2, 1], [12, 10, 4, 2, 1], [12, 8, 5, 2, 1], [12, 8, 2, 2, 1], [8, 4, 6, 2, 1], [8, 6, 4, 3, 1], null]
      .forEach((f) => expect(playoffFormatProblem(f)).toBeTruthy());
  });
});

describe("a whole league, every format", () => {
  it("deals, schemes, scores and cuts by the rules to one champion", () => {
    everyFormat.forEach((format, k) => {
      for (let seed = 0; seed < 4; seed++) {
        const rng = seededRng(k * 100 + seed);
        let s = league(format[0], format);
        expect(isSeasonOpening(s)).toBe(true);
        for (const { number, name } of PLAYOFF_ROUNDS) {
          expect(periodLabel(s.currentPeriod)).toBe(name);
          s = deal(s, rng);
          expect(s.error).toBeUndefined();
          expect(playing(s).length).toBe(format[number - 1]);
          checkDeal(s);
          const picked = withSchemes(s, rng);
          const after = processSchemes(picked, rng);
          checkSchemes(picked, after);
          const board = projectCurrentPeriod(withStats(after, seededRng(k + seed + number))).rows;
          s = finish(withStats(after, seededRng(k + seed + number)));
          const saved = s.weeklyResults.filter((r) => r.period.number === number);
          expect(saved.map((r) => r.teamId)).toEqual(board.map((r) => r.teamId));
          if (number < 4) expect(s.playoffConfig.activeTeamIds).toEqual(board.slice(0, format[number]).map((r) => r.teamId));
          expect(seasonTeamsLocked(s)).toBe(true);
        }
        expect(s.playoffConfig.completed).toBe(true);
        const { rows } = playoffsTable(s);
        expect(rows.map((r) => r.place)).toEqual(rows.map((_, i) => i + 1));
        expect(rows[0].champion && rows[0].teamId === s.playoffConfig.champion).toBe(true);
        expect(seasonFinishes(s).rows.map((r) => r.place)).toEqual(rows.map((r) => r.place));
      }
    });
  });

  it("plays the same format cut to the teams that turned up", () => {
    const rng = seededRng(5);
    let s = league(7, [12, 8, 4, 2, 1]);
    const sizes = [];
    for (let i = 0; i < 4; i++) {
      s = deal(s, rng);
      sizes.push(playing(s).length);
      s = finish(withStats(s, rng));
    }
    expect(sizes).toEqual([7, 7, 4, 2]);
  });
});

describe("the deal and the injured", () => {
  it("moves the next healthy man up, and he counts as that number", () => {
    const s = league(12, [12, 8, 4, 2, 1]);
    s.playerPool.find((p) => p.id === "WR1_0").status = "OUT";
    s.playerPool.find((p) => p.id === "RB1_1").status = "IR";
    const d = deal(s, seededRng(2));
    checkDeal(d);
    const { spots } = d._meta.playoffDeal;
    expect(spots.WR2_0).toBe("WR1");
    expect(spots.RB2_1).toBe("RB1");
    expect(spots.WR1_0).toBeUndefined();
  });

  it("starts the backup when the starter is hurt, and fills with the hurt man only when it must", () => {
    const s = league(12, [12, 8, 4, 2, 1]);
    ["QB1_0", "QB1_1", "QB3_1"].forEach((id) => { s.playerPool.find((p) => p.id === id).status = "OUT"; });
    const d = deal(s, seededRng(3));
    const holder = (id) => playing(d).find((t) => idsOf(t).includes(id));
    expect(holder("QB2_0").roster.starters.QB).toBe("QB2_0");
    expect(holder("QB2_0").roster.bench[0]).toBe("QB3_0");
    expect(holder("QB2_1").roster.starters.QB).toBe("QB2_1");
    expect(holder("QB2_1").roster.bench[0]).toBe("QB1_1");
  });

  it("waits rather than deal from a schedule with teams missing", () => {
    const s = withGames(league(8, [8, 8, 4, 2, 1]));
    delete s._meta.kickoffs[NFL[3]];
    expect(dealRosters(s, periodTeamIds(s), seededRng(1)).error).toMatch(/11 of the 12 teams/);
  });
});

describe("the Championship, 1 for 1", () => {
  const final = () => {
    let s = league(5, [5, 5, 4, 2, 1]);
    const rng = seededRng(9);
    for (let i = 0; i < 3; i++) s = finish(withStats(deal(s, rng), rng));
    return deal(s, rng);
  };
  const at = (s, t, spot) => unitAtSpot(s, s.teams.find((x) => x.id === t.id).roster, spot).id;
  const play = (s, picks) => {
    const [a, b] = playing(s);
    const scheme = (t, [block, first, second]) => ({
      type: "double", playerId: block && at(s, t, block), stealPlayerId: first && at(s, t, first), secondPlayerId: second && at(s, t, second),
    });
    const schemes = { [a.id]: scheme(a, picks[0]), [b.id]: scheme(b, picks[1]) };
    return { a, b, after: processSchemes({ ...s, schemes }, seededRng(1)) };
  };

  it("trades your WR1 for theirs", () => {
    const s = final();
    const { a, b, after } = play(s, [["QB", "WR1", "TE"], ["RB1", "RB2", "WR3"]]);
    expect([at(after, a, "WR1"), at(after, b, "WR1")]).toEqual([at(s, b, "WR1"), at(s, a, "WR1")]);
    expect([at(after, a, "RB2"), at(after, b, "RB2")]).toEqual([at(s, b, "RB2"), at(s, a, "RB2")]);
    expect(at(after, a, "TE")).toBe(at(s, a, "TE"));
  });

  it("falls back to the second choice only when the first was blocked", () => {
    const s = final();
    const { a, b, after } = play(s, [["QB", "WR1", "TE"], ["WR1", "RB2", "WR3"]]);
    expect(at(after, a, "WR1")).toBe(at(s, a, "WR1"));
    expect(at(after, a, "TE")).toBe(at(s, b, "TE"));
    expect(after.activityLog.at(-2).text + after.activityLog.at(-1).text).toMatch(/wanted the WR1, but it was blocked/);
  });

  it("trades once when both want the same spot", () => {
    const s = final();
    const { a, b, after } = play(s, [["QB", "WR1", "TE"], ["RB1", "WR1", "WR3"]]);
    expect([at(after, a, "WR1"), at(after, b, "WR1")]).toEqual([at(s, b, "WR1"), at(s, a, "WR1")]);
    expect(after.activityLog.at(-1).text).toMatch(/Both teams went for the same spot/);
  });

  it("never loses a steal, whatever the two of them pick", () => {
    const s = final();
    const all = FINAL_SPOTS.flatMap((x) => FINAL_SPOTS.flatMap((y) => FINAL_SPOTS.filter((z) => x !== y && y !== z && x !== z).map((z) => [x, y, z])));
    const rng = seededRng(4);
    for (let i = 0; i < 300; i++) {
      const picks = [pick(all, rng), pick(all, rng)];
      const { after } = play(s, picks);
      const steals = after._meta.schemeMoves.filter((m) => m.type === "steal");
      expect(steals.length).toBe(2);
      steals.forEach((m) => expect(m.gotId).not.toBe(m.playerId));
    }
  });

  it("asks for three different spots", () => {
    const s = final();
    const [a] = playing(s);
    const u = (spot) => at(s, a, spot);
    const ask = (playerId, stealPlayerId, secondPlayerId) => playoffSchemeProblem(s, a, { playerId, stealPlayerId, secondPlayerId });
    expect(ask(u("QB"), u("WR1"), u("TE"))).toBe(null);
    expect(ask(u("QB"), u("WR1"), null)).toMatch(/second choice/);
    expect(ask(u("QB"), u("WR1"), u("WR1"))).toMatch(/three different/);
    expect(ask(u("QB"), u("QB"), u("WR1"))).toMatch(/giving up/);
  });
});

describe("picks", () => {
  it("never the coach, never somebody else's player, never both halves of one package", () => {
    const s = deal(league(12, [12, 8, 4, 2, 1]), seededRng(8));
    const [a, b] = playing(s);
    const ask = (playerId, stealPlayerId) => playoffSchemeProblem(s, a, { playerId, stealPlayerId });
    expect(ask(a.roster.starters.Coach, null)).toMatch(/never your coach/);
    expect(ask(b.roster.starters.WR, null)).toMatch(/your own roster/);
    expect(ask(a.roster.starters.QB, a.roster.bench[0])).toMatch(/giving up/);
    expect(ask(null, null)).toBeTruthy();
    expect(ask(a.roster.starters.WR, null)).toBe(null);
    expect(pickableUnits(s, a.roster).length).toBe(7);
  });

  it("asks for a second choice at another position, so that a steal can always happen", () => {
    const s = deal(league(8, [8, 8, 4, 2, 1]), seededRng(8));
    const [a] = playing(s);
    const u = (spot) => unitAtSpot(s, a.roster, spot).id;
    const ask = (stealPlayerId, secondPlayerId) => playoffSchemeProblem(s, a, { playerId: u("QB"), stealPlayerId, secondPlayerId });
    expect(ask(u("WR1"), u("TE"))).toBe(null);
    expect(ask(u("WR1"), null)).toMatch(/second choice/);
    expect(ask(u("WR1"), u("WR2"))).toMatch(/different position/);
    expect(playoffSchemeProblem(s, a, { playerId: u("QB") })).toBe(null);
  });

  it("goes to the second choice when every other team blocked the first", () => {
    const s = deal(league(8, [8, 8, 4, 2, 1]), seededRng(8));
    const schemes = Object.fromEntries(playing(s).map((t, i) => [t.id, i ? { type: "double", playerId: t.roster.starters.TE }
      : { type: "double", stealPlayerId: t.roster.starters.TE, secondPlayerId: t.roster.starters.QB }]));
    const after = processSchemes({ ...s, schemes }, seededRng(1));
    const steal = after._meta.schemeMoves.find((m) => m.type === "steal");
    expect(steal).toMatchObject({ position: "QB", second: true, missed: "TE" });
    expect(after.teams[0].roster.starters.QB).toBe(steal.gotId);
    expect(after.activityLog.at(-1).text).toMatch(/could not get a TE. On the second choice, .* stole /);
  });

  it("swaps the teams left over when a position runs short, and robs nobody to do it", () => {
    const s = deal(league(8, [8, 8, 4, 2, 1]), seededRng(8));
    const schemes = Object.fromEntries(playing(s).map((t) => [t.id, { type: "double", playerId: t.roster.starters.QB,
      stealPlayerId: t.roster.starters.TE, secondPlayerId: t.roster.starters.WR }]));
    const picked = { ...s, schemes };
    const after = processSchemes(picked, seededRng(1));
    checkSchemes(picked, after);
    const steals = after._meta.schemeMoves.filter((m) => m.type === "steal");
    expect(steals.every((m) => m.swap && m.position === "TE" && !m.second)).toBe(true);
    expect(after.activityLog.filter((e) => /in a swap/.test(e.text)).length).toBe(8);
    expect(after.activityLog.some((e) => / stole /.test(e.text))).toBe(false);
  });

  /* The server never takes a steal without a second choice, so this is for bad data only. */
  it("a steal with nobody left and no second choice says so and changes nothing", () => {
    const s = deal(league(8, [8, 8, 4, 2, 1]), seededRng(8));
    const schemes = Object.fromEntries(playing(s).map((t, i) => [t.id, { type: "double", [i ? "playerId" : "stealPlayerId"]: t.roster.starters.TE }]));
    const after = processSchemes({ ...s, schemes }, seededRng(1));
    expect(after.teams).toEqual(s.teams);
    expect(after.activityLog.some((e) => e.type === "steal-failed" && /nobody left to take/.test(e.text))).toBe(true);
  });
});

describe("the cut", () => {
  const line = (rushYards, rushTds = 0) => ({ passYards: 0, passTds: 0, rushYards, rushTds, recYards: 0, recTds: 0 });
  const entry = (s, by) => ({ ...s, currentPeriod: { ...s.currentPeriod, phase: "stats" }, statsEntry: Object.fromEntries(playing(s).map((t) => [t.id, by[t.id] || {}])) });

  it("carries a round with no cut into the next", () => {
    const rng = seededRng(3);
    let s = deal(league(5, [5, 5, 4, 2, 1]), rng);
    s = finish(entry(s, { t0: { RB: line(500) }, t1: { RB: line(40) }, t2: { RB: line(30) }, t3: { RB: line(20) }, t4: { RB: line(10) } }));
    expect(s.playoffConfig.activeTeamIds.length).toBe(5);
    s = entry(deal(s, rng), { t0: { RB: line(0) }, t1: { RB: line(10) }, t2: { RB: line(10) }, t3: { RB: line(10) }, t4: { RB: line(20) } });
    const { rows } = projectCurrentPeriod(s);
    expect(rows.map((r) => r.total)).toEqual([50, 5, 4, 3, 3]);
    s = finish(s);
    expect(s.playoffConfig.activeTeamIds[0]).toBe("t0");
    /* The Divisional round cut somebody, so the Conference round starts from nothing. */
    s = entry(deal(s, rng), { t1: { RB: line(10) } });
    expect(projectCurrentPeriod(s).rows[0]).toMatchObject({ teamId: "t1", total: 1 });
  });

  it("breaks ties by coach, touchdowns, yards, best player, then the bench", () => {
    const base = deal(league(5, [5, 5, 4, 2, 1]), seededRng(3));
    const first = (s) => projectCurrentPeriod(s).rows[0].teamId;
    /* 2 points each: a coach's win outranks 20 yards. */
    expect(first(entry(base, { t0: { RB: line(20) }, t3: { Coach: { result: "Win" } } }))).toBe("t3");
    expect(first(entry(base, { t0: { RB: line(60) }, t3: { RB: line(0, 1) } }))).toBe("t3");
    expect(first(entry(base, { t0: { RB: line(40), FLEX: line(20) }, t3: { RB: line(50), FLEX: line(10) } }))).toBe("t3");
    const tied = entry(base, { t0: { RB: line(50) }, t3: { RB: line(50) } });
    expect(first(tied)).toBe("t0");
    const bench = tied.teams[3].roster.bench[1];
    expect(first({ ...tied, _meta: { ...tied._meta, playerWeeks: { [bench]: { 19: line(70) } } } })).toBe("t3");
  });

  it("a stat correction can change who is through, until the next deal", () => {
    const rng = seededRng(6);
    let s = deal(league(6, [6, 4, 3, 2, 1]), rng);
    const stats = { t0: { RB: line(60) }, t1: { RB: line(50) }, t2: { RB: line(40) }, t3: { RB: line(30) }, t4: { RB: line(20) }, t5: { RB: line(10) } };
    const played = entry(s, stats);
    s = finish(played);
    const rosters = s._meta.pastPeriods[0].rosters;
    const period = { type: "playoff", number: 1 };
    const newStats = { ...played.statsEntry, t4: { RB: line(35) } };
    const out = rescoreFinishedWeek({ state: s, period, rosters, oldStats: played.statsEntry, newStats });
    expect(out.moves).toEqual([{ round: 2, name: "Divisional", in: ["t4"], out: ["t3"] }]);
    expect(out.state.playoffConfig.activeTeamIds).toEqual(["t0", "t1", "t2", "t4"]);
    expect(rescoreFinishedWeek({ state: s, period, rosters, oldStats: newStats, newStats }).error).toMatch(/could|cannot/);
    const dealt = deal(s, rng);
    const late = rescoreFinishedWeek({ state: dealt, period, rosters, oldStats: played.statsEntry, newStats });
    expect(late.moves).toEqual([]);
    expect(late.state.playoffConfig.activeTeamIds).toEqual(["t0", "t1", "t2", "t3"]);
  });
});

describe("the clock's words", () => {
  it("says Saturday morning for schemes", () => {
    expect(schemeDeadlineWords(league(8, [8, 8, 4, 2, 1]))).toMatch(/^Saturday 3am/);
  });
});
