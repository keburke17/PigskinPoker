/**
 * PARITY WITH THE ORIGINAL ARTIFACT.
 *
 * This is the test that proves the Phase 1 move did not change the game.
 *
 * It lifts the pure-JS region of LegacyProject/PigskinPokerCode.jsx (lines 242-857 -
 * everything from TEAM_ROWS through startPlayoffs, stopping before the first JSX
 * component) into a temporary ES module, imports it, and runs it head-to-head against
 * src/engine/ on identical seeds.
 *
 * The legacy code calls Math.random() directly, so we monkeypatch the global with the
 * same seeded generator we hand to the new engine. Both then consume the same random
 * stream in the same order, and any behavioural drift shows up as a JSON mismatch.
 *
 * If this file ever fails, the engine has diverged from the original. That is either a
 * bug you just introduced, or a deliberate rule change - and a deliberate rule change
 * needs the original designer's sign-off (see docs/OPEN-QUESTIONS.md) plus an update
 * here explaining what changed and why.
 *
 * LegacyProject/ is kept in the repo untouched precisely so this test can exist.
 */

import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as N from "../src/engine/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LEGACY_SRC = path.join(ROOT, "LegacyProject", "PigskinPokerCode.jsx");

/** First line of TEAM_ROWS and last line of startPlayoffs, inclusive. */
const PURE_REGION = [242, 857];

let L; // the legacy module

/* RULES CHANGE, 2026-11-05 - OQ-36, Scott: THE BENCH CAN BE STOLEN. The artifact's steal
 * only ever looked at another team's starters, which let a manager hide his best player
 * on the bench until schemes had run. Now a steal's target is anyone at that position on
 * another team's roster, starters first and bench after, and the victim's free-agent
 * replacement goes into whichever slot was emptied.
 *
 * Rather than stop comparing schemes, the lifted artifact gets that one rule written into
 * it here, as text, and everything else about it is still checked move for move. Each
 * patch asserts the line it replaces is still there, so a moved artifact fails loudly.
 *
 * NOT patched, because parity cannot see it: the second half of OQ-36, Steal and Redraw
 * leaning toward each NFL team's top RB and WR. The parity pools carry no depth ranks, and
 * `pickWeighted` (src/engine/deal.js) falls back to the artifact's even pick, random
 * number for random number, when nobody is ranked. tests/schemes.test.js covers the lean.
 *
 * RULES CHANGE, 2026-12-09 - OQ-43, Scott: EVERYONE GETS THE SCHEME THEY PICKED. Two rules
 * on where a steal may look, patched in the same way and drawing exactly the same random
 * numbers as before - they only shorten the victim list:
 *   1. a player put up in another team's Steal or Redraw cannot be stolen, so that scheme
 *      still has him when its turn comes (it used to be skipped with no log line), and
 *   2. a player who has moved this week - stolen, or arrived from free agency - cannot be
 *      stolen again.
 * The seeds below never happened to hit either case, which is why this file passed both
 * before and after; the patch keeps it comparing like with like if a future seed does.
 * NOT patched: the activity-log line for a scheme naming a player who is not on the
 * roster at all, which only bad data reaches and no parity case builds. */
