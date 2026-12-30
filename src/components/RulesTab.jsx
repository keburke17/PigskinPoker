/* Pigskin Poker UI - the Rules tab.
 *
 * Originally extracted verbatim from LegacyProject/PigskinPokerCode.jsx lines 1716-1815,
 * then grown card by card (2026-08-28 to 2026-10-26) every time a rule moved, until it was
 * eight cards long, repeated itself, and spent a card on how the player pool is refreshed.
 *
 * REBUILT 2026-10-27, Scott's design (mockup round "C - Quick version"): the whole game in
 * a few numbered lines, then five sections that open on a tap - Scoring, Schemes, Roster,
 * Standings & tiebreakers, Playoffs. It is written for someone PLAYING the league, so it
 * says what this league does and leaves out what only the commissioner or the admins need
 * (the pool refresh, the coach list, how ties inside a week are scored). docs/RULES.md is
 * still the long form.
 *
 * THE HELP TAB IS GONE (Scott, 2026-11-14). It had grown to seven cards, most of them
 * restating these rules or describing machinery a player never needs. What a player does
 * need - where to do things on the site - is the last section here, "Using the app".
 *
 * Every number and time is read from this league's settings - scoring rates, the clock,
 * the lock rule, the team count, the playoff config - so two leagues read differently.
 * A table (issue #75) has no standings ladder and no playoffs, and says so. */

import { useState } from "react";
import {
  ARROW,
  DEFAULT_SCORING,
  LINEUP_LOCK,
  advanceDeadlineWords,
  autoAdvanceWeek,
  autoProcessSchemes,
  currentStandingsPointsArray,
  firstKickoff,
  formatKickoff,
  isNflPlayoffs,
  isTable,
  kickoffsFor,
  lineupLockMode,
  placeWord,
  playoffLadder,
  playoffWeekSpan,
  standardSchemeDeadlineWords as schemeDeadlineWords,
} from "../engine/index.js";
import { playoffRules } from "./nflPlayoffs.jsx";

/**
 * Who finishes where, by how far they got - the table in Rules -> Playoffs (Scott's
 * mockup, 2026-12-14). Read from the league's own ladder, team count and start week.
 */
export function playoffPlacesTable(state) {
  const ladder = playoffLadder(state);
  const teamCount = (state.teams || []).length;
  const rounds = Math.max(1, ladder.length - 1);
  const span = playoffWeekSpan(state.playoffConfig && state.playoffConfig.startNflWeek, ladder);
  const wk = (n) => (span ? "Week " + (span.firstWeek + n - 1) : "Round " + n);
  const weeks = (a, b) => (a === b ? wk(a) : span ? "Weeks " + (span.firstWeek + a - 1) + " - " + (span.firstWeek + b - 1) : "Rounds " + a + " - " + b);
  const range = (a, b) => (a === b ? placeWord(a) : b === a + 1 ? placeWord(a) + ", " + placeWord(b) : placeWord(a) + " - " + placeWord(b));
  const size = (n) => Math.min(ladder[n - 1] || 1, teamCount || ladder[n - 1] || 1);
  const rows = [{ places: range(1, size(rounds)), who: rounds === 1 ? "The playoff week" : "The championship week" }];
  for (let k = rounds - 1; k >= 1; k--) {
    if (size(k) > size(k + 1)) rows.push({ places: range(size(k + 1) + 1, size(k)), who: "Out in Round " + k + " - " + weeks(k + 1, rounds) + " points" });
  }
  if (teamCount > size(1)) rows.push({ places: range(size(1) + 1, teamCount), who: "Missed the cut - " + weeks(1, rounds) + " points" });
  return rows;
}

/* Usage tracking (2026-12-19): the line that tells players screen time is counted, for
 * the admins' Usage tab (server/usage.js, src/hooks/useScreenTime.js). Keep it true to
 * what the hook sends - which screen, which league, when, how long - and nothing more. */
export function UsageNote() {
  return (
    <p className="pp-sub" style={{ margin: "14px 4px 0" }}>
      <strong>About the app:</strong> to see which screens get used, the app counts roughly how long
      each screen is open and when. It never records what you type, pick or tap. Only the people who
      run the site see it - never your league.
    </p>
  );
}

