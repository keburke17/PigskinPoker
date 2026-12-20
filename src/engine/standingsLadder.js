/* Pigskin Poker - the standings ladder a Full Season league chose.
 *
 * OQ-51, Scott 2026-12-20. The commissioner picks what each finishing place is worth in
 * standings points WHEN THE LEAGUE IS MADE, and it is fixed from the first deal: "teams
 * may have received only a 10 point total for finishing in first in week 1 when a team
 * could potentially win with 20 points if it's changed ... And it's not fair."
 *
 * This reverses OQ-13 (Kyle, 2026-09-08), which had fixed every league on the reverse
 * ladder. That ladder is still the default - STANDARD below - and every league made
 * before today keeps it, because the column that names a league's ladder defaults to it.
 *
 * Four choices (Scott, 2026-12-20, second round - Winner's Bonus, which paid the winner
 * double, came out: "double the points is wild. a team goes back to back that should all
 * but guarantee they make the playoffs"):
 *
 *   standard      N teams: the winner takes N, each place below one fewer, down to 1.
 *   by_twos       the same doubled all the way down - 2N, 2N-2 ... 2. The gaps between
 *                 places stay even, so no one week counts for more than another.
 *   top3_bonus    standard, plus a few extra points for the top three: +3, +2, +1
 *                 (TOP3_BONUS). "maybe just a few extra points."
 *   custom        the commissioner's own numbers, 1st place first, one per place up to
 *                 the league's team limit. Stored in `standingsPointsOverride`, the
 *                 artifact's own field for exactly this, which survived OQ-13 for this
 *                 day.
 *
 * The two presets scale with however many teams are in the league at the first deal,
 * which is the point of them: nobody knows the team count when the league is made.
 * A custom ladder is typed for the team limit; a league that fills fewer places plays
 * its top places' numbers.
 *
 * WHICH LADDER IS IN `_meta`, not in the state proper (`seasons.standings_ladder`,
 * server-owned like `scoring_next`, absent from decompose.js). The artifact's shape has
 * no field for it and tests/parity.test.js pins that shape. A state without it - the
 * artifact's, every test fixture's - plays STANDARD and ignores the override, exactly as
 * every league has since OQ-13.
 */

import { standingsPointsArray } from "./helpers.js";

export const LADDER = Object.freeze({
  STANDARD: "standard",
  BY_TWOS: "by_twos",
  TOP3_BONUS: "top3_bonus",
  CUSTOM: "custom",
});

export const LADDERS = [LADDER.STANDARD, LADDER.BY_TWOS, LADDER.TOP3_BONUS, LADDER.CUSTOM];

/** The names a commissioner reads. */
export const LADDER_LABELS = {
  [LADDER.STANDARD]: "Standard",
  [LADDER.BY_TWOS]: "By 2s",
  [LADDER.TOP3_BONUS]: "Top 3 Bonus",
  [LADDER.CUSTOM]: "Custom",
};

/** What the top three earn on top of the standard ladder, 1st first. The one dial. */
export const TOP3_BONUS = [3, 2, 1];

/** The most teams a league can hold, so the longest custom ladder anyone needs. */
export const LADDER_MAX_PLACES = 12;
/** A ceiling on any one place, so a typo of 1000000 is refused rather than played. */
export const LADDER_MAX_POINTS = 999;

/** The ladder kind a state plays. Anything unknown is standard. */
export function ladderKind(state) {
  const kind = state && state._meta && state._meta.standingsLadder;
  return LADDERS.includes(kind) ? kind : LADDER.STANDARD;
}

/**
 * The points for each place, 1st first, for `teamCount` teams.
 *
 * A custom ladder shorter than the team count cannot happen through the server (it asks
 * for one number per place up to the team limit, and teams are locked at the first
 * deal); if one ever arrives, the league plays standard rather than paying nobody.
 */
export function ladderFor(kind, custom, teamCount) {
  const n = Math.max(0, Math.floor(Number(teamCount) || 0));
  if (kind === LADDER.CUSTOM && Array.isArray(custom) && custom.length >= n) {
    return custom.slice(0, n).map((x) => Number(x) || 0);
  }
  const ladder = standingsPointsArray(n);
  if (kind === LADDER.BY_TWOS) return ladder.map((x) => 2 * x);
  if (kind === LADDER.TOP3_BONUS) return ladder.map((x, i) => x + (TOP3_BONUS[i] || 0));
  return ladder;
}

/**
 * A commissioner's choice, checked. Returns `{ kind, custom }` with `custom` null unless
 * the kind is custom, or `{ error }` in words a commissioner reads.
 *
 * A custom ladder: one whole number per place for `places` places, none below 0 or above
 * LADDER_MAX_POINTS, and no place worth more than the one above it - a ladder that pays
 * 3rd more than 2nd rewards losing.
 */
export function cleanLadder(kind, custom, places = LADDER_MAX_PLACES) {
  if (!LADDERS.includes(kind)) return { error: "Choose how standings points are paid." };
  if (kind !== LADDER.CUSTOM) return { kind, custom: null };
  const want = Math.max(1, Math.min(LADDER_MAX_PLACES, Math.floor(Number(places) || LADDER_MAX_PLACES)));
  const raw = Array.isArray(custom) ? custom : [];
  if (raw.length !== want) {
    return { error: "A custom ladder needs one number for each of the " + want + " places." };
  }
  const nums = [];
  for (const x of raw) {
    if (x === "" || x == null) return { error: "Every place needs a number - 0 is allowed." };
    const n = Number(x);
    if (!Number.isInteger(n) || n < 0) return { error: "Standings points are whole numbers, 0 or more." };
    if (n > LADDER_MAX_POINTS) return { error: "No place can be worth more than " + LADDER_MAX_POINTS + " points." };
    nums.push(n);
  }
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] > nums[i - 1]) {
      return { error: "Each place has to be worth no more than the place above it." };
    }
  }
  if (nums[0] === 0) return { error: "1st place has to be worth something." };
  return { kind, custom: nums };
}

/** "12, 11, 10 ... 1", for the screens that print a ladder. */
export function ladderWords(ladder) {
  return (ladder || []).join(", ");
}
