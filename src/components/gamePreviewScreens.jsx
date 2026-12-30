/* THE PREVIEWS' SCREENS ARE THE REAL ONES (Scott, 2026-12-20).
 *
 * The first previews were drawings with invented player names, and Scott turned them
 * down the same day: "people may think the game doesn't follow actual football with made
 * up names", and the drawn roster looked nothing like the roster he plays on. So every
 * screen here is the game's own component - the My Team lineup, the scheme picker, the
 * scored roster, the standings, the Last Digit board - drawn from a sample league that
 * the engine deals out of real, current players (src/preview/sampleRows.js, from the live
 * depth charts - `npm run pool:sample` refreshes it; until 2026-12-24 it was the artifact's
 * hand-typed list, which had players on teams they had left). Restyle a screen and the
 * preview follows it. The homepage shows the same screens under each game.
 *
 * The sample league is src/preview/previewLeague.js, the weekly-recap preview's: twelve
 * teams, ten weeks dealt, schemed, scored and finalized by the real engine, with Week 11
 * freshly dealt. Its STAT LINES ARE RANDOM, so each screen says "sample league" - the
 * players are real, their numbers in it are not. Built once, when the first preview is
 * opened, in about 40ms.
 *
 * Last Digit's board reads REAL final scores: the first four weeks of last season, the
 * same games server/feed/fixture/results-week.csv records.
 *
 * Nothing here can be pressed - every handler is a no-op and the screen ignores taps.
 */

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { emptyCumulative, generatePlayerPool, pickableUnits, rankTeamsWithTiebreak, seasonStandingsRows, seededRng, teamPeriodScore } from "../engine/index.js";
import { createPreviewLeague } from "../preview/previewLeague.js";
import { deal, finish, newLeague, playGames, runSchemes } from "../preview/playoffsLeague.js";
import { SAMPLE_ROWS } from "../preview/sampleRows.js";
import { PlayoffsTablePanel } from "./nflPlayoffs.jsx";
import { LineupEditor } from "./lineup.jsx";
import { SchemeForm } from "./scheme.jsx";
import { SchemeBox } from "./schemeTicket.jsx";
import { TeamRosterBlock } from "./roster.jsx";
import { StandingsTable } from "./standings.jsx";
import { ScoreboardTab } from "./ScoreboardTab.jsx";
import { LastDigitBoardTab } from "./lastDigit.jsx";

const noop = () => {};

/* "You" in the sample league. */
const ME = 1;
/* Which shuffle. Picked for a team people will recognise, with one spot worth upgrading;
 * after `npm run pool:sample` look at the homepage and pick another if it reads oddly. */
const SAMPLE_SEED = 206;

/* The recap preview's team names are poker words ("Pocket Aces", "Royal Flush Runners"),
 * which is exactly what Scott took off the site on 2026-12-15 - so the public previews
 * rename every team to a football one. The ids are untouched, so nothing else moves. */
const TEAM_NAMES = [
  "Fourth and Long", "Hail Mary Poppins", "Mahomes Alone", "Tua Legit Tua Quit",
  "Couch Cowboys", "Red Zone Rebels", "Blitz Brigade", "End Zone Express",
  "Two-Minute Drill", "Pick Six Pack", "Sunday Scaries", "Gridiron Grinders",
];
/* The activity log's sentences name teams too, and the week's moves are read back out of
 * them by name (weekMoves.js), so they are renamed with the teams. */
const rename = (state) => {
  const swaps = [];
  state.teams.forEach((t, i) => {
    const to = TEAM_NAMES[i];
    if (to && t.name !== to) { swaps.push([t.name, to]); t.name = to; }
  });
  swaps.sort((a, b) => b[0].length - a[0].length);
  state.activityLog = (state.activityLog || []).map((e) => {
    let text = e.text || "";
    /* Through a placeholder, because several new names are old names of OTHER teams
     * ("Hail Mary Poppins" was team 3's and is now team 2's). */
    swaps.forEach(([from], k) => { text = text.split(from).join("@@" + k + "@@"); });
    swaps.forEach(([, to], k) => { text = text.split("@@" + k + "@@").join(to); });
    return Object.assign({}, e, { text });
  });
  return state;
};

let sample = null;
function sampleLeague() {
  if (sample) return sample;
  const league = createPreviewLeague({ pool: generatePlayerPool(SAMPLE_ROWS), seed: SAMPLE_SEED });
  const state = rename(league.state);
  const me = state.teams[ME];
  /* The scheme picker shows a Steal already chosen - the move people come for - rather
   * than an empty "No Action". */
  const picked = Object.assign({}, state, {
    schemes: { [me.id]: { type: "steal", position: "RB", playerId: me.roster.starters.RB, submittedAt: "2026-11-17T15:00:00.000Z" } },
  });
  /* The scored week is the sample team's best one, so the screen shows what a good week
   * looks like rather than whichever random week came last. */
  let best = null;
  Object.entries(league.weeks).forEach(([week, w]) => {
    const scored = rename(w.scored);
    const pts = teamPeriodScore(scored, scored.teams[ME]);
    if (!best || pts > best.pts) best = { week: Number(week), scored, pts };
  });
  sample = { state, picked, me, scored: best.scored, scoredWeek: best.week };
  return sample;
}

