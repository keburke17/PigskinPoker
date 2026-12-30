/* Pigskin Poker - table mode (issue #75, OQ-30).
 *
 * A TABLE is the second shape of league. A season plays the same teams every week into a
 * standings table and a bracket; a table plays one hand at a time, and each player
 * chooses whether to be in the next one. The tally is hands won and lost.
 *
 * WHAT THIS FILE IS NOT: a second engine. A hand is a period, and it is dealt, schemed,
 * scored and finalized by exactly the code a week is. The only question a table answers
 * differently is "who is in this period" - see periodTeamIds in standings.js - and the
 * answers to it live here.
 *
 * Everything a table knows arrives in `state._meta`, for the reason nflWeek and the clock
 * switches do: the artifact's state shape has no field for it, parity depends on that
 * shape staying put, and decompose must never carry it. A state without `_meta` - every
 * test fixture, every parity replay - is a season.
 *
 *   _meta.mode           "season" | "table"
 *   _meta.tableSeats     the league size, 2..12, or null for a season (see below)
 *   _meta.seats          { [teamId]: "seated" | "waiting" | "sitting_out" | "left" }
 *   _meta.seatedTeamIds  the snapshot the deal took, once the hand has been dealt. Before
 *                        the deal it is ignored and the hand is worked out here.
 *   _meta.tableFill      "dealer" | "line" | "player" - OQ-39's fill choice, NO LONGER READ
 *   _meta.lobby          { [teamId]: { order, ready, hold, removed } }
 *
 * THE LEAGUE SIZE (Scott 2026-12-16, replacing OQ-39's line). `tableSeats` is the most
 * MEMBERS the league has - every team that has not left - and so the most in any one week.
 * Sitting out keeps your spot: you are out from the next week not yet dealt, and I'm Back
 * puts you straight back in. Only leaving, or being removed, opens a spot; the commissioner
 * fills it with an invite, and whoever redeems it is in from the next week dealt. There is
 * no line to join and no choice of how a line fills.
 *
 * WHAT IS LEFT OF THE LINE. A league made before the change may still hold somebody
 * "waiting" (seat `waiting`, a place in `_meta.lobby`). They are dealt in front first as
 * places allow, whatever `tableFill` and the old I'm In / Hold Back flags say - nobody can
 * see or change those any more. The server only puts somebody in line now if a week has
 * no room for them, which a league within its size never hits.
 */

import { isNflPlayoffs, playoffRoundName } from "./nflPlayoffs.js";
import { periodLabel } from "./helpers.js";

export const SEAT = Object.freeze({
  SEATED: "seated",
  WAITING: "waiting",
  SITTING_OUT: "sitting_out",
  LEFT: "left",
});

export const SEAT_STATES = Object.freeze([SEAT.SEATED, SEAT.WAITING, SEAT.SITTING_OUT, SEAT.LEFT]);

/* 12 (OQ-39, Scott 2026-11-12). It was 13 - the most the deal can always serve, with six
 * NFL teams on a bye - and Scott capped a hand at 12, the same as a season's league. */
export const TABLE_SEATS_MIN = 2;
export const TABLE_SEATS_MAX = 12;

/* Who moved people from the lobby into an open seat (OQ-39). Not a choice since 2026-12-16
 * (see the header); the column and the creation route still carry it. */
export const TABLE_FILL = Object.freeze({ DEALER: "dealer", LINE: "line", PLAYER: "player" });
export const TABLE_FILLS = Object.freeze([TABLE_FILL.DEALER, TABLE_FILL.LINE, TABLE_FILL.PLAYER]);
export const TABLE_FILL_DEFAULT = TABLE_FILL.LINE;

/* A SEASON league's cap, separate from a table's. Scott, 2026-10-29: 12, because the
 * pool's QBs and TEs have to stretch across every roster in a week with teams on a bye.
 * Enforced where a team is made - the invite link and the commissioner's Add Team. */
export const SEASON_TEAMS_MAX = 12;

/* A hand of one is not a game - there is nobody to beat and nobody to steal from. */
export const TABLE_MIN_PLAYERS = 2;

export function isTable(state) {
  return Boolean(state && state._meta && state._meta.mode === "table");
}

export function tableSeats(state) {
  return isTable(state) ? Number(state._meta.tableSeats) || null : null;
}

