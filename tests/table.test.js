/**
 * Table mode (issue #75, OQ-30) - the engine half.
 *
 * A table is a league whose players choose, hand by hand, whether to be dealt in. The
 * engine learns that from `state._meta` (see src/engine/table.js), so the thing to pin
 * hardest is the boundary: a state that does not say it is a table is a season, and a
 * season answers every question exactly as it did before table mode existed.
 */

import { describe, it, expect } from "vitest";
import {
  SEAT,
  dealRosters,
  finalizeCurrentPeriod,
  handHistory,
  isTable,
  periodTeamIds,
  periodTeams,
  playoffsDueToStart,
  seatsFree,
  seatsTaken,
  seededRng,
  tableDealProblem,
  tableRecord,
  TABLE_FILL,
  autoSeatIds,
  lobbyLine,
  nextHandTeamIds,
  memberIds,
  spotsOpen,
} from "../src/engine/index.js";
import { decomposeLeague } from "../src/storage/decompose.js";
import { baseState, fillStats } from "./helpers/fixtures.js";

/** A table of `n` players, seats as given (default: everybody seated). */
function tableState(n, { seats = 8, seat = {}, seatedTeamIds, fill, lobby = {} } = {}) {
  const s = baseState(n);
  const seatMap = {};
  s.teams.forEach((t) => { seatMap[t.id] = seat[t.id] || SEAT.SEATED; });
  s._meta = { mode: "table", tableSeats: seats, seats: seatMap, lobby };
  if (fill) s._meta.tableFill = fill;
  /* A snapshot only means anything once the hand is dealt - see handTeamIds. */
  if (seatedTeamIds) {
    s._meta.seatedTeamIds = seatedTeamIds;
    s.currentPeriod.phase = "dealt";
  }
  return s;
}

/** Deal whoever is in the hand, as the server's applyDeal does. */
function dealHand(s, seed = 11) {
  const ids = periodTeamIds(s);
  const res = dealRosters(s, ids, seededRng(seed));
  if (res.error) throw new Error(res.error);
  Object.entries(res.rosters).forEach(([id, roster]) => {
    s.teams.find((t) => t.id === id).roster = roster;
  });
  s.currentPeriod.phase = "dealt";
  return s;
}

describe("a season is untouched by table mode", () => {
  it("is not a table without _meta, or with mode season", () => {
    const s = baseState(4);
    expect(isTable(s)).toBe(false);
    s._meta = { mode: "season" };
    expect(isTable(s)).toBe(false);
  });

  it("still plays every team, whatever seat data happens to be lying around", () => {
    const s = baseState(4);
    s._meta = { mode: "season", seats: { team_0: SEAT.LEFT }, seatedTeamIds: ["team_1"] };
    expect(periodTeamIds(s)).toEqual(s.teams.map((t) => t.id));
  });
});

describe("who is in the hand", () => {
  it("is the seated players, not everybody at the table", () => {
    const s = tableState(5, { seat: { team_1: SEAT.SITTING_OUT, team_3: SEAT.LEFT } });
    expect(periodTeamIds(s)).toEqual(["team_0", "team_2", "team_4"]);
    expect(periodTeams(s).map((t) => t.id)).toEqual(["team_0", "team_2", "team_4"]);
  });

  it("is the snapshot once dealt, even if a seat changed since", () => {
    /* The door closes at the deal. hydrate hands the engine the deal's snapshot, so a
     * player who sits out mid-hand still plays out the cards they were dealt. */
    const s = tableState(4, { seatedTeamIds: ["team_0", "team_1", "team_2"] });
    s._meta.seats.team_1 = SEAT.SITTING_OUT;
    expect(periodTeamIds(s)).toEqual(["team_0", "team_1", "team_2"]);
  });

  it("deals only the seated players, and leaves the rest with no cards", () => {
    const s = dealHand(tableState(4, { seat: { team_2: SEAT.SITTING_OUT } }));
    expect(s.teams.find((t) => t.id === "team_2").roster).toBeNull();
    ["team_0", "team_1", "team_3"].forEach((id) => {
      expect(s.teams.find((t) => t.id === id).roster).not.toBeNull();
    });
  });
});

