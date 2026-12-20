/* Pigskin Poker UI - the commissioner's panels.
 *
 * Extracted from LegacyProject/PigskinPokerCode.jsx lines 1816-2097. The panels themselves
 * are the artifact's; what has been added since is the NFL-week panel, the lineup-lock
 * panel, the pool refresh, the invite panel, and - for issues #29 and #30 - the "Enter
 * Stats" sub-tab, which is the stat-entry screen that used to live under Rosters.
 */

import { useEffect, useState } from "react";
import { TableSeatsPanel } from "./table.jsx";
import { TIME_ZONES } from "./timeZones.js";
import {
  isSeasonOpening,
  DEFAULT_SCORING,
  TABLE_MIN_PLAYERS,
  SEASON_TEAMS_MAX,
  isTable,
  SEAT,
  seatOf,
  spotsOpen,
  tableSeats,
  deepClone,
  defaultAdvancement,
  playoffWeekSpan,
  savePlayoffSettings,
  autoAdvanceWeek,
  autoProcessSchemes,
  leagueEmailOn,
  leagueTimeZone,
  periodLabel,
  periodTeamIds,
  periodTeams,
  seasonTeamsLocked,
  currentStandingsPointsArray,
  ladderKind,
  LADDER_LABELS,
  ARROW,
} from "../engine/index.js";
import { MyTeamTab } from "./MyTeamTab.jsx";
import { ConfirmButton, EmptyState, Tag, TypedConfirm } from "./atoms.jsx";
import { StandingsLadderPanel } from "./standingsLadder.jsx";

export function CommTeamsPanel({ state, onAddTeam, onRenameTeam, onRemoveTeam }) {
  const [newName, setNewName] = useState("");
  /* OQ-35: teams normally arrive by people redeeming the invite link and naming their
   * own. Adding one by hand is still here, for a manager with no email, up to the cap. */
  /* OQ-47 (Scott, 2026-12-17): from the first deal on - champion crowned or not, until a
   * new season begins - the teams are locked in, so Add and Remove are greyed out and say why. The server refuses
   * them too (addTeam / removeTeam). */
  const locked = seasonTeamsLocked(state);
  const full = locked || state.teams.length >= maxTeamsOf(state);
  return (
    <div>
      <div className="pp-card">
        <h3 className="pp-h3">Add a Team</h3>
        <p className="pp-sub" style={{ marginBottom: 8 }}>
          {locked
            ? "The season has started, so the teams are locked in until a new season begins. You can still rename a team below."
            : full
            ? "The league is full - " + maxTeamsOf(state) + " teams is the most this league takes."
            : "Usually you won't need this: everyone who joins with your invite link makes their own team. " +
              state.teams.length + " of " + maxTeamsOf(state) + " teams so far."}
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="pp-input" placeholder="Team name" value={newName} disabled={full} onChange={(e) => setNewName(e.target.value)} />
          <button className="pp-btn pp-btn-gold" disabled={full || !newName.trim()} onClick={() => { onAddTeam(newName.trim()); setNewName(""); }}>Add</button>
        </div>
      </div>
      {state.teams.map((t) => <CommTeamRow key={t.id} team={t} onRenameTeam={onRenameTeam} onRemoveTeam={onRemoveTeam} locked={locked} />)}
      {state.teams.length === 0 ? (
        <EmptyState>
          {/* Named the Weeks tab until 2026-09-08. It does not any more: this panel is
            * step 1 of the setup screen (OQ-23), where invites and the deal are both
            * further down the same page rather than behind a tab. */}
          No teams yet. Send your invite link - each person who opens it names their own
          team and appears here. Once everyone is in, deal the first week.
        </EmptyState>
      ) : null}
    </div>
  );
}

/* One team, as the commissioner manages it: rename, or remove.
 *
 * There used to be a "Join Code" field here, plus "Sign out devices" beside it. Both
 * belonged to a world where a code WAS the login: setting a new one signed that team
 * out, which was the only way to remove somebody, and it forced the rest of the team
 * onto a new code at the same time. Membership is a `league_members` row now - invite
 * one person, remove one person - so neither control has anything to act on.
 */
export function CommTeamRow({ team, onRenameTeam, onRemoveTeam, locked = false }) {
  const [name, setName] = useState(team.name);

  return (
    <div className="pp-card pp-card-tight">
      <div className="pp-field" style={{ marginBottom: 6 }}>
        <label className="pp-label">Team Name</label>
        <div style={{ display: "flex", gap: 6 }}>
          <input className="pp-input" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="pp-btn pp-btn-sm" disabled={!name.trim()} onClick={() => onRenameTeam(team.id, name)}>Save</button>
        </div>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <ConfirmButton label={"Remove " + team.name} confirmLabel="Yes, remove team" danger disabled={locked} onConfirm={() => onRemoveTeam(team.id)} />
        {locked ? <span className="pp-sub" style={{ margin: 0 }}>Locked in for the season</span> : null}
      </div>
    </div>
  );
}

/* No NFL Week card since 2026-12-11 (OQ-41, step #8c): every league made with a start week
 * sets it at creation and each week counts on from it, and a correction is a site admin's,
 * from Tools (adminSetNflWeek). A wrong number pulls the wrong week's stats. */


/* No Lineup Lock card here since 2026-12-10 (Scott): not the commissioner's to change
 * (OQ-41 d), and the Rules tab already tells everyone when lineups lock. The setting and
 * the kickoff times it fires on live in the admin console's Tools tab. */

/* TIME_ZONES lives in ./timeZones.js since 2026-12-01 - the create screen offers it too. */

/* No clock switches here since 2026-12-10 (Scott, OQ-41): every league runs on the
 * clock and no commissioner can turn it off. The three switches live in the admin
 * console's Tools tab, to fix a specific league. */

/* Issue #57 / OQ-6: does this league tell its managers anything, or do they find out by
 * opening the app?
 *
 * WORDED AS WHAT ARRIVES IN SOMEBODY'S INBOX, not as "enable notifications", because
 * that is the decision being made: three emails a week, to twelve people, from an
 * address they have never seen. Off by default, and off is a perfectly good answer for
 * a league that already has a group chat doing this job.
 *
 * IT MATTERS MOST FOR A LEAGUE ON THE CLOCK. With the automation above switched on, the
 * step that disappeared is the commissioner posting "rosters are up" - so the copy says
 * that where it is true, rather than leaving him to work out why this checkbox is next
 * to those ones.
 *
 * WHAT IT DOES NOT DO is override anybody. Each manager can turn off any of the three
 * from the footer of the message itself, without signing in, and this switch does not
 * reach into those choices or clear them.
 */
/* The league's time zone, as a setting of its own (Scott, 2026-12-01). It used to sit
 * inside the clock switches above, which are on their way out (OQ-41); the time zone is
 * not - it is what "Tuesday 6am" and "Thursday 3am" mean for this league. */
