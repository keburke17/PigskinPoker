/* The week in progress.
 *
 * WHY THIS EXISTS (issues #29 and #30). Between the deal and the finalize - which is the
 * entire time a week is interesting - the app had nowhere that answered "how is the
 * league doing right now". League Home showed the last FINALIZED week's standings, My
 * Team showed a lineup with no points on it at all, Weekly Results said "No weeks
 * finalized yet", and the only running scoreboard in the app was the third sub-tab of
 * Rosters, underneath the commissioner's stat-entry controls. So the answer was: scroll
 * through six roster cards and add up thirty-six numbers in your head, on a phone.
 *
 * This is the screen every other fantasy app opens on: your team and its score first,
 * then what happened to everyone this week, then the league table. Rosters are a tab of
 * their own and your own lineup is My Team's job - this screen stopped repeating them on
 * 2026-09-08, which is what got the action onto the first screen (OQ-20).
 *
 * IT READS, IT DOES NOT FINALIZE. Every number here comes from projectCurrentPeriod,
 * which is the same three engine calls finalizeCurrentPeriod makes, in the same order -
 * so the mid-week scoreboard cannot disagree with the week it turns into. Nothing here
 * writes to `cumulative`; only the commissioner pressing Finalize does that, and the
 * commissioner-driven flow is unchanged.
 */

import { ICON, hostTitle, periodTitle, periodWord, projectCurrentPeriod, roundPoints, showingLive } from "../engine/index.js";
import { WeekActivityCard } from "./activity.jsx";
import { EmptyState, SchemeStatus, schemeStatus } from "./atoms.jsx";
import { myPlayoffStanding } from "./playoffs.jsx";


const ordinal = (n) => {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return n + "th";
  const suffix = { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
  return n + suffix;
};

/* The live league table that used to sit here (WeekScoreTable) is now the first page of
 * the one scoreboard on this screen - the current week is the last button on the
 * week-by-week card, drawn in exactly the same columns as a finished week (Scott,
 * 2026-10-17). See src/components/weekByWeek.jsx; its numbers still come from
 * projectCurrentPeriod, so nothing about how the week is scored or ranked moved. */

/** Your team, at the top, where a fantasy app puts it.
 *
 * NO LINEUP HERE, from 2026-09-08 (OQ-20). It used to end with your six starters and
 * their points, and that block was 464px of a 599px card - which pushed the week's
 * action, the thing this screen exists to surface, to 940px on an 812px phone. A
 * manager never saw it without scrolling; the commissioner, having no team card at all,
 * always did.
 *
 * It is pure duplication rather than a loss. Both halves arrived together in issue #29,
 * when My Team showed a lineup with no points on it at all - that is fixed, and My Team
 * now carries your starters WITH their points, your bench, and your swaps. Everyone
 * else's rosters and the free-agent pool are the Rosters tab. Scott's call, and his
 * reasoning: "you dont need to see your roster under that tab."
 *
 * What stays is the part that answers "how am I doing" in one glance: the score, the
 * rank, the gap to the leader, and your top scorer.
 */
function MyWeekCard({ state, team, rows, onGoTo }) {
  const row = rows.find((r) => r.teamId === team.id);
  if (!row) return null;
  const leader = rows[0];
  /* Rounded like every other total, or two decimal scores leave floating-point dust:
   * 50.1 behind 54.9 printed as "4.799999999999997 behind". Live numbers made it common. */
  const behind = leader ? roundPoints(leader.rawScore - row.rawScore) : 0;
  const best = row.bestThisPeriod;
  /* In a playoff round your place is in your own group: the bracket, or the consolation
   * group playing for final place (2026-12-14). */
  const po = myPlayoffStanding(state, team.id);
  return (
    <div className="pp-card pp-my-card">
      <div className="pp-score-hero">
        <div style={{ minWidth: 0 }}>
          <div className="pp-eyebrow">
            Your {periodWord(state)}
            {/* OQ-42: some of these points are live and unofficial - see src/engine/live.js. */}
            {showingLive(state) ? (
              <span className="pp-live-pill" style={{ marginLeft: 6 }} title="Includes live, unofficial numbers from games in progress. The official numbers replace them when the stats are final.">LIVE</span>
            ) : null}
            {/* Where the week strip's "Schemes open" went (Scott, 2026-12-16). */}
            {schemeStatus(state) ? <span style={{ marginLeft: 10 }}><SchemeStatus state={state} /></span> : null}
          </div>
          <h2 className="pp-h2" style={{ marginBottom: 2 }}>{team.name}</h2>
          <div className="pp-sub" style={{ marginBottom: 0 }}>
            {po
              ? po.inBracket
                ? ordinal(po.place) + " of " + po.of + " in the playoffs - " + (po.nextSize <= 1 ? "top score wins it all" : "top " + po.nextSize + " move on")
                : ordinal(po.place) + " of " + po.of + " in the consolation group"
              : <>{ordinal(row.rank)} of {rows.length}
                {behind > 0 ? " - " + behind + " behind " + leader.teamName : row.rank === 1 ? " - leading" : ""}</>}
          </div>
        </div>
        <div className="pp-score-big">{row.rawScore}</div>
      </div>
      <div className="pp-card-head" style={{ marginTop: 8, marginBottom: 0 }}>
        {best && best.points > 0 ? (
          <p className="pp-sub" style={{ margin: 0 }}>
            Top scorer: <strong style={{ color: "var(--text)" }}>{best.name}</strong> - {best.points} pt{best.points === 1 ? "" : "s"}
          </p>
        ) : <span />}
        {/* Says where the lineup went, for the manager who is used to finding it here. */}
        {onGoTo ? (
          <button type="button" className="pp-linkbtn" onClick={() => onGoTo("myteam")}>My lineup {ICON.caretRight}</button>
        ) : null}
      </div>
    </div>
  );
}

export function WeekScoreboard({ state, myTeam, onSeeAllActivity, onGoTo }) {
  const period = state.currentPeriod;
  const roundWord = periodWord(state);

  /* Pre-deal is a real state, not an absence of one, and it deserves a sentence that says
   * so. "No weeks finalized yet" was the old message here and it was answering a
   * different question. */
  if (period.phase === "pre-deal") {
    return (
      <div>
        <div className="pp-card">
          <EmptyState>
            {periodTitle(state)} has not been dealt yet. Scores appear here as soon as the
            {" " + hostTitle(state).toLowerCase()} deals the {roundWord}.
          </EmptyState>
        </div>
      </div>
    );
  }

  const { rows } = projectCurrentPeriod(state);
  if (rows.length === 0) {
    return (
      <div>
        <div className="pp-card">
          <EmptyState>No teams are playing this {roundWord}.</EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div>
      {myTeam ? <MyWeekCard state={state} team={myTeam} rows={rows} onGoTo={onGoTo} /> : null}
      {/* Week and score, then the action, then the scoreboard - Scott's arrangement, chosen on
        * 2026-09-08 out of four (OQ-20). Dropping the lineup from the card above is what
        * makes the order work on a phone: the action now starts around 480px of an 812px
        * screen rather than 940. The table sits below the fold, which is the accepted
        * cost - your own score and rank are in the card above, so the table answers "and
        * everyone else?", and that is worth a scroll. */}
      <WeekActivityCard state={state} myTeam={myTeam} onSeeAll={onSeeAllActivity} />
    </div>
  );
}
