/* League -> Advanced Stats (Scott, 2026-12-21, mockup round 2).
 *
 * Three tabs: My Stats (your team's season in numbers), League (leaders, records, rostered %,
 * schemes, who had who, teams) and Players (search and browse any player's season here).
 * Scott's rule from the mockups: every figure carries its number AND what it means - a place,
 * a comparison, which weeks - never a sentence of summary or a bare "2 of 4".
 *
 * Display only. Every number is worked out by `advancedStats` (src/engine/advancedStats.js)
 * from what the league already loaded; nothing here is saved and nothing in the game reads it.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { advancedStats, ordinal, placeAmong } from "../engine/advancedStats.js";
import { EmptyState } from "./atoms.jsx";

const f1 = (n) => (n == null ? "-" : Number(n).toFixed(1));
const signed = (n) => (n == null ? "" : (n > 0 ? "+" : n < 0 ? "-" : "") + Math.abs(n).toFixed(1));
const POS_LABEL = { Coach: "HC" };
const posLabel = (p) => POS_LABEL[p] || p;

/* "Fourth & Long" -> "FL": a team in a week-by-week box. The full name is in the list below. */
function initials(name) {
  const words = String(name || "").split(/\s+/).map((w) => w.replace(/[^A-Za-z0-9]/g, "")).filter(Boolean);
  return (words.length === 1 ? words[0].slice(0, 3) : words.map((w) => w[0]).join("").slice(0, 3)).toUpperCase();
}

function weekList(nums) {
  if (!nums.length) return "None yet";
  const w = nums.map(String);
  if (w.length === 1) return "Week " + w[0];
  return "Weeks " + w.slice(0, -1).join(", ") + " and " + w[w.length - 1];
}

function Tabs({ items, value, onChange, className = "pp-as-pos" }) {
  return (
    <div className={className}>
      {items.map(([key, label]) => (
        <button key={key} type="button" className={value === key ? "active" : ""} onClick={() => onChange(key)}>{label}</button>
      ))}
    </div>
  );
}

function PlayerButton({ onOpen, id, children, className = "pp-as-prow" }) {
  return <button type="button" className={className} onClick={() => onOpen(id)}>{children}</button>;
}

/* ================= MY STATS ================= */

