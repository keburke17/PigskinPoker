/* Grab Bag - Playoffs: the screens that are this game's own. OQ-55 (Scott, 2026-12-30).
 *
 * The game shares everything it can with the other Grab Bag games - the lineup, the
 * rosters, the scoreboard, chat. What is here is what it does differently: a Block AND a
 * Steal, teams that are out, a league that is a ladder rather than a standings table, and
 * the Championship's 1-for-1 trades.
 *
 * THE 1-FOR-1 RULE IS SAID ON PURPOSE IN MANY PLACES (Scott: "it has to be reminded and
 * plastered"): the welcome card, the rules, going into the Championship, on every tab
 * while its schemes are open, in the picker and with the results. The words are one copy,
 * in src/engine/nflPlayoffs.js. Do not trim them to tidy up.
 *
 * NEVER "Super Bowl", "NFL" in the game's name, or an NFL logo on a screen (Scott).
 *
 * The rules themselves are src/engine/nflPlayoffs*.js. Nothing here decides anything.
 */

import { Fragment, useEffect, useRef, useState } from "react";
import {
  ARROW,
  FINAL_ROUND,
  ICON,
  ONE_FOR_ONE_RULE,
  ONE_FOR_ONE_TEXT,
  ONE_FOR_ONE_TITLE,
  PLAYOFFS_MAX_TEAMS,
  PLAYOFFS_MIN_TEAMS,
  PLAYOFF_ROUNDS,
  abbrFor,
  customAfterDivisional,
  customAfterWildCard,
  cutWords,
  dealDeadlineWords,
  finalOpponent,
  getPlayer,
  isChampionship,
  isNflPlayoffs,
  isSeasonOpening,
  mostTeams,
  nowStamp,
  periodTitle,
  pickableUnits,
  placeWord,
  playedFormat,
  playoffDeal,
  playoffFormatProblem,
  playoffPresets,
  playoffRoundName,
  playoffSchemeProblem,
  playoffsTable,
  roundPoints,
  roundsOf,
  runStartsAt,
  schemeDeadlineWords,
  startRoundOf,
  teamsLeftAfter,
  unitAtSpot,
} from "../engine/index.js";
import { playoffDealAt } from "./gameDoor.js";
import { OwnerName } from "./profile.jsx";

export const formatArrows = (f) => (f || []).join(" " + ARROW + " ");
/** The league's own format as its players see it: a Divisional league never had a Wild Card. */
const formatOf = (state) => formatArrows(playedFormat(state.playoffConfig.advancement, startRoundOf(state)));

/** "Friday, Jan 15 at 6am EST" - the date matters: Wild Card can be weeks off, and there
 * are two weeks before the Championship. No season on the state, no date. */
export function nextDealWords(state) {
  const year = state._meta && state._meta.seasonYear;
  const words = dealDeadlineWords(state);
  if (!Number.isInteger(year)) return words;
  const day = new Date(playoffDealAt(year, state.currentPeriod.number)).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric" });
  return day + " at " + words.replace(/^\w+ /, "");
}

/* ------------------------------------------------- the 1-for-1 reminder -- */

/** The reminder box. The same words everywhere. */
export function OneForOneNote({ style }) {
  return (
    <div className="pp-1for1" style={style}>
      <strong>{ONE_FOR_ONE_TITLE}</strong>
      <span>{ONE_FOR_ONE_TEXT}</span>
    </div>
  );
}

/** Is the Championship next, or being picked for right now? */
export function championshipAhead(state) {
  return isChampionship(state) && ["pre-deal", "dealt"].includes(state.currentPeriod.phase);
}

/* ------------------------------------------------------------- the picker -- */

const unitName = (state, unit) => {
  const p = unit && getPlayer(state, unit.ids[0]);
  if (!p) return "nobody";
  return p.name + (unit.ids.length > 1 ? " + backup" : "");
};
const unitLine = (state, unit) => {
  const p = getPlayer(state, unit.ids[0]);
  return unit.spot + " - " + unitName(state, unit) + (p && p.team ? " (" + abbrFor(p.team) + ")" : "");
};
const ORDER = ["QB", "RB1", "RB2", "RB", "WR1", "WR2", "WR3", "WR", "TE"];
const bySpot = (a, b) => ORDER.indexOf(a.spot) - ORDER.indexOf(b.spot);

