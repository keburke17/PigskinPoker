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
  seatsTaken,
  tableSeats,
  LINEUP_LOCK,
  POSITIONS,
  deepClone,
  defaultAdvancement,
  firstKickoff,
  formatKickoff,
  kickoffsFor,
  lineupLockMode,
  playoffWeekSpan,
  savePlayoffSettings,
  advanceDeadlineWords,
  autoAdvanceWeek,
  autoProcessSchemes,
  leagueEmailOn,
  leagueTimeZone,
  schemeDeadlineWords,
  periodLabel,
  periodTitle,
  periodTeamIds,
  periodTeams,
  standingsPointsArray,
  ARROW,
} from "../engine/index.js";
import { MyTeamTab } from "./MyTeamTab.jsx";
import { ConfirmButton, EmptyState, ErrorBanner, SuitBadge, Tag, TypedConfirm } from "./atoms.jsx";
import { LiveStatsTab } from "./stats.jsx";

export function CommTeamsPanel({ state, onAddTeam, onRenameTeam, onRemoveTeam }) {
  const [newName, setNewName] = useState("");
  /* OQ-35: teams normally arrive by people redeeming the invite link and naming their
   * own. Adding one by hand is still here, for a manager with no email, up to the cap. */
  const full = state.teams.length >= maxTeamsOf(state);
  return (
    <div>
      <div className="pp-card">
        <h3 className="pp-h3">Add a Team</h3>
        <p className="pp-sub" style={{ marginBottom: 8 }}>
          {full
            ? "The league is full - " + maxTeamsOf(state) + " teams is the most this league takes."
            : "Usually you won't need this: everyone who joins with your invite link makes their own team. " +
              state.teams.length + " of " + maxTeamsOf(state) + " teams so far."}
        </p>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="pp-input" placeholder="Team name" value={newName} disabled={full} onChange={(e) => setNewName(e.target.value)} />
          <button className="pp-btn pp-btn-gold" disabled={full || !newName.trim()} onClick={() => { onAddTeam(newName.trim()); setNewName(""); }}>Add</button>
        </div>
      </div>
      {state.teams.map((t) => <CommTeamRow key={t.id} team={t} onRenameTeam={onRenameTeam} onRemoveTeam={onRemoveTeam} />)}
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
export function CommTeamRow({ team, onRenameTeam, onRemoveTeam }) {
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
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <ConfirmButton label={"Remove " + team.name} confirmLabel="Yes, remove team" danger onConfirm={() => onRemoveTeam(team.id)} />
      </div>
    </div>
  );
}

/* Which week of NFL football this league week plays.
 *
 * League week is not NFL week: `currentPeriod.number` counts the weeks THIS LEAGUE has
 * played, and the stats feed only publishes by NFL week. They match for a league that
 * opened on opening weekend and not for one that started late, played through a bye, or
 * came back the next season - so the mapping is stored and this is where it is fixed.
 * Every week created after a correction counts forward from it, which is why this is
 * normally touched once a season rather than every Sunday. See server/schedule.js.
 */
export function CommNflWeekPanel({ state, onSetNflWeek }) {
  const current = (state._meta && state._meta.nflWeek) ?? null;
  const [draft, setDraft] = useState(current == null ? "" : String(current));
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setDraft(current == null ? "" : String(current));
    setSaved(false);
  }, [current]);

  const trimmed = draft.trim();
  const parsed = trimmed === "" ? null : Number(trimmed);
  const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 1 && parsed <= 23);
  const changed = (parsed == null ? null : parsed) !== current;

  return (
    <div className="pp-card">
      <h3 className="pp-h3">NFL Week</h3>
      <p className="pp-sub">
        {current == null ? (
          <><strong>Not set.</strong> Stats cannot be pulled for a week nobody has said is
          a week - set it and every week after this one follows on by itself.</>
        ) : (
          <>{isTable(state) ? "This week" : periodLabel(state.currentPeriod)} plays <strong>NFL week {current}</strong>.
          Weeks created after this one count on from it, so you should not need to come
          back here.</>
        )}
      </p>
      <div className="pp-field">
        <label className="pp-label">NFL week (1-23, blank to unset)</label>
        <input
          className="pp-input"
          inputMode="numeric"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setSaved(false); }}
        />
      </div>
      {!valid ? <p className="pp-sub">An NFL week is a whole number from 1 to 23.</p> : null}
      <button
        className="pp-btn pp-btn-gold"
        disabled={!valid || !changed}
        onClick={async () => {
          await onSetNflWeek(parsed);
          setSaved(true);
        }}
      >
        Save NFL Week
      </button>
      {saved && !changed ? <p className="pp-sub">Saved.</p> : null}
    </div>
  );
}


/* When lineups stop being changeable - the one league option that changes how a whole
 * week feels to play.
 *
 * Both settings have always been describable; only one of them has ever been enforced,
 * and by hand. `gametime` is the rule the rules screen describes and the commissioner
 * has been pressing Lock for all afternoon. `weekly` is the fantasy-football default
 * most people arrive expecting: set it Thursday, and Thursday is the deadline.
 *
 * The times come from the NFL schedule (server/feed/nflverse.js), which is why this
 * panel says what it knows and offers to read it again - flex scheduling moves games,
 * and a lock is only as right as the kickoff it fires on.
 */
