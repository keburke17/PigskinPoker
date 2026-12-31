/* A dev-only page, /playoffs-preview.html: a whole Grab Bag - Playoffs league (OQ-55) in
 * one browser tab, so Scott can play it through before a real one exists.
 *
 * THE SCREENS AND THE RULES ARE THE REAL ONES. Every tab is the component the app draws and
 * every step is the engine call the server makes - the deal, the schemes, the finalize -
 * on a made-up league of real players. Only the bar across the top is this page's own: it
 * stands in for the clock, and the other teams' picks are made for them. The scores are
 * games each player really had this season, picked at random. Nothing is saved.
 */

import { useState } from "react";
import { periodTitle } from "../engine/index.js";
import { moveStarter } from "../engine/lineupMoves.js";
import { LeagueHeader } from "../components/leagueHeader.jsx";
import { LeagueHomeTab } from "../components/LeagueHomeTab.jsx";
import { LeagueTracker, ModeBadge } from "../components/leagueTracker.jsx";
import { MyTeamTab } from "../components/MyTeamTab.jsx";
import { RosterHubTab } from "../components/RosterHubTab.jsx";
import { RulesTab } from "../components/RulesTab.jsx";
import { ScoreboardTab } from "../components/ScoreboardTab.jsx";
import { SchemeTicket, NoSchemeTicket, ResultStrip, schemesOpenFor } from "../components/schemeTicket.jsx";
import { OneForOneNote, PlayoffFormatPicker, PlayoffsWelcome, StartRoundPicker, championshipAhead, startingPlayoffFormat } from "../components/nflPlayoffs.jsx";
import { RecapReminder, WeeklyRecap } from "../components/weeklyRecap.jsx";
import { writeWeekRecaps } from "../recap/index.js";
import { TitleBall } from "../components/games.jsx";
import { colorSchemeClasses } from "../components/colorSchemes.jsx";
import { deal, finish, newLeague, playGames, runSchemes } from "./playoffsLeague.js";

/* Scoring a round writes its recaps, as the server does. */
function score(s) {
  const after = finish(s);
  const { recaps, deck } = writeWeekRecaps({ before: s, after, moves: s._meta.chatLog.at(-1).moves, deckSeed: s._meta.deckSeed, deckSaved: s._meta.deck });
  return { ...after, _meta: { ...after._meta, deck, recaps: { week: s.currentPeriod.number, byTeam: recaps } } };
}

const TABS = [["results", "Week", "week"], ["myteam", "My Team", "myteam"], ["home", "League", "league"], ["hub", "Rosters", "rosters"], ["rules", "Rules", "rules"]]
  .map(([key, label, icon]) => ({ key, label, icon }));
const STEPS = {
  "pre-deal": { label: "Deal the rosters", when: "Friday 6am", run: deal, tab: "myteam" },
  dealt: { label: "Run the schemes", when: "Saturday 3am", run: runSchemes, tab: "results" },
  "schemes-processed": { label: "Play the games", when: "The weekend", run: playGames, tab: "results" },
  stats: { label: "Score the round", when: "Tuesday 6am", run: score, tab: "results" },
};

function PreviewBar({ children }) {
  return <div className="pp-card pp-card-tight" style={{ display: "flex", gap: 8, alignItems: "center", position: "sticky", top: 6, zIndex: 20, borderColor: "var(--gold)" }}>{children}</div>;
}