describe("seats", () => {
  /* OQ-39 (Scott, 2026-11-12): the 12 counts the hand. It used to count sitting out as a
   * taken seat - a table of 12 with two sitting out dealt ten and let nobody in. */
  it("counts only the seated against the hand - sitting out and leaving both free a seat", () => {
    const s = tableState(4, { seats: 5, seat: { team_1: SEAT.SITTING_OUT, team_2: SEAT.LEFT } });
    expect(seatsTaken(s)).toBe(2);
    expect(seatsFree(s)).toBe(3);
  });

  /* Scott, 2026-12-16: the size counts MEMBERS. Sitting out keeps your spot, so it still
   * counts; leaving (or being removed, which is seat "left") opens one. */
  it("counts members against the league size - sitting out keeps a spot, leaving opens one", () => {
    const s = tableState(4, { seats: 4, seat: { team_1: SEAT.SITTING_OUT, team_2: SEAT.LEFT } });
    expect(memberIds(s)).toEqual(["team_0", "team_1", "team_3"]);
    expect(spotsOpen(s)).toBe(1);
    s._meta.seats.team_2 = SEAT.SITTING_OUT;
    expect(spotsOpen(s)).toBe(0);
    expect(spotsOpen(baseState(3))).toBe(0); // a season is not asked
  });

  it("refuses a hand bigger than the table deals", () => {
    expect(tableDealProblem(tableState(4, { seats: 3 }))).toMatch(/at most 3/);
    expect(tableDealProblem(tableState(3, { seats: 3 }))).toBeNull();
  });

  it("refuses a hand of fewer than two", () => {
    expect(tableDealProblem(tableState(1))).toMatch(/at least 2/);
    expect(tableDealProblem(tableState(3, { seat: { team_0: SEAT.LEFT, team_1: SEAT.SITTING_OUT } }))).toMatch(/only 1/);
    expect(tableDealProblem(tableState(2))).toBeNull();
    expect(tableDealProblem(baseState(1))).toBeNull(); // a season is not asked
  });
});

describe("a finished hand", () => {
  it("ranks only the players in it, on a ladder sized to them", () => {
    const s = dealHand(tableState(5, { seat: { team_4: SEAT.SITTING_OUT } }));
    fillStats(s, periodTeamIds(s), 3);
    s.currentPeriod.phase = "schemes-processed";
    const { state: next } = finalizeCurrentPeriod(s, seededRng(9));
    const results = next.weeklyResults.filter((r) => r.period.number === 1);
    expect(results.map((r) => r.teamId).sort()).toEqual(["team_0", "team_1", "team_2", "team_3"]);
    // Four in the hand: 4 for the winner down to 1.
    expect(results.map((r) => r.standingsPoints).sort()).toEqual([1, 2, 3, 4]);
  });

  it("never starts playoffs at a table", () => {
    const s = tableState(4);
    s.playoffConfig.startNflWeek = 1;
    expect(playoffsDueToStart(s, 5)).toBe(false);
  });
});

describe("the table's record", () => {
  const result = (teamId, number, rank) => ({
    teamId, rank, period: { type: "week", number, phase: "finalized" },
  });

  it("is hands played, won and lost - and a shared first is a win for both", () => {
    const s = tableState(3);
    s.weeklyResults = [
      result("team_0", 1, 1), result("team_1", 1, 2), result("team_2", 1, 3),
      result("team_0", 2, 1), result("team_1", 2, 1), // a dead tie for first
      result("team_2", 3, 1), result("team_1", 3, 2),
    ];
    const rec = Object.fromEntries(tableRecord(s).map((r) => [r.teamId, r]));
    expect(rec.team_0).toMatchObject({ played: 2, won: 2, lost: 0 });
    expect(rec.team_1).toMatchObject({ played: 3, won: 1, lost: 2 });
    expect(rec.team_2).toMatchObject({ played: 2, won: 1, lost: 1 });
    expect(tableRecord(s).map((r) => r.teamId)).toEqual(["team_0", "team_2", "team_1"]);
  });

  it("keeps a player who has left, record and all", () => {
    const s = tableState(2, { seat: { team_1: SEAT.LEFT } });
    s.weeklyResults = [result("team_0", 1, 2), result("team_1", 1, 1)];
    const gone = tableRecord(s).find((r) => r.teamId === "team_1");
    expect(gone).toMatchObject({ seat: SEAT.LEFT, won: 1 });
  });

  it("lists every hand newest first, winner on top", () => {
    const s = tableState(2);
    s.weeklyResults = [result("team_0", 1, 2), result("team_1", 1, 1), result("team_0", 2, 1)];
    const h = handHistory(s);
    expect(h.map((x) => x.label)).toEqual(["Week 2", "Week 1"]);
    expect(h[1].results[0].teamId).toBe("team_1");
  });

  /* 2026-12-01: a table's weeks are named by the NFL week they played, so a table that
   * started in NFL week 12 reads "Week 13" for its second week rather than "Week 2". */
  it("names each finished week by the NFL week it played", () => {
    const s = tableState(2);
    s.weeklyResults = [result("team_0", 1, 1), result("team_0", 2, 1)];
    s._meta = { ...s._meta, pastPeriods: [{ type: "week", number: 1, nflWeek: 12 }, { type: "week", number: 2, nflWeek: 13 }] };
    expect(handHistory(s).map((x) => x.label)).toEqual(["Week 13", "Week 12"]);
  });
});

