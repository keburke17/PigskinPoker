/* Pigskin Poker UI - table mode (issue #75, OQ-30; the lobby, OQ-39).
 *
 * The screens only a table has: its record (hands won and lost, in place of a season's
 * standings), a player's own seat, and the dealer's lobby. Everything here reads
 * `src/engine/table.js`; nothing here decides a rule.
 *
 * WHO CAN PRESS WHAT is the server's call, not these buttons'. A player moves only their
 * own seat, and only the dealer deals somebody in, reorders the line or removes a player.
 * The buttons are drawn to match, but server/operations.js is what enforces it.
 */

import { useRef, useState } from "react";
import {
  SEAT,
  TABLE_FILL,
  TABLE_SEATS_MAX,
  autoSeatIds,
  handHistory,
  lobbyLine,
  lobbyOf,
  periodTeamIds,
  periodTitle,
  seatOf,
  seatsFree,
  seatsTaken,
  tableFill,
  tableRecord,
  tableSeats,
} from "../engine/index.js";
import { CP, ICON } from "../engine/constants.js";
import { EmptyState, SchemeStatus } from "./atoms.jsx";
import { OwnerName } from "./profile.jsx";

/* No poker words on screen (Scott, 2026-12-16): a player is IN for the week or OUT, or
 * waiting in line - never "seated". The code still says seat; that is not a leftover. */
export const SEAT_LABEL = {
  [SEAT.SEATED]: "IN",
  [SEAT.WAITING]: "In line",
  [SEAT.SITTING_OUT]: "OUT",
  [SEAT.LEFT]: "Left",
};

/* The pill beside each name on the Leaderboard, and on My Team. */
const SEAT_PILL = {
  [SEAT.SEATED]: "in",
  [SEAT.WAITING]: "line",
  [SEAT.SITTING_OUT]: "out",
  [SEAT.LEFT]: "left",
};

/* OQ-39: the three ways a weekly league fills its open spots. The create-a-league form
 * shows the same three, so they are worded once, here (plainer since 2026-12-16, Scott:
 * a commissioner should be able to pick one without guessing). */
export const FILL_CHOICES = [
  { value: TABLE_FILL.DEALER, title: "Commish picks",
    body: "Nobody new gets in until you tap Put In. Players already in stay in.",
    best: "a group of friends where you decide who plays." },
  { value: TABLE_FILL.LINE, title: "Next in line",
    body: "When the week is dealt Tuesday morning, open spots go to whoever has waited longest. Nothing for you to do.",
    best: "hands off - the league runs itself." },
  { value: TABLE_FILL.PLAYER, title: "Players opt in",
    body: "Each player in line taps I'm In for the week. If more tap in than there are spots, whoever has waited longest gets in.",
    best: "people who only want to play some weeks." },
];

const FILL_HINT = {
  [TABLE_FILL.DEALER]: "Tap Put In on anyone in line to give them a spot. The line is still kept, in case you switch to Next in line later.",
  [TABLE_FILL.LINE]: "When the next week is dealt, open spots go to the front of the line. Put In or Hold Back anyone to change that before then.",
  [TABLE_FILL.PLAYER]: "Players who tap I'm In get a spot by their place in line if there's room. Anyone who hasn't tapped keeps waiting.",
};

const mono = { textAlign: "right", fontFamily: "var(--font-mono)" };

const dealt = (state) => state.currentPeriod.phase !== "pre-deal";

/** "Week 14" - the week the lobby is filling: the next one once this one is dealt. */
function nextHandTitle(state) {
  const p = state.currentPeriod;
  if (!dealt(state)) return periodTitle(state);
  const nfl = state._meta && state._meta.nflWeek;
  return periodTitle(state, { ...p, number: p.number + 1, nflWeek: nfl != null ? nfl + 1 : null });
}

/** 1st, 2nd, 3rd. */
function ordinal(n) {
  const r = n % 100;
  if (r >= 11 && r <= 13) return n + "th";
  return n + (["th", "st", "nd", "rd"][n % 10] || "th");
}