/* A phone-width copy of the screen, shrunk to fit the card, that nothing can tap. */
const PHONE_WIDTH = 390;
export function Screen({ label, height = 360, theme = "", children }) {
  const box = useRef(null);
  const [scale, setScale] = useState(0.85);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setScale(Math.min(1, el.clientWidth / PHONE_WIDTH));
    fit();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={"pp-pv-screen" + theme} ref={box} style={{ height }} aria-hidden="true" inert="">
      <div className="pp-pv-screen-in" style={{ width: PHONE_WIDTH, transform: "scale(" + scale + ")" }}>
        {children}
      </div>
      {label ? <span className="pp-pv-screen-tag">{label}</span> : null}
    </div>
  );
}

function MyTeamCard({ state, team, stats }) {
  return (
    <div className="pp-card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <h2 className="pp-h2" style={{ marginBottom: 0 }}>{team.name}</h2>
        {stats ? <span className="pp-score-mid">{teamPeriodScore(state, team)}</span> : null}
      </div>
      {stats
        ? <TeamRosterBlock team={team} state={state} showStats showBench />
        : <LineupEditor state={state} team={team} onSwap={noop} onMoveStarter={noop} />}
    </div>
  );
}

export function DealScreen({ height }) {
  const { state, me } = useMemo(sampleLeague, []);
  return <Screen height={height} label="Sample league - Week 11, just dealt"><MyTeamCard state={state} team={me} /></Screen>;
}

export function SchemeScreen({ height }) {
  const { picked, me } = useMemo(sampleLeague, []);
  return (
    <Screen height={height} label="Sample league - the scheme picker">
      <SchemeBox state={picked} team={me}>
        <SchemeForm state={picked} team={me} onSubmit={noop} disabled={false} disabledReason={null} />
      </SchemeBox>
    </Screen>
  );
}

export function ScoreScreen({ height }) {
  const { scored, scoredWeek } = useMemo(sampleLeague, []);
  const me = scored.teams[ME];
  return <Screen height={height} label={"Sample league - Week " + scoredWeek + " scored"}><MyTeamCard state={scored} team={me} stats /></Screen>;
}

export function WeekScreen({ height }) {
  const { scored, scoredWeek } = useMemo(sampleLeague, []);
  return <Screen height={height} label={"Sample league - Week " + scoredWeek + " scores"}><ScoreboardTab state={scored} myTeam={scored.teams[ME]} onSeeAllActivity={noop} onGoTo={noop} view={{ tab: "score" }} onView={noop} /></Screen>;
}

/* Grab Bag - Playoffs (OQ-55): its own sample league, stepped by the real engine through
 * Wild Card and Divisional, so the ladder has somebody out and somebody still in. */
let playoffs = null;
function samplePlayoffs() {
  if (playoffs) return playoffs;
  const rng = seededRng(PLAYOFFS_SEED);
  const dealt = deal(newLeague([8, 6, 4, 2, 1], rng), rng);
  const me = dealt.teams[ME];
  const at = (spot) => pickableUnits(dealt, me.roster).find((u) => u.spot === spot).id;
  const picked = { ...dealt, schemes: { [me.id]: { type: "double", playerId: at("WR1"), stealPlayerId: at("RB2"), secondPlayerId: at("TE"), submittedAt: "2027-01-15T15:00:00.000Z" } } };
  const round = (s) => finish(playGames(runSchemes(s, rng), rng), rng);
  const later = round(deal(round(picked), rng));
  playoffs = { dealt, picked, me, later };
  return playoffs;
}
const PLAYOFFS_SEED = 11;

export function PlayoffDealScreen({ height }) {
  const { dealt, me } = useMemo(samplePlayoffs, []);
  return <Screen height={height} label="Sample league - Wild Card, just dealt"><MyTeamCard state={dealt} team={me} /></Screen>;
}

export function PlayoffSchemeScreen({ height }) {
  const { picked, me } = useMemo(samplePlayoffs, []);
  return (
    <Screen height={height} label="Sample league - Block and Steal">
      <SchemeBox state={picked} team={me}>
        <SchemeForm state={picked} team={me} onSubmit={noop} disabled={false} disabledReason={null} />
      </SchemeBox>
    </Screen>
  );
}

export function PlayoffLadderScreen({ height }) {
  const { later, me } = useMemo(samplePlayoffs, []);
  return <Screen height={height} label="Sample league - after Divisional"><div className="pp-card"><PlayoffsTablePanel state={later} myTeam={me} /></div></Screen>;
}

