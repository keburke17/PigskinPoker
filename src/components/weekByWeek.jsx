/* The Week screen's one scoreboard: the week being played, then every finished week.
 *
 * WHY THIS EXISTS. The Week screen used to end with one table per finished week, every
 * week stacked down the page (WeeklyResultsTab, the artifact's own screen) - by week 12
 * that is twelve tables to scroll past. Scott, 2026-10-16: one scoreboard, with arrows
 * and week buttons to move between weeks, carrying the same columns as the league
 * standings - score, standings points, week win, coach result, TDs, yards, best player -
 * so a manager can go back to any finished week and see how they did.
 *
 * A FINISHED WEEK ONLY READS WHAT FINALIZE SAVED. Every column there is a field on a weeklyResults
 * entry (finalizeCurrentPeriod in src/engine/standings.js writes them; hydrate.js reads
 * them back from period_results). Nothing is recalculated, so a finished week cannot
 * show anything other than what it finalized as.
 *
 * "SEASON THROUGH THIS WEEK" is the league standings as they stood after that week: the
 * same weeklyResults summed up to it, ranked by the engine's own rankTeamsWithTiebreak. It is offered for regular-season weeks
 * only - playoff rounds have their own bracket screen and their own running totals.
 *
 * EVERY COLUMN FITS A PHONE (Scott, 2026-12-21, OQ-54). It used to slide sideways. Out went
 * Wk Win - a trophy beside the week's winner says it - and Best Player, "that just adds too
 * much into it". Under each team name in the week being played: how many of its starters
 * are playing and how many are left. A tap on the name opens that team's roster.
 */

import { Fragment, useEffect, useRef, useState } from "react";
import { CP, ICON, consolationGroups, correctionsOpen, cutWords, firstKickoff, formatKickoffDay, isChampionship, isNflPlayoffs, isTable, kickoffsFor, periodLabel, periodTitle, playoffGroupTitle, playoffLadder, playoffRoundSize, projectCurrentPeriod, standingsThrough, teamsLeftAfter } from "../engine/index.js";
import { EmptyState } from "./atoms.jsx";
import { CutRow, roundShort, roundTotals } from "./nflPlayoffs.jsx";
import { OwnerName } from "./profile.jsx";
import { defaultPageIndex, startersInPlay, weekKickedOff } from "./weekView.js";

const samePeriod = (a, b) => !!a && !!b && a.type === b.type && a.number === b.number;

/** Every finalized period, in the order it was played: regular weeks, then playoff rounds. */
export function finishedPeriods(weeklyResults) {
  const seen = [];
  (weeklyResults || []).forEach((r) => {
    if (r.period && !seen.some((p) => samePeriod(p, r.period))) seen.push({ type: r.period.type, number: r.period.number });
  });
  return seen.sort((a, b) => {
    if (a.type !== b.type) return a.type === "playoff" ? 1 : -1;
    return a.number - b.number;
  });
}

/** One period's results, best first. */
export function resultsFor(weeklyResults, period) {
  return (weeklyResults || []).filter((r) => samePeriod(r.period, period)).slice().sort((a, b) => a.rank - b.rank);
}

/* standingsThrough moved to src/engine/standings.js (2026-10-19) so the weekly recap,
 * written on the server, ranks a team exactly as this screen does. Re-exported here for
 * anything that already imported it from this file. */
export { standingsThrough };

const COACH = { Win: "W", Tie: "T", Loss: "L" };


/* THE WEEK BEING PLAYED IS THE LAST PAGE (Scott, 2026-10-17). There used to be two
 * scoreboards on the Week screen - the live table and this card - and he asked for one:
 * this card, exactly as it looks, with the current week added. So the current week is
 * drawn in the same columns, from projectCurrentPeriod - the same three engine calls
 * finalize makes, and exactly what the old live table showed. It reads; only the
 * commissioner's finalize writes anything.
 *
 * Three columns cannot mean the same thing before a week is over, and each says so
 * rather than guessing: Wk Win is "-" for everyone (nobody has won yet); Std Pts is what
 * the week would award right now, and "-" before schemes process, because rosters can
 * still change (the old live table hid the column then, for the same reason); and
 * "Season through this week" stops at the last FINISHED week, so a projection is never
 * added into the standings. */
