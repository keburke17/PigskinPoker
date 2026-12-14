/* Stat corrections on a scored week, until Thursday 3am (OQ-45). What one pass decides.
 *
 * Kept free of I/O for the reason server/stats.js and server/autoPull.js are: the rules
 * that matter are testable on their own, and this one runs every three hours with nobody
 * watching. operations.js (`runStatCorrections`) does the reading and the one write.
 *
 * WHAT A PASS DOES, for one league and one finished week that is still open:
 *
 *   1. STARTERS. The same planStatsPull the weekly pull runs, over that week's starting
 *      slots. A 'feed' line whose numbers moved is a correction; a line a site admin set
 *      by hand ('manual') keeps its numbers, and only its feed mirrors are refreshed.
 *      A starter the feed had nothing for on Tuesday, and now has, is a correction too.
 *   2. RE-SCORE. If any starter moved, the week is re-scored by the engine
 *      (src/engine/corrections.js) - which first proves it can reproduce the saved
 *      result, and refuses otherwise.
 *   3. BENCH AND FREE AGENTS. The grey `player_week_lines` for that NFL week are compared
 *      with the feed. Any that moved are corrections too (Scott, 2026-12-13: "lets just
 *      have them all stat corrected if it happens. just label it as FA"), labelled
 *      bench - with the team - or FA. They never change a score; only starters score.
 *
 * Everything is returned as ONE payload for apply_stat_corrections, which writes it in
 * one transaction. Nothing here writes.
 */

import { randomUUID } from "node:crypto";

import {
  STAT_CATEGORIES,
  computeStarterPoints,
  correctionEffect,
  periodTitle,
  playoffMoveWords,
  rescoreFinishedWeek,
  roundPoints,
} from "../src/engine/index.js";
import { SPLIT_COLUMN, SPLIT_STAT_FIELDS, rowHasSplit } from "../src/storage/statLine.js";
import { planSeasonLines, planStatsPull } from "./stats.js";
import { nextLocalDeadline } from "./tz.js";

/** Thursday 3am - the moment a scored week stops taking corrections (Scott, 2026-12-11). */
export const CORRECTIONS_CLOSE = { weekday: 4, hour: 3 };

const LABEL = Object.fromEntries(STAT_CATEGORIES.map((c) => [c.field, c.label]));

/**
 * When a week scored at `finalizedAt` stops taking corrections: the first Thursday 3am
 * after it, in the league's own time zone. Scored on the usual Tuesday, that is two days
 * later. ISO string, or null when the time is unknown.
 */
export function correctionsCloseAt(finalizedAt, tz) {
  const at = Date.parse(finalizedAt ?? "");
  if (!Number.isFinite(at)) return null;
  return new Date(nextLocalDeadline(at, tz, CORRECTIONS_CLOSE)).toISOString();
}

/**
 * The finished weeks of this league still taking corrections at `now`.
 *
 * Regular-season weeks and, since 2026-12-14, playoff rounds: every round settles at
 * Thursday 3am the same way, and a correction can move a team between the bracket and
 * the consolation group with no re-deal (Scott, 2026-11-26 and 2026-12-14; OQ-46).
 */
export function openCorrectionPeriods(rows, now = Date.now()) {
  const seasonIds = new Set((rows.seasons || []).map((s) => s.id));
  return (rows.periods || []).filter((p) => {
    if (!seasonIds.has(p.season_id)) return false;
    if ((p.type !== "week" && p.type !== "playoff") || p.phase !== "finalized") return false;
    const closes = Date.parse(p.corrections_close_at ?? "");
    return Number.isFinite(closes) && closes > now && Number.isFinite(Number(p.nfl_week));
  });
}

/* A stat_lines or player_week_lines row -> the view's line, which is what the engine
 * scores. Same mapping hydrate.js makes. */
function lineOf(row) {
  if (!row) return null;
  if (row.coach_result) return { result: row.coach_result };
  const line = {};
  SPLIT_STAT_FIELDS.forEach((f) => {
    const v = row[SPLIT_COLUMN[f]];
    line[f] = v == null ? "" : Number(v);
  });
  return line;
}