export function StandingsScreen({ height }) {
  const { state } = useMemo(sampleLeague, []);
  const ranked = useMemo(() => {
    const rows = seasonStandingsRows(state);
    return rankTeamsWithTiebreak(rows.map((r) => ({ teamId: r.teamId, rawScore: r.rawScore, tb: r.tb }))).map((r) => {
      const t = state.teams.find((x) => x.id === r.teamId) || {};
      return Object.assign({}, r, { teamName: t.name, cum: t.cumulative || emptyCumulative() });
    });
  }, [state]);
  return (
    <Screen height={height} label="Sample league - after Week 10">
      <div className="pp-card">
        <div className="pp-eyebrow" style={{ marginBottom: 8 }}>Regular Season</div>
        <StandingsTable rows={ranked} teams={state.teams} />
      </div>
    </Screen>
  );
}

/* ------------------------------------------------------------- Last Digit -- */

/* [week, home, away, home score, away score] - real finals, last season's Weeks 1-4. */
const LD_GAMES = [
  [1,"PHI","DAL",24,20], [1,"LAC","KC",27,21], [1,"ATL","TB",20,23], [1,"CLE","CIN",16,17],
  [1,"IND","MIA",33,8], [1,"JAX","CAR",26,10], [1,"NE","LV",13,20], [1,"NO","ARI",13,20],
  [1,"NYJ","PIT",32,34], [1,"WAS","NYG",21,6], [1,"DEN","TEN",20,12], [1,"SEA","SF",13,17],
  [1,"GB","DET",27,13], [1,"LA","HOU",14,9], [1,"BUF","BAL",41,40], [1,"CHI","MIN",24,27],
  [2,"GB","WAS",27,18], [2,"BAL","CLE",41,17], [2,"CIN","JAX",31,27], [2,"DAL","NYG",40,37],
  [2,"DET","CHI",52,21], [2,"MIA","NE",27,33], [2,"NO","SF",21,26], [2,"NYJ","BUF",10,30],
  [2,"PIT","SEA",17,31], [2,"TEN","LA",19,33], [2,"ARI","CAR",27,22], [2,"IND","DEN",29,28],
  [2,"KC","PHI",17,20], [2,"MIN","ATL",6,22], [2,"HOU","TB",19,20], [2,"LV","LAC",9,20],
  [3,"BUF","MIA",31,21], [3,"CAR","ATL",30,0], [3,"CLE","GB",13,10], [3,"JAX","HOU",17,10],
  [3,"MIN","CIN",48,10], [3,"NE","PIT",14,21], [3,"PHI","LA",33,26], [3,"TB","NYJ",29,27],
  [3,"TEN","IND",20,41], [3,"WAS","LV",41,24], [3,"LAC","DEN",23,20], [3,"SEA","NO",44,13],
  [3,"CHI","DAL",31,14], [3,"SF","ARI",16,15], [3,"NYG","KC",9,22], [3,"BAL","DET",30,38],
  [4,"ARI","SEA",20,23], [4,"PIT","MIN",24,21], [4,"ATL","WAS",34,27], [4,"BUF","NO",31,19],
  [4,"DET","CLE",34,10], [4,"HOU","TEN",26,0], [4,"NE","CAR",42,13], [4,"NYG","LAC",21,18],
  [4,"TB","PHI",25,31], [4,"LA","IND",27,20], [4,"SF","JAX",21,26], [4,"KC","BAL",37,20],
  [4,"LV","CHI",24,25], [4,"DAL","GB",40,40], [4,"MIA","NYJ",27,21], [4,"DEN","CIN",28,3],
];

const LD_PLAYERS = [
  ["Dana R.", "SEA"], ["Chris M.", "BUF"], ["Pat L.", "DAL"], ["Sam T.", "GB"], ["Alex K.", "DET"],
  ["Jordan P.", "KC"], ["Riley S.", "PHI"], ["Casey W.", "BAL"], ["Morgan B.", "SF"], ["Drew H.", "MIN"],
];

export function LastDigitScreen({ week = 4, height = 380 }) {
  const { state, data } = useMemo(() => {
    const teams = LD_PLAYERS.map(([name], i) => ({ id: "ld_" + i, name, roster: null }));
    const nflTeams = Object.fromEntries(LD_PLAYERS.map(([, nfl], i) => ["ld_" + i, nfl]));
    const games = LD_GAMES.map(([week, home, away, homeScore, awayScore]) => ({ week, home, away, homeScore, awayScore, kickoff: null }));
    return {
      state: { leagueName: "Office Pool", teams, currentPeriod: { type: "week", number: 1, phase: "pre-deal" }, _meta: { mode: "lastdigit", nflTeams, startWeek: 1 } },
      data: { games, error: null },
    };
  }, []);
  return (
    <Screen label={"Sample pool - real scores, Week " + week} theme=" ld-theme" height={height}>
      <LastDigitBoardTab state={state} myTeam={state.teams[0]} data={data} onSeeSchedule={noop} initialWeek={week} />
    </Screen>
  );
}