export function CommLineupLockPanel({ state, onSetLineupLock, onRefreshKickoffs, kickoffReport }) {
  const mode = lineupLockMode(state);
  const kickoffs = kickoffsFor(state);
  const teamsKnown = Object.keys(kickoffs).length;
  const first = firstKickoff(kickoffs);
  const readAt = (state._meta && state._meta.kickoffsReadAt) || null;
  const nflWeek = (state._meta && state._meta.nflWeek) ?? null;
  const [busy, setBusy] = useState(false);

  const choose = async (next) => {
    if (next === mode) return;
    await onSetLineupLock(next);
  };

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Lineup Lock</h3>
      <p className="pp-sub">
        When managers stop being able to move players in and out of their starting
        lineup. This is a league rule - set it once and every week follows it.
      </p>

      <LockChoice
        checked={mode === LINEUP_LOCK.GAMETIME}
        onChoose={() => choose(LINEUP_LOCK.GAMETIME)}
        title="Each player at his own kickoff"
        body="A manager can keep changing his lineup all Sunday, but only with players
              whose games have not started. The one o'clock starters lock at one; the
              late window stays open."
      />
      <LockChoice
        checked={mode === LINEUP_LOCK.WEEKLY}
        onChoose={() => choose(LINEUP_LOCK.WEEKLY)}
        title="Everyone at the week's first kickoff"
        body="Thursday night in most weeks. Whatever a manager has in his lineup when the
              first game starts is what plays, injuries and inactives included."
      />

      <p className="pp-sub" style={{ marginTop: 10 }}>
        Either way you can still lock a single player by hand under Enter Stats, and a
        manual lock always wins.
      </p>

      <h3 className="pp-h3" style={{ marginTop: 12 }}>Kickoff times</h3>
      {teamsKnown === 0 ? (
        <p className="pp-sub">
          <strong>None read for this week.</strong> Nothing locks on the clock until they
          are{nflWeek == null ? ", and this week is not mapped to an NFL week yet - set that first" : ""}.
        </p>
      ) : (
        <p className="pp-sub">
          {teamsKnown} team{teamsKnown === 1 ? "" : "s"} scheduled for NFL week {nflWeek}.
          {first ? " First kickoff " + formatKickoff(first) + "." : ""}
          {readAt ? " Read " + String(readAt).replace("T", " ").slice(0, 16) + " UTC." : ""}
        </p>
      )}
      <button
        className="pp-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await onRefreshKickoffs();
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Reading..." : "Refresh Kickoff Times"}
      </button>
      {kickoffReport ? (
        <p className="pp-sub" style={{ marginTop: 6 }}>
          Read {kickoffReport.teams} team{kickoffReport.teams === 1 ? "" : "s"} for NFL week {kickoffReport.nflWeek}.
        </p>
      ) : null}
      <p className="pp-sub" style={{ marginTop: 6 }}>
        Read automatically when you deal a week. Worth pressing again if a game has been
        flexed, because the lock fires on the time we hold.
      </p>
    </div>
  );
}

/* OQ-29: the NFL injury report. Read on its own every few hours; this is the "now" button,
 * and the one place a commissioner can see when it was last read.
 *
 * Display only, and the panel says so - Scott asked twice that it have nothing to do with
 * the deal, and a commissioner reading "injury report" next to the deal button would be
 * right to wonder. */
export function CommInjuryPanel({ state, onRefreshInjuries, injuryReport }) {
  const [busy, setBusy] = useState(false);
  const all = (state._meta && state._meta.injuries) || {};
  const nflWeek = (state._meta && state._meta.nflWeek) ?? null;
  let listed = 0;
  for (const weeks of Object.values(all)) if (weeks && nflWeek != null && weeks[nflWeek]) listed += 1;

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Injury report</h3>
      <p className="pp-sub">
        The NFL's injury report shows on every player - QUES, DOUBT or OUT beside the name,
        and a notepad with the week's practice days. It is read automatically every few
        hours. It is for managers to look at only: it does not change who gets dealt, or
        anything else about the game.
      </p>
      <p className="pp-sub">
        {nflWeek == null
          ? "This week is not mapped to an NFL week yet, so there is no report to read."
          : listed
            ? listed + " of your league's players " + (listed === 1 ? "is" : "are") + " on the NFL week " + nflWeek + " report."
            : "Nobody in your league's pool is on the NFL week " + nflWeek + " report yet. The first one comes out Wednesday afternoon."}
      </p>
      <button
        className="pp-btn"
        disabled={busy || nflWeek == null}
        onClick={async () => {
          setBusy(true);
          try {
            await onRefreshInjuries();
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Reading..." : "Refresh Injury Report"}
      </button>
      {injuryReport ? (
        <p className="pp-sub" style={{ marginTop: 6 }}>
          Read {injuryReport.matched} player{injuryReport.matched === 1 ? "" : "s"}
          {injuryReport.changed ? ", " + injuryReport.changed + " with something new" : ", nothing new"}.
        </p>
      ) : null}
    </div>
  );
}

function LockChoice({ checked, onChoose, title, body }) {
  return (
    <label className="pp-field" style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
      <input type="radio" checked={checked} onChange={onChoose} style={{ marginTop: 4 }} />
      <span>
        <strong>{title}</strong>
        <span className="pp-sub" style={{ display: "block" }}>{body}</span>
      </span>
    </label>
  );
}

/* TIME_ZONES lives in ./timeZones.js since 2026-12-01 - the create screen offers it too. */

/* Issue #52 / OQ-14: let the clock press the two buttons that move a week along.
 *
 * WORDED AS WHAT IT DOES TO THE LEAGUE, not as a feature name, because both of these
 * change how the game is played rather than only who is holding the mouse:
 *
 *   - the scheme deadline stops being "whenever the commissioner gets to it" and starts
 *     being a time. A manager who forgets loses his scheme for the week.
 *   - the finalize happens without anyone having looked at the numbers first. It waits
 *     for every game of the week to be final, but a finalize is still the one step in
 *     this app with no undo.
 *
 * So the copy says both of those out loud, above the checkboxes rather than under them.
 * Off is the default and staying off is a perfectly good answer.
 */
export function CommAutomationPanel({ state, onSetAutoCycle }) {
  const [busy, setBusy] = useState(false);
  const schemes = autoProcessSchemes(state);
  const advance = autoAdvanceWeek(state);
  const tz = leagueTimeZone(state);

  const send = async (patch) => {
    setBusy(true);
    try {
      await onSetAutoCycle(patch);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Run the week on a clock</h3>
      <p className="pp-sub">
        Off by default. With these on, the same two buttons you press get pressed for
        you at a fixed time each week - nothing else changes, and you can still press
        them yourself at any point.
      </p>

      <label className="pp-field" style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: busy ? "wait" : "pointer" }}>
        <input
          type="checkbox"
          checked={schemes}
          disabled={busy}
          style={{ marginTop: 4 }}
          onChange={(e) => send({ processSchemes: e.target.checked })}
        />
        <span>
          <strong>Process schemes at {schemeDeadlineWords(state)}</strong>
          <span className="pp-sub" style={{ display: "block" }}>
            Like waivers. This makes the deadline real: a manager who has not submitted
            by then gets No Action for the week, and rosters lock straight afterwards.
            Tell your league before you switch it on.
          </span>
        </span>
      </label>

      <label className="pp-field" style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: busy ? "wait" : "pointer" }}>
        <input
          type="checkbox"
          checked={advance}
          disabled={busy}
          style={{ marginTop: 4 }}
          onChange={(e) => send({ advanceWeek: e.target.checked })}
        />
        <span>
          <strong>Finalize and deal the next week at {advanceDeadlineWords(state)}</strong>
          <span className="pp-sub" style={{ display: "block" }}>
            Only once every game of the week has finished - a postponed game makes it
            wait rather than score a blank week. It stops at the end of the regular
            season and hands the playoffs back to you.
          </span>
        </span>
      </label>

      <p className="pp-sub" style={{ marginTop: 10 }}>
        Times are in your league&apos;s time zone ({(TIME_ZONES.find(([z]) => z === tz) || [tz, tz])[1]}) -
        change it under Time Zone.
      </p>

      {schemes || advance ? (
        <p className="pp-sub" style={{ marginTop: 10 }}>
          Anything that happens on its own is written into the activity log on the League
          tab, so the week always says who moved it.
        </p>
      ) : (
        <p className="pp-sub" style={{ marginTop: 10 }}>
          With both off, nothing moves without you - deal, process, lock, finalize, in
          your own time. That is how the league has always worked.
        </p>
      )}
    </div>
  );
}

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

