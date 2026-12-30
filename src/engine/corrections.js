/* Stat corrections on a week that has already been scored (OQ-45, Scott 2026-12-11 to
 * 2026-12-13).
 *
 * THE RULE. A week is scored on Tuesday morning. Until the first Thursday 3am after that,
 * the stats pull keeps reading it, and a correction RE-SCORES it: scores, places, standings
 * points and the week win all move if the order changes. Every correction is shown - the
 * activity log and League -> Stat Corrections. After Thursday 3am the week is final.
 *
 * WHY THIS IS NOT A SECOND FINALIZE. A re-scored week is ranked by the very same three
 * calls finalize makes - periodScoreRows, rankTeamsWithTiebreak,
 * currentStandingsPointsArray - on a state put back the way it stood that Tuesday: the
 * teams that played, the rosters they played with, and the season totals from BEFORE
 * the week, which is what finalize's tiebreakers read (OQ-C). So a correction cannot score
 * a week any differently from how finalize would have, had the number been right on
 * Tuesday.
 *
 * AND IT PROVES THAT FIRST. Before it changes anything it re-scores the week from the
 * stat lines AS THEY ARE and checks it gets the saved result back - every team's score
 * and place. If it does not (a scoring change put in force at the next deal, a week
 * repaired by hand, anything unforeseen), it refuses and says why, rather than writing a
 * "correction" whose difference is really something else.
 *
 * Pure: state in, state or { error } out. Nothing here knows about the database or the
 * clock; the server decides which weeks are open and writes the result.
 */

import { deepClone, emptyCumulative } from "./helpers.js";
import { currentStandingsPointsArray } from "./scoring.js";
import { isNflPlayoffs } from "./nflPlayoffs.js";
import { rescorePlayoffsRound } from "./nflPlayoffsRounds.js";
import {
  periodScoreRows,
  playoffRoundSize,
  rankPlayoffRound,
  rankTeamsWithTiebreak,
  settlePlayoffGroups,
  standingsThrough,
} from "./standings.js";

const samePeriod = (a, b) => !!a && !!b && a.type === b.type && a.number === b.number;

/**
 * One finished week, scored and ranked exactly the way finalize ranked it.
 *
 * @param {object} state      the hydrated league (any current week)
 * @param {{type, number}} period  the finished week
 * @param {object} rosters    teamId -> { starters, bench } as they played that week
 * @param {object} statsEntry teamId -> slot -> line, that week's stat lines
 * @returns {{ rows: Array }|{ error: string }} rows ranked, each with standingsPoints
 */
export function scoreFinishedWeek(state, period, rosters, statsEntry) {
  const played = (state.weeklyResults || [])
    .filter((r) => samePeriod(r.period, period))
    .map((r) => r.teamId);
  if (!played.length) return { error: "That week has no results to re-score." };

  /* The season as it stood before this week: the tiebreakers finalize read. */
  const before = new Map(
    standingsThrough(state.weeklyResults, { type: "week", number: period.number - 1 }).map((r) => [r.teamId, r.cum])
  );
  const replay = {
    ...state,
    /* Exactly the teams that played it - not a team added since, and at a table not
     * whoever is seated today. Clearing the mode makes periodTeams answer "everybody
     * here", and everybody here is precisely the week's field. */
    _meta: { ...(state._meta || {}), mode: "season" },
    currentPeriod: { type: period.type, number: period.number, phase: "stats" },
    teams: (state.teams || [])
      .filter((t) => played.includes(t.id))
      .map((t) => ({
        ...t,
        roster: (rosters && rosters[t.id]) || null,
        cumulative: before.get(t.id) || emptyCumulative(),
      })),
    statsEntry: statsEntry || {},
  };
  const rows = periodScoreRows(replay);
  const ladder = currentStandingsPointsArray(replay, rows.length);
  return {
    rows: rankTeamsWithTiebreak(rows).map((r) =>
      Object.assign({}, r, { standingsPoints: ladder[r.rank - 1] != null ? ladder[r.rank - 1] : 1 })
    ),
  };
}

/**
 * Re-score a finished regular-season week after its stat lines were corrected.
 *
 * @param {object} args
 * @param {object} args.state     the hydrated league
 * @param {{type, number}} args.period
 * @param {object} args.rosters   teamId -> roster that week
 * @param {object} args.oldStats  that week's stat lines as saved
 * @param {object} args.newStats  the same with the corrections in
 * @returns {{ state, changes: Array }|{ error: string, reason: string }}
 *          `changes` has one entry per team that played: before and after of its score,
 *          place and standings points. `state` carries the new weeklyResults entries and
 *          the season totals moved by the difference.
 */