const LIVE_PHASES = { dealt: true, "schemes-processed": true, stats: true };

/** The current week as scoreboard rows, or null when there is no week being played. */
export function liveRows(state) {
  const period = state && state.currentPeriod;
  if (!period || !LIVE_PHASES[period.phase]) return null;
  if (finishedPeriods(state.weeklyResults).some((p) => samePeriod(p, period))) return null;
  const { rows } = projectCurrentPeriod(state);
  if (!rows || rows.length === 0) return null;
  const projected = period.phase !== "dealt";
  return rows.map((r) => ({
    id: "live-" + r.teamId,
    teamId: r.teamId,
    teamName: r.teamName,
    rank: r.rank,
    rawScore: r.rawScore,
    standingsPoints: projected ? r.standingsPoints : null,
    coachResult: r.coachResult,
    tds: r.tds,
    yards: r.yards,
    bestPlayer: r.bestThisPeriod,
    ...(r.gap === undefined ? {} : { through: r.through, gap: r.gap }),
  }));
}

/** Every page of the card: finished periods in order, then the week being played. */
export function scoreboardPages(state) {
  const pages = finishedPeriods(state.weeklyResults).map((p) => ({ type: p.type, number: p.number, live: false }));
  if (liveRows(state)) pages.push({ type: state.currentPeriod.type, number: state.currentPeriod.number, live: true });
  return pages;
}

const stripLabel = (p, nfl) => (nfl ? roundShort(p.number) : p.type === "playoff" ? "R" + p.number : String(p.number));

/* The no-break space keeps the trophy on the line with the last word of a long name. */
function TeamCell({ row, onOpen, won = false, inPlay = null, cut = "" }) {
  const trophy = won ? <span className="pp-sb-trophy" role="img" aria-label="Won the week">{CP(0xa0) + ICON.trophy}</span> : null;
  return (
    <td className="pp-sb-team">
      {onOpen
        ? <button type="button" className="pp-team-tap" onClick={onOpen}>{row.teamName}{trophy}</button>
        : <span className="pp-sb-name">{row.teamName}{trophy}</span>}
      <OwnerName teamId={row.teamId} />
      {cut ? <span className={"pp-sb-cut" + (row.through ? " in" : "")}>{cut}</span> : null}
      {inPlay ? (
        <span className="pp-sb-play">
          {inPlay.playing ? <span className="pp-sb-on"><span className="pp-scorebug-dot" aria-hidden="true" />{inPlay.playing} playing</span> : null}
          {inPlay.left ? <span>{inPlay.left} left</span> : null}
          {!inPlay.playing && !inPlay.left ? <span>All played</span> : null}
        </span>
      ) : null}
    </td>
  );
}

/* `picked` is a period ({ type, number }) or null for the page weekView.js opens on.
 * `onOpenTeam(teamId, period)`: period is null on the week being played. */
