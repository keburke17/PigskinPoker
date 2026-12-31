/* Grab Bag - Playoffs: the game played on the real NFL playoffs. OQ-55 (Scott, 2026-12-30).
 *
 * A fourth kind of league (`leagues.mode = 'playoffs'`), not to be confused with a Full
 * Season league's own playoffs (standings.js, playoffStandings.js), which are played in
 * the NFL's regular season. This one starts at the NFL's Wild Card round and is over in
 * four: Wild Card, Divisional, Conference, Championship.
 *
 * THIS FILE IS THE FACTS EVERYBODY SHARES - the rounds, the formats, what a pick is. The
 * rules that act are beside it:
 *   nflPlayoffsDeal.js     who gets which players
 *   nflPlayoffsSchemes.js  everybody's Block and Steal, and the 1-for-1 Championship
 *   nflPlayoffsRounds.js   who goes through, who is out, where everybody finished
 *
 * HOW IT IS STORED, so nothing here needs a second copy of anything:
 *   - A round is a period of type 'playoff', number 1 to 4, on NFL week 19 to 22. The
 *     word "playoff" there means what it means in a season: only `activeTeamIds` play.
 *   - The format is `playoffConfig.advancement` - [8, 6, 4, 2, 1] is eight teams, six
 *     left after the Wild Card, and so on.
 *   - A league may start in the Divisional round instead (Scott, 2026-12-30), with up to 8
 *     teams: `playoffConfig.startNflWeek` is 20, its first period is number 2, and its
 *     format repeats its size where the Wild Card would be - [6, 6, 4, 2, 1].
 *   - `playoffConfig.started` stays FALSE for good. It means "a season's bracket is on",
 *     and everything that reads it is about a season's playoffs and consolation group.
 *   - `_meta.mode` says which game a state is. A state without it is a season, which is
 *     why no other game and no parity test can reach any of this.
 *   - `_meta.playoffDeal` is what the deal decided and the screens need again: whether
 *     quarterbacks and tight ends came as packages, and each player's spot ("WR2").
 *
 * NEVER "Super Bowl" on a screen (Scott, 2026-12-30): the last round is the Championship.
 */

import { getPlayer } from "./state.js";
import { isPlayerAvailable } from "./availability.js";

export const NFL_PLAYOFFS = "playoffs";

export function isNflPlayoffs(state) {
  return Boolean(state && state._meta && state._meta.mode === NFL_PLAYOFFS);
}

/** The four rounds. `nflTeams` is how many NFL teams have a game in it. */
export const PLAYOFF_ROUNDS = [
  { number: 1, nflWeek: 19, name: "Wild Card", short: "WC", nflTeams: 12 },
  { number: 2, nflWeek: 20, name: "Divisional", short: "DIV", nflTeams: 8 },
  { number: 3, nflWeek: 21, name: "Conference", short: "CONF", nflTeams: 4 },
  { number: 4, nflWeek: 22, name: "Championship", short: "FINAL", nflTeams: 2 },
];
export const FINAL_ROUND = 4;
/** The rounds a league may start in, and the most teams each can start with. */
export const START_ROUNDS = [1, 2];
export const mostTeams = (startRound) => (startRound === 2 ? 8 : PLAYOFFS_MAX_TEAMS);
/** The round this league started in: 1, or 2 for one that began at the Divisional. */
export const startRoundOf = (state) => (Number(state && state.playoffConfig && state.playoffConfig.startNflWeek) === 20 ? 2 : 1);
/** The rounds this league plays. */
export const roundsOf = (state) => PLAYOFF_ROUNDS.filter((r) => r.number >= startRoundOf(state));
/** The format without the round a Divisional league skips: "6 > 4 > 2 > 1". */
export const playedFormat = (format, startRound) => (format || []).slice(startRound === 2 ? 1 : 0);

export const playoffRound = (number) => PLAYOFF_ROUNDS.find((r) => r.number === Number(number)) || null;
/** "Wild Card", "Championship". */
export const playoffRoundName = (number) => (playoffRound(number) || {}).name || "Round " + number;
/** Is the round being played (or `period`) the Championship? */
export function isChampionship(state, period) {
  const p = period || (state && state.currentPeriod);
  return isNflPlayoffs(state) && !!p && p.number === FINAL_ROUND;
}

/* When a round moves, in the league's time zone: dealt Friday morning, schemes on Saturday
 * morning before the first game, scored on Tuesday like every other game. The hours are
 * the ones the other games use (weeklyClock.js). */