export function PlayoffsPreview() {
  const [format, setFormat] = useState(() => startingPlayoffFormat(8));
  const [start, setStart] = useState(1);
  const [recapOpen, setRecapOpen] = useState(false);
  const [state, setState] = useState(null);
  const [tab, setTab] = useState("results");
  const [welcome, setWelcome] = useState(false);
  const [weekView, setWeekView] = useState(null);
  const [peek, setPeek] = useState(null);
  const root = "pp-root" + colorSchemeClasses(undefined, "season");

  if (!state) {
    return (
      <div className={root}>
        <div className="pp-container">
          <div className="pp-card" style={{ marginTop: 14 }}>
            <h2 className="pp-h2">Try Grab Bag - Playoffs</h2>
            <p className="pp-sub" style={{ marginBottom: 12 }}>The real screens and the real rules, with the other teams played for you. Pick a league and play it through.</p>
            <StartRoundPicker value={start} onChange={(r) => { setStart(r); setFormat(startingPlayoffFormat(format[0], r)); }} rounds={[{ number: 1 }, { number: 2 }]} />
            <PlayoffFormatPicker key={start} startRound={start} value={format} onChange={setFormat} />
            <button className="pp-btn pp-btn-gold" onClick={() => { const s = newLeague(format, Math.random, start); setState({ ...s, _meta: { ...s._meta, deckSeed: String(Math.random()) } }); setTab("results"); setWelcome(true); }}>Start</button>
          </div>
        </div>
      </div>
    );
  }

  const go = (t) => { setTab(t); setPeek(null); globalThis.scrollTo?.(0, 0); };
  const me = state.teams[0];
  const step = state.playoffConfig.completed ? null : STEPS[state.currentPeriod.phase];
  const recap = state._meta.recaps ? state._meta.recaps.byTeam[me.id] : null;
  const press = () => { setRecapOpen(state.currentPeriod.phase === "stats" && !!me.roster); setState(step.run(state)); setWeekView(null); go(me.roster || state.currentPeriod.phase === "pre-deal" ? step.tab : "results"); };
  const editRoster = (fn) => setState({ ...state, teams: state.teams.map((t) => (t.id === "t0" ? { ...t, roster: fn(t.roster) } : t)) });
  const onSwap = (slot, i) => editRoster((r) => ({ starters: { ...r.starters, [slot]: r.bench[i] }, bench: r.bench.map((x, k) => (k === i ? r.starters[slot] : x)) }));
  const open = schemesOpenFor(state, me);
  return (
    <div className={root}>
      {welcome ? <PlayoffsWelcome state={state} role="manager" team={me} leagueName={state.leagueName} onClose={() => setWelcome(false)} onGoTo={go} /> : null}
      {recapOpen && recap ? <WeeklyRecap recap={recap} onClose={() => setRecapOpen(false)} onGoTo={go} /> : null}
      <div className="pp-container">
        <PreviewBar>
          <span style={{ flex: 1, fontSize: 12.5, minWidth: 0 }}><b>{periodTitle(state)}</b><br />{step ? "Next: " + step.when : "Season over"}</span>
          {step ? <button className="pp-btn pp-btn-gold" onClick={press}>{step.label}</button> : null}
          <button className="pp-btn" onClick={() => setState(null)}>Start over</button>
        </PreviewBar>
        <div className="pp-header">
          <LeagueHeader leagueName={state.leagueName} crest={<TitleBall size={26} />} badgeRow={<LeagueTracker state={state} badge={<ModeBadge state={state} />} />}
            leagues={[]} onSwitchLeague={() => {}} onHome={() => {}} me={{ initials: "Y", name: "You", roleLine: me.name }} onSettings={() => {}} tabs={TABS} activeTab={tab} onPickTab={(t) => go(t.key)} />
        </div>
        <div style={{ paddingTop: 14 }}>
          {championshipAhead(state) && ["hub", "rules"].includes(tab) ? <OneForOneNote style={{ marginBottom: 12 }} /> : null}
          {open && tab !== "myteam" ? <><SchemeTicket state={state} team={me} onOpen={() => go("myteam")} /><NoSchemeTicket state={state} team={me} onOpen={() => go("myteam")} /></> : null}
          {recap && tab === "myteam" ? <RecapReminder recap={recap} onOpen={() => setRecapOpen(true)} /> : null}
          {tab === "myteam" || tab === "hub" ? <ResultStrip state={state} team={me} onSeeWeek={() => { go("results"); setWeekView({ tab: "activity", period: null }); }} /> : null}
          {tab === "results" ? <ScoreboardTab key={state.currentPeriod.number + state.currentPeriod.phase} state={state} myTeam={me} view={weekView} onView={setWeekView} onGoTo={go} onSeeAllActivity={() => go("home")}
            onOpenTeam={(teamId, p, from) => { setWeekView(from); setTab("hub"); setPeek({ teamId, period: p, backTo: "Week" }); }} /> : null}
          {tab === "myteam" ? <MyTeamTab state={state} team={me} onSwap={onSwap} onMoveStarter={(a, b, fill) => editRoster((r) => moveStarter(r, a, b, fill))}
            onSubmitScheme={async (id, sc) => { setState({ ...state, schemes: { ...state.schemes, [id]: sc } }); return { ok: true }; }} onGoTo={go} /> : null}
          {tab === "home" ? <LeagueHomeTab state={state} myTeam={me} /> : null}
          {tab === "hub" ? <RosterHubTab state={state} liveState={state} myTeam={me} peek={peek} onPeekBack={() => go("results")} /> : null}
          {tab === "rules" ? <RulesTab state={state} role="manager" /> : null}
        </div>
      </div>
    </div>
  );
}