/** A team's standing at the table. Anything unrecorded is seated, which is the default. */
export function seatOf(state, teamId) {
  const seats = (state && state._meta && state._meta.seats) || {};
  return SEAT_STATES.includes(seats[teamId]) ? seats[teamId] : SEAT.SEATED;
}

/** Players already in the next hand: the seated ones. They are what counts against the 12. */
export function seatsTaken(state) {
  return seatedNowIds(state).length;
}

/** Open seats in the next hand, before anybody is filled in from the line. */
export function seatsFree(state) {
  const seats = tableSeats(state);
  return seats == null ? 0 : Math.max(0, seats - seatsTaken(state));
}

/** The players seated right now, in league order. */
export function seatedNowIds(state) {
  return (state.teams || []).filter((t) => seatOf(state, t.id) === SEAT.SEATED).map((t) => t.id);
}

/** How this table fills its open seats. Anything unrecorded is the default, the line. */
export function tableFill(state) {
  const f = state && state._meta && state._meta.tableFill;
  return TABLE_FILLS.includes(f) ? f : TABLE_FILL_DEFAULT;
}

/** A team's place in the lobby: `{ order, ready, hold, removed }`, all empty if unrecorded. */
export function lobbyOf(state, teamId) {
  const lobby = (state && state._meta && state._meta.lobby) || {};
  const l = lobby[teamId] || {};
  return {
    order: Number.isFinite(l.order) ? l.order : null,
    ready: Boolean(l.ready),
    hold: Boolean(l.hold),
    removed: Boolean(l.removed),
  };
}

/**
 * The line: every player waiting in the lobby, front first. By place in line, then league
 * order for anybody without one, so the answer never depends on how rows came back.
 */
export function lobbyLine(state) {
  const order = new Map((state.teams || []).map((t, i) => [t.id, i]));
  const place = (id) => {
    const o = lobbyOf(state, id).order;
    return o == null ? Infinity : o;
  };
  return (state.teams || [])
    .filter((t) => seatOf(state, t.id) === SEAT.WAITING)
    .map((t) => t.id)
    .sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)) || order.get(a) - order.get(b));
}

/**
 * Members: every team that has not left or been removed. This is what the league size
 * counts (Scott, 2026-12-16) - a player sitting out still holds a spot, and a team removed
 * mid-week is already off it while it plays that week out.
 */
export function memberIds(state) {
  return (state.teams || []).filter((t) => seatOf(state, t.id) !== SEAT.LEFT).map((t) => t.id);
}

/** How many more teams can join before the league is full. */
export function spotsOpen(state) {
  const size = tableSeats(state);
  return size == null ? 0 : Math.max(0, size - memberIds(state).length);
}

/**
 * Who the deal puts in from what is left of the old line (see the header): as many as the
 * week has room for, front first. Since 2026-12-16 nobody is held back and nobody has to
 * say I'm In - there is no screen left to do either.
 */
export function autoSeatIds(state) {
  if (!isTable(state)) return [];
  const open = seatsFree(state);
  if (open < 1) return [];
  return lobbyLine(state).slice(0, open);
}

function handIsDealt(state) {
  return Boolean(state && state.currentPeriod && state.currentPeriod.phase !== "pre-deal");
}

/**
 * Who is in the hand on the table now.
 *
 * DEALT: the snapshot the deal took, whatever has happened to anybody's seat since - so a
 * player who sits out, or is removed, mid-hand still plays out the cards they were dealt.
 * NOT YET DEALT: the seated players plus whoever the line will fill in, in league order,
 * which is exactly what the deal will deal. The order is load-bearing: the deal hands out
 * cards in the order it is given the teams.
 */
export function handTeamIds(state) {
  const ids = state && state._meta && state._meta.seatedTeamIds;
  if (Array.isArray(ids) && handIsDealt(state)) return ids;
  return nextHandTeamIds(state);
}

/** Who the next deal would deal in, if it happened now: the seated, plus the line's fill. */
export function nextHandTeamIds(state) {
  const next = new Set(seatedNowIds(state).concat(autoSeatIds(state)));
  return (state.teams || []).filter((t) => next.has(t.id)).map((t) => t.id);
}

/**
 * Can this player be dealt into the NEXT hand, and if not, why not? Used by the deal and
 * by the clock, so the refusal reads the same from the button and from the log.
 */