export function CommTimeZonePanel({ state, onSetTimeZone }) {
  const [busy, setBusy] = useState(false);
  const tz = leagueTimeZone(state);
  const known = TIME_ZONES.some(([z]) => z === tz);
  const send = async (zone) => {
    setBusy(true);
    try {
      await onSetTimeZone(zone);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Time Zone</h3>
      <label className="pp-field" style={{ display: "block" }}>
        <span className="pp-label">Your league&apos;s time zone</span>
        <select
          className="pp-input"
          value={known ? tz : ""}
          disabled={busy}
          onChange={(e) => e.target.value && send(e.target.value)}
        >
          {!known ? <option value="">{tz}</option> : null}
          {TIME_ZONES.map(([zone, label]) => (
            <option key={zone} value={zone}>{label}</option>
          ))}
        </select>
        <span className="pp-sub" style={{ display: "block" }}>
          Decides what &quot;Tuesday 6am&quot; and &quot;Thursday 3am&quot; mean for your
          league - when rosters are dealt and when schemes close. It follows daylight
          saving on its own, so nothing moves an hour in November.
        </span>
      </label>
    </div>
  );
}

export function CommNotifyPanel({ state, onSetNotifyMembers }) {
  const [busy, setBusy] = useState(false);
  const on = leagueEmailOn(state);
  const clock = autoProcessSchemes(state) || autoAdvanceWeek(state);

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Email your managers</h3>
      <p className="pp-sub">
        {clock
          ? "With the week running on a clock, this is the part that replaces you posting in the group chat."
          : "Three emails a week, sent when you press the buttons - not on any schedule of their own."}
      </p>

      <label
        className="pp-field"
        style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: busy ? "wait" : "pointer" }}
      >
        <input
          type="checkbox"
          checked={on}
          disabled={busy}
          style={{ marginTop: 4 }}
          onChange={async (e) => {
            setBusy(true);
            try {
              await onSetNotifyMembers(e.target.checked);
            } finally {
              setBusy(false);
            }
          }}
        />
        <span>
          <strong>Tell managers when their week moves</strong>
          <span className="pp-sub" style={{ display: "block" }}>
            A roster is dealt - with last week&apos;s result on it - and again when the
            schemes have run and lineups are open. Each manager can stop either one from
            the email itself; nobody has to ask you.
          </span>
        </span>
      </label>

      <p className="pp-sub" style={{ marginTop: 10 }}>
        {on
          ? "Sent from the league's own address. Replies to it go nowhere, so anything they need to say still comes to you."
          : "Off: nothing is sent, and a manager finds out the week has moved by opening the app."}
      </p>
    </div>
  );
}

/* No week card since 2026-12-10 (OQ-41, Scott: "no commish needs these buttons since it
 * is all automatic"). The clock deals and runs the schemes; a site admin can press either
 * from the admin console's Tools tab. */
export function CommWeeksPanel({ state, onSetNotifyMembers, onSetTimeZone }) {
  return (
    <>
      <CommTimeZonePanel state={state} onSetTimeZone={onSetTimeZone} />
      <CommNotifyPanel state={state} onSetNotifyMembers={onSetNotifyMembers} />
    </>
  );
}

/* WHO HAS A SCHEME IN - back on 2026-12-16 (Scott: "just to see who submitted schemes
 * and who hasnt submitted one yet"). It went with the Process Schemes button on
 * 2026-12-10 because it lived on the same card; the clock still runs the schemes, so
 * this is the count without the button.
 *
 * It ASKS the server (schemeStatus) rather than reading state.schemes: an unresolved
 * scheme is hidden from every browser read, the commissioner's included, so the state
 * only ever knew about his own. The answer is team ids and nothing else - never what
 * anyone chose. Only while schemes are being collected; a poll, because nothing pushes
 * this number to a screen sitting open. */
export function CommSchemeStatusPanel({ state, loadSchemeStatus }) {
  const teams = periodTeams(state);
  const collecting = state.currentPeriod.phase === "dealt";
  const [submitted, setSubmitted] = useState(null);
  /* A key, not the object: the league state is rebuilt on every refresh, so depending
   * on state.schemes itself would re-ask (and throw the answer away) on every render. */
  /* Since 2026-12-16 his view holds only his OWN team's pending scheme, so submitting
   * one for another team from Manage Rosters no longer shows in state.schemes - but it
   * does write an activity line ("The commissioner submitted X's scheme."), so the
   * log's length is in the key too. */
  const ownSchemesKey = Object.keys(state.schemes || {}).sort().join(",") + "|" + (state.activityLog || []).length;
  useEffect(() => {
    if (!collecting || !loadSchemeStatus) return undefined;
    let alive = true;
    const ask = async () => {
      try {
        const r = await loadSchemeStatus();
        if (alive && r && r.ok) setSubmitted(r.submittedTeamIds || []);
      } catch {
        /* a missed check is not fatal; the next one retries */
      }
    };
    ask();
    const id = setInterval(ask, 30000);
    return () => { alive = false; clearInterval(id); };
    /* state.schemes changes when he submits for a team from Manage Rosters - ask again
     * at once rather than on the next tick. */
  }, [collecting, loadSchemeStatus, ownSchemesKey]);
  if (!collecting || !loadSchemeStatus) return null;
  const isIn = (t) => !!submitted && submitted.includes(t.id);
  const inTeams = teams.filter(isIn);
  const outTeams = teams.filter((t) => !isIn(t));
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Schemes</h3>
      {submitted == null ? (
        <p className="pp-sub">Checking who has a scheme in...</p>
      ) : (
        <>
          <p className="pp-sub">{inTeams.length} of {teams.length} teams have submitted a scheme.</p>
          <p className="pp-sub" style={{ marginBottom: 2 }}><strong>Submitted</strong></p>
          <p className="pp-sub">{inTeams.length ? inTeams.map((t) => t.name).join(", ") : "Nobody yet."}</p>
          <p className="pp-sub" style={{ marginBottom: 2 }}><strong>Not yet</strong></p>
          <p className="pp-sub">{outTeams.length ? outTeams.map((t) => t.name).join(", ") : "Everybody is in."}</p>
          <p className="pp-sub" style={{ fontSize: 12 }}>This shows only WHO has a scheme in, never what they picked.</p>
        </>
      )}
    </div>
  );
}

export function CommManageRostersPanel({ state, onSwap, onMoveStarter, onSubmitScheme }) {
  const teams = periodTeams(state);
  const [teamId, setTeamId] = useState(teams[0] ? teams[0].id : "");
  const team = state.teams.find((t) => t.id === teamId);
  return (
    <div>
      <div className="pp-card">
        <label className="pp-label">Team</label>
        <select className="pp-select" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Choose a team...</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      {team && <MyTeamTab state={state} team={team} onSwap={(slot, benchIdx) => onSwap(team.id, slot, benchIdx)} onMoveStarter={(from, to, fill) => onMoveStarter(team.id, from, to, fill)} onSubmitScheme={onSubmitScheme} onRename={() => {}} />}
    </div>
  );
}

/* No Player Pool tab since 2026-12-11 (OQ-41, step #8c; Scott: "the commissioner should
 * also not have access to create players or mark them as out or IR ... adding in their own
 * random players may cause the live stat feed to not register the player"). The clock
 * refreshes the pool before every deal; adding, status, rename, restore and delete are a
 * site admin's, from Tools - the editor itself is src/components/playerPool.jsx. */


/**
 * How a week turns into standings points.
 *
 * This card replaced the Standings Cfg tab (OQ-13, 2026-09-08), when the ladder stopped
 * being a setting. It is one again since OQ-51 (Scott, 2026-12-20) - chosen when the
 * league is made and fixed at the first deal, on the Standings Points card above this
 * one - so the ladder here is READ from the league (currentStandingsPointsArray), the
 * same numbers finalize pays.
 *
 * It reads the LIVE config rather than restating DEFAULT_SCORING, so it cannot drift from
 * the boxes directly beneath it: change a rate, save, and this paragraph changes with it.
 *
 * docs/RULES.md section 7 is the same rules at length, and the Rules tab is the version
 * every manager sees. Change them together.
 */