/**
 * One Block and one Steal, with a second choice so that every steal happens. It takes the
 * place of SchemeForm wherever that is drawn, the commissioner's Manage Rosters included.
 */
export function PlayoffSchemeForm({ state, team, onSubmit, disabled, disabledReason }) {
  const saved = state.schemes[team.id];
  const on = saved && saved.type === "double" ? saved : null;
  const [block, setBlock] = useState((on && on.playerId) || "");
  const [steal, setSteal] = useState((on && on.stealPlayerId) || "");
  const [second, setSecond] = useState((on && on.secondPlayerId) || "");
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    setBlock((on && on.playerId) || "");
    setSteal((on && on.stealPlayerId) || "");
    setSecond((on && on.secondPlayerId) || "");
    // eslint-disable-next-line
  }, [on && on.playerId, on && on.stealPlayerId, on && on.secondPlayerId, team.id, state.currentPeriod.number]);

  if (!team.roster) return <p className="pp-sub">No roster yet this round.</p>;

  /* Closed: the reason, and nothing to fill in. */
  if (disabled && disabledReason) return <p className="pp-sub pp-scheme-closed" style={{ color: "#ff9a90" }}>{disabledReason}</p>;

  const final = isChampionship(state);
  const opponent = final ? finalOpponent(state, team.id) : null;
  const units = pickableUnits(state, team.roster).sort(bySpot);
  const unit = (id) => units.find((u) => u.ids.includes(id)) || null;
  const theirs = (u) => (u && opponent && opponent.roster ? unitAtSpot(state, opponent.roster, u.spot) : null);
  const none = !block && !steal && !second;
  const pick = { playerId: block || null, stealPlayerId: steal || null, secondPlayerId: second || null };
  const problem = none ? null : playoffSchemeProblem(state, team, pick);
  const packages = playoffDeal(state).packages && units.some((u) => u.ids.length > 1);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await onSubmit(none ? { type: "noaction", position: null, playerId: null, submittedAt: nowStamp() } : { type: "double", ...pick, submittedAt: nowStamp() });
      if (r && r.ok === false) return;
      setJustSaved(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setJustSaved(false), 4000);
    } finally {
      setBusy(false);
    }
  };

  /* In the final both names are known, so the list says them: who you get, then who you give. */
  const swapLine = (u) => (theirs(u) ? u.spot + " - get " + unitName(state, theirs(u)) + ", give " + unitName(state, u) : unitLine(state, u));
  const mineLine = (u) => unitLine(state, u);
  const select = (id, label, value, set, taken, empty, line = mineLine) => (
    <div className="pp-field">
      <label className="pp-label" htmlFor={id}>{label}</label>
      <select id={id} className="pp-select" value={value ? (unit(value) || { id: "" }).id : ""} disabled={disabled} onChange={(e) => set(e.target.value)}>
        <option value="">{empty}</option>
        {units.map((u) => <option key={u.id} value={u.id} disabled={taken.some((t) => t && u.ids.includes(t))}>{line(u)}</option>)}
      </select>
    </div>
  );
  /* The final spells the whole trade out: nobody should be surprised by what he gives. */
  const tradeLine = (id) => {
    const mine = unit(id);
    const get = theirs(mine);
    if (!mine) return null;
    if (final) return get ? <p className="pp-trade">You get <b>{unitName(state, get)}</b>. They get <b>{unitName(state, mine)}</b>.</p> : null;
    return <p className="pp-trade">You get a random <b>{mine.position}</b> from another team. They get <b>{unitName(state, mine)}</b>.</p>;
  };

  return (
    <div>
      {final ? <OneForOneNote style={{ marginBottom: 12 }} /> : null}
      {select("po-block-" + team.id, final ? "Block - they can't take this player" : "Block - nobody can steal", block, setBlock, [steal, second], "Choose a player to protect...")}
      {select("po-steal-" + team.id, final ? "Steal, first choice - the spot you trade" : "Steal, first choice - the player you give up", steal, setSteal, [block, second], final ? "Choose a trade..." : "Choose a player to give up...", swapLine)}
      {tradeLine(steal)}
      {select("po-second-" + team.id, final ? "Second choice, if they block your first" : "Second choice, if your first can't happen", second, setSecond,
        final || !unit(steal) ? [block, steal] : [block].concat(units.filter((u) => u.position === unit(steal).position).map((u) => u.id)),
        final ? "Choose another trade..." : "Choose a player at another position...", swapLine)}
      {tradeLine(second)}
      {packages && !final ? <p className="pp-hint">A quarterback or tight end and his backup always move together.</p> : null}
      {problem && (steal || second) ? <p className="pp-hint">{problem}</p> : null}
      <button className="pp-btn pp-btn-gold" disabled={disabled || busy || !!problem || (none && (!saved || saved.type === "noaction"))} onClick={submit}>
        {busy ? "Saving..." : none && on ? "Clear My Schemes" : saved ? "Update Schemes" : "Submit Schemes"}
      </button>
      {justSaved && !busy ? <span className="pp-scheme-ack">Saved</span> : null}
    </div>
  );
}

