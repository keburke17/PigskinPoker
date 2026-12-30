/* Pigskin Poker - "what should I do right now?", as pure functions.
 *
 * Issues #24, #25 and #26 are one complaint wearing three hats: the app never states
 * the next step. A commissioner lands on an empty league, a manager lands on somebody
 * else's zeroes, and neither screen says who moves next.
 *
 * This module answers that in one place so the overlay (WelcomeOverlay), the persistent
 * nudge under it and the Help tab cannot drift apart. It is pure - state in, copy out -
 * which is what makes tests/guidance.test.js able to pin every phase without a DOM.
 *
 * NOT src/engine/. Nothing here decides anything; it reads a phase the engine already
 * set and picks a sentence. Putting it in the engine would put copy in the one directory
 * that is meant to be nothing but rules.
 */

import {
  isNflPlayoffs,
  isSeasonOpening,
  LINEUP_LOCK,
  advanceDeadlineWords,
  autoAdvanceWeek,
  autoProcessSchemes,
  firstKickoff,
  formatKickoff,
  kickoffsFor,
  lineupLockMode,
  schemeDeadlineWords,
  SEAT,
  TABLE_MIN_PLAYERS,
  isTable,
  periodTeamIds,
  tableWeekNumber,
  seatOf,
  hasWednesdayGame,
  leagueTimeZone,
  schemeDeadlineOf,
  WEDNESDAY_SCHEME_DEADLINE,
} from "../engine/index.js";
import { playoffNextStep } from "./nflPlayoffs.jsx";

/**
 * The Wednesday-game banner (Scott, 2026-12-10). In a week with a Wednesday game, across
 * the top of the league's pages from the deal until schemes are processed, so nobody
 * learns the early close by losing their scheme - or their Wednesday starter.
 *
 * Only when it is true: the clock processes this league's schemes, and this week's
 * deadline really is Wednesday (a week dealt late, on the Wednesday, falls back to
 * Thursday 3am - OQ-40 - and gets no banner). Lineups are NOT due at 3am: each player
 * still locks at his own kickoff, so the banner says to set the lineup before the
 * Wednesday game. A league that locks every lineup at the week's first kickoff is told
 * that instead.
 *
 * @returns {{headline: string, detail: string} | null}
 */
export function wednesdayBanner(state) {
  const p = state && state.currentPeriod;
  if (!p || p.phase !== "dealt") return null;
  if (!autoProcessSchemes(state)) return null;
  if (!hasWednesdayGame(kickoffsFor(state), leagueTimeZone(state))) return null;
  if (schemeDeadlineOf(state).weekday !== WEDNESDAY_SCHEME_DEADLINE.weekday) return null;
  return {
    headline: "Wednesday game this week: schemes process " + schemeDeadlineWords(state) + ", not Thursday.",
    detail: lineupLockMode(state) === LINEUP_LOCK.WEEKLY
      ? "Every lineup locks when the Wednesday game kicks off, so set yours before then."
      : "Wednesday-game players lock at kickoff, so set your lineup before then.",
  };
}

/* OQ-40's Wednesday-game week is announced by one banner across the league's pages
 * (wednesdayBanner, below), not by a sentence tacked onto every deadline (Scott,
 * 2026-12-10). The deadlines shown still give the real time. */

/* The weekly cycle, named once. CLAUDE.md writes it as
 * pre-deal -> dealt -> schemes-processed -> stats -> finalized; the three below are the
 * phases a live league actually sits in, because finalizing rolls straight to the next
 * period at pre-deal (src/engine/standings.js). */
export const PHASES = ["pre-deal", "dealt", "schemes-processed"];


/* "at the week's first kickoff", and the time itself when the schedule has been read -
 * a deadline nobody can name is only half a deadline. */
function weeklyDeadline(state) {
  const at = firstKickoff(kickoffsFor(state));
  return at ? "the week's first kickoff (" + formatKickoff(at) + ")" : "the week's first kickoff";
}

const isWeekly = (state) => lineupLockMode(state) === LINEUP_LOCK.WEEKLY;

/* ---------------------------------------------------------------------------
 * THE CLOCK (issue #52, OQ-14). A league can have the scheme deadline and the
 * Tuesday-morning finalize-and-deal run on their own. Both are off by default, so every
 * sentence below has to branch: telling a manager "there is no clock, so do it now"
 * when 3am Thursday will take his scheme off him is the exact failure that made
 * automating this worth documenting in the first place.
 * ------------------------------------------------------------------------- */

/**
 * Will the clock deal the week in front of this league?
 *
 * NOT SIMPLY `autoAdvanceWeek`. The clock never deals the FIRST week of a season -
 * there is no finished week behind it to follow, so `dealEligibility` refuses (see
 * server/autoCycle.js). Week 1 waits for the commissioner, and saying otherwise on his
 * own screen would leave him waiting for a Tuesday that never comes.
 */