/* Which numbers moved, for the tab: [{ stat, before, after }]. */
function statChanges(before, after) {
  const out = [];
  if ((before && before.coach_result) || (after && after.coach_result)) {
    const b = before ? before.coach_result ?? null : null;
    const a = after ? after.coach_result ?? null : null;
    if (b !== a) out.push({ stat: "Result", before: b, after: a });
    return out;
  }
  for (const f of SPLIT_STAT_FIELDS) {
    const col = SPLIT_COLUMN[f];
    const b = before && before[col] != null ? Number(before[col]) : null;
    const a = after && after[col] != null ? Number(after[col]) : null;
    if ((b ?? 0) !== (a ?? 0)) out.push({ stat: LABEL[f], before: b ?? 0, after: a ?? 0 });
  }
  return out;
}

const pts = (n) => (Math.round(Number(n || 0) * 10) / 10).toFixed(1);

/**
 * Plan one correction pass over one open week.
 *
 * @param {object} args
 * @param {object} args.rows      fetchLeagueRows for the league
 * @param {object} args.view      hydrate(rows)
 * @param {function} args.rehydrate  rows -> view, so the corrected lines can be read the
 *                                way the screen reads them
 * @param {object} args.period    the open, finished `periods` row
 * @param {Array}  args.feedLines the feed's weekly lines for that NFL week
 * @param {Map}    args.results   NFL team -> 'Win' | 'Tie' | 'Loss' for that week
 * @param {string} args.at        ISO time of the pass
 * @param {string|null} args.logPeriodId  the league's CURRENT week, which the activity
 *                                lines are filed under: a correction is news when it
 *                                lands, and its words name the week it changed
 * @param {function} [args.newId]
 * @returns {{ payload: object|null, summary: object }}
 *          payload null when nothing moved. `summary` is for the job's log line.
 */
