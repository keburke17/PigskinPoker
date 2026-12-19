/* Pigskin Poker UI - the Weekly game (issue #75, OQ-30; the league size, Scott 2026-12-16).
 *
 * The screens only a Weekly league has: its Leaderboard (weeks won, in place of a season's
 * standings), a player's own status, and the commissioner's list of who is in. Everything
 * here reads `src/engine/table.js`; nothing here decides a rule.
 *
 * WHO CAN PRESS WHAT is the server's call, not these buttons'. A player moves only their
 * own status, and only the commissioner sits somebody else out, puts them back in or
 * removes them. The buttons are drawn to match, but server/operations.js enforces it.
 */

import { useState } from "react";
import {
  SEAT,
  TABLE_SEATS_MAX,
  handHistory,
  lobbyLine,
  lobbyOf,
  memberIds,
  periodTeamIds,
  periodTitle,
  seatOf,
  seatsFree,
  seatsTaken,
  spotsOpen,
  tableRecord,
  tableSeats,
} from "../engine/index.js";
import { ICON } from "../engine/constants.js";
import { EmptyState } from "./atoms.jsx";
import { OwnerName } from "./profile.jsx";

/* No poker words on screen (Scott, 2026-12-16): a player is IN for the week or OUT, or
 * waiting for room (only what is left of the old line) - never "seated". The code still
 * says seat; that is not a leftover. */