function applyRuleChanges(body) {
  const swaps = [
    [
      [
        '        POSITIONS.concat(["FLEX"]).forEach((slot) => {',
        "          const pid = t.roster.starters[slot];",
      ],
      [
        '        POSITIONS.concat(["FLEX"]).map((slot) => ({ area: "starters", slot, pid: t.roster.starters[slot] }))',
        '          .concat(t.roster.bench.map((pid, index) => ({ area: "bench", index, pid })))',
        "          .forEach(({ area, slot, index, pid }) => {",
      ],
    ],
    [
      ["              victims.push({ team: t, slot, playerId: pid });"],
      ["              victims.push({ team: t, area, slot, index, playerId: pid });"],
    ],
    [
      ["      target.team.roster.starters[target.slot] = replacementId; // may be null if pool empty"],
      [
        '      if (target.area === "starters") target.team.roster.starters[target.slot] = replacementId;',
        "      else target.team.roster.bench[target.index] = replacementId;",
      ],
    ],
    /* OQ-43 from here. */
    [
      ["  const protectedIds = new Set();"],
      [
        "  const protectedIds = new Set();",
        '  Object.values(schemes).forEach((sc) => { if (sc && (sc.type === "steal" || sc.type === "redraw") && sc.playerId) protectedIds.add(sc.playerId); });',
        "  const movedIds = new Set();",
      ],
    ],
    [
      ["            if (pl && pl.position === sc.position && !protectedIds.has(pid)) {"],
      ["            if (pl && pl.position === sc.position && !protectedIds.has(pid) && !movedIds.has(pid)) {"],
    ],
    [
      ["      const stolenPlayer = getPlayer(next, target.playerId);"],
      ["      const stolenPlayer = getPlayer(next, target.playerId);", "      movedIds.add(target.playerId);"],
    ],
    [
      ['      if (target.area === "starters") target.team.roster.starters[target.slot] = replacementId;'],
      [
        "      if (replacementId) movedIds.add(replacementId);",
        '      if (target.area === "starters") target.team.roster.starters[target.slot] = replacementId;',
      ],
    ],
    [
      ['    } else if (sc.type === "redraw") {', "      const replacementId = freeAgentIdOfPosition(sc.position);"],
      [
        '    } else if (sc.type === "redraw") {',
        "      const replacementId = freeAgentIdOfPosition(sc.position);",
        "      if (replacementId) movedIds.add(replacementId);",
      ],
    ],
  ];
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  for (const [from, to] of swaps) {
    const text = from.join(eol);
    expect(body.includes(text), "artifact line moved: " + from[0].trim()).toBe(true);
    body = body.replace(text, () => to.join(eol));
  }
  return body;
}
const realRandom = Math.random;

beforeAll(async () => {
  const lines = fs.readFileSync(LEGACY_SRC, "utf8").split("\n");
  const body = applyRuleChanges(lines.slice(PURE_REGION[0] - 1, PURE_REGION[1]).join("\n"));

  // Guard: if the region ever picks up JSX, fail loudly rather than mysteriously.
  expect(body).not.toMatch(/<\/[A-Za-z]|\/>/);
  expect(body).toMatch(/^const TEAM_ROWS = \[/);
  expect(body).toMatch(/function startPlayoffs\(/);

  const exports = `
export { generatePlayerPool, shuffle, uid, deepClone, emptyCumulative, periodLabel,
  createDefaultState, dealRosters, processSchemes, computeStarterPoints,
  currentStandingsPointsArray, rankTeamsWithTiebreak, finalizeCurrentPeriod,
  seasonStandingsRows, startPlayoffs };
`;
  const tmp = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "pigskin-parity-")),
    "legacy.mjs"
  );
  fs.writeFileSync(tmp, body + "\n" + exports);
  L = await import(/* @vite-ignore */ "file://" + tmp);
});

afterEach(() => {
  Math.random = realRandom;
  vi.useRealTimers();
});

/** Freeze the clock so uid()/nowStamp() agree across both engines. */
function freezeClock() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-17T12:00:00.000Z"));
}

const teamsFor = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: "team_" + i,
    name: "Team " + String.fromCharCode(65 + i),
    joinCode: "",
    roster: null,
    cumulative: {
      standingsPoints: 0, weekWins: 0, coachWins: 0,
      totalTDs: 0, totalYards: 0, bestPlayer: null,
    },
    playoffCumulative: {
      standingsPoints: 0, weekWins: 0, coachWins: 0,
      totalTDs: 0, totalYards: 0, bestPlayer: null,
    },
  }));

function legacyState(n) {
  const s = L.createDefaultState();
  s.teams = teamsFor(n);
  return s;
}