export function planStatCorrections({ rows, view, rehydrate, period, feedLines, results, at, logPeriodId = null, newId = randomUUID }) {
  const leagueId = rows.leagues[0].id;
  const season = rows.seasons[0];
  const nflWeek = Number(period.nfl_week);
  const players = rows.players.filter((p) => p.league_id === leagueId);
  const playerById = new Map(players.map((p) => [p.id, p]));
  const teamById = new Map(rows.teams.map((t) => [t.id, t]));
  const slots = rows.roster_slots.filter((r) => r.period_id === period.id);
  const weekLabel = periodTitle(view, { type: period.type, number: period.number });
  const summary = { week: weekLabel, starters: 0, others: 0, rescored: false, held: null };

  /* ---- 1. starters ---- */
  const before = rows.stat_lines.filter((s) => s.period_id === period.id);
  const { writes } = planStatsPull({
    starters: slots.filter((r) => r.area === "starter"),
    players,
    teams: rows.teams,
    statLines: before,
    feedLines,
    results,
    at,
    periodId: period.id,
  });
  const byKey = new Map(before.map((s) => [s.team_id + "|" + s.slot, s]));
  const starterMoves = [];
  const lineWrites = [];
  for (const w of writes) {
    const old = byKey.get(w.team_id + "|" + w.slot) || null;
    if (old && old.source === "manual") continue; // a site admin's number stands
    /* A line in the one-number shape from before the scoring split (OQ-15) is never
     * corrected: no week that shape belongs to is still in its window, and it cannot be
     * compared category by category - see the same rule in server/stats.js. */
    if (old && !rowHasSplit(old) && (old.yards != null || old.tds != null)) continue;
    const changes = statChanges(old, w);
    if (!changes.length) continue;
    const row = w.id ? w : { ...w, id: newId() };
    lineWrites.push(row);
    starterMoves.push({ old, row, changes });
  }

  /* ---- 2. re-score ---- */
  let rescored = null;
  if (starterMoves.length) {
    const changedIds = new Set(lineWrites.map((r) => r.id));
    const after = rows.stat_lines
      .filter((s) => !changedIds.has(s.id))
      .concat(lineWrites);
    const afterView = rehydrate({ ...rows, stat_lines: after });
    const pastOf = (v) =>
      (v._meta.pastPeriods || []).find((p) => p.type === period.type && p.number === period.number) || null;
    const was = pastOf(view);
    const now = pastOf(afterView);
    if (!was || !now) {
      summary.held = "the week's rosters could not be read";
    } else {
      const out = rescoreFinishedWeek({
        state: view,
        period: { type: period.type, number: period.number },
        rosters: was.rosters,
        oldStats: was.statsEntry,
        newStats: now.statsEntry,
      });
      if (out.error) summary.held = out.error;
      else rescored = out;
    }
  }
  /* A week that cannot be re-scored keeps its starters' numbers too: a stat line that no
   * longer adds up to the saved result is exactly the state the re-score refuses to
   * work from next time. Bench and free agents still go through - they score nothing. */
  const startersApply = Boolean(rescored);

  /* ---- 3. bench and free agents (and the grey line behind every starter) ---- */
  const role = new Map(); // player uuid -> { role, team_id }
  for (const s of slots) {
    if (!s.player_id) continue;
    role.set(s.player_id, { role: s.area === "starter" ? "starter" : "bench", team_id: s.team_id, slot: s.slot });
  }
  const planned = planSeasonLines({
    players,
    feedLines: feedLines.map((l) => ({ ...l, week: nflWeek })),
    byWeek: new Map([[nflWeek, results]]),
    leagueId,
    seasonId: season.id,
    at,
  }).filter((r) => r.nfl_week === nflWeek);
  const existing = new Map(
    (rows.player_week_lines || [])
      .filter((r) => r.season_id === season.id && Number(r.nfl_week) === nflWeek)
      .map((r) => [r.player_id, r])
  );
  const weekLines = [];
  const otherMoves = [];
  for (const row of planned) {
    const old = existing.get(row.player_id) || null;
    const changes = statChanges(old, row);
    if (!changes.length) continue;
    const where = role.get(row.player_id);
    if (where && where.role === "starter") {
      /* His grey line follows his stat line - and only if that went through. */
      if (startersApply) weekLines.push(row);
      continue;
    }
    weekLines.push(row);
    otherMoves.push({ old, row, changes, where: where || null });
  }

  /* ---- the record ---- */
  const corrections = [];
  const events = [];
  const starterEvents = [];
  let summaryEvent = null;
  const pointsOf = (row, position) => roundPoints(computeStarterPoints(view, lineOf(row), position));

  /* What the correction did to the playoffs: who crossed a group line, and the champion.
   * Said once, in its own line, after the scores. */
  const names = Object.fromEntries((view.teams || []).map((t) => [t.id, t.name]));
  const playoffWords = startersApply ? playoffMoveWords(rescored.moves, rescored.champion, names) : "";
  if (startersApply) {
    const effect = period.type === "playoff"
      ? playoffWords || "Nobody changes group."
      : correctionEffect(rescored.changes);
    for (const m of starterMoves) {
      const p = playerById.get(m.row.player_id);
      const team = teamById.get(m.row.team_id);
      const position = p ? p.position : m.row.slot;
      const b = m.old ? pointsOf(m.old, position) : 0;
      const a = pointsOf(m.row, position);
      corrections.push({
        id: newId(),
        league_id: leagueId,
        season_id: season.id,
        period_id: period.id,
        nfl_week: nflWeek,
        player_id: p ? p.id : null,
        player_name: p ? p.name : "A player",
        position,
        nfl_team: p ? p.nfl_team : null,
        role: "starter",
        team_id: team ? team.id : null,
        team_name: team ? team.name : null,
        slot: m.row.slot,
        changes: m.changes,
        points_before: b,
        points_after: a,
        effect,
        created_at: at,
      });
      /* Points that did not move (a coach's result filled in as a Loss) say what did. */
      const what = pts(b) === pts(a)
        ? ": " + m.changes.map((x) => x.stat + " " + (x.before ?? "-") + " to " + (x.after ?? "-")).join(", ") + ", points unchanged."
        : " " + pts(b) + " to " + pts(a) + " points.";
      starterEvents.push(
        "Stat correction, " + weekLabel + ": " + (p ? p.name : "a player") +
          " (" + (team ? team.name : "a team") + ")" + what +
          (starterMoves.length === 1 ? " " + effect : "")
      );
    }
    if (starterMoves.length > 1) summaryEvent = weekLabel + " re-scored after stat corrections. " + effect;
    summary.starters = starterMoves.length;
    summary.rescored = true;
  }

  for (const m of otherMoves) {
    const p = playerById.get(m.row.player_id);
    if (!p) continue;
    const team = m.where ? teamById.get(m.where.team_id) : null;
    corrections.push({
      id: newId(),
      league_id: leagueId,
      season_id: season.id,
      period_id: period.id,
      nfl_week: nflWeek,
      player_id: p.id,
      player_name: p.name,
      position: p.position,
      nfl_team: p.nfl_team,
      role: m.where ? "bench" : "fa",
      team_id: team ? team.id : null,
      team_name: team ? team.name : null,
      slot: null,
      changes: m.changes,
      points_before: m.old ? pointsOf(m.old, p.position) : 0,
      points_after: pointsOf(m.row, p.position),
      effect: m.where ? "Bench - no team score changes." : "Free agent - no team score changes.",
      created_at: at,
    });
  }
  const others = corrections.length - summary.starters;
  /* Oldest first, as written: the bench line, each starter, then the summary - so the
   * log, newest first, opens on what the week now looks like. */
  if (others > 0) {
    events.push(
      "Stat corrections, " + weekLabel + ": " + others + " bench and free-agent player" +
        (others === 1 ? "" : "s") + ". No team's score changes."
    );
  }
  events.push(...starterEvents);
  if (summaryEvent) events.push(summaryEvent);
  /* A regular week's correction says its own places; one that also moved the playoff cut
   * says that too, in a line of its own. */
  if (playoffWords && period.type === "week") events.push("Playoffs: " + playoffWords);
  summary.others = others;

  if (!corrections.length && !weekLines.length) return { payload: null, summary };

  /* ---- the re-scored week, as rows ---- */
  const uuidOfTeam = new Map(rows.teams.map((t) => [t.legacy_id, t.id]));
  const resultRows = [];
  const totals = [];
  /* What the playoff groups now are, for operations.js to write after the payload: the
   * open round's bracket and the champion. Null when nothing crossed a line. */
  let settle = null;
  if (startersApply) {
    const wasRank = new Map((view.weeklyResults || []).map((r) => [r.id, r.rank]));
    for (const r of rescored.state.weeklyResults) {
      const thisWeek = r.period.type === period.type && r.period.number === period.number;
      /* Every result of THIS week, and any playoff result whose place the regrouping moved. */
      if (!thisWeek && wasRank.get(r.id) === r.rank) continue;
      resultRows.push({
        id: r.id,
        rank: r.rank,
        raw_score: r.rawScore,
        standings_points: r.standingsPoints,
        coach_result: r.coachResult ?? null,
        tds: r.tds,
        yards: r.yards,
        best_player: r.bestPlayer ?? null,
      });
    }
    if ((rescored.moves && rescored.moves.length) || rescored.champion) {
      const cfg = rescored.state.playoffConfig || {};
      settle = {
        activeTeamIds: rescored.state.currentPeriod.type === "playoff" && !cfg.completed ? cfg.activeTeamIds || [] : null,
        champion: rescored.champion ? rescored.champion.to : undefined,
      };
    }
    for (const c of period.type === "week" ? rescored.changes : []) {
      const teamUuid = uuidOfTeam.get(c.teamId);
      const row = rows.team_totals.find(
        (t) => t.season_id === season.id && t.team_id === teamUuid && t.scope === "regular"
      );
      const team = rescored.state.teams.find((t) => t.id === c.teamId);
      if (!row || !team) continue;
      const cum = team.cumulative;
      totals.push({
        id: row.id,
        standings_points: cum.standingsPoints,
        week_wins: cum.weekWins,
        coach_wins: cum.coachWins,
        total_tds: cum.totalTDs,
        total_yards: cum.totalYards,
        best_player: cum.bestPlayer ?? null,
      });
    }
  }

  return {
    payload: {
      stat_lines: startersApply ? lineWrites : [],
      results: resultRows,
      totals,
      week_lines: weekLines,
      corrections,
      events: events.map((text) => ({ season_id: season.id, period_id: logPeriodId || period.id, type: "correction", text })),
    },
    settle,
    summary,
  };
}