export function CommScoringExplainer({ state }) {
  const cfg = Object.assign({}, DEFAULT_SCORING, state.scoringConfig);
  const teamCount = state.teams.length;
  const n = teamCount || state._meta?.maxTeams || 6;
  const kind = ladderKind(state);
  const ladder = currentStandingsPointsArray(state, n).join(", ");
  return (
    <div className="pp-card">
      <h3 className="pp-h3">How Scoring Works</h3>
      <p className="pp-sub">
        Two numbers come out of every week. A team's <strong>raw score</strong> is what its
        six starters put up; its <strong>standings points</strong> are what that finish is
        worth in the season table. Only the first is affected by the rates below.
      </p>
      <ul className="pp-rule-list">
        <li><strong>Only the six starters score.</strong> The bench never scores, whatever it puts up.</li>
        <li><strong>Yards convert by type</strong> - 1 point per {cfg.passYardsPerPoint} passing, 1 per {cfg.rushYardsPerPoint} rushing, 1 per {cfg.recYardsPerPoint} receiving. Every yard counts for the fraction of a point it earns, and the player's total is rounded once, to one decimal.</li>
        <li><strong>Touchdowns</strong> - {cfg.pointsPerPassTD} passing, {cfg.pointsPerRushTD} rushing, {cfg.pointsPerRecTD} receiving. Nothing else scores: no return yards, no two-point conversions, no fumble-recovery TDs.</li>
        <li><strong>The Coach</strong> scores his NFL team's result - {cfg.coachWin} for a Win, {cfg.coachTie} for a Tie, {cfg.coachLoss} for a Loss.</li>
      </ul>
      <h3 className="pp-h3" style={{ marginTop: 14 }}>Standings Points: {LADDER_LABELS[kind]}</h3>
      <p className="pp-sub">
        Teams are ranked by that week's raw score, and paid by where they finished. In a
        league of {n} teams this league pays <strong>{ladder}</strong> (1st {ARROW} last).
        {teamCount === 0 ? " That assumes a full league - the real ladder follows the teams in it at the first deal." : ""}
      </p>
      <ul className="pp-rule-list">
        <li><strong>Fixed once the first week is dealt.</strong> Every week of the season is paid the same way.</li>
        <li><strong>Ties share the higher value.</strong> Two teams level for 2nd are both 2nd and both paid the 2nd-place number; the next team is 4th.</li>
        <li><strong>The season table sums standings points, not raw scores.</strong> Three narrow wins beat one enormous one.</li>
        <li><strong>The playoff bracket is seeded off that total</strong>, with six tiebreakers behind it. The Rules tab lists them in order.</li>
      </ul>
    </div>
  );
}

export function CommScoringPanel({ state, onSave }) {
  /* Merged over the defaults, because a league whose config was stored before the
   * 2026-08-28 split has none of the per-category keys - and a missing value would make
   * its input uncontrolled. The engine falls back the same way when it scores. */
  /* A change saved mid-week waits for the next deal (OQ-41 step #10), so the boxes show
   * what is waiting - the last thing the commissioner saved - rather than snapping back. */
  const waiting = state._meta?.scoringNext || null;
  const [cfg, setCfg] = useState(
    Object.assign({}, DEFAULT_SCORING, deepClone(waiting || state.scoringConfig))
  );
  const inPlay = ["dealt", "schemes-processed", "stats"].includes(state.currentPeriod?.phase);
  return (
    <>
    <CommScoringExplainer state={state} />
    <div className="pp-card">
      <h3 className="pp-h3">Scoring Settings</h3>
      <p className="pp-sub">
        Yards convert per category - a passing yard and a rushing yard do not have to be
        worth the same. Each box below is "1 point per N yards", so a bigger number means
        that category is worth less.
      </p>
      {inPlay ? (
        <p className="pp-sub">
          A change takes effect with the next week dealt. This week keeps the scoring it
          was dealt under.
        </p>
      ) : null}
      {waiting ? <p className="pp-hint pp-hint-good">Saved. These values start with the next week dealt.</p> : null}
      <div className="pp-grid-2">
        <div className="pp-field"><label className="pp-label">1 pt per N passing yards</label><input className="pp-input" type="number" value={cfg.passYardsPerPoint} onChange={(e) => setCfg(Object.assign({}, cfg, { passYardsPerPoint: e.target.value }))} /></div>
        <div className="pp-field"><label className="pp-label">1 pt per N rushing yards</label><input className="pp-input" type="number" value={cfg.rushYardsPerPoint} onChange={(e) => setCfg(Object.assign({}, cfg, { rushYardsPerPoint: e.target.value }))} /></div>
        <div className="pp-field"><label className="pp-label">1 pt per N receiving yards</label><input className="pp-input" type="number" value={cfg.recYardsPerPoint} onChange={(e) => setCfg(Object.assign({}, cfg, { recYardsPerPoint: e.target.value }))} /></div>
      </div>
      <div className="pp-grid-2">
        <div className="pp-field"><label className="pp-label">Points per passing TD</label><input className="pp-input" type="number" value={cfg.pointsPerPassTD} onChange={(e) => setCfg(Object.assign({}, cfg, { pointsPerPassTD: e.target.value }))} /></div>
        <div className="pp-field"><label className="pp-label">Points per rushing TD</label><input className="pp-input" type="number" value={cfg.pointsPerRushTD} onChange={(e) => setCfg(Object.assign({}, cfg, { pointsPerRushTD: e.target.value }))} /></div>
        <div className="pp-field"><label className="pp-label">Points per receiving TD</label><input className="pp-input" type="number" value={cfg.pointsPerRecTD} onChange={(e) => setCfg(Object.assign({}, cfg, { pointsPerRecTD: e.target.value }))} /></div>
      </div>
      <div className="pp-grid-2">
        <div className="pp-field"><label className="pp-label">Coach Win</label><input className="pp-input" type="number" value={cfg.coachWin} onChange={(e) => setCfg(Object.assign({}, cfg, { coachWin: e.target.value }))} /></div>
        <div className="pp-field"><label className="pp-label">Coach Tie</label><input className="pp-input" type="number" value={cfg.coachTie} onChange={(e) => setCfg(Object.assign({}, cfg, { coachTie: e.target.value }))} /></div>
        <div className="pp-field"><label className="pp-label">Coach Loss</label><input className="pp-input" type="number" value={cfg.coachLoss} onChange={(e) => setCfg(Object.assign({}, cfg, { coachLoss: e.target.value }))} /></div>
      </div>
      <button className="pp-btn pp-btn-gold" onClick={() => onSave({
        passYardsPerPoint: Number(cfg.passYardsPerPoint) || DEFAULT_SCORING.passYardsPerPoint,
        rushYardsPerPoint: Number(cfg.rushYardsPerPoint) || DEFAULT_SCORING.rushYardsPerPoint,
        recYardsPerPoint: Number(cfg.recYardsPerPoint) || DEFAULT_SCORING.recYardsPerPoint,
        pointsPerPassTD: Number(cfg.pointsPerPassTD) || 0,
        pointsPerRushTD: Number(cfg.pointsPerRushTD) || 0,
        pointsPerRecTD: Number(cfg.pointsPerRecTD) || 0,
        /* Carried, not edited: these score stat lines recorded before the 2026-08-28
         * split and must keep the values those lines were entered under. */
        yardsPerPoint: Number(cfg.yardsPerPoint) || DEFAULT_SCORING.yardsPerPoint,
        pointsPerTD: Number(cfg.pointsPerTD) || 0,
        coachWin: Number(cfg.coachWin) || 0, coachTie: Number(cfg.coachTie) || 0, coachLoss: Number(cfg.coachLoss) || 0,
      })}>Save Scoring</button>
    </div>
    </>
  );
}

