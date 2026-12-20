/* Pigskin Poker - which playoff formats a commissioner is offered.
 *
 * OQ-51, Scott 2026-12-20 (second round). The playoffs start no earlier than NFL Week 14
 * and are over by Week 18, and "depending on what you select there should be presets for
 * teams left each round": 8 teams starting in Week 18 can only go 8 -> 1; starting in
 * Week 17 they can go 8 -> 4 -> 1, "with week 17 being 8 teams playing, week 18 being 4,
 * after week 18 it is 1 champ". So the offer is worked out from the start week (how many
 * weeks of football are left) and the bracket size, with several shapes for each number
 * of rounds. A commissioner picks from the list and nothing else (Scott, 2026-12-20: "no
 * playoffs can be typed in at the moment. just preset").
 *
 * These limits are the COMMISSIONER'S. A site admin fixing a league from Tools is held only
 * to the engine's own checks (savePlayoffSettings), as before.
 *
 * Pure: no randomness, no clock.
 */

export const PLAYOFF_EARLIEST_WEEK = 14;
export const PLAYOFF_LAST_WEEK = 18;
/** How many shapes to offer for each number of rounds. */
const SHAPES_PER_ROUNDS = 3;

/** The NFL weeks a commissioner may start the playoffs in. */
export function playoffStartWeeks() {
  const out = [];
  for (let w = PLAYOFF_EARLIEST_WEEK; w <= PLAYOFF_LAST_WEEK; w++) out.push(w);
  return out;
}

/** Weeks of football left from `startWeek` through Week 18 - the most rounds there can be. */
export function roundsAvailable(startWeek) {
  const w = Number(startWeek);
  if (!Number.isInteger(w)) return 0;
  return Math.max(0, PLAYOFF_LAST_WEEK - w + 1);
}

/* How far a format is from shrinking the field evenly each round, plus a nudge away from
 * odd numbers in the middle rounds (an odd field is fine, it just reads oddly) - so the
 * shapes offered first are the ones a football person would draw: 8-4-2-1, 12-6-2-1. */
function shapeCost(adv) {
  const rounds = adv.length - 1;
  const target = Math.log(adv[0]) / rounds;
  let cost = 0;
  for (let i = 0; i < rounds; i++) cost += Math.abs(Math.log(adv[i] / adv[i + 1]) - target);
  for (let i = 1; i < adv.length - 1; i++) if (adv[i] % 2) cost += 0.6;
  return cost;
}

/* Every way to pick `k` numbers from `from` (largest first), each list descending. */
function choose(from, k, start = 0, picked = [], out = []) {
  if (picked.length === k) { out.push(picked.slice()); return out; }
  for (let i = start; i < from.length; i++) {
    picked.push(from[i]);
    choose(from, k, i + 1, picked, out);
    picked.pop();
  }
  return out;
}

/**
 * The formats on offer for `bracketSize` teams starting in `startWeek`: a list of
 * `{ advancement, rounds }`, the most rounds first and the best shapes first within each.
 * Every one finishes by Week 18. Empty when nothing fits (a week past 18, or fewer than 2
 * teams).
 */
export function advancementOptions(bracketSize, startWeek) {
  const size = Math.floor(Number(bracketSize));
  const most = Math.min(roundsAvailable(startWeek), size - 1);
  if (!(size >= 2) || most < 1) return [];
  const middle = [];
  for (let n = size - 1; n >= 2; n--) middle.push(n);
  const out = [];
  const halving = halvingFormat(size);
  for (let rounds = most; rounds >= 1; rounds--) {
    let shapes = choose(middle, rounds - 1)
      .map((m) => [size, ...m, 1])
      .filter(cutsEnough)
      .sort((a, b) => shapeCost(a) - shapeCost(b) || cmpDesc(a, b))
      .slice(0, SHAPES_PER_ROUNDS);
    /* Halving to a champion is always on offer when it fits, and first of its length. */
    if (halving.length - 1 === rounds) {
      shapes = [halving, ...shapes.filter((a) => a.join() !== halving.join())].slice(0, SHAPES_PER_ROUNDS);
    }
    shapes.forEach((advancement) => out.push({ advancement, rounds }));
  }
  return out;
}

/* Each round sends home at least a quarter of the teams playing it - no 8 -> 7 -> 6,
 * a week of football that knocks out one team. */
function cutsEnough(adv) {
  for (let i = 0; i < adv.length - 1; i++) if (adv[i] * 3 < adv[i + 1] * 4) return false;
  return true;
}

/** 8-4-2-1: half go home each round. 12-6-3-1, 6-3-1. */
function halvingFormat(size) {
  const out = [];
  for (let n = size; ; n = Math.max(1, Math.floor(n / 2))) {
    out.push(n);
    if (n === 1) break;
  }
  return out;
}

/* Ties go to the format that keeps more teams playing longer. */
function cmpDesc(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i];
  return 0;
}

/**
 * The format a commissioner starts from: halving down to a champion (8-4-2-1) when it
 * fits before Week 18, otherwise the best shape that uses every week left.
 */
export function defaultFormat(bracketSize, startWeek) {
  const options = advancementOptions(bracketSize, startWeek);
  if (!options.length) return null;
  const halving = halvingFormat(Math.floor(Number(bracketSize)));
  if (halving.length - 1 <= roundsAvailable(startWeek)) return halving;
  return options[0].advancement;
}

/** The weeks a format plays: [{ week, teams }] - who is still playing in each NFL week. */
export function formatWeeks(startWeek, advancement) {
  const adv = Array.isArray(advancement) ? advancement : [];
  return adv.slice(0, -1).map((teams, i) => ({ week: Number(startWeek) + i, teams }));
}

/** "Week 17: 8 teams, Week 18: 4 teams, then a champion". */
export function formatWords(startWeek, advancement) {
  const weeks = formatWeeks(startWeek, advancement);
  if (!weeks.length) return "";
  return weeks.map((w) => "Week " + w.week + ": " + w.teams + " teams").join(", ") + ", then a champion";
}

/**
 * The commissioner's limits, on top of the engine's own checks: a start week from 14 to
 * 18, a format that is over by Week 18, and one of the formats offered for that week and
 * bracket size. Returns words or null.
 */
export function playoffPlanProblem(startWeek, advancement) {
  const w = Number(startWeek);
  if (!Number.isInteger(w) || w < PLAYOFF_EARLIEST_WEEK || w > PLAYOFF_LAST_WEEK) {
    return "The playoffs start in NFL Week " + PLAYOFF_EARLIEST_WEEK + " to " + PLAYOFF_LAST_WEEK + ".";
  }
  const rounds = Array.isArray(advancement) ? advancement.length - 1 : 0;
  if (rounds > roundsAvailable(w)) {
    return "Starting in Week " + w + " leaves " + roundsAvailable(w) + " week" + (roundsAvailable(w) === 1 ? "" : "s") +
      " of playoffs before Week " + PLAYOFF_LAST_WEEK + " ends - that format needs " + rounds + ".";
  }
  const adv = advancement.join("-");
  if (!advancementOptions(advancement[0], w).some((o) => o.advancement.join("-") === adv)) {
    return "Pick one of the playoff formats on offer.";
  }
  return null;
}
