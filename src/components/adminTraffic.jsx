/* THE TRAFFIC TAB (Scott, 2026-12-20).
 *
 * "Show me the amount of traffic the site is getting, how many times leagues are clicked
 * on ... I want to see if the homepage is getting traffic as well, not just the stuff
 * from within the game." Read from adminTraffic (server/traffic.js): every page the app
 * showed in the last 30 days, signed out as well as in, the "How it plays" opens, new
 * accounts, and how many people are on the leagues-open email list. Scott and Kyle are
 * left out of every number.
 *
 * "Devices" is the honest word for what is counted: a random id the browser keeps, so one
 * person on a phone and a laptop is two, and a cleared browser counts again.
 */

import { useEffect, useState } from "react";
import { ErrorBanner } from "./atoms.jsx";

const NUM = { textAlign: "right", whiteSpace: "nowrap" };
const GAME = { season: "Full Season", table: "Weekly", lastdigit: "Last Digit", playoffs: "Playoffs" };

export function Tile({ label, value, sub }) {
  return (
    <div className="pp-stat-tile" style={{ textAlign: "left", padding: "12px 14px" }}>
      <span>{label}</span>
      <strong style={{ fontSize: 28, margin: "2px 0" }}>{value}</strong>
      {sub ? <span>{sub}</span> : null}
    </div>
  );
}

const dayWords = (d) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

export function TrafficPanel({ store, onOpen }) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    Promise.resolve(store.adminTraffic?.()).then((r) => {
      if (cancelled) return;
      if (r?.ok) setState({ data: r, error: null, loading: false });
      else setState({ data: null, error: r?.message || "That did not load.", loading: false });
    });
    return () => { cancelled = true; };
  }, [store, n]);
  const { data, error, loading } = state;
  const w = data?.week;

  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Traffic</h3>
        <p className="pp-sub">
          Every page the site showed - the homepage, a league, an invite link - signed in or not, over the last
          30 days. A visit is one page shown; devices is roughly how many different people. You and Kyle are left out.
        </p>
        <button className="pp-btn" disabled={loading} onClick={() => setN((x) => x + 1)}>{loading ? "..." : "Refresh"}</button>
      </div>

      {w ? (
        <>
          <div className="pp-stat-tiles" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
            <Tile label="Visits, 7 days" value={w.visits} sub={w.devices + " devices - " + data.today.visits + " today"} />
            <Tile label="Homepage, 7 days" value={w.homeVisits} sub={w.homeSignedOut + " signed out, from " + w.homeSignedOutDevices + " devices"} />
            <Tile label="League opens, 7 days" value={w.leagueOpens} sub="a league opened by a member" />
            <Tile label="New accounts, 7 days" value={w.newAccounts} sub={w.previewOpens + " How it plays opens"} />
            <Tile label="Beat the Champ, 7 days" value={w.champHands} sub={"hands played - " + w.champDevices + " devices opened it"} />
            <Tile label="Leagues-open email" value={data.newsList} sub="people on the list" />
          </div>

          <div className="pp-card pp-card-tight">
            <div className="pp-label" style={{ marginBottom: 6 }}>Day by day</div>
            <p className="pp-sub" style={{ marginTop: 0 }}>Home out / Home in: homepage visits signed out and signed in. Leagues: a league opened. Previews: How it plays opened.</p>
            <div className="pp-table-scroll">
              <table className="pp-table pp-table-wide">
                <thead>
                  <tr><th>Day</th><th style={NUM}>Visits</th><th style={NUM}>Devices</th><th style={NUM} title="Homepage, signed out">Home out</th>
                    <th style={NUM} title="Homepage, signed in">Home in</th><th style={NUM} title="League opens">Leagues</th><th style={NUM} title="How it plays opens">Previews</th><th style={NUM} title="New accounts">New accts</th></tr>
                </thead>
                <tbody>
                  {data.daily.map((d) => (
                    <tr key={d.day}>
                      <td style={{ whiteSpace: "nowrap" }}>{dayWords(d.day)}</td>
                      <td style={NUM}>{d.visits}</td><td style={NUM}>{d.devices}</td><td style={NUM}>{d.homeOut}</td>
                      <td style={NUM}>{d.homeIn}</td><td style={NUM}>{d.leagueOpens}</td><td style={NUM}>{d.previews}</td><td style={NUM}>{d.newAccounts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pp-card pp-card-tight">
            <div className="pp-label" style={{ marginBottom: 6 }}>Where visitors came from, 30 days</div>
            <p className="pp-sub" style={{ marginTop: 0 }}>
              The site that linked to us, or the <code>utm_source</code> on an ad's link - put <code>?utm_source=facebook</code>
              {" "}(or instagram, flyer...) on each ad's link and it shows here by name. Typed-in visits and app links show nothing.
            </p>
            {data.sources.length ? (
              <table className="pp-table">
                <thead><tr><th>From</th><th style={NUM}>Devices</th><th style={NUM}>Visits</th></tr></thead>
                <tbody>{data.sources.map((s) => <tr key={s.source}><td>{s.source}</td><td style={NUM}>{s.devices}</td><td style={NUM}>{s.visits}</td></tr>)}</tbody>
              </table>
            ) : <p className="pp-sub" style={{ margin: 0 }}>Nothing yet.</p>}
          </div>

          <div className="pp-card pp-card-tight">
            <div className="pp-label" style={{ marginBottom: 6 }}>Leagues opened most, 7 days</div>
            {data.leagues.length ? (
              <table className="pp-table">
                <thead><tr><th>League</th><th style={NUM}>Opens</th><th style={NUM}>Devices</th></tr></thead>
                <tbody>{data.leagues.map((l) => (
                  <tr key={l.leagueId}>
                    <td><button type="button" className="pp-linkbtn" style={{ fontSize: 13 }} onClick={() => onOpen(l.leagueId)}>{l.name}</button></td>
                    <td style={NUM}>{l.opens}</td><td style={NUM}>{l.devices}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <p className="pp-sub" style={{ margin: 0 }}>Nothing yet.</p>}
          </div>

          <div className="pp-card pp-card-tight">
            <div className="pp-label" style={{ marginBottom: 6 }}>How it plays - opens by game</div>
            <table className="pp-table">
              <thead><tr><th>Game</th><th style={NUM}>7 days</th><th style={NUM}>All time</th><th style={NUM}>Devices</th><th style={NUM}>Signed out</th></tr></thead>
              <tbody>{Object.entries(data.previews).map(([g, p]) => (
                <tr key={g}><td>{GAME[g] ?? g}</td><td style={NUM}>{p.thisWeek}</td><td style={NUM}>{p.total}</td><td style={NUM}>{p.devices}</td><td style={NUM}>{p.signedOut}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      ) : loading ? <p className="pp-sub">Loading...</p> : null}
    </>
  );
}
