/* Pigskin Poker - choosing the playoffs: start week, teams in, and teams left each round.
 *
 * OQ-51 (Scott, 2026-12-20). The start week is NFL Week 14 to 18 and the bracket is over by
 * Week 18, and "depending on what you select there should be presets for teams left each
 * round" - so the rounds on offer come from src/engine/playoffFormats.js, worked out from
 * the week and the bracket size, with the week each round is played spelled out beneath.
 * PRESETS ONLY for a commissioner (Scott, 2026-12-20: "no playoffs can be typed in at the
 * moment. just preset"). "Type my own" is the site admins', on Tools, for fixing a league.
 *
 * One picker, three homes: the create screen, the Commish tab (until the first deal), and
 * the admins' Tools tab (`anyTime`: any week 1-23, held only to the engine's checks).
 */

import { useState } from "react";
import {
  ARROW,
  advancementOptions,
  defaultFormat,
  formatWeeks,
  playoffPlanProblem,
  playoffStartWeeks,
} from "../engine/index.js";

const CUSTOM = "custom";
const key = (adv) => (adv || []).join("-");

/** What a commissioner starts from for a week and a bracket size. */
export function startingFormat(bracketSize, startWeek, current) {
  const options = advancementOptions(bracketSize, startWeek);
  if (current && options.some((o) => key(o.advancement) === key(current))) return current;
  return defaultFormat(bracketSize, startWeek) || current || [Number(bracketSize), 1];
}

/**
 * Controlled: `value` is `{ startWeek, bracketSize, advancement }` (startWeek "" until
 * chosen); `onChange(next)` gets the same shape. `maxTeams` caps the bracket.
 * `lockBracket` greys out the size and the rounds (a season that began with no week).
 */
export function PlayoffPicker({ value, onChange, maxTeams, anyTime = false, lockBracket = false, idPrefix = "po" }) {
  const { startWeek, bracketSize, advancement } = value;
  const week = startWeek === "" || startWeek == null ? null : Number(startWeek);
  const options = week ? advancementOptions(bracketSize, week) : [];
  const listed = options.some((o) => key(o.advancement) === key(advancement));
  const [typing, setTyping] = useState(anyTime && !listed && !!week && !!advancement);
  const [typed, setTyped] = useState(key(advancement).replace(/-/g, ", "));
  const weeks = anyTime ? Array.from({ length: 23 }, (_, i) => i + 1) : playoffStartWeeks();
  const sizes = Array.from({ length: Math.max(1, (maxTeams || 12) - 1) }, (_, i) => i + 2);

  /* A new week starts from that week's best format - Week 17 after Week 18 is 8-4-1, not
   * the 8-1 Week 18 forced. */
  const pickWeek = (w) => {
    if (!lockBracket && w !== "") setTyping(false);
    onChange({
      startWeek: w,
      bracketSize,
      advancement: lockBracket || w === "" ? advancement : startingFormat(bracketSize, Number(w)),
    });
  };
  const pickSize = (n) => { setTyping(false); onChange({ startWeek, bracketSize: n, advancement: week ? startingFormat(n, week) : [n, 1] }); };
  const pickFormat = (k) => {
    if (k === CUSTOM) { setTyping(true); setTyped(key(advancement).replace(/-/g, ", ")); return; }
    setTyping(false);
    onChange({ startWeek, bracketSize, advancement: k.split("-").map(Number) });
  };
  const typeFormat = (text) => {
    setTyped(text);
    onChange({ startWeek, bracketSize, advancement: text.split(",").map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && n > 0) });
  };

  /* Grouped by how many weeks of playoff football each takes. */
  const groups = [];
  options.forEach((o) => {
    let g = groups.find((x) => x.rounds === o.rounds);
    if (!g) groups.push((g = { rounds: o.rounds, list: [] }));
    g.list.push(o.advancement);
  });
  const plan = week && !anyTime ? playoffPlanProblem(week, advancement) : null;
  const played = week ? formatWeeks(week, advancement) : [];

  return (
    <div className="pp-playoff-picker">
      <div className="pp-field">
        <label className="pp-label" htmlFor={idPrefix + "-week"}>Playoffs Start In</label>
        <select id={idPrefix + "-week"} className="pp-select" value={week ?? ""} onChange={(e) => pickWeek(e.target.value === "" ? "" : Number(e.target.value))}>
          <option value="">Choose a week</option>
          {weeks.map((w) => <option key={w} value={w}>Week {w}</option>)}
        </select>
        {anyTime ? null : <p className="pp-sub" style={{ margin: "4px 0 0" }}>Week 14 at the earliest. The playoffs are over by the end of Week 18.</p>}
      </div>
      <div className="pp-grid-2">
        <div className="pp-field">
          <label className="pp-label" htmlFor={idPrefix + "-size"}>Teams In The Playoffs</label>
          <select id={idPrefix + "-size"} className="pp-select" value={bracketSize} disabled={lockBracket} onChange={(e) => pickSize(Number(e.target.value))}>
            {(sizes.includes(Number(bracketSize)) ? sizes : [Number(bracketSize), ...sizes]).map((n) => <option key={n} value={n}>{n} teams</option>)}
          </select>
        </div>
        <div className="pp-field">
          <label className="pp-label" htmlFor={idPrefix + "-format"}>Teams Left Each Round</label>
          <select
            id={idPrefix + "-format"} className="pp-select" disabled={lockBracket || !week}
            value={!week ? "" : typing || !listed ? CUSTOM : key(advancement)}
            onChange={(e) => pickFormat(e.target.value)}
          >
            {!week ? <option value="">Pick a start week first</option> : null}
            {groups.map((g) => (
              <optgroup key={g.rounds} label={g.rounds + " week" + (g.rounds === 1 ? "" : "s") + " of playoffs"}>
                {g.list.map((a) => <option key={key(a)} value={key(a)}>{a.join(" " + ARROW + " ")}</option>)}
              </optgroup>
            ))}
            {week && anyTime ? <option value={CUSTOM}>Type my own...</option> : null}
            {week && !anyTime && !listed ? <option value={CUSTOM} disabled>{(advancement || []).join(" " + ARROW + " ")} (not offered - pick one)</option> : null}
          </select>
        </div>
      </div>
      {week && anyTime && (typing || !listed) && !lockBracket ? (
        <div className="pp-field">
          <input className="pp-input" value={typed} onChange={(e) => typeFormat(e.target.value)} aria-label="Teams left after each round" placeholder={bracketSize + ", ..., 1"} />
          <p className="pp-sub" style={{ margin: "4px 0 0" }}>Teams left after each round, starting with {bracketSize} and ending at 1 - the champion.</p>
        </div>
      ) : null}
      {played.length ? (
        <ol className="pp-playoff-weeks">
          {played.map((w) => (
            <li key={w.week} className={w.week > 18 ? "pp-playoff-late" : ""}>
              <strong>Week {w.week}</strong> - {w.teams} teams play
            </li>
          ))}
          <li><strong>After Week {played[played.length - 1].week}</strong> - 1 champion</li>
        </ol>
      ) : null}
      {plan ? <p className="pp-warn">{plan}</p> : null}
    </div>
  );
}
