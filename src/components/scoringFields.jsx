/* Pigskin Poker - the scoring boxes: yards per point, touchdowns, and the Coach.
 *
 * One set of fields for the commissioner's Scoring card and, since 2026-12-20 (Scott), the
 * create screen of both poker games - "they should about mirror each other regarding the
 * settings they share". Controlled: `cfg` holds the values as typed, `onChange(next)`.
 * `scoringToSave` turns what was typed into numbers the server takes.
 */
import { DEFAULT_SCORING } from "../engine/index.js";

/* Three short rows of three - the same nine boxes the Scoring card always had, laid out
 * so they read as three decisions rather than a tower of nine. */
const ROWS = [
  ["Yards per point", [["passYardsPerPoint", "Passing"], ["rushYardsPerPoint", "Rushing"], ["recYardsPerPoint", "Receiving"]]],
  ["Points per TD", [["pointsPerPassTD", "Passing"], ["pointsPerRushTD", "Rushing"], ["pointsPerRecTD", "Receiving"]]],
  ["Coach", [["coachWin", "Win"], ["coachTie", "Tie"], ["coachLoss", "Loss"]]],
];

export function ScoringFields({ cfg, onChange, idPrefix = "sc" }) {
  return (
    <div className="pp-score-fields">
      {ROWS.map(([title, boxes]) => (
        <fieldset className="pp-score-row" key={title}>
          <legend className="pp-label">{title}</legend>
          <div className="pp-score-grid">
            {boxes.map(([k, label]) => (
              <label className="pp-score-box" key={k} htmlFor={idPrefix + "-" + k}>
                <span>{label}</span>
                <input
                  id={idPrefix + "-" + k} className="pp-input" type="number" inputMode="numeric" value={cfg[k]}
                  onChange={(e) => onChange(Object.assign({}, cfg, { [k]: e.target.value }))}
                />
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** What was typed, as the numbers the server saves - blanks fall back as they always have. */
export function scoringToSave(cfg) {
  return {
    passYardsPerPoint: Number(cfg.passYardsPerPoint) || DEFAULT_SCORING.passYardsPerPoint,
    rushYardsPerPoint: Number(cfg.rushYardsPerPoint) || DEFAULT_SCORING.rushYardsPerPoint,
    recYardsPerPoint: Number(cfg.recYardsPerPoint) || DEFAULT_SCORING.recYardsPerPoint,
    pointsPerPassTD: Number(cfg.pointsPerPassTD) || 0,
    pointsPerRushTD: Number(cfg.pointsPerRushTD) || 0,
    pointsPerRecTD: Number(cfg.pointsPerRecTD) || 0,
    /* Carried, not edited: these score stat lines recorded before the 2026-08-28 split
     * and must keep the values those lines were entered under. */
    yardsPerPoint: Number(cfg.yardsPerPoint) || DEFAULT_SCORING.yardsPerPoint,
    pointsPerTD: Number(cfg.pointsPerTD) || 0,
    coachWin: Number(cfg.coachWin) || 0,
    coachTie: Number(cfg.coachTie) || 0,
    coachLoss: Number(cfg.coachLoss) || 0,
  };
}
