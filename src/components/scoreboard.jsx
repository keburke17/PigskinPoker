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
 * then two tabs, the league table and what happened to everyone (ScoreboardTab.jsx). Rosters are a tab of
 * their own and your own lineup is My Team's job - this screen stopped repeating them on
 * 2026-09-08, which is what got the action onto the first screen (OQ-20).
 *
 * IT READS, IT DOES NOT FINALIZE. Every number here comes from projectCurrentPeriod,
 * which is the same three engine calls finalizeCurrentPeriod makes, in the same order -
 * so the mid-week scoreboard cannot disagree with the week it turns into. Nothing here
 * writes to `cumulative`; only the commissioner pressing Finalize does that, and the
 * commissioner-driven flow is unchanged.
 */

import { ICON, autoProcessSchemes, consolationGroups, cutWords, firstKickoff, formatKickoffDay, hostTitle, isChampionship, isNflPlayoffs, isTable, kickoffsFor, periodTitle, periodWord, placeRange, playoffRoundSize, projectCurrentPeriod, roundPoints, schemeDeadlineWords, showingLive, tableWeekNumber, teamsLeftAfter } from "../engine/index.js";
import { EmptyState } from "./atoms.jsx";
import { myPlayoffStanding } from "./playoffs.jsx";
import { KnockedOutCard, NextRoundCard, mySeasonState, roundShort } from "./nflPlayoffs.jsx";
import { finishedPeriods, resultsFor } from "./weekByWeek.jsx";
import { weekMoves } from "./weekMoves.js";
import { movedPlayerPoints, weekKickedOff, yourMoves } from "./weekView.js";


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

/* Outside the bracket your place is among the teams you are playing: the ones that went
 * out when you did, never the whole consolation field (Scott, 2026-12-30). */
function consolationWords(state, round, teamId) {
  const group = consolationGroups(state, round).find((g) => g.teams.some((t) => t.teamId === teamId));
  if (!group) return "Playing for final place";
  return ordinal(group.teams.find((t) => t.teamId === teamId).place) + " - playing for " + placeRange(group);
}

/** How this team did in the last finished week, for the days before the new one is under
 *  way - or null when there is none. */
export function lastFinish(state, teamId) {
  const period = finishedPeriods(state.weeklyResults).pop();
  if (!period) return null;
  const rows = resultsFor(state.weeklyResults, period);
  const mine = rows.find((r) => r.teamId === teamId);
  if (!mine) return null;
  if (isNflPlayoffs(state)) return { label: roundShort(period.number), text: "You finished " + ordinal(mine.rank) + " of " + rows.length, score: mine.rawScore };
  if (period.type === "playoff") {
    const size = playoffRoundSize(state, period.number);
    return {
      label: "Rd " + period.number,
      text: mine.rank <= size
        ? "You finished " + ordinal(mine.rank) + " of " + size
        : consolationWords(state, period.number, teamId),
      score: mine.rawScore,
    };
  }
  return {
    label: "Wk " + (isTable(state) ? tableWeekNumber(state, period) : period.number),
    text: "You finished " + ordinal(mine.rank) + " of " + rows.length,
    score: mine.rawScore,
  };
}

/* The line under your team name: what is happening with your week right now. */
function weekLine(state, team, row, rows) {
  if (!weekKickedOff(state) && !rows.some((r) => r.rawScore > 0)) {
    if (state.currentPeriod.phase === "dealt") {
      return periodTitle(state) + " is dealt - " + (autoProcessSchemes(state) ? "schemes run " + schemeDeadlineWords(state) : "schemes are open");
    }
    const first = formatKickoffDay(firstKickoff(kickoffsFor(state)));
    return first ? "First kickoff " + first : "Schemes are in";
  }
  if (isNflPlayoffs(state)) {
    const left = teamsLeftAfter(state, state.currentPeriod.number, rows.length);
    const place = ordinal(row.rank) + " of " + rows.length + " - ";
    if (left === rows.length) return place + "nobody goes home, scores carry over";
    const total = row.carries ? row.total + " in all, " : "";
    return place + total + cutWords(row, { final: isChampionship(state) }) + (left === 1 ? "" : ", top " + left + " go through");
  }
  /* In a playoff round your place is in your own group: the bracket, or the teams you are
   * playing for final place. */
  const po = myPlayoffStanding(state, team.id);
  if (po) {
    if (!po.inBracket) return consolationWords(state, state.currentPeriod.number, team.id);
    return ordinal(po.place) + " of " + po.of + " - in the playoffs, " + (po.nextSize <= 1 ? "top score wins it all" : "top " + po.nextSize + " move on");
  }
  /* Rounded like every other total, or two decimal scores leave floating-point dust:
   * 50.1 behind 54.9 printed as "4.799999999999997 behind". Live numbers made it common. */
  const leader = rows[0];
  const behind = roundPoints(leader.rawScore - row.rawScore);
  const note = behind > 0 ? behind + " behind " + leader.teamName : row.rank === 1 ? "leading the league" : "";
  return ordinal(row.rank) + " of " + rows.length + (note ? " - " + note : "");
}