/**
 * Playoff settings - a week, a bracket size, and a ladder.
 *
 * THERE IS NO START PLAYOFFS BUTTON ANY MORE (OQ-16, 2026-09-07). It could not survive
 * the weekly cycle running on a clock: a league whose last regular week is 15 has its
 * week 16 rosters dealt to every team at 6am on the Tuesday, and by the time anyone is
 * awake to press a button, teams who missed the cut are holding lineups. So the league
 * nominates the week instead, and finalize seeds the bracket when it arrives - the same
 * whether the clock finalized the previous week or the commissioner did.
 *
 * Which makes an UNSET week the trap this panel exists to prevent, so it says so plainly
 * rather than leaving a quiet null to be discovered in December.
 */
export function CommPlayoffsPanel({ state, onSave, anyTime = false }) {
  const cfg = state.playoffConfig || {};
  const [startWeek, setStartWeek] = useState(cfg.startNflWeek == null ? "" : String(cfg.startNflWeek));
  const [bracketSize, setBracketSize] = useState(cfg.bracketSize || 4);
  const [advText, setAdvText] = useState((cfg.advancement || defaultAdvancement(cfg.bracketSize || 4)).join(", "));
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  if (cfg.started) {
    return (
      <div className="pp-card">
        <h3 className="pp-h3">Playoff Settings</h3>
        <p className="pp-sub">
          The playoffs are under way - {cfg.bracketSize} teams, {(cfg.advancement || []).join(" -> ")}.
          These settings are locked for the season, so the bracket cannot be re-cut around
          teams already playing in it.
        </p>
      </div>
    );
  }

  const parsedAdv = advText.split(",").map((s) => Number(s.trim())).filter((n) => !isNaN(n) && n > 0);
  const span = playoffWeekSpan(Number(startWeek), parsedAdv);
  const currentWeek = state._meta ? state._meta.nflWeek : null;

  const save = () => {
    setSaved(false);
    const result = savePlayoffSettings(state, {
      startNflWeek: startWeek,
      bracketSize: Number(bracketSize),
      advancement: parsedAdv,
    });
    if (result && result.error) { setError(result.error); return; }
    setError(null);
    setSaved(true);
    /* Only the three settings since 2026-12-11 (OQ-41 step #10) - the server checks them
     * again and writes nothing else. */
    onSave({
      startNflWeek: result.playoffConfig.startNflWeek,
      bracketSize: result.playoffConfig.bracketSize,
      advancement: result.playoffConfig.advancement,
    });
  };
  /* EVERYTHING here is fixed once Week 1 is dealt (OQ-51, Scott 2026-12-20: "a team that
   * was in playoffs or on the outside looking in could potentially be in or out with an
   * edit"). The one exception is a start week that was never set - unset means the
   * playoffs never start (OQ-16) - which may still be set, once, with the bracket as it
   * stands. The server refuses the same. A site admin (anyTime) can change all of it. */
  const started = !anyTime && !isSeasonOpening(state);
  const weekFixed = started && cfg.startNflWeek != null;
  const bracketFixed = started;

  if (weekFixed) {
    const fixedSpan = playoffWeekSpan(cfg.startNflWeek, cfg.advancement || []);
    return (
      <div className="pp-card">
        <h3 className="pp-h3">Playoff Settings</h3>
        <p className="pp-sub">
          Top <strong>{cfg.bracketSize}</strong> make the playoffs, starting in <strong>NFL week {cfg.startNflWeek}</strong>,
          advancing {(cfg.advancement || []).join(" " + ARROW + " ")}.
          {fixedSpan ? " That is " + fixedSpan.rounds + " round" + (fixedSpan.rounds === 1 ? "" : "s") + " of football." : ""}
        </p>
        <p className="pp-sub" style={{ margin: 0 }}>
          Fixed for the season now that the first week has been dealt, so nobody is moved in or out
          of the playoffs by a change partway through.
        </p>
      </div>
    );
  }

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Playoff Settings</h3>
      <p className="pp-sub">
        Set these once and the playoffs run themselves. When the season reaches the week
        below, the bracket is seeded from the standings and only those teams are dealt a
        roster - there is nothing to press on the day.
      </p>

      {cfg.startNflWeek == null ? (
        <p className="pp-warn">
          No playoff week is set, so this league will keep playing regular weeks and the
          playoffs will never start. Pick the NFL week they should begin.
        </p>
      ) : null}

      <div className="pp-field">
        <label className="pp-label">Playoffs start in NFL week</label>
        <input
          className="pp-input" type="number" min="1" max="23" value={startWeek} disabled={weekFixed}
          onChange={(e) => { setStartWeek(e.target.value); setSaved(false); }}
        />
        <p className="pp-sub">
          {started
            ? "The season has started without a playoff week, so you can still set one - once. "
            : "Fixed once the first week is dealt. "}
          The week of the NFL season, not this league's own count.
          {currentWeek ? " The league is playing NFL week " + currentWeek + " right now." : ""}
        </p>
      </div>

      <div className="pp-field">
        <label className="pp-label">Teams making the playoffs</label>
        <input
          className="pp-input" type="number" min="1" value={bracketSize} disabled={bracketFixed}
          onChange={(e) => {
            const n = Number(e.target.value) || 1;
            setBracketSize(e.target.value);
            setAdvText(defaultAdvancement(n).join(", "));
            setSaved(false);
          }}
        />
        <p className="pp-sub">
          {bracketFixed ? "Fixed for the season now that the first week has been dealt. " : ""}
          The top N by season standings. This league has {state.teams.length} team{state.teams.length === 1 ? "" : "s"}.
        </p>
      </div>

      <div className="pp-field">
        <label className="pp-label">How teams advance</label>
        <input
          className="pp-input" value={advText} disabled={bracketFixed}
          onChange={(e) => { setAdvText(e.target.value); setSaved(false); }}
        />
        <p className="pp-sub">
          Teams left after each round, ending at 1 - the champion. Eight teams playing down
          to a winner is 8, 4, 2, 1.
        </p>
      </div>

      {/* The arithmetic Scott did by hand when he set the rule: 8, 4, 2, 1 is three weeks
          of football, not four, because nobody plays a round to stay champion. Showing the
          weeks is the only way a commissioner sees a bracket run off the end of the season
          before it actually does. */}
      {span ? (
        <p className={span.lastWeek > 18 ? "pp-warn" : "pp-sub"}>
          {span.rounds} round{span.rounds === 1 ? "" : "s"} of football:
          {" NFL week" + (span.firstWeek === span.lastWeek ? " " + span.firstWeek : "s " + span.firstWeek + " to " + span.lastWeek) + "."}
          {span.lastWeek > 18
            ? " That runs past week 18, the end of the regular season - the NFL's own playoffs are on by then and most of these players will not be playing."
            : ""}
        </p>
      ) : null}

      {error ? <p className="pp-warn">{error}</p> : null}
      <button className="pp-btn pp-btn-gold" onClick={save}>Save Playoff Settings</button>
      {saved && !error ? <p className="pp-sub">Saved.</p> : null}
    </div>
  );
}