export function rescoreFinishedWeek({ state, period, rosters, oldStats, newStats }) {
  if (period && isNflPlayoffs(state)) return rescorePlayoffsRound({ state, period, rosters, oldStats, newStats });
  if (period && period.type === "playoff") return rescorePlayoffRound({ state, period, rosters, oldStats, newStats });
  if (!period || period.type !== "week") {
    return { error: "Only regular-season weeks and playoff rounds take corrections.", reason: "not-regular" };
  }
  const was = scoreFinishedWeek(state, period, rosters, oldStats);
  if (was.error) return { error: was.error, reason: "no-results" };

  const stored = new Map(
    (state.weeklyResults || []).filter((r) => samePeriod(r.period, period)).map((r) => [r.teamId, r])
  );
  for (const row of was.rows) {
    const saved = stored.get(row.teamId);
    if (!saved || saved.rawScore !== row.rawScore || saved.rank !== row.rank) {
      return {
        error:
          "The saved result for this week cannot be reproduced from its stat lines " +
          "(" + (row.teamName || row.teamId) + ": saved " + (saved ? saved.rawScore : "nothing") +
          ", re-scored " + row.rawScore + "), so it was left alone.",
        reason: "unreproducible",
      };
    }
  }

  const now = scoreFinishedWeek(state, period, rosters, newStats);
  if (now.error) return { error: now.error, reason: "no-results" };

  const next = deepClone(state);
  const changes = [];
  now.rows.forEach((r) => {
    const old = stored.get(r.teamId);
    const entry = next.weeklyResults.find((e) => e.id === old.id);
    const team = next.teams.find((t) => t.id === r.teamId);
    if (team) {
      if (!team.cumulative) team.cumulative = emptyCumulative();
      const cum = team.cumulative;
      /* Moved by the DIFFERENCE, never rebuilt, so anything else the totals already carry
       * stays exactly as it was. */
      cum.standingsPoints += r.standingsPoints - old.standingsPoints;
      cum.weekWins += (r.rank === 1 ? 1 : 0) - (old.rank === 1 ? 1 : 0);
      cum.coachWins += (r.coachResult === "Win" ? 1 : 0) - (old.coachResult === "Win" ? 1 : 0);
      cum.totalTDs += r.tds - (old.tds || 0);
      cum.totalYards += r.yards - (old.yards || 0);
    }
    Object.assign(entry, {
      rank: r.rank,
      rawScore: r.rawScore,
      standingsPoints: r.standingsPoints,
      coachResult: r.coachResult,
      tds: r.tds,
      yards: r.yards,
      bestPlayer: r.bestThisPeriod,
    });
    changes.push({
      teamId: r.teamId,
      teamName: r.teamName,
      before: { rank: old.rank, rawScore: old.rawScore, standingsPoints: old.standingsPoints },
      after: { rank: r.rank, rawScore: r.rawScore, standingsPoints: r.standingsPoints },
    });
  });

  /* Best single-player week, the sixth tiebreaker: a maximum cannot be moved by a
   * difference, so it is worked out again from the season's results - but only where
   * this week is involved, so a total that came from anywhere else is left alone. */
  const season = new Map(
    standingsThrough(next.weeklyResults, { type: "week", number: Number.MAX_SAFE_INTEGER }).map((r) => [r.teamId, r.cum])
  );
  const label = (stored.values().next().value || {}).periodLabel;
  next.teams.forEach((t) => {
    if (!stored.has(t.id) || !t.cumulative) return;
    const recomputed = season.get(t.id);
    const best = recomputed ? recomputed.bestPlayer : null;
    const cur = t.cumulative.bestPlayer;
    if ((cur && cur.periodLabel === label) || (best && (!cur || best.points > cur.points))) {
      t.cumulative.bestPlayer = best;
    }
  });

  /* The last regular week decides who made the playoffs, so a correction to it can move a
   * team across the cut - into the bracket or out of it, with no re-deal (Scott,
   * 2026-12-14). Asked of every regular week; only the last one can ever move anybody. */
  const settled = settlePlayoffGroups(next);
  return { state: settled.state, changes, moves: settled.moves, champion: settled.champion };
}

/**
 * Re-score a finished PLAYOFF round after its stat lines were corrected.
 *
 * The same proof first: the saved scores and places must come back from the old lines.
 * Then the new scores go in, and every round's groups are worked out again from them
 * (`settlePlayoffGroups`), so a correction that changes who moved on moves them - into
 * the next round's bracket or out of it - and can change the champion. Nobody is re-dealt.
 */