/* Split out of CommWeeksPanel so the setup screen can end on the Deal button without
 * copying it (2026-09-08). Same component in both places - the Weeks tab renders it
 * first, above NFL week / lineup lock / automation; the setup screen renders it LAST, as
 * step 5, with everything else already scrolled past. */
export function CommWeekActionsPanel({ state, onDeal, onProcessSchemes, dealError, submittedTeamIds }) {
  const teams = periodTeams(state);
  /* `state.schemes` only ever holds what THIS browser was told, and a manager's
   * pending scheme is hidden from every browser read by design - so on the
   * commissioner's screen it counted his own submissions and nobody else's.
   * submittedTeamIds is the server's answer to "who is in?", asked by the one
   * person entitled to it. Null means we have not been told, and the old
   * behaviour stands. See server/operations.js schemeStatus. */
  const hasSubmitted = submittedTeamIds
    ? (t) => submittedTeamIds.includes(t.id)
    : (t) => !!state.schemes[t.id];
  const submitted = teams.filter(hasSubmitted);
  const pending = teams.filter((t) => !hasSubmitted(t));
  const phase = state.currentPeriod.phase;
  return (
    <div className="pp-card">
      <h3 className="pp-h3">{periodTitle(state)} - {phase.replace("-", " ")}</h3>
      {dealError ? <ErrorBanner message={dealError} /> : null}
      {phase === "pre-deal" && (
        <>
          {/* ISSUE #24. This used to read "Deal a fresh roster to 0 teams for Week 1."
            * over a disabled button with no reason given - the one screen a new
            * commissioner opens looking for the start button. The button is disabled on
            * the same condition as before; only the explanation is new.
            *
            * The no-teams line names no tab: this card renders on the Weeks tab AND at
            * the foot of the setup screen (OQ-23), where Teams is up the same page. */}
          {teams.length === 0 ? (
            <p className="pp-sub">
              No teams to deal to yet. Add them first - a league needs at least one team
              before {periodTitle(state)} can be dealt.
            </p>
          ) : (
            <>
              <p className="pp-sub">Deal a fresh roster to {teams.length} team{teams.length === 1 ? "" : "s"} for {periodTitle(state)}.</p>
              {/* Says what the button does now that it does two things. If the feed is
                  down the deal still goes ahead on the current pool and the activity log
                  says so - see dealPeriod in server/operations.js. */}
              <p className="pp-sub">This pulls the latest depth charts first, so you deal from live rosters. If the feed can't be reached, it deals from the pool as it stands.</p>
            </>
          )}
          <button className="pp-btn pp-btn-gold" disabled={teams.length === 0} onClick={onDeal}>Refresh Pool &amp; Deal Rosters</button>        </>
      )}
      {phase === "dealt" && (
        <>
          <p className="pp-sub">{submitted.length} of {teams.length} teams have submitted a scheme.</p>
          {pending.length > 0 && <p className="pp-sub">Still pending: {pending.map((t) => t.name).join(", ")}</p>}
          <button className="pp-btn pp-btn-gold" onClick={onProcessSchemes}>Process Schemes</button>
        </>
      )}
      {phase === "schemes-processed" && (
        <p className="pp-sub">
          Schemes have been processed. Head to Enter Stats to lock the rosters for the
          weekend, fill in the results and finalize.
        </p>
      )}
    </div>
  );
}