function MyStats({ st, teamId, onOpen }) {
  const team = st.teamById[teamId];
  const n = st.teams.length;
  const of = " of " + n;
  const diff = Math.round((team.avg - st.leagueAvg) * 10) / 10;
  const span = st.weeks.length === 1 ? st.firstLabel : "Weeks " + st.weeks[0].number + "-" + st.weeks[st.weeks.length - 1].number;
  const maxScore = Math.max(...st.teams.map((t) => t.high), 1) * 1.05;
  const ranks = [
    ["Points a week", f1(team.avg), placeAmong(st.teams, teamId, "avg")],
    ["Best week", f1(team.high), placeAmong(st.teams, teamId, "high")],
    ["Worst week", f1(team.low), placeAmong(st.teams, teamId, "low")],
    ["Weeks won", String(team.wins), placeAmong(st.teams, teamId, "wins")],
    ["Top-10 players dealt to you", String(team.studs), placeAmong(st.teams, teamId, "studs")],
    ["Steals", String(team.steals), placeAmong(st.teams, teamId, "steals")],
  ];
  const mine = st.players
    .filter((p) => p.byTeam[teamId])
    .map((p) => ({ p, weeks: p.byTeam[teamId].weeks, pts: p.byTeam[teamId].startedPoints }));
  const mvp = mine.slice().sort((a, b) => b.pts - a.pts)[0];
  let best = null;
  st.players.forEach((p) => p.rows.forEach((r) => {
    if (r.teamId === teamId && r.area === "starter" && r.points != null && (!best || r.points > best.points)) best = { p, label: r.label, points: r.points };
  }));
  const most = mine.sort((a, b) => b.weeks - a.weeks || b.pts - a.pts).slice(0, 5);
  const lines = team.schemeLines.slice().reverse();
  const taken = team.takenFrom.slice().reverse();

  return (
    <div className="pp-as-stack">
      <div className="pp-as-hero">
        <div className="pp-eyebrow">Your season by the numbers</div>
        <div className="pp-as-hero-name">{team.name}</div>
        <div className="pp-as-dim">{span}</div>
        <div className="pp-as-tiles2">
          <div><span>Total points</span><b>{f1(team.total)}</b><em>{placeAmong(st.teams, teamId, "total")}{of} teams</em></div>
          <div><span>Points a week</span><b>{f1(team.avg)}</b><em>{diff === 0 ? "level with the league average" : Math.abs(diff).toFixed(1) + (diff > 0 ? " over" : " under") + " the league average"}</em></div>
          <div><span>Weeks won</span><b>{team.wins}</b><em>{weekList(team.results.filter((r) => r.rank === 1).map((r) => r.number))}</em></div>
          <div><span>Top-3 finishes</span><b>{team.topThree}</b><em>of {team.weeksPlayed} {team.weeksPlayed === 1 ? "week" : "weeks"}</em></div>
        </div>
      </div>

      <div className="pp-as-card">
        <div className="pp-eyebrow">Every week</div>
        <p className="pp-as-sub">Your score, where it finished that week, and the league's average that week (the white line).</p>
        <div className="pp-as-thead"><span style={{ width: 40 }}>WEEK</span><span style={{ flex: 1 }} /><span style={{ width: 50, textAlign: "right" }}>SCORE</span><span style={{ width: 46, textAlign: "right" }}>FINISH</span></div>
        {team.results.map((r) => (
          <div key={r.number} className="pp-as-wkrow">
            <span className="pp-as-dim" style={{ width: 40 }}>Wk {r.number}</span>
            <span className="pp-as-track">
              <span className={"pp-as-fill" + (r.rank === 1 ? " won" : "")} style={{ width: Math.min(100, (r.score / maxScore) * 100) + "%" }} />
              <span className="pp-as-avgline" style={{ left: Math.min(100, (r.leagueAvg / maxScore) * 100) + "%" }} />
            </span>
            <span className="pp-as-num" style={{ width: 50, textAlign: "right" }}>{f1(r.score)}</span>
            <span className={"pp-as-place" + (r.rank <= 3 ? " top" : "")}>{ordinal(r.rank)}</span>
          </div>
        ))}
        <p className="pp-as-note">Bright = you won the week.</p>
      </div>

      <div className="pp-as-card">
        <div className="pp-eyebrow">Where you rank</div>
        {ranks.map(([label, val, place]) => (
          <div key={label} className="pp-as-row"><span style={{ flex: 1 }}>{label}</span><span className="pp-as-num">{val}</span><span className="pp-as-rank">{place}{of}</span></div>
        ))}
      </div>

      <div className="pp-as-card">
        <div className="pp-eyebrow">Your schemes</div>
        <div className="pp-as-tiles3">
          <div><span>{team.steals} {team.steals === 1 ? "steal" : "steals"}</span><b className={team.stealNet > 0 ? "up" : team.stealNet < 0 ? "down" : ""}>{signed(team.stealNet) || "0.0"}</b><span>points {team.stealNet < 0 ? "lost" : "gained"}</span></div>
          <div><span>{team.redraws} {team.redraws === 1 ? "redraw" : "redraws"}</span><b className={team.redrawNet > 0 ? "up" : team.redrawNet < 0 ? "down" : ""}>{signed(team.redrawNet) || "0.0"}</b><span>points {team.redrawNet < 0 ? "lost" : "gained"}</span></div>
          <div><span>{team.blocks} {team.blocks === 1 ? "block" : "blocks"}</span><b>{f1(team.blockKept)}</b><span>points kept</span></div>
        </div>
        <p className="pp-as-note">Gained or lost = what the player you got scored that week, minus the player you gave up. Kept = what your blocked players scored.</p>
        <div className="pp-eyebrow" style={{ marginTop: 14 }}>Every scheme you played</div>
        {lines.length === 0 ? <p className="pp-as-note">None yet.</p> : lines.map((m, i) => (
          <div key={i} className="pp-as-move">
            <span className="pp-as-dim pp-as-wk">Wk {m.number}</span>
            <span className={"pp-as-tag pp-as-tag-" + m.type}>{m.type.toUpperCase()}</span>
            <span className="pp-as-movetext">{m.text}</span>
            <span className={"pp-as-num pp-as-net" + (m.net > 0 ? " up" : m.net < 0 ? " down" : "")}>{m.net == null ? "" : signed(m.net) || "0.0"}</span>
          </div>
        ))}
        <div className="pp-eyebrow" style={{ marginTop: 14 }}>Taken from you</div>
        {taken.length === 0 ? <p className="pp-as-note">Nobody has stolen from you.</p> : taken.map((m, i) => (
          <div key={i} className="pp-as-move">
            <span className="pp-as-dim pp-as-wk">Wk {m.number}</span>
            <span className="pp-as-movetext">{m.by} took {m.name}. He scored {f1(m.points)} for them.</span>
          </div>
        ))}
      </div>

      <div className="pp-as-card">
        <div className="pp-eyebrow">Your players</div>
        <div className="pp-as-row first"><span><b>Your MVP</b><br /><span className="pp-as-dim">{mvp ? mvp.p.name + " - dealt to you " + mvp.weeks + (mvp.weeks === 1 ? " time, " : " times, ") + f1(mvp.pts) + " points as your starter" : "-"}</span></span></div>
        <div className="pp-as-row"><span><b>Your best game</b><br /><span className="pp-as-dim">{best ? best.p.name + ", " + f1(best.points) + " in " + best.label : "-"}</span></span></div>
        <div className="pp-as-row"><span><b>Points left on your bench</b><br /><span className="pp-as-dim">{f1(team.benchPoints)} all season{team.benchPoints > 0 ? " - " + placeAmong(st.teams, teamId, "benchPoints") + " most" : ""}</span></span></div>
        <div className="pp-eyebrow" style={{ marginTop: 14 }}>Dealt to you most</div>
        {most.map((m) => (
          <PlayerButton key={m.p.id} id={m.p.id} onOpen={onOpen}>
            <span className="pp-as-pos-pill">{posLabel(m.p.position)}</span>
            <span className="pp-as-grow">{m.p.name}</span>
            <span className="pp-as-dim">{m.weeks} {m.weeks === 1 ? "wk" : "wks"}</span>
            <span className="pp-as-num" style={{ width: 50, textAlign: "right" }}>{f1(m.pts)}</span>
          </PlayerButton>
        ))}
      </div>
    </div>
  );
}

