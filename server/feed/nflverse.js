/* The stats feed, such as it is: two CSV files and no dependency.
 *
 * WHY NFLVERSE. Free, no key, no account, no terms-of-service exposure, and it is
 * `fetch` against a URL that returns a file - which keeps the promise in CLAUDE.md about
 * dependencies staying boring. Its depth charts are SOURCED FROM ESPN, so going direct
 * to ESPN would buy a few hours of freshness and cost a second set of player ids to
 * reconcile against an undocumented endpoint. See docs/PHASE-4-PLAN.md section 5.1.
 *
 * WHY THIS DOES NOT DOWNLOAD 45MB. depth_charts_<season>.csv is the whole season's
 * snapshots in one file, ~45MB, and it is written NEWEST FIRST. Every row carries the
 * `dt` of the snapshot it belongs to, so this reads until `dt` changes and then aborts
 * the request. That is a few hundred KB, not forty-five megabytes, and it is why the
 * refresh can live in an ordinary request handler. Verified against the live file on
 * 2026-08-28; if nflverse ever reorders it, `readLatestSnapshot` still returns the right
 * answer, it just reads further - so this is an optimisation, not a correctness bet.
 *
 * NOTHING HERE TOUCHES THE DATABASE. It fetches, parses, and returns plain objects.
 * The decisions about what to do with them live in server/operations.js.
 */

import { NFL_TEAM_ABBR } from "../../src/engine/nflTeams.js";
import { instantOf } from "../tz.js";

/* -------------------------------------------------------------- sources -- */

export const DEPTH_CHART_URL = (season) =>
  "https://github.com/nflverse/nflverse-data/releases/download/depth_charts/depth_charts_" +
  season +
  ".csv";

/* Carries away_coach / home_coach, and the game results the Coach slot will score from
 * when the stats pull lands.
 *
 * THE POOL REFRESH NO LONGER READS THE COACHES OUT OF IT. Scott's decision, 2026-09-04:
 * this file's coach columns were wrong for his league on the day he checked - it had
 * John Harbaugh with the Giants, Todd Monken at Cleveland, and it spelled Klint Kubiak
 * "Klint Kubliak" - so head coaches became commissioner-maintained. `coachesFromGames`
 * stays exported and tested because the results half of this file is still the plan for
 * Coach scoring; nothing calls the coach half any more. See docs/OPEN-QUESTIONS.md OQ-4d. */
export const GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv";

/* Weekly roster status - who is actually on the active roster, and who is on IR.
 *
 * WHY A SECOND FILE. The depth chart carries twelve columns and none of them is injury
 * status: the "IR" tag ESPN shows on its own site is dropped from the extract. Rank
 * alone catches most of it, because ESPN demotes an injured player down the chart - on
 * 2026-09-04 Jayden Higgins was Houston's WR7 the day after his season ended - but that
 * reordering lags by a day or two, and this file does not.
 *
 * WHY IT IS READ IN FULL. Unlike the depth chart this one is NOT grouped by snapshot and
 * is not in week order (2025 opens 16, 17, 9), so there is no prefix worth stopping
 * after and no suffix worth range-requesting. It is ~940KB per week and reached 15.4MB
 * by the end of 2025, uncompressed on the wire. That is why the caller treats a failure
 * here as survivable and refreshes on depth charts alone. */
export const ROSTER_URL = (season) =>
  "https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_" +
  season +
  ".csv";

/* nflverse abbreviation -> the full names the player pool has always used.
 *
 * DERIVED FROM src/engine/nflTeams.js RATHER THAN TYPED AGAIN (2026-09-08). That map is
 * the other direction - our name to the three letters a roster row shows - and it went in
 * when the row started naming a player's opponent. Two hand-written team tables in one
 * repository is one rename away from the feed and the screens disagreeing about a team,
 * so this one is the flip of that one plus the alternates below.
 *
 * THE ALTERNATES ARE WHY THIS TABLE IS NOT ONE-TO-ONE, and they must stay: nflverse
 * writes Jacksonville as JAX in one file and JAC in another, and the Rams as LAR or LA,
 * so 34 keys point at 32 teams. That is exactly what makes this table useless for asking
 * "how do I write this team short?", which is the question nflTeams.js exists to answer. */
export const NFL_TEAMS = {
  ...Object.fromEntries(Object.entries(NFL_TEAM_ABBR).map(([name, abbr]) => [abbr, name])),
  JAC: "Jacksonville Jaguars",
  LA: "Los Angeles Rams",
};

/* The 32, as the player pool spells them. Derived from the map above rather than typed
 * again, so a rename there cannot leave two lists disagreeing - and de-duplicated,
 * because NFL_TEAMS carries the alternate abbreviations the file uses in different
 * seasons (JAX/JAC, LA/LAR) pointing at one team each.
 *
 * The head-coach screen (issue #40) is the reason this is exported: it lists teams, not
 * players, so it needs the canonical set even for a team whose coach row has gone
 * missing. Sorted, because it is rendered in this order. */
export const NFL_TEAM_NAMES = [...new Set(Object.values(NFL_TEAMS))].sort();

/* How deep the pool goes at each position, decided by the designer on 2026-08-28.
 * 1 QB, 2 RB, 2 WR, 1 TE per NFL team = 192 rows. Deliberately no WR3s, no second tight
 * ends, and no ranking step. Two backs because of committee backfields.
 * See docs/PHASE-4-PLAN.md section 4.2.
 *
 * Head coaches were part of this until 2026-09-04 and are not any more - they are the
 * commissioner's to keep, so the feed does not produce them. The pool is still 224 rows
 * in a league: 192 from here plus the 32 coaches nobody but him touches. */