/**
 * Delete the league itself (OQ-18, 2026-09-08).
 *
 * THE ONLY PANEL IN THIS TAB since Reset League was removed on 2026-09-08 - see OQ-18's
 * follow-up. Reset stood beside it for a day, offered as the gentler option for a
 * commissioner who only wanted to start the season over; it could not do that job (it
 * threw the season away rather than archiving it) and it failed outright in any league a
 * manager had joined. Starting the next season is OQ-2's archive, still unbuilt.
 *
 * This one removes the league: its teams, every week ever played in it, and every
 * invitation and membership pointing at it. Nobody who was in it can reach it
 * afterwards, and there is no undo - so the panel says the number of teams and finished
 * weeks about to go, and asks for the league's own NAME rather than a stock phrase. A
 * commissioner with three test leagues open in three tabs should not be able to delete
 * the wrong one by typing the same words in the wrong tab.
 */
export function CommDeleteLeaguePanel({ state, onDeleteLeague }) {
  const [error, setError] = useState(null);
  const name = state.leagueName || "";
  const teams = state.teams.length;
  const weeks = state.weeklyResults.length;

  const remove = async () => {
    setError(null);
    const r = await onDeleteLeague(name);
    if (!r || r.ok === false) setError(r?.message || "Could not delete that league.");
  };

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Delete League</h3>
      <p className="pp-sub">
        Deletes <strong>{name}</strong> and everything in it - {teams} team{teams === 1 ? "" : "s"},
        {" "}{weeks} finished week{weeks === 1 ? "" : "s"}, the player pool, the settings, and every
        invitation. Everyone else in the league loses it too, and it does not go to a bin: there is
        no way to bring it back.
      </p>
      {error ? <p className="pp-warn">{error}</p> : null}
      <TypedConfirm
        phrase={name}
        label="Delete League"
        confirmLabel="Delete This League Forever"
        onConfirm={remove}
      />
    </div>
  );
}

export function CommInvitePanel(props) {
  /* At a table an invite is for a SEAT (issue #75): whoever redeems it sits down with a
   * team of their own, so there is no team to pick, and one invite serves everybody. */
  return (
    <>
      {isTable(props.state) ? <TableInvitePanel {...props} /> : <SeasonInvitePanel {...props} />}
      <CoCommissionerCard state={props.state} myTeamId={props.myTeamId} onName={props.onNameCoCommissioner} />
    </>
  );
}

/**
 * NAME A CO-COMMISSIONER (Scott, 2026-12-17). There are no commissioner invites any more:
 * a co-commissioner is somebody already playing, and keeps their team. It is also step one
 * of stepping down - the co-commissioner then hands the old commissioner's team to
 * somebody new, and the old commissioner is out (handOverTeam, server/operations.js).
 */
function CoCommissionerCard({ state, myTeamId, onName }) {
  const [teamId, setTeamId] = useState("");
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!onName) return null;
  const others = state.teams.filter((t) => t.id !== myTeamId);
  const name = async () => {
    const team = others.find((t) => t.id === teamId);
    if (!team || !globalThis.confirm?.("Make " + team.name + "'s manager a co-commissioner?\n\nThey keep their team and get every commissioner power you have.")) return;
    setBusy(true); setMsg(null);
    const r = await onName(teamId);
    setBusy(false);
    setMsg(r && r.ok !== false
      ? { good: true, text: team.name + "'s manager is now a co-commissioner." }
      : { good: false, text: r?.message || r?.error || "That did not work." });
    if (r && r.ok !== false) setTeamId("");
  };
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Name a Co-Commissioner</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>
        Pick someone already playing. They keep their team and get every commissioner power.
        Want to step down? Name a co-commissioner first - then they hand your team to someone
        new, and you are out of the league.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select className="pp-select" style={{ flex: 1, minWidth: 160 }} value={teamId} disabled={busy} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Select a team...</option>
          {others.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="pp-btn pp-btn-sm" disabled={busy || !teamId} onClick={name}>Make Co-Commissioner</button>
      </div>
      {msg ? <div className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")}>{msg.text}</div> : null}
    </div>
  );
}

function TableInvitePanel({ state, invites, onCreateInvite, onRevokeInvite }) {
  const [issued, setIssued] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  const issue = async () => {
    setError(null); setIssued(null); setCopied(false);
    const r = await onCreateInvite(null, "manager");
    if (!r || r.ok === false) { setError(r?.message || "Could not create that invite."); return; }
    setIssued(r.code);
  };
  const link = issued ? (globalThis.location?.origin ?? "") + "/join/" + issued : "";

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Invite Players</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>
        One invite for the whole league: paste it in the group chat. Everyone who redeems it
        joins with a team of their own, in from the next week dealt. Your league holds{" "}
        {tableSeats(state)} teams -{" "}
        <strong>{spotsOpen(state) === 0 ? "it's full" : spotsOpen(state) === 1 ? "1 spot open" : spotsOpen(state) + " spots open"}</strong>.
        A spot opens when a team leaves or you remove one - sitting out keeps a team's spot.
      </p>
      <button className="pp-btn pp-btn-gold" onClick={issue}>Create Invite</button>
      {error ? <div className="pp-hint pp-hint-bad">{error}</div> : null}
      {issued ? (
        <div style={{ marginTop: 12 }}>
          <div className="pp-hint pp-hint-good">Copy this now - it is shown once. Lost it? Just make another.</div>
          <div className="pp-input" style={{ margin: "6px 0", fontFamily: "var(--font-mono)", letterSpacing: "0.06em" }}>{issued}</div>
          <div className="pp-input" style={{ marginBottom: 6, fontSize: 11, wordBreak: "break-all" }}>{link}</div>
          <button
            className="pp-btn pp-btn-sm"
            onClick={async () => {
              try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
            }}
          >
            {copied ? "Copied" : "Copy Link"}
          </button>
        </div>
      ) : null}

      <h3 className="pp-h3" style={{ marginTop: 18 }}>Outstanding Invites</h3>
      {(invites ?? []).length === 0 ? (
        <p className="pp-sub">None yet.</p>
      ) : (
        (invites ?? []).map((i) => (
          <div key={i.id} className="pp-roster-slot">
            <div style={{ flex: 1 }}>
              <span style={{ fontFamily: "var(--font-mono)" }}>{i.ref}</span>
              <span className="pp-roster-slot-meta">
                {"  " + (i.role === "commissioner" ? "co-commissioner" : "a player") + "  -  used " + i.uses + (i.maxUses ? " of " + i.maxUses : " times")}
              </span>
            </div>
            {i.revoked ? <Tag>revoked</Tag> : (
              <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={() => onRevokeInvite(i.id)}>Revoke</button>
            )}
          </div>
        ))
      )}
    </div>
  );
}

/* OQ-35: a season fills up the way a table does. The main invite is ONE link for the
 * group chat; everyone who redeems it names a team of their own, until Week 1 is dealt or
 * the league has SEASON_TEAMS_MAX teams. The team-specific invite survives below it for
 * the one job only it can do - handing an existing team to a new manager. There is no
 * commissioner invite since 2026-12-17: a co-commissioner is named from inside the league
 * (CoCommissionerCard).
 *
 * The "Join Codes (the old way)" section that used to close this panel is gone: it said
 * codes "still work", and they were retired in 20260820000000_retire_join_codes.sql. */
