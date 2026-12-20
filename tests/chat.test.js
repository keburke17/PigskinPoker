/**
 * League chat's pure half (OQ-49, Scott 2026-12-17): the word filter, the moves, and the
 * game moments and revenge worked out from the league. The server's half is
 * tests/chatDb.test.js, against the local stack.
 */

import { describe, expect, it } from "vitest";
import { createDefaultState, dealRosters, emptyCumulative, seededRng } from "../src/engine/index.js";
import { BLOCKED_MESSAGE, cleanChatText, hasBlockedWord } from "../src/chat/filter.js";
import { PLAYBOOK, REVENGE, isMoveId, moveText } from "../src/chat/moves.js";
import { GAME_LENGTH_MS, chatMoments, playerHistory, playerSeason, revengeOptions } from "../src/chat/moments.js";
import { abbrFor } from "../src/engine/nflTeams.js";

describe("the word filter", () => {
  /* Scott: "the game isnt going to block someone from saying 'i hate you' right?" It is a
   * word list, not a reader - ordinary trash talk and swearing go through. */
  it("lets ordinary trash talk and swearing through", () => {
    for (const ok of [
      "I hate you", "I hate this league", "you suck", "damn it, what a week",
      "this is bullshit", "chink in the armor", "Niger State", "Pakistan", "spicy wings",
      "Josh Allen 31.4", "49ers", "the Redskins in 1987", "Scunthorpe", "a fagottist plays bassoon",
      "Dyker Heights", "spice", "hymn",
    ]) expect(hasBlockedWord(ok), ok).toBe(false);
  });

  it("stops slurs, and the usual ways of dodging a word list", () => {
    const enc = (s) => Buffer.from(s, "base64").toString("utf8");
    /* Spelled encoded here too, so the test file is not a wall of slurs. */
    const [n, f, r] = [enc("bmlnZ2Vy"), enc("ZmFn"), enc("cmV0YXJk")];
    for (const bad of [
      n, n.toUpperCase(), n + "s", "you " + n, "n1gg3r", n.replace("i", "iii"),
      f, f.split("").join(" "), f.split("").join("."), r + "ed", "what a " + r,
    ]) expect(hasBlockedWord(bad), bad).toBe(true);
  });

  it("never tells the sender what IS allowed (Scott: do not promote swearing)", () => {
    expect(BLOCKED_MESSAGE).toBe("Not sent. Slurs and hate speech aren't allowed here.");
    expect(BLOCKED_MESSAGE.toLowerCase()).not.toMatch(/swear|curse|fine/);
  });

  it("checks length and blank messages", () => {
    expect(cleanChatText("  hello  ")).toEqual({ body: "hello" });
    expect(cleanChatText("   ").error).toBeTruthy();
    expect(cleanChatText("x".repeat(501)).error).toMatch(/500/);
    expect(cleanChatText("x".repeat(500)).body).toHaveLength(500);
  });
});

describe("the moves", () => {
  it("are Scott's sixteen and four revenge moves, ids unique", () => {
    expect(PLAYBOOK).toHaveLength(16);
    expect(REVENGE).toHaveLength(4);
    const ids = PLAYBOOK.concat(REVENGE).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(isMoveId("timeout")).toBe(true);
    expect(isMoveId("nope")).toBe(false);
  });

  it("carry the two rewordings he asked for", () => {
    expect(moveText("timeout").line).toBe("Icing the manager. Sit with that for a minute.");
    expect(moveText("sympathy").line).toMatch(/your roster/);
  });

  it("fill a revenge move's player and points in for you", () => {
    expect(moveText("remorse", { player: "Kyren Williams", points: 3.8 }).line)
      .toBe("You stole Kyren Williams. He gave you 3.8. Worth it?");
    expect(moveText("goods", { player: "X", points: 0, day: "Wednesday" }).line).toBe("X, taken Wednesday. Resale value: 0 points.");
    expect(moveText("goods", { player: "X", points: 2 }).line).toMatch(/taken Thursday/);
  });
});

