/* The tab you live on all week.
 *
 * Issue #30: "Weekly Results" was the right screen and it only existed AFTER the
 * commissioner finalized. Through pre-deal, dealt and schemes-processed - the entire time
 * the week is actually being played - it said "No weeks finalized yet", so the tab that
 * answers "how is the league doing" was empty for six days out of seven.
 *
 * So it now carries the week in progress at the top and the finished weeks underneath,
 * which is one tab that answers the question all week and keeps every past week in the
 * same place it has always been. The finalized half below is unchanged.
 *
 * IT IS CALLED "WEEK" IN THE NAV, not "Scoreboard" (Scott, 2026-09-08, OQ-20). The name
 * stopped being true once the week's action moved onto it: a scoreboard is now roughly a
 * third of what the screen holds, alongside your own card and what every other team did.
 * Only the LABEL changed - the route key is still `results`, so no saved link breaks.
 *
 * TWO TABS UNDER YOUR WEEK (Scott, 2026-12-21, OQ-54). The scoreboard sat below every
 * team's moves, two phone screens down: "the exciting thing on thursday is seeing all the
 * league activity, but then i want to see the scoreboard". So the moves and the scoreboard
 * are a tab each, and weekView.js says which one the screen opens on.
 */

import { useState } from "react";
import { WeekActivityCard } from "./activity.jsx";
import { WeekByWeekScoreboard, scoreboardPages } from "./weekByWeek.jsx";
import { WeekTop } from "./scoreboard.jsx";
import { isNflPlayoffs } from "../engine/index.js";
import { PlayoffsChampionCard } from "./championBanner.jsx";
import { ChampionCard } from "./playoffs.jsx";
import { defaultWeekTab } from "./weekView.js";

/**
 * `view` / `onView` let App remember the tab and week you were on ({ tab, period }), so
 * coming back from a team's roster lands where you left. Without them (the admin console,
 * the previews) the screen remembers for itself. `onOpenTeam(teamId, period, from)` opens
 * a team's roster; `period` is null for the week being played, `from` is the view to
 * come back to.
 */
export function ScoreboardTab({ state, myTeam, onSeeAllActivity, onGoTo, onFinalStandings, view, onView, onOpenTeam }) {
  /* Read once, when the screen opens: a kickoff passing while you are reading the
   * activity must not pull the page out from under you. */
  const [opensOn] = useState(() => defaultWeekTab(state));
  const [own, setOwn] = useState(null);
  const current = (onView ? view : own) || {};
  const setView = onView || setOwn;
  const tab = current.tab || opensOn;
  const period = current.period || null;

  /* AFTER THE LAST PLAYOFF ROUND the week in progress is replaced by the champion - the
   * trophy, the podium and your own season - until the league starts next season (Scott,
   * 2026-12-14). Every finished week stays underneath. */
  const over = !!(state.playoffConfig && state.playoffConfig.completed);
  /* Before a league's first deal there is nothing to put on either tab. */
  const empty = scoreboardPages(state).length === 0;
  /* The third part says where to come back to. */
  const openTeam = onOpenTeam ? (teamId, p) => onOpenTeam(teamId, p, { tab, period }) : null;
  const pick = (key, label) => (
    <button type="button" role="tab" aria-selected={tab === key} className={tab === key ? "active" : ""} onClick={() => setView({ tab: key, period })}>{label}</button>
  );
  return (
    <div>
      {over
        ? isNflPlayoffs(state) ? <PlayoffsChampionCard state={state} myTeam={myTeam} /> : <ChampionCard state={state} myTeam={myTeam} onFinalStandings={onFinalStandings} />
        : <WeekTop state={state} myTeam={myTeam} onGoTo={onGoTo} />}
      {empty ? null : (
        <>
          <div className="pp-weektabs" role="tablist" aria-label="This week">
            {pick("score", "Scoreboard")}
            {pick("activity", "Activity")}
          </div>
          {tab === "activity"
            ? <WeekActivityCard state={state} myTeam={myTeam} onSeeAll={onSeeAllActivity} onOpenTeam={openTeam ? (id) => openTeam(id, null) : null} />
            : <WeekByWeekScoreboard state={state} myTeam={myTeam} picked={period} onPick={(p) => setView({ tab: "score", period: p })} onOpenTeam={openTeam} />}
        </>
      )}
    </div>
  );
}