/** Your team, at the top, where a fantasy app puts it.
 *
 * SMALL ON PURPOSE (Scott, 2026-12-21, OQ-54): on a phone it was so tall that it pushed
 * everything else off the screen. Your name, your score, one line saying where you stand,
 * then what schemes did to you - who you took and who was taken, with what each is
 * scoring. Between a deal and schemes running there is nothing to say about the new week,
 * so that spot says how you finished the last one.
 *
 * NO LINEUP HERE, from 2026-09-08 (OQ-20): "you dont need to see your roster under that
 * tab." My lineup is one tap away, on My Team.
 */
function MyWeekCard({ state, team, rows, onGoTo }) {
  const row = rows.find((r) => r.teamId === team.id);
  if (!row) return null;
  const moves = yourMoves(weekMoves(state).teams.find((t) => t.teamId === team.id));
  const last = state.currentPeriod.phase === "dealt" ? lastFinish(state, team.id) : null;
  return (
    <div className="pp-card pp-my-card pp-myweek">
      <div className="pp-myweek-top">
        <span className="pp-myweek-tags">
          <span className="pp-eyebrow">Your {periodWord(state)}</span>
          {/* OQ-42: some of these points are live and unofficial - see src/engine/live.js. */}
          {showingLive(state) ? (
            <span className="pp-live-pill" title="Includes live, unofficial numbers from games in progress. The official numbers replace them when the stats are final.">LIVE</span>
          ) : null}
        </span>
        {onGoTo ? (
          <button type="button" className="pp-linkbtn" onClick={() => onGoTo("myteam")}>My lineup {ICON.caretRight}</button>
        ) : null}
      </div>
      <div className="pp-myweek-main">
        <div className="pp-myweek-who">
          <h2 className="pp-h2 pp-myweek-name">{team.name}</h2>
          <div className="pp-myweek-note">{weekLine(state, team, row, rows)}</div>
        </div>
        <div className="pp-score-big">{row.rawScore}</div>
      </div>
      {moves.length || last ? (
        <div className="pp-myweek-moves">
          {moves.map((m, i) => {
            const pts = m.position ? movedPlayerPoints(state, m.player, m.position) : null;
            return (
              <div key={i} className="pp-myweek-move">
                <span className={"pp-chip pp-chip-" + m.kind}>{m.label}</span>
                <span className="pp-myweek-what"><b>{m.player}</b> <small>{m.note}</small></span>
                {pts != null ? <span className="pp-myweek-pts">{Number(pts).toFixed(1)}</span> : null}
              </div>
            );
          })}
          {!moves.length && last ? (
            <div className="pp-myweek-move">
              <span className="pp-chip pp-chip-quiet">{last.label}</span>
              <span className="pp-myweek-what"><b>{last.text}</b></span>
              <span className="pp-myweek-pts">{last.score}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The top of the Week screen: your week, or a sentence when there is no week to show. */
export function WeekTop({ state, myTeam, onGoTo }) {
  const period = state.currentPeriod;
  const roundWord = periodWord(state);

  /* Pre-deal is a real state, not an absence of one, and it deserves a sentence that says
   * so. "No weeks finalized yet" was the old message here and it was answering a
   * different question. */
  if (isNflPlayoffs(state)) {
    const s = mySeasonState(state, myTeam);
    const out = s && s.kind !== "in" ? <KnockedOutCard state={state} team={myTeam} /> : null;
    if (period.phase === "pre-deal") return <>{out}<NextRoundCard state={state} team={myTeam} /></>;
    if (out) return out;
  }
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

  return myTeam ? <MyWeekCard state={state} team={myTeam} rows={rows} onGoTo={onGoTo} /> : null;
}
