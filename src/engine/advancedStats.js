/* Pigskin Poker - League -> Advanced Stats (Scott, 2026-12-21, mockup round 2).
 *
 * Fun numbers for managers to browse: their own season, the league's leaders and records,
 * and any player's season in this league - who had him, how often he sat in free agency,
 * how often he was stolen.
 *
 * READ-ONLY, AND WORKED OUT EVERY TIME. Nothing here is stored and NOTHING IN THE GAME READS
 * IT. Every number comes from what the league already loads:
 *
 *   weeklyResults       each finished week's team scores and places, as finalize saved them
 *   _meta.pastPeriods   each finished week's rosters and stat lines
 *   _meta.chatLog       what each week's schemes did (`scheme_moves`, src/recap/moves.js)
 *   _meta.playerWeeks   the feed's line for every pool player, every NFL week
 *
 * SCORED REGULAR-SEASON WEEKS ONLY. A week counts here once it is finalized, so nothing moves
 * while games are being played. Playoff rounds are left out: every team is dealt in them but
 * only the bracket is playing for anything, and a team's "weeks won" would stop meaning one
 * thing.
 *
 * A STARTER'S POINTS are his team's stat line for that week, priced exactly as finalize
 * priced it - the number that counted. A bench player's or a free agent's are the feed's line
 * priced the same way (`computeStarterPoints`), what he would have scored in a lineup. A week
 * with no line (a bye, a game he missed) has no points and does not count against his average,
 * as on every other screen (playerPoints.js).
 */

import { STARTER_SLOTS } from "./constants.js";
import { periodLabel } from "./helpers.js";
import { computeStarterPoints, roundPoints } from "./scoring.js";
import { isTable } from "./table.js";
import { isNflPlayoffs } from "./nflPlayoffs.js";
import { abbrFor } from "./nflTeams.js";

const POSITIONS = ["QB", "RB", "WR", "TE"];
const round1 = (n) => roundPoints(n);

const samePeriod = (a, b) => !!a && !!b && a.type === b.type && a.number === b.number;

/** "1st", "2nd", "11th". */
export function ordinal(n) {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return n + "th";
  return n + ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
}

/** Does this league get the tab? Season leagues only - a Weekly league has a Leaderboard. */
export function hasAdvancedStats(state) {
  return !!state && !isTable(state) && !isNflPlayoffs(state);
}

/* The scored regular-season weeks, oldest first, each with everything this file reads.
 *
 * A week is SCORED when finalize saved its results, and that is all the team numbers need.
 * Its rosters are a second record (`_meta.pastPeriods`) that a week can lack - one imported
 * from the artifact, or seeded with results alone as the local demo league's Week 1 is - so
 * `hasRosters` says whether it can speak for players too. A player's weeks count only those. */
function finishedWeeks(state) {
  const meta = state._meta || {};
  const past = Array.isArray(meta.pastPeriods) ? meta.pastPeriods : [];
  const log = Array.isArray(meta.chatLog) ? meta.chatLog : [];
  const results = (state.weeklyResults || []).filter((r) => r.period && r.period.type !== "playoff");
  const periods = [];
  results.forEach((r) => {
    if (!periods.some((p) => samePeriod(p, r.period))) periods.push({ type: r.period.type, number: r.period.number });
  });
  return periods
    .map((period) => {
      const kept = past.find((p) => samePeriod(p, period));
      const entry = log.find((e) => samePeriod(e, period));
      const rosters = (kept && kept.rosters) || {};
      return {
        period,
        label: periodLabel(period),
        number: period.number,
        nflWeek: kept ? kept.nflWeek ?? null : entry ? entry.nflWeek ?? null : null,
        rosters,
        hasRosters: Object.keys(rosters).length > 0,
        statsEntry: (kept && kept.statsEntry) || {},
        moves: entry && Array.isArray(entry.moves) ? entry.moves : [],
        results: results.filter((r) => samePeriod(r.period, period)),
      };
    })
    .sort((a, b) => a.number - b.number);
}

/* Where a player sat in one week: { teamId, area: "starter"|"bench", slot } or null. */
function holderIn(week, playerId) {
  for (const [teamId, roster] of Object.entries(week.rosters)) {
    if (!roster) continue;
    for (const slot of STARTER_SLOTS) {
      if (roster.starters && roster.starters[slot] === playerId) return { teamId, area: "starter", slot };
    }
    if ((roster.bench || []).includes(playerId)) return { teamId, area: "bench", slot: null };
  }
  return null;
}

