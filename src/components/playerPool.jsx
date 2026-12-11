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
import { POSITIONS } from "../engine/index.js";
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
          {/* Sidelined players stay in the main list: they are in the pool, the managers
            * can see them on Free Agents, and hiding them here would be a lie. */}
          {grouped[pos].sidelined.map((p) => (
            <PoolPlayerRow key={p.id} player={p} onSetStatus={onSetStatus} onDeletePlayer={onDeletePlayer} onRenamePlayer={onRenamePlayer} />
          ))}
          {showRetired && grouped[pos].retired.length > 0 && (
            <>
              <p className="pp-sub" style={{ margin: "12px 0 4px" }}>
                <strong>Retired</strong> - not in the pool, and not shown to the managers.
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