function clockWillDeal(state) {
  /* The clock deals every week after the first - and the first too, in a league or table
   * that picked a start week (OQ-41). */
  return autoAdvanceWeek(state) &&
    ((state.weeklyResults || []).length > 0 || !!(state._meta && state._meta.seasonStartWeek));
}

/**
 * Has this league never been played? Week 1, not dealt yet, nothing finished.
 *
 * The commissioner's welcome card (Scott, 2026-11-14) is a "set up your league first"
 * card, so it is shown ONLY here. The seen-flag is per device (src/storage/firstRun.js),
 * and without this a commissioner opening a league mid-season on a new phone would be
 * told to set up a league that is already being played.
 */
export function isBrandNewLeague(state) {
  return isSeasonOpening(state);
}

/**
 * The one thing this person should do next, or the one thing they are waiting on.
 *
 * Returns { headline, detail, tab } - `tab` is the nav key to deep-link to, or null when
 * there is genuinely nothing to open, so the caller can render a button or not.
 */
export function nextStep(state, role, team) {
  if (isNflPlayoffs(state)) return playoffNextStep(state, role, team);
  /* A table (issue #75) gets its own wording: a dealer, players, seats and hands. A
   * season's sentences below are untouched by it. */
  if (isTable(state)) return role === "commissioner" ? dealerStep(state) : playerStep(state, team);
  const over = seasonOverStep(state);
  if (over) return over;
  return role === "commissioner"
    ? commissionerStep(state)
    : managerStep(state, team);
}

/* Once the champion is crowned there is nothing left to deal or pick until next season,
 * so neither the next-step box nor the welcome card may say "your roster lands when Round
 * 2 is dealt" (OQ-46). */
function seasonOverStep(state) {
  const cfg = state && state.playoffConfig;
  if (!cfg || !cfg.completed) return null;
  const champ = (state.teams || []).find((t) => t.id === cfg.champion);
  return {
    headline: "The season is over.",
    detail: (champ ? champ.name + " won the championship. " : "") +
      "The League tab has every team's final place and season. The league is finished until next season.",
    tab: null,
  };
}

/* ------------------------------ table mode ------------------------------ */

function dealerStep(state) {
  const phase = state.currentPeriod.phase;
  const NAME = periodName(state);
  if (phase === "pre-deal" && periodTeamIds(state).length < TABLE_MIN_PLAYERS) {
    return {
      headline: "Get a second player in.",
      detail: "A week needs at least " + TABLE_MIN_PLAYERS + " players. Commish " + ARROWED + " Invite makes one code for the whole league - everyone who redeems it joins with a team of their own, and Commish " + ARROWED + " Players is where you put them in.",
      tab: "comm",
    };
  }
  /* The week is not his to move since 2026-12-11 (OQ-41, steps #8a and #8b): the clock
   * deals, processes, pulls the stats and finalizes, and a site admin presses any step a
   * league is missing. So every line here says what happens next and who does it - never
   * a button. */
  const admin = "A Week to Week admin";
  if (phase === "pre-deal") {
    return clockWillDeal(state)
      ? {
          headline: NAME + " is dealt for you at " + advanceDeadlineWords(state) + ".",
          detail: "Nothing to press - the clock deals it to everyone who is in then, refreshing the player pool first.",
          tab: "comm",
        }
      : {
          headline: NAME + " is dealt for you.",
          detail: admin + " deals this league's first week. Invite everyone first - Commish " + ARROWED + " Invite.",
          tab: "comm",
        };
  }
  if (phase === "dealt" && !state.rosterLocked) {
    return autoProcessSchemes(state)
      ? {
          headline: "Schemes process themselves at " + schemeDeadlineWords(state) + ".",
          detail: "Players are setting lineups and picking schemes. Anyone who has not submitted by then gets No Action for the week.",
          tab: "comm",
        }
      : {
          headline: "Players are picking schemes.",
          detail: admin + " processes them, resolving every block, steal and redraw at once.",
          tab: "comm",
        };
  }
  if (phase === "finalized") {
    return { headline: "This week is finished.", detail: "The next one is on its way.", tab: "comm" };
  }
  /* Rosters locked: schemes have run, and the stats are coming in. */
  return autoAdvanceWeek(state)
    ? {
        headline: "The week finalizes itself on " + advanceDeadlineWords(state) + ".",
        detail: "The stats feed fills every starter's line every three hours. Once every game of the NFL week is final, the clock scores the week, records who won and deals the next one.",
        tab: "comm",
      }
    : {
        headline: "The stats come in from the feed.",
        detail: "Every starter's line fills itself every three hours. " + admin + " finalizes the week.",
        tab: "comm",
      };
}

