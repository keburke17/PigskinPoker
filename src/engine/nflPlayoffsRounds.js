/* Grab Bag - Playoffs: who goes through, who is out and where everybody finished. OQ-55
 * (Scott, 2026-12-30). See nflPlayoffs.js.
 *
 * FANTASY POINTS ARE EVERYTHING. The highest scores go through; there are no standings
 * points. A team that is knocked out is done and keeps the place it finished in - there is
 * no consolation group. A round nobody goes home from is not a free week: its score, and
 * its tiebreakers, are added to the next round's.
 *
 * TIES: coach wins, then touchdowns, yards, the best single player, then the higher
 * scoring bench.
 *
 * NOTHING IS STORED THAT THE ROUNDS DO NOT SAY. A round's results are one row for each team
 * that played it, ranked. Who went through is the top of that list, so the whole table is
 * worked out from `weeklyResults`, and a stat correction that moves a score moves it all.
 */

import { defaultRng } from "./rng.js";
import { deepClone, nowStamp, periodLabel, uid } from "./helpers.js";
import { ICON } from "./constants.js";
import { computeStarterPoints, roundPoints } from "./scoring.js";
import { getPlayer } from "./state.js";
import { periodScoreRows } from "./standings.js";
import { FINAL_ROUND, PLAYOFF_ROUNDS, playoffRound, playoffRoundName, teamsLeftAfter } from "./nflPlayoffs.js";

/* A round's saved results, best first. */
const savedRound = (state, number) =>
  (state.weeklyResults || [])
    .filter((r) => r.period && r.period.type === "playoff" && r.period.number === number)
    .sort((a, b) => a.rank - b.rank);

/** What a bench scored, off the feed's own lines - it counts for nothing but the last
 * tiebreaker. */
function benchPoints(state, roster, nflWeek) {
  const weeks = (state._meta && state._meta.playerWeeks) || {};
  return roundPoints(((roster && roster.bench) || []).reduce((sum, id) => {
    const p = getPlayer(state, id);
    const line = p && weeks[id] && weeks[id][nflWeek];
    return sum + (line ? computeStarterPoints(state, line, p.position) : 0);
  }, 0));
}

const benchOf = (state, number, teamId) => {
  const past = ((state._meta && state._meta.pastPeriods) || []).find((p) => p.type === "playoff" && p.number === number);
  return past ? benchPoints(state, past.rosters[teamId], playoffRound(number).nflWeek) : 0;
};

/** The first of the finished rounds whose scores still count in round `number`: rounds
 * with no cut carry into the next. */
export function runStartsAt(state, number) {
  let from = number;
  while (from > 1) {
    const playing = savedRound(state, from - 1).length;
    if (!playing || teamsLeftAfter(state, from - 1, playing) < playing) break;
    from -= 1;
  }
  return from;
}

/**
 * Rank a round. `rows` are periodScoreRows for it, `rosters` its rosters for the bench.
 * Each row comes back with `rank`, `total` (this round plus any it carries) and `through`.
 */
export function rankPlayoffTeams(state, number, rows, rosters) {
  const from = runStartsAt(state, number);
  const carried = [];
  for (let n = from; n < number; n++) carried.push([n, new Map(savedRound(state, n).map((r) => [r.teamId, r]))]);
  const order = (state.teams || []).map((t) => t.id);
  const keyed = rows.map((r) => {
    const own = {
      rawScore: r.rawScore, coachResult: r.coachResult, tds: r.tds, yards: r.yards, bestPlayer: r.bestThisPeriod,
      bench: benchPoints(state, rosters[r.teamId], playoffRound(number).nflWeek),
    };
    const run = carried
      .map(([n, byTeam]) => byTeam.has(r.teamId) ? { ...byTeam.get(r.teamId), bench: benchOf(state, n, r.teamId) } : null)
      .filter(Boolean)
      .concat(own);
    const sum = (f) => roundPoints(run.reduce((t, x) => t + (Number(f(x)) || 0), 0));
    return {
      row: r,
      total: sum((x) => x.rawScore),
      tie: [
        sum((x) => (x.coachResult === "Win" ? 1 : 0)),
        sum((x) => x.tds),
        sum((x) => x.yards),
        Math.max(0, ...run.map((x) => (x.bestPlayer ? x.bestPlayer.points : 0))),
        sum((x) => x.bench),
      ],
    };
  });
  keyed.sort((a, b) => {
    if (a.total !== b.total) return b.total - a.total;
    const i = a.tie.findIndex((v, k) => v !== b.tie[k]);
    return i < 0 ? order.indexOf(a.row.teamId) - order.indexOf(b.row.teamId) : b.tie[i] - a.tie[i];
  });
  const left = teamsLeftAfter(state, number, rows.length);
  /* How far from the line: a team going through is measured from the first one that is not,
   * a team that is not from the last one that is. Null when nobody goes home. */
  const gap = (k, i) => (left >= keyed.length ? null : roundPoints(k.total - keyed[i < left ? left : left - 1].total));
  return keyed.map((k, i) => ({ ...k.row, rank: i + 1, total: k.total, carries: from < number, through: i < left, gap: gap(k, i) }));
}

