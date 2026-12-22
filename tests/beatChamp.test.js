/**
 * Beat the Champ (Scott, 2026-12-22) - the homepage's quick game.
 *
 * The rules (src/champ/engine.js), the games they are dealt from, what the device
 * remembers, and the screen rendered to markup. No DOM, no stack, no network.
 */
import { afterEach, beforeEach, describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import data from "../src/champ/games.json";
import {
  POSITIONS, STEP, bestFive, block, buildPool, canSwap, deal, lockIn, longDate, redraw, statLine, steal, sum,
  swapLineup, teamName,
} from "../src/champ/engine.js";
import { seededRng } from "../src/engine/rng.js";
import { addResult, champRulesSeen, EMPTY_RECORD, markChampRulesSeen, readChampRecord, saveChampRecord } from "../src/storage/champRecord.js";
import { BeatTheChamp, ChampCard, champBestLine } from "../src/components/beatChamp.jsx";
import { LandingScreen } from "../src/components/LandingScreen.jsx";

const pool = buildPool(data);
const HANDS = 150;
const hands = Array.from({ length: HANDS }, (_, i) => deal(pool, { rng: seededRng(1000 + i) }));

/* The four right calls, with no redraw: what a perfect player would do. */
function playRight(g) {
  let best = null;
  g.mine.forEach((m, i) => g.champ.forEach((c, j) => {
    if (m.pos === c.pos && (!best || c.pts - m.pts > best.gain)) best = { gain: c.pts - m.pts, i, j };
  }));
  let s = redraw(steal(g, best.i, best.j), null, pool);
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

  it("is always winnable with four right calls, by no more than 5 points", () => {
    for (const g of hands) {
      const { result } = playRight(g);
      expect(result.sweep).toBe(true);
      expect(result.win).toBe(true);
      expect(result.mine - result.theirs).toBeLessThan(5.05);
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
      let s = redraw(steal(g, same[any(2)], j), null, pool);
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
    expect(redraw(s, null, pool).log.drop).toBeUndefined();
  });

  it("lets the Champ take your best open player, never the blocked or stolen one", () => {
    for (const h of hands) {
      const s = redraw(steal(h, at(h.mine, "QB"), at(h.champ, "QB")), null, pool);
      const i = at(s.mine, "WR");
      const b = block(s, i);
      expect(b.log.lost).not.toBe(s.mine[i]);
      expect(b.log.lost).not.toBe(s.log.got);
      const open = s.mine.filter((c) => c !== s.mine[i] && c !== s.log.got);
      expect(b.log.lost.pts).toBe(Math.max(...open.map((c) => c.pts)));
      expect(b.log.back.pos).toBe(b.log.lost.pos);
      expect(b.mine.length).toBe(8);
    }
  });

  it("keeps QBs out of the FLEX and refuses moves out of turn", () => {
    expect(block(g, 0).error).toBeTruthy();
    expect(lockIn(g).error).toBeTruthy();
    let s = redraw(steal(g, at(g.mine, "QB"), at(g.champ, "QB")), null, pool);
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
      log: { got: g.mine[0], gave: g.mine[0], best: { gain: 0 }, block: g.mine[1], lost: g.mine[1] } };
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
