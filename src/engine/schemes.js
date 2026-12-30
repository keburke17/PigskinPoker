/* Pigskin Poker - scheme processing (block / steal / redraw).
 * Moved from PigskinPokerCode.jsx lines 554-657. The `rng` parameter replaced
 * Math.random (lines 584, 617) and the shuffle.
 *
 * ONE RULE HAS CHANGED SINCE - SCOTT'S RULING OF 2026-09-08 (OQ-25): a player whose NFL
 * team has no game this week cannot be redrawn INTO a roster or stolen off one. The deal
 * stopped handing them out in the same change. Both branches ask `isPlayerAvailable`; see
 * src/engine/availability.js.
 *
 * Rule order matters and is deliberate: blocks resolve FIRST and apply immediately,
 * then steals and redraws resolve in a single shuffled pass so that freed players can
 * flow between actions. Do not reorder these passes.
 *
 * ONE DELETION, behaviour-neutral: the original declared `const rostered =
 * allRosteredPlayerIds(next)` at the top of the steal branch (line 611) and never read
 * it - freeAgentIdOfPosition computes its own. Dead local, removed so the no-unused-vars
 * lint rule stays on. Nothing else was touched. Recorded in docs/MIGRATION-NOTES.md.
 *
 * AND A SECOND - SCOTT'S RULING OF 2026-11-05 (OQ-36): THE BENCH CAN BE STOLEN. It used to
 * be starters only, which let a manager sit his best player until schemes had run and move
 * him back before kickoff - protection without spending his Block. Now every player at
 * that position on another team's roster is a target, a Block may protect anyone on your
 * own roster, and both a steal's victim and a redraw's free agent are picked with the
 * deal's top-of-the-chart lean (`pickWeighted` in deal.js) rather than evenly.
 *
 * AND A THIRD - SCOTT'S RULING OF 2026-12-09 (OQ-43): EVERYONE GETS THE SCHEME THEY PICKED.
 * Two rules, both enforced where a steal picks its victim:
 *
 *   1. A PLAYER SOMEBODY HAS PUT UP IN THEIR OWN STEAL OR REDRAW CANNOT BE STOLEN. Before
 *      this, if Team B's steal happened to grab the very player Team A was giving up, Team
 *      A's scheme found nobody to give up when its turn came and was skipped - with NOTHING
 *      in the activity log, so it looked exactly like No Action. Measured over 5,000
 *      simulated weeks of a 12-team league that happened in about one week in eight. The
 *      shield is worth nothing to the team that has it: that player is leaving anyway.
 *   2. A PLAYER CAN ONLY BE STOLEN FROM THE TEAM HE WAS DEALT TO. Once he has moved this
 *      week - stolen, or arrived from free agency as a redraw or as a steal's replacement -
 *      he stays where he landed until the next deal. Before this a player could be stolen,
 *      and stolen again off the team that had just taken him, which Scott called
 *      "insane and ridiculous and hard to follow from an outsider's perspective".
 *
 * With both, a steal or redraw always has its player when its turn comes. The skip below is
 * kept for bad data only (a scheme naming someone not on the roster at all), and it now
 * says so in the activity log instead of passing in silence. Do not take either rule out as
 * redundant: tests/schemes.test.js measures what comes back without them.
 *
 * KNOWN GAP - OQ-B (docs/OPEN-QUESTIONS.md): a block is not validated as being on the
 * acting team's own starting lineup. The submission form allows nothing else, so this
 * is unreachable today, but the server must enforce it once writes move server-side in
 * Phase 3. Do not "fix" it here - the engine is being kept behaviour-identical.
 */

import { defaultRng } from "./rng.js";
import { isPlayerAvailable } from "./availability.js";
import { deepClone, nowStamp, periodLabel, shuffle, uid } from "./helpers.js";
import { allRosteredPlayerIds, getPlayer, slotForPlayer } from "./state.js";
import { POSITIONS } from "./constants.js";
import { pickWeighted } from "./deal.js";
import { isNflPlayoffs } from "./nflPlayoffs.js";
import { processPlayoffSchemes } from "./nflPlayoffsSchemes.js";