export const POOL_DEPTH = { QB: 1, RB: 2, WR: 2, TE: 1 };

/* Grab Bag - Playoffs (OQ-55) deals each team's QB and TE with a backup, and the next
 * healthy man moves up when somebody on the injury report is out - so its pool is deeper
 * than anything it deals. */
export const PLAYOFFS_POOL_DEPTH = { QB: 3, RB: 5, WR: 6, TE: 3 };

/* The regular season and the playoffs. nflverse numbers the playoffs straight on - weeks
 * 19 to 22 - so the two never share a week number; only the PRESEASON does, and its rows
 * are never wanted. */
const COUNTS = (seasonType) => !seasonType || seasonType === "REG" || seasonType === "POST";

/* nflverse roster status -> the pool status the game already understands.
 *
 * `status` is the NFL's own roster designation, not an injury report: ACT is the active
 * roster, RES is reserve (injured reserve, PUP, non-football injury), DEV is the
 * practice squad, and CUT / RET / EXE / INA / TRD are the various ways of not being on
 * the team this week. Only RES means "hurt", which is why it is the only one that maps
 * to IR; everything else that is not ACT simply is not playing, which is OUT.
 *
 * Anything unrecognised maps to Active on purpose. A status nflverse adds later must not
 * silently bench a starter - a player wrongly OUT is a hole in the deal, and a player
 * wrongly Active is a bad week the commissioner can see and fix.
 *
 * INA IS ACTIVE SINCE 2026-12-20 (OQ-53, Scott). INA is GAME-DAY INACTIVE: he was on the
 * team and did not dress for that one game. It used to be OUT, and since the newest week
 * in the file at a Tuesday deal is LAST week's, a player who sat out one game was kept
 * out of the next whole week. Jahmyr Gibbs, inactive in week 14 and playing in week 15,
 * sat on the OUT tab all of week 15; in weeks 5-14 of 2026, 172 of 521 inactive skill
 * players dressed the very next week. Whether a hurt player is dealt is now the injury
 * pill's question (`injuryTag`, src/engine/injuries.js), not this file's. */
export const ROSTER_STATUS = {
  ACT: "Active",
  RES: "IR",
  DEV: "OUT",
  CUT: "OUT",
  RET: "OUT",
  EXE: "OUT",
  INA: "Active",
  TRD: "OUT",
  TRC: "OUT",
};

export const poolStatusOf = (rosterStatus) =>
  rosterStatus == null || rosterStatus === "" ? "Active" : (ROSTER_STATUS[rosterStatus] ?? "Active");

/* ----------------------------------------------------------------- csv -- */

/* A single CSV line. Small on purpose: it handles quoted fields and doubled quotes,
 * which is all these two files use, and nothing else. */
export function parseCsvLine(line) {
  const out = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      out.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out;
}

/** Rows as objects keyed by header, from whole CSV text. */
export function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) return [];
  const header = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    const row = {};
    header.forEach((h, i) => {
      row[h] = cells[i] ?? "";
    });
    return row;
  });
}

/* ------------------------------------------------------- depth charts -- */

/**
 * Read a CSV stream row by row and stop as soon as the caller has seen enough.
 *
 * BOTH BIG FILES ARE READ THIS WAY, which is why this is generic. The depth chart is
 * ~45MB written newest-first, so the refresh stops when the snapshot `dt` changes; the
 * weekly stats file is ~8.7MB ordered by week ascending, so a pull stops once the week
 * it wants has gone by. Neither needs range requests, a cache, or new infrastructure -
 * just the discipline of not reading to the end. See docs/PHASE-4-PLAN.md section 5.2.
 *
 * `onRow` returns true to stop. `onEnough` is then called so the caller can abort the
 * HTTP request rather than let the rest of the file arrive.
 *
 * @returns {{ stoppedEarly: boolean }} false means the whole file was read, which is
 *   correct but slow - and is the signal that the file's order has changed.
 */
export async function readCsvRows(stream, { onRow, onEnough } = {}) {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let buffer = "";
  let header = null;
  let done = false;

  const takeLine = (line) => {
    if (!line) return false;
    if (!header) {
      header = parseCsvLine(line);
      return false;
    }
    const cells = parseCsvLine(line);
    const row = {};
    header.forEach((h, i) => {
      row[h] = cells[i] ?? "";
    });
    return onRow(row) === true;
  };

  while (!done) {
    const { value, done: streamDone } = await reader.read();
    if (streamDone) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl).replace(/\r$/, "");
      buffer = buffer.slice(nl + 1);
      if (takeLine(line)) {
        done = true;
        break;
      }
    }
  }

  if (done && onEnough) onEnough();
  try {
    await reader.cancel();
  } catch {
    /* the stream is already going away; nothing to do */
  }
  if (!done) takeLine(buffer.replace(/\r$/, ""));

  return { stoppedEarly: done };
}

/**
 * Read only the newest snapshot out of a depth-chart stream, then stop.
 *
 * Keeps rows whose `dt` matches the first data row's and returns as soon as a different
 * `dt` appears - the file is written newest-first, so that is the whole current chart.
 */
