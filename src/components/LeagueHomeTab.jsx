/* Pigskin Poker UI - extracted from
 * LegacyProject/PigskinPokerCode.jsx lines 1246-1272.
 *
 * Extracted verbatim, with only module boundaries added. Since then it takes two props
 * it did not have (2026-09-08, OQ-20): `initialSub`, so the week screen's "All weeks"
 * link can open the Activity panel directly, and `myTeam`, which that panel uses only to
 * tint the rows naming your team. The three sub-tabs and what they show are unchanged.
 */

import { useState } from "react";
import { emptyCumulative, isNflPlayoffs, isTable, periodTitle, rankTeamsWithTiebreak, seasonStandingsRows } from "../engine/index.js";
import { ActivityPanel, StandingsTable } from "./standings.jsx";
import { FinalStandingsPanel, PlayoffsPanel } from "./playoffs.jsx";
import { StatCorrectionsPanel } from "./statCorrections.jsx";
import { AdvancedStatsPanel } from "./advancedStats.jsx";
import { PlayoffsTablePanel } from "./nflPlayoffs.jsx";
import { TableRecordPanel } from "./table.jsx";

/* `initialSub` lets the week card's "All weeks" link land on the activity log rather
 * than on the standings (OQ-20). Read once, at mount, which is all it needs to be:
 * App keys this component on the same value, so arriving again re-mounts it. */
export function LeagueHomeTab({ state, myTeam, initialSub, onRules, onStatsView }) {
  /* ONCE THE PLAYOFFS BEGIN, League opens on them (Scott, 2026-12-14): Playoffs ahead of
   * Regular Season, and once the champion is crowned the Final Standings ahead of both,
   * until the league starts next season. */
  const po = (!isTable(state) && state.playoffConfig) || {};
  const [sub, setSub] = useState(initialSub || (po.completed ? "final" : po.started ? "playoffs" : "regular"));
  /* A table has no season standings and no playoffs (issue #75): its record is hands won
   * and lost, in the place standings would be. "regular" stays the key so the week
   * screen's links land in the same place for both. */
  const nfl = isNflPlayoffs(state);
  if (isTable(state) || nfl) {
    return (
      <div>
        <div className="pp-subnav">
          <button className={"pp-subnav-btn" + (sub !== "activity" && sub !== "corrections" ? " active" : "")} onClick={() => setSub("regular")}>{nfl ? "Standings" : "Leaderboard"}</button>
          <button className={"pp-subnav-btn" + (sub === "activity" ? " active" : "")} onClick={() => setSub("activity")}>Activity</button>
          <button className={"pp-subnav-btn" + (sub === "corrections" ? " active" : "")} onClick={() => setSub("corrections")}>Stat Corrections</button>
        </div>
        <div className="pp-card">
          {sub === "activity"
            ? <ActivityPanel state={state} myTeam={myTeam} onSeeCorrections={() => setSub("corrections")} />
            : sub === "corrections"
              ? <StatCorrectionsPanel state={state} />
              : nfl ? <PlayoffsTablePanel state={state} myTeam={myTeam} /> : <TableRecordPanel state={state} myTeam={myTeam} />}
        </div>
      </div>
    );
  }
  const standings = seasonStandingsRows(state);
  const ranked = rankTeamsWithTiebreak(standings.map((r) => ({ teamId: r.teamId, rawScore: r.rawScore, tb: r.tb })))
    .map((r) => Object.assign({}, r, { teamName: (state.teams.find(t => t.id === r.teamId) || {}).name, cum: (state.teams.find(t => t.id === r.teamId) || {}).cumulative || emptyCumulative() }));

  return (
    <div>
      <div className="pp-subnav">
        {po.completed ? <button className={"pp-subnav-btn" + (sub === "final" ? " active" : "")} onClick={() => setSub("final")}>Final Standings</button> : null}
        {po.started ? <button className={"pp-subnav-btn" + (sub === "playoffs" ? " active" : "")} onClick={() => setSub("playoffs")}>Playoffs</button> : null}
        <button className={"pp-subnav-btn" + (sub === "regular" ? " active" : "")} onClick={() => setSub("regular")}>Regular Season</button>
        {po.started ? null : <button className={"pp-subnav-btn" + (sub === "playoffs" ? " active" : "")} onClick={() => setSub("playoffs")}>Playoffs</button>}
        <button className={"pp-subnav-btn" + (sub === "activity" ? " active" : "")} onClick={() => setSub("activity")}>Activity</button>
        {/* OQ-45: next to Activity, which links here from every stat correction. */}
        <button className={"pp-subnav-btn" + (sub === "corrections" ? " active" : "")} onClick={() => setSub("corrections")}>Stat Corrections</button>
        {/* Scott, 2026-12-21: fun numbers to browse, beside Stat Corrections. Display only. */}
        <button className={"pp-subnav-btn" + (sub === "advanced" ? " active" : "")} onClick={() => setSub("advanced")}>Advanced Stats</button>
      </div>
      <div className="pp-card">
        {sub === "final" || sub === "playoffs" || sub === "advanced" ? null : <div className="pp-eyebrow" style={{ marginBottom: 8 }}>{periodTitle(state)} - {state.currentPeriod.phase.replace("-", " ")}</div>}
        {sub === "regular" && (state.playoffConfig.started
          ? <><p className="pp-sub" style={{ marginBottom: 10 }}>Regular-season standings are frozen - playoffs are underway.</p><StandingsTable rows={ranked} teams={state.teams} /></>
          : <StandingsTable rows={ranked} teams={state.teams} />)}
        {sub === "playoffs" && <PlayoffsPanel state={state} myTeam={myTeam} onRules={onRules} />}
        {sub === "final" && <FinalStandingsPanel state={state} myTeam={myTeam} />}
        {sub === "activity" && <ActivityPanel state={state} myTeam={myTeam} onSeeCorrections={() => setSub("corrections")} />}
        {sub === "corrections" && <StatCorrectionsPanel state={state} />}
        {sub === "advanced" && <AdvancedStatsPanel state={state} myTeam={myTeam} onView={onStatsView} />}
      </div>
    </div>
  );
}

/* ================================ My Team ================================ */