const rostersOf = (state) => Object.fromEntries((state.teams || []).map((t) => [t.id, t.roster]));

/**
 * "5.1 above the line" - how far a team is from the cut, or "" when nobody goes home.
 * `row` is { through, gap }; `final` is the Championship, where the line is the trophy.
 */
export function cutWords({ through, gap }, { final = false } = {}) {
  if (gap == null || through == null) return "";
  const by = Math.abs(gap);
  if (!by) return through ? "Level, ahead on the tiebreaker" : "Level, behind on the tiebreaker";
  if (final) return by + (through ? " ahead" : " behind");
  return by + (through ? " above the line" : " below the line");
}

/** The round being played as it stands - projectCurrentPeriod's answer for this game. */
export function projectPlayoffRound(state) {
  return {
    rows: rankPlayoffTeams(state, state.currentPeriod.number, periodScoreRows(state), rostersOf(state))
      .map((r) => ({ ...r, standingsPoints: null, inPlayoffs: true })),
  };
}

const names = (rows) => rows.map((r) => r.teamName).join(", ");

/** Finish the round and open the next, or crown the champion. finalizeCurrentPeriod's
 * answer for this game, on an already cloned state. */
export function finalizePlayoffsRound(next, rng = defaultRng) {
  const period = Object.assign({}, next.currentPeriod);
  const label = periodLabel(period);
  const ranked = rankPlayoffTeams(next, period.number, periodScoreRows(next), rostersOf(next));
  const line = (type, text, p = period) =>
    next.activityLog.push({ id: uid("act", rng), period: p, periodLabel: periodLabel(p), ts: nowStamp(), type, text });

  ranked.forEach((r) => {
    next.weeklyResults.push({
      id: uid("res", rng), period, periodLabel: label, teamId: r.teamId, teamName: r.teamName, rank: r.rank,
      rawScore: r.rawScore, standingsPoints: 0, coachResult: r.coachResult, tds: r.tds, yards: r.yards,
      bestPlayer: r.bestThisPeriod,
    });
  });
  line("result", label + " scored - " + ranked.map((r) =>
    "#" + r.rank + " " + r.teamName + " (" + r.rawScore + " pts" + (r.carries ? ", " + r.total + " in all" : "") + ")").join(", ") + ".");

  next.statsEntry = {};
  next.schemes = {};
  next.lockedPlayerIds = {};
  next.rosterLocked = false;
  next.teams.forEach((t) => { t.roster = null; });

  const cfg = next.playoffConfig;
  if (period.number >= FINAL_ROUND) {
    cfg.completed = true;
    cfg.champion = ranked[0].teamId;
    next.currentPeriod = Object.assign({}, period, { phase: "finalized" });
    line("champion", ICON.trophy + " " + ranked[0].teamName + " wins the " + next.leagueName + " championship!");
    return { state: next };
  }
  const through = ranked.filter((r) => r.through);
  const out = ranked.filter((r) => !r.through);
  cfg.activeTeamIds = through.map((r) => r.teamId);
  cfg.currentRoundIndex = period.number;
  next.currentPeriod = roundPeriod(period.number + 1);
  line("advance", out.length
    ? "On to the " + playoffRoundName(period.number + 1) + " round: " + names(through) + ". Out: " + names(out) + "."
    : "Nobody goes home this round. Everyone's score carries into the " + playoffRoundName(period.number + 1) + " round.",
    next.currentPeriod);
  return { state: next };
}

/** A round's period, named the way the screens say it. */
export const roundPeriod = (number, phase = "pre-deal") => ({ type: "playoff", number, phase, name: playoffRoundName(number) });

/**
 * Re-score a finished round after a stat correction - rescoreFinishedWeek's answer for
 * this game, and the same proof first: the saved result must come back from the old lines.
 *
 * A correction can only change who is through while the next round has not been dealt. In
 * practice it always is: corrections close Thursday 3am and the next deal is Friday.
 */