/* ================= LEAGUE ================= */

function League({ st, teamId, onOpen, onView }) {
  const [sub, setSub] = useState("leaders");
  useEffect(() => { if (onView) onView(sub === "who" ? "pairs" : sub); }, [sub]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pos, setPos] = useState("RB");
  const [rsort, setRsort] = useState("most");
  const L = st.league;
  return (
    <div className="pp-as-stack">
      <Tabs className="pp-as-chips" value={sub} onChange={setSub} items={[["leaders", "Leaders"], ["records", "Records"], ["rostered", "Rostered %"], ["schemes", "Schemes"], ["who", "Who Had Who"], ["teams", "Teams"]]} />

      {sub === "leaders" && <>
        <div className="pp-as-card">
          <div className="pp-eyebrow">Best in the league by position</div>
          <p className="pp-as-sub">{pos === "Coach" ? "Record while on a team in this league." : "Points scored while starting for a team in this league. Free-agent weeks don't count."}</p>
          <Tabs value={pos} onChange={setPos} items={[["QB", "QB"], ["RB", "RB"], ["WR", "WR"], ["TE", "TE"], ["Coach", "HC"]]} />
          {L.leaders[pos].length === 0 ? <p className="pp-as-note">Nobody yet.</p> : L.leaders[pos].map((p, i) => (
            <PlayerButton key={p.id} id={p.id} onOpen={onOpen}>
              <span className="pp-as-dim" style={{ width: 18 }}>{i + 1}</span>
              <span className="pp-as-grow"><b>{p.name}</b> <span className="pp-as-dim pp-as-small">{p.nflTeam}</span><br /><span className="pp-as-dim pp-as-small">{p.starts} {p.starts === 1 ? "start" : "starts"} for {p.teamCount} {p.teamCount === 1 ? "team" : "teams"}</span></span>
              <span className="pp-as-num">{pos === "Coach" ? p.coachRecordText : f1(p.startedPoints)}</span>
            </PlayerButton>
          ))}
        </div>
        <div className="pp-as-card">
          <div className="pp-eyebrow">Top performances</div>
          {L.topGames.length === 0 ? <p className="pp-as-note">Nobody yet.</p> : null}
          {L.topGames.map((g, i) => (
            <PlayerButton key={i} id={g.playerId} onOpen={onOpen}>
              <span className="pp-as-dim" style={{ width: 18 }}>{i + 1}</span>
              <span className="pp-as-pos-pill">{posLabel(g.position)}</span>
              <span className="pp-as-grow"><b>{g.name}</b><br /><span className="pp-as-dim pp-as-small">{g.teamName} - {g.label}</span></span>
              <span className="pp-as-num">{f1(g.points)}</span>
            </PlayerButton>
          ))}
        </div>
      </>}

      {sub === "records" && (
        <div className="pp-as-card">
          <div className="pp-eyebrow">League records</div>
          {L.records.map((r, i) => {
            const body = <><span className="pp-as-grow"><span className="pp-as-label">{r.label}</span><br /><b>{r.who}</b> <span className="pp-as-dim pp-as-small">{r.when}</span></span><span className="pp-as-num pp-as-big">{r.value}</span></>;
            return r.playerId
              ? <PlayerButton key={i} id={r.playerId} onOpen={onOpen}>{body}</PlayerButton>
              : <div key={i} className="pp-as-row">{body}</div>;
          })}
        </div>
      )}

      {sub === "rostered" && (
        <div className="pp-as-card">
          <div className="pp-eyebrow">Rostered %</div>
          <p className="pp-as-sub">Of {st.playerWeekCount} {st.playerWeekCount === 1 ? "week" : "weeks"} dealt, how many each player spent on a team. Bright = on a team, dark = free agent.</p>
          <Tabs value={rsort} onChange={setRsort} items={[["most", "Most rostered"], ["least", "Most often a free agent"]]} />
          {rsort === "least" ? <p className="pp-as-note" style={{ marginTop: 0 }}>The league's better players, by points a week, who sat in free agency most.</p> : null}
          {L.rostered[rsort].map((p) => (
            <PlayerButton key={p.id} id={p.id} onOpen={onOpen} className="pp-as-prow pp-as-block">
              <span className="pp-as-between"><b>{p.name} <span className="pp-as-dim pp-as-small">{posLabel(p.position)} {p.nflTeam}</span></b><span className="pp-as-num">{p.pct}%</span></span>
              <span className="pp-as-strip">{p.rows.map((r) => <span key={r.number} className={r.teamId ? "on" : ""} />)}</span>
              <span className="pp-as-dim pp-as-small" style={{ display: "block", marginTop: 4 }}>{p.on} on a team, {p.fa} as a free agent, {p.teamCount} different {p.teamCount === 1 ? "team" : "teams"}</span>
            </PlayerButton>
          ))}
        </div>
      )}

      {sub === "schemes" && <>
        <div className="pp-as-card">
          <div className="pp-eyebrow">Schemes by team</div>
          <div className="pp-as-thead"><span style={{ flex: 1 }}>TEAM</span><span className="c">BLOCK</span><span className="c">STEAL</span><span className="c">REDRAW</span></div>
          {st.teams.map((t) => (
            <div key={t.id} className={"pp-as-trow" + (t.id === teamId ? " me" : "")}>
              <span className="pp-as-grow pp-as-ellipsis">{t.name}</span>
              {["blocks", "steals", "redraws"].map((k) => <span key={k} className={"c pp-as-num" + (t[k] > 0 && t[k] === L.schemeMax[k] ? " max" : "")}>{t[k]}</span>)}
            </div>
          ))}
          <p className="pp-as-note">Brightest number in each column is the league's most.</p>
        </div>
        <div className="pp-as-card">
          <div className="pp-eyebrow">Most stolen players</div>
          {L.mostStolen.length === 0 ? <p className="pp-as-note">Nobody has been stolen yet.</p> : L.mostStolen.map((p) => (
            <PlayerButton key={p.id} id={p.id} onOpen={onOpen}>
              <span className="pp-as-pos-pill">{posLabel(p.position)}</span>
              <span className="pp-as-grow"><b>{p.name}</b><br /><span className="pp-as-dim pp-as-small">also blocked {p.blocked} {p.blocked === 1 ? "time" : "times"}</span></span>
              <span className="pp-as-num">{p.stolen}x</span>
            </PlayerButton>
          ))}
        </div>
        <div className="pp-as-card">
          <div className="pp-eyebrow">Did the steal pay off?</div>
          <p className="pp-as-sub">The stolen player's points minus the player given up, that week, added up.</p>
          {st.teams.every((t) => !t.stealsCounted) ? <p className="pp-as-note">No steals yet.</p> : null}
          {st.teams.filter((t) => t.stealsCounted > 0).sort((a, b) => b.stealNet - a.stealNet).map((t) => (
            <div key={t.id} className={"pp-as-row" + (t.id === teamId ? " me" : "")}>
              <span className="pp-as-grow">{t.name}</span>
              <span className="pp-as-dim pp-as-small">{t.stealsPaid} of {t.stealsCounted} paid off</span>
              <span className={"pp-as-num pp-as-net" + (t.stealNet > 0 ? " up" : t.stealNet < 0 ? " down" : "")}>{signed(t.stealNet) || "0.0"}</span>
            </div>
          ))}
        </div>
      </>}

      {sub === "who" && <>
        <div className="pp-as-card">
          <div className="pp-eyebrow">Who had who the most</div>
          <p className="pp-as-sub">The same player landing on the same team, week after week.</p>
          {L.pairs.map((x, i) => (
            <PlayerButton key={i} id={x.s.id} onOpen={onOpen}>
              <span className="pp-as-pos-pill">{posLabel(x.s.position)}</span>
              <span className="pp-as-grow"><b>{x.s.name}</b><br /><span className="pp-as-dim pp-as-small">to {x.teamName}</span></span>
              <span className="pp-as-num">{x.weeks} {x.weeks === 1 ? "wk" : "wks"}</span>
            </PlayerButton>
          ))}
        </div>
        <div className="pp-as-card">
          <div className="pp-eyebrow">Where the studs landed</div>
          <p className="pp-as-sub">Weeks each team held a top-10 player at his position (by points a week).</p>
          {L.studs.map((t) => (
            <div key={t.id} className={"pp-as-bar" + (t.id === teamId ? " me" : "")}>
              <span className="pp-as-ellipsis">{t.name}</span>
              <span className="pp-as-bartrack"><span style={{ width: (L.studs[0].studs ? (t.studs / L.studs[0].studs) * 100 : 0) + "%" }} /></span>
              <span className="pp-as-num">{t.studs}</span>
            </div>
          ))}
        </div>
      </>}

      {sub === "teams" && (
        <div className="pp-as-card">
          <div className="pp-eyebrow">Team highs and lows</div>
          <div className="pp-as-thead"><span style={{ flex: 1 }}>TEAM</span><span className="c">HIGH</span><span className="c">LOW</span><span className="c">AVG</span><span className="c s">WON</span></div>
          {st.teams.slice().sort((a, b) => b.avg - a.avg).map((t) => (
            <div key={t.id} className={"pp-as-trow" + (t.id === teamId ? " me" : "")}>
              <span className="pp-as-grow pp-as-ellipsis">{t.name}</span>
              <span className="c pp-as-num">{f1(t.high)}</span><span className="c pp-as-num">{f1(t.low)}</span><span className="c pp-as-num">{f1(t.avg)}</span><span className="c s pp-as-num">{t.wins}</span>
            </div>
          ))}
          <p className="pp-as-note">WON = weeks with the league's top score.</p>
        </div>
      )}
    </div>
  );
}

/* ================= PLAYERS ================= */

function PlayerList({ st, onOpen }) {
  const [q, setQ] = useState("");
  const [pf, setPf] = useState("ALL");
  const [sort, setSort] = useState("avg");
  const [all, setAll] = useState(false);
  const coaches = pf === "Coach";
  const pool = coaches
    ? st.allPlayers.filter((p) => p.position === "Coach" && (!p.retired || p.on > 0))
    : st.allPlayers.filter((p) => p.position !== "Coach" && (!p.retired || p.on > 0) && (pf === "ALL" || p.position === pf));
  const needle = q.trim().toLowerCase();
  const key = {
    avg: (p) => (coaches ? p.coachRecord.w : p.avg == null ? -1 : p.avg),
    pct: (p) => p.on,
    stolen: (p) => p.stolen,
  };
  const found = pool
    .filter((p) => !needle || p.name.toLowerCase().includes(needle))
    .sort((a, b) => key[sort](b) - key[sort](a) || (b.avg || 0) - (a.avg || 0) || a.name.localeCompare(b.name));
  const shown = needle || all ? found : found.slice(0, 15);
  const cols = [["avg", coaches ? "REC" : "AVG"], ["pct", "ROST"], ["stolen", "STOLEN"]];
  return (
    <div className="pp-as-card">
      <label htmlFor="pp-as-search" className="pp-eyebrow" style={{ display: "block" }}>Search players</label>
      <input id="pp-as-search" type="search" className="pp-as-search" placeholder="Any player in the pool" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      <Tabs value={pf} onChange={(v) => { setPf(v); setAll(false); }} items={[["ALL", "All"], ["QB", "QB"], ["RB", "RB"], ["WR", "WR"], ["TE", "TE"], ["Coach", "HC"]]} />
      <div className="pp-as-thead pp-as-sorts">
        <span style={{ flex: 1 }}>PLAYER</span>
        {cols.map(([k, label]) => (
          <button key={k} type="button" className={sort === k ? "active" : ""} onClick={() => setSort(k)} aria-pressed={sort === k}>{label}{sort === k ? " v" : ""}</button>
        ))}
      </div>
      {shown.map((p) => (
        <PlayerButton key={p.id} id={p.id} onOpen={onOpen}>
          <span className="pp-as-pos-pill">{posLabel(p.position)}</span>
          <span className="pp-as-grow"><b>{p.name}</b> <span className="pp-as-dim pp-as-small">{p.nflTeam}</span></span>
          <span className="c pp-as-num">{coaches ? p.coachRecordText : f1(p.avg)}</span>
          <span className="c pp-as-num">{p.pct}%</span>
          <span className="c pp-as-num">{p.stolen}</span>
        </PlayerButton>
      ))}
      {needle && shown.length === 0 ? <p className="pp-as-note">No player by that name in this league's pool.</p> : null}
      {!needle && !all && found.length > 15 ? <button type="button" className="pp-as-more" onClick={() => setAll(true)}>Show all {found.length} {coaches ? "coaches" : "players"}</button> : null}
      <p className="pp-as-note">
        {needle ? "Searching every player in the pool - dealt or never dealt." : all ? "All " + found.length + " in the pool." : "The top 15 by " + (sort === "avg" ? (coaches ? "wins" : "points a week") : sort === "pct" ? "weeks rostered" : "times stolen") + ". Search finds every player in the pool, dealt or never dealt."}
        {" "}Tap a column to sort. Tap a player for his season.
      </p>
    </div>
  );
}

function PlayerDetail({ st, id, onBack }) {
  const p = st.byId[id];
  if (!p) return null;
  const coach = p.position === "Coach";
  const teamOf = (tid) => (st.teamById[tid] ? st.teamById[tid].name : ((st.allTeams || {})[tid] || "A team"));
  const order = Object.keys(p.byTeam).sort((a, b) => p.byTeam[b].weeks - p.byTeam[a].weeks);
  const top = order[0];
  const line = p.on === 0
    ? "A free agent every week this season."
    : "On a team " + p.on + " of " + p.weeks + (p.weeks === 1 ? " week, with " : " weeks, with ") + p.teamCount + (p.teamCount === 1 ? " team" : " different teams") + ". Most often on " + teamOf(top) + " (" + p.byTeam[top].weeks + (p.byTeam[top].weeks === 1 ? " week)." : " weeks).");
  const tiles = coach
    ? [[p.coachRecordText, "record on a team"], [p.pct + "%", "rostered"], [p.on, "weeks on a team"], [p.fa, "weeks a free agent"], [p.teamCount, "teams have had him"], [p.blocked, "times blocked"]]
    : [[f1(p.avg), "points a week"], [p.best ? f1(p.best.points) : "-", "best week"], [p.pct + "%", "rostered"], [p.on, "weeks on a team"], [p.fa, "weeks a free agent"], [p.benched, "weeks benched"], [p.stolen, "times stolen"], [p.blocked, "times blocked"], [p.teamCount, "teams have had him"]];
  return (
    <div className="pp-as-stack">
      <button type="button" className="pp-as-back" onClick={onBack}>&lt; All players</button>
      <div className="pp-as-card">
        <div className="pp-as-pname">{p.name} <span className="pp-as-dim">{posLabel(p.position)} - {p.nflTeam}</span></div>
        <div className="pp-as-tiles3">
          {tiles.map(([v, label]) => <div key={label}><b>{v}</b><span>{label}</span></div>)}
        </div>
        <p className="pp-as-line">{line}</p>
      </div>
      <div className="pp-as-card">
        <div className="pp-eyebrow">Week by week</div>
        <div className="pp-as-grid">
          {p.rows.map((r) => (
            <div key={r.number} className={"pp-as-cell " + (r.area === "starter" ? "start" : r.area === "bench" ? "bench" : "fa")}>
              <span className="pp-as-dim">Wk {r.number}</span>
              <b>{coach ? (r.result ? r.result[0] : "-") : f1(r.points)}</b>
              <em>{r.teamId ? initials(teamOf(r.teamId)) : "FA"}</em>
            </div>
          ))}
        </div>
        <p className="pp-as-note">Filled = started for a team. Outline = on a bench. Plain = free agent. The letters are the team that had him; {coach ? "W, L or T is his team's result" : "the number is what he scored"}.</p>
      </div>
      <div className="pp-as-card">
        <div className="pp-eyebrow">Who's had him</div>
        <div className="pp-as-thead"><span style={{ flex: 1 }}>TEAM</span><span className="w">WEEKS</span>{coach ? null : <span className="w">PTS STARTED</span>}</div>
        {order.map((tid) => (
          <div key={tid} className="pp-as-trow"><span className="pp-as-grow">{teamOf(tid)}</span><span className="w pp-as-num">{p.byTeam[tid].weeks}</span>{coach ? null : <span className="w pp-as-num">{f1(p.byTeam[tid].startedPoints)}</span>}</div>
        ))}
        {p.fa ? <div className="pp-as-trow"><span className="pp-as-grow pp-as-dim">Free agent</span><span className="w pp-as-num">{p.fa}</span>{coach ? null : <span className="w pp-as-num">-</span>}</div> : null}
      </div>
    </div>
  );
}

/* ================= THE TAB ================= */

/* onView(part): one click, counted by part for the admins' Usage tab (Scott, 2026-12-21) -
 * src/storage/statClicks.js. How many people looked at what, nothing finer. */
export function AdvancedStatsPanel({ state, myTeam, onView }) {
  const st = useMemo(() => {
    const s = advancedStats(state);
    if (s) {
      /* A team no longer in the league keeps its name in a player's history. */
      s.allTeams = {};
      (state.teams || []).forEach((t) => { s.allTeams[t.id] = t.name; });
    }
    return s;
  }, [state]);
  const teamId = myTeam && st && st.teamById[myTeam.id] ? myTeam.id : null;
  const [tab, setTab] = useState(teamId ? "mine" : "league");
  const [open, setOpen] = useState(null);
  const viewRef = useRef(onView);
  viewRef.current = onView;
  const view = (part) => { if (viewRef.current) viewRef.current(part); };
  useEffect(() => { if (st) view("open"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!st) return;
    if (tab === "mine") view("mine");
    else if (tab === "players") view(open ? "player" : "players");
  }, [tab, open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!st) return <EmptyState>Advanced stats start once the first week is scored.</EmptyState>;

  const openPlayer = (id) => {
    setTab("players");
    setOpen(id);
    if (typeof window !== "undefined" && window.scrollTo) window.scrollTo({ top: 0 });
  };
  const tabs = (teamId ? [["mine", "My Stats"]] : []).concat([["league", "League"], ["players", "Players"]]);

  return (
    <div className="pp-as">
      <div className="pp-as-main" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => { setTab(k); setOpen(null); }}>{label}</button>
        ))}
      </div>
      <p className="pp-as-note" style={{ margin: "0 0 10px" }}>Regular season, through {st.lastLabel}. Updated each time a week is scored.</p>
      {tab === "mine" && teamId && <MyStats st={st} teamId={teamId} onOpen={openPlayer} />}
      {tab === "league" && <League st={st} teamId={teamId} onOpen={openPlayer} onView={view} />}
      {tab === "players" && (open ? <PlayerDetail st={st} id={open} onBack={() => setOpen(null)} /> : <PlayerList st={st} onOpen={openPlayer} />)}
    </div>
  );
}