/** What a player's status means for the week in play right now, or "" if nothing to say. */
function handNote(state, teamId) {
  if (!dealt(state)) return "";
  const inHand = periodTeamIds(state).includes(teamId);
  const seat = seatOf(state, teamId);
  const removed = lobbyOf(state, teamId).removed;
  const now = periodTitle(state);
  if (inHand && removed) return "plays out " + now + ", then removed";
  if (inHand && seat !== SEAT.SEATED) return "plays out " + now + ", then out";
  if (!inHand && seat === SEAT.SEATED) return "in from " + nextHandTitle(state);
  return "";
}

/* ============================== Leaderboard ============================== */

/* Was "Table Record" (Scott, 2026-12-16). Wins and weeks played only: over a season of
 * weekly games nearly everyone loses most weeks, so a Lost column made every record look
 * terrible. tableRecord still counts losses, and still breaks a tie in wins by fewer of
 * them - this only stops showing the column. */
export function TableRecordPanel({ state, myTeam }) {
  const record = tableRecord(state);
  const hands = handHistory(state);
  const nextShort = nextHandTitle(state).replace(/^Week /, "Wk ");
  let rank = 0;
  return (
    <>
      <h3 className="pp-h3" style={{ marginBottom: 4 }}>Leaderboard</h3>
      <p className="pp-sub" style={{ marginBottom: 10 }}>
        Win a week by finishing first in it. A tie for first is a win for both.{" "}
        {seatsTaken(state)} in for {nextHandTitle(state)}, up to {tableSeats(state)} a week.
      </p>
      {record.length === 0 ? (
        <EmptyState>Nobody has joined yet.</EmptyState>
      ) : (
        <div className="pp-table-scroll">
          <table className="pp-table pp-lb">
            <thead>
              <tr>
                <th aria-label="Place"></th>
                <th>Player</th>
                <th style={{ textAlign: "right" }}>Wins</th>
                <th style={{ textAlign: "right" }}>Weeks</th>
                <th style={{ textAlign: "right" }}>{nextShort}</th>
              </tr>
            </thead>
            <tbody>
              {record.map((r, i) => {
                /* OQ-39 (Scott, J): somebody who has gone stays on the board, greyed -
                 * their weeks happened, and everyone they beat was beaten. */
                const gone = r.seat === SEAT.LEFT;
                if (i === 0 || r.won !== record[i - 1].won) rank = i + 1;
                const pill = gone && r.removed ? "Removed" : SEAT_LABEL[r.seat];
                const leader = i === 0 && r.won > 0;
                return (
                  <tr key={r.teamId} className={(leader ? "pp-standings-first " : "") + (gone ? "pp-table-gone" : "")}>
                    <td className="pp-lb-rank">{rank}</td>
                    <td style={{ fontWeight: myTeam && myTeam.id === r.teamId ? 800 : 700 }}>
                      {leader ? <span className="pp-crown">{ICON.crown}</span> : null}
                      {r.name}
                      <OwnerName teamId={r.teamId} />
                    </td>
                    <td style={{ ...mono, fontWeight: 800, fontSize: 15, color: gone ? undefined : "var(--gold-bright)" }}>{r.won}</td>
                    <td style={{ ...mono, color: "var(--text-dim)" }}>{r.played}</td>
                    <td style={{ textAlign: "right" }}>
                      <span className={"pp-lb-pill pp-lb-" + SEAT_PILL[r.seat]}
                        title={gone && r.lastHand ? "Last played " + periodTitle(state, { type: "week", number: r.lastHand }) : undefined}>{pill}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Week cards (Scott, 2026-12-16, look A): the winner big, then 2nd and 3rd, and
        * where you finished - in place of a line of plain text per week. */}
      <h3 className="pp-h3" style={{ marginTop: 18 }}>Weeks Played</h3>
      {hands.length === 0 ? (
        <p className="pp-sub">No week has been finished yet.</p>
      ) : (
        hands.map((h) => {
          const winners = h.results.filter((r) => r.rank === 1);
          const chasers = h.results.filter((r) => r.rank > 1).slice(0, 2);
          const mine = myTeam ? h.results.find((r) => r.teamId === myTeam.id) : null;
          const you = !myTeam ? ""
            : !mine ? "You sat out"
              : mine.rank === 1 ? (winners.length > 1 ? "You tied for 1st - a win" : "You won it")
                : "You finished " + ordinal(mine.rank);
          return (
            <div key={h.label} className="pp-wk-card">
              <div className="pp-wk-card-top">
                <span>{h.label}</span>
                <span>{h.results.length} played</span>
              </div>
              <div className="pp-wk-card-win">
                <span className="pp-crown">{ICON.crown}</span>
                <span className="pp-wk-card-name">{winners.map((r) => r.teamName).join(" and ")}</span>
                <span className="pp-wk-card-score">{winners.length ? winners[0].rawScore : ""}</span>
              </div>
              {chasers.length ? (
                <div className="pp-wk-card-chips">
                  {chasers.map((r) => (
                    <span key={r.teamId} className="pp-wk-card-chip">
                      {ordinal(r.rank)} {r.teamName} <span className="pp-wk-card-chip-score">{r.rawScore}</span>
                    </span>
                  ))}
                </div>
              ) : null}
              {you ? <div className={"pp-wk-card-you" + (mine && mine.rank === 1 ? " won" : "")}>{you}</div> : null}
            </div>
          );
        })
      )}
    </>
  );
}

/* ================================ My seat ================================ */

/** Runs one server call with a busy flag and an error line. */
function useAct() {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const act = async (key, fn) => {
    setBusy(key); setError(null);
    try {
      const r = await fn();
      if (r && r.ok === false) setError(r.message || r.error || "That did not work.");
      return r;
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, act };
}

/**
 * A player's own status, on My Team. In the next week, waiting in line, sitting out or gone,
 * and the moves a player has on their own: sit out, join the line, say I'm In, leave.
 */
export function MySeatCard({ state, team, onSetSeat, lobbyOps }) {
  const { busy, error, act } = useAct();
  const [confirmLeave, setConfirmLeave] = useState(false);
  /* Sitting out asks first (Scott, 2026-12-09): "I'm Back" puts you at the BACK of the
   * line, so one stray tap with people waiting can hand your spot to someone else. */
  const [confirmSitOut, setConfirmSitOut] = useState(false);
  const seat = seatOf(state, team.id);
  const me = lobbyOf(state, team.id);
  const fill = tableFill(state);
  const next = nextHandTitle(state);
  const line = lobbyLine(state);
  const place = line.indexOf(team.id) + 1;
  const autoIn = autoSeatIds(state).includes(team.id);
  const free = seatsFree(state);
  const move = (to) => act(to, () => onSetSeat(team.id, to)).then(() => { setConfirmLeave(false); setConfirmSitOut(false); });
  const waiting = line.filter((id) => id !== team.id).length;
  const sitOutWords = waiting > 0
    ? "Sit out next week? " + (waiting === 1 ? "1 person is" : waiting + " people are") +
      " waiting, so your spot can go to one of them. Coming back puts you at the back of the line."
    : "Sit out next week? Tap I'm Back any time to get back in line.";
  const confirming = confirmLeave || confirmSitOut;
  const note = handNote(state, team.id);

  if (seat === SEAT.WAITING) {
    const already = dealt(state) ? periodTitle(state) + " is already dealt. " : "";
    /* Skipping asks first too (Scott, 2026-12-09): it takes you off the line, and I'm Back
     * puts you at the back of it, so a stray tap can cost your place. */
    const behind = line.length - place;
    const skipWords = behind > 0
      ? "Skip next week? You'll give up your place - " + ordinal(place) + " in line - and coming back puts you behind the " +
        (behind === 1 ? "1 person" : behind + " people") + " after you."
      : "Skip next week? Tap I'm Back any time to get back in line.";
    let words;
    if (autoIn) words = "You're in for " + next + " when it is dealt.";
    else if (me.hold) words = "The commissioner is holding you back for now.";
    else if (fill === TABLE_FILL.DEALER) words = "The commissioner picks who plays each week. You're " + ordinal(place) + " in line if they go by order.";
    else if (fill === TABLE_FILL.PLAYER && !me.ready) words = "Tap I'm In to play " + next + ". If more people tap in than there are spots, whoever has waited longest gets in.";
    else words = free > 0 ? "You get in when a spot opens up ahead of you - nothing to do until then." : "Every spot is full right now. You get in when one opens up - nothing to do until then.";
    return (
      <div className="pp-card pp-lobby-card">
        <div className="pp-eyebrow pp-lobby-eyebrow">Waiting in line</div>
        <div className="pp-lobby-place">{ordinal(place)} in line</div>
        <p className="pp-sub">{already}{words} {free === 1 ? "1 spot is open." : free > 1 ? free + " spots are open." : ""}</p>
        <div className="pp-lobby-btns">
          {!confirmSitOut && fill === TABLE_FILL.PLAYER && (me.ready
            ? <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => act("ready", () => lobbyOps.flag(team.id, "ready", false))}>I&apos;m Not In</button>
            : <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy} onClick={() => act("ready", () => lobbyOps.flag(team.id, "ready", true))}>I&apos;m In</button>)}
          {!confirmSitOut && (
            <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmSitOut(true)}>Skip Next Week</button>
          )}
          {confirmSitOut && (
            <>
              <span className="pp-sub" style={{ alignSelf: "center" }}>{skipWords}</span>
              <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(SEAT.SITTING_OUT)}>Yes, Skip</button>
              <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmSitOut(false)}>Keep My Place</button>
            </>
          )}
        </div>
        {error ? <div className="pp-hint pp-hint-bad">{error}</div> : null}
      </div>
    );
  }

  /* Was "Your Seat" (Scott, 2026-12-16): you are IN for the week or OUT, never seated. */
  const head = seat === SEAT.SEATED ? "You're in for " + next
    : seat === SEAT.SITTING_OUT ? "You're sitting out"
      : "You left this league";
  return (
    <div className={"pp-card pp-status-card pp-status-" + SEAT_PILL[seat]}>
      <div className="pp-status-head">
        {seat !== SEAT.LEFT ? <span className={"pp-lb-pill pp-lb-" + SEAT_PILL[seat]}>{SEAT_LABEL[seat]}</span> : null}
        <h3 className="pp-h3" style={{ margin: 0 }}>{head}</h3>
        {/* This week's schemes, quietly - the card says "in for" NEXT week once this one is
          * dealt, so it names the week (Scott, 2026-12-16). */}
        {periodTeamIds(state).includes(team.id) ? (
          <span style={{ marginLeft: "auto" }}><SchemeStatus state={state} prefix={periodTitle(state)} /></span>
        ) : null}
      </div>
      {note ? <p className="pp-sub" style={{ marginBottom: 0 }}><strong>{note.charAt(0).toUpperCase() + note.slice(1)}.</strong></p> : null}
      <p className="pp-sub">
        {seat === SEAT.SEATED && "You get a fresh 12-player roster each week. You stay in every week until you sit one out."}
        {seat === SEAT.SITTING_OUT && "You won't get a roster next week. Your wins stay on the board. Tap I'm Back to get in line for the next open spot."}
        {seat === SEAT.LEFT && "Your wins and weeks are kept. Come back any time."}
      </p>
      <div className="pp-lobby-btns" style={{ marginTop: 8 }}>
        {seat === SEAT.SEATED && !confirming && (
          <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => setConfirmSitOut(true)}>Sit Out Next Week</button>
        )}
        {seat === SEAT.SITTING_OUT && !confirming && (
          <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy} onClick={() => move(SEAT.WAITING)}>I&apos;m Back</button>
        )}
        {seat === SEAT.LEFT && (
          <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy} onClick={() => move(SEAT.WAITING)}>Rejoin</button>
        )}
        {seat !== SEAT.LEFT && !confirming && (
          <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmLeave(true)}>Leave The League</button>
        )}
        {confirmSitOut && (
          <>
            <span className="pp-sub" style={{ alignSelf: "center" }}>{sitOutWords}</span>
            <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(SEAT.SITTING_OUT)}>Yes, Sit Out</button>
            <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmSitOut(false)}>Keep Me In</button>
          </>
        )}
        {confirmLeave && (
          <>
            <span className="pp-sub" style={{ alignSelf: "center" }}>Leave the league? Your wins are kept.</span>
            <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(SEAT.LEFT)}>Yes, Leave</button>
            <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmLeave(false)}>Stay</button>
          </>
        )}
      </div>
      {error ? <div className="pp-hint pp-hint-bad">{error}</div> : null}
    </div>
  );
}