function SeasonInvitePanel({ state, invites, onCreateInvite, onRevokeInvite }) {
  const [teamId, setTeamId] = useState("");
  const [issued, setIssued] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const open = isSeasonOpening(state);
  const full = state.teams.length >= maxTeamsOf(state);

  const issue = async (forTeam, forRole) => {
    setError(null); setIssued(null); setCopied(false);
    const r = await onCreateInvite(forTeam, forRole);
    if (!r || r.ok === false) { setError(r?.message || "Could not create that invite."); return; }
    setIssued(r.code);
  };

  const link = issued ? (globalThis.location?.origin ?? "") + "/join/" + issued : "";

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Invite Players</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>
        One link for the whole league: paste it in the group chat. Everyone who opens it
        signs in with their email, names their team, and is in - up to {maxTeamsOf(state)} teams.
        {" " + state.teams.length + " of " + maxTeamsOf(state) + " so far."}
        {!open
          ? " The season has started, so the link no longer makes new teams - it closed when the first week was dealt."
          : full ? " The league is full, so it will turn people away." : " It stops taking new teams once the first week is dealt."}
      </p>
      <button className="pp-btn pp-btn-gold" onClick={() => issue(null, "manager")}>Create Invite Link</button>
      {error ? <div className="pp-hint pp-hint-bad">{error}</div> : null}

      {issued ? (
        <div style={{ marginTop: 12 }}>
          {/* Shown ONCE. There is no route that reads a code back - which is safe here
              precisely because reissuing costs nothing. Said plainly so nobody closes
              the tab expecting to find it again. */}
          <div className="pp-hint pp-hint-good">
            Copy this now - it is shown once. Lost it? Just make another.
          </div>
          <div className="pp-input" style={{ margin: "6px 0", fontFamily: "var(--font-mono)", letterSpacing: "0.06em" }}>{issued}</div>
          <div className="pp-input" style={{ marginBottom: 6, fontSize: 11, wordBreak: "break-all" }}>{link}</div>
          <button
            className="pp-btn pp-btn-sm"
            onClick={async () => {
              try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
            }}
          >
            {copied ? "Copied" : "Copy Link"}
          </button>
        </div>
      ) : null}

      <h3 className="pp-h3" style={{ marginTop: 18 }}>Outstanding Invites</h3>
      {(invites ?? []).length === 0 ? (
        <p className="pp-sub">None yet.</p>
      ) : (
        (invites ?? []).map((i) => (
          <div key={i.id} className="pp-roster-slot">
            <div style={{ flex: 1 }}>
              <span style={{ fontFamily: "var(--font-mono)" }}>{i.ref}</span>
              <span className="pp-roster-slot-meta">
                {"  " + (i.role === "commissioner"
                  ? "commissioner"
                  : i.teamId ? (state.teams.find((t) => t.id === i.teamId)?.name ?? "a team") : "join link")}
                {"  -  used " + i.uses + (i.maxUses ? " of " + i.maxUses : " times")}
              </span>
            </div>
            {i.revoked ? <Tag>revoked</Tag> : (
              <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={() => onRevokeInvite(i.id)}>Revoke</button>
            )}
          </div>
        ))
      )}

      <h3 className="pp-h3" style={{ marginTop: 18 }}>Hand a Team to Someone New</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>
        Rarely needed - a manager quit and a buddy is taking over. When they accept, the team
        is theirs: the old manager is out of the league, and the team keeps its record. One
        person per invite. Handing over your own team? Name a co-commissioner first.
      </p>
      <div className="pp-field">
        <label className="pp-label">Which Team</label>
        <select className="pp-select" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Select a team...</option>
          {state.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      <button
        className="pp-btn pp-btn-sm"
        disabled={!teamId}
        onClick={() => issue(teamId, "manager")}
      >
        Create This Invite
      </button>
    </div>
  );
}

/* "Enter Stats" arrived here from the Rosters hub (issues #29, #30). It belongs with Deal
 * and Process Schemes: they are the three steps of the same commissioner-driven week, and
 * Finalize - the step that ends the week - is on this panel. It leads the list, and it is
 * the sub-tab this screen opens on while a week is live, so it is FEWER taps away than it
 * was as the third sub-tab of Rosters, not more. */
/* ISSUE #24. Ten flat sub-tabs in no particular order, with no sign that only one of
 * them matters yet. This is the order written down, on the screen, ticking itself off -
 * and it removes itself the moment the first week is dealt, so it is scaffolding rather
 * than furniture. Nothing here can act.
 *
 * The "Open" button on each line is GONE (Scott, 2026-09-08, OQ-23): it jumped to a
 * sub-tab rendered far below the checklist, so following the list meant five trips down
 * the page and back. The steps are laid out in this order down the setup screen itself
 * now, so the checklist is a map of what is below it rather than a set of links. Keep it
 * inert: if a line here ever needs a button, the panel it points at is on the same page
 * and should simply move next to it instead. */
/* OQ-41: the NFL week a season made since 2026-12-01 starts in, or null for an older
 * league, whose commissioner deals Week 1 himself. */
export const seasonStartOf = (state) => (state && state._meta && state._meta.seasonStartWeek) || null;
const maxTeamsOf = (state) => (state && state._meta && state._meta.maxTeams) || SEASON_TEAMS_MAX;

/**
 * When a season starts, and how many teams it takes (Scott, 2026-11-30). The clock deals
 * Week 1 at 6am Tuesday of the start week to whoever has joined, if that is at least 2;
 * with fewer it moves the start back a week itself. Here the commissioner can move it
 * later - to wait for everybody - until the first deal. The server holds every rule
 * (setSeasonStart); this only offers what it will allow.
 */
export function CommSeasonStartPanel({ state, onSave, loadStartWeeks }) {
  const start = seasonStartOf(state);
  const [weeks, setWeeks] = useState(null);
  const [week, setWeek] = useState(start);
  const [cap, setCap] = useState(maxTeamsOf(state));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setWeek(start); }, [start]);
  useEffect(() => { setCap(maxTeamsOf(state)); }, [state]);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(loadStartWeeks?.()).then((r) => {
      if (!cancelled) setWeeks(r && r.ok ? r.weeks || [] : []);
    });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choices = [...new Set([start, ...(weeks || [])])].filter((w) => w >= start).sort((a, b) => a - b);
  /* A Weekly league (2026-12-01) starts the same way. Its limit is the league size on the
   * Players screen, and what counts is who would be dealt in - not a member sitting out. */
  const table = isTable(state);
  const joined = table ? periodTeamIds(state).length : state.teams.length;
  const most = table ? tableSeats(state) : maxTeamsOf(state);
  const changed = week !== start || (!table && cap !== maxTeamsOf(state));
  const save = async () => {
    setBusy(true);
    await onSave?.(week !== start ? week : null, !table && cap !== maxTeamsOf(state) ? cap : null);
    setBusy(false);
  };
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Start Week</h3>
      {table ? (
        <p className="pp-sub">
          Your league starts in <strong>Week {start}</strong>, the same week the NFL is playing:
          the first week is dealt automatically at <strong>6am Tuesday</strong> to everyone who is in
          by then - {joined} of {most} so far. It needs at least 2;
          with fewer it moves to the next week by itself. After that, people keep joining and
          get in between weeks, as always.
        </p>
      ) : (
        <p className="pp-sub">
          Your league starts in <strong>Week {start}</strong>, the same week the NFL is playing:
          rosters are dealt automatically at <strong>6am Tuesday</strong> to every team that has
          joined by then - {joined} of {most} so far. It needs at least 2; with fewer
          it moves to the next week by itself. To wait for more teams, move the start later. Once
          Week {start} is dealt the start is fixed and nobody else can join.
        </p>
      )}
      {/* Scott, 2026-12-01: tell the commissioner they have not filled what they chose, and
        * that they can push the start back. */}
      {joined < most ? (
        <div className="pp-hint" style={{ marginBottom: 10 }}>
          <strong>Only {joined} of the {most} {table ? "players" : "teams"} you chose {joined === 1 ? "is" : "are"} in so far.</strong>{" "}
          {table
            ? "The league starts anyway with whoever is in, and the rest can join any later week - or move the start later to wait for them."
            : "The league starts anyway with whoever has joined - or move the start later to wait for the rest."}
        </div>
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div className="pp-field" style={{ marginBottom: 0 }}>
          <label className="pp-label" htmlFor="comm-start-week">Starts In</label>
          <select id="comm-start-week" className="pp-select" value={week} disabled={busy} onChange={(e) => setWeek(Number(e.target.value))}>
            {choices.map((w) => <option key={w} value={w}>Week {w}</option>)}
          </select>
        </div>
        {table ? null : <div className="pp-field" style={{ marginBottom: 0 }}>
          <label className="pp-label" htmlFor="comm-max-teams">Number Of Teams</label>
          <select id="comm-max-teams" className="pp-select" value={cap} disabled={busy} onChange={(e) => setCap(Number(e.target.value))}>
            {Array.from({ length: SEASON_TEAMS_MAX - 1 }, (_, i) => i + 2).filter((n) => n >= joined).map((n) => (
              <option key={n} value={n}>{n} teams</option>
            ))}
          </select>
        </div>}
        <button className="pp-btn pp-btn-gold" disabled={!changed || busy} onClick={save}>{busy ? "Saving..." : "Save"}</button>
      </div>
    </div>
  );
}

