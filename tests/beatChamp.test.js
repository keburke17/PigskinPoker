/**
 * Beat the Champ (Scott, 2026-12-22) - the homepage's quick game.
 *
 * The rules (src/champ/engine.js), the games they are dealt from, what the device
 * remembers, and the screen rendered to markup. No DOM, no stack, no network.
 */
import { afterEach, beforeEach, describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import data from "../src/champ/games.js";
import {
  POSITIONS, STEP, bestFive, block, buildPool, canSwap, deal, gameFromIds, lockIn, longDate, redraw, replay, setStarters,
  statLine, steal, sum, swapLineup, teamName,
} from "../src/champ/engine.js";
import { seededRng } from "../src/engine/rng.js";
import {
  addResult, champRulesSeen, EMPTY_RECORD, keepWaiting, markChampRulesSeen, readChampRecord, readWaitingHands, saveChampRecord,
  saveWaitingHands,
} from "../src/storage/champRecord.js";
import { clubsFor, dayBefore, lineupWords, newClub, untilReset } from "../src/champ/board.js";
import { DOUBTS, checkUsername, usernameDoubt, usernameKey } from "../src/champ/username.js";
import { ClubBanner, Clubs } from "../src/components/champClubs.jsx";
import { TrophyCase } from "../src/components/offseason.jsx";
import { BeatTheChamp, ChampCard, boardWords, champBestLine } from "../src/components/beatChamp.jsx";
import { LandingScreen } from "../src/components/LandingScreen.jsx";

const pool = buildPool(data);
const HANDS = 150;
const hands = Array.from({ length: HANDS }, (_, i) => deal(pool, { rng: seededRng(1000 + i) }));

/* A redraw of the lowest player left, or of the one at `at`. */
const openTo = (s) => s.mine.filter((c) => c !== s.log.got);
const redrawLow = (s, rng = seededRng(3)) => redraw(s, s.mine.indexOf(openTo(s).reduce((a, b) => (b.pts < a.pts ? b : a))), pool, rng);

/* The four right calls: what a perfect player would do. */
function playRight(g, rng) {
  let best = null;
  g.mine.forEach((m, i) => g.champ.forEach((c, j) => {
    if (m.pos === c.pos && (!best || c.pts - m.pts > best.gain)) best = { gain: c.pts - m.pts, i, j };
  }));
  let s = redrawLow(steal(g, best.i, best.j), rng);
  const open = s.mine.filter((c) => c !== s.log.got);
  s = block(s, s.mine.indexOf(open.reduce((a, b) => (b.pts > a.pts ? b : a))));
  const five = bestFive(s.mine);
  return lockIn({ ...s, mine: [...five, ...s.mine.filter((c) => !five.includes(c))] });
}

describe("the games it is dealt from", () => {
  it("adds up every card's points from its own stat line", () => {
    const wrong = pool.cards.filter(({ stats: s, pts }) => {
      const p = s.passYds / 25 + s.passTd * 4 + s.rushYds / 10 + s.rushTd * 6 + s.recYds / 10 + s.recTd * 6;
      return Math.abs(p - pts) > 0.051;
    });
    expect(wrong).toEqual([]);
  });

  it("knows every team, stadium and date, and is plain ASCII", () => {
    for (const c of pool.cards) {
      expect(POSITIONS).toContain(c.pos);
      expect(teamName(c.team)).not.toBe(c.team);
      expect(teamName(c.opp)).not.toBe(c.opp);
      if (!c.stadium || !/^\d{4}-\d\d-\d\d$/.test(c.date)) throw new Error("bad card " + JSON.stringify(c));
    }
    expect(JSON.stringify(data)).toMatch(/^[\x20-\x7e]*$/);
    expect(pool.cards.filter((c) => c.story).length).toBe(119);
  });
});

describe("the deal", () => {
  it("gives each side two at every position, sixteen different players, flex filled legally", () => {
    for (const g of hands) {
      for (const squad of [g.mine, g.champ]) {
        for (const p of POSITIONS) expect(squad.filter((c) => c.pos === p).length).toBe(2);
      }
      expect(new Set([...g.mine, ...g.champ].map((c) => c.name)).size).toBe(16);
      expect(g.mine.slice(0, 4).map((c) => c.pos)).toEqual(POSITIONS);
      expect(g.mine[4].pos).not.toBe("QB");
    }
  });

  /* Scott, 2026-12-24: "the redraw steal and block should never be skipped by the player
   * in order to beat the Champ." So the right calls win whoever the redraw brings. */
  it("is always won by four right calls, a redraw one of them, whoever it brings", () => {
    for (const g of hands) {
      for (let i = 0; i < 8; i++) {
        const { result, log } = playRight(g, seededRng(i));
        expect(log.drawn).not.toBe(log.drop);
        expect(result.sweep).toBe(true);
        expect(result.win).toBe(true);
      }
    }
  });

  it("is hard: tapping at random almost never wins", () => {
    const rng = seededRng(7);
    const any = (n) => Math.floor(rng() * n);
    let won = 0;
    const N = 400;
    for (let k = 0; k < N; k++) {
      const g = hands[k % HANDS];
      const j = any(8);
      const same = g.mine.map((c, i) => i).filter((i) => g.mine[i].pos === g.champ[j].pos);
      let s = steal(g, same[any(2)], j);
      s = redraw(s, s.mine.indexOf(openTo(s)[any(7)]), pool, rng);
      const open = s.mine.map((c, i) => i).filter((i) => s.mine[i] !== s.log.got);
      s = block(s, open[any(open.length)]);
      if (lockIn(s).result.win) won++;
    }
    expect(won / N).toBeLessThan(0.05);
  });

  it("does not bring back anybody from the last three deals", () => {
    const rng = seededRng(42);
    let recent = [];
    const dealt = [];
    for (let i = 0; i < 12; i++) {
      const g = deal(pool, { recent, rng });
      recent = g.recent;
      const names = [...g.mine, ...g.champ].map((c) => c.name);
      for (const old of dealt.slice(-3)) expect(names.filter((n) => old.has(n))).toEqual([]);
      dealt.push(new Set(names));
    }
    expect(recent.length).toBe(3);
  });
});

describe("the moves", () => {
  const g = hands[0];
  const at = (squad, pos) => squad.findIndex((c) => c.pos === pos);

  it("steals like for like, and changes nothing it was handed", () => {
    const before = JSON.stringify(g);
    const s = steal(g, at(g.mine, "WR"), at(g.champ, "WR"));
    expect(s.mine).toContain(s.log.got);
    expect(s.champ).toContain(s.log.gave);
    expect(steal(g, at(g.mine, "WR"), at(g.champ, "TE")).error).toBeTruthy();
    expect(JSON.stringify(g)).toBe(before);
  });

  it("redraws a new player at the same position, and never the one you stole", () => {
    const s = steal(g, at(g.mine, "RB"), at(g.champ, "RB"));
    expect(redraw(s, s.mine.indexOf(s.log.got), pool).error).toBeTruthy();
    for (let i = 0; i < 30; i++) {
      const r = redraw(s, at(s.mine, "TE"), pool, seededRng(i));
      expect(r.log.drawn.pos).toBe("TE");
      expect([...g.mine, ...g.champ].map((c) => c.name)).not.toContain(r.log.drawn.name);
    }
  });

  it("has no skipping the redraw", () => {
    const s = steal(g, at(g.mine, "RB"), at(g.champ, "RB"));
    for (const none of [null, undefined, -1]) expect(redraw(s, none, pool).error).toBeTruthy();
    expect(block(s, 0).error).toBeTruthy();
    const five = g.mine.slice(0, 5).map((c) => c.id);
    expect(replay(g, { give: 0, take: g.champ.findIndex((c) => c.pos === "QB"), block: 1, lineup: five }).error).toBeTruthy();
  });

  it("calls a redraw right when it paid off, or when you sent back your lowest", () => {
    for (const h of hands.slice(0, 40)) {
      const s = steal(h, at(h.mine, "WR"), at(h.champ, "WR"));
      const low = Math.min(...openTo(s).map((c) => c.pts));
      s.mine.forEach((c, i) => {
        if (c === s.log.got) return;
        const d = redraw(s, i, pool, seededRng(i));
        const { calls } = lockIn(block(d, d.mine.findIndex((x) => x !== d.log.got))).result;
        expect(calls.redraw).toBe(d.log.drawn.pts >= c.pts || c.pts === low);
      });
    }  });

  /* Scott, 2026-12-22: "he takes anyone you don't block", bigger games likelier, and "I
   * don't want to receive the player I dropped from a steal back ever". */
  it("lets the Champ take anybody open, and never hands back the player you gave him", () => {
    const took = { QB: 0, RB: 0, WR: 0, TE: 0 };
    let best = 0, plays = 0;
    for (const h of hands) {
      for (let give = 0; give < 8; give++) for (let take = 0; take < 8; take++) {
        if (h.mine[give].pos !== h.champ[take].pos) continue;
        const s = redrawLow(steal(h, give, take));
        for (let i = 0; i < 8; i++) {
          if (s.mine[i] === s.log.got) continue;
          const b = block(s, i);
          const open = s.mine.filter((c) => c !== s.mine[i] && c !== s.log.got);
          expect(open).toContain(b.log.lost);
          expect(b.log.back).not.toBe(s.log.gave);
          expect(s.champ).toContain(b.log.back);
          plays++;
          took[b.log.lost.pos]++;
          if (b.log.lost.pts === Math.max(...open.map((c) => c.pts))) best++;
          // The same cards and moves get the same answer, whatever order they sit in.
          const turned = { ...s, mine: [...s.mine].reverse(), champ: [...s.champ].reverse() };
          const again = block(turned, 7 - i);
          expect([again.log.lost, again.log.back]).toEqual([b.log.lost, b.log.back]);
        }
      }
    }
    // Drawn to your best, but not every time; every position goes, and none takes over.
    expect(best / plays).toBeGreaterThan(0.3);
    expect(best / plays).toBeLessThan(0.65);
    for (const p of POSITIONS) {
      expect(took[p] / plays).toBeGreaterThan(0.12);
      expect(took[p] / plays).toBeLessThan(0.42);
    }
  });

  it("calls a block right when it is your best, whoever the Champ went for", () => {
    for (const h of hands.slice(0, 40)) {
      const s = redrawLow(steal(h, at(h.mine, "WR"), at(h.champ, "WR")));
      const open = s.mine.filter((c) => c !== s.log.got).sort((a, b) => b.pts - a.pts);
      const call = (c) => lockIn(block(s, s.mine.indexOf(c))).result.calls.block;
      expect(call(open[0])).toBe(true);
      expect(call(open[6])).toBe(open[6].pts === open[0].pts);
    }
  });

  it("keeps the blocked and stolen players safe, and both squads at eight", () => {
    for (const h of hands) {
      const s = redrawLow(steal(h, at(h.mine, "QB"), at(h.champ, "QB")));
      const i = at(s.mine, "WR");
      const b = block(s, i);
      expect(b.log.lost).not.toBe(s.mine[i]);
      expect(b.log.lost).not.toBe(s.log.got);
      expect(b.log.back.pos).toBe(b.log.lost.pos);
      expect(b.mine.length).toBe(8);
    }
  });

  it("keeps QBs out of the FLEX and refuses moves out of turn", () => {
    expect(block(g, 0).error).toBeTruthy();
    expect(lockIn(g).error).toBeTruthy();
    let s = redrawLow(steal(g, at(g.mine, "QB"), at(g.champ, "QB")));
    s = block(s, at(s.mine, "RB"));
    const benchQb = s.mine.findIndex((c, i) => i > 4 && c.pos === "QB");
    expect(canSwap(s, 4, benchQb)).toBe(false);
    expect(swapLineup(s, 4, benchQb).error).toBeTruthy();
    expect(canSwap(s, 0, benchQb)).toBe(true);
    expect(swapLineup(s, 0, benchQb).mine[benchQb]).toBe(s.mine[0]);
  });

  it("gives a tie to the Champ", () => {
    const five = bestFive(g.mine);
    const flat = { ...g, step: STEP.LINEUP, mine: [...five, ...g.mine.filter((c) => !five.includes(c))], champ: g.mine,
      log: { got: g.mine[0], gave: g.mine[0], best: { gain: 0 }, drop: g.mine[2], drawn: g.mine[2], low: g.mine[2], block: g.mine[1], top: g.mine[1], lost: g.mine[1] } };
    const { result } = lockIn(flat);
    expect(result.tie).toBe(true);
    expect(result.win).toBe(false);
    expect(result.mine).toBe(sum(result.you));
  });
});

describe("the words", () => {
  it("writes a stat line and a date as a person would", () => {
    const s = { passYds: 0, passTd: 0, rushYds: 218, rushTd: 5, recYds: 36, recTd: 1 };
    expect(statLine({ stats: s })).toBe("218 rushing yards and 5 TDs, 36 receiving yards and 1 TD");
    expect(longDate("2003-12-07")).toBe("Sunday, December 7, 2003");
  });
});

describe("what the device remembers", () => {
  const original = globalThis.localStorage;
  beforeEach(() => {
    const m = new Map();
    globalThis.localStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  });
  afterEach(() => { globalThis.localStorage = original; });

  it("counts wins and the streak, and keeps the best score win or lose", () => {
    let r = EMPTY_RECORD;
    r = addResult(r, { mine: 120.4, win: true });
    r = addResult(r, { mine: 101, win: true });
    expect(r).toEqual({ played: 2, won: 2, streak: 2, best: 120.4 });
    r = addResult(r, { mine: 125.1, win: false });
    expect(r).toEqual({ played: 3, won: 2, streak: 0, best: 125.1 });
    saveChampRecord(r);
    expect(readChampRecord()).toEqual(r);
    expect(champBestLine(r)).toBe("Your best: 125.1. Won 2 of 3.");
  });

  it("starts clean from nothing, garbage, or no storage at all", () => {
    expect(readChampRecord()).toEqual(EMPTY_RECORD);
    globalThis.localStorage.setItem("pigskin_champ_record_v1", '{"played":"x","best":null}');
    expect(readChampRecord()).toEqual(EMPTY_RECORD);
    globalThis.localStorage.setItem("pigskin_champ_record_v1", "nope");
    expect(readChampRecord()).toEqual(EMPTY_RECORD);
    globalThis.localStorage = undefined;
    expect(readChampRecord()).toEqual(EMPTY_RECORD);
    expect(champRulesSeen()).toBe(false);
  });

  it("shows the rules box until it has been read once", () => {
    const draw = () => renderToStaticMarkup(React.createElement(BeatTheChamp, { onHome: () => {} }));
    expect(draw()).toContain("I understand");
    markChampRulesSeen();
    expect(draw()).not.toContain("I understand");
  });

  it("puts your best on the homepage card once you have played", () => {
    const draw = () => renderToStaticMarkup(React.createElement(ChampCard, { onPlay: () => {} }));
    expect(draw()).not.toContain("Your best");
    saveChampRecord({ played: 4, won: 1, streak: 0, best: 118 });
    expect(draw()).toContain("Your best: 118.0. Won 1 of 4.");
  });
});

describe("the homepage", () => {
  const props = { leagues: [], leaguesLoading: false, onPlayChamp: () => {}, setError: () => {}, error: null };
  const draw = (account) => renderToStaticMarkup(React.createElement(LandingScreen, { ...props, account }));

  it("offers it first to a visitor, with no sign-in", () => {
    const html = draw(null);
    expect(html).toContain('aria-label="Play Beat the Champ"');
    expect(html.indexOf("Beat the Champ")).toBeLessThan(html.indexOf("Sign In / Create Account"));
  });

  it("puts it under your own leagues once you are signed in", () => {
    const html = draw({ email: "scott@example.com" });
    expect(html.indexOf("My Leagues")).toBeLessThan(html.indexOf("Beat the Champ"));
    expect(html.indexOf("Beat the Champ")).toBeLessThan(html.indexOf("Start a Game"));
  });
});

/* The leaderboard (server/champ.js) scores a hand by playing it again from the taps. The
 * tables, the sign-in and the board itself are tests/champDb.test.js. */
describe("the leaderboard's half of the rules", () => {
  const ids = (g) => ({ mine: g.mine.map((c) => c.id), champ: g.champ.map((c) => c.id) });

  it("plays a hand again from its moves and gets the same score", () => {
    for (let i = 0; i < 60; i++) {
      const rng = seededRng(5000 + i);
      const g = hands[i];
      let give = null, take = null;
      g.mine.forEach((m, a) => g.champ.forEach((c, b) => { if (give == null && m.pos === c.pos) { give = a; take = b; } }));
      const stolen = steal(g, give, take);
      const open = (s) => s.mine.findIndex((c) => c !== stolen.log.got && c !== s.log.drew);
      const drop = open(stolen);
      const drew = redraw(stolen, drop, pool, rng);
      const blockAt = open(drew);
      const five = bestFive(block(drew, blockAt).mine);
      const played = lockIn(setStarters(block(drew, blockAt), five.map((c) => c.id))).result;
      const again = replay(gameFromIds(pool, ids(g)), {
        give, take, drop, drawn: drew.mine[drop], block: blockAt, lineup: five.map((c) => c.id),
      });
      expect(again.error).toBeUndefined();
      expect(again.result).toMatchObject({ mine: played.mine, champ: played.champ, win: played.win, sweep: played.sweep });
    }
  });

  it("refuses moves the game would refuse", () => {
    const g = hands[0];
    const five = g.mine.slice(0, 5).map((c) => c.id);
    for (const m of [{}, { give: 0, take: 99, block: 1, lineup: five }, { give: "0", take: 0, block: 1, lineup: five }]) {
      expect(replay(g, m).error).toBeTruthy();
    }
    expect(gameFromIds(pool, { mine: [1, 2], champ: [3] })).toBeNull();
    expect(gameFromIds(pool, { mine: Array(8).fill(1e9), champ: Array(8).fill(0) })).toBeNull();
  });

  it("counts down to midnight in New York and steps a day back by the calendar", () => {
    expect(untilReset(Date.parse("2026-12-22T17:00:00Z"))).toBe("12h 0m");
    expect(untilReset(Date.parse("2026-12-23T04:59:00Z"))).toBe("0h 1m");
    expect(untilReset(Date.parse("2026-07-01T03:30:00Z"))).toBe("0h 30m");
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
    expect(dayBefore("2026-03-09")).toBe("2026-03-08");
    expect(lineupWords([{ n: "Josh Allen", y: 2024 }, { n: "Clinton Portis", y: 2003 }])).toBe("Josh Allen '24, Clinton Portis '03");
  });

  it("keeps only the hands worth claiming: the best, and the day's best win", () => {
    const h = (id, mine, win, day = "2026-12-22") => ({ id, mine, win, day });
    let list = [];
    for (const x of [h("a", 90, true), h("b", 120, false), h("c", 95, true), h("d", 80, true)]) list = keepWaiting(list, x);
    expect(list.map((x) => x.id)).toEqual(["b", "c"]);
    expect(keepWaiting(list, h("e", 70, true, "2026-12-23")).map((x) => x.id)).toEqual(["b", "e"]);
  });

  it("remembers them on the device, and shrugs at junk", () => {
    const had = globalThis.localStorage;
    const kept = new Map();
    globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
    try {
      expect(readWaitingHands()).toEqual([]);
      saveWaitingHands([{ id: "a", mine: 90, win: true, day: "2026-12-22" }]);
      expect(readWaitingHands()).toHaveLength(1);
      kept.set("pigskin_champ_waiting_v1", '[null,{"id":4},"x"]');
      expect(readWaitingHands()).toEqual([]);
    } finally {
      globalThis.localStorage = had;
    }
  });

  it("mentions the board only after a win, and only when there is one", () => {
    const win = { win: true, mine: 100.7 };
    const base = { result: win, signedIn: true, handId: "h", boardUp: true, sent: { win: true, me: { place: 3, score: 100.7 } } };
    expect(boardWords(base)).toBe(" That puts you at number 3 today.");
    expect(boardWords({ ...base, sent: { win: true, me: { place: 2, score: 120 } } })).toBe(" Your best today is still 120.0, number 2.");
    expect(boardWords({ ...base, sent: "failed" })).toContain("did not reach");
    expect(boardWords({ ...base, handId: null })).toContain("could not be reached");
    for (const none of [{ boardUp: false }, { result: { win: false, mine: 90 } }, { signedIn: false, sent: { win: true, me: null } }]) {
      expect(boardWords({ ...base, ...none })).toBe("");
    }
  });

  it("shows the best score ever in the trophy case, and nothing for somebody who has not played", () => {
    const draw = (champ) => renderToStaticMarkup(React.createElement(TrophyCase, { trophies: [], stats: null, champ }));
    expect(draw({ score: 118, win: true, lineup: [{ n: "Josh Allen", y: 2024, pts: 30 }] })).toContain("Personal best: 118.0");
    expect(draw(null)).not.toContain("Personal best");
  });
});

describe("the clubs", () => {
  const marks = (best) => clubsFor(best).map((c) => c.at + (c.won ? "!" : ""));
  const html = (el, props) => renderToStaticMarkup(React.createElement(el, props));

  it("puts a best score in every club it reaches, and keeps the 175 a secret until then", () => {
    expect(marks(0)).toEqual(["110", "130", "150"]);
    expect(marks(109.9)).toEqual(["110", "130", "150"]);
    expect(marks(110)).toEqual(["110!", "130", "150"]);
    expect(marks(174.9)).toEqual(["110!", "130!", "150!"]);
    expect(marks(175)).toEqual(["110!", "130!", "150!", "175!"]);
  });

  it("tells you once, about the highest one you have just reached", () => {
    expect(newClub(0, 109.9)).toBeNull();
    expect(newClub(0, 110)?.at).toBe(110);
    expect(newClub(112, 128)).toBeNull();
    expect(newClub(112, 151)?.at).toBe(150);
    expect(newClub(160, 120)).toBeNull();
    expect(newClub(160, 180)).toMatchObject({ at: 175, secret: true });
  });

  it("shows the ones still to get on your own trophy case only, and never the secret", () => {
    const champ = { score: 131, win: false, lineup: [] };
    const mine = html(TrophyCase, { champ, mine: true });
    const theirs = html(TrophyCase, { champ });
    expect(mine).toContain("150 Club");
    expect(mine).not.toContain("175");
    expect(theirs).toContain("130 Club");
    expect(theirs).not.toContain("150");
    expect(html(TrophyCase, { champ: { ...champ, score: 176 } })).toContain("175 Club");
    expect(html(Clubs, { best: 80 })).toBe("");
  });

  it("says it is in your trophy case only when it is", () => {
    const say = (p) => html(ClubBanner, { club: { at: 110 }, ...p });
    expect(html(ClubBanner, { club: null })).toBe("");
    expect(say({ signedIn: true, saved: true })).toContain("It is in your trophy case");
    expect(say({ saved: true })).toContain("Sign in and it goes in your trophy case");
    expect(say({ signedIn: true })).not.toContain("trophy case");
  });
});

describe("usernames on the leaderboard", () => {
  const ok = (n) => !checkUsername(n).error;

  it("takes ordinary names, including ones with a rude word's letters in them", () => {
    const fine = ["SteveSmith89", "Big Mike", "TD_Machine", "Hancock", "Bass Player", "Dickerson29", "Vandyke", "Peacock", "Titans4Life",
      "Mississippi", "Class of 99", "Nigel", "Night Owl", "Essex", "Shell", "Scrappy", "Raccoon", "Josh Ito", "Cumberland", "Grape Ape",
      "Assassin", "Analyst", "Hoosier", "49ers Fan", "Fagan", "Spicy Wings", "Cocktail", "Dolphins", "A1 Sauce", "Swank", "Therapist1"];
    expect(fine.filter((n) => !ok(n))).toEqual([]);
  });

  it("refuses swearing and slurs, whole, buried, spaced out, stretched or in numbers", () => {
    const enc = ["ZnVjaw", "RnVja0Zhbg", "ZnV1dXVjaw", "Zl91X2Nfaw", "Zl91IGNr", "c2gxdA", "U0gxVEhlYWQ", "YjF0Y2g", "QmlnQXNzQm9i", "YTU1aG9sZQ", "YSBz IHM",
      "RGljayBQaWM", "bjFnZ2E", "TklHR0E5OQ", "QmlnRmFnQm9i", "ZmE5OTB0", "UmV0YXJkMQ", "czF1dA", "RGFtbiBTb24", "S0tLIEZhbg", "UHVzc3lDYXQ", "aGl0bGVyODg", "VGl0cyBNY0dlZQ"];
    const rude = enc.map((s) => Buffer.from(s, "base64").toString("utf8"));
    expect(rude.filter(ok)).toEqual([]);
  });

  it("lets a doubtful one through with a reason to look at it, and leaves ordinary football names alone", () => {
    const enc = ["TWlrZSBIdW50", "UGh1ayBV", "ZnZjayBvZmY", "S3VudA", "QmVuIERvdmVy", "U2h5dA", "QmljaA", "QXNzbWFu", "UmV0YWQ", "SmV3IEhhdGVy", "S2xhbnNtYW4"];
    for (const name of enc.map((s) => Buffer.from(s, "base64").toString("utf8"))) {
      expect([name, checkUsername(name).error]).toEqual([name, undefined]);
      expect(Object.values(DOUBTS)).toContain(usernameDoubt(name));
    }
    const fine = ["SteveSmith89", "Big Mike", "TD_Machine", "Hancock", "Bass Player", "Titans4Life", "Class of 99", "Nigel", "Pass Rush",
      "Punt God", "Lucky Duck", "Buck Nasty", "Kicker King", "ShipIt", "Shutdown", "Hail Mary", "Chuck D", "Bills Mafia", "Raccoon", "Dice",
      "Coach K", "Shot Caller", "The Butler", "Vandyke", "Night Owl", "Jewell", "Fly Eagles Fly"];
    expect(fine.filter((n) => usernameDoubt(n))).toEqual([]);
  });

  it("holds the length, the characters and the names that would pass for ours", () => {
    for (const n of ["", "ab", "a_-", "123456", "sixteen letters!", "abcdefghijklmnop", "hi@there.com", "<b>bob</b>", "The Champ", "Admin", "Week2Week", null]) expect(ok(n)).toBe(false);
    expect(checkUsername("  Big   Mike ")).toEqual({ name: "Big Mike", key: "bigmike" });
    expect(usernameKey("Steve_99")).toBe(usernameKey("steve 99"));
  });
});