export const ROUND_CLOCK = { deal: { weekday: 5, hour: 6 }, schemes: { weekday: 6, hour: 3 } };

/* ------------------------------------------------------------- the format -- */

export const PLAYOFFS_MIN_TEAMS = 5;
export const PLAYOFFS_MAX_TEAMS = 12;

/**
 * Can this format be played? [teams, after Wild Card, after Divisional, 2, 1].
 *
 * The limits are football's: eight NFL teams are left in the Divisional round and four in
 * the Conference round, and every fantasy team needs a coach and a quarterback of its own.
 * Three or four have to reach the Conference round, and two always play the Championship.
 */
export function playoffFormatProblem(f, startRound = 1) {
  if (!Array.isArray(f) || f.length !== 5 || !f.every((k) => Number.isInteger(k))) return "That is not a playoff format.";
  const [n, a, b, c, d] = f;
  if (n < PLAYOFFS_MIN_TEAMS || n > PLAYOFFS_MAX_TEAMS) {
    return "A playoffs league takes " + PLAYOFFS_MIN_TEAMS + " to " + PLAYOFFS_MAX_TEAMS + " teams.";
  }
  if (startRound === 2 && n > mostTeams(2)) return "A league that starts in the Divisional round takes at most 8 teams - only 8 NFL teams are still playing.";
  if (startRound === 2 && a !== n) return "Nobody can go home before the league starts.";
  if (a > n || b > a) return "A round cannot have more teams left than it started with.";
  if (a > 8) return "At most 8 teams can be left after the Wild Card - only 8 NFL teams are still playing.";
  if (b > 4) return "At most 4 teams can be left after the Divisional round - only 4 NFL teams are still playing.";
  if (b < 3) return "At least 3 teams have to reach the Conference round.";
  if (c !== 2 || d !== 1) return "Two teams always play the Championship.";
  return null;
}

/** The ready-made formats for a league of `n`, the standard one first. */
export function playoffPresets(n, startRound = 1) {
  if (startRound === 2) return [4, 3].filter((b) => b < n && b * 2 >= n).map((b) => [n, n, b, 2, 1]);
  const first = [Math.min(8, n), 6].concat(n <= 7 ? [5] : [], n <= 6 ? [4] : []).filter((k) => k <= n);
  return [...new Set(first)].flatMap((a) =>
    [4, 3].filter((b) => b < a && b * 2 >= a).map((b) => [n, a, b, 2, 1])
  );
}

/** What a Custom format may choose for the two open numbers, given the league size and,
 * for the second, the first. A round with no cut is allowed. */
export function customAfterWildCard(n) {
  const out = [];
  for (let k = Math.min(8, n); k >= 3; k--) out.push(k);
  return out;
}
export const customAfterDivisional = (afterWildCard) => [4, 3].filter((k) => k <= afterWildCard);

/** "8 > 6 > 4 > 2 > 1" */
export const formatText = (f) => (f || []).join(" > ");

/** How many teams are left after round `number`, when `playing` teams play it. A league
 * that did not fill up plays the same format, cut to the teams it has. */
export function teamsLeftAfter(state, number, playing) {
  const f = (state && state.playoffConfig && state.playoffConfig.advancement) || [];
  const want = f[number];
  return Math.max(1, Math.min(Number.isInteger(want) ? want : 1, playing));
}

/* ------------------------------------------------------------- the round -- */

/** What this round's deal decided, or an empty answer before it. */
export function playoffDeal(state) {
  const d = state && state._meta && state._meta.playoffDeal;
  return d && typeof d === "object" ? d : { packages: false, spots: {} };
}

/** "WR1", "RB2", "QB", "TE" - a player's spot this round, or his position without one. */
export function playerSpot(state, playerId) {
  const spots = playoffDeal(state).spots || {};
  if (spots[playerId]) return spots[playerId];
  const p = getPlayer(state, playerId);
  return p ? p.position : "";
}

const depthOf = (state, id) => {
  const r = Number(((state._meta && state._meta.depthRanks) || {})[id]);
  return Number.isFinite(r) ? r : 99;
};

const hurtRank = (state, id) => (isPlayerAvailable(state, getPlayer(state, id)) ? 0 : 1);

/** Every player on a roster, starters first: [{ id, area, slot | index }]. */
export function rosterPlaces(roster) {
  if (!roster) return [];
  return ["Coach", "QB", "WR", "RB", "TE", "FLEX"]
    .map((slot) => ({ id: roster.starters[slot], area: "starters", slot }))
    .concat((roster.bench || []).map((id, index) => ({ id, area: "bench", index })))
    .filter((x) => x.id);
}