export function processSchemes(state, rng = defaultRng) {
  /* A Block and a Steal each, and no Redraw, in Grab Bag - Playoffs (OQ-55). */
  if (isNflPlayoffs(state)) return processPlayoffSchemes(state, rng);
  const next = deepClone(state);
  const activity = [];
  const teams = next.teams;
  const schemes = next.schemes || {};
  const label = periodLabel(next.currentPeriod);

  const protectedIds = new Set();
  /* OQ-43 rule 1: whoever a team is giving up in its own Steal or Redraw is off limits to
   * everyone else's steals, so that scheme still has him when its turn comes. */
  Object.values(schemes).forEach((sc) => {
    if (sc && (sc.type === "steal" || sc.type === "redraw") && sc.playerId) protectedIds.add(sc.playerId);
  });
  /* OQ-43 rule 2: everyone who has changed rosters during this pass. A steal never takes
   * one of them, so nobody is stolen twice and nobody is stolen the moment he arrives. */
  const movedIds = new Set();
  // Pass 1: blocks apply first & immediately
  Object.entries(schemes).forEach(([teamId, sc]) => {
    if (sc && sc.type === "block" && sc.playerId) {
      protectedIds.add(sc.playerId);
      const team = teams.find((t) => t.id === teamId);
      const p = getPlayer(next, sc.playerId);
      activity.push({
        id: uid("act", rng),
        period: next.currentPeriod,
        periodLabel: label,
        ts: nowStamp(),
        type: "block",
        text:
          (team ? team.name : "A team") +
          " blocked " +
          (p ? p.name + " (" + p.position + ")" : "a player") +
          " from being stolen this " +
          (next.currentPeriod.type === "playoff" ? "round" : "week") +
          ".",
      });
    }
  });

  // Pass 2: steals + redraws, single shuffled pass so freed players can flow between actions
  const actionEntries = Object.entries(schemes).filter(
    ([, sc]) => sc && (sc.type === "steal" || sc.type === "redraw")
  );
  const shuffled = shuffle(actionEntries, rng);

  /* A REDRAW CANNOT LAND ON A PLAYER WHO IS NOT PLAYING (OQ-25, Scott 2026-09-08). This
   * is where most of the value of that ruling is: swapping a man you do not fancy for one
   * who is guaranteed to score nothing is worse than doing nothing at all, and it was
   * roughly a one-in-six chance in the thick of the bye season. Same question the deal
   * asks - see src/engine/availability.js. */
  const freeAgentIdOfPosition = (pos) => {
    const rostered = allRosteredPlayerIds(next);
    const candidates = next.playerPool.filter(
      (p) => p.position === pos && isPlayerAvailable(next, p) && !rostered.has(p.id)
    );
    const pick = pickWeighted(next, pos, candidates, rng);
    return pick ? pick.id : null;
  };

  shuffled.forEach(([teamId, sc]) => {
    const team = teams.find((t) => t.id === teamId);
    if (!team || !team.roster) return;
    const droppedPlayer = getPlayer(next, sc.playerId);
    const loc = slotForPlayer(team, sc.playerId);
    if (!droppedPlayer || !loc) {
      /* Since OQ-43 nothing in this pass can take a scheme's own player away, so this is
       * bad data only - a scheme naming someone who is not on the roster. Still skipped
       * rather than half-done, but never silently again: a skip that writes nothing looks
       * exactly like No Action to the manager who asked for something. */
      activity.push({
        id: uid("act", rng),
        period: next.currentPeriod,
        periodLabel: label,
        ts: nowStamp(),
        type: "warning",
        text:
          team.name +
          "'s " +
          sc.type +
          " could not be played - " +
          (droppedPlayer ? droppedPlayer.name : "the player it named") +
          " is no longer on its roster. Roster unchanged.",
      });
      return;
    }

    if (sc.type === "steal") {
      const victims = [];
      /* ONE-WAY STEALS IN THE PLAYOFFS (Scott, 2026-11-26). A team still in the bracket may
       * steal from anybody; a consolation team only from another consolation team, so the
       * teams playing for nothing but place cannot decide who wins the title. */
      const bracket =
        next.currentPeriod && next.currentPeriod.type === "playoff"
          ? new Set((next.playoffConfig && next.playoffConfig.activeTeamIds) || [])
          : null;
      const consolationThief = !!bracket && !bracket.has(teamId);
      teams.forEach((t) => {
        if (t.id === teamId || !t.roster) return;
        if (consolationThief && bracket.has(t.id)) return;
        /* OQ-36: starters AND bench. Starters are listed first and the bench after, so a
         * team with nobody on the bench at that position offers exactly the list it
         * always did. */
        const spots = POSITIONS.concat(["FLEX"])
          .map((slot) => ({ area: "starters", slot, pid: t.roster.starters[slot] }))
          .concat((t.roster.bench || []).map((pid, index) => ({ area: "bench", index, pid })));
        spots.forEach(({ area, slot, index, pid }) => {
          if (pid) {
            const pl = getPlayer(next, pid);
            /* A PLAYER WHO IS NOT PLAYING CANNOT BE STOLEN EITHER (OQ-25). Since the deal
             * stopped handing them out this is mostly belt and braces - but not entirely:
             * a lineup dealt before the schedule was read can hold one, and a game can be
             * postponed after the deal. Stealing a guaranteed zero would spend a team's one
             * action for the week on nothing, which is not a trap worth leaving open. */
            if (
              pl &&
              pl.position === sc.position &&
              !protectedIds.has(pid) &&
              !movedIds.has(pid) && // OQ-43 rule 2
              isPlayerAvailable(next, pl)
            ) {
              victims.push({ id: pid, team: t, area, slot, index, playerId: pid });
            }
          }
        });
      });
      if (victims.length === 0) {
        activity.push({
          id: uid("act", rng),
          period: next.currentPeriod,
          periodLabel: label,
          ts: nowStamp(),
          type: "steal-failed",
          text:
            team.name +
            " tried to steal a " +
            sc.position +
            " but no eligible (unprotected) target was found - action skipped, roster unchanged.",
        });
        return;
      }
      const target = pickWeighted(next, sc.position, victims, rng);
      const stolenPlayer = getPlayer(next, target.playerId);
      movedIds.add(target.playerId);
      // remove dropped player from acting team, place stolen player in same slot
      if (loc.area === "starters") team.roster.starters[loc.slot] = target.playerId;
      else team.roster.bench[loc.index] = target.playerId;
      // victim loses stolen player, gets FA replacement of same position in same slot
      const replacementId = freeAgentIdOfPosition(sc.position);
      // may be null if pool empty
      if (replacementId) movedIds.add(replacementId);
      if (target.area === "starters") target.team.roster.starters[target.slot] = replacementId;
      else target.team.roster.bench[target.index] = replacementId;
      const replacementPlayer = getPlayer(next, replacementId);
      activity.push({
        id: uid("act", rng),
        period: next.currentPeriod,
        periodLabel: label,
        ts: nowStamp(),
        type: "steal",
        text:
          team.name +
          " stole " +
          sc.position +
          " " +
          stolenPlayer.name +
          " from " +
          target.team.name +
          " (dropped " +
          droppedPlayer.name +
          "). " +
          target.team.name +
          " received " +
          (replacementPlayer
            ? replacementPlayer.name + " (free agent)"
            : "no replacement - free-agent pool empty at " + sc.position) +
          " in return.",
      });
      if (!replacementId) {
        activity.push({
          id: uid("act", rng),
          period: next.currentPeriod,
          periodLabel: label,
          ts: nowStamp(),
          type: "warning",
          text:
            "No Active free agents at " +
            sc.position +
            " were available to replace " +
            target.team.name +
            "'s stolen player - that slot is now empty.",
        });
      }
    } else if (sc.type === "redraw") {
      const replacementId = freeAgentIdOfPosition(sc.position);
      if (replacementId) movedIds.add(replacementId);
      if (loc.area === "starters") team.roster.starters[loc.slot] = replacementId;
      else team.roster.bench[loc.index] = replacementId;
      const replacementPlayer = getPlayer(next, replacementId);
      activity.push({
        id: uid("act", rng),
        period: next.currentPeriod,
        periodLabel: label,
        ts: nowStamp(),
        type: "redraw",
        text:
          team.name +
          " redrew " +
          droppedPlayer.name +
          " (" +
          sc.position +
          ") for " +
          (replacementPlayer
            ? replacementPlayer.name + " (free agent)"
            : "no replacement - free-agent pool empty at " + sc.position) +
          ".",
      });
    }
  });

  next.activityLog = (next.activityLog || []).concat(activity);
  next.schemes = {}; // clear after processing
  return next;
}
