/* The admin console's Beat the Champ tab (Scott, 2026-12-22 and 23): "the amount of people
 * that are playing the amount of people that have won versus lost ... so I can kind of
 * gage how it's working", and the leaderboard's usernames.
 *
 * Names come a page at a time with a search, so ten thousand of them cost what ten do. The
 * ones that look doubtful wait at the top, above the numbers, and are the tab's red count. Read from
 * server/champ.js.
 */

import { useEffect, useState } from "react";
import { ErrorBanner } from "./atoms.jsx";
import { ago, useAdminRead } from "./adminConsole.jsx";
import { Tile } from "./adminTraffic.jsx";

const PAGE = 25;
const num = (n) => Number(n).toLocaleString("en-US");
const NUM = { textAlign: "right" };
const pct = (part, all) => (all ? Math.round((part / all) * 100) + "%" : "-");
const plural = (n, word) => num(n) + " " + word + (n === 1 ? "" : "s");
const SPANS = [{ key: "today", label: "Today" }, { key: "week", label: "7 days" }, { key: "month", label: "30 days" }];

export function ChampNumbers({ data }) {
  const [span, setSpan] = useState("week");
  const s = data.spans[span];
  return (
    <>
      <div className="pp-feedback-filter" style={{ marginBottom: 10 }}>
        {SPANS.map((x) => (
          <button key={x.key} type="button" className={"pp-feedback-topic" + (span === x.key ? " active" : "")} onClick={() => setSpan(x.key)}>{x.label}</button>
        ))}
      </div>
      <div className="pp-stat-tiles" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
        <Tile label="People playing" value={num(s.players)} sub={s.players ? (s.played / s.players).toFixed(1) + " games each" : "finished at least one game"} />
        <Tile label="Games played" value={num(s.played)} sub={num(s.unfinished) + " more dealt and not finished"} />
        <Tile label="Won" value={num(s.won)} sub={pct(s.won, s.played) + " of games played"} />
        <Tile label="Lost" value={num(s.lost)} sub={pct(s.lost, s.played) + " of games played"} />
        <Tile label="People who beat him" value={num(s.winners)} sub={pct(s.winners, s.players) + " of people playing"} />
        <Tile label="Clean sweeps" value={num(s.sweeps)} sub="won with all four calls right" />
        <Tile label="Average score" value={s.score == null ? "-" : Number(s.score).toFixed(1)} sub={s.champScore == null ? "no games yet" : "the Champ averages " + Number(s.champScore).toFixed(1)} />
        {span === "today"
          ? <Tile label="Usernames" value={num(data.usernames)} sub="picked so far, all time" />
          : <Tile label="Came back" value={num(s.back)} sub="people who played on two days or more" />}
      </div>
      <div className="pp-card pp-card-tight">
        <div className="pp-label" style={{ marginBottom: 6 }}>Day by day, two weeks</div>
        {data.daily.length ? (
          <table className="pp-table">
            <thead><tr><th>Day</th><th style={NUM}>People</th><th style={NUM}>Games</th><th style={NUM}>Won</th><th style={NUM}>Lost</th></tr></thead>
            <tbody>
              {data.daily.map((d) => (
                <tr key={d.day}>
                  <td style={{ whiteSpace: "nowrap" }}>{new Date(d.day + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</td>
                  <td style={NUM}>{num(d.players)}</td><td style={NUM}>{num(d.played)}</td><td style={NUM}>{num(d.won)}</td><td style={NUM}>{num(d.lost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="pp-sub" style={{ margin: 0 }}>Nobody has finished a game yet.</p>}
      </div>
    </>
  );
}

export function ChampPanel({ store, onCount = () => {} }) {
  const usage = useAdminRead(() => store.adminChampUsage(), [store]);
  const [query, setQuery] = useState("");
  const [ask, setAsk] = useState({ query: "", sort: "best", limit: PAGE });
  const { data, error, loading, reload } = useAdminRead(() => store.adminChampNames(ask), [store, ask]);
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(null);
  const { names = [], flagged = [], removed = [], total = 0, flaggedTotal = 0 } = data ?? {};
  useEffect(() => { if (data) onCount(data.flaggedTotal); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (run) => {
    setBusy(true);
    setFailed(null);
    const r = await run();
    setBusy(false);
    setConfirming(null);
    if (r?.ok) reload();
    else setFailed(r?.message || "That did not save.");
  };

  /* `list` keeps a name on both lists from asking twice. */
  const row = (n, list) => {
    const id = list + n.name;
    return (
      <div key={id} className="pp-feedback-item">
        <div className="pp-feedback-text">
          <div className="pp-feedback-said"><strong>{n.name}</strong></div>
          <div className="pp-sub" style={{ margin: 0 }}>
            {n.flag ? <>{n.flag}<br /></> : null}
            {(n.score == null ? "No win yet" : "Best win " + n.score.toFixed(1)) + " - picked " + ago(n.at)}
          </div>
          {confirming === id ? <p className="pp-sub" style={{ margin: "6px 0 0" }}>Take {n.name} off the leaderboard?</p> : null}
        </div>
        <div className="pp-feedback-acts">
          {confirming === id ? (
            <>
              <button type="button" className="pp-btn pp-btn-sm" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
              <button type="button" className="pp-btn pp-btn-sm pp-btn-danger" disabled={busy} onClick={() => act(() => store.adminRemoveChampName(n.name))}>{busy ? "..." : "Remove it"}</button>
            </>
          ) : (
            <>
              {n.flag ? <button type="button" className="pp-btn pp-btn-sm pp-btn-gold" disabled={busy} onClick={() => act(() => store.adminClearChampName(n.name))}>It's fine</button> : null}
              <button type="button" className="pp-btn pp-btn-sm" onClick={() => setConfirming(id)}>Remove</button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="pp-card">
        <h3 className="pp-h3">Beat the Champ</h3>
        <p className="pp-sub">
          Everybody who plays, signed in or not. A person is one phone or computer, so somebody
          who plays on two counts twice. You and Kyle are left out. A tie counts as a loss.
        </p>
        <button className="pp-btn" disabled={loading || usage.loading} onClick={() => { usage.reload(); reload(); }}>{loading || usage.loading ? "..." : "Refresh"}</button>
      </div>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      {failed ? <ErrorBanner message={{ headline: failed }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Usernames To Check{flaggedTotal ? " (" + flaggedTotal + ")" : ""}</h3>
        <p className="pp-sub">Names the filter let through but was not sure about. They are on the leaderboard until you remove them.</p>
        {flagged.length ? flagged.map((n) => row(n, "flag:")) : <p className="pp-sub">{loading && !data ? "Loading..." : "Nothing to check."}</p>}
      </div>
      {usage.error ? <ErrorBanner message={{ headline: usage.error }} /> : null}
      {usage.data ? <ChampNumbers data={usage.data} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">All Usernames</h3>
        <p className="pp-sub">
          Removing a name takes it off every list and nobody can pick it again. The player keeps
          their scores, and goes back up when they pick a new name.
        </p>
        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); setAsk({ ...ask, query, limit: PAGE }); }}>
          <input className="pp-input" style={{ flex: 1 }} aria-label="Username" placeholder="Username" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="pp-btn pp-btn-sm" type="submit" disabled={loading}>{loading ? "..." : "Search"}</button>
        </form>
        <div className="pp-feedback-filter" style={{ marginTop: 10 }}>
          {[["best", "Best scores"], ["new", "Newest"]].map(([key, label]) => (
            <button key={key} type="button" className={"pp-feedback-topic" + (ask.sort === key ? " active" : "")} onClick={() => setAsk({ ...ask, sort: key, limit: PAGE })}>{label}</button>
          ))}
        </div>
        {names.length ? names.map((n) => row(n, "all:")) : <p className="pp-sub">{loading ? "Loading..." : ask.query ? "No username like that." : "Nobody has picked one yet."}</p>}
        {names.length ? <p className="pp-sub">Showing {names.length} of {plural(total, "username")}.</p> : null}
        {names.length < total && names.length < 500 ? <button type="button" className="pp-btn pp-btn-sm" disabled={loading} onClick={() => setAsk({ ...ask, limit: ask.limit + PAGE })}>Show {PAGE} more</button> : null}
      </div>
      {removed.length ? (
        <div className="pp-card">
          <h3 className="pp-h3">Removed</h3>
          {removed.map((n) => (
            <div key={n.name} className="pp-feedback-item">
              <div className="pp-feedback-text">
                <div className="pp-feedback-said">{n.name}</div>
                <div className="pp-sub" style={{ margin: 0 }}>{["removed " + ago(n.at), n.by].filter(Boolean).join(" - ")}</div>
              </div>
              <div className="pp-feedback-acts">
                <button type="button" className="pp-btn pp-btn-sm" disabled={busy} onClick={() => act(() => store.adminRemoveChampName(n.name, true))}>Allow again</button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