function playerStep(state, team) {
  const phase = state.currentPeriod.phase;
  const hand = periodName(state);
  const seat = team ? seatOf(state, team.id) : SEAT.SEATED;
  const inHand = !!team && periodTeamIds(state).includes(team.id);

  if (seat === SEAT.LEFT && !inHand) {
    return {
      headline: "You have left this league.",
      detail: "Your team and your wins are kept. Rejoin from My Team any time.",
      tab: "myteam",
    };
  }
  if (phase === "pre-deal" && !inHand) {
    return seat === SEAT.SITTING_OUT
      ? {
          headline: "You are sitting out " + hand + ".",
          detail: "Your spot is saved. Tap I'm Back on My Team before it is dealt and you play it.",
          tab: "myteam",
        }
      : {
          headline: "You're in as soon as a week has room.",
          detail: "Nothing to do until then.",
          tab: "myteam",
        };
  }
  if (phase === "pre-deal") {
    return {
          headline: "Nothing to do yet.",
          detail:
            (clockWillDeal(state)
              ? hand + " is dealt automatically on " + advanceDeadlineWords(state) + "."
              : hand + " is dealt for your league by a Week to Week admin.") +
            " You will get 12 players - 6 starters and 6 bench - and then you set your lineup and pick a scheme.",
          tab: null,
        };
  }
  if (!inHand) {
    return {
      headline: "You are not in " + hand + ".",
      detail: seat === SEAT.SEATED
        ? "It was dealt before you got in. You are in next week."
        : seat === SEAT.WAITING
          ? "It was dealt before there was room for you. You're in as soon as a week has room."
          : "You were sitting out when it was dealt. Your spot is saved - tap I'm Back on My Team to play the next one.",
      tab: "myteam",
    };
  }
  /* In the hand: the same steps a season's manager has, with the dealer in place of the
   * commissioner. */
  const step = managerStep(state, team);
  return {
    ...step,
    detail: step.detail,
  };
}

/* ------------------------------- a season ------------------------------- */

function commissionerStep(state) {
  const phase = state.currentPeriod.phase;
  const teams = state.teams.length;
  const NAME = periodName(state);

  /* Setup outranks the cycle. Since OQ-35 the commissioner's own team is there from the
   * start, so a league with only that one is still waiting on its invites. */
  const firstWeek = isSeasonOpening(state);
  if (teams === 0 || (teams === 1 && firstWeek)) {
    return {
      headline: "Invite your league.",
      detail: "Send one invite link - Commissioner " + ARROWED + " Invite. Everyone who opens it signs in, names their own team, and is in, up to 12 teams.",
      tab: "comm",
    };
  }
  /* The week is not his to move since 2026-12-11 (OQ-41, steps #8a and #8b): the clock
   * deals, processes, pulls the stats and finalizes, and a site admin presses any step a
   * league is missing. So every line here says what happens next and who does it - never
   * a button. */
  const admin = "A Week to Week admin";
  if (phase === "pre-deal") {
    return clockWillDeal(state)
      ? {
          headline: NAME + " is dealt for you at " + advanceDeadlineWords(state) + ".",
          detail: "Nothing to press - the clock deals it, refreshing the player pool first.",
          tab: "comm",
        }
      : {
          headline: NAME + " is dealt for you.",
          detail: admin + " deals this league's first week. Invite everyone first - Commissioner " + ARROWED + " Invite.",
          tab: "comm",
        };
  }
  if (phase === "dealt" && !state.rosterLocked) {
    return autoProcessSchemes(state)
      ? {
          headline: "Schemes process themselves at " + schemeDeadlineWords(state) + ".",
          detail: "Managers are setting lineups and picking schemes. Anyone who has not submitted by then gets No Action for the week.",
          tab: "comm",
        }
      : {
          headline: "Managers are picking schemes.",
          detail: admin + " processes them, resolving every block, steal and redraw at once.",
          tab: "comm",
        };
  }
  if (phase === "finalized") {
    return { headline: "This week is finished.", detail: "The next one is on its way.", tab: "comm" };
  }
  /* Rosters locked: schemes have run, and the stats are coming in. */
  return autoAdvanceWeek(state)
    ? {
        headline: "The week finalizes itself on " + advanceDeadlineWords(state) + ".",
        detail: "The stats feed fills every starter's line every three hours. Once every game of the NFL week is final, the clock scores the week, awards standings points and deals the next one.",
        tab: "comm",
      }
    : {
        headline: "The stats come in from the feed.",
        detail: "Every starter's line fills itself every three hours. " + admin + " finalizes the week.",
        tab: "comm",
      };
}