export function CommWeeksPanel({ state, onDeal, onProcessSchemes, dealError, submittedTeamIds, onSetNflWeek, onSetLineupLock, onRefreshKickoffs, kickoffReport, onRefreshInjuries, injuryReport, onSetAutoCycle, onSetNotifyMembers, onSetTimeZone }) {
  return (
    <>
      <CommWeekActionsPanel
        state={state}
        onDeal={onDeal}
        onProcessSchemes={onProcessSchemes}
        dealError={dealError}
        submittedTeamIds={submittedTeamIds}
      />
      <CommNflWeekPanel state={state} onSetNflWeek={onSetNflWeek} />
      <CommLineupLockPanel
        state={state}
        onSetLineupLock={onSetLineupLock}
        onRefreshKickoffs={onRefreshKickoffs}
        kickoffReport={kickoffReport}
      />
      <CommInjuryPanel state={state} onRefreshInjuries={onRefreshInjuries} injuryReport={injuryReport} />
      <CommAutomationPanel state={state} onSetAutoCycle={onSetAutoCycle} />
      <CommTimeZonePanel state={state} onSetTimeZone={onSetTimeZone} />
      <CommNotifyPanel state={state} onSetNotifyMembers={onSetNotifyMembers} />
    </>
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

/* What the last refresh did.
 *
 * The button's value is not that the pool got refreshed - it is seeing WHAT moved before
 * dealing. Corrections are named, not counted, because "3 renamed" tells the commissioner
 * nothing and "Kalil Shakir is Khalil Shakir" tells him the pool was wrong. */
export function PoolRefreshReport({ report }) {
  if (!report) return null;
  const {
    added = [], renamed = [], retired = 0, updated = 0, untouched = [], gaps = [],
    sidelined = [], injuries = null, coachesKept = 0,
  } = report;
  const when = report.at ? String(report.at).replace("T", " ").replace("Z", " UTC") : "just now";
  return (
    <div className="pp-card pp-card-tight">
      <h3 className="pp-h3">What the refresh changed</h3>
      <p className="pp-sub">Depth charts as of {when}.</p>
      <ul className="pp-rule-list">
        <li>{updated} player{updated === 1 ? "" : "s"} confirmed or corrected.</li>
        <li>{added.length} added, {retired} retired from the deal.</li>
        {coachesKept > 0 && (
          <li>{coachesKept} head coach{coachesKept === 1 ? "" : "es"} left exactly as you have {coachesKept === 1 ? "it" : "them"}.</li>
        )}
        {/* Whether the injury half ran is worth saying either way: a refresh that
          * quietly skipped it looks identical to one that found nobody hurt. */}
        {injuries && injuries.ok && <li>Injury statuses read from week {injuries.week}.</li>}
        {injuries && !injuries.ok && (
          <li>
            <strong>Injury statuses could not be read</strong> ({injuries.reason}). The pool
            is still current on depth-chart order, which is usually a day or two behind an
            injury. Refreshing again later will pick them up.
          </li>
        )}
      </ul>
      {sidelined.length > 0 && (
        <>
          <p className="pp-sub" style={{ marginBottom: 4 }}><strong>Listed as starters but hurt - skipped, next man up</strong></p>
          <ul className="pp-rule-list">
            {sidelined.slice(0, 12).map((s, i) => (
              <li key={i}>{s.name} - {s.position}{s.depthRank ? String(s.depthRank) : ""}, {s.team} <span style={{ color: "var(--text-faint)" }}>({s.status})</span></li>
            ))}
            {sidelined.length > 12 ? <li>...and {sidelined.length - 12} more.</li> : null}
          </ul>
        </>
      )}
      {renamed.length > 0 && (
        <>
          <p className="pp-sub" style={{ marginBottom: 4 }}><strong>Names corrected</strong></p>
          <ul className="pp-rule-list">
            {renamed.slice(0, 12).map((r, i) => (
              <li key={i}>{r.from} {ARROW_R} {r.to} <span style={{ color: "var(--text-faint)" }}>({r.position}, {r.team})</span></li>
            ))}
            {renamed.length > 12 ? <li>...and {renamed.length - 12} more.</li> : null}
          </ul>
        </>
      )}
      {added.length > 0 && (
        <>
          <p className="pp-sub" style={{ marginBottom: 4 }}><strong>New to the pool</strong></p>
          <ul className="pp-rule-list">
            {added.slice(0, 12).map((r, i) => <li key={i}>{r.name} - {r.position}, {r.team}</li>)}
            {added.length > 12 ? <li>...and {added.length - 12} more.</li> : null}
          </ul>
        </>
      )}
      {untouched.length > 0 && (
        <>
          <p className="pp-sub" style={{ marginBottom: 4 }}><strong>Left alone - yours, not the feed's</strong></p>
          <ul className="pp-rule-list">
            {untouched.slice(0, 12).map((r, i) => <li key={i}>{r.name} ({r.position}) - {r.why}.</li>)}
            {untouched.length > 12 ? <li>...and {untouched.length - 12} more.</li> : null}
          </ul>
        </>
      )}
      {gaps.length > 0 && (
        <>
          <p className="pp-sub" style={{ marginBottom: 4 }}><strong>The feed could not fill these</strong></p>
          <ul className="pp-rule-list">
            {gaps.slice(0, 12).map((g, i) => (
              <li key={i}>{g.team} - {g.position} #{g.wantedRank}: {g.reason}. Add someone by hand if you want the slot covered.</li>
            ))}
            {gaps.length > 12 ? <li>...and {gaps.length - 12} more.</li> : null}
          </ul>
        </>
      )}
    </div>
  );
}

const ARROW_R = String.fromCodePoint(0x2192);

/* One player in the pool, with the correction the refresh cannot make for you.
 *
 * Renaming exists because head coaches became yours on 2026-09-04. A list nobody may
 * edit is not a list you maintain, and delete-then-add-again is a poor way to fix a
 * spelling. Renaming a player the feed owns is fine too - the next refresh matches him
 * by his provider id and puts its own spelling back, which is the feed correcting its
 * own work exactly as it should.
 *
 * The coaches moved on again on 2026-09-07 (issue #40): one shared list, kept by the
 * game's admins on /admin, because a coach is one fact about the NFL rather than a
 * decision each league makes. Editing one here still works and is still local to this
 * league - the admins' next push overwrites it, and neither can change a point. */
function PoolPlayerRow({ player, dimmed, onSetStatus, onDeletePlayer, onRenamePlayer, onRestorePlayer }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(player.name);
  const [team, setTeam] = useState(player.team);
  const save = () => {
    const n = name.trim();
    const t = team.trim();
    if (n && t && (n !== player.name || t !== player.team)) onRenamePlayer(player.id, n, t);
    setEditing(false);
  };
  return (
    <div className="pp-roster-slot" style={{ flexWrap: "wrap", opacity: dimmed ? 0.55 : 1 }}>
      <SuitBadge position={player.position} />
      {editing ? (
        <div style={{ flex: 1, minWidth: 180, display: "flex", gap: 6, flexWrap: "wrap" }}>
          <input className="pp-input" style={{ flex: 2, minWidth: 120 }} value={name} onChange={(e) => setName(e.target.value)} />
          <input className="pp-input" style={{ flex: 2, minWidth: 120 }} value={team} onChange={(e) => setTeam(e.target.value)} />
          <button className="pp-btn pp-btn-gold" onClick={save}>Save</button>
          <button className="pp-btn" onClick={() => { setName(player.name); setTeam(player.team); setEditing(false); }}>Cancel</button>
        </div>
      ) : (
        <>
          <div style={{ flex: 1, minWidth: 120 }}>
            <div className="pp-roster-slot-name">{player.name}</div>
            <div className="pp-roster-slot-meta">{player.team}</div>
          </div>
          <button className="pp-btn" onClick={() => setEditing(true)}>Edit</button>
        </>
      )}
      {onRestorePlayer ? (
        <button className="pp-btn" onClick={() => onRestorePlayer(player.id)}>Restore</button>
      ) : (
        <select className="pp-select" style={{ width: 100 }} value={player.status} onChange={(e) => onSetStatus(player.id, e.target.value)}>
          <option value="Active">Active</option>
          <option value="OUT">OUT</option>
          <option value="IR">IR</option>
          <option value="BYE">BYE</option>
        </select>
      )}
      <ConfirmButton label="Delete" confirmLabel="Yes, delete" danger onConfirm={() => onDeletePlayer(player.id)} />
    </div>
  );
}

export function CommPlayerPoolPanel({ state, onAddPlayer, onSetStatus, onDeletePlayer, onRenamePlayer, onRestorePlayer, onRefreshPool, poolReport, phase }) {
  const [name, setName] = useState("");
  const [position, setPosition] = useState("QB");
  const [team, setTeam] = useState("");
  const [busy, setBusy] = useState(false);
  const [showRetired, setShowRetired] = useState(false);
  const canRefresh = phase === "pre-deal";
  /* THREE GROUPS, NOT ONE LIST. Retiring a player never deletes him - a deleted player
   * would break the rosters and results that already reference him - so the pool keeps
   * every mistake the hand-typed list ever had. Listing those beside the live players is
   * what made a working refresh look broken on 2026-09-04: the WR card said 75 when only
   * 64 could be dealt, and "Derek Henry (OUT)" sat one line from "Derrick Henry".
   *
   * `sidelined` and `retired` are deliberately different things, and only this screen
   * shows the second one:
   *   sidelined - in the pool, not playing this week. OUT / IR / BYE. Every manager sees
   *               these on the Free Agents screen, and should.
   *   retired   - dropped from the pool by a refresh. Nobody but the commissioner sees
   *               them; showing "James Cook" to a league whose rosters have "James Cook
   *               III" in them reads as a duplicate or a bug. */
  const grouped = POSITIONS.reduce((acc, pos) => {
    const all = state.playerPool.filter((p) => p.position === pos);
    const byName = (a, b) => a.name.localeCompare(b.name);
    acc[pos] = {
      dealable: all.filter((p) => !p.retired && p.status === "Active").sort(byName),
      sidelined: all.filter((p) => !p.retired && p.status !== "Active").sort(byName),
      retired: all.filter((p) => p.retired).sort(byName),
    };
    return acc;
  }, {});
  const retiredTotal = POSITIONS.reduce((n, pos) => n + grouped[pos].retired.length, 0);
  return (
    <div>
      <div className="pp-card">
        <h3 className="pp-h3">Refresh From Live Rosters</h3>
        <p className="pp-sub">
          Pulls every team's current starters - 1 QB, 2 RB, 2 WR and 1 TE - from the live
          depth charts, so injuries and depth-chart moves are in before you deal. A
          starter who is on injured reserve is marked IR and the next healthy man takes
          his place, so every NFL team still contributes a full set. It never changes a
          player you added or a status you set by hand, and it never touches a roster that
          has already been dealt.
        </p>
        <p className="pp-sub">
          <strong>Head coaches are not the feed's, and not yours either.</strong> The
          refresh never adds, renames or retires one, and since 2026-09-07 the 32 names
          are one list the game's admins keep - correcting a coach for everybody at once
          rather than league by league. You can still Edit one below if you want a
          different name on the card in your league; the next time the admins push the
          list, theirs wins. It cannot affect scoring either way: the Coach card scores
          its NFL team's Win, Tie or Loss, and the name on it is decoration.
        </p>
        {!canRefresh ? (
          <p className="pp-sub">
            <strong>Available before you deal.</strong> This week is already under way
            ({String(phase).replace("-", " ")}), so the pool stays as it is - rosters are
            out and a player who stops being a starter finishes his week. Refresh once
            this week is finalized and before you deal the next one.
          </p>
        ) : null}
        <button
          className="pp-btn pp-btn-gold"
          disabled={!canRefresh || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onRefreshPool();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Reading depth charts..." : "Refresh Player Pool"}
        </button>
      </div>
      <PoolRefreshReport report={poolReport} />

      <div className="pp-card">
        <h3 className="pp-h3">Add Custom Player</h3>
        <div className="pp-grid-2">
          <div className="pp-field"><label className="pp-label">Name</label><input className="pp-input" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="pp-field">
            <label className="pp-label">Position</label>
            <select className="pp-select" value={position} onChange={(e) => setPosition(e.target.value)}>
              {POSITIONS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>
        <div className="pp-field"><label className="pp-label">NFL Team</label><input className="pp-input" value={team} onChange={(e) => setTeam(e.target.value)} /></div>
        <button className="pp-btn pp-btn-gold" disabled={!name.trim() || !team.trim()} onClick={() => { onAddPlayer(name.trim(), position, team.trim()); setName(""); setTeam(""); }}>Add Player</button>
      </div>
      {retiredTotal > 0 && (
        <div className="pp-card pp-card-tight">
          <p className="pp-sub" style={{ marginBottom: 8 }}>
            <strong>{retiredTotal} retired player{retiredTotal === 1 ? "" : "s"} - only you can see {retiredTotal === 1 ? "him" : "them"}.</strong>
            {" "}A refresh dropped {retiredTotal === 1 ? "him" : "them"}: no longer a listed
            starter, or a misspelling the feed replaced with the real man. They are kept
            rather than deleted so the weeks they already played still make sense, and
            they are hidden from your managers so a retired name never turns up beside the
            player who replaced him. <strong>Restore</strong> puts one back in the pool.
          </p>
          <button className="pp-btn" onClick={() => setShowRetired((v) => !v)}>
            {showRetired ? "Hide retired players" : "Show retired players"}
          </button>
        </div>
      )}

      {POSITIONS.map((pos) => (
        <div key={pos} className="pp-card">
          <h3 className="pp-h3">
            {pos}{" "}
            <span style={{ color: "var(--text-faint)", fontWeight: 400 }}>
              ({grouped[pos].dealable.length} in the deal
              {grouped[pos].sidelined.length ? ", " + grouped[pos].sidelined.length + " sidelined" : ""}
              {grouped[pos].retired.length ? ", " + grouped[pos].retired.length + " retired" : ""})
            </span>
          </h3>
          {grouped[pos].dealable.map((p) => (
            <PoolPlayerRow key={p.id} player={p} onSetStatus={onSetStatus} onDeletePlayer={onDeletePlayer} onRenamePlayer={onRenamePlayer} />
          ))}
          {/* Sidelined players stay in the main list: they are in the pool, your managers
            * can see them on Free Agents, and hiding them from you would be a lie. */}
          {grouped[pos].sidelined.map((p) => (
            <PoolPlayerRow key={p.id} player={p} onSetStatus={onSetStatus} onDeletePlayer={onDeletePlayer} onRenamePlayer={onRenamePlayer} />
          ))}
          {showRetired && grouped[pos].retired.length > 0 && (
            <>
              <p className="pp-sub" style={{ margin: "12px 0 4px" }}>
                <strong>Retired</strong> - not in the pool, and not shown to your managers.
              </p>
              {grouped[pos].retired.map((p) => (
                <PoolPlayerRow
                  key={p.id}
                  player={p}
                  dimmed
                  onSetStatus={onSetStatus}
                  onDeletePlayer={onDeletePlayer}
                  onRenamePlayer={onRenamePlayer}
                  onRestorePlayer={onRestorePlayer}
                />
              ))}
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * How a week turns into standings points, stated rather than configured.
 *
 * This card is what replaced the Standings Cfg tab (OQ-13, issue #48, 2026-09-08). That
 * tab held one field - a comma-separated ladder of point values by rank - and no league
 * ever changed it from the default. The ladder is now fixed in the engine, so the honest
 * thing to put in its place is an explanation of the rules it used to let you bend.
 *
 * It reads the LIVE config rather than restating DEFAULT_SCORING, so it cannot drift from
 * the boxes directly beneath it: change a rate, save, and this paragraph changes with it.
 * The one number it does not read from anywhere is the ladder, because there is nowhere
 * left to read it from - it is `teamCount .. 1`, always.
 *
 * docs/RULES.md section 7 is the same rules at length, and the Rules tab is the version
 * every manager sees. Change them together.
 */
export function CommScoringExplainer({ state }) {
  const cfg = Object.assign({}, DEFAULT_SCORING, state.scoringConfig);
  const teamCount = state.teams.length;
  const n = teamCount || 6;
  const ladder = standingsPointsArray(n).join(", ");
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
      <h3 className="pp-h3" style={{ marginTop: 14 }}>Standings Points: a Reverse Ladder</h3>
      <p className="pp-sub">
        Teams are ranked by that week's raw score, and paid by where they finished. In a
        league of {n} teams the winner takes {n}, and every place below takes one fewer,
        down to 1 for last: <strong>{ladder}</strong> (1st {ARROW} last).
        {teamCount === 0 ? " That example assumes six teams - the real ladder follows your team count." : ""}
      </p>
      <ul className="pp-rule-list">
        <li><strong>The ladder is the team count, always.</strong> Add a team and it grows to match - the winner of the week is always worth exactly one point more than the runner-up.</li>
        <li><strong>Ties share the higher value.</strong> Two teams level for 2nd are both 2nd and both paid the 2nd-place number; the next team is 4th.</li>
        <li><strong>The season table sums standings points, not raw scores.</strong> Three narrow wins beat one enormous one.</li>
        <li><strong>The playoff bracket is seeded off that total</strong>, with six tiebreakers behind it. The Rules tab lists them in order.</li>
      </ul>
      <p className="pp-sub">
        This part is not a setting. It used to be - a Standings Cfg tab let you type any
        ladder you liked - and no league ever moved it off the reverse ladder, so it came
        off the board rather than sitting there as a lever nobody pulled.
      </p>
    </div>
  );
}

export function CommScoringPanel({ state, onSave }) {
  /* Merged over the defaults, because a league whose config was stored before the
   * 2026-08-28 split has none of the per-category keys - and a missing value would make
   * its input uncontrolled. The engine falls back the same way when it scores. */
  const [cfg, setCfg] = useState(
    Object.assign({}, DEFAULT_SCORING, deepClone(state.scoringConfig))
  );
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
export function CommPlayoffsPanel({ state, onSave }) {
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
    onSave(result.playoffConfig);
  };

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
          className="pp-input" type="number" min="1" max="23" value={startWeek}
          onChange={(e) => { setStartWeek(e.target.value); setSaved(false); }}
        />
        <p className="pp-sub">
          The week of the NFL season, not this league's own count.
          {currentWeek ? " The league is playing NFL week " + currentWeek + " right now." : ""}
        </p>
      </div>

      <div className="pp-field">
        <label className="pp-label">Teams making the playoffs</label>
        <input
          className="pp-input" type="number" min="1" value={bracketSize}
          onChange={(e) => {
            const n = Number(e.target.value) || 1;
            setBracketSize(e.target.value);
            setAdvText(defaultAdvancement(n).join(", "));
            setSaved(false);
          }}
        />
        <p className="pp-sub">
          The top N by season standings. This league has {state.teams.length} team{state.teams.length === 1 ? "" : "s"}.
        </p>
      </div>

      <div className="pp-field">
        <label className="pp-label">How teams advance</label>
        <input
          className="pp-input" value={advText}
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
  return isTable(props.state) ? <TableInvitePanel {...props} /> : <SeasonInvitePanel {...props} />;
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
        One invite for the whole table: paste it in the group chat. Everyone who redeems it
        joins the lobby with a team of their own. Up to {tableSeats(state)} are dealt in each
        week, and the rest wait their turn - Dealer, Lobby is where you seat them.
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
                {"  " + (i.role === "commissioner" ? "co-dealer" : "a seat") + "  -  used " + i.uses + (i.maxUses ? " of " + i.maxUses : " times")}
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
 * the one job only it can do - handing an existing team to a new manager - along with
 * the invite for a second commissioner.
 *
 * The "Join Codes (the old way)" section that used to close this panel is gone: it said
 * codes "still work", and they were retired in 20260820000000_retire_join_codes.sql. */
function SeasonInvitePanel({ state, invites, onCreateInvite, onRevokeInvite }) {
  const [teamId, setTeamId] = useState("");
  const [role, setRole] = useState("manager");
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

      <h3 className="pp-h3" style={{ marginTop: 18 }}>Other Invites</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>
        Rarely needed. Hand an existing team to someone new - a manager quit and a buddy is
        taking over - or bring in a second commissioner.
      </p>
      <div className="pp-grid-2">
        <div className="pp-field">
          <label className="pp-label">Joining As</label>
          <select className="pp-select" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="manager">Manager of an existing team</option>
            <option value="commissioner">Another commissioner</option>
          </select>
        </div>
        {role === "manager" ? (
          <div className="pp-field">
            <label className="pp-label">Which Team</label>
            <select className="pp-select" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">Select a team...</option>
              {state.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        ) : null}
      </div>
      <button
        className="pp-btn pp-btn-sm"
        disabled={role === "manager" && !teamId}
        onClick={() => issue(role === "manager" ? teamId : null, role)}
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
  /* A Weekly table (2026-12-01) starts the same way. Its limit is Most players a week on
   * the Lobby screen, and what counts is who would be dealt in - the seated plus whoever
   * the line fills in - not everybody in the lobby. */
  const table = isTable(state);
  const joined = table ? periodTeamIds(state).length : state.teams.length;
  const most = table ? tableSeats(state) : maxTeamsOf(state);
  const waiting = table ? state.teams.filter((t) => seatOf(state, t.id) === SEAT.WAITING).length - (joined - seatsTaken(state)) : 0;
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
          Your table starts in <strong>Week {start}</strong>, the same week the NFL is playing:
          the first week is dealt automatically at <strong>6am Tuesday</strong> to everyone seated
          by then, plus whoever the line fills in - {joined} of {most} so far. It needs at least 2;
          with fewer it moves to the next week by itself. After that, people keep joining the
          lobby and come in between weeks, as always.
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
            ? "The table starts anyway with whoever is in, and the rest can join any later week - or move the start later to wait for them."
            : "The league starts anyway with whoever has joined - or move the start later to wait for the rest."}
          {waiting > 0 ? " " + waiting + " more " + (waiting === 1 ? "is" : "are") + " waiting in the lobby and will not be dealt in unless you seat them on the Lobby screen." : ""}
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
    /* _meta, not currentPeriod. The NFL week is a server-owned column kept OUT of the
     * state proper because parity depends on the artifact's shape - see the note in
     * src/storage/hydrate.js. Read off currentPeriod it is always undefined, and the
     * step would sit unticked forever. */
    { done: !!(state._meta && state._meta.nflWeek), label: "Set the NFL week", note: "Optional - it is what Pull Stats reads from." },
    /* A REAL STEP, not a nicety. Since OQ-16 there is no Start Playoffs button: a league
     * that never nominates a week plays regular weeks until the schedule runs out and
     * never reaches a champion. Unticked here is the only warning before December. */
    {
      done: state.playoffConfig && state.playoffConfig.startNflWeek != null,
      label: "Set when the playoffs start",
      note: "The playoffs will not start on their own until this league picks a week.",
    },
    { done: false, label: "Deal " + periodLabel(state.currentPeriod), note: "Every team gets a fresh random 12-player roster. It is the last thing on this page." },
  ];
  const intro = start
    ? "Three steps, in the order they appear below. This league runs itself from the first deal on - this disappears once Week " + start + " is dealt."
    : "Four steps to a running league, in the order they appear below. Scroll down and fill them in - this disappears once the first week is dealt.";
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
 * The deal card is LAST on purpose. It is step 5, it is the one thing on this page that
 * cannot be taken back, and reaching it means having scrolled past everything else.
 */
function TableSetupChecklist({ state }) {
  const seated = periodTeamIds(state).length;
  const start = seasonStartOf(state);
  /* A table with a start week (2026-12-01) deals itself, as a season does. */
  const steps = start ? [
    {
      done: state.teams.filter((t) => seatOf(state, t.id) !== SEAT.LEFT).length > 1,
      label: "Invite players to your table",
      note: "One invite for everybody. Each person who redeems it joins the lobby with a team of their own, and up to " + tableSeats(state) + " are dealt in each week.",
    },
    {
      done: false,
      label: "Week " + start + " deals itself",
      note: "6am Tuesday of NFL Week " + start + ", to everyone seated then plus whoever the line fills in - " + seated + " so far. It needs at least " + TABLE_MIN_PLAYERS + "; move the start below if you want to wait for more.",
    },
  ] : [
    {
      done: state.teams.filter((t) => seatOf(state, t.id) !== SEAT.LEFT).length > 1,
      label: "Invite players to your table",
      note: "One invite for everybody. Each person who redeems it joins the lobby with a team of their own, and up to " + tableSeats(state) + " are dealt in each week.",
    },
    { done: !!(state._meta && state._meta.nflWeek), label: "Set the NFL week", note: "Optional - it is what Pull Stats reads from." },
    {
      done: false,
      label: "Deal the first week",
      note: seated >= TABLE_MIN_PLAYERS
        ? seated + " players seated. Everyone seated gets a fresh 12-player roster."
        : "A week needs at least " + TABLE_MIN_PLAYERS + " players seated - you and one more.",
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
        : <CommNflWeekPanel state={props.state} onSetNflWeek={props.onSetNflWeek} />}
      <div className="pp-card">
        <h3 className="pp-h3">League settings</h3>
        <p className="pp-sub">
          Set the league up in full now and you will not have to come back to these. Every
          one of them is also under its own tab once the first week is dealt, and can be
          changed later - the playoff settings until the bracket starts, the rest at any
          time.
        </p>
      </div>
      {isTable(props.state) ? null : <CommPlayoffsPanel state={props.state} onSave={props.onSavePlayoffSettings} />}
      <CommScoringPanel state={props.state} onSave={props.onSaveScoring} />
      <CommLineupLockPanel
        state={props.state}
        onSetLineupLock={props.onSetLineupLock}
        onRefreshKickoffs={props.onRefreshKickoffs}
        kickoffReport={props.kickoffReport}
      />
      <CommAutomationPanel state={props.state} onSetAutoCycle={props.onSetAutoCycle} />
      <CommTimeZonePanel state={props.state} onSetTimeZone={props.onSetTimeZone} />
      <CommNotifyPanel state={props.state} onSetNotifyMembers={props.onSetNotifyMembers} />
      <CommWeekActionsPanel
        state={props.state}
        onDeal={props.onDeal}
        onProcessSchemes={props.onProcessSchemes}
        dealError={props.dealError}
        submittedTeamIds={props.submittedTeamIds}
      />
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
  /* While the setup screen is up it IS the page (OQ-23), so the sub-tabs are only the two
   * panels it does NOT hold. Teams, Invite, Weeks, Scoring and Playoffs are all above,
   * and listing them here would render each of them on the page twice. */
  /* A table (issue #75) has Seats where a season has Teams - people sit down rather than
   * being typed in - and no Playoffs. */
  const table = isTable(props.state);
  const subs = setupPhase
    ? ["pool", "delete"]
    : table
      ? ["stats", "seats", "weeks", "roster-mgmt", "pool", "scoring", "invite", "delete"]
      : ["stats", "teams", "weeks", "roster-mgmt", "pool", "scoring", "playoffs", "invite", "delete"];
  const openSub = sub || (midWeek ? "stats" : (setupPhase ? null : (table ? "seats" : "teams")));
  const labels = { stats: "Enter Stats", teams: "Teams", seats: "Lobby", weeks: "Weeks", "roster-mgmt": "Manage Rosters", pool: "Player Pool", scoring: "Scoring", playoffs: "Playoffs", invite: "Invite", delete: table ? "Delete Table" : "Delete League" };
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
          onSetNflWeek={props.onSetNflWeek}
          onSavePlayoffSettings={props.onSavePlayoffSettings}
          onSaveScoring={props.onSaveScoring}
          onSetLineupLock={props.onSetLineupLock}
          onRefreshKickoffs={props.onRefreshKickoffs}
          kickoffReport={props.kickoffReport}
          onSetAutoCycle={props.onSetAutoCycle}
          onSetNotifyMembers={props.onSetNotifyMembers}
          onSetTimeZone={props.onSetTimeZone}
          onSetSeat={props.onSetSeat}
          lobbyOps={props.lobbyOps}
          myTeamId={props.myTeamId}
          onDeal={props.onDeal}
          onProcessSchemes={props.onProcessSchemes}
          dealError={props.dealError}
          submittedTeamIds={props.submittedTeamIds}
        />
      ) : null}
      <div className="pp-subnav">
        {subs.map((s) => <button key={s} className={"pp-subnav-btn" + (openSub === s ? " active" : "")} onClick={() => setSub(s)}>{labels[s]}</button>)}
      </div>
      {openSub === "stats" && (
        <LiveStatsTab
          state={props.state} isCommissioner={true}
          onStatChange={props.onStatChange} onToggleRosterLock={props.onToggleRosterLock}
          onFinalize={props.onFinalize} finalizeError={props.finalizeError}
          onPullStats={props.onPullStats} statsReport={props.statsReport}
          onSetAutoPullStats={props.onSetAutoPullStats}
          onSetLiveStats={props.onSetLiveStats}
        />
      )}
      {openSub === "seats" && <TableSeatsPanel state={props.state} onSetSeat={props.onSetSeat} onRenameTeam={props.onRenameTeam} lobbyOps={props.lobbyOps} myTeamId={props.myTeamId} />}
      {openSub === "teams" && <CommTeamsPanel state={props.state} onAddTeam={props.onAddTeam} onRenameTeam={props.onRenameTeam} onRemoveTeam={props.onRemoveTeam} />}
      {openSub === "weeks" && <CommWeeksPanel state={props.state} onDeal={props.onDeal} onProcessSchemes={props.onProcessSchemes} dealError={props.dealError} submittedTeamIds={props.submittedTeamIds} onSetNflWeek={props.onSetNflWeek} onSetLineupLock={props.onSetLineupLock} onRefreshKickoffs={props.onRefreshKickoffs} kickoffReport={props.kickoffReport} onRefreshInjuries={props.onRefreshInjuries} injuryReport={props.injuryReport} onSetAutoCycle={props.onSetAutoCycle} onSetNotifyMembers={props.onSetNotifyMembers} onSetTimeZone={props.onSetTimeZone} />}
      {openSub === "roster-mgmt" && <CommManageRostersPanel state={props.state} onSwap={props.onSwap} onMoveStarter={props.onMoveStarter} onSubmitScheme={props.onSubmitScheme} />}
      {openSub === "pool" && <CommPlayerPoolPanel state={props.state} onAddPlayer={props.onAddPlayer} onSetStatus={props.onSetStatus} onDeletePlayer={props.onDeletePlayer} onRenamePlayer={props.onRenamePlayer} onRestorePlayer={props.onRestorePlayer} onRefreshPool={props.onRefreshPool} poolReport={props.poolReport} phase={props.state.currentPeriod.phase} />}
      {openSub === "scoring" && <CommScoringPanel state={props.state} onSave={props.onSaveScoring} />}
      {openSub === "playoffs" && <CommPlayoffsPanel state={props.state} onSave={props.onSavePlayoffSettings} />}
      {openSub === "invite" && <CommInvitePanel state={props.state} invites={props.invites} onCreateInvite={props.onCreateInvite} onRevokeInvite={props.onRevokeInvite} />}
      {openSub === "delete" && <CommDeleteLeaguePanel state={props.state} onDeleteLeague={props.onDeleteLeague} />}
    </div>
  );
}

/* ================================== App ==================================== */