export function CommSetupChecklist({ state }) {
  /* A table's setup is shorter (issue #75): its teams arrive by people redeeming the
   * invite, so "add your teams" and "invite the managers" are one step, and it has no
   * playoffs to schedule. */
  if (isTable(state)) return <TableSetupChecklist state={state} />;
  const start = seasonStartOf(state);
  const steps = start ? [
    { done: state.teams.length > 1, label: "Invite your league", note: "Send one invite link - everyone who opens it names their own team, up to " + maxTeamsOf(state) + "." },
    {
      done: state.playoffConfig && state.playoffConfig.startNflWeek != null,
      label: "Set when the playoffs start",
      note: "The playoffs will not start on their own until this league picks a week.",
    },
    {
      done: false,
      label: "Week " + start + " deals itself",
      note: "Your first week. 6am Tuesday of NFL Week " + start + ", to every team in by then. Move the start below if you want to wait for more.",
    },
  ] : [
    /* OQ-35: the commissioner's own team is there from the start, so "done" is a second
     * team - somebody came in through the link. */
    { done: state.teams.length > 1, label: "Invite your league", note: "Send one invite link - everyone who opens it names their own team, up to " + SEASON_TEAMS_MAX + "." },
    /* No "Set the NFL week" step since 2026-12-11 (OQ-41, #8c): a site admin sets it, from
     * Tools, before dealing this league's first week. */
    /* A REAL STEP, not a nicety. Since OQ-16 there is no Start Playoffs button: a league
     * that never nominates a week plays regular weeks until the schedule runs out and
     * never reaches a champion. Unticked here is the only warning before December. */
    {
      done: state.playoffConfig && state.playoffConfig.startNflWeek != null,
      label: "Set when the playoffs start",
      note: "The playoffs will not start on their own until this league picks a week.",
    },
    /* No Deal button since 2026-12-10 (OQ-41). A league with a start week deals itself;
     * one made before start weeks existed is dealt by a site admin. */
    { done: false, label: periodLabel(state.currentPeriod) + " is dealt for you", note: "Every team gets a fresh random 12-player roster. A Week to Week admin deals this league's first week." },
  ];
  const intro = start
    ? "Three steps, in the order they appear below. This league runs itself from the first deal on - this disappears once Week " + start + " is dealt."
    : "Three steps to a running league, in the order they appear below. Scroll down and fill them in - this disappears once the first week is dealt.";
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Setting up</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>{intro}</p>
      {steps.map((st, i) => (
        <div key={i} className="pp-checkstep">
          <span className={"pp-checkbox" + (st.done ? " done" : "")}>{st.done ? "x" : String(i + 1)}</span>
          <div style={{ flex: 1 }}>
            <div className="pp-checkstep-label">{st.label}</div>
            <div className="pp-sub">{st.note}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The whole of setting up a league, on one screen.
 *
 * Scott, 2026-09-07: "id like to see those as part of the set up when creating the league
 * so that the league commissioner can set up the league in full right away rather than
 * follow the set up, then have to browse the commissioner tabs to look at the settings
 * for scoring, playoffs, and standings points configuration."
 *
 * Scott, 2026-09-08 (OQ-23): "essentially im looking for all of the intital settings in
 * one screen like it is that needs to be filled out and completed. basically just remove
 * the open buttons and just allow the commish to scroll the page filling out the
 * settings."
 *
 * So EVERY panel a new league needs is rendered here now, not only the settings ones.
 * They are the SAME components the sub-tabs render - not copies - so a change to any of
 * them shows up in both places and neither can drift from the other.
 *
 * THERE WERE THREE SETTINGS PANELS until 2026-09-08. Standings points stopped being
 * configurable (OQ-13, issue #48) and the panel became the explanation at the top of
 * CommScoringPanel, so a commissioner setting up still reads what the ladder pays - he
 * just cannot change it any more.
 *
 * ORDER IS THE CHECKLIST'S ORDER, which is the point of the change: teams, invites, the
 * NFL week, the playoff week, then the deal at the bottom. Playoffs lead the settings
 * group because they are the one with a consequence for leaving them alone - the scoring
 * rates have defaults that play perfectly well, and the playoff week does not. Lineup
 * lock and automation follow, as the two rules a league can leave exactly as they are.
 *
 * There is no deal card at the foot any more (OQ-41, 2026-12-10): the first week deals
 * itself at its start week, or a site admin deals it from the console's Tools tab.
 */
function TableSetupChecklist({ state }) {
  const seated = periodTeamIds(state).length;
  const start = seasonStartOf(state);
  /* A table with a start week (2026-12-01) deals itself, as a season does. */
  const steps = start ? [
    {
      done: state.teams.filter((t) => seatOf(state, t.id) !== SEAT.LEFT).length > 1,
      label: "Invite players to your league",
      note: "One invite for everybody. Each person who redeems it joins with a team of their own. Your league holds up to " + tableSeats(state) + " teams.",
    },
    {
      done: false,
      label: "Week " + start + " deals itself",
      note: "6am Tuesday of NFL Week " + start + ", to everyone in by then - " + seated + " so far. It needs at least " + TABLE_MIN_PLAYERS + "; move the start below if you want to wait for more.",
    },
  ] : [
    {
      done: state.teams.filter((t) => seatOf(state, t.id) !== SEAT.LEFT).length > 1,
      label: "Invite players to your league",
      note: "One invite for everybody. Each person who redeems it joins with a team of their own. Your league holds up to " + tableSeats(state) + " teams.",
    },
    { done: !!(state._meta && state._meta.nflWeek), label: "Set the NFL week", note: "Optional - it is what the stats pull reads from." },
    {
      done: false,
      label: "The first week is dealt for you",
      note: (seated >= TABLE_MIN_PLAYERS
        ? seated + " players in. Everyone in gets a fresh 12-player roster."
        : "A week needs at least " + TABLE_MIN_PLAYERS + " players in - you and one more.") + " A Week to Week admin deals this league's first week.",
    },
  ];
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Setting up your table</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>
        {steps.length === 2 ? "Two" : "Three"} steps, in the order they appear below. This disappears once the first week is
        dealt; from then on players come and go between weeks.
      </p>
      {steps.map((st, i) => (
        <div key={i} className="pp-checkstep">
          <span className={"pp-checkbox" + (st.done ? " done" : "")}>{st.done ? "x" : String(i + 1)}</span>
          <div style={{ flex: 1 }}>
            <div className="pp-checkstep-label">{st.label}</div>
            <div className="pp-sub">{st.note}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CommSetupScreen(props) {
  return (
    <>
      <CommSetupChecklist state={props.state} />
      {/* The invite comes first since OQ-35: it is how a season fills up, and the teams
        * below are the people who have come in through it. */}
      <CommInvitePanel
        state={props.state}
        invites={props.invites}
        onCreateInvite={props.onCreateInvite}
        onRevokeInvite={props.onRevokeInvite}
        onNameCoCommissioner={props.onNameCoCommissioner}
        myTeamId={props.myTeamId}
      />
      {isTable(props.state) ? null : (
        <CommTeamsPanel
          state={props.state}
          onAddTeam={props.onAddTeam}
          onRenameTeam={props.onRenameTeam}
          onRemoveTeam={props.onRemoveTeam}
        />
      )}
      {isTable(props.state) ? (
        <TableSeatsPanel state={props.state} onSetSeat={props.onSetSeat} onRenameTeam={props.onRenameTeam} lobbyOps={props.lobbyOps} myTeamId={props.myTeamId} />
      ) : null}
      {seasonStartOf(props.state)
        ? <CommSeasonStartPanel state={props.state} onSave={props.onSetSeasonStart} loadStartWeeks={props.loadStartWeeks} />
        : null}
      <div className="pp-card">
        <h3 className="pp-h3">League settings</h3>
        <p className="pp-sub">
          Set the league up in full now. Every one of them is also under its own tab once
          the first week is dealt.{" "}
          {isTable(props.state)
            ? "Scoring changes from the next week dealt."
            : <><strong>The standings points and the playoff settings are fixed once the first week is dealt</strong>, so every team plays the whole season under the same rules. Scoring changes from the next week dealt.</>}
        </p>
      </div>
      {isTable(props.state) ? null : <StandingsLadderPanel state={props.state} onSave={props.onSaveStandingsLadder} />}
      {isTable(props.state) ? null : <CommPlayoffsPanel state={props.state} onSave={props.onSavePlayoffSettings} />}
      <CommScoringPanel state={props.state} onSave={props.onSaveScoring} />
      <CommTimeZonePanel state={props.state} onSetTimeZone={props.onSetTimeZone} />
      <CommNotifyPanel state={props.state} onSetNotifyMembers={props.onSetNotifyMembers} />
    </>
  );
}

export function CommissionerTab(props) {
  const midWeek = props.state.currentPeriod.phase !== "pre-deal";
  /* Null, not a tab. It falls through to `openSub` below so the right thing is open at
   * each stage of a league's life without an effect watching the phase: nothing while the
   * setup screen is up, Enter Stats the moment a week is live, Teams for a commissioner
   * sitting between weeks. Clicking a tab pins it and the fallback stops applying. */
  const [sub, setSub] = useState(null);
  /* Only before the very first deal. A league in week 6 sitting at pre-deal is a
   * commissioner between weeks, not a commissioner setting up. */
  const setupPhase = !midWeek && isSeasonOpening(props.state);
  /* While the setup screen is up it IS the page (OQ-23), so the sub-tabs are only the
   * panel it does NOT hold (Player Pool was the other, until 2026-12-11). Teams, Invite, Weeks, Scoring and Playoffs are all above,
   * and listing them here would render each of them on the page twice. */
  /* A table (issue #75) has Seats where a season has Teams - people sit down rather than
   * being typed in - and no Playoffs. */
  const table = isTable(props.state);
  const subs = setupPhase
    ? ["delete"]
    : table
      ? ["seats", "weeks", "roster-mgmt", "scoring", "invite", "delete"]
      : ["teams", "weeks", "roster-mgmt", "scoring", "playoffs", "invite", "delete"];
  /* No Enter Stats tab since 2026-12-11 (OQ-41, step #8b; Scott: "stats are auto, kyle and
   * I if we need to adjust a stat have the power in our admin tools, the commissioners do
   * not"). The feed fills the stats, the clock finalizes, and the locks, Pull Stats,
   * Finalize and the live-numbers switch are on the admin console's Tools tab. The
   * commissioner reads the week's numbers on the Week tab like everybody else. */
  const openSub = sub || (setupPhase ? null : (table ? "seats" : "teams"));
  const labels = { teams: "Teams", seats: "Players", weeks: "Weeks", "roster-mgmt": "Manage Rosters", scoring: "Scoring", playoffs: "Playoffs", invite: "Invite", delete: "Delete League" };
  return (
    <div>
      {setupPhase ? (
        <CommSetupScreen
          state={props.state}
          onSetSeasonStart={props.onSetSeasonStart}
          loadStartWeeks={props.loadStartWeeks}
          onAddTeam={props.onAddTeam}
          onRenameTeam={props.onRenameTeam}
          onRemoveTeam={props.onRemoveTeam}
          invites={props.invites}
          onCreateInvite={props.onCreateInvite}
          onRevokeInvite={props.onRevokeInvite}
          onSavePlayoffSettings={props.onSavePlayoffSettings}
          onSaveScoring={props.onSaveScoring}
          onSaveStandingsLadder={props.onSaveStandingsLadder}
          onSetNotifyMembers={props.onSetNotifyMembers}
          onSetTimeZone={props.onSetTimeZone}
          onSetSeat={props.onSetSeat}
          lobbyOps={props.lobbyOps}
          myTeamId={props.myTeamId}
          onNameCoCommissioner={props.onNameCoCommissioner}
        />
      ) : null}
      <CommSchemeStatusPanel state={props.state} loadSchemeStatus={props.loadSchemeStatus} />
      <div className="pp-subnav">
        {subs.map((s) => <button key={s} className={"pp-subnav-btn" + (openSub === s ? " active" : "")} onClick={() => setSub(s)}>{labels[s]}</button>)}
      </div>
      {openSub === "seats" && <TableSeatsPanel state={props.state} onSetSeat={props.onSetSeat} onRenameTeam={props.onRenameTeam} lobbyOps={props.lobbyOps} myTeamId={props.myTeamId} />}
      {openSub === "teams" && <CommTeamsPanel state={props.state} onAddTeam={props.onAddTeam} onRenameTeam={props.onRenameTeam} onRemoveTeam={props.onRemoveTeam} />}
      {openSub === "weeks" && <CommWeeksPanel state={props.state} onSetNotifyMembers={props.onSetNotifyMembers} onSetTimeZone={props.onSetTimeZone} />}
      {openSub === "roster-mgmt" && <CommManageRostersPanel state={props.state} onSwap={props.onSwap} onMoveStarter={props.onMoveStarter} onSubmitScheme={props.onSubmitScheme} />}
      {openSub === "scoring" && !table && <StandingsLadderPanel state={props.state} onSave={props.onSaveStandingsLadder} />}
      {openSub === "scoring" && <CommScoringPanel state={props.state} onSave={props.onSaveScoring} />}
      {openSub === "playoffs" && <CommPlayoffsPanel state={props.state} onSave={props.onSavePlayoffSettings} />}
      {openSub === "invite" && <CommInvitePanel state={props.state} invites={props.invites} onCreateInvite={props.onCreateInvite} onRevokeInvite={props.onRevokeInvite} onNameCoCommissioner={props.onNameCoCommissioner} myTeamId={props.myTeamId} />}
      {openSub === "delete" && <CommDeleteLeaguePanel state={props.state} onDeleteLeague={props.onDeleteLeague} />}
    </div>
  );
}

/* ================================== App ==================================== */
