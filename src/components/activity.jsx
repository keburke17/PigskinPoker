/* The week's action.
 *
 * WHY THIS EXISTS. Picking a scheme and then finding out what it did to you is the best
 * moment in the game, and seeing what it did to everyone else is half the fun of the
 * week. That was filed three taps down - open the app on the Week screen, tap League,
 * tap Activity, third sub-tab behind a table nobody came for - and it arrived as grey
 * 13px prose with every week ever stacked in one list. Scott's call on 2026-09-08
 * (OQ-20): it belongs on the week screen, under your own card, ahead of the league
 * table.
 *
 * ONE ROW, TWO SCREENS. `ActivityEvent` is the single row implementation; the week card
 * here and the full log on League -> Activity both draw it, so the two cannot drift.
 * The full log keeps its own job - every week, oldest at the bottom - and is where the
 * "All weeks" link goes.
 *
 * WHAT THE LOG ACTUALLY CARRIES, and why this file works the way it does. An entry is
 * { id, period, periodLabel, ts, type, text } and nothing else - no acting team, no
 * player ids, no structured fields at all. The prose is written by the engine, and it
 * cannot be enriched from here for two separate reasons:
 *
 *   1. `tests/parity.test.js` compares whole states field for field against the
 *      artifact after processSchemes. Adding a key to an entry IS an engine change and
 *      would fail it.
 *   2. `decompose.js` persists only `type` and `text` (payload is written empty), so a
 *      new field would not survive a save and reload even if the engine wrote one.
 *
 * So the chip comes from `type`, which is real and reliable, and the sentence is the
 * engine's own words, verbatim. The one soft edge is marking the rows that are YOURS:
 * with no team id on an entry, this matches your team's name inside the text. A miss
 * leaves a row untinted and a false positive tints one that only mentions you - neither
 * is worse than the flat grey list this replaces. Giving the log real fields is worth
 * doing one day; it is an engine change and an OQ, not a thing to sneak in here.
 */

import { ICON, abbrFor, isChampionship, isNflPlayoffs, isTable, periodTeams, periodWord } from "../engine/index.js";
import { moveChip, moveHeadline, weekMoves } from "./weekMoves.js";
import { OneForOneNote } from "./nflPlayoffs.jsx";
import { OwnerName, WithOwners } from "./profile.jsx";

/* The chip is the whole point of the redesign: colour tells you which scheme fired
 * before you have read a word. Types that are not a manager's action - a finalized
 * week, the clock, a warning - get a quieter chip rather than none, so every row keeps
 * the same shape and the list reads as one column. */
const CHIP = {
  block: { label: "Block", cls: "pp-chip-block" },
  steal: { label: "Steal", cls: "pp-chip-steal" },
  "steal-failed": { label: "No target", cls: "pp-chip-quiet" },
  redraw: { label: "Redraw", cls: "pp-chip-redraw" },
  /* "Result", not "Final": a week takes stat corrections until Thursday 3am, and Scott
   * does not want it called final before then (OQ-45, 2026-12-13). */
  result: { label: "Result", cls: "pp-chip-result" },
  warning: { label: "Heads up", cls: "pp-chip-quiet" },
  "playoffs-start": { label: "Playoffs", cls: "pp-chip-result" },
  advance: { label: "Advance", cls: "pp-chip-result" },
  champion: { label: "Champion", cls: "pp-chip-result" },
  auto: { label: "Clock", cls: "pp-chip-quiet" },
  correction: { label: "Stat fix", cls: "pp-chip-quiet" },
  /* A commissioner setting another team's lineup or scheme (OQ-41 step #9, 2026-12-11) -
   * the whole point of the line is that the league can see it, so it gets a chip. */
  lineup: { label: "Commish", cls: "pp-chip-quiet" },
  /* A scoring change, and the deal that puts it in force (OQ-41 step #10). */
  rules: { label: "Rules", cls: "pp-chip-quiet" },
};

export function chipFor(type) {
  return CHIP[type] || null;
}

/* Unchanged from the version that lived in standings.jsx - the same glyph for the same
 * type, so the full log looks like it always did apart from the chip beside it. */