/* A dealt week with one steal: t1 stole a player from t2. */
function league() {
  const s = createDefaultState();
  s.teams = [1, 2, 3].map((i) => ({
    id: "t" + i, name: "Team " + i, roster: null,
    cumulative: emptyCumulative(), playoffCumulative: emptyCumulative(),
  }));
  const res = dealRosters(s, s.teams.map((t) => t.id), seededRng(7));
  Object.entries(res.rosters).forEach(([id, r]) => (s.teams.find((t) => t.id === id).roster = r));
  s.currentPeriod = { type: "week", number: 15, phase: "schemes-processed" };
  const stolen = s.teams[0].roster.starters.RB;
  const player = s.playerPool.find((p) => p.id === stolen);
  const kickoff = "2026-12-14T18:00:00Z";
  s._meta = {
    tz: "America/New_York",
    nflWeek: 15,
    playerWeeks: {},
    chatLog: [{
      type: "week", number: 15, nflWeek: 15, current: true,
      dealtAt: "2026-12-09T11:00:00Z", schemesAt: "2026-12-11T08:00:00Z",
      moves: [
        { teamId: "t1", type: "steal", position: "RB", playerId: "x", gotId: stolen, fromTeamId: "t2", skipped: false },
        { teamId: "t3", type: "block", position: null, playerId: null, gotId: null, fromTeamId: null, skipped: false },
      ],
      kickoffs: { [player.team]: { at: kickoff, opp: "XXX", home: true } },
    }],
  };
  return { s, stolen, player, over: Date.parse(kickoff) + GAME_LENGTH_MS };
}

describe("game moments", () => {
  it("shows the deal and the steal, and never a block", () => {
    const { s, stolen } = league();
    const m = chatMoments(s);
    expect(m.map((x) => x.kind)).toEqual(["deal", "steal"]);
    expect(m[1]).toMatchObject({ teamId: "t1", fromTeamId: "t2", playerId: stolen, week: "Week 15" });
  });

  it("calls a player passing 20 a BIG DAY - only once his game is over", () => {
    const { s, stolen, over } = league();
    s._meta.playerWeeks[stolen] = { 15: { rushYards: 150, rushTds: 2 } };
    expect(chatMoments(s, over - 1).some((x) => x.kind === "big")).toBe(false);
    const big = chatMoments(s, over).find((x) => x.kind === "big");
    expect(big).toMatchObject({ teamId: "t1", playerId: stolen, bench: false });
    expect(big.points).toBeGreaterThanOrEqual(20);
  });

  it("does not call 19.9 a big day", () => {
    const { s, stolen, over } = league();
    s._meta.playerWeeks[stolen] = { 15: { rushYards: 199 } };
    expect(chatMoments(s, over).some((x) => x.kind === "big")).toBe(false);
  });

  it("a state without the chat log has no moments", () => {
    expect(chatMoments(createDefaultState())).toEqual([]);
  });
});

describe("revenge (Scott: the stolen player scores under 5)", () => {
  it("unlocks for the team stolen from, aimed at the thief, once the game is over", () => {
    const { s, stolen, player, over } = league();
    s._meta.playerWeeks[stolen] = { 15: { rushYards: 38 } };
    expect(revengeOptions(s, "t2", over - 1)).toEqual([]);
    const [o] = revengeOptions(s, "t2", over);
    expect(o).toMatchObject({ thiefId: "t1", playerId: stolen, player: player.name, day: "Friday" });
    expect(o.points).toBeLessThan(5);
    expect(o.stealKey).toBe("week-15-t1-" + stolen);
  });

  it("is nobody else's", () => {
    const { s, stolen, over } = league();
    s._meta.playerWeeks[stolen] = { 15: { rushYards: 10 } };
    expect(revengeOptions(s, "t1", over)).toEqual([]);
    expect(revengeOptions(s, "t3", over)).toEqual([]);
  });

  it("stays locked at 5 points or more, and with no line from the feed", () => {
    const { s, stolen, over } = league();
    expect(revengeOptions(s, "t2", over)).toEqual([]);
    s._meta.playerWeeks[stolen] = { 15: { rushYards: 50 } };
    expect(revengeOptions(s, "t2", over)).toEqual([]);
  });

  it("goes when the next week is dealt", () => {
    const { s, stolen, over } = league();
    s._meta.playerWeeks[stolen] = { 15: { rushYards: 10 } };
    s._meta.chatLog[0].current = false;
    expect(revengeOptions(s, "t2", over)).toEqual([]);
  });
});