const SEEDS = [1, 7, 42, 1337, 99999];

describe("parity with the original artifact", () => {
  it("generates an identical player pool", () => {
    expect(N.generatePlayerPool()).toEqual(L.generatePlayerPool());
  });

  /* INTENDED DIFFERENCE - the 2026-08-28 scoring split (OQ-4c).
   *
   * The designer split yards and touchdowns into passing / rushing / receiving, each
   * with its own rate, because one shared rate made a quarterback's passing yardage
   * worth several times any other slot. That adds six keys to scoringConfig, so the
   * state shape is no longer byte-identical to the artifact's.
   *
   * The test is kept and narrowed rather than deleted: everything OUTSIDE those six
   * keys must still match the artifact exactly, so any other drift still fails here.
   * See docs/PHASE-4-PLAN.md section 3. */
  const SPLIT_SCORING_KEYS = [
    "passYardsPerPoint",
    "rushYardsPerPoint",
    "recYardsPerPoint",
    "pointsPerPassTD",
    "pointsPerRushTD",
    "pointsPerRecTD",
  ];

  /* INTENDED DIFFERENCE - the playoff start week (OQ-16, 2026-09-07).
   *
   * The playoffs no longer wait on a Start Playoffs button; a league nominates the NFL
   * week they take over, and finalize seeds the bracket when it arrives. That adds one
   * key to playoffConfig, so - like the scoring split before it - the state shape is no
   * longer byte-identical to the artifact's.
   *
   * It does not change a single number in the simulation below: the harness calls
   * startPlayoffs directly, exactly as the artifact does, and `startNflWeek` stays null
   * throughout, which `playoffsDueToStart` reads as "never". So this is a shape
   * difference and nothing more, and the season still has to match number for number. */
  const ADDED_PLAYOFF_KEYS = ["startNflWeek"];

  /** A state with only the added config keys removed - the six from the 2026-08-28
   * scoring split, and the playoff start week from 2026-09-07. Everything else - every
   * score, every ranking, every cumulative total, the champion - must still match the
   * artifact exactly, and does. */
  const withoutSplitKeys = (state) => {
    const out = {
      ...state,
      scoringConfig: { ...state.scoringConfig },
      playoffConfig: { ...state.playoffConfig },
    };
    for (const key of SPLIT_SCORING_KEYS) delete out.scoringConfig[key];
    for (const key of ADDED_PLAYOFF_KEYS) delete out.playoffConfig[key];
    return out;
  };

  it("produces a default state shape identical to the artifact, apart from the split-scoring keys", () => {
    const a = L.createDefaultState();
    const b = N.createDefaultState();

    expect(withoutSplitKeys(b)).toEqual(a);
    expect(b.schemaVersion).toBe(1);
  });

  it("keeps the artifact's own scoring keys untouched, so old stat lines score as they did", () => {
    const b = N.createDefaultState();
    const a = L.createDefaultState();
    expect(b.scoringConfig.yardsPerPoint).toBe(a.scoringConfig.yardsPerPoint);
    expect(b.scoringConfig.pointsPerTD).toBe(a.scoringConfig.pointsPerTD);
  });

  it("adds the split keys with the values the designer chose", () => {
    const cfg = N.createDefaultState().scoringConfig;
    expect(cfg.passYardsPerPoint).toBe(25);
    expect(cfg.rushYardsPerPoint).toBe(10);
    expect(cfg.recYardsPerPoint).toBe(10);
    expect(cfg.pointsPerPassTD).toBe(4);
    expect(cfg.pointsPerRushTD).toBe(6);
    expect(cfg.pointsPerRecTD).toBe(6);
  });

  describe("dealRosters", () => {
    for (const seed of SEEDS) {
      it("matches on seed " + seed, () => {
        const s = legacyState(6);
        const ids = s.teams.map((t) => t.id);
        Math.random = N.seededRng(seed);
        const legacy = L.dealRosters(s, ids);
        const next = N.dealRosters(s, ids, N.seededRng(seed));
        expect(next).toEqual(legacy);
      });
    }

    /* DELIBERATE DIFFERENCE, 2026-09-08 (OQ-25): the word "Active" in these five refusals
     * became "available", and the count can now carry ", with N more on a bye this week".
     *
     * WHY THE WORDING HAD TO MOVE. Dealing no longer takes every Active player - it skips
     * anyone whose NFL team has no game (Scott's ruling; see src/engine/deal.js). "Not
     * enough Active QBs (26)" printed in front of a pool screen showing 32 active
     * quarterbacks would be a true sentence that reads as a bug, so the message names the
     * byes instead.
     *
     * WHAT IS STILL ASSERTED EXACTLY, and it is the part that matters: both engines refuse
     * the same deals, at the same positions, with the same counts. Only the sentence
     * differs. Every dealt ROSTER is still compared byte for byte on all the seeds above,
     * and those still match - which is the real safety net here. */
    for (const pos of ["Coach", "QB", "TE", "WR", "RB"]) {
      it("refuses the same exhausted pool as the artifact, in newer words, for " + pos, () => {
        const s = legacyState(6);
        s.playerPool.forEach((p) => {
          if (p.position === pos) p.status = "OUT";
        });
        const ids = s.teams.map((t) => t.id);
        Math.random = N.seededRng(5);
        const legacy = L.dealRosters(s, ids);
        const next = N.dealRosters(s, ids, N.seededRng(5));

        expect(legacy.error).toBeTruthy();
        expect(next.error).toBeTruthy();
        expect(next.rosters).toBeUndefined(); // refused, not dealt - same as the artifact
        /* Same position and same count, in both sentences. */
        expect(next.error).toBe(legacy.error.replace("Active", "available"));
      });
    }

    /* THE RULE ITSELF, and the reason every seed above still matches: with no schedule read,
     * NOTHING is filtered. The artifact had no concept of a bye week and the parity fixture
     * has no kickoffs, so `weekScheduleKnown` is false and the deal behaves exactly as it
     * did - which is what makes the difference above a wording change and not a rules
     * divergence hiding in the same commit. */
    it("deals identically to the artifact while no schedule has been read", () => {
      const s = legacyState(6);
      const ids = s.teams.map((t) => t.id);
      Math.random = N.seededRng(11);
      const legacy = L.dealRosters(s, ids);
      const next = N.dealRosters({ ...s, _meta: { kickoffs: {} } }, ids, N.seededRng(11));
      expect(next).toEqual(legacy);
    });

    /* And the divergence, stated once and on purpose: give the same fixture a schedule in
     * which one team is not playing, and that team's players stop being dealt. This is the
     * assertion that would fail if somebody "restored" the old behaviour. */
    it("DIVERGES from the artifact once a schedule says who is playing (OQ-25)", () => {
      const s = legacyState(6);
      const ids = s.teams.map((t) => t.id);

      /* Six teams on a bye - a real week's worth, not one, which is also what makes the
       * artifact's behaviour visible rather than a coin flip. Six teams of twelve players
       * each is far too small a draw to be sure of hitting any ONE sitting-out team. */
      const sittingOut = new Set([
        "Kansas City Chiefs",
        "Buffalo Bills",
        "Detroit Lions",
        "Philadelphia Eagles",
        "San Francisco 49ers",
        "Miami Dolphins",
      ]);
      const kickoffs = {};
      s.playerPool.forEach((p) => {
        if (!sittingOut.has(p.team)) kickoffs[p.team] = { at: "2026-09-13T17:00:00.000Z", opp: null, home: true };
      });
      const benched = new Set(s.playerPool.filter((p) => sittingOut.has(p.team)).map((p) => p.id));
      expect(benched.size).toBeGreaterThan(30);

      const dealtIds = (result) =>
        Object.values(result.rosters).flatMap((r) => Object.values(r.starters).concat(r.bench));

      let legacyDealtABenchedPlayer = false;
      for (const seed of SEEDS) {
        const next = N.dealRosters({ ...s, _meta: { kickoffs } }, ids, N.seededRng(seed));
        expect(next.error).toBeUndefined();
        /* OURS: never, on any seed. This is the assertion that fails if the old behaviour
         * is ever "restored". */
        expect(dealtIds(next).filter((id) => benched.has(id))).toEqual([]);

        Math.random = N.seededRng(seed);
        const legacy = L.dealRosters(s, ids);
        if (dealtIds(legacy).some((id) => benched.has(id))) legacyDealtABenchedPlayer = true;
      }
      /* THEIRS: the artifact has no notion of a bye at all, so across a handful of seeds it
       * hands out guaranteed-zero cards. That is the bug Scott was fixing. */
      expect(legacyDealtABenchedPlayer).toBe(true);
    });
  });

  describe("processSchemes", () => {
    function dealtFixture(seed, n = 6) {
      const s = legacyState(n);
      Math.random = N.seededRng(seed);
      const r = L.dealRosters(s, s.teams.map((t) => t.id));
      Object.entries(r.rosters).forEach(([id, ro]) => {
        s.teams.find((t) => t.id === id).roster = ro;
      });
      s.currentPeriod.phase = "dealt";
      return s;
    }

    for (const seed of SEEDS) {
      it("matches a mixed scheme round on seed " + seed, () => {
        freezeClock();
        const s = dealtFixture(seed);
        const st = (id, slot) => s.teams.find((t) => t.id === id).roster.starters[slot];
        s.schemes = {
          team_0: { type: "block", position: "QB", playerId: st("team_0", "QB"), submittedAt: "x" },
          team_1: { type: "steal", position: "QB", playerId: st("team_1", "QB"), submittedAt: "x" },
          team_2: { type: "redraw", position: "WR", playerId: st("team_2", "WR"), submittedAt: "x" },
          team_3: { type: "noaction", position: null, playerId: null, submittedAt: "x" },
          team_4: { type: "steal", position: "TE", playerId: st("team_4", "TE"), submittedAt: "x" },
        };
        Math.random = N.seededRng(seed + 1000);
        const legacy = L.processSchemes(s);
        const next = N.processSchemes(s, N.seededRng(seed + 1000));
        expect(next).toEqual(legacy);
      });
    }

    it("matches the no-victim path when every target is blocked", () => {
      freezeClock();
      const s = dealtFixture(11, 3);
      const qb = (id) => s.teams.find((t) => t.id === id).roster.starters.QB;
      /* Since OQ-36 a bench QB is a target as well, and a Block covers only one player.
       * Emptying the other teams' bench QB slots keeps this the no-victim case. */
      s.teams.forEach((t) => {
        t.roster.bench = t.roster.bench.map((pid) => {
          const p = s.playerPool.find((x) => x.id === pid);
          return t.id !== "team_0" && p && p.position === "QB" ? null : pid;
        });
      });
      s.schemes = {
        team_0: { type: "steal", position: "QB", playerId: qb("team_0"), submittedAt: "x" },
        team_1: { type: "block", position: "QB", playerId: qb("team_1"), submittedAt: "x" },
        team_2: { type: "block", position: "QB", playerId: qb("team_2"), submittedAt: "x" },
      };
      Math.random = N.seededRng(77);
      const legacy = L.processSchemes(s);
      const next = N.processSchemes(s, N.seededRng(77));
      expect(next).toEqual(legacy);
    });

    it("matches the empty free-agent-pool path on a redraw", () => {
      freezeClock();
      const s = dealtFixture(21, 3);
      const rostered = new Set();
      s.teams.forEach((t) => {
        Object.values(t.roster.starters).forEach((i) => i && rostered.add(i));
        t.roster.bench.forEach((i) => i && rostered.add(i));
      });
      s.playerPool.forEach((p) => {
        if (p.position === "TE" && !rostered.has(p.id)) p.status = "OUT";
      });
      s.schemes = {
        team_0: {
          type: "redraw", position: "TE",
          playerId: s.teams[0].roster.starters.TE, submittedAt: "x",
        },
      };
      Math.random = N.seededRng(88);
      const legacy = L.processSchemes(s);
      const next = N.processSchemes(s, N.seededRng(88));
      expect(next).toEqual(legacy);
    });
  });

  /* RULES CHANGE, 2026-09-06 - OQ-A, answered by Scott: the sixth tiebreaker applies.
   *
   * This is the second recorded difference from the artifact (the first is the
   * 2026-08-28 scoring split). The artifact compared only tb[0..4], so two teams level
   * on the first five tiebreakers but differing on best single-player score sorted by
   * input order - team creation order - and were then given DIFFERENT ranks by the
   * grouping check, which compares all six. Standings points followed the rank, so the
   * older team quietly won the tiebreak.
   *
   * The engine now compares all six, matching the rules screen. So this case can no
   * longer be asserted equal, and is asserted DIFFERENT on purpose: legacy puts "a"
   * ahead of "b" because it was listed first; the engine puts "b" ahead because its
   * best single-player score is 31 to 22.
   *
   * Everything outside this tie is unchanged, which is the point of the second half:
   * strip the one contested pair and legacy and engine still agree exactly. Both full
   * simulated seasons below also still match the artifact object-for-object - the tie
   * never fires in either, which is a fair measure of how rare it is. */
  it("ranks identically except where the sixth tiebreaker now decides it (OQ-A)", () => {
    const rows = [
      { teamId: "a", rawScore: 50, tb: [10, 2, 3, 5, 400, 22] },
      { teamId: "b", rawScore: 50, tb: [10, 2, 3, 5, 400, 31] }, // differs only on tb[5]
      { teamId: "c", rawScore: 50, tb: [10, 2, 3, 5, 390, 40] },
      { teamId: "d", rawScore: 60, tb: [1, 0, 0, 0, 0, 0] },
      { teamId: "e", rawScore: 50, tb: [10, 2, 3, 5, 400, 22] }, // exact duplicate of a
      { teamId: "f", rawScore: 50, tb: [10, 2, 1, 9, 999, 5] },
    ];

    const legacy = L.rankTeamsWithTiebreak(rows);
    const engine = N.rankTeamsWithTiebreak(rows);

    // The artifact ranked "a" first purely because it was listed first.
    expect(legacy.map((r) => r.teamId).slice(0, 3)).toEqual(["d", "a", "b"]);
    // The engine ranks "b" first on the sixth tiebreaker: 31 beats 22.
    expect(engine.map((r) => r.teamId).slice(0, 3)).toEqual(["d", "b", "a"]);

    /* The sharpest illustration of what was wrong. "a" and "e" are identical on all
     * six tiebreakers, so they must share a rank. In the artifact they did NOT: "b"
     * sorted between them on input order, and the grouping check - which compares all
     * six - then broke the run, handing two identical teams ranks 2 and 4 and different
     * standings points. The engine now ranks them 3 and 3. */
    const rankOf = (out, id) => out.find((r) => r.teamId === id).rank;
    expect(rankOf(engine, "a")).toBe(rankOf(engine, "e"));
    expect(rankOf(legacy, "a")).not.toBe(rankOf(legacy, "e"));

    /* Outside the contested pair nothing moved: drop "b" and the two agree exactly. */
    const uncontested = rows.filter((r) => r.teamId !== "b");
    expect(N.rankTeamsWithTiebreak(uncontested)).toEqual(L.rankTeamsWithTiebreak(uncontested));
  });

  /* Still exact, and it must stay that way. These lines carry the artifact's combined
   * `yards` / `tds` shape, so they take the frozen legacy branch in computeStarterPoints
   * - which is the whole reason that branch was kept through the 2026-08-28 split.
   * The new per-category math is covered in tests/scoring.test.js. */
  it("scores starters identically, including coach results and rounding", () => {
    const state = { scoringConfig: { yardsPerPoint: 10, pointsPerTD: 5, coachWin: 2, coachTie: 1, coachLoss: 0 } };
    const cases = [
      [{ yards: "127", tds: "2" }, "QB"],
      [{ yards: "9", tds: "0" }, "WR"],
      [{ yards: "", tds: "" }, "RB"],
      [{ result: "Win" }, "Coach"],
      [{ result: "Tie" }, "Coach"],
      [{ result: "Loss" }, "Coach"],
      [{ result: null }, "Coach"],
      [null, "TE"],
    ];
    for (const [line, pos] of cases) {
      expect(N.computeStarterPoints(state, line, pos)).toBe(
        L.computeStarterPoints(state, line, pos)
      );
    }
  });

  /* The end-to-end proof: a whole season, both engines, compared as one object. */
  for (const SEED of [42, 2024]) {
    it("plays a full season identically (5 weeks + playoffs to a champion), seed " + SEED, () => {
      freezeClock();

      const fillStats = (E, s, seed, only = null) => {
        const rng = N.seededRng(seed);
        const ids = only ||
          (s.currentPeriod.type === "playoff"
            ? s.playoffConfig.activeTeamIds
            : s.teams.map((t) => t.id));
        s.statsEntry = {};
        ids.forEach((tid) => {
          const t = s.teams.find((x) => x.id === tid);
          if (!t || !t.roster) return;
          const entry = {};
          ["Coach", "QB", "WR", "RB", "TE", "FLEX"].forEach((slot) => {
            const p = s.playerPool.find((pp) => pp.id === t.roster.starters[slot]);
            if (!p) return;
            entry[slot] =
              p.position === "Coach"
                ? { result: ["Win", "Loss", "Tie"][Math.floor(rng() * 3)] }
                : { yards: String(Math.floor(rng() * 140)), tds: String(Math.floor(rng() * 4)) };
          });
          s.statsEntry[tid] = entry;
        });
      };

      const play = (E, isLegacy) => {
        let st = E.createDefaultState();
        st.teams = teamsFor(6);
        const R = (n) => N.seededRng(SEED + n);

        for (let wk = 1; wk <= 5; wk++) {
          if (isLegacy) Math.random = R(wk);
          const d = isLegacy
            ? E.dealRosters(st, st.teams.map((t) => t.id))
            : E.dealRosters(st, st.teams.map((t) => t.id), R(wk));
          Object.entries(d.rosters).forEach(([id, ro]) => {
            st.teams.find((t) => t.id === id).roster = ro;
          });
          st.currentPeriod.phase = "dealt";
          const sl = (id, slot) => st.teams.find((t) => t.id === id).roster.starters[slot];
          st.schemes = {
            team_0: { type: "block", position: "QB", playerId: sl("team_0", "QB"), submittedAt: "x" },
            team_1: { type: "steal", position: "QB", playerId: sl("team_1", "QB"), submittedAt: "x" },
            team_2: { type: "redraw", position: "WR", playerId: sl("team_2", "WR"), submittedAt: "x" },
            team_3: { type: "noaction", position: null, playerId: null, submittedAt: "x" },
          };
          if (isLegacy) Math.random = R(wk + 500);
          st = isLegacy ? E.processSchemes(st) : E.processSchemes(st, R(wk + 500));
          st.currentPeriod.phase = "schemes-processed";
          st.rosterLocked = true;
          fillStats(E, st, SEED + wk);
          if (isLegacy) Math.random = R(wk + 900);
          const f = isLegacy
            ? E.finalizeCurrentPeriod(st)
            : E.finalizeCurrentPeriod(st, R(wk + 900));
          st = f.state;
        }

        if (isLegacy) Math.random = R(7000);
        st = isLegacy
          ? E.startPlayoffs(st, 4, [4, 2, 1])
          : E.startPlayoffs(st, 4, [4, 2, 1], R(7000));

        const seeded = JSON.parse(JSON.stringify(st));

        let guard = 0;
        while (!st.playoffConfig.completed && guard++ < 10) {
          /* The artifact deals the bracket alone; since 2026-12-14 every team is dealt
           * every playoff week (OQ-46), so the new engine is asked who plays. */
          const ids = isLegacy ? st.playoffConfig.activeTeamIds : N.periodTeamIds(st);
          if (isLegacy) Math.random = R(8000 + guard);
          const d = isLegacy ? E.dealRosters(st, ids) : E.dealRosters(st, ids, R(8000 + guard));
          Object.entries(d.rosters).forEach(([id, ro]) => {
            st.teams.find((t) => t.id === id).roster = ro;
          });
          st.currentPeriod.phase = "dealt";
          fillStats(E, st, SEED + 8000 + guard, isLegacy ? null : ids);
          if (isLegacy) Math.random = R(9000 + guard);
          const f = isLegacy
            ? E.finalizeCurrentPeriod(st)
            : E.finalizeCurrentPeriod(st, R(9000 + guard));
          st = f.state;
        }
        return { seeded, end: st };
      };

      const { seeded: legacySeeded, end: legacyEnd } = play(L, true);
      const { seeded: newSeeded, end: newEnd } = play(N, false);

      // Sanity: the simulation actually reached a champion.
      expect(legacyEnd.playoffConfig.completed).toBe(true);
      expect(legacyEnd.playoffConfig.champion).toBeTruthy();
      expect(legacyEnd.weeklyResults.length).toBeGreaterThan(30);

      /* The simulation enters the artifact's combined `yards` / `tds` lines throughout,
       * so every stat line here takes the frozen legacy branch. A full season and a
       * playoff run to a champion therefore still come out identical, number for number
       * - the added config keys are the ONLY difference in the end state.
       *
       * THIS IS ALSO WHAT PROVES THE 2026-09-07 DECIMAL CHANGE (OQ-15) LEFT HISTORY
       * ALONE. Decimals were added to the SPLIT path only; the legacy branch still
       * floors, exactly as the artifact does. Scott's answer was to leave finished weeks
       * alone, and a whole season replaying to the same champion, with the same weekly
       * results, is that answer holding. The new per-category math is covered in
       * tests/scoring.test.js instead. */
      /* INTENDED DIFFERENCE - THE CONSOLATION GROUP (OQ-46, Scott 2026-11-26 and
       * 2026-12-14). The regular season and the seeded bracket must still match the
       * artifact exactly. From the first playoff deal they part on purpose: every team is
       * dealt every playoff week, not just the bracket; the bracket moves on by fantasy
       * score alone, a dead-level score going to the higher regular-season finish (the
       * artifact read the bracket's playoff standings points); no standings points are
       * paid in a playoff round; and the teams outside the bracket play for final place.
       * So the comparison stops at the seeding, and the new engine's own playoff run is
       * checked for being that game instead. */
      expect(withoutSplitKeys(newSeeded)).toEqual(legacySeeded);

      expect(newEnd.playoffConfig.completed).toBe(true);
      expect(newSeeded.playoffConfig.activeTeamIds).toContain(newEnd.playoffConfig.champion);
      const regular = (r) => r.period.type === "week";
      expect(newEnd.weeklyResults.filter(regular)).toEqual(legacyEnd.weeklyResults.filter(regular));
      const rounds = newEnd.weeklyResults.filter((r) => r.period.type === "playoff");
      /* 6 teams, [4, 2, 1]: two rounds, every team scored in each. */
      expect(rounds).toHaveLength(12);
      expect(rounds.every((r) => r.standingsPoints === 0)).toBe(true);
    });
  }
});