export async function readLatestSnapshot(stream, { onEnough } = {}) {
  let snapshotAt = null;
  const rows = [];
  await readCsvRows(stream, {
    onEnough,
    onRow: (row) => {
      if (snapshotAt === null) snapshotAt = row.dt;
      if (row.dt !== snapshotAt) return true; // a different snapshot: we have what we need
      rows.push(row);
      return false;
    },
  });
  return { snapshotAt, rows };
}

/**
 * Every team's current offensive skill-position depth chart.
 * @returns {{ snapshotAt: string, players: Array }}
 */
export async function fetchDepthChart({ season, fetchImpl = fetch } = {}) {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const res = await fetchImpl(DEPTH_CHART_URL(season), {
    signal: controller ? controller.signal : undefined,
  });
  if (!res.ok) {
    throw new Error("nflverse depth charts returned HTTP " + res.status + " for " + season);
  }
  if (!res.body || typeof res.body.getReader !== "function") {
    // No streaming available (some test doubles): fall back to the whole text.
    const rows = parseCsv(await res.text());
    const snapshotAt = rows.length ? rows[0].dt : null;
    return {
      snapshotAt,
      players: toDepthPlayers(rows.filter((r) => r.dt === snapshotAt)),
    };
  }

  const { snapshotAt, rows } = await readLatestSnapshot(res.body, {
    onEnough: () => controller && controller.abort(),
  });
  return { snapshotAt, players: toDepthPlayers(rows) };
}

const POSITIONS_WANTED = new Set(["QB", "RB", "WR", "TE"]);

function toDepthPlayers(rows) {
  const out = [];
  for (const r of rows) {
    if (!POSITIONS_WANTED.has(r.pos_abb)) continue;
    const team = NFL_TEAMS[r.team];
    if (!team) continue; // an abbreviation we do not know: reported, never guessed
    const rank = Number(r.pos_rank);
    if (!Number.isFinite(rank) || rank < 1) continue;
    out.push({
      name: r.player_name,
      position: r.pos_abb,
      team,
      teamAbbr: r.team,
      depthRank: rank,
      externalIds: pruneIds({ gsis: r.gsis_id, espn: r.espn_id }),
    });
  }
  return out;
}

const pruneIds = (ids) => {
  const out = {};
  for (const [k, v] of Object.entries(ids)) if (v) out[k] = String(v);
  return out;
};

/* ------------------------------------------------- roster status (IR) -- */

/**
 * Stream a whole CSV, handing each row to `keep` and retaining only what it returns.
 *
 * The roster file is 15MB of which we want about a thirtieth, so the rows we do not
 * want are parsed and dropped rather than accumulated. Same line handling as
 * `readLatestSnapshot`; that one can stop early and this one cannot, which is the only
 * reason they are not the same function.
 */
export async function streamCsvRows(stream, keep) {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let buffer = "";
  let header = null;
  const rows = [];

  const takeLine = (line) => {
    if (!line) return;
    const cells = parseCsvLine(line);
    if (!header) {
      header = cells;
      return;
    }
    const row = {};
    header.forEach((h, i) => {
      row[h] = cells[i] ?? "";
    });
    const kept = keep(row);
    if (kept) rows.push(kept === true ? row : kept);
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      takeLine(buffer.slice(0, nl).replace(/\r$/, ""));
      buffer = buffer.slice(nl + 1);
    }
  }
  takeLine(buffer.replace(/\r$/, ""));
  return rows;
}

/**
 * Pick the rows that describe "now": each NFL team's OWN newest week.
 *
 * IT USED TO BE ONE WEEK FOR THE WHOLE LEAGUE - the newest week covering at least thirty
 * teams - and bye weeks broke it. A team on a bye has no rows that week, so week 6 of 2026
 * (Detroit, Minnesota, Cincinnati and Miami off) covered twenty-eight teams, failed the
 * test, and the refresh read week 5 instead. Every player's status was then a week old at
 * the one moment it matters: A.J. Brown and Omar Cooper Jr. were still RES from week 5 and
 * stayed IR for Tuesday's deal after both had played in week 6, and David Montgomery,
 * inactive in week 6, was dealt as Active. Any week with more than two byes did this.
 *
 * Per team, a bye costs only that team's freshness - its newest roster is the week before,
 * which is the newest there is for it - and nobody else's.
 *
 * THE PLAYOFFS STILL COME OUT RIGHT, which is what the old thirty-team rule was for. The
 * file runs to week 22, and week 22 is the two teams in the Super Bowl; per team, those
 * two read week 22 and the other thirty read the last week they played, rather than
 * thirty teams reading nothing and every starter going OUT.
 *
 * A player in two teams' newest rows - traded, with one team's file a week behind the
 * other's - is taken from the newer week.
 */
export function currentRosterRows(rows) {
  const newestByTeam = new Map();
  for (const r of rows) {
    const week = Number(r.week);
    if (!Number.isFinite(week)) continue;
    if (!(newestByTeam.get(r.team) >= week)) newestByTeam.set(r.team, week);
  }
  return rows.filter((r) => Number(r.week) === newestByTeam.get(r.team));
}

/**
 * Every skill-position player's roster status, each from his team's newest week.
 * `week` is the newest week in the file, for the refresh's report.
 * @returns {{ week: number, byGsis: Map, byName: Map }}
 */
