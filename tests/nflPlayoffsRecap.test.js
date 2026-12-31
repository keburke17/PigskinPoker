/* Grab Bag - Playoffs' write-ups (OQ-55): right before they are funny. Whole leagues are
 * played on the sample players and every write-up is held to the scoreboard. */

import { describe, expect, it } from "vitest";
import { cutWords, isChampionship, playoffFormatProblem, playoffPresets, playoffsTable, projectPlayoffRound, roundsOf, seededRng } from "../src/engine/index.js";
import { deal, finish, newLeague, playGames, runSchemes } from "../src/preview/playoffsLeague.js";
import { finishedRound, writeWeekRecaps } from "../src/recap/index.js";
import * as LINES from "../src/recap/playoffLines.js";
import { chatMoments } from "../src/chat/moments.js";
import { factsFor } from "../server/notifyFacts.js";
import { render } from "../server/email/templates.js";
import { playoffsCreation, roundDealVerdict } from "../server/playoffsClock.js";
import { recapPeriodId } from "../src/storage/hydrate.js";

/** A league to its champion: every round, before and after, with its write-ups. */
function season(format, seed, startRound = 1) {
  const rng = seededRng(seed);
  let s = newLeague(format, rng, startRound);
  let saved = null;
  const rounds = [];
  while (!s.playoffConfig.completed) {
    s = playGames(runSchemes(deal(s, rng), rng), rng);
    const before = s;
    const moves = before._meta.chatLog.at(-1).moves;
    s = finish(s, rng);
    const out = writeWeekRecaps({ before, after: s, moves, deckSeed: "seed" + seed, deckSaved: saved });
    saved = JSON.parse(JSON.stringify(out.deck));
    rounds.push({ before, after: s, moves, recaps: out.recaps, deck: saved });
  }
  return rounds;
}
const played = [
  ...[1, 2, 3, 4, 5, 6].map((n) => season([12, 8, 4, 2, 1], n)),
  ...[7, 8, 9].map((n) => season([8, 8, 4, 2, 1], n)),
  ...[10, 11].map((n) => season([5, 5, 3, 2, 1], n)),
  ...[12, 13, 14].map((n) => season([6, 6, 4, 2, 1], n, 2)),
];
const words = (r) => [r.headline, r.story, r.margin, r.mvp.note, r.dud && r.dud.note, ...r.notes.map((n) => n.title + " " + n.text)].join("\n");

