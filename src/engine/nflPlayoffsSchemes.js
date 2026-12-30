/* Grab Bag - Playoffs: schemes. OQ-55 (Scott, 2026-12-30). See nflPlayoffs.js.
 *
 * EVERY TEAM HAS A BLOCK AND A STEAL, every round, and there is no Redraw. A steal is a
 * straight trade at one position: you get one of theirs, they get the one you gave up.
 * Nobody comes from free agency, ever. A package moves as one player.
 *
 *   - Blocks first. Then the steals, in a random order.
 *   - Nobody can be stolen who was blocked, who his own team is giving up, or who has
 *     already moved. No team is robbed twice in a round.
 *   - Each NFL team's WR1 and RB1 is three times as likely to be the one taken - the lean
 *     every steal in the Grab Bag games has (OQ-38).
 *   - A steal that finds nobody changes nothing, and says so.
 *
 * THE CHAMPIONSHIP IS 1 FOR 1. The two finalists hold the same seven spots, so a steal
 * names a spot: your WR1 for theirs. Each picks a first and a second choice, and the
 * second is played only when the other team blocked the first - one Block can only stop one
 * of them, so a steal always happens. When both teams land on the same spot they both asked
 * for that trade, and it happens once.
 */

import { defaultRng } from "./rng.js";
import { deepClone, nowStamp, periodLabel, shuffle, uid } from "./helpers.js";
import { getPlayer } from "./state.js";
import { TOP_OF_CHART_WEIGHT } from "./deal.js";
import { isChampionship, pickableUnits, playerSpot, rosterPlaces, unitAtSpot } from "./nflPlayoffs.js";

const lean = (unit) => (unit.spot === "WR1" || unit.spot === "RB1" ? TOP_OF_CHART_WEIGHT : 1);

const put = (roster, place, id) => {
  if (place.area === "starters") roster.starters[place.slot] = id;
  else roster.bench[place.index] = id;
};
/* Where a unit's players sit, a starting place first - so a package that arrives puts its
 * starter in the lineup even if the one that left had its backup there. */
const placesOf = (roster, ids) => rosterPlaces(roster).filter((x) => ids.includes(x.id));

function trade(a, aUnit, b, bUnit) {
  const aPlaces = placesOf(a.roster, aUnit.ids);
  const bPlaces = placesOf(b.roster, bUnit.ids);
  aPlaces.forEach((place, i) => put(a.roster, place, bUnit.ids[i] ?? null));
  bPlaces.forEach((place, i) => put(b.roster, place, aUnit.ids[i] ?? null));
}

/** "Josh Allen (QB)", or "Josh Allen (QB) and his backup" for a package. */
const unitWords = (state, unit) => {
  const p = getPlayer(state, unit.ids[0]);
  return (p ? p.name : "a player") + " (" + playerSpot(state, unit.ids[0]) + ")" + (unit.ids.length > 1 ? " and his backup" : "");
};

/**
 * Play the round's schemes. Same contract as processSchemes: state in, new state out.
 * What each one did is left on `_meta.schemeMoves` for the server to keep - see
 * src/recap/moves.js for the shape.
 */
export function processPlayoffSchemes(state, rng = defaultRng) {
  const next = deepClone(state);
  const schemes = next.schemes || {};
  const log = [];
  const moves = [];
  const say = (type, text) => log.push({
    id: uid("act", rng), period: next.currentPeriod, periodLabel: periodLabel(next.currentPeriod), ts: nowStamp(), type, text,
  });

  const playing = next.teams.filter((t) => t.roster);
  const unitFor = (team, id) => (id ? pickableUnits(next, team.roster).find((u) => u.ids.includes(id)) || null : null);
  /* Read off the rosters as they were dealt, before anything moves. */
  const picks = new Map(playing.map((t) => {
    const sc = schemes[t.id] || {};
    return [t.id, { block: unitFor(t, sc.playerId), steal: unitFor(t, sc.stealPlayerId), second: unitFor(t, sc.secondPlayerId) }];
  }));

  playing.forEach((t) => {
    const { block } = picks.get(t.id);
    if (!block) return;
    const attempts = playing.filter((o) => o !== t && (picks.get(o.id).steal || {}).position === block.position).length;
    moves.push({ teamId: t.id, type: "block", position: block.position, playerId: block.id, attempts });
    say("block", t.name + " blocked " + unitWords(next, block) + " from being stolen this round.");
  });

  if (isChampionship(next)) championship(next, playing, picks, say, moves);
  else ordinary(next, playing, picks, say, moves, rng);

  next.activityLog = (next.activityLog || []).concat(log);
  next.schemes = {};
  next._meta = Object.assign({}, next._meta, { schemeMoves: moves });
  return next;
}