export function tableDealProblem(state) {
  if (!isTable(state)) return null;
  const n = handTeamIds(state).length;
  const most = tableSeats(state) || TABLE_SEATS_MAX;
  if (n > most) {
    return "A week is at most " + most + " players and " + n + " are in - sit somebody out first.";
  }
  if (n < TABLE_MIN_PLAYERS) {
    return "A week needs at least " + TABLE_MIN_PLAYERS + " players in - " +
      (n === 0 ? "nobody is" : "only 1 is") + ".";
  }
  return null;
}

/**
 * The table's record: every player who has ever been at it, with the hands they played,
 * won and lost. Read-only and derived from the finalized results, the way the projected
 * scoreboard is - nothing new is stored for it.
 *
 * A WIN IS FIRST PLACE IN A HAND. Ranking shares a place on a dead tie (every tiebreaker
 * level), so two players can both win a hand; that is the same rule a season's "week
 * wins" tiebreaker has always counted by. Ordered by wins, then by fewest losses, then by
 * league order.
 */
export function tableRecord(state) {
  const rows = new Map(
    (state.teams || []).map((t, i) => [
      t.id,
      {
        teamId: t.id, name: t.name, seat: seatOf(state, t.id), removed: lobbyOf(state, t.id).removed,
        played: 0, won: 0, lost: 0, lastHand: null, order: i,
      },
    ])
  );
  (state.weeklyResults || []).forEach((r) => {
    const row = rows.get(r.teamId);
    if (!row) return;
    row.played += 1;
    if (r.period && Number.isFinite(r.period.number)) row.lastHand = Math.max(row.lastHand || 0, r.period.number);
    if (r.rank === 1) row.won += 1;
    else row.lost += 1;
  });
  return Array.from(rows.values()).sort(
    (a, b) => b.won - a.won || a.lost - b.lost || a.order - b.order
  );
}

/** Every finished hand, newest first: who played, and who won. */
export function handHistory(state) {
  const byHand = new Map();
  (state.weeklyResults || []).forEach((r) => {
    const key = r.period.type + "-" + r.period.number;
    if (!byHand.has(key)) byHand.set(key, { period: r.period, label: handLabel(r.period, state), results: [] });
    byHand.get(key).results.push(r);
  });
  return Array.from(byHand.values())
    .map((h) => ({ ...h, results: h.results.slice().sort((a, b) => a.rank - b.rank) }))
    .sort((a, b) => b.period.number - a.period.number);
}

/**
 * "Week 13" at a table: the NFL week that period played. Scott, 2026-12-01 - the Weekly
 * game steps away from the poker words, and its weeks read like a season's, consistent
 * with the NFL week being played. A table's period NUMBER counts from 1 at its first
 * deal, so it is only the fallback for a period with no NFL week recorded. Words only:
 * the period, and every label stored with a result, is unchanged.
 */
export function handLabel(period, state) {
  return "Week " + tableWeekNumber(state, period);
}

/** The NFL week a table's period played, or its own count when that is not known. */
export function tableWeekNumber(state, period) {
  if (!period) return "";
  if (period.nflWeek != null) return period.nflWeek;
  const meta = (state && state._meta) || {};
  const current = state && state.currentPeriod;
  if (current && current.type === period.type && current.number === period.number && meta.nflWeek != null) {
    return meta.nflWeek;
  }
  const past = (meta.pastPeriods || []).find((p) => p.type === period.type && p.number === period.number);
  if (past && past.nflWeek != null) return past.nflWeek;
  return period.number;
}

/** The word for the person running the league - Commissioner in every game since
 * 2026-12-16, when the Weekly game stopped saying Dealer (Scott). Kept as the one seam. */
export function hostTitle(_state) {
  return "Commissioner";
}

/**
 * A period's name on screen: "Week 13" at a table (by its NFL week, see handLabel), and
 * whatever a season has always called it ("Week 3", "Playoff Round 1") everywhere else.
 */
export function periodTitle(state, period) {
  const p = period || (state && state.currentPeriod);
  if (isTable(state) && p && p.type === "week") return handLabel(p, state);
  if (isNflPlayoffs(state) && p) return playoffRoundName(p.number); // OQ-55: "Divisional"
  return periodLabel(p);
}

/** "week" (or "round" in a season's playoffs) - for running text. A table said "hand"
 * until 2026-12-01. */
export function periodWord(state, period) {
  const p = period || (state && state.currentPeriod);
  if (isTable(state)) return "week";
  return p && p.type === "playoff" ? "round" : "week";
}
