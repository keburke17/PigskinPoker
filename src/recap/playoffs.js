/* Grab Bag - Playoffs: the round's write-up (Scott, 2026-12-30). The weekly recap's format
 * and its deck, with a knockout game's facts: who went through and who went home instead of
 * a standings move, a Block and a Steal in one round, trades that go both ways.
 *
 * ACCURATE FIRST. Every fact comes off the same rows the finalize ranked, so the write-up
 * and the scoreboard cannot disagree; a player's points are only called yours if he was in
 * your lineup; and a round re-scored by a stat correction is written again (rewriteRound).
 */

import {
  FINAL_ROUND, computeStarterPoints, playoffRoundName, projectPlayoffRound, roundPoints,
} from "../engine/index.js";
import { gatherFacts, scoreOf, startingSlot } from "./facts.js";
import * as L from "./lines.js";
import { HEADLINES, JABS, MOMENTS, NEXT, OPENERS, fitsARound } from "./playoffLines.js";
import { f, fill, makeDeck, ord } from "./write.js";

const CLOSE = 3;

/** One team's finished round, as facts. `rows` is the round's ranking. */
export function playoffFacts(before, after, rows, moves, teamId) {
  const base = gatherFacts(before, after, null, teamId);
  const mine = rows.find((r) => r.teamId === teamId);
  if (!base || !mine) return null;
  const round = before.currentPeriod.number;
  const final = round === FINAL_ROUND;
  const left = rows.filter((r) => r.through).length;
  const cut = left < rows.length;
  const nameOf = (id) => (before.teams.find((t) => t.id === id) || {}).name || null;
  const lineRow = cut ? rows[mine.through ? left : left - 1] : null;
  const starts = (id, team) => { const at = startingSlot(before, id); return Boolean(at && at.team.id === team); };
  const all = moves || [];

  const mySteal = all.find((m) => m.type === "steal" && m.teamId === teamId && m.gotId && !m.skipped);
  const steal = mySteal && {
    swap: Boolean(mySteal.swap), second: Boolean(mySteal.second), pos: mySteal.position,
    got: scoreOf(before, mySteal.gotId), dropped: scoreOf(before, mySteal.playerId),
    from: nameOf(mySteal.fromTeamId), started: starts(mySteal.gotId, teamId),
  };
  /* Who took one of mine. A swap is not a robbery - I gave that player up - and in a final
   * where both teams wanted the same spot there was one trade, told as my steal. */
  const theft = all.find((m) => m.type === "steal" && m.fromTeamId === teamId && !m.swap && !m.same && m.gotId && !m.skipped);
  const robbed = theft && {
    ...scoreOf(before, theft.gotId), thief: nameOf(theft.teamId), started: starts(theft.gotId, theft.teamId),
    back: scoreOf(before, theft.playerId),
  };
  const myBlock = all.find((m) => m.type === "block" && m.teamId === teamId);
  const block = myBlock && {
    player: scoreOf(before, myBlock.playerId),
    /* First choices are counted when schemes run; a second choice that landed on the same
     * position was after him too. In the final a block stops one spot, not a position. */
    attempts: (myBlock.attempts || 0) + all.filter((m) => m.second && m.teamId !== teamId && m.position === myBlock.position).length,
    saved: all.some((m) => m.teamId !== teamId && m.blockedSpot),
  };

  const coachSlot = before.teams.find((t) => t.id === teamId).roster.starters.Coach;
  const coachWin = coachSlot ? computeStarterPoints(before, { result: "Win" }, "Coach") - (base.coach ? base.coach.pts : 0) : 0;
  const short = cut && !mine.through ? -mine.gap : null;
  return {
    ...base,
    round, final, cut, left,
    roundName: playoffRoundName(round),
    next: final ? null : playoffRoundName(round + 1),
    place: mine.rank, of: rows.length, all: before.teams.length,
    score: mine.rawScore, total: mine.total, carries: mine.carries,
    outcome: final ? (mine.rank === 1 ? "champion" : "runnerup") : !cut ? "carry" : mine.through ? "through" : "out",
    gap: mine.gap, line: lineRow ? lineRow.teamName : null,
    roundTop: rows.reduce((a, r) => (r.rawScore > a.rawScore ? r : a), rows[0]),
    low: rows.reduce((a, r) => (r.rawScore < a.rawScore ? r : a), rows[0]),
    other: final ? rows.find((r) => r.teamId !== teamId) : null,
    gone: rows.filter((r) => !r.through).map((r) => r.teamName),
    steal: steal || null,
    robbed: robbed || null,
    block: block || null,
    swapSaves: Boolean(short != null && base.swap && base.swap.gain > short),
    coachSaves: Boolean(short != null && short > 0 && base.coach && base.coach.result === "Loss" && coachWin > short),
  };
}