/**
 * Everybody who moves when this player moves: himself, or both halves of a quarterback or
 * tight end package. The one to start comes first: fit before hurt, then higher on his NFL
 * team's chart.
 */
export function unitOf(state, roster, playerId) {
  const p = getPlayer(state, playerId);
  if (!p) return [];
  if (!playoffDeal(state).packages || (p.position !== "QB" && p.position !== "TE")) return [playerId];
  return rosterPlaces(roster)
    .map((x) => x.id)
    .filter((id) => {
      const q = getPlayer(state, id);
      return q && q.position === p.position && q.team === p.team;
    })
    .sort((a, b) => hurtRank(state, a) - hurtRank(state, b) || depthOf(state, a) - depthOf(state, b));
}

/**
 * What a manager can name in a Block or a Steal: every player but the coach, with a
 * package once. [{ id, ids, position, spot }], where `id` is the package's first man.
 */
export function pickableUnits(state, roster) {
  const seen = new Set();
  const out = [];
  for (const { id } of rosterPlaces(roster)) {
    const p = getPlayer(state, id);
    if (!p || p.position === "Coach" || seen.has(id)) continue;
    const ids = unitOf(state, roster, id);
    ids.forEach((x) => seen.add(x));
    out.push({ id: ids[0], ids, position: p.position, spot: playerSpot(state, ids[0]) });
  }
  return out;
}

/* The Championship's seven spots. Both finalists hold exactly these, which is what lets a
 * steal trade like for like. */
export const FINAL_SPOTS = ["QB", "TE", "RB1", "RB2", "WR1", "WR2", "WR3"];

/** The unit a finalist holds at one spot, or null. */
export function unitAtSpot(state, roster, spot) {
  return pickableUnits(state, roster).find((u) => u.spot === spot) || null;
}

/** The team a finalist is playing in the Championship, or null. */
export function finalOpponent(state, teamId) {
  const ids = (state && state.playoffConfig && state.playoffConfig.activeTeamIds) || [];
  const other = ids.find((id) => id !== teamId);
  return ids.includes(teamId) && other ? (state.teams || []).find((t) => t.id === other) || null : null;
}

/**
 * Is this a scheme the round can play? null, or what to tell the manager.
 *
 * `scheme` is { playerId: the Block, stealPlayerId: who he gives up, secondPlayerId: the
 * second choice }. Either half may be left out - nobody is made to steal - but not both,
 * and a steal always comes with its second choice.
 */
export function playoffSchemeProblem(state, team, scheme) {
  if (!scheme || !team || !team.roster) return "There is no roster to play a scheme with.";
  const units = pickableUnits(state, team.roster);
  const unitFor = (id) => units.find((u) => u.ids.includes(id)) || null;
  const { playerId: block, stealPlayerId: steal, secondPlayerId: second } = scheme;
  if (!block && !steal) return "Pick a player to block or a player to give up.";
  for (const id of [block, steal, second]) {
    if (id && !unitFor(id)) return "You can only pick a player on your own roster, and never your coach.";
  }
  const picks = [block, steal, second].filter(Boolean).map((id) => unitFor(id).id);
  if (block && steal && picks[0] === picks[1]) return "You can't block the player you're giving up.";
  if (steal && !second) return "Pick a second choice too, in case your first can't happen.";
  if (second && !steal) return "Pick your first choice before your second.";
  if (new Set(picks).size !== picks.length) return "Your Block, first choice and second choice have to be three different spots.";
  /* A second choice at the same position would run out along with the first, and it is what
   * makes sure every steal happens (nflPlayoffsSteals.js). */
  if (second && !isChampionship(state) && unitFor(steal).position === unitFor(second).position) {
    return "Your second choice has to be a different position from your first.";
  }
  return null;
}

/* -------------------------------------------------------------- the words -- */

/* Scott, 2026-12-30: this has to be short, simple and in front of people all through the
 * final - the rules at the start, the round before, the picker and the results. One copy,
 * so every place says the same thing. */
export const ONE_FOR_ONE_TITLE = "Championship steals are 1 for 1";
export const ONE_FOR_ONE_TEXT =
  "There are only two NFL teams left, so you trade the same spot. Want their WR1? You give up yours.";
export const ONE_FOR_ONE_RULE =
  "The Championship is a little different. With only two NFL teams left, steals are 1 for 1. Want their WR1? You give up yours.";
