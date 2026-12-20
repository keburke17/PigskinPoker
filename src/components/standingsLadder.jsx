/* Pigskin Poker - choosing a Full Season league's standings points.
 *
 * OQ-51 (Scott, 2026-12-20). Picked when the league is made, changeable by the
 * commissioner until Week 1 is dealt, then fixed for the season; a site admin can still
 * change it from the admin console's Tools tab. The rules are src/engine/standingsLadder.js.
 *
 * One picker, three homes: the create screen, the commissioner's Scoring tab, and Tools.
 * It shows the ladder as the numbers a team will actually be paid, place by place,
 * because "Top 3 Bonus" means nothing until you see 15, 13, 11, 9 ... 1.
 */

import { useState } from "react";
import {
  LADDER,
  LADDERS,
  LADDER_LABELS,
  cleanLadder,
  ladderFor,
  ladderKind,
} from "../engine/standingsLadder.js";
import { isSeasonOpening } from "../engine/state.js";
import { ARROW } from "../engine/constants.js";

const BLURB = {
  [LADDER.STANDARD]: "The week's winner gets one point per team in the league, and each place below gets one fewer, down to 1 for last.",
  [LADDER.BY_TWOS]: "Standard, doubled: the gap between every place is 2 points.",
  [LADDER.TOP3_BONUS]: "Standard, plus a few extra points for the top three: +3 for 1st, +2 for 2nd, +1 for 3rd.",
  [LADDER.CUSTOM]: "Type your own numbers - one for each place, 1st first.",
};

const ordinal = (n) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/** The numbers a commissioner starts from when he picks Custom: the standard ladder. */
export function customStart(places, existing) {
  if (Array.isArray(existing) && existing.length === places) return existing.map(String);
  return ladderFor(LADDER.STANDARD, null, places).map(String);
}

/**
 * The picker. Controlled: `kind` and `custom` (an array of strings while typing) come in,
 * `onChange(kind, custom)` goes out. `places` is the league's team limit - how many
 * numbers a custom ladder needs.
 */
export function StandingsLadderPicker({ kind, custom, places, onChange, disabled = false }) {
  const preview = kind === LADDER.CUSTOM
    ? (custom || []).map((x) => (x === "" ? "?" : x))
    : ladderFor(kind, null, places);
  return (
    <div className="pp-ladder-picker">
      <div className="pp-ladder-choices" role="radiogroup" aria-label="Standings points">
        {LADDERS.map((k) => (
          <button
            key={k} type="button" role="radio" aria-checked={kind === k} disabled={disabled}
            className={"pp-btn pp-btn-sm" + (kind === k ? " pp-btn-gold" : "")}
            onClick={() => onChange(k, k === LADDER.CUSTOM ? customStart(places, custom) : custom)}
          >
            {LADDER_LABELS[k]}
          </button>
        ))}
      </div>
      <p className="pp-sub" style={{ margin: "6px 0" }}>{BLURB[kind]}</p>
      {kind === LADDER.CUSTOM ? (
        <div className="pp-ladder-grid">
          {Array.from({ length: places }, (_, i) => (
            <label key={i} className="pp-ladder-cell">
              <span className="pp-label">{ordinal(i + 1)}</span>
              <input
                className="pp-input" type="number" min="0" inputMode="numeric" disabled={disabled}
                value={(custom || [])[i] ?? ""}
                onChange={(e) => {
                  const next = customStart(places, custom);
                  next[i] = e.target.value;
                  onChange(LADDER.CUSTOM, next);
                }}
              />
            </label>
          ))}
        </div>
      ) : (
        <p className="pp-sub" style={{ margin: 0 }}>
          With {places} teams: <strong>{preview.join(", ")}</strong> (1st {ARROW} last).
        </p>
      )}
    </div>
  );
}

/** The check the server makes, run first so the commissioner sees the words at once. */
export function ladderProblem(kind, custom, places) {
  const r = cleanLadder(kind, kind === LADDER.CUSTOM ? (custom || []).map((x) => (x === "" ? "" : Number(x))) : null, places);
  return r.error || null;
}

/** What gets sent: numbers for a custom ladder, null for a preset. */
export function ladderPayload(kind, custom) {
  return kind === LADDER.CUSTOM ? (custom || []).map((x) => Number(x)) : null;
}

/**
 * The commissioner's card. Editable until Week 1 is dealt (`anyTime` for the admins'
 * Tools tab), then it states the ladder and says it is fixed.
 */
export function StandingsLadderPanel({ state, onSave, anyTime = false }) {
  const places = state._meta?.maxTeams ?? 12;
  const teamCount = state.teams.length;
  const current = ladderKind(state);
  const [kind, setKind] = useState(current);
  const [custom, setCustom] = useState(
    current === LADDER.CUSTOM ? customStart(places, (state.standingsPointsOverride || []).map(String)) : null
  );
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const editable = anyTime || isSeasonOpening(state);

  if (!editable) {
    const ladder = ladderFor(current, state.standingsPointsOverride, teamCount || places);
    return (
      <div className="pp-card">
        <h3 className="pp-h3">Standings Points</h3>
        <p className="pp-sub">
          <strong>{LADDER_LABELS[current]}</strong>: {ladder.join(", ")} (1st {ARROW} last).
        </p>
        <p className="pp-sub" style={{ margin: 0 }}>
          Fixed for the season now that the first week has been dealt, so every week is paid the
          same way.
        </p>
      </div>
    );
  }

  const save = async () => {
    setSaved(false);
    const problem = ladderProblem(kind, custom, places);
    if (problem) { setError(problem); return; }
    setError(null);
    const r = await onSave(kind, ladderPayload(kind, custom));
    if (r && r.ok === false) { setError(r.message || "Could not save the standings points."); return; }
    setSaved(true);
  };

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Standings Points</h3>
      <p className="pp-sub">
        What each finishing place is worth every week.{" "}
        {anyTime
          ? "Changing it mid-season only changes weeks not yet scored."
          : "You can change this until the first week is dealt. After that it is fixed for the season."}
      </p>
      <StandingsLadderPicker
        kind={kind} custom={custom} places={places}
        onChange={(k, c) => { setKind(k); setCustom(c); setSaved(false); }}
      />
      {error ? <p className="pp-warn">{error}</p> : null}
      <button className="pp-btn pp-btn-gold" style={{ marginTop: 10 }} onClick={save}>Save Standings Points</button>
      {saved && !error ? <p className="pp-sub">Saved.</p> : null}
    </div>
  );
}
