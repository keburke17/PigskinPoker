/* What the Week screen opens on, and the small facts it prints - pure, so tests can ask.
 *
 * WHY THIS EXISTS (Scott, 2026-12-21, OQ-54). The Week screen used to be one long page:
 * your week, every team's moves, then the scoreboard under all of it. It is two tabs now,
 * Scoreboard and Activity, and this file decides which one - and which week - you see
 * first:
 *
 *   - rosters dealt, schemes not run yet (Tuesday and Wednesday): the Scoreboard, still
 *     showing LAST week's result, because the new week is all zeros;
 *   - schemes run, nothing kicked off (Thursday): Activity, the steals and blocks;
 *   - from the first kickoff: the Scoreboard, on the week being played.
 *
 * IT FOLLOWS THE WEEK'S PHASE, NOT A CLOCK, so it cannot drift from when schemes really
 * ran - a Wednesday-game week runs them a day early and the scoreboard moves with it. The
 * first kickoff is the one time it reads, and only as a floor: if schemes somehow never
 * ran, a week whose games are on is still the week to show.
 *
 * DISPLAY ONLY. Nothing here deals, scores or saves anything.
 */

import {
  computeStarterPoints,
  firstKickoff,
  getPlayer,
  kickoffsFor,
  liveGameFor,
  periodTeams,
  playerGame,
  playerWeekPoints,
  weekScheduleKnown,
  STARTER_SLOTS,
} from "../engine/index.js";

/** Has this week's first game kicked off? False when no times are known. */
export function weekKickedOff(state, now = Date.now()) {
  const at = Date.parse(firstKickoff(kickoffsFor(state)) || "");
  return Number.isFinite(at) && at <= now;
}

/** "score" or "activity": the tab the Week screen opens on. */
export function defaultWeekTab(state, now = Date.now()) {
  if (state.currentPeriod.phase !== "schemes-processed") return "score";
  /* No kickoff times read means no way to tell Thursday from Sunday: the scoreboard. */
  if (!weekScheduleKnown(state)) return "score";
  return weekKickedOff(state, now) ? "score" : "activity";
}

/** The page the scoreboard opens on: an index into scoreboardPages(). */
export function defaultPageIndex(state, pages, now = Date.now()) {
  const last = pages.length - 1;
  if (last < 1 || !pages[last].live) return last;
  return state.currentPeriod.phase === "dealt" && !weekKickedOff(state, now) ? last - 1 : last;
}

/**
 * How many of a team's six starters are playing right now and how many are still to play,
 * or null before this week's schedule is known. "Playing" needs the live feed; without
 * it only the kickoff times are known, so a started game is simply no longer "left" -
 * never a guess at whether it is over. A player with no game this week counts as neither.
 */
export function startersInPlay(state, teamId, now = Date.now()) {
  if (!weekScheduleKnown(state)) return null;
  const team = (state.teams || []).find((t) => t.id === teamId);
  if (!team || !team.roster) return null;
  let playing = 0;
  let left = 0;
  STARTER_SLOTS.forEach((slot) => {
    const player = getPlayer(state, team.roster.starters[slot]);
    if (!player) return;
    const live = liveGameFor(state, player);
    if (live && live.state === "in_progress") { playing++; return; }
    if (live && live.state === "final") return;
    const game = playerGame(state, player);
    if (game && Date.parse(game.at) > now) left++;
  });
  return { playing, left };
}

/* What a player a scheme moved has scored this week, wherever he plays now: his slot's
 * line when he is starting for somebody, the feed's line otherwise. Null until there is
 * one. The activity carries a name, not an id, so a name that is not unique goes without. */
export function movedPlayerPoints(state, name, position) {
  const hits = (state.playerPool || []).filter((p) => p.name === name && p.position === position);
  if (hits.length !== 1) return null;
  const player = hits[0];
  for (const team of periodTeams(state)) {
    if (!team.roster) continue;
    const slot = STARTER_SLOTS.find((s) => team.roster.starters[s] === player.id);
    if (!slot) continue;
    const line = ((state.statsEntry || {})[team.id] || {})[slot];
    if (line) return computeStarterPoints(state, line, position);
  }
  return playerWeekPoints(state, player);
}

/**
 * Your scheme's result as the one or two lines Your Week carries: who you took, blocked
 * or drew, and who was taken from you. The drops and fill-ins stay on the Activity tab.
 * Takes one team's entry from weekMoves().
 */
export function yourMoves(tm) {
  if (!tm) return [];
  const out = [];
  tm.lines.forEach((l) => {
    const who = { player: l.player, position: l.position };
    if (l.kind === "add" && l.note.startsWith("stolen from ")) out.push({ ...who, kind: "steal", label: "Stole", note: l.note.replace("stolen from ", "from ") });
    else if (l.tag === "SWAP") out.push({ ...who, kind: "steal", label: "Swap", note: l.note });
    else if (l.kind === "add" && tm.scheme === "redraw" && l.note === "from free agency") out.push({ ...who, kind: "redraw", label: "Drew", note: l.note });
    else if (l.kind === "block") out.push({ ...who, kind: "block", label: "Block", note: "could not be stolen" });
    else if (l.kind === "stolen") out.push({ ...who, kind: "lost", label: "Lost", note: l.note.replace("stolen by ", "to ") });
    else if (l.kind === "none") out.push({ ...who, position: null, kind: "quiet", label: "Missed", note: "roster unchanged" });
  });
  return out;
}