/** The ticket's words for a Block and Steal. */
export function doubleWords(state, team, sc) {
  const spotOf = (id) => {
    const u = team && team.roster ? pickableUnits(state, team.roster).find((x) => x.ids.includes(id)) : null;
    return u ? u.spot : (getPlayer(state, id) || {}).position || "player";
  };
  const name = (id) => (getPlayer(state, id) || {}).name || "?";
  const aPosition = (id) => {
    const at = (getPlayer(state, id) || {}).position || "player";
    return (at === "RB" ? "an " : "a ") + at;
  };
  const big = sc.playerId ? "Blocking " + name(sc.playerId) : "No Block";
  if (!sc.stealPlayerId) return { big, sub: "no Steal this round" };
  if (!isChampionship(state)) return { big, sub: "stealing " + aPosition(sc.stealPlayerId) + " for " + name(sc.stealPlayerId) + (sc.secondPlayerId ? " (2nd choice: " + aPosition(sc.secondPlayerId) + ")" : "") };
  return { big, sub: "trading for their " + spotOf(sc.stealPlayerId) + (sc.secondPlayerId ? ", or their " + spotOf(sc.secondPlayerId) + " if it's blocked" : "") };
}

/* -------------------------------------------------------- the ladder/table -- */

/** 8 > 6 > 4 > 2 > 1 as rounds, lit up to the one being played. */
export function PlayoffLadder({ state }) {
  const f = state.playoffConfig.advancement || [];
  const now = state.playoffConfig.completed ? FINAL_ROUND + 1 : state.currentPeriod.number;
  return (
    <ol className="pp-ladder" aria-label="Teams left each round">
      {roundsOf(state).map((r) => {
        const planned = f[r.number - 1];
        const teams = isSeasonOpening(state) ? planned : Math.min(planned, state.teams.length);
        return (
          <li key={r.number} className={r.number === now ? "now" : r.number < now ? "done" : ""}>
            <b>{teams}</b><span>{r.name}</span>
          </li>
        );
      })}
      <li className={now > FINAL_ROUND ? "now" : ""}><b>{ICON.trophy}</b><span>Champion</span></li>
    </ol>
  );
}

const SHORT = Object.fromEntries(PLAYOFF_ROUNDS.map((r) => [r.number, r.short]));

/** The line between going through and going home. */
export function CutRow({ cols, left, done = false }) {
  return (
    <tr className="pp-po-cutrow pp-po-line">
      <td colSpan={cols}><span className="pp-po-cut">{left === 1 ? "Highest score wins it all" : "Top " + left + (done ? " went through" : " go through")}</span></td>
    </tr>
  );
}