export function RuleCard({ title, children }) {
  return (
    <div className="pp-card pp-card-tight" style={{ marginBottom: 10 }}>
      <h3 className="pp-h3">{title}</h3>
      <ul className="pp-rule-list">{children}</ul>
    </div>
  );
}

const TIEBREAKERS = ["standings points", "week wins", "coach wins", "total TDs", "total yards", "best single-player week"];

export function RulesTab({ state, role, initialOpen }) {
  /* Merged over the defaults so a league whose config predates the 2026-08-28 split
   * still reads out real numbers rather than blanks - the same fallback the engine
   * uses when it scores. */
  const cfg = Object.assign({}, DEFAULT_SCORING, state.scoringConfig);
  const table = isTable(state);
  const word = "week";
  const teamCount = state.teams.length || 0;
  const ladder = currentStandingsPointsArray(state, teamCount || 1);
  const pc = state.playoffConfig || {};
  const weekly = lineupLockMode(state) === LINEUP_LOCK.WEEKLY;
  const first = firstKickoff(kickoffsFor(state));
  const schemeClock = autoProcessSchemes(state);
  const dealClock = autoAdvanceWeek(state);
  const [open, setOpen] = useState(initialOpen || "scoring");

  const yardsSummary = cfg.rushYardsPerPoint === cfg.recYardsPerPoint
    ? cfg.passYardsPerPoint + " pass yds / " + cfg.rushYardsPerPoint + " rush-rec yds a point"
    : cfg.passYardsPerPoint + " pass / " + cfg.rushYardsPerPoint + " rush / " + cfg.recYardsPerPoint + " rec yds a point";

  let playoffSummary = null;
  let playoffLine = null;
  if (!table) {
    const span = playoffWeekSpan(pc.startNflWeek, playoffLadder(state));
    const weeks = span ? (span.firstWeek === span.lastWeek ? "Week " + span.firstWeek : "Weeks " + span.firstWeek + " - " + span.lastWeek) : "";
    if (pc.completed) {
      playoffSummary = "Over - the champion is crowned";
      playoffLine = <>The playoffs are over. Everyone finished in groups by how far they got.</>;
    } else if (pc.started) {
      playoffSummary = pc.bracketSize + " teams" + (weeks ? ", " + weeks : "") + " - underway";
      playoffLine = <>The playoffs are on: the top <strong>fantasy scores</strong> move on, {playoffLadder(state).slice(0, -1).join(" " + ARROW + " ")} {ARROW} champion. Everyone else plays for final place.</>;
    } else if (pc.startNflWeek != null) {
      playoffSummary = pc.bracketSize + " teams" + (weeks ? ", " + weeks : "");
      playoffLine = <>Top <strong>{pc.bracketSize}</strong> make the playoffs in <strong>NFL Week {pc.startNflWeek}</strong>. Everyone keeps playing - the rest for final place.</>;
    } else {
      playoffSummary = "No start week set yet";
      playoffLine = <>Playoffs: your commissioner has not set a start week yet.</>;
    }
  }

  let quick = [
    dealClock
      ? <>Every <strong>{advanceDeadlineWords(state)}</strong> you&apos;re dealt a new <strong>random</strong> 12-man roster.</>
      : <>Every {word} you&apos;re dealt a new <strong>random</strong> 12-man roster.</>,
    schemeClock
      ? <>Pick one scheme - Block, Steal or Redraw. Schemes process <strong>{schemeDeadlineWords(state)}</strong>.</>
      : <>Pick one scheme - Block, Steal or Redraw. Schemes process once a {word}, before the games.</>,
    <>To Steal or Redraw, you <strong>drop a player at the same position</strong> you&apos;re going after. Drop a WR, get a WR.</>,
    <>Who you steal is <strong>random</strong> - from anyone on their roster, bench included. Who you redraw is <strong>random</strong>. Blocks go first, then every steal and redraw runs in a <strong>random order</strong>.</>,
    weekly
      ? <>Set your 6 starters. Every lineup locks at <strong>the {word}&apos;s first kickoff</strong>.</>
      : <>Set your 6 starters. Each locks at <strong>his own kickoff</strong>.</>,
    table
      ? <>Top score <strong>wins the week</strong>. The Leaderboard keeps a tally of weeks won.</>
      : <>Win the week for <strong>{ladder[0]} standings point{ladder[0] === 1 ? "" : "s"}</strong>; last place gets {ladder[ladder.length - 1]}.</>,
    playoffLine,
  ].filter(Boolean);

  let sections = [
    {
      id: "scoring",
      title: "Scoring",
      summary: yardsSummary,
      body: [
        "Passing: 1 pt per " + cfg.passYardsPerPoint + " yards, " + cfg.pointsPerPassTD + " per TD",
        "Rushing: 1 pt per " + cfg.rushYardsPerPoint + " yards, " + cfg.pointsPerRushTD + " per TD",
        "Receiving: 1 pt per " + cfg.recYardsPerPoint + " yards, " + cfg.pointsPerRecTD + " per TD",
        "Head coach: Win " + cfg.coachWin + ", Tie " + cfg.coachTie + ", Loss " + cfg.coachLoss + " - his NFL team's result",
        "Partial yards count (58 yds at 1 per 10 = 5.8). Bench never scores.",
        "Return yards, two-point conversions and fumble-recovery TDs score nothing.",
      ],
    },
    {
      id: "schemes",
      title: "Schemes",
      summary: "Block, Steal or Redraw - " + (schemeClock ? "process " + schemeDeadlineWords(state) : "one a " + word),
      body: [
        <><strong>Block</strong> - protect one player on your roster from steals - bench included.</>,
        <><strong>Steal</strong> - drop a player, take a random unblocked player at that same position from another team&apos;s roster. Bench players can be stolen too.</>,
        <><strong>Redraw</strong> - drop a player, get a random free agent at that same position.</>,
        "You always drop the position you're going after - drop an RB, get an RB.",
        "Blocks run first. Then every steal and redraw runs in a random order, so picking early gets you nothing.",
        /* OQ-43, Scott 2026-12-09: "Everyone gets what they select." */
        <><strong>Every steal and redraw gets played.</strong> A player another team is dropping in its own Steal or Redraw can&apos;t be stolen, and a player can only be stolen off the team he was dealt to - once he&apos;s moved this week, he stays put. Nobody is stolen twice.</>,
        "Coaches can't be schemed. Nobody sees your pick.",
        schemeClock ? "Nothing in by " + schemeDeadlineWords(state) + " means No Action." : null,
      ],
    },
    {
      id: "roster",
      title: "Roster",
      summary: "6 starters, 6 bench - max 2 QB, TE, HC",
      body: [
        "Starters: HC, QB, WR, RB, TE, FLEX",
        "Bench: one more of each, plus one more WR or RB",
        <>Max <strong>2 QBs, 2 TEs and 2 coaches</strong> per roster.</>,
        <>FLEX is always dealt a WR or RB, but you can <strong>start a TE there</strong> - so you can play both your TEs.</>,
        "Players on a bye or IR aren't dealt, and neither is anyone tagged OUT or DOUBT - see Injuries & the deal.",
        "Tap a player's card to move him - to the bench, or to any starting spot he fits.",
        weekly
          ? "Every lineup locks at the " + word + "'s first kickoff" + (first ? " - " + formatKickoff(first) + "." : ".")
          : "Each player locks when his own game kicks off.",
      ],
    },
    /* OQ-53 (Scott, 2026-12-20): say plainly that the deal goes on what was known at the
     * moment it ran - "the deal dealt the way it did based off the information it had at
     * the time of the deal". */
    {
      id: "injuries",
      title: "Injuries & the deal",
      summary: "Dealt on the injury tags at the time of the deal",
      body: [
        <>Every player wears one injury tag - <strong>QUES</strong>, <strong>DOUBT</strong> or <strong>OUT</strong> - his latest, from the NFL&apos;s injury report or the injury news, whichever came last.</>,
        <><strong>OUT or DOUBT when rosters are dealt:</strong> he isn&apos;t dealt, and can&apos;t be stolen or redrawn. He&apos;s listed under Free Agents - OUT.</>,
        <><strong>QUES or no tag when rosters are dealt:</strong> he&apos;s in the deal like anyone else.</>,
        <><strong>The deal goes on what&apos;s known when it runs.</strong> A player who was Questionable at the deal and is ruled out later stays on the roster he was dealt to - use a Steal or Redraw to move him. A player left out who is cleared later stays out for the {word}.</>,
        "Steals and redraws use the tags as they stand when schemes are processed.",
        "Injury reports and news can be late or wrong, and a player hurt in Sunday's or Monday's game may not be tagged yet. Tap a player's name to see his tag, his practice days and the latest news.",
        "If holding injured players out would leave too few at a position to fill every roster, some of them are dealt so every team gets a full hand.",
      ],
    },
    table
      ? {
          id: "standings",
          title: "Winning a week",
          summary: "Top score takes it",
          body: [
            "The top score wins the week.",
            "The Leaderboard keeps a tally of weeks won - no standings points, no playoffs.",
          ],
        }
      : {
          id: "standings",
          title: "Standings & tiebreakers",
          summary: ladder[0] + " for a win, down to " + ladder[ladder.length - 1],
          body: [
            "Weekly finish pays " + ladder.join(", ") + ". Ties share the higher number.",
            "Your season is the sum of those points.",
            "Tiebreakers: " + TIEBREAKERS.join(", ") + ".",
          ],
        },
    /* OQ-45, Scott 2026-12-11 to 2026-12-13: written out here "so people know right there
     * the rule". */
    {
      id: "corrections",
      title: "Stat corrections",
      summary: "They count until Thursday 3am",
      body: [
        "The NFL fixes stats for a few days after the games - a yard here, a touchdown moved to another player there. We keep checking.",
        <>Each {word} is scored Tuesday morning. A correction counts if it comes in <strong>before Thursday 3am</strong>.</>,
        <>It re-scores that {word}. <strong>Scores, places{table ? "" : ", standings points"} and the {word} win can all change.</strong></>,
        <>Every correction is posted in the <strong>Activity</strong> log, and listed by {word} under <strong>League - Stat Corrections</strong>: the player, the stat, the points, and who moved. Bench players and free agents are corrected too - they just don&apos;t change anyone&apos;s score.</>,
        <>After Thursday 3am the {word} is <strong>final for good</strong>. A correction the NFL makes later doesn&apos;t count.</>,
      ],
    },
    table
      ? null
      : {
          id: "playoffs",
          title: "Playoffs",
          summary: playoffSummary,
          /* REWRITTEN 2026-12-14 for the consolation group (Scott's mockup, OQ-46). */
          body: [
            pc.startNflWeek == null && !pc.started
              ? "Your commissioner sets the playoff start week; until then there are no playoffs."
              : null,
            <><strong>Who gets in.</strong> The top {pc.bracketSize} in the regular-season standings make the playoffs{pc.startNflWeek != null ? ", starting NFL Week " + pc.startNflWeek : ""}. Standings points decide who gets in.</>,
            <><strong>Who moves on.</strong> Each week the playoff teams with the highest <strong>fantasy scores</strong> move on: {playoffLadder(state).slice(0, -1).join(" " + ARROW + " ")} {ARROW} Champion. Every week stands alone; nothing carries over. A dead-level score goes to the team that finished higher in the regular season.</>,
            <><strong>Everyone plays every week.</strong> All {teamCount} teams are dealt a roster and play a scheme every playoff week. Missed the cut, or knocked out? You&apos;re in the consolation group, playing for your final place.</>,
            <><strong>Steals.</strong> A playoff team can steal from anyone. A consolation team can only steal from another consolation team. Blocks and redraws work the same for everyone.</>,
            <><strong>Final standings.</strong> Teams finish in groups by how far they got, and a group never passes the one above it. Inside a group, the most fantasy points from the week you joined the consolation group wins.</>,
            <table key="places" className="pp-po-places">
              <thead><tr><th>Places</th><th>Who</th></tr></thead>
              <tbody>
                {playoffPlacesTable(state).map((r) => (
                  <tr key={r.places}><td>{r.places}</td><td>{r.who}</td></tr>
                ))}
              </tbody>
            </table>,
            <><strong>Ties.</strong> The score from the week the team went out, then where it finished in the regular season.</>,
            <><strong>Stat corrections.</strong> Each round is scored Tuesday. A correction before Thursday 3am can change who moved on - teams just switch groups, nobody is re-dealt. The champion is official at Thursday 3am after the last round.</>,
          ],
        },
    {
      id: "app",
      title: "Using the app",
      summary: "Where to do things",
      body: [
        <><strong>My Team</strong> is where you play: pick your scheme at the top while schemes are open, and tap a player&apos;s card to see everyone he can swap with, then tap one to make the move. Tap his card again to close the list.</>,
        /* Weekly only (Scott, 2026-12-17): the buttons sit at the bottom of My Team. */
        ...(table ? [<><strong>Can&apos;t play a week?</strong> Sit out from the bottom of My Team. Your spot is saved.</>] : []),
        schemeClock
          ? "Change your scheme as often as you like until " + schemeDeadlineWords(state) + "."
          : "Change your scheme as often as you like until schemes process.",
        table
          ? <><strong>Week</strong> is the live scoreboard. <strong>League</strong> has the Leaderboard and the activity log - every block, steal and redraw.</>
          : <><strong>Week</strong> is the live scoreboard - the standings column is a projection until the week is scored. <strong>League</strong> has the standings, the bracket, the activity log - every block, steal and redraw - and every stat correction.</>,
        <><strong>Rosters</strong> shows every team&apos;s players and the free agents.</>,
        /* The gear beside the team name went with the header rebuild (OQ-50, 2026-12-20):
         * Settings lives in the initials menu now. */
        <>To rename your team or pick your own colors, tap <strong>your initials</strong> at the top right, then <strong>Settings</strong>. Only you see your colors.</>,
        /* OQ-49: the Chat tab, in every game. Trash talk is three a day. */
        <><strong>Chat</strong> is the league&apos;s group chat. Tap the yellow flag beside the text bar for <strong>trash talk</strong> - three a day.</>,
        /* No commissioner locks a player since 2026-12-11 (#8b), so "or your commissioner
         * froze him" went. */
        "A LOCKED pill means that player's game has started - he stays where he is for the rest of the " + word + ".",
        /* The commissioner's "a finalized week can't be corrected" line went with OQ-45:
         * no commissioner finalizes any more, and a scored week now IS corrected, until
         * Thursday 3am. */
      ],
    },
  ].filter(Boolean);

  if (isNflPlayoffs(state)) {
    const part = (id) => sections.find((s) => s.id === id);
    const app = part("app");
    ({ quick, sections } = playoffRules(state, {
      scoring: part("scoring"),
      usingApp: { ...app, body: app.body.map((line, i) => (i === 2
        ? <><strong>Week</strong> is the live scoreboard. <strong>League</strong> has the standings, the activity log - every block and steal - and every stat correction.</>
        : line)) },
    }));
  }

  return (
    <div>
      <div className="pp-rules-head">
        <h2 className="pp-h2" style={{ marginBottom: 2 }}>The game in 60 seconds</h2>
        {state.leagueName ? <div className="pp-sub">{state.leagueName}</div> : null}
      </div>

      <div className="pp-card pp-card-tight">
        <ol className="pp-rules-quick">
          {quick.map((line, i) => (
            <li key={i}>
              <span className="pp-rules-num">{i + 1}</span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="pp-eyebrow pp-rules-eyebrow">The details - tap to open</div>

      {sections.map((s) => {
        const isOpen = open === s.id;
        return (
          <div key={s.id} className="pp-card pp-rules-section">
            <button
              type="button"
              className="pp-rules-toggle"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : s.id)}
            >
              <span>
                <span className="pp-rules-title">{s.title}</span>
                <span className="pp-rules-summary">{s.summary}</span>
              </span>
              <span className="pp-rules-mark" aria-hidden="true">{isOpen ? "-" : "+"}</span>
            </button>
            {isOpen ? (
              <ul className="pp-rules-body">
                {s.body.filter(Boolean).map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            ) : null}
          </div>
        );
      })}

      <UsageNote />
    </div>
  );
}