export function WeekByWeekScoreboard({ state, myTeam, picked = null, onPick, onOpenTeam = null }) {
  const pages = scoreboardPages(state);
  const [mode, setMode] = useState("week");
  /* By Week 10 the strip is wider than a phone and the lit button is off its right edge:
   * slide the strip - and only the strip, never the page - to show it. */
  const strip = useRef(null);
  const lit = picked ? picked.type + picked.number : state.currentPeriod.phase + state.currentPeriod.number;
  useEffect(() => {
    const el = strip.current;
    const on = el && el.querySelector(".pp-wk-pick.active");
    if (on) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [lit]);
  if (pages.length === 0) return null;
  /* A table (issue #75) keeps no running points, so the card drops the standings-points
   * column and the "season through this week" view, and calls each page a hand. */
  const table = isTable(state);
  /* Grab Bag - Playoffs (OQ-55): one group, a line where the cut falls, and a Total only
   * when the round before sent nobody home and its scores carried over. */
  const nfl = isNflPlayoffs(state);

  const chosen = picked ? pages.findIndex((p) => samePeriod(p, picked)) : -1;
  const at = chosen >= 0 ? chosen : defaultPageIndex(state, pages);
  const setPicked = (i) => onPick && onPick({ type: pages[i].type, number: pages[i].number });
  const page = pages[at];
  /* The finished week "Season through this week" counts up to: the page itself, or for
   * the week being played, the last finished regular week before it. */
  const seasonTo = table || page.type !== "week"
    ? null
    : page.live
      ? pages.slice(0, at).filter((p) => p.type === "week").pop() || null
      : page;
  const seasonView = mode === "season" && !!seasonTo;
  const scored = page.live ? liveRows(state) : resultsFor(state.weeklyResults, page);
  const standings = seasonView ? standingsThrough(state.weeklyResults, seasonTo) : null;
  const myId = myTeam ? myTeam.id : null;
  const sp = (v) => (v == null ? "-" : v);
  /* A PLAYOFF ROUND is the bracket, ranked by score with a line where the top teams move
   * on, then each consolation group under its own heading: the teams that went out
   * together, numbered by the place they are playing for and ordered by their running
   * total through this round (Scott, 2026-12-30 - until then all of them sat under one
   * heading, 1 to 8, as if they were playing each other). */
  const po = page.type === "playoff" && !nfl;
  const poSize = po
    ? page.live ? ((state.playoffConfig && state.playoffConfig.activeTeamIds) || []).length : playoffRoundSize(state, page.number)
    : 0;
  const poNext = po ? playoffLadder(state)[page.number] || 1 : 0;
  const poTop = po ? scored.find((r) => r.rank === poSize + 1) : null;
  const cons = new Map();
  if (po) consolationGroups(state, page.number).forEach((g) => g.teams.forEach((t, i) => cons.set(t.teamId, { ...t, heading: i === 0 ? playoffGroupTitle(g) : null })));
  const rows = po
    ? scored.filter((r) => !cons.has(r.teamId)).concat(Array.from(cons.keys()).map((id) => scored.find((r) => r.teamId === id)).filter(Boolean))
    : scored;
  /* OQ-45: a scored week says nothing under its name until its stat corrections close at
   * Thursday 3am - "final implies it's over" (Scott, 2026-12-13) - and no "pending" note
   * either: if a correction moves anybody the scores simply update, and the Activity log
   * and League -> Stat Corrections say why. */

  /* Until the first game there is no order to number: everybody is on 0. */
  const waiting = page.live && !weekKickedOff(state) && !rows.some((r) => r.rawScore > 0);
  const lastFinished = !page.live && !pages.slice(at + 1).some((p) => !p.live);
  const between = state.currentPeriod.phase === "dealt" || state.currentPeriod.phase === "pre-deal";
  const first = waiting ? formatKickoffDay(firstKickoff(kickoffsFor(state))) : "";
  const under = seasonView
    ? "Standings after " + periodLabel(seasonTo)
    : page.live
      ? waiting ? (first ? "Kicks off " + first : "") : "In progress"
      : lastFinished && between
        ? "Last " + (nfl || po ? "round" : "week")
        : correctionsOpen(state, page) ? "" : "Final";
  const open = (teamId) => (onOpenTeam ? () => onOpenTeam(teamId, page.live ? null : { type: page.type, number: page.number }) : null);
  const totals = nfl ? roundTotals(state, page) : null;
  const cutAt = nfl ? teamsLeftAfter(state, page.number, rows.length) : 0;
  const noStd = table || (nfl && !totals);
  const cols = noStd ? 6 : 7;
  const word = nfl || po ? "round" : "week";

  return (
    <div className="pp-card pp-sb">
      <div className="pp-wk-head">
        <button type="button" className="pp-wk-btn" onClick={() => setPicked(at - 1)} disabled={at === 0} aria-label="Previous week">{"<"}</button>
        <div className="pp-wk-title">
          <b>{periodTitle(state, page)}</b>
          <small>{under}</small>
        </div>
        <button type="button" className="pp-wk-btn" onClick={() => setPicked(at + 1)} disabled={at === pages.length - 1} aria-label="Next week">{">"}</button>
      </div>
      <div className="pp-wk-strip" ref={strip}>
        {pages.map((p, i) => (
          <button key={p.type + p.number} type="button" aria-pressed={i === at} className={"pp-wk-pick" + (i === at ? " active" : "")} onClick={() => setPicked(i)}>{stripLabel(p, nfl)}</button>
        ))}
      </div>
      {seasonTo ? (
        <div className="pp-wk-mode">
          <button type="button" className={mode === "week" ? "active" : ""} onClick={() => setMode("week")}>This week only</button>
          <button type="button" className={mode === "season" ? "active" : ""} onClick={() => setMode("season")}>Season through this week</button>
        </div>
      ) : null}

      {!seasonView && rows.length === 0 ? (
        <EmptyState>No results recorded for {periodTitle(state, page)}.</EmptyState>
      ) : (
        <>
          {!seasonView && poTop ? (
            <div className="pp-po-callout"><b>{poTop.teamName}</b> {page.live ? "have" : "had"} the top consolation score this week.</div>
          ) : null}
          <table className={"pp-table pp-wk-table pp-sb-table" + (po && !seasonView ? " pp-sb-po" : "")}>
            <thead>
              <tr>
                <th className="pp-sb-rank">#</th>
                <th className="pp-sb-team">{table ? "Player" : "Team"}</th>
                <th className="pp-sb-score">{seasonView ? "Std Pts" : "Score"}</th>
                {noStd ? null : <th className={"pp-sb-std" + (nfl ? " pp-sb-total" : "")}>{seasonView ? "Wins" : po || nfl ? "Total" : "Std"}</th>}
                <th className="pp-sb-coach">Coach</th>
                <th className="pp-sb-tds">TDs</th>
                <th className="pp-sb-yds">Yds</th>
              </tr>
            </thead>
            <tbody>
              {seasonView ? standings.slice().sort((a, b) => a.rank - b.rank).map((r) => (
                <tr key={r.teamId} className={r.teamId === myId ? "pp-wk-me" : ""}>
                  <td className="pp-sb-rank">{r.rank}</td>
                  <TeamCell row={r} onOpen={open(r.teamId)} />
                  <td className="pp-sb-score">{r.cum.standingsPoints}</td>
                  <td>{r.cum.weekWins}</td>
                  <td>{r.cum.coachWins}</td>
                  <td>{r.cum.totalTDs}</td>
                  <td>{r.cum.totalYards}</td>
                </tr>
              )) : rows.map((r) => {
                const c = cons.get(r.teamId);
                return (
                <Fragment key={r.id}>
                {po && r.rank === poNext + 1 && poNext > 1 && poNext < poSize ? (
                  <tr className="pp-po-cutrow"><td colSpan={cols}>{"Top " + poNext + (page.live ? " move on" : " moved on")}</td></tr>
                ) : null}
                {nfl && r.rank === cutAt + 1 ? (
                  <CutRow cols={cols} left={cutAt} done={!page.live} />
                ) : null}
                {c && c.heading ? (
                  <tr className="pp-po-consrow"><td colSpan={cols}>{c.heading}</td></tr>
                ) : null}
                <tr className={(r.teamId === myId ? "pp-wk-me" : "") + (c || (nfl && !page.live && r.rank > cutAt) ? " pp-po-dimrow" : "")}>
                  <td className="pp-sb-rank">{c ? c.place : waiting ? "-" : r.rank}</td>
                  <TeamCell row={r} onOpen={open(r.teamId)} won={!page.live && !po && r.rank === 1 && (!nfl || cutAt === 1)} inPlay={page.live ? startersInPlay(state, r.teamId) : null}
                    cut={nfl && page.live && !waiting ? cutWords(r, { final: isChampionship(state) }) : ""} />
                  <td className="pp-sb-score">{r.rawScore}</td>
                  {noStd ? null : <td>{nfl ? (waiting ? "-" : totals[r.teamId]) : po ? (c ? c.total : "-") : waiting ? "-" : sp(r.standingsPoints)}</td>}
                  <td className={"pp-wk-coach-" + (COACH[r.coachResult] || "none")}>{COACH[r.coachResult] || "-"}</td>
                  <td>{r.tds}</td>
                  <td>{r.yards}</td>
                </tr>
                </Fragment>
                );
              })}
            </tbody>
          </table>
          {onOpenTeam ? <p className="pp-sb-hint">Tap a {table ? "name" : "team name"} to see {page.live ? "that" : "that " + word + "'s"} roster.</p> : null}
        </>
      )}
    </div>
  );
}