/* ========================= Commissioner's player list ========================= */

/**
 * OQ-39. The dealer's whole table: Who sits in, who is in the next hand, the lobby line
 * (drag a name by its grip, or Up and Down), who is sitting out, and who has gone. Takes
 * the place of a season's Add a Team - a table's teams arrive by redeeming the invite.
 */
export function TableSeatsPanel({ state, onSetSeat, onRenameTeam, lobbyOps, myTeamId = null }) {
  const { busy, error, act } = useAct();
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [drag, setDrag] = useState(null); // { id, over }
  const listRef = useRef(null);

  const fill = tableFill(state);
  const most = tableSeats(state);
  const seated = state.teams.filter((t) => seatOf(state, t.id) === SEAT.SEATED);
  const line = lobbyLine(state);
  const sittingOut = state.teams.filter((t) => seatOf(state, t.id) === SEAT.SITTING_OUT);
  const gone = state.teams.filter((t) => seatOf(state, t.id) === SEAT.LEFT);
  const auto = autoSeatIds(state);
  const free = seatsFree(state);
  const next = nextHandTitle(state);
  const teamById = new Map(state.teams.map((t) => [t.id, t]));

  const move = (id, to) => act(id, () => onSetSeat(id, to));
  const reorder = (order) => act("line", () => lobbyOps.reorder(order));
  const shift = (id, by) => {
    const order = line.slice();
    const i = order.indexOf(id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    reorder(order);
  };

  /* Drag by the grip. Pointer events rather than HTML drag-and-drop, so it works with a
   * finger on a phone; the drop lands the name where the row under the pointer is. */
  const onGripDown = (e, id) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag({ id, over: null });
  };
  const onGripMove = (e) => {
    if (!drag) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const row = el && el.closest && el.closest("[data-lid]");
    const over = row && listRef.current && listRef.current.contains(row) ? row.getAttribute("data-lid") : null;
    if (over !== drag.over) setDrag({ ...drag, over });
  };
  const onGripUp = () => {
    if (!drag) return;
    const { id, over } = drag;
    setDrag(null);
    if (!over || over === id) return;
    const order = line.filter((x) => x !== id);
    order.splice(order.indexOf(over) + (line.indexOf(id) < line.indexOf(over) ? 1 : 0), 0, id);
    reorder(order);
  };

  const removeButtons = (t) => {
    if (t.id === myTeamId) return null;
    if (confirmRemove === t.id) {
      return (
        <>
          <span className="pp-sub" style={{ alignSelf: "center" }}>Remove {t.name} from the league?</span>
          <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => act(t.id, () => lobbyOps.remove(t.id)).then(() => setConfirmRemove(null))}>Yes, Remove</button>
          <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={() => setConfirmRemove(null)}>Keep</button>
        </>
      );
    }
    return <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmRemove(t.id)}>Remove</button>;
  };

  const nameCell = (t, sub) => (
    <div className="pp-lobby-who">
      {editing === t.id ? (
        <input className="pp-input" value={name} onChange={(e) => setName(e.target.value)} />
      ) : (
        <span style={{ fontWeight: 700 }}>{t.name}<OwnerName teamId={t.id} /></span>
      )}
      {sub ? <span className="pp-roster-slot-meta">{sub}</span> : null}
    </div>
  );

  const renameButtons = (t) => editing === t.id ? (
    <>
      <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!name.trim()} onClick={() => { onRenameTeam(t.id, name.trim()); setEditing(null); }}>Save</button>
      <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
    </>
  ) : (
    <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={() => { setEditing(t.id); setName(t.name); }}>Rename</button>
  );

  const chip = (text, tone = "") => <span className={"pp-lobby-chip " + tone}>{text}</span>;

  return (
    <div className="pp-card">
      <h3 className="pp-h3">The League</h3>

      {/* Scott, 2026-12-01: the limit can move after the table opens. Raising it opens
        * seats that fill from the lobby at the next deal; it never changes the week being
        * played. The server refuses going below the players already seated. */}
      <div className="pp-field">
        <label className="pp-label" htmlFor="table-most">Players each week</label>
        <select id="table-most" className="pp-select" value={most || ""} disabled={!!busy}
          onChange={(e) => act("seats", () => lobbyOps.seats(Number(e.target.value)))}>
          {Array.from({ length: TABLE_SEATS_MAX - 1 }, (_, i) => i + 2).map((n) => (
            <option key={n} value={n} disabled={n < seated.length}>{n} players{n === TABLE_SEATS_MAX ? " (the most)" : ""}</option>
          ))}
        </select>
        <span className="pp-sub" style={{ display: "block", marginTop: 4 }}>
          The most who get a roster in one week. Change it any time - it counts from {next}{dealt(state) ? " - this week keeps the players it was dealt" : ""}.
          Anyone past the limit waits in line. You cannot go below the {seated.length} already in.
        </span>
      </div>

      <div className="pp-lobby-fill">
        <div className="pp-eyebrow">How do players get in each week?</div>
        <div className="pp-lobby-fill-choices" role="radiogroup" aria-label="How do players get in each week?">
          {FILL_CHOICES.map((c) => (
            <label key={c.value} className={"pp-lobby-fill-choice" + (fill === c.value ? " on" : "")}>
              <input type="radio" name="table-fill" aria-label={c.title} checked={fill === c.value} disabled={!!busy}
                onChange={() => act("fill", () => lobbyOps.fill(c.value))} />
              <span><strong>{c.title}</strong><span className="pp-sub" style={{ display: "block" }}>{c.body}</span><span className="pp-fill-best">Best for: {c.best}</span></span>
            </label>
          ))}
        </div>
        <p className="pp-sub pp-lobby-hint">{FILL_HINT[fill]}</p>
      </div>

      <div className="pp-lobby-status">
        {dealt(state) ? chip(periodTitle(state) + ": " + periodTeamIds(state).length + " dealt") : null}
        {chip(next + ": " + seated.length + (auto.length ? " + " + auto.length + " from the line" : "") + " of " + most,
          seated.length + auto.length >= most ? "full" : "gold")}
      </div>

      {error ? <div className="pp-hint pp-hint-bad">{error}</div> : null}

      <div className="pp-lobby-sect">
        <div className="pp-lobby-sect-h"><h4 className="pp-h3">In for {next}</h4><span className="pp-sub">{seated.length} of {most}</span></div>
        {seated.length === 0 ? <div className="pp-lobby-empty">Nobody is in yet.</div> : null}
        {seated.map((t) => (
          <div key={t.id} className="pp-roster-slot pp-lobby-row">
            {nameCell(t, handNote(state, t.id))}
            <div className="pp-lobby-btns">
              {renameButtons(t)}
              <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(t.id, SEAT.SITTING_OUT)}>Sit Out</button>
              {removeButtons(t)}
            </div>
          </div>
        ))}
        {free > 0 ? <div className="pp-lobby-empty">{free === 1 ? "1 open spot" : free + " open spots"}</div> : null}
      </div>

      <div className="pp-lobby-sect" ref={listRef}>
        <div className="pp-lobby-sect-h"><h4 className="pp-h3">Waiting in line</h4><span className="pp-sub">{line.length} waiting</span></div>
        {line.length === 0 ? <div className="pp-lobby-empty">Nobody is waiting. People join the line by redeeming your invite.</div> : null}
        {line.map((id, i) => {
          const t = teamById.get(id);
          const l = lobbyOf(state, id);
          return (
            <div key={id} data-lid={id}
              className={"pp-roster-slot pp-lobby-row" + (drag && drag.id === id ? " dragging" : "") + (drag && drag.over === id && drag.id !== id ? " drop-at" : "")}>
              <span className="pp-lobby-grip" title="Drag to reorder" aria-hidden="true"
                onPointerDown={(e) => onGripDown(e, id)} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={() => setDrag(null)}>
                {CP(0x22ee, 0x22ee)}
              </span>
              <span className="pp-lobby-pos">{i + 1}</span>
              {nameCell(t)}
              <div className="pp-lobby-chips">
                {auto.includes(id) ? chip("Gets in automatically", "new") : null}
                {l.hold ? chip("Held back") : null}
                {fill === TABLE_FILL.PLAYER ? chip(l.ready ? "Said I'm In" : "Hasn't said I'm In", l.ready ? "ok" : "") : null}
              </div>
              <div className="pp-lobby-btns">
                <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy || free < 1} title={free < 1 ? "Every spot is full" : ""} onClick={() => move(id, SEAT.SEATED)}>Put In</button>
                {fill !== TABLE_FILL.DEALER ? (
                  <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => act(id, () => lobbyOps.flag(id, "hold", !l.hold))}>{l.hold ? "Release" : "Hold Back"}</button>
                ) : null}
                {i > 0 ? <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} aria-label={"Move " + t.name + " up the line"} onClick={() => shift(id, -1)}>Up</button> : null}
                {i < line.length - 1 ? <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} aria-label={"Move " + t.name + " down the line"} onClick={() => shift(id, 1)}>Down</button> : null}
                {removeButtons(t)}
              </div>
            </div>
          );
        })}
      </div>

      <div className="pp-lobby-sect">
        <div className="pp-lobby-sect-h"><h4 className="pp-h3">Sitting out</h4><span className="pp-sub">not in line</span></div>
        {sittingOut.length === 0 ? <div className="pp-lobby-empty">Nobody is sitting out.</div> : null}
        {sittingOut.map((t) => (
          <div key={t.id} className="pp-roster-slot pp-lobby-row">
            {nameCell(t, handNote(state, t.id))}
            <div className="pp-lobby-btns">
              <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy || free < 1} onClick={() => move(t.id, SEAT.SEATED)}>Put In</button>
              <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(t.id, SEAT.WAITING)}>Back in Line</button>
              {removeButtons(t)}
            </div>
          </div>
        ))}
      </div>

      {gone.length ? (
        <div className="pp-lobby-sect">
          <div className="pp-lobby-sect-h"><h4 className="pp-h3">Left the league</h4><span className="pp-sub">wins kept</span></div>
          {gone.map((t) => {
            const removed = lobbyOf(state, t.id).removed;
            return (
              <div key={t.id} className="pp-roster-slot pp-lobby-row pp-lobby-gone">
                {nameCell(t, handNote(state, t.id) || (removed ? "Removed. Send them the invite to bring them back, wins and all." : "Left on their own."))}
                {removed ? null : (
                  <div className="pp-lobby-btns">
                    <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(t.id, SEAT.WAITING)}>Back in Line</button>
                    {removeButtons(t)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