export function iconFor(type) {
  return (
    {
      steal: ICON.football,
      "steal-failed": ICON.warn,
      redraw: ICON.redraw,
      block: ICON.shield,
      result: ICON.flag,
      warning: ICON.warn,
      "playoffs-start": ICON.trophy,
      advance: ICON.forward,
      champion: ICON.trophy,
      auto: ICON.clock,
      correction: ICON.warn,
      lineup: ICON.crown,
      rules: ICON.flag,
    }[type] || "*"
  );
}

/** Does this entry mention the given team? See the note at the top of the file: the log
 *  has no team id, so a name match is the only signal available. Exported so the
 *  heuristic is testable on its own rather than only through a rendered row. */
export function mentionsTeam(entry, teamName) {
  if (!entry || !teamName) return false;
  return String(entry.text || "").indexOf(teamName) !== -1;
}

/** The events belonging to one period, newest first. Compared on type AND number
 *  because a regular Week 3 and Playoff Round 3 are different periods with the same
 *  number. */
export function eventsForPeriod(activityLog, period) {
  if (!period) return [];
  return (activityLog || [])
    .filter((e) => e.period && e.period.type === period.type && e.period.number === period.number)
    .slice()
    .reverse();
}

/**
 * The words a row shows. The engine's own sentence, verbatim - except the week's result
 * line, which the engine writes as "Week 3 final - ..." (the artifact's words, pinned by
 * tests/parity.test.js) and the screen says "scored" instead: a week takes stat
 * corrections until Thursday 3am, and "final implies it's over" (Scott, OQ-45).
 */
export function eventText(entry) {
  let text = String((entry && entry.text) || "");
  if (entry && entry.type === "result") return text.replace(/^(.*?) final - /, "$1 scored - ");
  /* Scott, 2026-12-16: the log "doesnt need to state things are done automatically", nor
   * "8 players added 9 retired". The server still WRITES both - they are the record an
   * admin reads when a week goes wrong - and the screen leaves them out, which also tidies
   * every line written before today. "Rosters dealt automatically for Week 3 (6 teams).
   * Pool refreshed first: 8 added, 9 retired." reads "Rosters dealt for Week 3 (6 teams)." */
  text = text.replace(/ automatically\b/g, "");
  if (entry && entry.type === "deal") text = text.replace(/ Pool (refreshed first|NOT refreshed)\b.*$/, "");
  return text;
}