export async function fetchRosterStatus({ season, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(ROSTER_URL(season));
  if (!res.ok) {
    throw new Error("nflverse weekly rosters returned HTTP " + res.status + " for " + season);
  }
  const wanted = (row) =>
    POSITIONS_WANTED.has(row.position)
      ? {
          week: row.week,
          team: row.team,
          position: row.position,
          name: row.full_name,
          gsis: row.gsis_id,
          status: row.status,
          abbr: row.status_description_abbr,
        }
      : null;

  const rows =
    res.body && typeof res.body.getReader === "function"
      ? await streamCsvRows(res.body, wanted)
      : parseCsv(await res.text())
          .map(wanted)
          .filter(Boolean);

  const current = currentRosterRows(rows);
  let week = null;
  for (const r of current) if (week == null || Number(r.week) > week) week = Number(r.week);

  const byGsis = new Map();
  const byName = new Map();
  const keep = (map, key, r) => {
    const had = map.get(key);
    if (!had || Number(r.week) > Number(had.week)) map.set(key, r);
  };
  for (const r of current) {
    if (r.gsis) keep(byGsis, String(r.gsis), r);
    keep(byName, rosterKey(r.name, r.position), r);
  }
  return { week, byGsis, byName };
}

/* Deliberately the same shape as server/pool.js's matcher: lowercase, punctuation and
 * suffixes gone. Duplicated rather than imported because this module is the feed and
 * that one is the decision layer, and neither should have to load the other. */
const rosterKey = (name, position) =>
  String(name || "")
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/['`]/g, "")
    .replace(/\s+(jr|sr|ii|iii|iv|v)$/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim() +
  "|" +
  position;

/** What the roster file says about one depth-chart player, or Active if it has never
 * heard of him. Not knowing somebody is not evidence that he is hurt. */
export function statusOf(player, rosterStatus) {
  if (!rosterStatus) return "Active";
  const gsis = player.externalIds && player.externalIds.gsis;
  const row =
    (gsis && rosterStatus.byGsis.get(String(gsis))) ||
    rosterStatus.byName.get(rosterKey(player.name, player.position));
  return row ? poolStatusOf(row.status) : "Active";
}

/* ------------------------------------------------------------- coaches -- */

/**
 * Each team's current head coach, read off the most recent season in games.csv.
 * Depth charts do not carry coaches; this file does, and it is the same file the Coach
 * slot's Win/Tie/Loss will come from when the stats pull lands.
 */
export async function fetchHeadCoaches({ season, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(GAMES_URL);
  if (!res.ok) throw new Error("nflverse games returned HTTP " + res.status);
  const rows = parseCsv(await res.text());
  return coachesFromGames(rows, season);
}

/** Exported for testing: the latest coach each team is listed with, for a season. */
export function coachesFromGames(rows, season) {
  const wanted = String(season);
  const seasons = rows.map((r) => r.season).filter(Boolean);
  /* Fall back to the newest season present, so a refresh run before the new season's
   * schedule is published still returns last year's coaches rather than nothing. */
  const use = seasons.includes(wanted)
    ? wanted
    : seasons.reduce((a, b) => (Number(b) > Number(a) ? b : a), "0");

  const byTeam = new Map();
  for (const r of rows) {
    if (r.season !== use) continue;
    const week = Number(r.week) || 0;
    const put = (abbr, coach) => {
      const team = NFL_TEAMS[abbr];
      if (!team || !coach) return;
      const prev = byTeam.get(team);
      // Latest week wins, so a mid-season replacement is picked up.
      if (!prev || week >= prev.week) byTeam.set(team, { week, coach });
    };
    put(r.home_team, r.home_coach);
    put(r.away_team, r.away_coach);
  }

  const out = new Map();
  for (const [team, v] of byTeam) out.set(team, v.coach);
  return { season: use, coaches: out };
}

/* ---------------------------------------------------------------- pool -- */

/**
 * The 192-row pool: each NFL team's healthy starters at QB, RB, WR and TE.
 *
 * Positions are filled by depth-chart rank, so a team's RB1 and RB2 are whoever the
 * chart says they are this week. Anything the chart cannot supply is REPORTED in
 * `gaps`, never quietly filled - a pool that is silently one quarterback short deals a
 * broken week, and the designer would rather see the hole.
 *
 * INJURED STARTERS ARE SKIPPED, NOT COUNTED. Scott's decision, 2026-09-04: if a team's
 * WR2 is on injured reserve, the next healthy receiver takes the slot, so every team
 * always contributes a full 1/2/2/1 and the dealable pool does not thin out every time
 * somebody gets hurt. The hurt player is still returned - carrying IR rather than Active
 * - because a pool that simply omits him cannot explain why he is gone. He is in the
 * league's pool and out of its deal, which is exactly what IR has always meant here.
 *
 * `rosterStatus` is optional. Without it every depth-chart player is treated as healthy,
 * which is what the refresh falls back to when the roster file cannot be read.
 *
 * HEAD COACHES ARE NOT PRODUCED HERE. They are the commissioner's, see GAMES_URL above.
 */
export function buildPool({ depthPlayers, rosterStatus, depth: depths = POOL_DEPTH }) {
  const wanted = [];
  const gaps = [];
  const sidelined = [];

  const byTeamPos = new Map();
  for (const p of depthPlayers) {
    const key = p.team + "|" + p.position;
    if (!byTeamPos.has(key)) byTeamPos.set(key, []);
    byTeamPos.get(key).push(p);
  }

  const teams = NFL_TEAM_NAMES;
  for (const team of teams) {
    for (const [position, depth] of Object.entries(depths)) {
      const list = (byTeamPos.get(team + "|" + position) || [])
        .slice()
        .sort((a, b) => a.depthRank - b.depthRank);

      const healthy = [];
      const hurt = [];
      for (const p of list) {
        if (healthy.length >= depth) break;
        const status = statusOf(p, rosterStatus);
        if (status === "Active") healthy.push({ ...p, position, status: "Active" });
        else hurt.push({ ...p, position, status });
      }

      for (let i = healthy.length; i < depth; i++) {
        gaps.push({
          team,
          position,
          wantedRank: i + 1,
          reason: hurt.length
            ? "everyone on the depth chart at this spot is hurt or off the roster"
            : "not on the depth chart",
        });
      }

      wanted.push(...healthy, ...hurt);
      for (const p of hurt) {
        sidelined.push({
          name: p.name,
          position: p.position,
          team: p.team,
          depthRank: p.depthRank,
          status: p.status,
        });
      }
    }
  }

  return { players: wanted, gaps, sidelined };
}

/* --------------------------------------------------------- weekly stats -- */

/* Per-player, per-week stat lines. Same project and the same `gsis_id` the depth charts
 * carry, which is the whole reason for choosing nflverse. */
export const WEEKLY_STATS_URL = (season) =>
  "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_" +
  season +
  ".csv";

/* The columns this project reads, out of the ~100 the file carries. Passing, rushing and
 * receiving only: returns, two-point conversions and fumble-recovery touchdowns score
 * nothing (OQ-4c), so they are not even carried. */
export const STATS_COLUMNS = [
  "player_id", "player_display_name", "position", "team", "season", "week", "season_type",
  "passing_yards", "passing_tds", "rushing_yards", "rushing_tds", "receiving_yards", "receiving_tds",
];

const statNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** One CSV row as a stat line, or null when it is not one this project scores. */
function statLineFrom(r, wanted) {
  if (wanted !== null && String(r.week) !== wanted) return null;
  // The preseason carries week numbers that collide with the regular season's.
  if (!COUNTS(r.season_type)) return null;
  if (!r.player_id) return null;
  return {
    gsis: r.player_id,
    name: r.player_display_name,
    position: r.position,
    teamAbbr: r.team,
    season: Number(r.season),
    week: Number(r.week),
    passYards: statNum(r.passing_yards),
    passTds: statNum(r.passing_tds),
    rushYards: statNum(r.rushing_yards),
    rushTds: statNum(r.rushing_tds),
    recYards: statNum(r.receiving_yards),
    recTds: statNum(r.receiving_tds),
  };
}

/**
 * One week's stat lines, in the shape the six split columns want.
 *
 * PARSING ONLY, no fetch - `fetchWeeklyStats` below is the streaming path. This one
 * takes whole text, which is how the recorded fixture and the tests read it.
 *
 * A player who did not play is simply absent from the file. That is the same thing as
 * zero under Scott's answer to OQ-4c, and it is the caller's job to say so.
 */
export function parseWeeklyStats(text, { week } = {}) {
  const wanted = week == null ? null : String(week);
  const out = [];
  for (const r of parseCsv(text)) {
    const line = statLineFrom(r, wanted);
    if (line) out.push(line);
  }
  return out;
}

/**
 * One NFL week's stat lines, read off the live file and stopped as soon as the week
 * has gone by.
 *
 * MEASURED, NOT GUESSED (2026-08-29, against stats_player_week_2025.csv): 8.66MB, no
 * compression on the wire, ordered by week ascending, week 1 through 22. So week 1
 * reads about 5% of the file and week 18 reads most of it - and the whole file is 0.7s
 * inside a 10s function budget. Range requests are the recorded fallback if nflverse
 * ever reorders it; `stoppedEarly` is how we would find out, since a pull that read to
 * the end is the symptom.
 *
 * @returns {{ season, week, lines, stoppedEarly }}
 */
export async function fetchWeeklyStats({ season, week, fetchImpl = fetch } = {}) {
  const wanted = Number(week);
  if (!Number.isFinite(wanted)) throw new Error("fetchWeeklyStats needs a week");

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const res = await fetchImpl(WEEKLY_STATS_URL(season), {
    signal: controller ? controller.signal : undefined,
  });
  if (!res.ok) {
    /* A 404 is the ordinary state of affairs before the season's first game, not a
     * fault, and the message says so - it is the single most likely thing to go wrong
     * the first time anyone presses the button. */
    throw new Error(
      "nflverse weekly stats returned HTTP " + res.status + " for " + season +
      (res.status === 404 ? " - no games have been played in that season yet" : "")
    );
  }

  if (!res.body || typeof res.body.getReader !== "function") {
    // No streaming available (some test doubles): fall back to the whole text.
    return {
      season,
      week: wanted,
      lines: parseWeeklyStats(await res.text(), { week: wanted }),
      stoppedEarly: false,
    };
  }

  const asWeek = String(wanted);
  const lines = [];
  const { stoppedEarly } = await readCsvRows(res.body, {
    onEnough: () => controller && controller.abort(),
    onRow: (row) => {
      const w = Number(row.week);
      /* Ordered ascending, so a week beyond the one wanted means the rest of the file is
       * no use. */
      if (COUNTS(row.season_type) && Number.isFinite(w) && w > wanted) {
        return true;
      }
      const line = statLineFrom(row, asWeek);
      if (line) lines.push(line);
      return false;
    },
  });
  return { season, week: wanted, lines, stoppedEarly };
}

/**
 * Every regular-season week's stat lines from week 1 through `throughWeek`, in one read.
 *
 * OQ-28 (2026-10-16): bench and free-agent points, and season averages, need every pool
 * player's line for every week played - not only the six starters the week is scored
 * from. Same file as `fetchWeeklyStats`, read the same way, and NO MORE EXPENSIVE: the
 * file is ordered by week, so reaching week N already streams weeks 1..N-1 past us. This
 * keeps them instead of dropping them.
 *
 * @returns {{ season, throughWeek, lines, stoppedEarly }} lines carry their own `week`.
 */
export async function fetchSeasonStats({ season, throughWeek, fetchImpl = fetch } = {}) {
  const last = Number(throughWeek);
  if (!Number.isFinite(last)) throw new Error("fetchSeasonStats needs a throughWeek");

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const res = await fetchImpl(WEEKLY_STATS_URL(season), {
    signal: controller ? controller.signal : undefined,
  });
  if (!res.ok) throw new Error("nflverse weekly stats returned HTTP " + res.status + " for " + season);

  const inRange = (line) => line && line.week >= 1 && line.week <= last;

  if (!res.body || typeof res.body.getReader !== "function") {
    return {
      season,
      throughWeek: last,
      lines: parseWeeklyStats(await res.text()).filter(inRange),
      stoppedEarly: false,
    };
  }

  const lines = [];
  const { stoppedEarly } = await readCsvRows(res.body, {
    onEnough: () => controller && controller.abort(),
    onRow: (row) => {
      const w = Number(row.week);
      if (COUNTS(row.season_type) && Number.isFinite(w) && w > last) {
        return true;
      }
      const line = statLineFrom(row, null);
      if (inRange(line)) lines.push(line);
      return false;
    },
  });
  return { season, throughWeek: last, lines, stoppedEarly };
}

/* --------------------------------------------------------- game results -- */

/**
 * Win / Tie / Loss for every team, every week 1..throughWeek - the Coach card's history,
 * for OQ-28's averages. One read of games.csv, split by week.
 *
 * @returns {{ season, throughWeek, byWeek: Map<number, Map<string, "Win"|"Tie"|"Loss">> }}
 */
export async function fetchSeasonResults({ season, throughWeek, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(GAMES_URL);
  if (!res.ok) throw new Error("nflverse games returned HTTP " + res.status);
  return { season, throughWeek: Number(throughWeek), byWeek: seasonResultsFrom(parseCsv(await res.text()), { season, throughWeek }) };
}

/** Exported for testing and for the fixture: `resultsFromGames`, once per week. */
export function seasonResultsFrom(rows, { season, throughWeek }) {
  const byWeek = new Map();
  for (let w = 1; w <= Number(throughWeek); w++) {
    const results = resultsFromGames(rows, { season, week: w });
    if (results.size) byWeek.set(w, results);
  }
  return byWeek;
}

/**
 * Win / Tie / Loss for every team that played in one NFL week - what the Coach slot
 * scores from.
 *
 * Read off games.csv, the same file the head coaches come from, and matched BY TEAM
 * rather than by coach name: a team that changed coach mid-season still resolves, and
 * the pool's Coach rows carry the team they belong to rather than an id.
 *
 * @returns {{ season, week, results: Map<string, "Win"|"Tie"|"Loss"> }} keyed by the
 *   full team name the player pool uses.
 */
export async function fetchGameResults({ season, week, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(GAMES_URL);
  if (!res.ok) throw new Error("nflverse games returned HTTP " + res.status);
  return {
    season,
    week: Number(week),
    results: resultsFromGames(parseCsv(await res.text()), { season, week }),
  };
}

/** Exported for testing: one week's results out of the whole games file. */
export function resultsFromGames(rows, { season, week }) {
  const wantedSeason = String(season);
  const wantedWeek = String(week);
  const out = new Map();

  for (const r of rows) {
    if (String(r.season) !== wantedSeason) continue;
    if (String(r.week) !== wantedWeek) continue;

    const home = NFL_TEAMS[r.home_team];
    const away = NFL_TEAMS[r.away_team];
    if (!home || !away) continue; // an abbreviation we do not know: never guessed at

    /* AN UNPLAYED GAME IS NOT A TIE. games.csv carries the whole schedule from the day
     * it is published, with the score columns empty until the game is over, and
     * Number("") is 0 - so a blank read as a number would score every coach in the
     * league a tie on Saturday morning. Absent from the map means "no result yet", and
     * the pull reports it rather than writing it. */
    if (r.home_score === "" || r.away_score === "") continue;
    const hs = Number(r.home_score);
    const as = Number(r.away_score);
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;

    out.set(home, hs > as ? "Win" : hs < as ? "Loss" : "Tie");
    out.set(away, as > hs ? "Win" : as < hs ? "Loss" : "Tie");
  }
  return out;
}

/* ------------------------------------------------- Last Digit's games -- */

/**
 * Every regular-season game of one season, with its final score once it has one - all a
 * Last Digit board needs (OQ-37). Same file as the results and the kickoffs.
 *
 * @returns {{ season, games: Array<{ week, home, away, homeScore, awayScore, kickoff }> }}
 *   home/away as the abbreviations src/engine/nflTeams.js writes; a score is null until
 *   the game is over; kickoff is null when the schedule has no time for it yet.
 */
export async function fetchSeasonGames({ season, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(GAMES_URL);
  if (!res.ok) throw new Error("nflverse games returned HTTP " + res.status);
  return { season, games: seasonGamesFrom(parseCsv(await res.text()), { season }) };
}

/** Exported for testing and the fixture: one season's games out of the whole file. */
export function seasonGamesFrom(rows, { season }) {
  const wanted = String(season);
  const out = [];
  for (const r of rows) {
    if (String(r.season) !== wanted) continue;
    /* Regular season only. The file carries the playoffs as weeks 19-22 with a game_type
     * of WC, DIV, CON and SB; Last Digit ends at Week 18. */
    if (r.game_type && r.game_type !== "REG") continue;
    const week = Number(r.week);
    if (!Number.isInteger(week) || week < 1 || week > 18) continue;
    /* Through our own names and back, so JAC/JAX and LA/LAR come out as one team each. */
    const home = NFL_TEAM_ABBR[NFL_TEAMS[r.home_team]];
    const away = NFL_TEAM_ABBR[NFL_TEAMS[r.away_team]];
    if (!home || !away) continue;
    const score = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    out.push({
      week,
      home,
      away,
      homeScore: score(r.home_score),
      awayScore: score(r.away_score),
      kickoff: kickoffIso(r.gameday, r.gametime),
    });
  }
  return out;
}

/* ------------------------------------------------------------- kickoffs -- */

/**
 * When each team plays in one NFL week - what a lineup lock fires on.
 *
 * Same file as the coaches and the results, three more columns: games.csv carries
 * `gameday` (YYYY-MM-DD) and `gametime` (HH:MM) for every game from the day the
 * schedule is published, so this works before a ball is thrown, which is the only time
 * it is any use.
 *
 * WHY IT IS RE-READ RATHER THAN READ ONCE. Flex scheduling moves Sunday games as late
 * as twelve days out, and a Sunday-night game that becomes a one o'clock kickoff locks
 * six hours earlier than the league was told. `refreshKickoffs` exists for that.
 *
 * @returns {{ season, week, kickoffs }} full NFL team name -> `{ at, opp, home }`:
 *   when the game starts, who he is playing (abbreviated), and whether it is at home.
 *   A game with no time listed is absent rather than guessed at.
 */
export async function fetchKickoffs({ season, week, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(GAMES_URL);
  if (!res.ok) throw new Error("nflverse games returned HTTP " + res.status);
  return {
    season,
    week: Number(week),
    kickoffs: kickoffsFromGames(parseCsv(await res.text()), { season, week }),
  };
}

/**
 * Exported for testing: one week's games out of the whole games file.
 *
 * THE OPPONENT COMES FROM HERE NOW (Scott's call, 2026-09-08). It always could: this
 * function has always read `home_team` and `away_team` to know WHO to file the kickoff
 * under, and then dropped both names on the floor. A roster row that says when a player
 * kicks off but not who he is playing is the fact you actually want left out, so each
 * entry grew from a bare timestamp into `{ at, opp, home }`.
 *
 * `at` KEEPS THE OLD NAME'S JOB. Every lock verdict is read off these entries, and a
 * league mid-season has the old bare-string shape already stored on its periods - so
 * src/engine/lineupLock.js reads either, and nothing here needs a migration because
 * `periods.kickoffs` is jsonb.
 *
 * THE OPPONENT IS NORMALISED THROUGH OUR OWN NAMES rather than passed straight through,
 * which is the whole reason it goes abbr -> full name -> abbr and not abbr -> abbr: the
 * file says JAC in one place and JAX in another, LA and LAR for the Rams. A row that
 * showed "at JAC" one week and "at JAX" the next would look like two different teams.
 */
export function kickoffsFromGames(rows, { season, week }) {
  const wantedSeason = String(season);
  const wantedWeek = String(week);
  const out = {};

  for (const r of rows) {
    if (String(r.season) !== wantedSeason) continue;
    if (String(r.week) !== wantedWeek) continue;
    const iso = kickoffIso(r.gameday, r.gametime);
    if (!iso) continue; // a game with no time yet: absent, never guessed at
    const home = NFL_TEAMS[r.home_team];
    const away = NFL_TEAMS[r.away_team];
    /* A team we cannot name still gives its opponent a kickoff, just no opponent to show:
     * the game is being played either way, and the lock has to fire on it. */
    if (home) out[home] = { at: iso, opp: NFL_TEAM_ABBR[away] || null, home: true };
    if (away) out[away] = { at: iso, opp: NFL_TEAM_ABBR[home] || null, home: false };
  }
  return out;
}

/**
 * When each NFL week of a season starts - its earliest kickoff.
 *
 * WHAT IT IS FOR: issue #45. A period created mid-season used to default to the
 * league's own week number, so a league opening in October mapped its week 1 to NFL
 * week 1 - fetching September's stats and, worse, locking rosters against September's
 * kickoff times. Knowing when each week begins is all it takes to default to the week
 * actually being played.
 *
 * Same file, same parse, one more pass: games.csv carries every week's `gameday` and
 * `gametime` from the day the schedule is published, so this answers before a ball is
 * thrown, which is the only time it is any use.
 *
 * @returns {{ season, weekStarts: Object<number,string> }} NFL week -> ISO timestamp of
 *   its first kickoff. A week with no times listed is absent rather than guessed at.
 */
export async function fetchWeekStarts({ season, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(GAMES_URL);
  if (!res.ok) throw new Error("nflverse games returned HTTP " + res.status);
  return {
    season,
    weekStarts: weekStartsFromGames(parseCsv(await res.text()), { season }),
  };
}

/** Exported for testing: each week's earliest kickoff, out of the whole games file. */
export function weekStartsFromGames(rows, { season }) {
  const wantedSeason = String(season);
  const out = {};
  for (const r of rows) {
    if (String(r.season) !== wantedSeason) continue;
    const week = Number(r.week);
    if (!Number.isInteger(week)) continue;
    const iso = kickoffIso(r.gameday, r.gametime);
    if (!iso) continue;
    /* Same format, same zone, so a string compare IS a time compare. */
    if (!out[week] || iso < out[week]) out[week] = iso;
  }
  return out;
}

/**
 * `gameday` + `gametime` as an instant.
 *
 * THE TIMES IN THAT FILE ARE EASTERN WALL CLOCK, with no offset on them, and the
 * difference matters twice a season: the same "13:00" is 17:00Z in September and 18:00Z
 * in December. So rather than hardcoding -4 or -5, this asks Intl what America/New_York
 * was doing at that instant. Two passes because the offset depends on the answer it is
 * being used to compute - the second pass only differs inside the hour a transition
 * happens, which is 2am on a Sunday in March and November, and no game kicks off there.
 *
 * @returns {string|null} ISO timestamp, or null if either half is missing or malformed
 */
export function kickoffIso(gameday, gametime) {
  if (!gameday || !gametime) return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(gameday).trim());
  const time = /^(\d{1,2}):(\d{2})/.exec(String(gametime).trim());
  if (!day || !time) return null;
  const naive = Date.UTC(
    Number(day[1]), Number(day[2]) - 1, Number(day[3]),
    Number(time[1]), Number(time[2])
  );
  if (!Number.isFinite(naive)) return null;
  return new Date(
    instantOf(
      {
        year: Number(day[1]), month: Number(day[2]), day: Number(day[3]),
        hour: Number(time[1]), minute: Number(time[2]),
      },
      EASTERN
    )
  ).toISOString();
}

/* The zone those times are written in. The two-pass offset dance that turns a wall
 * clock into an instant used to live here; it moved to server/tz.js when the scheduled
 * weekly cycle needed the same arithmetic for a league that names its own zone. One
 * implementation, for the same reason `runStatsPull` is shared: two would drift, and
 * the symptom would be an hour, twice a season, in the direction nobody checks. */
const EASTERN = "America/New_York";

/* ------------------------------------------------------- injury report -- */

/* The NFL's weekly injury report, one file per season. OQ-29 (2026-10-17).
 *
 * ~200KB for six weeks of a season, so unlike the depth chart and the stats file it is
 * simply read whole. One row per player per week, OVERWRITTEN as each day's report comes
 * out - there is no date column - so the only clue to which day a reading is from is when
 * nflverse published the file. That is why `fetchInjuries` returns the response's
 * Last-Modified time alongside the rows. See reportDateOf in src/engine/injuries.js. */
export const INJURIES_URL = (season) =>
  "https://github.com/nflverse/nflverse-data/releases/download/injuries/injuries_" +
  season +
  ".csv";

/**
 * The report's rows for the skill positions the pool holds, optionally only some weeks.
 *
 * Shared with the fixture, so the recorded file goes through the same parse.
 *
 * @returns {Array<{ week, gsis, team, position, name, gameStatus, injury, practice }>}
 *   `gameStatus` and `practice` are left in the report's own words; the decision layer
 *   (server/injuries.js) turns them into the short forms.
 */
export function parseInjuries(text, { weeks = null } = {}) {
  const wanted = weeks ? new Set(weeks.map(Number)) : null;
  const out = [];
  for (const r of parseCsv(text)) {
    if (!POSITIONS_WANTED.has(r.position)) continue;
    if (!COUNTS(r.season_type)) continue;
    const week = Number(r.week);
    if (!Number.isFinite(week) || (wanted && !wanted.has(week))) continue;
    out.push({
      week,
      gsis: r.gsis_id || null,
      team: r.team,
      position: r.position,
      name: r.full_name,
      gameStatus: r.report_status || null,
      injury: r.report_primary_injury || r.practice_primary_injury || null,
      practice: r.practice_status || null,
    });
  }
  return out;
}

/**
 * This season's injury report, and when nflverse published it.
 *
 * A 404 before the season's first report is the ordinary state of affairs and comes back
 * as an empty list, not an error: there is simply nobody on it yet.
 *
 * @returns {{ season, publishedAt: string|null, rows }}
 */
export async function fetchInjuries({ season, weeks = null, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(INJURIES_URL(season));
  if (res.status === 404) return { season, publishedAt: null, rows: [] };
  if (!res.ok) throw new Error("nflverse injury report returned HTTP " + res.status + " for " + season);
  const modified = res.headers && typeof res.headers.get === "function" ? res.headers.get("last-modified") : null;
  const ms = modified ? Date.parse(modified) : NaN;
  return {
    season,
    publishedAt: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    rows: parseInjuries(await res.text(), { weeks }),
  };
}
