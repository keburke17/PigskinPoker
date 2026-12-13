/* League -> Stat Corrections (OQ-45, Scott 2026-12-11 to 2026-12-13).
 *
 * Option B of the mockup: one row per week that had any, newest first, tapped open to
 * the list. A week only appears once something was corrected in it. Each correction says
 * who (and whether he started, sat on a bench, or was a free agent - "just label it as
 * FA"), which numbers moved, his points before and after, and what it did to the week.
 *
 * The week's pill says "Open until Thu 3am" while it can still change and "Final" once it
 * cannot - the one place the word appears, and only when it is true.
 *
 * Display only. Everything here is the server's record (`_meta.statCorrections`, from the
 * `stat_corrections` table); the scores themselves moved when the stat lines did.
 */

import { useState } from "react";
import { correctionsOpen, periodTitle } from "../engine/index.js";
import { EmptyState } from "./atoms.jsx";

const pts = (n) => (Math.round(Number(n || 0) * 10) / 10).toFixed(1);
const keyOf = (p) => p.type + "-" + p.number;

/** Corrections grouped by week, newest week first, each week's list newest first. */
export function correctionWeeks(state) {
  const all = (state && state._meta && state._meta.statCorrections) || [];
  const weeks = new Map();
  for (const c of all) {
    if (!c.period) continue;
    const k = keyOf(c.period);
    if (!weeks.has(k)) weeks.set(k, { period: c.period, items: [] });
    weeks.get(k).items.push(c);
  }
  return Array.from(weeks.values())
    .sort((a, b) => (a.period.type === b.period.type ? b.period.number - a.period.number : a.period.type === "playoff" ? -1 : 1))
    .map((w) => ({ ...w, items: w.items.slice().reverse() }));
}

function whoLine(c) {
  if (c.role === "fa") return "FA";
  return (c.role === "bench" ? "Bench - " : "Started - ") + (c.teamName || "a team");
}

function changesLine(c) {
  return (c.changes || []).map((x) => x.stat + " " + (x.before ?? "-") + " to " + (x.after ?? "-")).join(", ");
}

export function StatCorrectionsPanel({ state }) {
  const weeks = correctionWeeks(state);
  /* The newest week opens itself - it is the one anybody came here about. */
  const [open, setOpen] = useState(() => (weeks[0] ? { [keyOf(weeks[0].period)]: true } : {}));
  if (!weeks.length) {
    return (
      <EmptyState>
        No stat corrections yet. When the NFL corrects a stat before Thursday 3am, the week is re-scored and the
        correction shows up here.
      </EmptyState>
    );
  }
  return (
    <div>
      <p className="pp-sub" style={{ margin: "0 0 12px" }}>
        Tap a week to see its corrections. A correction counts until <strong>Thursday 3am</strong>, then the week is
        final for good.
      </p>
      {weeks.map((w) => {
        const k = keyOf(w.period);
        const isOpen = !!open[k];
        const live = correctionsOpen(state, w.period);
        const n = w.items.length;
        return (
          <div key={k} className="pp-sc-week">
            <button
              type="button"
              className="pp-sc-head"
              aria-expanded={isOpen}
              onClick={() => setOpen({ ...open, [k]: !isOpen })}
            >
              <span className="pp-sc-name">{periodTitle(state, w.period)}</span>
              <span className="pp-sc-count">{n + (n === 1 ? " correction" : " corrections")}</span>
              <span className={"pp-sc-pill" + (live ? " pp-sc-pill-open" : "")}>{live ? "Open until Thu 3am" : "Final"}</span>
              <span className="pp-sc-caret" aria-hidden="true">{isOpen ? "-" : "+"}</span>
            </button>
            {isOpen ? (
              <div className="pp-sc-list">
                {w.items.map((c, i) => {
                  /* One pass that corrects several starters re-scores the week once, so
                   * every row of it carries the same sentence: say it once, under the
                   * last row of the batch. */
                  const next = w.items[i + 1];
                  const lastOfBatch = !next || next.at !== c.at || next.effect !== c.effect;
                  const prev = w.items[i - 1];
                  const batched = (prev && prev.at === c.at && prev.effect === c.effect) || !lastOfBatch;
                  const effect = lastOfBatch ? (batched && c.role === "starter" ? "Together: " + c.effect : c.effect) : null;
                  return (
                  <div key={c.id} className="pp-sc-item">
                    <div className="pp-sc-row">
                      <span className="pp-sc-player">
                        {c.player} <small>{c.position + (c.nflTeam ? " - " + c.nflTeam : "")}</small>
                      </span>
                      <span className="pp-sc-pts">
                        <span className="pp-sc-was">{pts(c.pointsBefore)}</span> to <b>{pts(c.pointsAfter)}</b>
                      </span>
                    </div>
                    <div className="pp-sc-who">{whoLine(c) + (changesLine(c) ? " - " + changesLine(c) : "")}</div>
                    {effect ? (
                      <div className={"pp-sc-effect" + (c.role === "starter" && c.effect !== "No places change." ? " pp-sc-moved" : "")}>
                        {effect}
                      </div>
                    ) : null}
                  </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