describe("the write-ups", () => {
  it("say what the scoreboard says", () => {
    for (const rounds of played) for (const { before, after, recaps } of rounds) {
      const { rows } = projectPlayoffRound(before);
      expect(Object.keys(recaps).length).toBe(rows.length);
      const left = rows.filter((r) => r.through).length;
      for (const row of rows) {
        const r = recaps[row.teamId];
        expect(r).toMatchObject({ place: row.rank, of: rows.length, score: row.rawScore, all: before.teams.length });
        const want = isChampionship(before) ? (row.rank === 1 ? "champion" : "runnerup") : left === rows.length ? "carry" : row.through ? "through" : "out";
        expect(r.outcome).toBe(want);
        if (!after.playoffConfig.completed) expect(after.playoffConfig.activeTeamIds.includes(row.teamId)).toBe(want !== "out");
        /* Out means out for good: the place it names is the place in the final table. */
        if (want === "out") expect(r.story).toMatch(new RegExp("\\b" + row.rank + "(st|nd|rd|th)\\b.* " + before.teams.length + "|" + row.rank + "(st|nd|rd|th) place finish"));
      }
    }
  });

  it("never leave a blank, name the wrong game, or talk about weeks and standings", () => {
    for (const rounds of played) for (const { recaps } of rounds) for (const r of Object.values(recaps)) {
      const t = words(r);
      expect(t).not.toMatch(/\{\w+\}|undefined|null|NaN|s's\b/);
      expect(t).not.toMatch(/super bowl|standings|redraw|free agent|\bNFL\b/i);
      expect(t).not.toMatch(/left with nothing|empty-handed|this week|Week \d/i);
    }
  });

  it("only call a steal's points yours if he played, and never call a swap a steal", () => {
    let sat = 0, swaps = 0;
    for (const rounds of played) for (const { before, moves, recaps } of rounds) for (const m of moves) {
      if (m.type !== "steal" || m.skipped || !m.gotId) continue;
      const note = recaps[m.teamId].notes.find((n) => /Steal|Swap/.test(n.title));
      const started = Object.values(before.teams.find((t) => t.id === m.teamId).roster.starters).includes(m.gotId);
      if (note && !started) { sat++; expect(LINES.MOMENTS.STEAL_SAT.length).toBeGreaterThan(0); expect(note.text).toMatch(/bench|lineup|sat|seat|furniture/i); }
      if (note && m.swap) { swaps++; expect(note.title).toBe("Swap review"); expect(note.text).not.toMatch(/\bstole\b/); }
    }
    expect(sat).toBeGreaterThan(3);
    expect(swaps).toBeGreaterThan(0);
  });

  it("do not repeat a line while there are fresh ones", () => {
    for (const rounds of played) {
      const heads = rounds.flatMap(({ recaps }) => Object.values(recaps).map((r) => r.headline));
      expect(new Set(heads).size).toBe(heads.length);
      const jabs = rounds.flatMap(({ recaps }) => Object.values(recaps).map((r) => r.notes.at(-1).text));
      expect(new Set(jabs).size).toBe(jabs.length);
    }
  });

  it("keep the cut-line jokes to the last team in and the first team out", () => {
    let told = 0;
    for (const rounds of played) for (const { before, recaps } of rounds) for (const r of Object.values(recaps)) {
      const joke = r.notes.find((n) => n.title === "The cut line" || n.title === "Tiebreaker");
      if (!joke || isChampionship(before)) continue;
      told++;
      expect(r.place === r.left || r.place === r.left + 1).toBe(true);
    }
    expect(told).toBeGreaterThan(3);
  });

  it("read the same when a round is written again and nothing moved", () => {
    for (const { before, after, moves, recaps, deck } of played[0].concat(played[6])) {
      const again = writeWeekRecaps({ before: finishedRound(after, before.currentPeriod.number), after, moves, deckSeed: played[6].some((r) => r.before === before) ? "seed7" : "seed1", deckSaved: deck });
      expect(again.recaps).toEqual(recaps);
      expect(again.deck).toEqual(deck);
    }
  });
});

describe("the email that says how you finished", () => {
  it("puts the place in the subject, and tells everybody who played", () => {
    const seen = new Set();
    for (const rounds of played) for (const { after, before, recaps } of rounds) {
      const view = { ...after, _meta: { ...after._meta, seasonYear: 2026, recaps: { week: before.currentPeriod.number, byTeam: recaps } } };
      for (const t of after.teams) {
        const facts = factsFor("round_result", view, t.id);
        const r = recaps[t.id];
        if (!r) { expect(facts).toBeNull(); continue; }
        const mail = render("round_result", { ...facts, leagueName: "January", site: "https://x.test", unsubscribeUrl: "https://x.test/u" });
        seen.add(r.outcome);
        if (r.outcome === "out") expect(mail.subject).toMatch(new RegExp("out - .* finished " + r.place + "(st|nd|rd|th) of " + r.all));
        if (r.outcome === "through") expect(mail.text).toMatch(/Your new roster for the (Divisional|Conference|Championship) round is dealt Friday, (Jan 22|Jan 29|Feb 12) at 6am/);
        if (r.outcome === "champion") expect(mail.subject).toMatch(/Champion/);
        expect(mail.text + mail.subject).not.toMatch(/undefined|null|super bowl/i);
        expect(mail.text).toMatch(/Stop these emails/);
      }
    }
    expect([...seen].sort()).toEqual(["carry", "champion", "out", "runnerup", "through"]);
  });

  it("reads the write-ups of a playoffs league's last round, and a season's last week", () => {
    const s = [{ id: "s" }];
    const p = (id, type, number, phase) => ({ id, season_id: "s", type, number, phase });
    expect(recapPeriodId(s, [p("a", "playoff", 1, "finalized"), p("b", "playoff", 2, "dealt")])).toBe("a");
    expect(recapPeriodId(s, [p("w", "week", 14, "finalized"), p("a", "playoff", 1, "finalized")])).toBe("w");
  });
});

describe("the cut", () => {
  it("measures each team from the other side of the line", () => {
    for (const rounds of played) for (const { before } of rounds) {
      const { rows } = projectPlayoffRound(before);
      const left = rows.filter((r) => r.through).length;
      rows.forEach((r) => {
        if (left === rows.length) { expect(r.gap).toBeNull(); expect(cutWords(r)).toBe(""); return; }
        expect(r.gap).toBeCloseTo(r.total - rows[r.through ? left : left - 1].total, 5);
        expect(r.through ? r.gap >= 0 : r.gap <= 0).toBe(true);
      });
      expect(playoffsTable(before).rows.find((x) => x.teamId === rows[0].teamId).gap).toBe(rows[0].gap);
    }
    expect(cutWords({ through: true, gap: 5.1 })).toBe("5.1 above the line");
    expect(cutWords({ through: false, gap: -2.4 })).toBe("2.4 below the line");
    expect(cutWords({ through: false, gap: -2.4 }, { final: true })).toBe("2.4 behind");
    expect(cutWords({ through: false, gap: 0 })).toMatch(/tiebreaker/);
  });
});

describe("a league that starts in the Divisional round", () => {
  it("takes 5 to 8 teams, and nobody has gone home before it", () => {
    expect(playoffPresets(8, 2)).toEqual([[8, 8, 4, 2, 1]]);
    expect(playoffPresets(6, 2)).toEqual([[6, 6, 4, 2, 1], [6, 6, 3, 2, 1]]);
    for (const n of [5, 6, 7, 8]) for (const f of playoffPresets(n, 2)) expect(playoffFormatProblem(f, 2)).toBeNull();
    expect(playoffFormatProblem([9, 9, 4, 2, 1], 2)).toMatch(/at most 8/);
    expect(playoffFormatProblem([8, 6, 4, 2, 1], 2)).toMatch(/before the league starts/);
    const rounds = played.at(-1);
    expect(rounds.map((r) => r.before.currentPeriod.name)).toEqual(["Divisional", "Conference", "Championship"]);
    expect(roundsOf(rounds[0].before).length).toBe(3);
    expect(Object.keys(rounds[0].recaps).length).toBe(6);
  });

  it("is open until its deal, and a Wild Card league short of teams moves into it", () => {
    const weekStarts = { 18: "2027-01-09T21:30:00Z" };
    const at = (now) => playoffsCreation({ weekStarts, now: Date.parse(now), tz: "America/New_York", opensAt: 0 });
    expect(at("2027-01-10T12:00:00Z").rounds.map((r) => r.number)).toEqual([1, 2]);
    expect(at("2027-01-15T12:00:00Z")).toMatchObject({ open: true, rounds: [{ number: 2, dealsAt: Date.parse("2027-01-22T11:00:00Z") }] });
    expect(at("2027-01-22T12:00:00Z")).toMatchObject({ open: false, rounds: [] });
    const known = { ...weekStarts, 19: "2027-01-16T21:30:00Z", 20: "2027-01-23T21:30:00Z" };
    const ask = (number, teamCount, now, startRound = 1) => roundDealVerdict({ period: { type: "playoff", number, phase: "pre-deal" }, teamCount, weekStarts: known, now: Date.parse(now), tz: "America/New_York", startRound }).act;
    expect(ask(1, 4, "2027-01-15T12:00:00Z")).toBe("wait");
    expect(ask(1, 5, "2027-01-15T12:00:00Z")).toBe("deal");
    expect(ask(1, 4, "2027-01-16T22:00:00Z")).toBe("push");
    expect(ask(2, 4, "2027-01-22T12:00:00Z", 2)).toBe("wait");
    expect(ask(2, 4, "2027-01-23T22:00:00Z", 2)).toBe("wait");
    /* Later rounds have fewer teams and are never short. */
    expect(ask(3, 4, "2027-01-29T12:00:00Z", 2)).not.toBe("push");
  });
});

describe("swaps in Chat", () => {
  it("are one card a pair, and never a steal", () => {
    let pairs = 0;
    for (const rounds of played) for (const { before, moves } of rounds) {
      const state = { ...before, _meta: { ...before._meta, chatLog: before._meta.chatLog.map((e) => ({ ...e, dealtAt: "2027-01-15T11:00:00Z", schemesAt: "2027-01-16T08:00:00Z" })) } };
      const label = before.currentPeriod.number;
      const cards = chatMoments(state).filter((m) => m.kind === "swap" && m.id.includes("-" + label + "-"));
      const got = cards.flatMap((c) => [c.playerId, c.backId].filter(Boolean)).sort();
      expect(got).toEqual(moves.filter((m) => m.type === "steal" && m.swap).map((m) => m.gotId).sort());
      pairs += cards.filter((c) => c.backId).length;
      const stolen = chatMoments(state).filter((m) => m.kind === "steal").map((m) => m.playerId);
      expect(got.some((id) => stolen.includes(id))).toBe(false);
    }
    expect(pairs).toBeGreaterThan(0);
  });
});