function rescorePlayoffRound({ state, period, rosters, oldStats, newStats }) {
  const saved = (state.weeklyResults || []).filter((r) => samePeriod(r.period, period));
  if (!saved.length) return { error: "That round has no results to re-score.", reason: "no-results" };
  const size = playoffRoundSize(state, period.number);
  const alive = saved.filter((r) => r.rank <= size).map((r) => r.teamId);
  const played = saved.map((r) => r.teamId);
  const score = (stats) => {
    const replay = {
      ...state,
      _meta: { ...(state._meta || {}), mode: "season" },
      currentPeriod: { type: "playoff", number: period.number, phase: "stats" },
      playoffConfig: { ...(state.playoffConfig || {}), activeTeamIds: alive },
      teams: (state.teams || [])
        .filter((t) => played.includes(t.id))
        .map((t) => ({ ...t, roster: (rosters && rosters[t.id]) || null })),
      statsEntry: stats || {},
    };
    return rankPlayoffRound(state, periodScoreRows(replay), alive);
  };

  const was = score(oldStats);
  const stored = new Map(saved.map((r) => [r.teamId, r]));
  for (const row of was) {
    const s = stored.get(row.teamId);
    if (!s || s.rawScore !== row.rawScore || s.rank !== row.rank) {
      return {
        error:
          "The saved result for this round cannot be reproduced from its stat lines " +
          "(" + (row.teamName || row.teamId) + ": saved " + (s ? s.rawScore : "nothing") +
          ", re-scored " + row.rawScore + "), so it was left alone.",
        reason: "unreproducible",
      };
    }
  }

  const now = score(newStats);
  const next = deepClone(state);
  now.forEach((r) => {
    const old = stored.get(r.teamId);
    const entry = next.weeklyResults.find((e) => e.id === old.id);
    Object.assign(entry, {
      rawScore: r.rawScore,
      coachResult: r.coachResult,
      tds: r.tds,
      yards: r.yards,
      bestPlayer: r.bestThisPeriod,
    });
  });
  const settled = settlePlayoffGroups(next);
  const after = new Map(
    settled.state.weeklyResults.filter((r) => samePeriod(r.period, period)).map((r) => [r.teamId, r])
  );
  const changes = now.map((r) => {
    const old = stored.get(r.teamId);
    const a = after.get(r.teamId);
    return {
      teamId: r.teamId,
      teamName: r.teamName,
      before: { rank: old.rank, rawScore: old.rawScore, standingsPoints: 0 },
      after: { rank: a ? a.rank : r.rank, rawScore: r.rawScore, standingsPoints: 0 },
    };
  });
  return { state: settled.state, changes, moves: settled.moves, champion: settled.champion };
}

/**
 * What a correction did to the playoffs, in a sentence, or "" when it moved nobody across
 * a group line. `names` maps team id to name.
 */
export function playoffMoveWords(moves, champion, names) {
  const name = (id) => (names && names[id]) || "A team";
  const parts = (moves || []).map((m) => {
    /* A playoffs league (OQ-55): the round's name, and a team knocked out is simply out. */
    if (m.name) {
      return m.in.map(name).join(" and ") + (m.in.length > 1 ? " go" : " goes") + " through to the " + m.name + " round, and " +
        m.out.map(name).join(" and ") + (m.out.length > 1 ? " are" : " is") + " out";
    }
    const where = m.round === 1 ? "the playoffs" : "Playoff Round " + m.round;
    const inn = m.in.map(name).join(" and ");
    const out = m.out.map(name).join(" and ");
    return inn + (m.in.length > 1 ? " are" : " is") + " now in " + where + (out ? ", and " + out + " drop" + (m.out.length > 1 ? "" : "s") + " to the consolation group" : "");
  });
  if (champion && champion.to) parts.push(name(champion.to) + " are now the champion");
  return parts.length ? parts.join("; ") + "." : "";
}

/**
 * The sentence under a correction: who moved, or that nobody did.
 *
 * @param {Array} changes  rescoreFinishedWeek's `changes`
 * @returns {string}
 */
export function correctionEffect(changes) {
  const moved = (changes || [])
    .filter((c) => c.before.rank !== c.after.rank)
    .sort((a, b) => a.after.rank - b.after.rank);
  if (!moved.length) return "No places change.";
  return moved
    .map((c) => {
      const up = c.after.rank < c.before.rank;
      let s = c.teamName + (up ? " move up " : " drop ") + ordinal(c.before.rank) + " to " + ordinal(c.after.rank);
      if (c.after.rank === 1 && c.before.rank !== 1) s += " and take the week";
      if (c.before.standingsPoints !== c.after.standingsPoints) {
        s += " (" + c.before.standingsPoints + " to " + c.after.standingsPoints + " standings points)";
      }
      return s;
    })
    .join("; ") + ".";
}

/** Is this finished week still taking corrections at `now`? */
export function correctionsOpen(state, period, now = Date.now()) {
  if (!period) return false;
  const closes = state && state._meta && state._meta.correctionsCloseAt
    ? state._meta.correctionsCloseAt[period.type + "-" + period.number]
    : null;
  const at = Date.parse(closes || "");
  return Number.isFinite(at) && at > now;
}

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