function managerStep(state, team) {
  const phase = state.currentPeriod.phase;
  const period = periodName(state);

  if (!team || !team.roster || phase === "pre-deal") {
    return {
      headline: "Nothing to do yet.",
      detail:
        (clockWillDeal(state)
          ? period + " is dealt automatically on " + advanceDeadlineWords(state) + "."
          : period + " is dealt for your league by a Week to Week admin.") +
        " You will get 12 players - 6 starters and 6 bench - and then you set your lineup and pick a scheme.",
      tab: null,
    };
  }

  if (state.rosterLocked) {
    return {
      headline: "Rosters are locked.",
      detail: isWeekly(state)
        ? "Scheme submission is closed for " + period + ". Your lineup closes at " + weeklyDeadline(state) + " - after that it is final, whatever the injury news says. Results land when the week is finalized."
        : "Scheme submission is closed for " + period + ". You can still swap any player whose real game has not started - once his game kicks off, or he is locked by hand, that slot is final. Results land when the week is finalized.",
      tab: "myteam",
    };
  }

  const scheme = state.schemes[team.id];
  if (!scheme) {
    return {
      headline: "Set your lineup and submit a scheme.",
      detail:
        "Your roster is in. Pick your 6 starters, then choose Block, Steal, Redraw or No Action. " +
        (autoProcessSchemes(state)
          ? "Schemes close at " + schemeDeadlineWords(state) + ", on the clock. Miss it and you get No Action for the week."
          : "Submit it now - schemes can process at any time this week."),
      tab: "myteam",
    };
  }

  return {
    headline: "You are in. " + schemeWord(scheme) + " is on file.",
    detail:
      (autoProcessSchemes(state)
        ? "You can change it right up until " + schemeDeadlineWords(state) + "."
        : "You can change it right up until schemes process " + period + ".") +
      (isWeekly(state)
        ? " Keep an eye on your lineup too - every lineup closes at " + weeklyDeadline(state) + "."
        : " Keep an eye on your lineup too - bench swaps stay open until each player's own game kicks off."),
    tab: "myteam",
  };
}

/**
 * The "Your move" box on a season manager's welcome card (Scott, 2026-11-14, Option B).
 *
 * Deliberately NOT nextStep's manager sentences: those name the commissioner as the one
 * who deals and processes, and those jobs are moving to the admins. These say what is
 * true of the week without saying who presses what, so they survive that move.
 *
 * Returns { headline, detail, tab } like nextStep.
 */
export function welcomeMove(state, team) {
  const over = seasonOverStep(state);
  if (over) return over;
  const phase = state.currentPeriod.phase;
  const period = periodName(state);

  if (!team || !team.roster || phase === "pre-deal") {
    return {
      headline: "Nothing to do yet.",
      detail: "Your 12-player roster lands when " + period + " is dealt - then you set your lineup and pick a scheme.",
      tab: null,
    };
  }

  if (state.rosterLocked || phase === "schemes-processed") {
    return {
      headline: "Schemes are closed for " + period + ".",
      detail: isWeekly(state)
        ? "Your lineup is still open until " + weeklyDeadline(state) + "."
        : "You can still swap in anyone whose game hasn't started.",
      tab: "myteam",
    };
  }

  const scheme = state.schemes[team.id];
  if (!scheme) {
    return {
      headline: "Your move: set your lineup and pick a scheme.",
      detail:
        "Your " + period + " roster is in. " +
        (autoProcessSchemes(state)
          ? "Schemes close " + schemeDeadlineWords(state) + "."
          : "Get your scheme in now - schemes can close any time."),
      tab: "myteam",
    };
  }

  return {
    headline: "You're set. Your " + schemeWord(scheme) + " is in.",
    detail: "You can change it until schemes close" + (autoProcessSchemes(state) ? ", " + schemeDeadlineWords(state) : "") + ".",
    tab: "myteam",
  };
}

/* "Week 3" / "Round 2", without dragging periodLabel's import graph in here. */
function periodName(state) {
  const p = state.currentPeriod;
  if (isTable(state) && p.type === "week") return "Week " + tableWeekNumber(state, p);
  return (p.type === "playoff" ? "Round " : "Week ") + p.number;
}

function schemeWord(scheme) {
  if (scheme.type === "block") return "Block";
  if (scheme.type === "steal") return "Steal";
  if (scheme.type === "redraw") return "Redraw";
  return "No Action";
}

/* ASCII-only source (CLAUDE.md, Conventions). The engine's CP() glyphs are for rendered
 * symbols; this is a plain arrow inside prose and stays a hyphen-caret. */
const ARROWED = "->";