/* A player's points in one week, or null when there is nothing to price. */
function pointsFor(state, week, player, held) {
  if (held && held.area === "starter") {
    const line = (week.statsEntry[held.teamId] || {})[held.slot];
    if (line) return round1(computeStarterPoints(state, line, player.position));
  }
  const lines = state._meta && state._meta.playerWeeks && state._meta.playerWeeks[player.id];
  const line = lines && week.nflWeek != null ? lines[week.nflWeek] : null;
  return line ? round1(computeStarterPoints(state, line, player.position)) : null;
}

/* A coach's result in one week: "Win" / "Tie" / "Loss", or null. */
function coachResultFor(state, week, player, held) {
  if (held && held.area === "starter") {
    const line = (week.statsEntry[held.teamId] || {})[held.slot];
    if (line && line.result) return line.result;
  }
  const lines = state._meta && state._meta.playerWeeks && state._meta.playerWeeks[player.id];
  const line = lines && week.nflWeek != null ? lines[week.nflWeek] : null;
  return line && line.result ? line.result : null;
}

function recordText(r) {
  return r.w + "-" + r.l + (r.t ? "-" + r.t : "");
}

/**
 * Every number the Advanced Stats tab shows, worked out once.
 *
 * @returns {null | {
 *   weeks: Array<{ number, label, nflWeek }>,
 *   players: Array<PlayerSeason>, byId: Object<string, PlayerSeason>,
 *   teams: Array<TeamSeason>, teamById: Object<string, TeamSeason>,
 *   league: {...}
 * }} null when no regular-season week has been scored yet.
 */
