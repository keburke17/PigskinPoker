/* One league's player pool, for a site admin (the admin console's Tools tab).
 *
 * The commissioner's Player Pool tab until 2026-12-11, moved whole (OQ-41, step #8c;
 * Scott: "the commissioner should also not have access to create players or mark them as
 * out or IR. that is also an auto run job and admin only tool"). The handlers are the
 * caller's - adminConsole.jsx sends each to adminPoolPlayer in server/operations.js. The
 * Refresh From Live Rosters card did not come with it: the clock refreshes before every
 * deal, and Tools has its own Refresh Pool button.
 */

import { useState } from "react";
import { CP, POSITIONS, isPlayerAvailable } from "../engine/index.js";

/* Folded and open, for each position's header (CP, not a literal: the source is ASCII). */
const FOLDED = CP(0x25B8);
const OPENED = CP(0x25BE);
const FOLD_BUTTON = {
  background: "none", border: "none", color: "inherit", font: "inherit", padding: 0, width: "100%",
  display: "flex", alignItems: "center", gap: 8, textAlign: "left", cursor: "pointer",
};

/** Does a player match the search? Name or NFL team, any case. */
const matches = (p, q) => !q || p.name.toLowerCase().includes(q) || String(p.team || "").toLowerCase().includes(q);
import { ConfirmButton, SuitBadge } from "./atoms.jsx";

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

export function PlayerPoolEditor({ state, onAddPlayer, onSetStatus, onDeletePlayer, onRenamePlayer, onRestorePlayer }) {
  const [name, setName] = useState("");
  const [position, setPosition] = useState("QB");
  const [team, setTeam] = useState("");
  const [showRetired, setShowRetired] = useState(false);
  /* Scott, 2026-12-11: "make the player pool including coaches have a drop down menu
   * though, and give it a search bar ... so i can find players and coaches quickly". Every
   * position starts folded; a search opens each one with a match and hides the rest, and
   * finds retired players too, since looking one up is how you would restore him. */
  const [query, setQuery] = useState("");
  const [openPos, setOpenPos] = useState({});
  const [adding, setAdding] = useState(false);
  const q = query.trim().toLowerCase();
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
   *   retired   - dropped from the pool by a refresh. Nobody but the admins see
   *               them; showing "James Cook" to a league whose rosters have "James Cook
   *               III" in them reads as a duplicate or a bug. */
  const grouped = POSITIONS.reduce((acc, pos) => {
    const all = state.playerPool.filter((p) => p.position === pos);
    const byName = (a, b) => a.name.localeCompare(b.name);
    acc[pos] = {
      /* "In the deal" asks the deal's own question since OQ-53 (2026-12-20), so a bye or
       * an OUT / DOUBT injury pill counts as sidelined rather than in the deal. */
      dealable: all.filter((p) => !p.retired && isPlayerAvailable(state, p)).sort(byName),
      sidelined: all.filter((p) => !p.retired && !isPlayerAvailable(state, p)).sort(byName),
      retired: all.filter((p) => p.retired).sort(byName),
    };
    acc[pos].found = q ? all.filter((p) => matches(p, q)).length : 0;
    return acc;
  }, {});
  const retiredTotal = POSITIONS.reduce((n, pos) => n + grouped[pos].retired.length, 0);
  return (
    <div>
      <div className="pp-field">
        <label className="pp-label" htmlFor="pool-search">Find a player or coach</label>
        <input id="pool-search" className="pp-input" type="search" placeholder="Name or NFL team" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {q && POSITIONS.every((pos) => grouped[pos].found === 0) ? <p className="pp-sub">Nobody in this league's pool matches "{query.trim()}".</p> : null}

      <div className="pp-card">
        <button style={FOLD_BUTTON} aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          <span>{adding ? OPENED : FOLDED}</span>
          <h3 className="pp-h3" style={{ margin: 0 }}>Add Custom Player</h3>
        </button>
        {adding ? <>
        <div className="pp-grid-2" style={{ marginTop: 10 }}>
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
        </> : null}
      </div>
      {retiredTotal > 0 && (
        <div className="pp-card pp-card-tight">
          <p className="pp-sub" style={{ marginBottom: 8 }}>
            <strong>{retiredTotal} retired player{retiredTotal === 1 ? "" : "s"} - managers never see {retiredTotal === 1 ? "him" : "them"}.</strong>
            {" "}A refresh dropped {retiredTotal === 1 ? "him" : "them"}: no longer a listed
            starter, or a misspelling the feed replaced with the real man. They are kept
            rather than deleted so the weeks they already played still make sense, and
            they are hidden from the managers so a retired name never turns up beside the
            player who replaced him. <strong>Restore</strong> puts one back in the pool.
          </p>
          <button className="pp-btn" onClick={() => setShowRetired((v) => !v)}>
            {showRetired ? "Hide retired players" : "Show retired players"}
          </button>
        </div>
      )}

      {POSITIONS.map((pos) => {
        if (q && grouped[pos].found === 0) return null;
        const open = q ? true : !!openPos[pos];
        const shown = (list) => list.filter((p) => matches(p, q));
        const retiredShown = q ? shown(grouped[pos].retired) : (showRetired ? grouped[pos].retired : []);
        return (
        <div key={pos} className="pp-card">
          <button style={FOLD_BUTTON} aria-expanded={open} disabled={!!q} onClick={() => setOpenPos((o) => ({ ...o, [pos]: !o[pos] }))}>
            <span>{open ? OPENED : FOLDED}</span>
            <h3 className="pp-h3" style={{ margin: 0 }}>
              {pos === "Coach" ? "Coaches" : pos}{" "}
              <span style={{ color: "var(--text-faint)", fontWeight: 400 }}>
                {q ? "(" + grouped[pos].found + " found)" : <>
                ({grouped[pos].dealable.length} in the deal
                {grouped[pos].sidelined.length ? ", " + grouped[pos].sidelined.length + " sidelined" : ""}
                {grouped[pos].retired.length ? ", " + grouped[pos].retired.length + " retired" : ""})</>}
              </span>
            </h3>
          </button>
          {open ? <div style={{ marginTop: 8 }}>
          {shown(grouped[pos].dealable).map((p) => (
            <PoolPlayerRow key={p.id} player={p} onSetStatus={onSetStatus} onDeletePlayer={onDeletePlayer} onRenamePlayer={onRenamePlayer} />
          ))}
          {/* Sidelined players stay in the main list: they are in the pool, the managers
            * can see them on Free Agents, and hiding them here would be a lie. */}
          {shown(grouped[pos].sidelined).map((p) => (
            <PoolPlayerRow key={p.id} player={p} onSetStatus={onSetStatus} onDeletePlayer={onDeletePlayer} onRenamePlayer={onRenamePlayer} />
          ))}
          {retiredShown.length > 0 && (
            <>
              <p className="pp-sub" style={{ margin: "12px 0 4px" }}>
                <strong>Retired</strong> - not in the pool, and not shown to the managers.
              </p>
              {retiredShown.map((p) => (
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
          </div> : null}
        </div>
        );
      })}
    </div>
  );
}