export const SEAT_LABEL = {
  [SEAT.SEATED]: "IN",
  [SEAT.WAITING]: "Waiting",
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
        {seatsTaken(state)} in for {nextHandTitle(state)}, in a league of {memberIds(state).length}.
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
                      <OwnerName teamId={r.teamId} tappable />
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

/* ================================ My status ================================ */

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
 * A player's own status, on My Team: in, sitting out, just joined, removed, or gone.
 *
 * Scott, 2026-12-16 (replacing OQ-39's line): sitting out KEEPS YOUR SPOT. It takes effect
 * from the next week not yet dealt, and I'm Back puts you straight back in - so neither
 * needs the "your spot can go to somebody waiting" warning the line needed.
 */
/**
 * Whether the full status card leads My Team, or the quiet line sits under everything.
 *
 * Scott, 2026-12-17: open My Team and see your roster and your scheme, not "are you
 * leaving?". So a player who is in - or who is playing out this week whatever they chose
 * for the next one - gets a small line at the very bottom with the same buttons. The
 * full card stays on top only when it explains why there is no roster to look at: sitting
 * out, gone, removed, joined after the deal, or still waiting from the old line.
 */
export function seatCardOnTop(state, team) {
  const inNow = dealt(state) && periodTeamIds(state).includes(team.id);
  if (inNow) return false;
  return seatOf(state, team.id) !== SEAT.SEATED || dealt(state);
}

export function MySeatCard({ state, team, onSetSeat, quiet = false }) {
  const { busy, error, act } = useAct();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmSitOut, setConfirmSitOut] = useState(false);
  const seat = seatOf(state, team.id);
  const removed = lobbyOf(state, team.id).removed;
  const next = nextHandTitle(state);
  const now = periodTitle(state);
  const inNow = dealt(state) && periodTeamIds(state).includes(team.id);
  const move = (to) => act(to, () => onSetSeat(team.id, to)).then(() => { setConfirmLeave(false); setConfirmSitOut(false); });
  const confirming = confirmLeave || confirmSitOut;

  /* Removed by the commissioner in the middle of a week: they play it out, then they are
   * gone. Nothing to press - their membership ends at the finalize. */
  if (seat === SEAT.LEFT && removed) {
    return (
      <div className="pp-card pp-status-card pp-status-left">
        <div className="pp-status-head">
          <span className="pp-lb-pill pp-lb-left">LAST WEEK</span>
          <h3 className="pp-h3" style={{ margin: 0 }}>{inNow ? now + " is your last" : "You were removed"}</h3>
        </div>
        <p className="pp-sub" style={{ marginBottom: 0 }}>
          The commissioner removed you from the league.{inNow ? " You play out " + now + " with the roster you hold, and your wins stay on the board." : " Your wins stay on the board."}
        </p>
      </div>
    );
  }

  /* Joined after this week was dealt: in from the next one. */
  const isNew = seat === SEAT.SEATED && dealt(state) && !inNow;
  /* What is left of the old line (src/engine/table.js) - nobody new lands here. */
  const waiting = seat === SEAT.WAITING;

  const head = waiting ? "You're in as soon as a week has room"
    : isNew ? "You're in from " + next
      : seat === SEAT.SEATED ? "You're in for " + next
        : seat === SEAT.SITTING_OUT ? "You're sitting out " + next
          : "You left this league";
  const pill = isNew ? "NEW" : waiting ? "WAITING" : SEAT_LABEL[seat];
  const pillClass = isNew || seat === SEAT.SEATED ? "in" : waiting ? "line" : SEAT_PILL[seat];
  const full = spotsOpen(state) < 1;
  const note = handNote(state, team.id);

  /* Under everything on My Team (seatCardOnTop, Scott 2026-12-17): out of the way but
   * easy to find once you scroll - small outlined buttons and one short line saying what
   * each does, with the same "are you sure". */
  if (quiet) {
    return (
      <div className="pp-seat-quiet">
        <div className="pp-seat-quiet-head">{head}</div>
        {!confirming ? (
          <div className="pp-seat-quiet-note">
            {seat === SEAT.SITTING_OUT
              ? "Your spot is saved. Tap I'm Back before " + next + " is dealt and you play it."
              : "Can't play " + next + "? Sitting out keeps your spot. Leaving opens it for someone else."}
          </div>
        ) : null}
        {!confirming ? (
          <div className="pp-lobby-btns" style={{ marginTop: 8 }}>
            {seat === SEAT.SEATED || waiting ? (
              <button type="button" className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmSitOut(true)}>Sit Out {next}</button>
            ) : null}
            {seat === SEAT.SITTING_OUT ? (
              <button type="button" className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy} onClick={() => move(SEAT.SEATED)}>I&apos;m Back</button>
            ) : null}
            {seat !== SEAT.LEFT ? (
              <button type="button" className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmLeave(true)}>Leave The League</button>
            ) : null}
          </div>
        ) : null}
        {confirmSitOut ? (
          <div className="pp-lobby-btns" style={{ marginTop: 6 }}>
            <span className="pp-sub" style={{ alignSelf: "center", margin: 0 }}>
              Sit out {next}?{inNow ? " You still play out " + now + "." : ""} <strong>Your spot is saved</strong> - tap I&apos;m Back any time.
            </span>
            <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(SEAT.SITTING_OUT)}>Yes, Sit Out</button>
            <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmSitOut(false)}>Keep Me In</button>
          </div>
        ) : null}
        {confirmLeave ? (
          <div className="pp-lobby-btns" style={{ marginTop: 6 }}>
            <span className="pp-sub" style={{ alignSelf: "center", margin: 0 }}>Leave the league? Your wins are kept, but your spot opens for someone else.</span>
            <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(SEAT.LEFT)}>Yes, Leave</button>
            <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmLeave(false)}>Stay</button>
          </div>
        ) : null}
        {error ? <div className="pp-hint pp-hint-bad">{error}</div> : null}
      </div>
    );
  }

  return (
    <div className={"pp-card pp-status-card pp-status-" + SEAT_PILL[seat]}>
      <div className="pp-status-head">
        {seat !== SEAT.LEFT ? <span className={"pp-lb-pill pp-lb-" + pillClass}>{pill}</span> : null}
        <h3 className="pp-h3" style={{ margin: 0 }}>{head}</h3>
      </div>
      {note && !isNew ? <p className="pp-sub" style={{ marginBottom: 0 }}><strong>{note.charAt(0).toUpperCase() + note.slice(1)}.</strong></p> : null}
      <p className="pp-sub">
        {isNew && now + " was dealt before you joined. Your first roster comes with the next deal - nothing to do until then."}
        {seat === SEAT.SEATED && !isNew && "You get a fresh 12-player roster each week. Your spot in the league is yours until you leave."}
        {waiting && "Nothing to do until then. Your wins stay on the board."}
        {seat === SEAT.SITTING_OUT && "Your spot is saved and your wins stay on the board. Tap I'm Back before " + next + " is dealt and you play it; after that, you're in from the week after."}
        {seat === SEAT.LEFT && (full
          ? "Your wins and weeks are kept. The league is full right now - a spot opens when a team leaves."
          : "Your wins and weeks are kept. Come back any time there's a spot.")}
      </p>
      <div className="pp-lobby-btns" style={{ marginTop: 8 }}>
        {(seat === SEAT.SEATED || waiting) && !confirming && (
          <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => setConfirmSitOut(true)}>Sit Out {next}</button>
        )}
        {seat === SEAT.SITTING_OUT && !confirming && (
          <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy} onClick={() => move(SEAT.SEATED)}>I&apos;m Back</button>
        )}
        {seat === SEAT.LEFT && (
          <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy || full} onClick={() => move(SEAT.SEATED)}>Rejoin</button>
        )}
        {seat !== SEAT.LEFT && !confirming && (
          <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmLeave(true)}>Leave The League</button>
        )}
        {confirmSitOut && (
          <>
            <span className="pp-sub" style={{ alignSelf: "center" }}>
              Sit out {next}?{inNow ? " " + now + " is already dealt, so you play it out." : ""} <strong>Your spot is saved</strong> - tap I&apos;m Back any time.
            </span>
            <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(SEAT.SITTING_OUT)}>Yes, Sit Out</button>
            <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmSitOut(false)}>Keep Me In</button>
          </>
        )}
        {confirmLeave && (
          <>
            <span className="pp-sub" style={{ alignSelf: "center" }}>Leave the league? Your wins are kept, but your spot opens for someone else.</span>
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
 * The commissioner's whole league (Scott, 2026-12-16, mockup A): the league size, how
 * many spots are taken, and four lists - in for the next week, sitting out, leaving after
 * this week (removed mid-week, still playing it out), and gone. No line, no fill choice.
 * A Weekly league's teams arrive by redeeming the invite.
 */
export function TableSeatsPanel({ state, onSetSeat, onRenameTeam, lobbyOps, myTeamId = null }) {
  const { busy, error, act } = useAct();
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(null);

  const size = tableSeats(state);
  const members = memberIds(state).length;
  const open = spotsOpen(state);
  const next = nextHandTitle(state);
  const now = periodTitle(state);
  const inNow = (id) => dealt(state) && periodTeamIds(state).includes(id);
  const seated = state.teams.filter((t) => seatOf(state, t.id) === SEAT.SEATED);
  const waiting = lobbyLine(state).map((id) => state.teams.find((t) => t.id === id)).filter(Boolean);
  const sittingOut = state.teams.filter((t) => seatOf(state, t.id) === SEAT.SITTING_OUT);
  const leftTeams = state.teams.filter((t) => seatOf(state, t.id) === SEAT.LEFT);
  const leaving = leftTeams.filter((t) => lobbyOf(state, t.id).removed && inNow(t.id));
  const gone = leftTeams.filter((t) => !leaving.includes(t));

  const move = (id, to) => act(id, () => onSetSeat(id, to));

  const removeButtons = (t) => {
    if (t.id === myTeamId) return null;
    if (confirmRemove === t.id) {
      return (
        <>
          <span className="pp-sub" style={{ alignSelf: "center" }}>
            Remove {t.name} from the league?{inNow(t.id) ? " They play out " + now + ", and their spot opens now." : " Their spot opens now."}
          </span>
          <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => act(t.id, () => lobbyOps.remove(t.id)).then(() => setConfirmRemove(null))}>Yes, Remove</button>
          <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={() => setConfirmRemove(null)}>Keep</button>
        </>
      );
    }
    return <button className="pp-btn pp-btn-sm pp-btn-ghost" disabled={!!busy} onClick={() => setConfirmRemove(t.id)}>Remove</button>;
  };

  const nameCell = (t, sub, tag) => (
    <div className="pp-lobby-who">
      {editing === t.id ? (
        <input className="pp-input" value={name} aria-label={"New name for " + t.name} onChange={(e) => setName(e.target.value)} />
      ) : (
        <span style={{ fontWeight: 700 }}>{t.name}{tag ? <> <span className="pp-lb-pill pp-lb-in">{tag}</span></> : null}<OwnerName teamId={t.id} /></span>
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

      {/* Scott, 2026-12-01: the size can move after the league opens. Since 2026-12-16 it
        * counts members, so the server refuses going below the teams already in. */}
      <div className="pp-field">
        <label className="pp-label" htmlFor="table-most">League size</label>
        <select id="table-most" className="pp-select" value={size || ""} disabled={!!busy}
          onChange={(e) => act("seats", () => lobbyOps.seats(Number(e.target.value)))}>
          {Array.from({ length: TABLE_SEATS_MAX - 1 }, (_, i) => i + 2).map((n) => (
            <option key={n} value={n} disabled={n < members}>{n} teams{n === TABLE_SEATS_MAX ? " (the most)" : ""}</option>
          ))}
        </select>
        <span className="pp-sub" style={{ display: "block", marginTop: 4 }}>
          The most teams in your league. Can&apos;t go below the {members} you have - sitting out keeps a team&apos;s spot.
        </span>
      </div>

      <div className="pp-lobby-status">
        {chip(members + " of " + size + " spots taken")}
        {open > 0
          ? chip(open + " open - send an invite", "new")
          : chip("Full - a spot opens when a team leaves", "full")}
      </div>

      {error ? <div className="pp-hint pp-hint-bad">{error}</div> : null}

      <div className="pp-lobby-sect">
        <div className="pp-lobby-sect-h"><h4 className="pp-h3">In for {next}</h4><span className="pp-sub">{seated.length} {seated.length === 1 ? "team" : "teams"}</span></div>
        {seated.length === 0 ? <div className="pp-lobby-empty">Nobody is in yet.</div> : null}
        {seated.map((t) => {
          const isNew = dealt(state) && !inNow(t.id);
          return (
            <div key={t.id} className="pp-roster-slot pp-lobby-row">
              {nameCell(t, isNew ? "Joined after " + now + " was dealt - first roster " + next : handNote(state, t.id), isNew ? "NEW" : null)}
              <div className="pp-lobby-btns">
                {renameButtons(t)}
                <button className="pp-btn pp-btn-sm" disabled={!!busy} onClick={() => move(t.id, SEAT.SITTING_OUT)}>Sit Out</button>
                {removeButtons(t)}
              </div>
            </div>
          );
        })}
      </div>

      {/* What is left of the old line (src/engine/table.js). Shown only if a league still
        * has somebody in it; nobody new is ever put here. */}
      {waiting.length ? (
        <div className="pp-lobby-sect">
          <div className="pp-lobby-sect-h"><h4 className="pp-h3">Waiting for room</h4><span className="pp-sub">in as soon as a week has room</span></div>
          {waiting.map((t) => (
            <div key={t.id} className="pp-roster-slot pp-lobby-row">
              {nameCell(t)}
              <div className="pp-lobby-btns">
                <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy || seatsFree(state) < 1} onClick={() => move(t.id, SEAT.SEATED)}>Put In</button>
                {removeButtons(t)}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="pp-lobby-sect">
        <div className="pp-lobby-sect-h"><h4 className="pp-h3">Sitting out</h4><span className="pp-sub">spot saved</span></div>
        {sittingOut.length === 0 ? <div className="pp-lobby-empty">Nobody is sitting out.</div> : null}
        {sittingOut.map((t) => (
          <div key={t.id} className="pp-roster-slot pp-lobby-row">
            {nameCell(t, handNote(state, t.id) || "Out for " + next)}
            <div className="pp-lobby-btns">
              <button className="pp-btn pp-btn-sm pp-btn-gold" disabled={!!busy} onClick={() => move(t.id, SEAT.SEATED)}>Put Back In</button>
              {removeButtons(t)}
            </div>
          </div>
        ))}
      </div>

      {leaving.length ? (
        <div className="pp-lobby-sect">
          <div className="pp-lobby-sect-h"><h4 className="pp-h3">Leaving after {now}</h4><span className="pp-sub">spot already open</span></div>
          {leaving.map((t) => (
            <div key={t.id} className="pp-roster-slot pp-lobby-row pp-lobby-gone">
              {nameCell(t, "Removed. Plays out " + now + ".")}
            </div>
          ))}
        </div>
      ) : null}

      {gone.length ? (
        <div className="pp-lobby-sect">
          <div className="pp-lobby-sect-h"><h4 className="pp-h3">Left the league</h4><span className="pp-sub">wins kept</span></div>
          {gone.map((t) => {
            const removed = lobbyOf(state, t.id).removed;
            return (
              <div key={t.id} className="pp-roster-slot pp-lobby-row pp-lobby-gone">
                {nameCell(t, removed ? "Removed. Send them the invite to bring them back, wins and all." : "Left on their own.")}
                {removed ? null : (
                  <div className="pp-lobby-btns">
                    <button className="pp-btn pp-btn-sm" disabled={!!busy || open < 1} title={open < 1 ? "The league is full" : ""} onClick={() => move(t.id, SEAT.SEATED)}>Put Back In</button>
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