export function rescorePlayoffsRound({ state, period, rosters, oldStats, newStats }) {
  const saved = savedRound(state, period.number);
  if (!saved.length) return { error: "That round has no results to re-score.", reason: "no-results" };
  const playing = saved.map((r) => r.teamId);
  const score = (statsEntry) => rankPlayoffTeams(state, period.number, periodScoreRows({
    ...state,
    currentPeriod: { ...period, phase: "stats" },
    playoffConfig: { ...state.playoffConfig, activeTeamIds: playing },
    teams: state.teams.filter((t) => playing.includes(t.id)).map((t) => ({ ...t, roster: (rosters && rosters[t.id]) || null })),
    statsEntry: statsEntry || {},
  }), rosters || {});
  const stored = new Map(saved.map((r) => [r.teamId, r]));
  const bad = score(oldStats).find((r) => {
    const s = stored.get(r.teamId);
    return s.rawScore !== r.rawScore || s.rank !== r.rank;
  });
  if (bad) {
    return {
      error: "The saved result for this round cannot be reproduced from its stat lines (" + bad.teamName + ": saved " +
        stored.get(bad.teamId).rawScore + ", re-scored " + bad.rawScore + "), so it was left alone.",
      reason: "unreproducible",
    };
  }
  const now = score(newStats);
  const next = deepClone(state);
  now.forEach((r) => {
    const entry = next.weeklyResults.find((e) => e.id === stored.get(r.teamId).id);
    Object.assign(entry, {
      rank: r.rank, rawScore: r.rawScore, coachResult: r.coachResult, tds: r.tds, yards: r.yards, bestPlayer: r.bestThisPeriod,
    });
  });
  const cfg = next.playoffConfig;
  const moves = [];
  let champion = null;
  const cur = next.currentPeriod;
  if (period.number === FINAL_ROUND) {
    if (cfg.completed && cfg.champion !== now[0].teamId) {
      champion = { from: cfg.champion, to: now[0].teamId };
      cfg.champion = now[0].teamId;
    }
  } else if (cur.number === period.number + 1 && cur.phase === "pre-deal") {
    const was = cfg.activeTeamIds;
    const ids = now.filter((r) => r.through).map((r) => r.teamId);
    const inn = ids.filter((id) => !was.includes(id));
    if (inn.length) moves.push({ round: cur.number, name: cur.name, in: inn, out: was.filter((id) => !ids.includes(id)) });
    cfg.activeTeamIds = ids;
  }
  return {
    state: next,
    moves,
    champion,
    changes: now.map((r) => {
      const old = stored.get(r.teamId);
      return {
        teamId: r.teamId, teamName: r.teamName,
        before: { rank: old.rank, rawScore: old.rawScore, standingsPoints: 0 },
        after: { rank: r.rank, rawScore: r.rawScore, standingsPoints: 0 },
      };
    }),
  };
}

/**
 * The whole league, best first - the bracket and the standings in one.
 *
 * { rows: [{ teamId, name, place, alive, champion, outRound, scores: {1: 101.2, ...}, total }],
 *   round, completed }
 *
 * A team knocked out keeps the place it finished in. Teams still playing are above them,
 * in the order of the round being played (`live`), or of the last one between rounds.
 */
export function playoffsTable(state, { live = true } = {}) {
  const cfg = state.playoffConfig || {};
  const cur = state.currentPeriod || {};
  const scores = {};
  const rowOf = new Map();
  let lastRound = 0;
  for (const { number } of PLAYOFF_ROUNDS) {
    const saved = savedRound(state, number);
    if (!saved.length) continue;
    lastRound = number;
    const left = number === FINAL_ROUND ? 1 : teamsLeftAfter(state, number, saved.length);
    saved.forEach((r) => {
      (scores[r.teamId] ||= {})[number] = r.rawScore;
      rowOf.set(r.teamId, { place: r.rank, outRound: r.rank > left ? number : null });
    });
  }
  const playing = cur.number > lastRound && cur.phase !== "pre-deal" ? cur.number : null;
  const totals = new Map();
  const ofRun = (teamId, number) => {
    let sum = 0;
    for (let n = runStartsAt(state, number); n <= number; n++) sum += (scores[teamId] || {})[n] || 0;
    return roundPoints(sum);
  };
  if (playing && live) {
    projectPlayoffRound(state).rows.forEach((r) => {
      (scores[r.teamId] ||= {})[playing] = r.rawScore;
      totals.set(r.teamId, r.total);
      rowOf.set(r.teamId, { place: r.rank, outRound: null, through: r.through, gap: r.gap });
    });
  }
  const rows = (state.teams || []).map((t, i) => {
    const r = rowOf.get(t.id) || { place: i + 1, outRound: null };
    const alive = r.outRound == null && (lastRound === 0 || (cfg.activeTeamIds || []).includes(t.id));
    const at = r.outRound || (playing && live ? playing : lastRound);
    return {
      teamId: t.id, name: t.name, place: r.place, alive: alive && !cfg.completed, outRound: r.outRound,
      through: r.through ?? null, gap: r.gap ?? null, champion: Boolean(cfg.completed && cfg.champion === t.id),
      scores: scores[t.id] || {}, total: totals.has(t.id) ? totals.get(t.id) : at ? ofRun(t.id, at) : 0,
    };
  });
  return { rows: rows.sort((a, b) => a.place - b.place), round: playing || cur.number || 1, completed: Boolean(cfg.completed) };
}