function ordinary(next, playing, picks, say, moves, rng) {
  const off = new Set(); // blocked, being given up, or already moved
  const robbed = new Set();
  picks.forEach(({ block, steal }) => {
    [block, steal].forEach((u) => u && u.ids.forEach((id) => off.add(id)));
  });
  shuffle(playing.filter((t) => picks.get(t.id).steal), rng).forEach((thief) => {
    const { steal } = picks.get(thief.id);
    const targets = [];
    playing.forEach((team) => {
      if (team === thief || robbed.has(team.id)) return;
      pickableUnits(next, team.roster).forEach((unit) => {
        if (unit.position === steal.position && !unit.ids.some((id) => off.has(id))) targets.push({ team, unit });
      });
    });
    if (!targets.length) {
      moves.push({ teamId: thief.id, type: "steal", position: steal.position, playerId: steal.id, gotId: steal.id, skipped: true });
      say("steal-failed", thief.name + " tried to steal a " + steal.position + " but there was nobody left to take - roster unchanged.");
      return;
    }
    let r = rng() * targets.reduce((sum, x) => sum + lean(x.unit), 0);
    const got = targets.find((x) => (r -= lean(x.unit)) < 0) || targets[targets.length - 1];
    trade(thief, steal, got.team, got.unit);
    steal.ids.concat(got.unit.ids).forEach((id) => off.add(id));
    robbed.add(got.team.id);
    moves.push({ teamId: thief.id, type: "steal", position: steal.position, playerId: steal.id, gotId: got.unit.id, fromTeamId: got.team.id });
    say("steal", thief.name + " stole " + unitWords(next, got.unit) + " from " + got.team.name + ". " +
      got.team.name + " got " + unitWords(next, steal) + " in the trade.");
  });
}

function championship(next, playing, picks, say, moves) {
  if (playing.length !== 2) return;
  const [a, b] = playing;
  const results = [[a, b], [b, a]].map(([team, other]) => {
    const { steal, second } = picks.get(team.id);
    if (!steal) return null;
    const theirBlock = picks.get(other.id).block;
    const stopped = Boolean(theirBlock && theirBlock.spot === steal.spot);
    const give = stopped ? second : steal;
    return give && { team, other, first: steal, stopped, give, get: unitAtSpot(next, other.roster, give.spot) };
  }).filter((r) => r && r.get);
  const same = results.length === 2 && results[0].give.spot === results[1].give.spot;
  results.forEach((r) => {
    const blocked = r.stopped
      ? r.team.name + " wanted the " + r.first.spot + ", but it was blocked. On the second choice, "
      : "";
    moves.push({
      teamId: r.team.id, type: "steal", position: r.give.position, playerId: r.give.id, gotId: r.get.id,
      fromTeamId: r.other.id, spot: r.give.spot, ...(r.stopped ? { second: true, blockedSpot: r.first.spot } : {}),
      ...(same ? { same: true } : {}),
    });
    if (!same) {
      say("steal", blocked + r.team.name + " stole " + unitWords(next, r.get) + " from " + r.other.name + ", 1 for 1. " +
        r.other.name + " got " + unitWords(next, r.give) + ".");
    }
  });
  if (same) {
    const [r] = results;
    say("steal", "Both teams went for the same spot, so they traded once: " + r.team.name + " got " + unitWords(next, r.get) +
      " and " + r.other.name + " got " + unitWords(next, r.give) + ".");
  }
  (same ? results.slice(0, 1) : results).forEach((r) => trade(r.team, r.give, r.other, r.get));
}
