/* Pigskin Poker UI - your own team.
 *
 * Extracted from LegacyProject/PigskinPokerCode.jsx lines 1419-1473. Changed twice since:
 * your score sits beside your team name and your starters carry their points, which this
 * screen showed nowhere at all before issue #29; and a bench row is LOCKED under the
 * league's lineup-lock policy as well as the commissioner's own lock, with the screen
 * ticking so that happens at kickoff rather than at the next reload.
 */

import { LINEUP_LOCK, isNflPlayoffs, lineupLockMode, teamPeriodScore } from "../engine/index.js";
import { SchemeStatus } from "./atoms.jsx";
import { LineupEditor } from "./lineup.jsx";
import { SchemeForm } from "./scheme.jsx";
import { KnockedOutCard, NextRoundCard, mySeasonState } from "./nflPlayoffs.jsx";
import { SeasonChampionCard } from "./championBanner.jsx";
import { YourSeasonCard } from "./playoffs.jsx";
import { SchemeBox, schemesOpenFor } from "./schemeTicket.jsx";

export function MyTeamTab({ state, team, onSwap, onMoveStarter, onSubmitScheme, onGoTo, onFinalStandings }) {
  /* Grab Bag - Playoffs (OQ-55): out is out, and between rounds there is nothing to set. */
  if (isNflPlayoffs(state)) {
    const s = mySeasonState(state, team);
    if (s && s.kind !== "in") return <><KnockedOutCard state={state} team={team} /><p className="pp-sub" style={{ marginTop: 8 }}>Your rosters from every round are on the Rosters tab.</p></>;
    if (state.currentPeriod.phase === "pre-deal") return <NextRoundCard state={state} team={team} />;
  }
  /* Once the champion is crowned the season is over and nothing more is dealt (Scott,
   * 2026-12-14), so there is no lineup to set and no scheme to pick - just your season. */
  if (state.playoffConfig && state.playoffConfig.completed) {
    return (
      <div>
        {state.playoffConfig.champion === team.id ? <SeasonChampionCard state={state} myTeam={team} /> : null}
        <YourSeasonCard state={state} myTeam={team} onFinalStandings={onFinalStandings} />
        <p className="pp-sub" style={{ marginTop: 8 }}>Your last lineup, and every week before it, is on the Rosters tab.</p>
      </div>
    );
  }
  const dealt = state.currentPeriod.phase !== "pre-deal";
  const schemeDisabled = !team.roster || state.rosterLocked;
  /* Both of these used to stop at the fact and leave the person to guess what it meant
   * (issue #26): "No roster dealt yet." never said a roster was coming or who deals it,
   * and the locked message never said that LINEUP swaps are a separate thing that stays
   * open. Nothing here changes when the form is disabled - only what it says.
   *
   * WHAT IT SAYS ABOUT SWAPS DEPENDS ON THE LEAGUE now. "You can still swap any player
   * whose game has not started" is true under `gametime` and simply wrong under
   * `weekly`, where the whole lineup closed at the week's first kickoff - and a manager
   * who believes the wrong one of those loses a week finding out. */
  const swapNote =
    lineupLockMode(state) === LINEUP_LOCK.WEEKLY
      ? " Lineup changes close at this week's first kickoff, so check the lineup above while you are here."
      : " You can still swap any player whose real game has not started.";
  const disabledReason = !team.roster
    ? "No roster dealt yet. Every team gets a fresh 12-player roster when the week is dealt - then you set your lineup and pick a scheme here."
    : state.rosterLocked
    ? "Rosters are locked for this " + (state.currentPeriod.type === "playoff" ? "round" : "week") + " - scheme submission is closed." + swapNote
    : null;

  /* While schemes are open the picker leads My Team INSIDE the ticket - "No scheme yet"
   * or what is locked in, with the form under it in one box (Scott, 2026-12-17: the
   * scheme is "essentially one of the only things to do in this game"). The roster comes
   * straight after. Any other time there is nothing to pick, so the lineup leads and the
   * closed form drops back to the bottom. */
  const schemesOpen = schemesOpenFor(state, team);
  const form = <SchemeForm state={state} team={team} onSubmit={(sc) => onSubmitScheme(team.id, sc)} disabled={schemeDisabled} disabledReason={disabledReason} />;
  const schemeCard = schemesOpen ? (
    <SchemeBox state={state} team={team}>{form}</SchemeBox>
  ) : (
    <div className="pp-card" id="pp-play-scheme">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <h3 className="pp-h3">Play Scheme</h3>
        <SchemeStatus state={state} />
      </div>
      {form}
    </div>
  );

  return (
    <div>
      {schemesOpen ? schemeCard : null}
      <div className="pp-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          {/* RENAMING MOVED to Settings in the header's initials menu (the gear beside
            * the team name until 2026-12-20) - colorSchemes.jsx - so it is one place. */}
          <h2 className="pp-h2" style={{ marginBottom: 0 }}>{team.name}</h2>
          {dealt && team.roster ? (
            <span className="pp-score-mid" title="Your score this period">{teamPeriodScore(state, team)}</span>
          ) : null}
        </div>
        {/* The scheme sentence that sat here is now the Ticket at the top of every tab
          * (schemeTicket.jsx). The one beside the Submit button stays - issue #27. */}
        <h3 className="pp-h3">Starting Lineup</h3>
        {/* The "tap a player's card" tip went 2026-12-19 (Scott) - it is in Rules ->
          * Using the app now. */}
        <LineupEditor state={state} team={team} onSwap={onSwap} onMoveStarter={onMoveStarter} showStats={dealt} />
      </div>

      {schemesOpen ? null : schemeCard}
    </div>
  );
}

/* ============================== All Rosters =============================== */