describe("what is written for a hand", () => {
  it("records the seated players as the hand's participants", () => {
    const s = tableState(4, { seat: { team_3: SEAT.SITTING_OUT } });
    const rows = decomposeLeague(s, { leagueKey: "t", year: 2026 });
    const teamUuid = new Map(rows.teams.map((t) => [t.legacy_id, t.id]));
    expect(rows.periods[0].participant_team_ids).toEqual(
      ["team_0", "team_1", "team_2"].map((id) => teamUuid.get(id))
    );
  });

  it("drops a participant whose team is no longer in the league", () => {
    const s = tableState(3, { seatedTeamIds: ["team_0", "team_1", "team_gone"] });
    const rows = decomposeLeague(s, { leagueKey: "t", year: 2026 });
    expect(rows.periods[0].participant_team_ids).toHaveLength(2);
  });
});

describe("what a table says, and what a season still says", async () => {
  const { nextStep } = await import("../src/components/guidance.js");
  const { periodTitle, periodWord } = await import("../src/engine/index.js");

  it("calls the period a week at a table too, named by its NFL week when known", () => {
    const t = tableState(3);
    expect(periodTitle(t)).toBe("Week 1");
    expect(periodWord(t)).toBe("week");
    t._meta = { ...t._meta, nflWeek: 14 };
    expect(periodTitle(t)).toBe("Week 14");
    const s = baseState(3);
    expect(periodTitle(s)).toBe("Week 1");
    expect(periodWord(s)).toBe("week");
    s.currentPeriod = { type: "playoff", number: 2, phase: "dealt" };
    expect(periodTitle(s)).toBe("Playoff Round 2");
  });

  it("tells the commissioner the week is dealt for him, or to find a second player first", () => {
    expect(nextStep(tableState(3), "commissioner", null).headline).toBe("Week 1 is dealt for you.");
    expect(nextStep(tableState(1), "commissioner", null).headline).toBe("Get a second player in.");
  });

  it("tells a player who is sitting out, or was not dealt in, where they stand", () => {
    const out = tableState(3, { seat: { team_2: SEAT.SITTING_OUT } });
    expect(nextStep(out, "manager", out.teams[2]).headline).toBe("You are sitting out Week 1.");
    const dealt = dealHand(tableState(3, { seat: { team_2: SEAT.SITTING_OUT } }));
    expect(nextStep(dealt, "manager", dealt.teams[2]).headline).toBe("You are not in Week 1.");
    /* No poker words since 2026-12-16 (Scott): the commissioner, never the dealer. */
    expect(nextStep(dealt, "manager", dealt.teams[0]).detail).not.toMatch(/dealer/i);
  });

  it("leaves a season's guidance a season's", () => {
    const s = baseState(3);
    expect(nextStep(s, "commissioner", null).headline).toBe("Week 1 is dealt for you.");
    expect(nextStep(s, "commissioner", null).detail).toMatch(/Commissioner -> Invite/);
  });
});

