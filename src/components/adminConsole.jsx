/* The admin console, part 1: every league, the problem list, and any league read-only.
 *
 * docs/PLAN-AUTOMATIC-LEAGUES.md step 4 (OQ-41 section 6). Scott and Kyle only - the
 * server refuses anybody else (server/adminConsole.js), and AdminScreen.jsx draws the
 * not-an-admin screen before any of this mounts.
 *
 * NOTHING HERE CHANGES A LEAGUE. The league page draws the same Week, Rosters and League
 * screens a member sees, from the same hydrated state, with no team of its own and no
 * handlers that write: every callback passed below only moves between tabs. The step
 * buttons are part 2.
 */

import { useEffect, useMemo, useState } from "react";
import { clockWords, GAME_LABEL, matchesLeague, sortLeagues, weekWords } from "../admin/console.js";
import { EmptyState, ErrorBanner } from "./atoms.jsx";
import { ScoreboardTab } from "./ScoreboardTab.jsx";
import { RosterHubTab } from "./RosterHubTab.jsx";
import { LeagueHomeTab } from "./LeagueHomeTab.jsx";
import { ActivityPanel } from "./standings.jsx";

/* Times in the viewer's own clock, short: "Tue Nov 24, 6:02 AM". */
const when = (iso) => {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

/** Read once on mount, and again on demand. */
function useAdminRead(read, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    Promise.resolve(read()).then((r) => {
      if (cancelled) return;
      if (r?.ok) setState({ data: r, error: null, loading: false });
      else setState({ data: null, error: r?.message || "That did not load.", loading: false });
    }).catch((e) => { if (!cancelled) setState({ data: null, error: e?.message || "That did not load.", loading: false }); });
    return () => { cancelled = true; };
  }, [...deps, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: () => setN((x) => x + 1) };
}

/* ------------------------------------------------------------------ leagues -- */

export function LeaguesPanel({ store, onOpen }) {
  const { data, error, loading, reload } = useAdminRead(() => store.adminLeagues(), [store]);
  const [q, setQ] = useState("");
  const all = data?.leagues ?? [];
  const shown = useMemo(() => sortLeagues(all.filter((l) => matchesLeague(l, q))), [all, q]);
  const broken = all.filter((l) => l.problems).length;

  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Every League</h3>
        <p className="pp-sub">
          {loading && !data ? "Loading..." : all.length + " league" + (all.length === 1 ? "" : "s") + " on the site"
            + (broken ? ", " + broken + " with a problem." : ", none with a problem right now.")}
        </p>
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <input
            className="pp-input"
            style={{ flex: 1 }}
            placeholder="Search by league name, commissioner email or league id"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="pp-btn" disabled={loading} onClick={reload}>{loading ? "..." : "Refresh"}</button>
        </div>
      </div>

      <div className="pp-card">
        {shown.length ? shown.map((l) => (
          <button
            key={l.id}
            className="pp-roster-slot pp-admin-league"
            style={{ width: "100%", textAlign: "left", cursor: "pointer", flexWrap: "wrap", alignItems: "flex-start", background: "none", border: "none", color: "inherit" }}
            onClick={() => onOpen(l.id)}
          >
            <div style={{ flex: 2, minWidth: 180 }}>
              <div className="pp-roster-slot-name">
                {l.name}
                {l.problems ? <span className="pp-chip pp-chip-steal" style={{ marginLeft: 8 }}>{l.problems} problem{l.problems === 1 ? "" : "s"}</span> : null}
              </div>
              <div className="pp-roster-slot-meta">
                {GAME_LABEL[l.mode] ?? l.mode}{l.year ? " " + l.year : ""} - {l.mode === "lastdigit" ? "no weeks to deal" : weekWords(l.week)}
              </div>
            </div>
            <div style={{ flex: 2, minWidth: 180 }}>
              <div className="pp-roster-slot-meta">
                {l.teams} team{l.teams === 1 ? "" : "s"}, {l.members} member{l.members === 1 ? "" : "s"} - {l.mode === "lastdigit" ? "" : clockWords(l.auto)}
              </div>
              <div className="pp-roster-slot-meta">
                Commissioner: {l.commissioners.length ? l.commissioners.join(", ") : "none"}
              </div>
            </div>
          </button>
        )) : <p className="pp-sub">{loading ? "Loading..." : q ? "No league matches that." : "No leagues yet."}</p>}
      </div>
    </>
  );
}