describe("who has had him", () => {
  it("lists the week, the team and the steal", () => {
    const { s, stolen } = league();
    s._meta.playerWeeks[stolen] = { 15: { rushYards: 60 } };
    expect(playerHistory(s, stolen)).toEqual([
      { week: "Week 15", nflWeek: 15, teamId: "t1", points: 6, bench: false, stolenFrom: "t2" },
    ]);
  });
});

/* Scott, 2026-12-20: "week 1, who he played, his stats, who had him, and his points. then
 * his remaining games and the schedule." */
describe("his season, week by week", () => {
  const NOW = Date.parse("2026-12-17T12:00:00Z");
  function withSchedule() {
    const { s, stolen, player } = league();
    const me = abbrFor(player.team);
    const games = [
      { week: 1, home: me, away: "DAL", homeScore: 24, awayScore: 17, kickoff: "2026-09-13T17:00:00Z" },
      { week: 15, home: "NYG", away: me, homeScore: 10, awayScore: 10, kickoff: "2026-12-14T18:00:00Z" },
      { week: 16, home: me, away: "PHI", homeScore: null, awayScore: null, kickoff: "2026-12-21T18:00:00Z" },
      // His bye: week 2 is on the schedule for others, not for him.
      { week: 2, home: "NYG", away: "DAL", homeScore: 3, awayScore: 6, kickoff: "2026-09-20T17:00:00Z" },
      // His team played, and the feed has no line for him: a zero, said out loud.
      { week: 3, home: me, away: "WAS", homeScore: 14, awayScore: 21, kickoff: "2026-09-27T17:00:00Z" },
    ];
    s._meta.playerWeeks[stolen] = { 1: { rushYards: 84, rushTds: 1 }, 15: { rushYards: 60 } };
    return { s, stolen, games };
  }

  it("gives each played week his opponent, the score, his line, who had him and his points", () => {
    const { s, stolen, games } = withSchedule();
    const { played } = playerSeason(s, stolen, games, NOW);
    expect(played.map((r) => r.week)).toEqual([1, 2, 3, 15]);
    expect(played[2]).toMatchObject({ result: "L 14-21", line: null, points: 0, noStats: true });
    played.splice(2, 1);
    expect(played[0]).toMatchObject({ opp: "DAL", home: true, result: "W 24-17", points: 14.4, holders: [], inLeague: false });
    expect(played[1]).toMatchObject({ bye: true, points: null });
    expect(played[2]).toMatchObject({ home: false, opp: "NYG", result: "T 10-10", points: 6, inLeague: true,
      holders: [{ teamId: "t1", bench: false, stolenFrom: "t2" }] });
  });

  it("lists the games he has left, with their kickoffs", () => {
    const { s, stolen, games } = withSchedule();
    const { upcoming } = playerSeason(s, stolen, games, NOW);
    expect(upcoming).toEqual([expect.objectContaining({ week: 16, opp: "PHI", home: true, kickoff: "2026-12-21T18:00:00Z", underway: false, points: null })]);
  });

  it("without a schedule still shows the weeks it knows from his stats and who had him", () => {
    const { s, stolen } = withSchedule();
    const { played, upcoming } = playerSeason(s, stolen, [], NOW);
    expect(played.map((r) => [r.week, r.opp, r.points])).toEqual([[1, null, 14.4], [15, null, 6]]);
    expect(upcoming).toEqual([]);
  });
});