const list = (names) => (names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1]);

/** Facts in, write-up out - the pop-up's shape (src/components/weeklyRecap.jsx). */
export function writePlayoffRecap(fx, deck) {
  /* A shared list goes through the filter, under its own deck name. */
  const shared = (name) => deck.fresh("po:" + name, (L[name] || []).filter(fitsARound));
  const own = (name, lines) => deck.fresh("po:" + name, lines);
  const base = {
    score: f(fx.score), total: f(fx.total), place: ord(fx.place), of: fx.of, all: fx.all, round: fx.roundName, next: fx.next, left: fx.left,
    gap: fx.gap == null ? null : f(Math.abs(fx.gap)), line: fx.line, last: fx.low.teamName, lastScore: f(fx.low.rawScore),
    winner: fx.roundTop.teamName, winnerScore: f(fx.roundTop.rawScore), gone: list(fx.gone),
    other: fx.other ? fx.other.teamName : null, otherScore: fx.other ? f(fx.other.rawScore) : null,
  };
  const moments = [];
  const add = (weight, kind, title, write) => moments.push({ weight, kind, title, write });

  /* ---- the cut, or the final ---- */
  /* A cut-line joke is for the two teams either side of it: only one took the last spot. */
  const close = fx.gap != null && Math.abs(fx.gap) < CLOSE && (fx.final || fx.place === fx.left || fx.place === fx.left + 1);
  if (close && fx.final) {
    if (fx.gap) add(9, "close", "By a hair", () => fill(own(fx.gap > 0 ? "FINAL_CLOSE_WIN" : "FINAL_CLOSE_LOSS", MOMENTS[fx.gap > 0 ? "FINAL_CLOSE_WIN" : "FINAL_CLOSE_LOSS"]), base));
  } else if (close) {
    const inn = fx.outcome === "through";
    const name = fx.gap === 0 ? (inn ? "TIE_IN" : "TIE_OUT") : inn ? "THROUGH_CLOSE" : "OUT_CLOSE";
    add(inn ? 8 : 9, "close", fx.gap === 0 ? "Tiebreaker" : "The cut line", () => fill(own(name, MOMENTS[name]), base));
  }

  /* ---- the bench ---- */
  const v = { score: f(fx.score), benchTotal: f(fx.benchTotal) };
  if (fx.swap) Object.assign(v, { benchName: fx.swap.bench.name, benchPts: f(fx.swap.bench.pts), starterName: fx.swap.starter.name, starterPts: f(fx.swap.starter.pts) });
  if (fx.swapSaves) add(10, "bench", "Bench check", () => fill(own("BENCH_THROUGH", MOMENTS.BENCH_THROUGH), v));
  else if (fx.benchTotal != null && fx.benchTotal > fx.score) add(7, "bench", "Bench check", () => fill(shared("BENCH_BETTER"), v));
  else if (fx.swap && fx.swap.gain >= 8) add(3, "bench", "Bench check", () => fill(shared("BENCH_NOTED"), v));

  if (fx.coachSaves) add(8, "close", "Coach card", () => fill(own("COACH", MOMENTS.COACH), { coach: fx.coach.name }));

  /* ---- what the schemes did ---- */
  if (fx.robbed && fx.robbed.pts != null) {
    const r = fx.robbed;
    const big = r.pts >= 10;
    add(r.started && big ? (r.pts >= 15 ? 9 : 6) : 3, "steal", "Crime scene", () => {
      const text = fill(r.started ? shared(big ? "ROBBED_BIG" : "ROBBED_SMALL") : own("ROBBED_SAT", MOMENTS.ROBBED_SAT), { ...r, pts: f(r.pts) });
      const back = text && r.back && r.back.pts != null ? fill(own("GOT_BACK", MOMENTS.GOT_BACK), { back: r.back.name, backPts: f(r.back.pts) }) : null;
      return back ? text + " " + back : text;
    });
  }
  const s = fx.steal;
  if (s && s.got && s.dropped && s.got.pts != null) {
    const net = s.dropped.pts == null ? null : roundPoints(s.got.pts - s.dropped.pts);
    const kind = net >= 8 ? "HIT" : net <= -6 ? "BUST" : "MEH";
    const sv = { pos: s.pos, got: s.got.name, gotPts: f(s.got.pts), dropped: s.dropped.name, droppedPts: net == null ? null : f(s.dropped.pts), from: s.from, net: net == null ? null : f(net) };
    if (!s.started) {
      if (!s.swap) add(s.got.pts >= 8 ? 7 : 3, "steal", "Steal review", () => fill(own("STEAL_SAT", MOMENTS.STEAL_SAT), sv));
    } else if (net != null) {
      const title = s.swap ? "Swap review" : kind === "HIT" ? "Steal of the round" : "Steal review";
      add(kind === "MEH" ? 2 : 8, "steal", title, () => {
        const text = fill(s.swap ? own("SWAP_" + kind, MOMENTS["SWAP_" + kind]) : shared("STEAL_" + kind), sv);
        const plan = text && s.second && !text.includes("wanted") ? own("SECOND", kind === "BUST" ? MOMENTS.SECOND.filter((l) => !/^Not bad/.test(l)) : MOMENTS.SECOND) : null;
        return plan ? text + " " + plan : text;
      });
    }
  }
  const b = fx.block;
  if (b && b.player && b.player.pts != null) {
    const low = b.player.pts < 8;
    const bv = { ...base, player: b.player.name, pos: b.player.pos, pts: f(b.player.pts), attempts: b.attempts + (b.attempts === 1 ? " team" : " teams") };
    const name = fx.final ? (b.saved ? "FINAL_BLOCK_SAVED" : "FINAL_BLOCK_WASTED")
      : b.attempts === 0 ? (low ? "BLOCK_WASTED_LOW" : "BLOCK_WASTED_OK") : low ? "BLOCK_SAVED_LOW" : "BLOCK_SAVED_GOOD";
    const worked = fx.final ? b.saved : b.attempts > 0;
    add(worked ? (low ? 4 : 6) : low ? 5 : 2, "block", "Block review", () => fill(fx.final ? own(name, MOMENTS[name]) : shared(name), bv));
  }

  /* ---- the lineup ---- */
  const zero = fx.worst && fx.worst.pts === 0 ? fx.worst : null;
  if (zero) add(5, "injury", "Missing person", () => fill(shared("ZERO_STARTER"), { name: zero.name, pos: zero.pos }));
  fx.hurt.forEach((h) => {
    if (h.pts >= 8 || h === zero) return;
    add(6, "injury", "The injury report", () => fill(shared("INJURY"), { name: h.name, tag: h.tag, pts: f(h.pts) }));
  });

  const notes = [];
  for (const m of moments.sort((x, y) => y.weight - x.weight)) {
    if (notes.length === 2) break;
    const text = m.write();
    if (text && !/\{\w+\}/.test(text)) notes.push({ kind: m.kind, title: m.title, text });
  }

  /* ---- and always one jab around the league ---- */
  const wonRound = fx.roundTop.teamId === fx.teamId;
  const others = fx.gone.filter((n) => n !== fx.team);
  const jabs = fx.final ? [["final", JABS.final]]
    : !fx.cut ? [["carry", JABS.carry.filter((l) => !(wonRound && l.includes("{winner}")) && !(fx.low.teamName === fx.team && l.includes("{last}")))]]
    : [["gone", others.length ? JABS.gone : []], ["winner", wonRound ? [] : JABS.winner]];
  /* Turn about, so a league does not read about the same team twelve times. */
  if (jabs.length === 2 && fx.place % 2) jabs.reverse();
  const jab = jabs.map(([name, lines]) => own("JAB_" + name, lines)).find(Boolean)
    || (fx.final ? "That's the last of it. Same time next year?"
      : wonRound ? "The low score of the round was {last}'s {lastScore}." : "The best score of the round was {winner}'s {winnerScore}.");
  notes.push({ kind: "league", title: "Around the league", text: fill(jab, { ...base, gone: list(others) }) });

  /* ---- the headline and the story ---- */
  const top = fx.place === 1 && !fx.final;
  const heads = [close && fx.outcome === "through" ? "throughClose" : close && fx.outcome === "out" ? "outClose" : null, top ? "top" : null, fx.outcome].filter(Boolean);
  const headline = heads.map((k) => own("HEAD_" + k, HEADLINES[k])).find(Boolean) || fx.roundName + ": " + ord(fx.place) + " of " + fx.of;
  /* "Top of the round" is about this round's points; in a round that carries, the leader on
   * both rounds may not have had them. */
  const opener = (top && wonRound ? own("OPEN_top", OPENERS.top) : null) || own("OPEN_" + fx.outcome, OPENERS[fx.outcome]) || "{score} points, {place} of {of} in the {round} round.";
  const carried = fx.carries && !fx.final ? " With the round before, that's {total}." : "";
  const nextKey = fx.outcome === "through" && fx.next === playoffRoundName(FINAL_ROUND) ? "finalist" : fx.outcome;
  const plain = { through: "On to the {next} round.", finalist: "On to the Championship.", out: "You finish {place} of {all}.", carry: "Your {total} carries into the {next} round.", champion: "Champion, 1st of {all}.", runnerup: "You finish 2nd of {all}." }[nextKey];
  const story = fill(opener + carried + " " + (own("NEXT_" + nextKey, NEXT[nextKey]) || plain), base);

  const by = fx.gap == null ? "" : f(Math.abs(fx.gap));
  const margin = fx.final
    ? (fx.gap === 0 ? "Tied " + base.other + (fx.place === 1 ? " and won" : " and lost") + " the tiebreaker" : (fx.place === 1 ? "Won the Championship by " : "Lost the Championship by ") + by)
    : fx.gap == null ? "Nobody went home this round"
      : fx.gap === 0 ? "Tied with " + fx.line + (fx.outcome === "through" ? ", through" : ", out") + " on the tiebreaker"
        : fx.outcome === "through" ? by + " above the line" : by + " short of going through";
  const quip = (names, fallback) => names.map(shared).find(Boolean) || fallback;
  /* "The Kings's 77.5" is no way to write. */
  const tidy = (t) => (t == null ? t : t.replace(/s's\b/g, "s'"));
  notes.forEach((n) => { n.text = tidy(n.text); });
  return {
    v: 1, kind: "playoffs", outcome: fx.outcome,
    team: fx.team, week: fx.round, round: fx.roundName, next: fx.next,
    place: fx.place, of: fx.of, all: fx.all, score: fx.score, total: fx.carries ? fx.total : null, left: fx.left,
    margin: tidy(margin), headline, story: tidy(story),
    mvp: fx.best ? { name: fx.best.name, pos: fx.best.pos, pts: fx.best.pts, note: quip(["MVP_NOTES"], fx.best.statText) } : null,
    dud: fx.worst && fx.worst !== fx.best ? { name: fx.worst.name, pos: fx.worst.pos, pts: fx.worst.pts, note: quip(fx.worst.pts === 0 ? ["ZERO_NOTES"] : fx.worst.pts >= 8 ? ["DECENT_DUD_NOTES", "DUD_NOTES"] : ["DUD_NOTES"], fx.worst.statText) } : null,
    notes,
  };
}

/** Every team's write-up for the round being finished - writeWeekRecaps' answer for this
 * game. The deck also keeps where this round began, so that a round scored again after a
 * stat correction reads the same except where the facts moved. */
export function writeRoundRecaps({ before, after, moves, deckSeed, deckSaved, deck: given }) {
  const round = before.currentPeriod.number;
  const saved = deckSaved || {};
  const start = saved.round === round ? saved.was : { used: saved.used || {} };
  const deck = given || makeDeck(deckSeed, start);
  const { rows } = projectPlayoffRound(before);
  const recaps = {};
  rows.forEach((r) => {
    const fx = playoffFacts(before, after, rows, Array.isArray(moves) ? moves : null, r.teamId);
    if (fx) recaps[r.teamId] = writePlayoffRecap(fx, deck);
  });
  return { recaps, deck: { ...deck.save(), round, was: start } };
}

/** The league as it was when a finished round was scored, out of what a corrected one
 * stores - so its write-ups can be written again. Null when the round is not there. */
export function finishedRound(state, number) {
  const past = ((state._meta && state._meta.pastPeriods) || []).find((p) => p.type === "playoff" && p.number === number);
  if (!past) return null;
  const playing = (state.weeklyResults || []).filter((r) => r.period && r.period.type === "playoff" && r.period.number === number).map((r) => r.teamId);
  return {
    ...state,
    currentPeriod: { type: "playoff", number, phase: "stats", name: playoffRoundName(number) },
    playoffConfig: { ...state.playoffConfig, activeTeamIds: playing, completed: false },
    teams: state.teams.map((t) => ({ ...t, roster: past.rosters[t.id] || null })),
    statsEntry: past.statsEntry || {},
    _meta: { ...state._meta, nflWeek: past.nflWeek ?? number + 18, kickoffs: past.kickoffs },
  };
}