/* ----------------------------------------------------------------- problems -- */

function AlertRow({ a, onOpen, showLeague = true }) {
  return (
    <div className="pp-roster-slot" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
      <div style={{ flex: 3, minWidth: 220 }}>
        {showLeague ? (
          <button className="pp-btn pp-btn-sm pp-btn-ghost" style={{ padding: 0, marginBottom: 2 }} onClick={() => onOpen(a.leagueId)}>
            {a.leagueName}
          </button>
        ) : null}
        <div className="pp-sub" style={{ margin: 0 }}>{a.message}</div>
      </div>
      <div style={{ flex: 1, minWidth: 150 }} className="pp-roster-slot-meta">
        <div>Found {when(a.firstSeen)}</div>
        {a.resolvedAt ? <div>Cleared {when(a.resolvedAt)}</div> : <div>Still there {when(a.lastSeen)}</div>}
        <div>{a.emailedAt ? "Emailed " + when(a.emailedAt) : "Not emailed yet"}</div>
      </div>
    </div>
  );
}

export function ProblemsPanel({ store, onOpen }) {
  const { data, error, loading, reload } = useAdminRead(() => store.adminAlerts(), [store]);
  const open = data?.open ?? [];
  const cleared = data?.cleared ?? [];
  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Problems</h3>
        <p className="pp-sub">
          What the hourly league checker found. It looks at every league at twenty past each
          hour, emails you both the first time it sees something, and clears it here once it
          has gone. It never changes a league - fixing one is your call.
        </p>
        <button className="pp-btn" disabled={loading} onClick={reload}>{loading ? "..." : "Refresh"}</button>
      </div>
      <div className="pp-card">
        <h3 className="pp-h3">Open ({open.length})</h3>
        {open.length ? open.map((a) => <AlertRow key={a.id} a={a} onOpen={onOpen} />)
          : <p className="pp-sub">{loading ? "Loading..." : "Nothing wrong anywhere right now."}</p>}
      </div>
      {cleared.length ? (
        <div className="pp-card">
          <h3 className="pp-h3">Cleared in the last 30 days</h3>
          {cleared.map((a) => <AlertRow key={a.id} a={a} onOpen={onOpen} />)}
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------- one league -- */

const LEAGUE_TABS = [
  { key: "about", label: "Overview" },
  { key: "clock", label: "Week By Week" },
  { key: "results", label: "Week" },
  { key: "hub", label: "Rosters" },
  { key: "home", label: "League" },
  { key: "activity", label: "Activity" },
];

const MAIL_WORDS = { week_dealt: "Rosters email", scheme_reminder: "Deadline reminder", schemes_processed: "Schemes email" };

function ClockTable({ clock }) {
  if (!clock.length) return <EmptyState>No weeks yet.</EmptyState>;
  return (
    <div className="pp-table-scroll">
      <table className="pp-table pp-table-wide">
        <thead>
          <tr>
            <th>Week</th>
            <th>NFL</th>
            <th>Where it is</th>
            <th>Dealt</th>
            <th>Finished</th>
            <th>Emails</th>
          </tr>
        </thead>
        <tbody>
          {clock.map((p) => (
            <tr key={p.id}>
              <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{p.type === "playoff" ? "Playoff " + p.number : "Week " + p.number}</td>
              <td>{p.nflWeek ?? "-"}</td>
              <td style={{ whiteSpace: "nowrap" }}>{weekWords(p).replace(/^.* - /, "")}</td>
              <td style={{ whiteSpace: "nowrap" }}>{when(p.dealtAt)}</td>
              <td style={{ whiteSpace: "nowrap" }}>{when(p.finalizedAt)}</td>
              <td style={{ fontSize: 12, color: "var(--text-dim)" }}>
                {Object.entries(p.emails ?? {}).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k}>{MAIL_WORDS[k] ?? k}: {when(v.first)} ({v.sent} sent{v.other ? ", " + v.other + " not" : ""})</div>
                ))}
                {Object.values(p.emails ?? {}).some(Boolean) ? null : "-"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Overview({ data }) {
  const { league, members, alerts } = data;
  const open = alerts.filter((a) => !a.resolvedAt);
  return (
    <>
      <div className="pp-card">
        <h3 className="pp-h3">{league.name}</h3>
        <p className="pp-sub" style={{ margin: 0 }}>
          {GAME_LABEL[league.mode] ?? league.mode}{league.year ? ", " + league.year + " season" : ""}.
          {" "}Created {when(league.createdAt)}.
        </p>
        <p className="pp-sub" style={{ margin: 0 }}>
          Now: {league.mode === "lastdigit" ? "Last Digit has no weeks to deal." : weekWords(data.view?.currentPeriod ? { ...data.view.currentPeriod } : null)}
        </p>
        <p className="pp-sub" style={{ margin: 0 }}>
          Clock: {clockWords(league.auto)}. League email {league.notify ? "on" : "off"}.
          {league.tz ? " Time zone " + league.tz + "." : ""}
        </p>
        <p className="pp-roster-slot-meta" style={{ marginTop: 6 }}>League id {league.id}</p>
      </div>

      <div className="pp-card">
        <h3 className="pp-h3">Problems</h3>
        {open.length ? open.map((a) => <AlertRow key={a.id} a={a} showLeague={false} />)
          : <p className="pp-sub">The checker has nothing open on this league.</p>}
        {alerts.length > open.length ? (
          <p className="pp-roster-slot-meta">{alerts.length - open.length} earlier problem(s) found and since cleared.</p>
        ) : null}
      </div>

      <div className="pp-card">
        <h3 className="pp-h3">People ({members.length})</h3>
        {members.map((m, i) => (
          <div key={i} className="pp-roster-slot" style={{ flexWrap: "wrap" }}>
            <div style={{ flex: 2, minWidth: 180 }} className="pp-roster-slot-name">{m.email}</div>
            <div style={{ flex: 2, minWidth: 160 }} className="pp-roster-slot-meta">
              {m.role === "commissioner" ? "Commissioner" : "Manager"}{m.team ? " - " + m.team : ""}
              {m.joinedAt ? ", joined " + when(m.joinedAt) : ""}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export function AdminLeague({ store, leagueId, onBack }) {
  const { data, error, loading, reload } = useAdminRead(() => store.adminLeague(leagueId), [store, leagueId]);
  const [tab, setTab] = useState("about");
  const lastDigit = data?.league?.mode === "lastdigit";
  const tabs = lastDigit ? LEAGUE_TABS.filter((t) => t.key === "about" || t.key === "clock") : LEAGUE_TABS;
  const state = data?.view ?? null;
  const goTo = (key) => { if (tabs.some((t) => t.key === key)) setTab(key); };

  return (
    <>
      <div style={{ display: "flex", gap: 6, justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={onBack}>All Leagues</button>
        <button className="pp-btn pp-btn-sm" disabled={loading} onClick={reload}>{loading ? "..." : "Refresh"}</button>
      </div>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      {!data ? (loading ? <p className="pp-sub">Loading...</p> : null) : (
        <>
          <p className="pp-hint">Read-only. You are looking at this league as an admin; nothing on this page changes it.</p>
          <nav className="pp-nav" style={{ marginBottom: 10 }}>
            {tabs.map((t) => (
              <button key={t.key} className={"pp-nav-btn" + (tab === t.key ? " active" : "")} onClick={() => setTab(t.key)}>{t.label}</button>
            ))}
          </nav>
          {lastDigit ? <p className="pp-hint">Last Digit's board is worked out from the NFL scores on the members' own screen; it is not drawn here yet.</p> : null}
          {tab === "about" && <Overview data={data} />}
          {tab === "clock" && (
            <div className="pp-card">
              <h3 className="pp-h3">Week By Week</h3>
              <p className="pp-sub">When each week was dealt and finished, and the league email it sent. Times are in your own time zone.</p>
              <ClockTable clock={data.clock} />
            </div>
          )}
          {state && tab === "results" && <ScoreboardTab state={state} myTeam={null} onSeeAllActivity={() => goTo("activity")} onGoTo={goTo} />}
          {state && tab === "hub" && <RosterHubTab state={state} myTeam={null} />}
          {state && tab === "home" && <LeagueHomeTab state={state} myTeam={null} />}
          {state && tab === "activity" && <ActivityPanel state={state} myTeam={null} />}
        </>
      )}
    </>
  );
}