/* OQ-39 (Scott, 2026-11-12) gave the Weekly game a line; Scott took it away on 2026-12-16.
 * What is left of it - anybody a league still has waiting - is what these pin. Originally:
 * whoever is not in the next hand waits in it, in a
 * line, and the table's setting decides who moves from the line into an open seat. */
describe("the lobby", () => {
  const W = SEAT.WAITING;
  /* team_0 and team_1 seated; team_2..team_4 waiting, in line 3rd, 1st, 2nd. */
  const lobbyTable = (opts = {}) => tableState(5, {
    seats: 4,
    seat: { team_2: W, team_3: W, team_4: W },
    ...opts,
    lobby: { team_2: { order: 3 }, team_3: { order: 1 }, team_4: { order: 2 }, ...(opts.lobby || {}) },
  });

  it("keeps a line, front first", () => {
    expect(lobbyLine(lobbyTable())).toEqual(["team_3", "team_4", "team_2"]);
  });

  it("puts anybody with no place recorded at the back, in league order", () => {
    const s = lobbyTable({ lobby: { team_2: {}, team_4: {} } });
    expect(lobbyLine(s)).toEqual(["team_3", "team_2", "team_4"]);
  });

  it("first come, first seated by default: fills the open seats from the front", () => {
    const s = lobbyTable();
    expect(autoSeatIds(s)).toEqual(["team_3", "team_4"]);
    // ...and the hand the deal will deal is them plus the seated, in league order.
    expect(periodTeamIds(s)).toEqual(["team_0", "team_1", "team_3", "team_4"]);
  });

  /* Scott, 2026-12-16: there is no line any more, and no choice of how one fills. What is
   * left of it is dealt in front first, whatever the old setting and flags say - nobody
   * can see or change them now, so they must not keep anybody out. */
  it("ignores the old fill choice, Hold Back and I'm In - front first, always", () => {
    [TABLE_FILL.DEALER, TABLE_FILL.PLAYER, TABLE_FILL.LINE].forEach((fill) => {
      const s = lobbyTable({ fill, lobby: { team_3: { order: 1, hold: true } } });
      expect(autoSeatIds(s)).toEqual(["team_3", "team_4"]);
    });
  });

  it("never fills past the table's hand size", () => {
    const full = lobbyTable({ seats: 2 });
    expect(autoSeatIds(full)).toEqual([]);
    expect(tableDealProblem(full)).toBeNull();
  });

  it("does not count a sitting-out player as waiting", () => {
    const s = lobbyTable({ seat: { team_2: W, team_3: SEAT.SITTING_OUT, team_4: W } });
    expect(lobbyLine(s)).toEqual(["team_4", "team_2"]);
  });

  it("once dealt, the hand is the snapshot - the line fills the NEXT hand", () => {
    const s = lobbyTable({ seatedTeamIds: ["team_0", "team_1"] });
    expect(periodTeamIds(s)).toEqual(["team_0", "team_1"]);
    expect(nextHandTeamIds(s)).toEqual(["team_0", "team_1", "team_3", "team_4"]);
  });

  it("deals a fresh roster to whoever the line filled in", () => {
    const s = dealHand(lobbyTable());
    expect(s.teams.find((t) => t.id === "team_3").roster).not.toBeNull();
    expect(s.teams.find((t) => t.id === "team_2").roster).toBeNull();
  });

  it("leaves a season alone, whatever lobby data is lying around", () => {
    const s = baseState(3);
    s._meta = { mode: "season", lobby: { team_0: { order: 1 } }, seats: { team_0: W } };
    expect(autoSeatIds(s)).toEqual([]);
    expect(periodTeamIds(s)).toEqual(["team_0", "team_1", "team_2"]);
  });
});

describe("the record keeps who has gone", () => {
  it("marks a removed player, and the last hand they played", () => {
    let s = tableState(3);
    s = dealHand(s);
    fillStats(s, periodTeamIds(s), 3);
    s = finalizeCurrentPeriod(s).state;
    s._meta.seats.team_2 = SEAT.LEFT;
    s._meta.lobby = { team_2: { removed: true } };
    const row = tableRecord(s).find((r) => r.teamId === "team_2");
    expect(row).toMatchObject({ seat: SEAT.LEFT, removed: true, played: 1, lastHand: 1 });
  });
});