export function advancedStats(state) {
  if (!hasAdvancedStats(state)) return null;
  const weeks = finishedWeeks(state);
  if (!weeks.length) return null;
  const teamName = (id) => ((state.teams || []).find((t) => t.id === id) || {}).name || "A team no longer in the league";
  const pool = state.playerPool || [];
  /* Only a week whose rosters were kept can say who had a player. */
  const rosterWeeks = weeks.filter((w) => w.hasRosters);

  /* ---- every player, every week ---- */
  const players = pool.map((p) => {
    const rows = rosterWeeks.map((w) => {
      const held = holderIn(w, p.id);
      const pts = p.position === "Coach" ? null : pointsFor(state, w, p, held);
      return {
        number: w.number,
        label: w.label,
        teamId: held ? held.teamId : null,
        area: held ? held.area : "fa",
        points: pts,
        result: p.position === "Coach" ? coachResultFor(state, w, p, held) : null,
      };
    });
    return { player: p, rows };
  });

  /* ---- what the schemes did to each player ---- */
  const stolen = {};
  const blocked = {};
  weeks.forEach((w) => w.moves.forEach((m) => {
    if (m.type === "steal" && !m.skipped && !m.swap && m.gotId) stolen[m.gotId] = (stolen[m.gotId] || 0) + 1;
    if (m.type === "block" && m.playerId) blocked[m.playerId] = (blocked[m.playerId] || 0) + 1;
  }));

  const seasons = players.map(({ player, rows }) => {
    const on = rows.filter((r) => r.teamId);
    const priced = rows.filter((r) => r.points != null);
    const starts = rows.filter((r) => r.area === "starter");
    const byTeam = {};
    on.forEach((r) => {
      const t = byTeam[r.teamId] || (byTeam[r.teamId] = { weeks: 0, startedPoints: 0 });
      t.weeks += 1;
      if (r.area === "starter" && r.points != null) t.startedPoints += r.points;
    });
    Object.values(byTeam).forEach((t) => { t.startedPoints = round1(t.startedPoints); });
    const best = priced.reduce((b, r) => (!b || r.points > b.points ? r : b), null);
    const record = { w: 0, l: 0, t: 0 };
    if (player.position === "Coach") {
      starts.forEach((r) => { if (r.result === "Win") record.w++; else if (r.result === "Loss") record.l++; else if (r.result === "Tie") record.t++; });
    }
    return {
      id: player.id,
      name: player.name,
      position: player.position,
      nflTeam: abbrFor(player.team) || player.team,
      retired: !!player.retired,
      rows,
      weeks: rows.length,
      on: on.length,
      fa: rows.length - on.length,
      pct: rows.length ? Math.round((on.length / rows.length) * 100) : 0,
      benched: rows.filter((r) => r.area === "bench").length,
      starts: starts.length,
      startedPoints: round1(starts.reduce((a, r) => a + (r.points || 0), 0)),
      games: priced.length,
      avg: priced.length ? round1(priced.reduce((a, r) => a + r.points, 0) / priced.length) : null,
      best: best ? { points: best.points, label: best.label, teamId: best.teamId, area: best.area } : null,
      stolen: stolen[player.id] || 0,
      blocked: blocked[player.id] || 0,
      byTeam,
      teamCount: Object.keys(byTeam).length,
      coachRecord: player.position === "Coach" ? record : null,
      coachRecordText: player.position === "Coach" ? recordText(record) : null,
    };
  });
  const byId = {};
  seasons.forEach((s) => { byId[s.id] = s; });
  const ptsIn = (id, number) => {
    const s = byId[id];
    const r = s ? s.rows.find((x) => x.number === number) : null;
    return r ? r.points : null;
  };

  /* ---- the players worth listing: dealt at least once, or scored at least once ---- */
  const listed = seasons.filter((s) => s.position !== "Coach" && (s.on > 0 || s.games > 0));

  /* ---- top-10 at each position, by average (needs a few games to count) ---- */
  const minGames = Math.max(1, Math.min(3, rosterWeeks.length));
  const studIds = new Set();
  POSITIONS.forEach((pos) => {
    listed
      .filter((s) => s.position === pos && s.games >= minGames && s.avg != null)
      .sort((a, b) => b.avg - a.avg)
      .slice(0, 10)
      .forEach((s) => studIds.add(s.id));
  });

  /* ---- every team ---- */
  const teamIds = Array.from(new Set(weeks.flatMap((w) => w.results.map((r) => r.teamId))));
  const teams = teamIds.map((id) => {
    const res = weeks.map((w) => {
      const r = w.results.find((x) => x.teamId === id);
      return r ? { number: w.number, label: w.label, score: r.rawScore, rank: r.rank, of: w.results.length,
        leagueAvg: round1(w.results.reduce((a, x) => a + x.rawScore, 0) / w.results.length) } : null;
    }).filter(Boolean);
    const scores = res.map((r) => r.score);
    const benchPoints = round1(weeks.reduce((a, w) => {
      const roster = w.rosters[id];
      return a + ((roster && roster.bench) || []).filter(Boolean).reduce((b, pid) => b + (ptsIn(pid, w.number) || 0), 0);
    }, 0));
    const studs = weeks.reduce((a, w) => {
      const roster = w.rosters[id];
      if (!roster) return a;
      return a + Object.values(roster.starters || {}).concat(roster.bench || []).filter((pid) => pid && studIds.has(pid)).length;
    }, 0);
    const moves = [];
    weeks.forEach((w) => w.moves.filter((m) => m.teamId === id).forEach((m) => moves.push({ week: w, m })));
    const count = (type) => moves.filter((x) => x.m.type === type).length;
    return {
      id,
      name: teamName(id),
      results: res,
      weeksPlayed: res.length,
      total: round1(scores.reduce((a, b) => a + b, 0)),
      avg: res.length ? round1(scores.reduce((a, b) => a + b, 0) / res.length) : 0,
      high: res.length ? Math.max(...scores) : 0,
      low: res.length ? Math.min(...scores) : 0,
      wins: res.filter((r) => r.rank === 1).length,
      lasts: res.filter((r) => r.rank === r.of && r.of > 1).length,
      topThree: res.filter((r) => r.rank <= 3).length,
      benchPoints,
      studs,
      blocks: count("block"),
      steals: count("steal"),
      redraws: count("redraw"),
      moves,
    };
  });
  const teamById = {};
  teams.forEach((t) => { teamById[t.id] = t; });

  /* ---- each scheme, in points ---- */
  const schemeLines = (team) => team.moves.map(({ week, m }) => {
    const nameOf = (pid) => (byId[pid] ? byId[pid].name : "a player");
    const p = (pid) => {
      const v = ptsIn(pid, week.number);
      return v == null ? "-" : v.toFixed(1);
    };
    if (m.type === "block") {
      const kept = ptsIn(m.playerId, week.number);
      const others = m.attempts || 0;
      const pos = m.position || (byId[m.playerId] ? byId[m.playerId].position : "");
      const tail = others === 0 ? "Nobody else was stealing a " + pos + "."
        : others === 1 ? "1 other team was stealing a " + pos + "."
          : others + " other teams were stealing a " + pos + ".";
      return { number: week.number, type: "block", text: "Kept " + nameOf(m.playerId) + " (" + p(m.playerId) + "). " + tail, net: null, kept: kept || 0 };
    }
    if (m.skipped || !m.gotId) {
      return { number: week.number, type: m.type, text: (m.type === "steal" ? "Steal" : "Redraw") + " at " + (m.position || "?") + " did not go through - nobody to take.", net: null };
    }
    const got = ptsIn(m.gotId, week.number);
    const gave = ptsIn(m.playerId, week.number);
    const net = got == null && gave == null ? null : round1((got || 0) - (gave || 0));
    const text = m.type === "steal"
      ? "Took " + nameOf(m.gotId) + " (" + p(m.gotId) + ")" + (m.fromTeamId ? " from " + teamName(m.fromTeamId) : "") + ". Gave up " + nameOf(m.playerId) + " (" + p(m.playerId) + ")."
      : "Gave up " + nameOf(m.playerId) + " (" + p(m.playerId) + "). Got " + nameOf(m.gotId) + " (" + p(m.gotId) + ").";
    return { number: week.number, type: m.type, text, net };
  });
  teams.forEach((t) => {
    t.schemeLines = schemeLines(t);
    const sum = (type) => round1(t.schemeLines.filter((x) => x.type === type && x.net != null).reduce((a, x) => a + x.net, 0));
    t.stealNet = sum("steal");
    t.redrawNet = sum("redraw");
    t.blockKept = round1(t.schemeLines.filter((x) => x.type === "block").reduce((a, x) => a + (x.kept || 0), 0));
    const steals = t.schemeLines.filter((x) => x.type === "steal" && x.net != null);
    t.stealsPaid = steals.filter((x) => x.net > 0).length;
    t.stealsCounted = steals.length;
    /* Taken from this team: the player, who took him, and what he scored for them. */
    t.takenFrom = [];
    weeks.forEach((w) => w.moves.forEach((m) => {
      if (m.type === "steal" && !m.skipped && !m.swap && m.gotId && m.fromTeamId === t.id) {
        t.takenFrom.push({ number: w.number, by: teamName(m.teamId), name: byId[m.gotId] ? byId[m.gotId].name : "a player", points: ptsIn(m.gotId, w.number) });
      }
    }));
  });

  /* ---- league-wide lists ---- */
  const allGames = [];
  seasons.forEach((s) => s.rows.forEach((r) => {
    if (s.position !== "Coach" && r.points != null) allGames.push({ s, r });
  }));
  const startedGames = allGames.filter((g) => g.r.area === "starter").sort((a, b) => b.r.points - a.r.points);
  const faGames = allGames.filter((g) => g.r.area === "fa").sort((a, b) => b.r.points - a.r.points);
  const benchWeeks = [];
  weeks.forEach((w) => Object.entries(w.rosters).forEach(([tid, roster]) => {
    const pts = ((roster && roster.bench) || []).filter(Boolean).reduce((a, pid) => a + (ptsIn(pid, w.number) || 0), 0);
    benchWeeks.push({ teamId: tid, label: w.label, points: round1(pts) });
  }));
  benchWeeks.sort((a, b) => b.points - a.points);
  const margins = weeks.map((w) => {
    const sorted = w.results.slice().sort((a, b) => a.rank - b.rank);
    return sorted.length >= 2 ? { teamId: sorted[0].teamId, label: w.label, by: round1(sorted[0].rawScore - sorted[1].rawScore) } : null;
  }).filter(Boolean);

  const teamWeeks = [];
  teams.forEach((t) => t.results.forEach((r) => teamWeeks.push({ t, r })));
  const bestWeek = teamWeeks.slice().sort((a, b) => b.r.score - a.r.score)[0] || null;
  const worstWeek = teamWeeks.slice().sort((a, b) => a.r.score - b.r.score)[0] || null;
  const mostWins = teams.slice().sort((a, b) => b.wins - a.wins)[0] || null;
  const mostLasts = teams.slice().sort((a, b) => b.lasts - a.lasts)[0] || null;
  const bigMargin = margins.slice().sort((a, b) => b.by - a.by)[0] || null;
  const smallMargin = margins.slice().sort((a, b) => a.by - b.by)[0] || null;

  const records = [];
  if (bestWeek) records.push({ label: "Best week by a team", who: bestWeek.t.name, when: bestWeek.r.label, value: bestWeek.r.score.toFixed(1) });
  if (worstWeek) records.push({ label: "Worst week by a team", who: worstWeek.t.name, when: worstWeek.r.label, value: worstWeek.r.score.toFixed(1) });
  if (startedGames[0]) records.push({ label: "Best game by a player", who: startedGames[0].s.name, when: teamName(startedGames[0].r.teamId) + ", " + startedGames[0].r.label, value: startedGames[0].r.points.toFixed(1), playerId: startedGames[0].s.id });
  if (faGames[0]) records.push({ label: "Best free-agent week", who: faGames[0].s.name, when: "nobody had him, " + faGames[0].r.label, value: faGames[0].r.points.toFixed(1), playerId: faGames[0].s.id });
  if (bigMargin) records.push({ label: "Biggest win of a week", who: teamName(bigMargin.teamId), when: "by " + bigMargin.by.toFixed(1) + ", " + bigMargin.label, value: "+" + bigMargin.by.toFixed(1) });
  if (smallMargin && margins.length > 1) records.push({ label: "Closest win of a week", who: teamName(smallMargin.teamId), when: "by " + smallMargin.by.toFixed(1) + ", " + smallMargin.label, value: "+" + smallMargin.by.toFixed(1) });
  if (benchWeeks[0] && benchWeeks[0].points > 0) records.push({ label: "Most points on a bench", who: teamName(benchWeeks[0].teamId), when: benchWeeks[0].label, value: benchWeeks[0].points.toFixed(1) });
  if (mostWins && mostWins.wins > 0) records.push({ label: "Most weeks won", who: mostWins.name, when: "of " + weeks.length, value: String(mostWins.wins) });
  if (mostLasts && mostLasts.lasts > 0) records.push({ label: "Most weeks finishing last", who: mostLasts.name, when: "of " + weeks.length, value: String(mostLasts.lasts) });

  const leaders = {};
  POSITIONS.forEach((pos) => {
    leaders[pos] = listed
      .filter((s) => s.position === pos && s.starts > 0)
      .sort((a, b) => b.startedPoints - a.startedPoints || b.starts - a.starts)
      .slice(0, 10);
  });
  leaders.Coach = seasons
    .filter((s) => s.position === "Coach" && s.starts > 0)
    .sort((a, b) => b.coachRecord.w - a.coachRecord.w || a.coachRecord.l - b.coachRecord.l || b.starts - a.starts)
    .slice(0, 10);

  const pairs = [];
  listed.forEach((s) => Object.entries(s.byTeam).forEach(([tid, t]) => pairs.push({ s, teamId: tid, teamName: teamName(tid), weeks: t.weeks })));
  pairs.sort((a, b) => b.weeks - a.weeks || (b.s.avg || 0) - (a.s.avg || 0));

  const rostered = {
    most: listed.slice().sort((a, b) => b.on - a.on || (b.avg || 0) - (a.avg || 0)).slice(0, 15),
    /* The good players who sat in free agency most: the 40 best averages, then most weeks
     * unowned. Without the first cut this list is every backup nobody ever wanted. */
    least: listed.filter((s) => s.avg != null).sort((a, b) => b.avg - a.avg).slice(0, 40)
      .sort((a, b) => b.fa - a.fa || b.avg - a.avg).slice(0, 15),
  };

  const mostStolen = listed.filter((s) => s.stolen > 0).sort((a, b) => b.stolen - a.stolen || (b.avg || 0) - (a.avg || 0)).slice(0, 10);

  const schemeMax = { blocks: 0, steals: 0, redraws: 0 };
  teams.forEach((t) => ["blocks", "steals", "redraws"].forEach((k) => { schemeMax[k] = Math.max(schemeMax[k], t[k]); }));

  const leagueAvg = teamWeeks.length ? round1(teamWeeks.reduce((a, x) => a + x.r.score, 0) / teamWeeks.length) : 0;

  return {
    weeks: weeks.map((w) => ({ number: w.number, label: w.label, nflWeek: w.nflWeek })),
    /* How many weeks the player numbers cover - fewer than `weeks` when one lost its rosters. */
    playerWeekCount: rosterWeeks.length,
    firstLabel: weeks[0].label,
    lastLabel: weeks[weeks.length - 1].label,
    players: listed,
    allPlayers: seasons,
    byId,
    teams,
    teamById,
    leagueAvg,
    league: {
      leaders,
      topGames: startedGames.slice(0, 10).map((g) => ({ playerId: g.s.id, name: g.s.name, position: g.s.position, teamName: teamName(g.r.teamId), label: g.r.label, points: g.r.points })),
      records,
      rostered,
      mostStolen,
      schemeMax,
      pairs: pairs.slice(0, 12),
      studs: teams.slice().sort((a, b) => b.studs - a.studs),
    },
  };
}

/**
 * One team's place among the league on a number, "2nd" - a tie shares the better place and
 * says so, "T-2nd".
 * @param {"high"|"low"} better which end is best
 */
export function placeAmong(teams, teamId, key, better = "high") {
  const me = teams.find((t) => t.id === teamId);
  if (!me) return null;
  const v = me[key];
  const ahead = teams.filter((t) => (better === "high" ? t[key] > v : t[key] < v)).length;
  /* Level with another team: "T-1st", so six teams on 0 steals are not each told they lead. */
  const tied = teams.some((t) => t.id !== teamId && t[key] === v);
  return (tied ? "T-" : "") + ordinal(ahead + 1);
}
