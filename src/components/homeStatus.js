/* The homepage's two lines under each league (Scott, 2026-11-04).
 *
 *   Grab Bag . Full Season - Commissioner - Gridiron Gang
 *   Week 9 - Schemes due Thursday 3am EST
 *
 * The FACTS come from the server (`leagueHomeFacts` in server/operations.js, carried on
 * each row of myLeagues); the WORDS are here, pure, so tests/homepage.test.js can pin
 * them without a browser.
 *
 * READ-ONLY, like every live view: nothing here decides anything, and nothing reads it
 * back. A row whose facts did not arrive - an older server, a failed read - gets no
 * status line rather than a wrong one.
 */

import { ROUND_CLOCK, describeDeadline, playoffRoundName, schemeDeadlineFor, zoneLabel } from "../engine/index.js";
import { CP } from "../engine/constants.js";

const SEP = " - ";

/* GRAB BAG (Scott, 2026-11-12). The two poker games had no name of their own - they were
 * "Season League" and "Weekly Table", which described them rather than naming them. They
 * now share one, Grab Bag, with how long each runs after it. The family name and the
 * length are kept apart because the in-game header shows them as two words of the same
 * line, and the site's own name (Pigskin Poker) may change separately. It was Fresh
 * Twelve for a day (2026-12-15) and came back to Grab Bag on 2026-12-16 (Scott). */
export const GAME_FAMILY = "Grab Bag";
const GAME_LENGTH = { season: "Full Season", table: "Weekly", playoffs: "Playoffs" };

/** The game's name in two parts - ["Grab Bag", "Weekly"], or ["Last Digit"]. */
export function gameNameParts(game) {
  if (game === "lastdigit") return ["Last Digit"];
  return [GAME_FAMILY, GAME_LENGTH[game] || GAME_LENGTH.season];
}

/** "Grab Bag . Full Season", "Grab Bag . Weekly" or "Last Digit" - as the cards name it. */
export function gameName(game) {
  return gameNameParts(game).join(" " + CP(0x00b7) + " ");
}

/** The game, the role, and the team: who you are in this league. */
export function leagueSubtitle(league) {
  const table = league.game === "table";
  const parts = [gameName(league.game)];
  if (league.role === "commissioner") parts.push("Commissioner");
  if (league.teamName) parts.push(league.teamName);
  if (table && Number.isInteger(league.seats) && Number.isInteger(league.seated)) {
    parts.push(league.seated + " of " + league.seats + " in");
  }
  return parts.join(SEP);
}

/**
 * What is happening in the league right now, or null when that is not known.
 *
 * A deadline is named ONLY for a league whose scheme clock is switched on - a commissioner
 * who processes by hand has no deadline, and inventing one would be telling managers a
 * rule that does not exist (the email says the same thing, server/notifyFacts.js).
 */
export function leagueStatus(league, now = Date.now()) {
  /* OQ-48: closed for the off-season, two weeks after the season ends. A commissioner's
   * row carries Renew underneath while renewal is open (June 1 to its deadline). */
  if (league.closed) {
    return "Off-season - see you next season";
  }
  /* Last Digit (OQ-37) has no week to run - its league row carries a poker week 1 that
   * nothing ever deals - so it says which weeks it plays instead. */
  if (league.game === "lastdigit") {
    return Number.isInteger(league.startWeek) ? "Weeks " + league.startWeek + " to 18" : null;
  }
  const p = league.period;
  if (!p || !p.phase) return null;
  if (league.seasonOver) return "Season over";

  const table = league.game === "table";
  const when =
    league.game === "playoffs"
      ? playoffRoundName(p.number)
      : p.type === "playoff"
      ? "Playoffs round " + p.number
      : "Week " + (table && Number.isInteger(p.nflWeek) ? p.nflWeek : p.number);

  let what;
  switch (p.phase) {
    case "pre-deal":
      what = "Waiting on the deal";
      break;
    case "dealt":
      what = league.autoProcessSchemes
        ? "Schemes due " +
          describeDeadline(league.game === "playoffs" ? ROUND_CLOCK.schemes : schemeDeadlineFor({ kickoffs: p.kickoffs, tz: league.tz || "America/New_York", dealtAt: p.dealtAt })) +
          " " + zoneLabel(league.tz || "America/New_York", now)
        : "Schemes open";
      break;
    case "schemes-processed":
      what = "Schemes are in";
      break;
    case "stats":
      what = "Scores coming in";
      break;
    case "finalized": {
      /* OQ-45: "final implies it's over" (Scott, 2026-12-13) - a week still taking stat
       * corrections before Thursday 3am is only "Scored". */
      const closes = Date.parse(p.correctionsCloseAt || "");
      what = Number.isFinite(closes) && closes > now ? "Scored" : "Final";
      break;
    }
    default:
      return null;
  }
  return when + SEP + what;
}