export function ActivityEvent({ entry, myTeamName, onSeeCorrections }) {
  const chip = chipFor(entry.type);
  const mine = mentionsTeam(entry, myTeamName);
  /* OQ-45: a stat correction says what moved; the tab says the rest. The link only
   * appears where there is a tab to go to. */
  const link = entry.type === "correction" && onSeeCorrections && /^Stat correction/.test(entry.text || "");
  return (
    <div className={"pp-ev" + (mine ? " pp-ev-mine" : "")}>
      <span className="pp-ev-glyph">{iconFor(entry.type)}</span>
      <p className="pp-ev-line">
        {chip ? <span className={"pp-chip " + chip.cls}>{chip.label}</span> : null}
        <WithOwners text={eventText(entry)} />
        {link ? (
          <>
            {" "}
            <button type="button" className="pp-linkbtn pp-ev-link" onClick={onSeeCorrections}>See Stat Corrections</button>
          </>
        ) : null}
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- receipts --
 * The Week screen's card, rebuilt 2026-10-16 as "Around the league, with receipts" -
 * Scott's pick out of nine mockups across three rounds. One tile per team, yours first
 * and full width, each carrying that team's transaction lines in the same ADD / DROP /
 * STOLEN / BLOCK vocabulary as the result ticket. Every line names the other side of
 * the move - "stolen from Blitz Brothers", "from free agency" - which was his one
 * request on top of the mockup.
 *
 * The full log on League -> Activity is unchanged: every week, the engine's own
 * sentences, ActivityEvent above. This card is the week; that is the record. */

const TAG = { add: "ADD", drop: "DROP", stolen: "STOLEN", block: "BLOCK", none: "NONE", empty: "EMPTY" };

/* The player's NFL team, when the name and position pick out exactly one player. The
 * log carries a name, not an id, so an ambiguous name simply goes without. */
function nflTeamOf(state, name, position) {
  if (!state || !state.playerPool) return null;
  const hits = state.playerPool.filter((p) => p.name === name && p.position === position);
  return hits.length === 1 && hits[0].team ? abbrFor(hits[0].team) || hits[0].team : null;
}

export function TxLines({ lines, state, compact }) {
  return (
    <div className={"pp-tx" + (compact ? " pp-tx-compact" : "")}>
      {lines.map((l, i) => {
        const nfl = l.kind === "none" || l.kind === "empty" ? null : nflTeamOf(state, l.player, l.position);
        return (
          <div key={i} className="pp-tx-row">
            <span className={"pp-tx-tag pp-tx-" + l.kind}>{l.tag || TAG[l.kind]}</span>
            <span className="pp-tx-text">
              <b>{l.player}{l.plus || ""}</b>
              {l.kind !== "none" && l.kind !== "empty" ? <span className="pp-tx-pos">{" " + l.position + (nfl ? " " + nfl : "")}</span> : null}
              <small>{l.note}</small>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function MoveTile({ state, tm, mine, onOpenTeam }) {
  const chip = moveChip(tm);
  return (
    <div className={"pp-mtile " + chip.cls.replace("pp-chip-", "pp-tk-") + (mine ? " pp-mtile-mine" : "") + (tm.hit && !mine ? " pp-mtile-hit" : "")}>
      <div className="pp-mtile-head">
        <span className="pp-mtile-name">
          {onOpenTeam ? <button type="button" className="pp-team-tap" onClick={() => onOpenTeam(tm.teamId)}>{tm.teamName}</button> : tm.teamName}
          <OwnerName teamId={tm.teamId} />
        </span>
        {mine ? <span className="pp-you">You</span> : null}
        {mine ? <span className={"pp-chip " + chip.cls}>{chip.label}</span> : null}
      </div>
      {/* Your own tile IS the result announcement - there is no separate banner on this
        * screen (Scott, 2026-10-16) - so it leads with the sentence, not the one word. */}
      <div className="pp-mtile-word">{mine && (tm.scheme || tm.lines.length) ? moveHeadline(tm) : chip.label}</div>
      {tm.lines.length > 0
        ? <TxLines lines={tm.lines} state={state} compact={!mine} />
        : <p className="pp-mtile-quiet">Roster unchanged</p>}
    </div>
  );
}

/** The card on the Week screen: this period's moves, team by team. */
export function WeekActivityCard({ state, myTeam, onSeeAll, onOpenTeam = null }) {
  const roundWord = periodWord(state);
  const playing = new Set(periodTeams(state).map((t) => t.id));
  const { any, teams, unread } = weekMoves(state);
  const tiles = teams.filter((t) => playing.has(t.teamId) || t.lines.length > 0);
  const mine = myTeam ? tiles.find((t) => t.teamId === myTeam.id) : null;
  const others = tiles.filter((t) => t !== mine);
  return (
    <div className="pp-card">
      <div className="pp-card-head">
        <h3 className="pp-h3" style={{ marginBottom: 0 }}>Around the league</h3>
        {onSeeAll ? (
          <button type="button" className="pp-linkbtn" onClick={onSeeAll}>All {roundWord}s {ICON.caretRight}</button>
        ) : null}
      </div>
      {!any ? (
        <p className="pp-sub" style={{ margin: 0 }}>
          Nothing yet this {roundWord}. Every {isTable(state) ? "player" : "team"}&apos;s {isNflPlayoffs(state) ? "steals and blocks" : "steals, blocks and redraws"} appear
          here the moment schemes are processed.
        </p>
      ) : (
        <>
          {isChampionship(state) ? <OneForOneNote style={{ marginBottom: 12 }} /> : null}
          <div className="pp-mtiles">
            {mine ? <MoveTile state={state} tm={mine} mine onOpenTeam={onOpenTeam} /> : null}
            {others.map((tm) => <MoveTile key={tm.teamId} state={state} tm={tm} onOpenTeam={onOpenTeam} />)}
          </div>
          {unread.length > 0 ? (
            <div style={{ marginTop: 10 }}>
              {unread.map((entry) => <ActivityEvent key={entry.id} entry={entry} myTeamName={myTeam ? myTeam.name : null} />)}
            </div>
          ) : null}
          <p className="pp-mtile-key">A red outline means that team had a player stolen.</p>
        </>
      )}
    </div>
  );
}