/** League -> Standings: everybody, by how far they have got. */
export function PlayoffsTablePanel({ state, myTeam }) {
  const { rows, completed } = playoffsTable(state);
  const cur = state.currentPeriod;
  const opening = isSeasonOpening(state);
  const alive = rows.filter((r) => r.alive).length;
  const left = opening || completed ? null : teamsLeftAfter(state, cur.number, alive);
  const rounds = roundsOf(state);
  /* The line, drawn where it falls right now (Scott, 2026-12-30) - while a round is on. */
  const scored = rows.some((r) => r.through != null && r.total > 0);
  const lineAt = scored && left && left < alive ? left : null;
  const final = isChampionship(state);
  return (
    <div>
      <PlayoffLadder state={state} />
      {championshipAhead(state) ? <OneForOneNote style={{ margin: "12px 0" }} /> : null}
      {opening ? (
        <p className="pp-sub" style={{ margin: "10px 0" }}>
          Highest scores go through each round. Miss the cut and your season is over.
        </p>
      ) : null}
      <table className="pp-table pp-sb-table pp-po-table">
        <thead>
          <tr>
            <th className="pp-sb-rank">#</th>
            <th className="pp-sb-team">Team</th>
            {rounds.map((r) => <th key={r.number}>{r.short}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.teamId}>
            {lineAt && r.place === lineAt + 1 ? <CutRow cols={rounds.length + 2} left={left} /> : null}
            <tr className={(myTeam && r.teamId === myTeam.id ? "pp-wk-me" : "") + (r.outRound ? " pp-po-dimrow" : "")}>
              <td className="pp-sb-rank">{opening ? "-" : r.place}</td>
              <td className="pp-sb-team">
                <span className="pp-sb-name">{r.name}{r.champion ? " " + ICON.trophy : ""}</span>
                <OwnerName teamId={r.teamId} />
                <span className="pp-po-state">
                  {r.champion ? "Champion" : r.outRound ? (r.outRound === FINAL_ROUND ? "Runner-up" : "Out - " + playoffRoundName(r.outRound)) : opening ? "" : (scored && cutWords(r, { final })) || "Still in"}
                </span>
              </td>
              {rounds.map((x) => <td key={x.number} className="pp-po-num">{r.scores[x.number] ?? "-"}</td>)}
            </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
      {left && left < alive ? <p className="pp-sub" style={{ marginTop: 8 }}>{left === 1 ? "Highest score wins it all." : "Top " + left + " of " + alive + " go through this round."}</p> : null}
      {left && left === alive ? <p className="pp-sub" style={{ marginTop: 8 }}>Nobody goes home this round. Scores carry into the next one.</p> : null}
    </div>
  );
}

/* ----------------------------------------------------- where you stand now -- */

/** A team's own line: null while it is playing the round. */
export function mySeasonState(state, team) {
  if (!team || !isNflPlayoffs(state)) return null;
  const { rows, completed } = playoffsTable(state, { live: false });
  const mine = rows.find((r) => r.teamId === team.id);
  if (!mine) return null;
  if (mine.champion) return { kind: "champion", place: 1, of: rows.length };
  if (mine.outRound || completed) return { kind: "out", place: mine.place, of: rows.length, round: mine.outRound };
  return { kind: "in" };
}

export function KnockedOutCard({ state, team }) {
  const s = mySeasonState(state, team);
  if (!s || s.kind === "in") return null;
  return (
    <div className="pp-card pp-my-card">
      <div className="pp-eyebrow">{s.kind === "champion" ? "Champion" : "Your season is over"}</div>
      <h2 className="pp-h2" style={{ margin: "4px 0" }}>{team.name} {s.kind === "champion" ? "won it all " + ICON.trophy : "finished " + placeWord(s.place) + " of " + s.of}</h2>
      {s.kind === "champion" ? null : <p className="pp-sub" style={{ margin: 0 }}>
        {s.round === FINAL_ROUND ? "You played for the championship." : "Knocked out in the " + playoffRoundName(s.round) + " round."}
        {state.playoffConfig.completed ? "" : " You can still follow every round, and Chat stays open."}
      </p>}
    </div>
  );
}

/** Between rounds: who is through, when the next deal is, and - going into the final - the rule. */
export function NextRoundCard({ state, team }) {
  const cur = state.currentPeriod;
  const s = mySeasonState(state, team);
  const playing = team && s && s.kind === "in" && !isSeasonOpening(state);
  return (
    <div className="pp-card">
      <div className="pp-eyebrow">{periodTitle(state)}</div>
      <h2 className="pp-h2" style={{ margin: "4px 0" }}>{playing ? "You're through" : "Up next"}</h2>
      <p className="pp-sub" style={{ margin: 0 }}>New rosters are dealt <strong>{nextDealWords(state)}</strong>. Schemes are due <strong>{schemeDeadlineWords(state)}</strong>.</p>
      {isChampionship(state) ? <OneForOneNote style={{ marginTop: 12 }} /> : null}
      {cur.number > 1 && carriesInto(state) ? <p className="pp-sub" style={{ margin: "8px 0 0" }}>Your {playoffRoundName(cur.number - 1)} score carries into this round.</p> : null}
    </div>
  );
}
const carriesInto = (state) => runStartsAt(state, state.currentPeriod.number) < state.currentPeriod.number;

export function PlayoffsChampionCard({ state }) {
  const { rows } = playoffsTable(state);
  return (
    <div className="pp-card pp-po-champ">
      <div className="pp-po-champ-trophy" style={{ fontSize: 40 }} aria-hidden="true">{ICON.trophy}</div>
      <div className="pp-eyebrow">Champion</div>
      <div className="pp-po-champ-name">{rows[0].name}</div>
      <div className="pp-po-podium">
        {[1, 0, 2].map((i) => rows[i]).filter(Boolean).map((r) => (
          <div key={r.teamId} className={"pp-po-step pp-po-step-" + r.place}><b>{placeWord(r.place)}</b><span>{r.name}</span></div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ the format -- */

const CUSTOM = "custom";
const keyOf = (f) => f.join("-");

/** The best format for a league of `n`: the standard one. */
export const startingPlayoffFormat = (n, startRound = 1) => playoffPresets(Math.min(n, mostTeams(startRound)), startRound)[0];

/**
 * League size and teams left each round: a preset, or the two open numbers by hand.
 * `value` is the format, [8, 6, 4, 2, 1]. `minTeams` is how many have already joined.
 */
export function PlayoffFormatPicker({ value, onChange, minTeams = PLAYOFFS_MIN_TEAMS, idPrefix = "po", startRound = 1 }) {
  const [n, a, b] = value;
  const late = startRound === 2;
  const most = mostTeams(startRound);
  const presets = playoffPresets(n, startRound);
  const listed = presets.some((p) => keyOf(p) === keyOf(value));
  const [custom, setCustom] = useState(!listed);
  const sizes = Array.from({ length: most - PLAYOFFS_MIN_TEAMS + 1 }, (_, i) => PLAYOFFS_MIN_TEAMS + i).filter((k) => k >= minTeams);
  const setAfter = (x) => {
    const options = customAfterDivisional(x);
    onChange([n, x, options.includes(b) ? b : options[0], 2, 1]);
  };
  const problem = playoffFormatProblem(value, startRound);
  const cuts = value.slice(1).map((k, i) => value[i] - k);
  const what = (i) => (i === 3 ? "highest score wins it all" : cuts[i] === 0 ? "nobody goes home, scores carry over" : cuts[i] + (cuts[i] === 1 ? " goes home" : " go home"));
  return (
    <div>
      <div className="pp-grid-2">
        <div className="pp-field">
          <label className="pp-label" htmlFor={idPrefix + "-size"}>Number Of Teams</label>
          <select id={idPrefix + "-size"} className="pp-select" value={n} onChange={(e) => { setCustom(false); onChange(startingPlayoffFormat(Number(e.target.value), startRound)); }}>
            {sizes.map((k) => <option key={k} value={k}>{k} teams{k === most ? " (the most)" : ""}</option>)}
          </select>
        </div>
        <div className="pp-field">
          <label className="pp-label" htmlFor={idPrefix + "-format"}>Teams Left Each Round</label>
          <select id={idPrefix + "-format"} className="pp-select" value={custom && !late ? CUSTOM : keyOf(value)} onChange={(e) => {
            if (e.target.value === CUSTOM) { setCustom(true); return; }
            setCustom(false);
            onChange(e.target.value.split("-").map(Number));
          }}>
            {presets.map((p) => <option key={keyOf(p)} value={keyOf(p)}>{formatArrows(playedFormat(p, startRound))}</option>)}
            {late ? null : <option value={CUSTOM}>Custom...</option>}
          </select>
        </div>
      </div>
      {custom && !late ? (
        <div className="pp-grid-2">
          <div className="pp-field">
            <label className="pp-label" htmlFor={idPrefix + "-a"}>Left After Wild Card</label>
            <select id={idPrefix + "-a"} className="pp-select" value={a} onChange={(e) => setAfter(Number(e.target.value))}>
              {customAfterWildCard(n).map((k) => <option key={k} value={k}>{k} teams</option>)}
            </select>
          </div>
          <div className="pp-field">
            <label className="pp-label" htmlFor={idPrefix + "-b"}>Left After Divisional</label>
            <select id={idPrefix + "-b"} className="pp-select" value={b} onChange={(e) => onChange([n, a, Number(e.target.value), 2, 1])}>
              {customAfterDivisional(a).map((k) => <option key={k} value={k}>{k} teams</option>)}
            </select>
          </div>
        </div>
      ) : null}
      {problem ? <p className="pp-warn">{problem}</p> : (
        <ol className="pp-playoff-weeks">
          {PLAYOFF_ROUNDS.map((r, i) => (r.number < startRound ? null : <li key={r.number}><strong>{r.name}</strong> - {value[i]} teams play, {what(i)}</li>))}
        </ol>
      )}
    </div>
  );
}

/**
 * Which round the league starts in. `rounds` is the ones still open, [{ number, dealsAt }];
 * with only one there is nothing to choose and it says so.
 */
export function StartRoundPicker({ value, onChange, rounds, maxJoined = 0 }) {
  if (rounds.length < 2) return null;
  return (
    <div className="pp-field">
      <span className="pp-label">Starts In</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {rounds.map((r) => (
          <button key={r.number} type="button" className={"pp-btn pp-btn-sm" + (value === r.number ? " pp-btn-gold" : "")} aria-pressed={value === r.number}
            disabled={maxJoined > mostTeams(r.number)} onClick={() => onChange(r.number)}>{playoffRoundName(r.number)}</button>
        ))}
      </div>
      <span className="pp-sub" style={{ display: "block", marginTop: 4 }}>
        {value === 2 ? "Three rounds, " + PLAYOFFS_MIN_TEAMS + " to " + mostTeams(2) + " teams. Good for a smaller league, or one that missed the Wild Card deal."
          : "All four rounds, " + PLAYOFFS_MIN_TEAMS + " to " + PLAYOFFS_MAX_TEAMS + " teams."}
      </span>
    </div>
  );
}

/** The commissioner's card: the same picker, until the first deal. */
export function PlayoffFormatPanel({ state, onSave }) {
  const saved = state.playoffConfig.advancement;
  const [value, setValue] = useState(saved);
  const savedStart = startRoundOf(state);
  const [start, setStart] = useState(savedStart);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValue(saved); setStart(savedStart); }, [keyOf(saved), savedStart]); // eslint-disable-line react-hooks/exhaustive-deps
  /* A league that starts in the Divisional round can only move back while the Wild Card's
   * deal is still ahead - the server says no after that. */
  const wildCardOpen = savedStart === 1 || Date.now() < playoffDealAt(state._meta.seasonYear, 1);
  const pickStart = (r) => { setStart(r); setValue(startingPlayoffFormat(Math.max(value[0], state.teams.length), r)); };
  const open = isSeasonOpening(state) && !!onSave;
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Playoff Format</h3>
      {open ? (
        <>
          <p className="pp-sub" style={{ marginBottom: 10 }}>You can change this until the first rosters are dealt. After that it is fixed.</p>
          <StartRoundPicker value={start} onChange={pickStart} rounds={[{ number: 1 }, { number: 2 }].filter((r) => r.number === 2 || wildCardOpen)} maxJoined={state.teams.length} />
          <PlayoffFormatPicker key={start} startRound={start} value={value} onChange={setValue} minTeams={Math.max(PLAYOFFS_MIN_TEAMS, state.teams.length)} idPrefix="comm-po" />
          <button className="pp-btn pp-btn-gold" disabled={busy || (keyOf(value) === keyOf(saved) && start === savedStart) || !!playoffFormatProblem(value, start)}
            onClick={async () => { setBusy(true); await onSave(value, start); setBusy(false); }}>{busy ? "Saving..." : "Save"}</button>
        </>
      ) : <p className="pp-sub" style={{ margin: 0 }}><strong>{formatOf(state)}</strong> - fixed since the first deal.</p>}
    </div>
  );
}

export function PlayoffSetupChecklist({ state }) {
  const joined = state.teams.length;
  const most = (state.playoffConfig.advancement || [PLAYOFFS_MAX_TEAMS])[0];
  const steps = [
    { done: joined >= PLAYOFFS_MIN_TEAMS, label: "Invite your league", note: "Send one invite link - everyone who opens it names their own team. " + joined + " of " + most + " in so far. It takes at least " + PLAYOFFS_MIN_TEAMS + "." },
    { done: false, label: "Check the format", note: formatOf(state) + ". If fewer teams join, it is cut down to fit whoever is in." },
    { done: false, label: "The " + periodTitle(state) + " round deals itself", note: nextDealWords(state) + ". After that nobody else can join." },
  ];
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Setting up</h3>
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

/* ----------------------------------------------- the welcome and the rules -- */

export function PlayoffsWelcome({ state, role, team, leagueName, alreadyMember, onClose, onGoTo }) {
  const commish = role === "commissioner";
  const go = (tab) => { onGoTo(tab); onClose(); };
  return (
    <div className="pp-overlay" onClick={onClose}>
      <div className="pp-overlay-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Welcome">
        <button className="pp-overlay-x" onClick={onClose} aria-label="Close">x</button>
        <h2 className="pp-h2" style={{ marginBottom: 4 }}>{alreadyMember ? "You're already in" : "Welcome to Grab Bag - Playoffs"}</h2>
        <p className="pp-sub" style={{ marginBottom: 12 }}>{leagueName}{commish ? " - you're the commissioner" : team ? " - you're " + team.name : ""}.</p>
        <div className="pp-welcome-label">How it plays</div>
        <ul className="pp-welcome-plays">
          <li><span className="pp-welcome-pip">10</span><span><strong>A new roster every round.</strong> 10 players from the teams still in the playoffs - 6 start, 4 on the bench.</span></li>
          <li><span className="pp-welcome-pip">2</span><span><strong>One Block and one Steal.</strong> Block protects a player. A Steal is a trade: you give up a player at the same position.</span></li>
          <li><span className="pp-welcome-pip">{ICON.trophy}</span><span><strong>High scores go through.</strong> {formatOf(state)}. Miss the cut and you&apos;re out.</span></li>
        </ul>
        <div className="pp-1for1" style={{ marginBottom: 14 }}><strong>Know this before the final</strong><span>{ONE_FOR_ONE_RULE}</span></div>
        <div className="pp-overlay-actions">
          {commish && isSeasonOpening(state)
            ? <button className="pp-btn pp-btn-gold" onClick={() => go("comm")}>Set up my league</button>
            : <button className="pp-btn pp-btn-gold" onClick={() => go("myteam")}>Go to My Team</button>}
          <button className="pp-btn" onClick={() => go("rules")}>Read the rules</button>
        </div>
      </div>
    </div>
  );
}

/** What the Rules tab says for this game: { quick, sections } in RulesTab's own shape. */
export function playoffRules(state, { scoring, usingApp }) {
  const f = state.playoffConfig.advancement || [];
  const deal = dealDeadlineWords(state);
  const due = schemeDeadlineWords(state);
  const quick = [
    <>Every round you&apos;re dealt a new <strong>random</strong> 10-man roster, <strong>{deal}</strong>. Only teams still playing are in the deal.</>,
    <>You get <strong>one Block and one Steal</strong> every round. They run <strong>{due}</strong>.</>,
    <>A Steal is a <strong>trade</strong>: you give up a player, and get a random one at the same position.</>,
    <>Set your 6 starters. Each locks at <strong>his own kickoff</strong>.</>,
    <>Highest scores go through: <strong>{formatOf(state)}</strong>. Miss the cut and your season is over.</>,
    <><strong>{ONE_FOR_ONE_TITLE}.</strong> {ONE_FOR_ONE_TEXT}</>,
  ];
  const cuts = PLAYOFF_ROUNDS.map((r, i) => r.number < startRoundOf(state) ? null : <><strong>{r.name}</strong> - {f[i]} teams play{i === 3 ? ", highest score is the champion." : f[i] === f[i + 1] ? ", nobody goes home." : ", the top " + f[i + 1] + " go through."}</>);
  const sections = [
    scoring,
    {
      id: "schemes", title: "Block and Steal", summary: "One of each, every round - they run " + due,
      body: [
        <><strong>Block</strong> - nobody can steal that player this round.</>,
        <><strong>Steal</strong> - give up a player and get a random one at the same position from another team. That team gets the player you gave up.</>,
        "Blocks go first, then the steals.",
        "You can't be robbed twice in a round, and nobody moves twice.",
        "A player who is being given up can't be stolen, and you can't block him either.",
        "Every steal goes through. If a position runs short, two teams who both gave one up swap with each other.",
        <>You also pick a <strong>second choice</strong> at another position. It&apos;s only used if your first can&apos;t happen - like when every other team blocked that position.</>,
        "A quarterback or tight end dealt with his backup moves with him.",
        "Coaches can't be stolen. There is no Redraw - everybody is on a team.",
        <>Nothing in by {due}? Your roster stays as dealt.</>,
      ],
    },
    {
      id: "final", title: "The Championship", summary: "Steals are 1 for 1",
      body: [
        ONE_FOR_ONE_RULE,
        "Both teams hold the same seven spots: QB, TE, RB1, RB2, WR1, WR2 and WR3.",
        <>Pick a <strong>Block</strong>, a <strong>first choice</strong> and a <strong>second choice</strong> - three different spots.</>,
        "Your second choice only counts if they blocked your first.",
        "If you both go for the same spot, that's one trade - you each wanted the other's player.",
      ],
    },
    {
      id: "roster", title: "Roster", summary: "6 starters, 4 bench",
      body: [
        "Starters: HC, QB, WR, RB, TE, FLEX. Bench: QB, TE and two more WRs or RBs.",
        <>With a lot of teams in the league, your QB and TE come with <strong>their own backups</strong> on the bench. A backup only scores if you start him.</>,
        "With plenty of teams still playing, you get two separate QBs and two separate TEs instead.",
        "Every team gets one WR1 and one RB1. All the 1s and 2s are dealt before any WR3. No WR4s or RB3s.",
        "When somebody is hurt, the next healthy man moves up and takes his number.",
        "You're never dealt two WRs or RBs from the same team until only a few teams are left.",
        "Each player locks when his own game kicks off. Bench players never score.",
      ],
    },
    {
      id: "rounds", title: "Going through", summary: formatOf(state),
      body: [
        ...cuts.filter(Boolean),
        "Every round starts from zero, unless nobody went home - then both rounds count.",
        "Knocked out? You keep the place you finished in, and you can still follow along and chat.",
        "Ties: coach win, then TDs, yards, best single player, then the higher bench.",
      ],
    },
    {
      id: "corrections", title: "Stat corrections", summary: "They count until Thursday 3am",
      body: [
        "Each round is scored Tuesday morning. A stat the league fixes before Thursday 3am counts, and can change who went through.",
        "Every correction is posted in the Activity log and under League - Stat Corrections.",
        "After Thursday 3am the round is final for good.",
      ],
    },
    usingApp,
  ].filter(Boolean);
  return { quick, sections };
}

/** "What do I do now?" for this game - guidance.js hands over here. */
export function playoffNextStep(state, role, team) {
  const cfg = state.playoffConfig || {};
  const label = periodTitle(state);
  if (cfg.completed) {
    const champ = state.teams.find((t) => t.id === cfg.champion);
    return { headline: "The season is over.", detail: champ ? champ.name + " won the championship." : "", tab: "home" };
  }
  if (role === "commissioner" && isSeasonOpening(state) && state.teams.length < PLAYOFFS_MIN_TEAMS) {
    return { headline: "Invite your league.", detail: "It takes at least " + PLAYOFFS_MIN_TEAMS + " teams. " + state.teams.length + " so far.", tab: "comm" };
  }
  if (state.currentPeriod.phase === "pre-deal") {
    return { headline: label + " is dealt " + nextDealWords(state) + ".", detail: "Nothing to do until then.", tab: null };
  }
  if (!team || !team.roster) return { headline: "You're watching this one.", detail: "Your season is over.", tab: null };
  if (state.rosterLocked || state.currentPeriod.phase !== "dealt") {
    return { headline: "Set your lineup.", detail: "Each player locks at his own kickoff.", tab: "myteam" };
  }
  return state.schemes[team.id]
    ? { headline: "Your schemes are in.", detail: "You can change them until " + schemeDeadlineWords(state) + ".", tab: "myteam" }
    : { headline: "Pick your Block and your Steal.", detail: "Due " + schemeDeadlineWords(state) + ".", tab: "myteam" };
}

/* Scoreboard helpers: the round's running total for rows that carry a score. */
export function roundTotals(state, page) {
  const { rows } = playoffsTable(state);
  const start = runStartsAt(state, page.number);
  if (start === page.number) return null;
  return Object.fromEntries(rows.map((r) => {
    let sum = 0;
    for (let n = start; n <= page.number; n++) sum += r.scores[n] || 0;
    return [r.teamId, roundPoints(sum)];
  }));
}

export const roundShort = (number) => SHORT[number] || "R" + number;
