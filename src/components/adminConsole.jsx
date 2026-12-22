/* The admin console, part 1: every league, the problem list, and any league read-only.
 *
 * docs/PLAN-AUTOMATIC-LEAGUES.md step 4 (OQ-41 section 6). Scott and Kyle only - the
 * server refuses anybody else (server/adminConsole.js), and AdminScreen.jsx draws the
 * not-an-admin screen before any of this mounts.
 *
 * ONE TAB CHANGES A LEAGUE: Tools (part 2; "Fix It" until 2026-12-10) - the step buttons,
 * which call adminStep in
 * server/operations.js - the same steps the commissioner and the clock press, under the
 * same phase checks. Everything else draws the same Week, Rosters and League screens a
 * member sees, from the same hydrated state, with no team of its own and no handlers that
 * write: every callback passed to those only moves between tabs.
 */

import { useEffect, useMemo, useState } from "react";
import { clockWords, GAME_LABEL, matchesLeague, matchesPerson, peopleCsv, personLabel, sortLeagues, weekWords } from "../admin/console.js";
import { EmptyState, ErrorBanner } from "./atoms.jsx";
import { topicLabel } from "../storage/feedback.js";
import { ScoreboardTab } from "./ScoreboardTab.jsx";
import { RosterHubTab } from "./RosterHubTab.jsx";
import { LeagueHomeTab } from "./LeagueHomeTab.jsx";
import { ActivityPanel } from "./standings.jsx";
import { PlayerPoolEditor } from "./playerPool.jsx";
import { MyTeamTab } from "./MyTeamTab.jsx";
import { CommPlayoffsPanel } from "./commissioner.jsx";
import { StandingsLadderPanel } from "./standingsLadder.jsx";
import { LINEUP_LOCK, STARTER_SLOTS, advanceDeadlineWords, standardSchemeDeadlineWords, STAT_CATEGORIES, computeStarterPoints, firstKickoff, formatKickoff, isPlayerLocked, kickoffsFor, lineupLockMode, periodTeams, periodTitle, roundPoints } from "../engine/index.js";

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
          hour, and clears a problem from here by itself once it has gone. The red number on
          the Admin button is how many are open. It never changes a league - fixing one is
          your call.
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


/* ----------------------------------------------------------------- feedback -- */
/*
 * The Feedback button's notes (Scott, 2026-12-15). New ones carry the red count until
 * someone marks them done. The sender's email is here for the admins only; nothing on
 * the player's side promises a reply.
 */

const SHOW = [
  { key: "new", label: "New" },
  { key: "done", label: "Done" },
  { key: "all", label: "Everything" },
];

export function FeedbackPanel({ store, onOpen, onCount = () => {} }) {
  const [show, setShow] = useState("new");
  const { data, error, loading, reload } = useAdminRead(() => store.adminFeedback(show), [store, show]);
  const [busyId, setBusyId] = useState(null);
  const [markError, setMarkError] = useState(null);
  const items = data?.items ?? [];
  const counts = data?.counts ?? { new: 0, done: 0 };
  useEffect(() => { if (data?.counts) onCount(data.counts.new); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const mark = async (item, done) => {
    setBusyId(item.id);
    setMarkError(null);
    const r = await store.adminFeedbackDone(item.id, done);
    setBusyId(null);
    if (r?.ok) reload();
    else setMarkError(r?.message || "That did not save.");
  };

  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      {markError ? <ErrorBanner message={{ headline: markError }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Feedback</h3>
        <p className="pp-sub">
          What players sent from the Feedback button on the homepage, newest first, with who
          sent it and from what. The red number is how many are not marked done.
        </p>
        <div className="pp-feedback-filter">
          {SHOW.map((s) => (
            <button key={s.key} type="button" className={"pp-feedback-topic" + (show === s.key ? " active" : "")} onClick={() => setShow(s.key)}>
              {s.label}{s.key === "new" ? " (" + counts.new + ")" : s.key === "done" ? " (" + counts.done + ")" : ""}
            </button>
          ))}
          <button className="pp-btn pp-btn-sm" disabled={loading} onClick={reload}>{loading ? "..." : "Refresh"}</button>
        </div>
      </div>
      <div className="pp-card">
        {items.length ? items.map((f) => (
          <div key={f.id} className="pp-feedback-item">
            <div className={"pp-feedback-kind" + (f.topic === "game" ? " game" : "")}>{topicLabel(f.topic).toUpperCase()}</div>
            <div className="pp-feedback-text">
              <div className="pp-feedback-said">{f.body}</div>
              <div className="pp-sub" style={{ margin: 0 }}>
                {[f.name || "No name yet", f.email, [f.leagueName, f.weekLabel].filter(Boolean).join(", "),
                  f.screen ? f.screen + " screen" : null, f.device, ago(f.createdAt)].filter(Boolean).join(" - ")}
                {f.doneAt ? " - done " + ago(f.doneAt) : ""}
              </div>
            </div>
            <div className="pp-feedback-acts">
              {f.leagueId && f.leagueName ? <button type="button" className="pp-btn pp-btn-sm" onClick={() => onOpen(f.leagueId)}>Open league</button> : null}
              {f.doneAt
                ? <button type="button" className="pp-btn pp-btn-sm" disabled={busyId === f.id} onClick={() => mark(f, false)}>Back to new</button>
                : <button type="button" className="pp-btn pp-btn-sm pp-btn-gold" disabled={busyId === f.id} onClick={() => mark(f, true)}>Mark done</button>}
            </div>
          </div>
        )) : <p className="pp-sub">{loading ? "Loading..." : show === "new" ? "Nothing new." : "Nothing here yet."}</p>}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- usernames -- */
/* Beat the Champ's leaderboard names (Scott, 2026-12-22), to take one down by hand. */
export function UsernamesPanel({ store }) {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const { data, error, loading, reload } = useAdminRead(() => store.adminChampNames(asked), [store, asked]);
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(null);
  const names = data?.names ?? [];
  const removed = data?.removed ?? [];

  const act = async (name, allow) => {
    setBusy(true);
    setFailed(null);
    const r = await store.adminRemoveChampName(name, allow);
    setBusy(false);
    setConfirming(null);
    if (r?.ok) reload();
    else setFailed(r?.message || "That did not save.");
  };

  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      {failed ? <ErrorBanner message={{ headline: failed }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Beat the Champ Usernames</h3>
        <p className="pp-sub">
          Everybody on the leaderboard, best score first{data ? " (" + data.total + ")" : ""}. Removing a name takes it
          off every list and nobody can pick it again. The player keeps their scores, and
          goes back up when they pick a new name.
        </p>
        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); setAsked(query); }}>
          <input className="pp-input" style={{ flex: 1 }} aria-label="Username" placeholder="Username" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="pp-btn pp-btn-sm" type="submit" disabled={loading}>{loading ? "..." : "Search"}</button>
        </form>
      </div>
      <div className="pp-card">
        {names.length ? names.map((n) => (
          <div key={n.name} className="pp-feedback-item">
            <div className="pp-feedback-text">
              <div className="pp-feedback-said"><strong>{n.name}</strong></div>
              <div className="pp-sub" style={{ margin: 0 }}>Best win {n.score.toFixed(1)} - {ago(n.at)}</div>
              {confirming === n.name ? <p className="pp-sub" style={{ margin: "6px 0 0" }}>Take {n.name} off the leaderboard?</p> : null}
            </div>
            <div className="pp-feedback-acts">
              {confirming === n.name ? (
                <>
                  <button type="button" className="pp-btn pp-btn-sm" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
                  <button type="button" className="pp-btn pp-btn-sm pp-btn-danger" disabled={busy} onClick={() => act(n.name, false)}>{busy ? "..." : "Remove it"}</button>
                </>
              ) : <button type="button" className="pp-btn pp-btn-sm" onClick={() => setConfirming(n.name)}>Remove</button>}
            </div>
          </div>
        )) : <p className="pp-sub">{loading ? "Loading..." : asked ? "No username like that." : "Nobody has posted a score yet."}</p>}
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
                <button type="button" className="pp-btn pp-btn-sm" disabled={busy} onClick={() => act(n.name, true)}>Allow again</button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------- overview + people -- */
/*
 * Scott, 2026-12-15: "a tracker for how many players are currently playing the game ...
 * so i can view how many leagues and players are playing", and every person with their
 * email and the leagues they are in. Both read adminPeople (server/adminConsole.js).
 */

/* The safety net (Scott, 2026-12-18). A full copy of a league is saved before anything
 * takes it, or a team in it, away; this lists them and puts one back. Putting one back
 * replaces the league if it is still there - everything since the copy is undone - and
 * saves the league as it is first, so that can be undone from this list too. */
const GAME_WORD = { season: "Full Season", table: "Weekly", lastdigit: "Last Digit" };

export function SavedCopiesPanel({ store, onOpen }) {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const { data, error, loading, reload } = useAdminRead(() => store.adminSavedCopies(asked), [store, asked]);
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const copies = data?.copies ?? [];

  const restore = async (c) => {
    setBusy(true);
    setResult(null);
    const r = await store.adminRestoreCopy(c.id);
    setBusy(false);
    setConfirming(null);
    setResult(r?.ok ? { ok: true, text: c.league + " is back, as it was " + ago(c.takenAt) + ".", leagueId: c.leagueId } : { ok: false, text: r?.message || "That did not work." });
    reload();
  };

  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Saved Copies</h3>
        <p className="pp-sub">
          A full copy of a league is saved just before it is removed, deleted or renewed, and
          before a team is removed or a manager leaves. Put one back and the league returns
          exactly as it was then - teams, members, weeks, standings. If the league is still
          on the site, everything that happened in it since is replaced, and a copy of it as
          it is now is saved first. Copies are kept for about a year.
        </p>
        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); setAsked(query); }}>
          <input className="pp-input" style={{ flex: 1 }} placeholder="League name" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="pp-btn pp-btn-sm" type="submit" disabled={loading}>{loading ? "..." : "Search"}</button>
        </form>
      </div>
      {result ? (
        <div className="pp-card" style={{ borderColor: result.ok ? "var(--gold)" : "var(--danger)" }}>
          <p style={{ margin: 0 }}>{result.text}</p>
          {result.ok ? <button type="button" className="pp-btn pp-btn-sm" style={{ marginTop: 8 }} onClick={() => onOpen(result.leagueId)}>Open league</button> : null}
        </div>
      ) : null}
      <div className="pp-card">
        {copies.length ? copies.map((c) => (
          <div key={c.id} className="pp-feedback-item">
            <div className={"pp-feedback-kind" + (c.stillThere ? "" : " game")}>{c.stillThere ? "ON SITE" : "GONE"}</div>
            <div className="pp-feedback-text">
              <div className="pp-feedback-said"><strong>{c.league}</strong> - {c.why}{c.note ? " (" + c.note + ")" : ""}</div>
              <div className="pp-sub" style={{ margin: 0 }}>
                {[GAME_WORD[c.game] ?? c.game, c.season ? String(c.season) : null, c.teams + " team" + (c.teams === 1 ? "" : "s"),
                  c.members + " member" + (c.members === 1 ? "" : "s"), c.weeks + " week" + (c.weeks === 1 ? "" : "s"),
                  "saved " + ago(c.takenAt), c.restoredAt ? "put back " + ago(c.restoredAt) : null].filter(Boolean).join(" - ")}
              </div>
              {confirming === c.id ? (
                <p className="pp-sub" style={{ margin: "6px 0 0" }}>
                  {c.stillThere
                    ? "Replace " + c.league + " as it is now with this copy? Everything since " + ago(c.takenAt) + " is undone (a copy of now is saved first)."
                    : "Put " + c.league + " back on the site as it was " + ago(c.takenAt) + "?"}
                </p>
              ) : null}
            </div>
            <div className="pp-feedback-acts">
              {c.stillThere ? <button type="button" className="pp-btn pp-btn-sm" onClick={() => onOpen(c.leagueId)}>Open league</button> : null}
              {confirming === c.id ? (
                <>
                  <button type="button" className="pp-btn pp-btn-sm" disabled={busy} onClick={() => setConfirming(null)}>Cancel</button>
                  <button type="button" className="pp-btn pp-btn-sm pp-btn-danger" disabled={busy} onClick={() => restore(c)}>{busy ? "..." : "Put it back"}</button>
                </>
              ) : (
                <button type="button" className="pp-btn pp-btn-sm pp-btn-gold" onClick={() => setConfirming(c.id)}>Put back</button>
              )}
            </div>
          </div>
        )) : <p className="pp-sub">{loading ? "Loading..." : "No saved copies yet."}</p>}
      </div>
    </>
  );
}

const ago = (iso, now = Date.now()) => {
  if (!iso) return "never";
  const days = Math.floor((now - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return days + " days ago";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "-");

function Tile({ label, value, sub }) {
  return (
    <div className="pp-stat-tile" style={{ textAlign: "left", padding: "12px 14px" }}>
      <span>{label}</span>
      <strong style={{ fontSize: 28, margin: "2px 0" }}>{value}</strong>
      {sub ? <span>{sub}</span> : null}
    </div>
  );
}

export function OverviewPanel({ store, onPeople }) {
  const { data, error, loading, reload } = useAdminRead(() => store.adminPeople(), [store]);
  const t = data?.totals;
  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Overview</h3>
        <p className="pp-sub">
          Who is playing right now. "Playing" means in at least one league that has not finished its season;
          "active" means opened a league or signed in during the last 7 days.
        </p>
        <button className="pp-btn" disabled={loading} onClick={reload}>{loading ? "..." : "Refresh"}</button>
      </div>
      {t ? (
        <>
          <div className="pp-stat-tiles" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
            <Tile label="People playing" value={t.playing} sub={t.accounts + " accounts in all"} />
            <Tile label="Active this week" value={t.activeThisWeek} sub="opened a league in 7 days" />
            <Tile label="Leagues running" value={t.leaguesRunning}
              sub={t.leaguesByMode.table + " Weekly - " + t.leaguesByMode.season + " Full Season - " + t.leaguesByMode.lastdigit + " Last Digit"} />
            <Tile label="New this week" value={t.newPeopleThisWeek} sub={"people - and " + t.newLeaguesThisWeek + " new league" + (t.newLeaguesThisWeek === 1 ? "" : "s")} />
          </div>
          <div className="pp-card pp-card-tight">
            <p className="pp-sub" style={{ margin: 0 }}>
              {t.leaguesFinished} league{t.leaguesFinished === 1 ? " has" : "s have"} finished {t.leaguesFinished === 1 ? "its" : "their"} season.{" "}
              {t.noNameYet ? <>{t.noNameYet} {t.noNameYet === 1 ? "person has" : "people have"} not given a name yet - each is asked on their next visit. </> : null}
              <button type="button" className="pp-linkbtn" onClick={onPeople}>See everyone</button>
            </p>
          </div>
        </>
      ) : loading ? <p className="pp-sub">Loading...</p> : null}
    </>
  );
}

export function PeoplePanel({ store, onOpen }) {
  const { data, error, loading, reload } = useAdminRead(() => store.adminPeople(), [store]);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState(null);
  const all = data?.people ?? [];
  const shown = all.filter((p) => matchesPerson(p, q));
  const download = () => {
    const blob = new Blob([peopleCsv(shown)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pigskin-people.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">People ({all.length})</h3>
        <p className="pp-sub">Everyone with an account, most recently seen first. Tap a person for their leagues and teams.</p>
        <div className="pp-settings-row">
          <input className="pp-input" placeholder="Search by name, email, league or team" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
          <button className="pp-btn" disabled={!shown.length} onClick={download}>Download</button>
          <button className="pp-btn" disabled={loading} onClick={reload}>{loading ? "..." : "Refresh"}</button>
        </div>
      </div>
      <div className="pp-card pp-card-tight">
        {shown.length ? shown.map((p) => {
          const open = openId === p.userId;
          return (
            <div key={p.userId} className="pp-admin-person">
              <button type="button" className="pp-admin-person-head" aria-expanded={open} onClick={() => setOpenId(open ? null : p.userId)}>
                <span className="pp-me-lines">
                  <strong style={p.firstName ? null : { color: "var(--text-dim)" }}>{personLabel(p)}</strong>
                  <span className="pp-sub">{p.email || "(no email)"}</span>
                </span>
                <span className="pp-sub" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  {p.leagues.length} league{p.leagues.length === 1 ? "" : "s"}<br />seen {ago(p.lastSeenAt)}
                </span>
              </button>
              {open ? (
                <div className="pp-admin-person-body">
                  <p className="pp-sub" style={{ margin: "0 0 6px" }}>
                    Joined {shortDate(p.joinedAt)}{p.favoriteTeam ? " - favorite team " + p.favoriteTeam : ""}
                  </p>
                  {p.leagues.length ? p.leagues.map((l) => (
                    <button key={l.leagueId} type="button" className="pp-btn pp-btn-ghost pp-acct-league" onClick={() => onOpen(l.leagueId)}>
                      <span className="pp-me-lines">
                        <strong>{l.name}</strong>
                        <span className="pp-sub">{(l.team || "No team") + (l.role === "commissioner" ? " - commissioner" : "") + (l.finished ? " - season over" : "")}</span>
                      </span>
                      <span className="pp-tag">{GAME_LABEL[l.mode] ?? l.mode}</span>
                    </button>
                  )) : <p className="pp-sub" style={{ margin: 0 }}>Not in any league.</p>}
                </div>
              ) : null}
            </div>
          );
        }) : <p className="pp-sub">{loading ? "Loading..." : q ? "Nobody matches that." : "Nobody yet."}</p>}
      </div>
    </>
  );
}

/* ------------------------------------------------------------- one league -- */

const LEAGUE_TABS = [
  { key: "about", label: "Overview" },
  { key: "fix", label: "Tools" },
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
          <p className="pp-hint">
            You are looking at this league as an admin. Everything here is read-only except
            Tools.
          </p>
          <nav className="pp-nav" style={{ marginBottom: 10 }}>
            {tabs.map((t) => (
              <button key={t.key} className={"pp-nav-btn" + (tab === t.key ? " active" : "")} onClick={() => setTab(t.key)}>{t.label}</button>
            ))}
          </nav>
          {lastDigit ? <p className="pp-hint">Last Digit's board is worked out from the NFL scores on the members' own screen; it is not drawn here yet.</p> : null}
          {tab === "about" && <Overview data={data} />}
          {tab === "fix" && <FixIt data={data} store={store} leagueId={leagueId} onDone={reload} />}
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

/* --------------------------------------------------------------- fix it -- */

/* What each button does, in the words the confirm box uses. The phases are the
 * server's PHASE_RULES; the button is only a shortcut to what the server will allow. */
const STEPS = [
  {
    step: "deal", label: "Deal", phases: ["pre-deal"],
    confirm: (w) => "Deal rosters for " + w + "?\n\nThe player pool is refreshed from the depth charts first, then every team is dealt a new roster. If this league has email on, every manager is emailed theirs.",
  },
  {
    step: "processSchemes", label: "Process Schemes", phases: ["dealt"],
    confirm: (w) => "Process schemes for " + w + " now?\n\nEvery block, steal and redraw on file runs, and rosters lock. A team that has not submitted gets nothing this week. This cannot be undone.",
  },
  {
    step: "pullStats", label: "Pull Stats", phases: ["schemes-processed", "stats"],
    confirm: (w) => "Pull stats for " + w + " from nflverse?\n\nFills every box the feed has a number for. Boxes typed by hand are kept.",
  },
  {
    step: "refreshPool", label: "Refresh Pool", phases: ["pre-deal"],
    confirm: () => "Refresh this league's player pool from the live depth charts?\n\nOnly possible before the deal, when nobody has a roster.",
  },
  {
    step: "finalize", label: "Finalize", phases: ["schemes-processed", "stats"], danger: true,
    confirm: (w) => "FINALIZE " + w + "?\n\nScores the week as it stands, moves the standings, and opens the next week. There is NO UNDO. Check the Week tab first: a box left empty scores 0.",
  },
];

const PHASE_HELP = {
  "pre-deal": "Not dealt yet. Deal is the next step.",
  dealt: "Dealt, schemes open. Process Schemes is the next step.",
  "schemes-processed": "Schemes processed. Pull Stats, then Finalize once the games are over.",
  stats: "Stats in. Finalize once the games are over.",
  finalized: "Finished.",
};

function FixIt({ data, store, leagueId, onDone }) {
  const state = data.view;
  const cur = state?.currentPeriod ?? null;
  const w = cur ? (cur.type === "playoff" ? "Playoff Round " : "Week ") + cur.number : "this week";
  const expect = state?._meta?.versions?.period != null ? { period: state._meta.versions.period } : null;
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [week, setWeek] = useState("");
  const [repairPlan, setRepairPlan] = useState(null);

  const press = async (s) => {
    if (!globalThis.confirm?.(s.confirm(w))) return;
    setBusy(s.step); setResult(null);
    const r = await store.adminStep(leagueId, s.step, { expect });
    setBusy(null);
    setResult(r?.ok
      ? { good: true, text: s.label + " done." + reportWords(r.report) }
      : { good: false, text: s.label + " did not run: " + (r?.message || "unknown error") });
    onDone();
  };

  const checkRepair = async () => {
    setBusy("repair"); setResult(null); setRepairPlan(null);
    const r = await store.adminStep(leagueId, "repairWeek", { week: Number(week), apply: false });
    setBusy(null);
    if (r?.ok) setRepairPlan({ week: Number(week), lines: r.lines ?? [] });
    else setResult({ good: false, text: "Not possible: " + (r?.message || "unknown error") });
  };
  const applyRepair = async () => {
    if (!globalThis.confirm?.("Put Week " + repairPlan.week + " back?\n\nWeek " + repairPlan.week + "'s results come out of the standings, Week " + (repairPlan.week + 1) + " is removed, and Week " + repairPlan.week + " is ready to deal again. There is no undo.")) return;
    setBusy("repair");
    const r = await store.adminStep(leagueId, "repairWeek", { week: repairPlan.week, apply: true });
    setBusy(null); setRepairPlan(null);
    setResult(r?.ok
      ? { good: true, text: "Week " + week + " is back and ready to deal. Press Deal when you are ready." }
      : { good: false, text: "Not repaired: " + (r?.message || "unknown error") });
    onDone();
  };

  return (
    <>
      <div className="pp-card">
        <h3 className="pp-h3">{w}</h3>
        <p className="pp-sub">{cur ? PHASE_HELP[cur.phase] ?? cur.phase : "No current week."}</p>
        <p className="pp-sub">
          The clock presses these by itself; they are here to fix a league. They run the same
          steps the clock runs, and refuse the same way: a button that does not fit where the
          week is will not run, and if the week has already moved, yours is turned away rather
          than run twice. The league's activity log will
          say "a Week to Week admin"; which of you it was is kept below.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {STEPS.map((s) => {
            const fits = cur && s.phases.includes(cur.phase);
            return (
              <button
                key={s.step}
                className={"pp-btn" + (fits ? (s.danger ? " pp-admin-alarm" : " pp-btn-gold") : "")}
                disabled={!fits || !!busy}
                title={fits ? "" : "Not while the week is '" + (cur?.phase ?? "-") + "'"}
                onClick={() => press(s)}
              >{busy === s.step ? "Working..." : s.label}</button>
            );
          })}
        </div>
        {result ? <p className={"pp-hint " + (result.good ? "pp-hint-good" : "pp-hint-bad")} style={{ marginTop: 8 }}>{result.text}</p> : null}
      </div>

      <StatCorrection data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <LocksTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <ManageRosterTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <NflWeekTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <StandingsLadderTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <PlayoffSettingsTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <PlayerPoolTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <ClockTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <MakeCommissionerTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <LiveNumbersTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <LineupLockTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <InjuryTool data={data} store={store} leagueId={leagueId} onDone={onDone} />

      <div className="pp-card">
        <h3 className="pp-h3">Put Back A Skipped Week</h3>
        <p className="pp-sub">
          For the Week 12 problem only: a week finished before it was ever dealt, with every
          team on 0, and the next week dealt in its place. It takes the empty week out of the
          standings, removes the week after it, and leaves the empty week ready to deal.
          It refuses any league that does not look exactly like that. Check first - checking
          changes nothing.
        </p>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <input className="pp-input" style={{ width: 120 }} inputMode="numeric" placeholder="Week #" value={week}
            onChange={(e) => { setWeek(e.target.value.replace(/[^0-9]/g, "")); setRepairPlan(null); }} />
          <button className="pp-btn" disabled={!week || !!busy} onClick={checkRepair}>{busy === "repair" && !repairPlan ? "Checking..." : "Check"}</button>
          {repairPlan ? <button className="pp-btn pp-admin-alarm" disabled={!!busy} onClick={applyRepair}>Put Week {repairPlan.week} Back</button> : null}
        </div>
        {repairPlan ? (
          <pre className="pp-roster-slot-meta" style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{repairPlan.lines.filter((l) => !/^\n?Dry run/.test(l)).join("\n")}</pre>
        ) : null}
      </div>

      <div className="pp-card">
        <h3 className="pp-h3">Pressed By An Admin</h3>
        {(data.actions ?? []).length ? data.actions.map((a, i) => (
          <div key={i} className="pp-roster-slot" style={{ flexWrap: "wrap" }}>
            <div style={{ flex: 3, minWidth: 200 }}>
              <div className={a.ok ? "" : "pp-hint-bad"}>{a.ok ? "" : "Refused: "}{a.message}</div>
            </div>
            <div style={{ flex: 2, minWidth: 160 }} className="pp-roster-slot-meta">{a.admin}, {when(a.at)}</div>
          </div>
        )) : <p className="pp-sub">Nothing yet.</p>}
      </div>
    </>
  );
}

/* ---------------------------------------------------------- stat correction -- */

/* Scott, 2026-12-01: once commissioners stop typing stats, a wrong number is put right
 * here. The week being played only - rosters locked, not yet finalized - which is the
 * window the server allows (adminStatLine). A correction stays put through the
 * three-hourly pull; Give Back To Feed undoes that. The league's activity log shows
 * every correction, with the points before and after. */
const CORRECTABLE = ["schemes-processed", "stats"];
const blankLine = () => Object.fromEntries(STAT_CATEGORIES.map((c) => [c.field, ""]));
const show = (n) => roundPoints(n).toFixed(1);

function lineWords(line, position) {
  if (!line) return "nothing yet";
  if (position === "Coach") return line.result || "nothing yet";
  const bits = STAT_CATEGORIES.filter((c) => line[c.field] !== "" && line[c.field] != null)
    .map((c) => line[c.field] + " " + c.label);
  return bits.length ? bits.join(", ") : "nothing yet";
}

function StatCorrection({ data, store, leagueId, onDone }) {
  const state = data.view;
  const cur = state?.currentPeriod ?? null;
  const open = !!cur && CORRECTABLE.includes(cur.phase) && !!state.rosterLocked;
  const teams = state ? periodTeams(state) : [];
  const [teamId, setTeamId] = useState("");
  const [slot, setSlot] = useState("");
  const [draft, setDraft] = useState(blankLine());
  const [result, setResultLine] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const team = teams.find((t) => t.id === teamId) || null;
  const playerId = team?.roster?.starters?.[slot] ?? null;
  const player = playerId ? state.playerPool.find((p) => p.id === playerId) : null;
  const position = player?.position ?? null;
  const current = team && slot ? (state.statsEntry?.[team.id]?.[slot] ?? null) : null;
  const source = team && slot ? (data.statSources?.[team.id]?.[slot] ?? null) : null;
  const nowPts = player ? computeStarterPoints(state, current, position) : 0;
  const proposed = position === "Coach" ? { result: result || null } : draft;
  const newPts = player ? computeStarterPoints(state, proposed, position) : 0;

  const fill = (t, s) => {
    const line = t && s ? (state.statsEntry?.[t]?.[s] ?? null) : null;
    const d = blankLine();
    if (line) STAT_CATEGORIES.forEach((c) => { if (line[c.field] != null) d[c.field] = String(line[c.field]); });
    setDraft(d);
    setResultLine(line?.result || "");
  };
  const pick = (t, s) => { setTeamId(t); setSlot(s); setMsg(null); fill(t, s); };

  /* After a save or a give-back the league reloads; refill the boxes from what was saved. */
  useEffect(() => { if (teamId && slot) fill(teamId, slot); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!globalThis.confirm?.("Correct " + player.name + " for " + team.name + "?\n\n" + show(nowPts) + " -> " + show(newPts) + " points.\n\nThe three-hourly stats pull will leave this line alone, and the league's activity log will show the change.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminStatLine(leagueId, team.id, slot, { line: proposed });
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: r.text || "Corrected." } : { good: false, text: "Not saved: " + (r?.message || "unknown error") });
    onDone();
  };
  const giveBack = async () => {
    if (!globalThis.confirm?.("Hand " + player.name + "'s line back to the stats feed?\n\n" + (source?.feed ? "The feed's last numbers (" + lineWords(source.feed, position) + ") go in now, and its pulls keep it up to date." : "The feed has no numbers for him yet, so his line is cleared and scores 0 until a pull fills it in."))) return;
    setBusy(true); setMsg(null);
    const r = await store.adminStatLine(leagueId, team.id, slot, { revert: true });
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: r.text || "Handed back." } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Stat Correction</h3>
      <p className="pp-sub">
        Put a wrong number right for one starter in the week being played. It works once
        schemes have run and rosters are locked, and until the week is finalized. Your number
        stays put through the stats pull until you give it back to the feed. The league's
        activity log shows the change, with the points before and after.
      </p>
      {!open ? (
        <p className="pp-hint">Not now - {cur ? (cur.phase === "finalized" ? "this week is finalized" : cur.phase === "pre-deal" || cur.phase === "dealt" ? "rosters are not locked yet" : "rosters are not locked") : "there is no week"}.</p>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div className="pp-field" style={{ marginBottom: 0 }}>
              <label className="pp-label" htmlFor="fix-team">Team</label>
              <select id="fix-team" className="pp-select" value={teamId} onChange={(e) => pick(e.target.value, "")}>
                <option value="">Pick a team...</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            {team ? (
              <div className="pp-field" style={{ marginBottom: 0 }}>
                <label className="pp-label" htmlFor="fix-slot">Starter</label>
                <select id="fix-slot" className="pp-select" value={slot} onChange={(e) => pick(teamId, e.target.value)}>
                  <option value="">Pick a starter...</option>
                  {STARTER_SLOTS.map((s) => {
                    const p = state.playerPool.find((x) => x.id === team.roster?.starters?.[s]);
                    return <option key={s} value={s} disabled={!p}>{s}: {p ? p.name : "empty"}</option>;
                  })}
                </select>
              </div>
            ) : null}
          </div>
          {player ? (
            <div style={{ marginTop: 10 }}>
              <p className="pp-sub" style={{ margin: 0 }}>
                <strong>{player.name}</strong> ({position}, {player.team}) - now {lineWords(current, position)}, <strong>{show(nowPts)} pts</strong>.
                {" "}{source?.source === "manual" ? "Set by hand." : source?.source === "feed" ? "From the stats feed." : "No line saved yet."}
                {source?.source === "manual" && source.feed ? " The feed says " + lineWords(source.feed, position) + "." : ""}
              </p>
              {position === "Coach" ? (
                <div className="pp-field" style={{ marginTop: 8 }}>
                  <label className="pp-label" htmlFor="fix-result">Result</label>
                  <select id="fix-result" className="pp-select" value={result} onChange={(e) => setResultLine(e.target.value)}>
                    <option value="">None</option>
                    <option value="Win">Win</option>
                    <option value="Tie">Tie</option>
                    <option value="Loss">Loss</option>
                  </select>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                  {STAT_CATEGORIES.map((c) => (
                    <div key={c.field} className="pp-field" style={{ marginBottom: 0, width: 92 }}>
                      <label className="pp-label" htmlFor={"fix-" + c.field}>{c.label}</label>
                      <input id={"fix-" + c.field} className="pp-input" inputMode="numeric" value={draft[c.field]}
                        onChange={(e) => setDraft({ ...draft, [c.field]: e.target.value.replace(/[^0-9-]/g, "") })} />
                    </div>
                  ))}
                </div>
              )}
              <p className="pp-sub" style={{ marginTop: 8 }}>New total: <strong>{show(nowPts)} -&gt; {show(newPts)} pts</strong></p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button className="pp-btn pp-btn-gold" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save Correction"}</button>
                {source?.source === "manual" ? (
                  <button className="pp-btn" disabled={busy} onClick={giveBack}>Give Back To Feed</button>
                ) : null}
              </div>
            </div>
          ) : null}
          {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")} style={{ marginTop: 8 }}>{msg.text}</p> : null}
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------- NFL week and player pool -- */

/* Both off the commissioner's screen since 2026-12-11 (OQ-41, step #8c). */

/** Which NFL week this league's current week plays. A correction, never routine. */
/* The commissioner's Playoff Settings, for a site admin (OQ-41 step #10, 2026-12-11).
 * The same card, with one difference: the start week moves at any time here. A
 * commissioner's is fixed once the season begins (Scott's settings table, plan section 5),
 * and Tools is how a league that set it wrong gets fixed. */
function PlayoffSettingsTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const [msg, setMsg] = useState(null);
  if (!state || data.league?.mode === "lastdigit" || data.league?.mode === "table") return null;
  const save = async (settings) => {
    setMsg(null);
    const r = await store.adminSetPlayoffSettings(leagueId, settings);
    setMsg(r?.ok ? { good: true, text: "Playoff settings saved." } : { good: false, text: "Not saved: " + (r?.message || "unknown error") });
    onDone();
  };
  return (
    <div>
      <CommPlayoffsPanel key={JSON.stringify(state.playoffConfig || {})} state={state} onSave={save} anyTime />
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")} style={{ marginTop: -6 }}>{msg.text}</p> : null}
    </div>
  );
}

/* The commissioner's Standings Points, for a site admin (OQ-51, Scott 2026-12-20). A
 * commissioner's is fixed from the first deal; this changes it at any time, for fixing a
 * league. Weeks already scored keep what they were paid - only finalize writes them. */
function StandingsLadderTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const [msg, setMsg] = useState(null);
  if (!state || data.league?.mode === "lastdigit" || data.league?.mode === "table") return null;
  const save = async (kind, custom) => {
    setMsg(null);
    const r = await store.adminSetStandingsLadder(leagueId, kind, custom);
    setMsg(r?.ok ? { good: true, text: "Standings points saved." } : { good: false, text: "Not saved: " + (r?.message || "unknown error") });
    onDone();
    return r;
  };
  return (
    <div>
      <StandingsLadderPanel
        key={(state._meta?.standingsLadder || "") + JSON.stringify(state.standingsPointsOverride || null)}
        state={state} onSave={save} anyTime
      />
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")} style={{ marginTop: -6 }}>{msg.text}</p> : null}
    </div>
  );
}

function NflWeekTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const current = state?._meta?.nflWeek ?? null;
  const [draft, setDraft] = useState(current == null ? "" : String(current));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => { setDraft(current == null ? "" : String(current)); }, [current]);
  if (data.league?.mode === "lastdigit" || !state) return null;
  const trimmed = draft.trim();
  const parsed = trimmed === "" ? null : Number(trimmed);
  const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 1 && parsed <= 23);
  const changed = parsed !== current;
  const save = async () => {
    if (!globalThis.confirm?.("Set " + periodTitle(state) + " to " + (parsed == null ? "no NFL week" : "NFL week " + parsed) + "?\n\nThe stats pull and the kickoff locks read this, and every week after counts on from it.\n\nThe league's activity log will say an admin changed it.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminSetNflWeek(leagueId, parsed);
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: "Saved." } : { good: false, text: "Not saved: " + (r?.message || "unknown error") });
    onDone();
  };
  return (
    <div className="pp-card">
      <h3 className="pp-h3">NFL Week</h3>
      <p className="pp-sub">
        Commissioners cannot change this. {current == null
          ? <><strong>Not set</strong> - the stats pull has no week to read and nothing locks on the clock. Set it before dealing this league's first week.</>
          : <>{periodTitle(state)} plays <strong>NFL week {current}</strong>. Every week after counts on from it by itself, so this is only for a league that is out of step.</>}
      </p>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div className="pp-field" style={{ marginBottom: 0 }}>
          <label className="pp-label" htmlFor="admin-nfl-week">NFL week (1-23, blank to unset)</label>
          <input id="admin-nfl-week" className="pp-input" inputMode="numeric" style={{ width: 120 }} value={draft} disabled={busy} onChange={(e) => { setDraft(e.target.value); setMsg(null); }} />
        </div>
        <button className="pp-btn pp-btn-gold" disabled={!valid || !changed || busy} onClick={save}>{busy ? "Saving..." : "Save NFL Week"}</button>
      </div>
      {!valid ? <p className="pp-hint pp-hint-bad">An NFL week is a whole number from 1 to 23.</p> : null}
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")}>{msg.text}</p> : null}
    </div>
  );
}

/** The league's player pool: add, status, rename, restore, delete. Each position folds; a search finds anyone. */
function PlayerPoolTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const [msg, setMsg] = useState(null);
  if (data.league?.mode === "lastdigit" || !state) return null;
  const change = async (c, done) => {
    setMsg(null);
    const r = await store.adminPoolPlayer(leagueId, c);
    setMsg(r?.ok ? { good: true, text: done } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };
  const nameOf = (id) => state.playerPool.find((p) => p.id === id)?.name ?? "That player";
  const inPool = state.playerPool.filter((p) => !p.retired).length;
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Player Pool</h3>
      <p className="pp-sub">
        Commissioners cannot change this. The clock refreshes the pool from the depth charts
        before every deal (Refresh Pool above does it now). Here you can add a player, mark
        one OUT, IR or BYE, correct a name, put back a retired player or delete one.
        A player you add is not in the stats feed, so his numbers need a Stat Correction.
        {" "}{inPool} players in the pool.
      </p>
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")} style={{ marginTop: 8 }}>{msg.text}</p> : null}
      {(
        <div style={{ marginTop: 10 }}>
          <PlayerPoolEditor
            state={state}
            onAddPlayer={(name, position, team) => change({ action: "add", name, position, team }, name + " added.")}
            onSetStatus={(playerId, status) => change({ action: "status", playerId, status }, nameOf(playerId) + " is " + status + ".")}
            onRenamePlayer={(playerId, name, team) => change({ action: "rename", playerId, name, team }, "Saved.")}
            onRestorePlayer={(playerId) => change({ action: "restore", playerId }, nameOf(playerId) + " is back in the pool.")}
            onDeletePlayer={(playerId) => change({ action: "delete", playerId }, nameOf(playerId) + " deleted.")}
          />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------- manage a roster -- */

/* One team's lineup and scheme, as a site admin (OQ-41 step #9, Scott 2026-12-11: "i
 * still think admin needs this tool as well"). The same My Team screen the manager and
 * the commissioner's Manage Rosters draw; each press goes to adminManageRoster, under
 * every check the manager's own move makes. Closed until a team is picked. */
function ManageRosterTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const [teamId, setTeamId] = useState("");
  const [msg, setMsg] = useState(null);
  if (data.league?.mode === "lastdigit" || !state) return null;
  const teams = periodTeams(state);
  const team = state.teams.find((t) => t.id === teamId) || null;
  const send = async (change, done) => {
    setMsg(null);
    const r = await store.adminManageRoster(leagueId, { teamId, ...change });
    setMsg(r?.ok ? { good: true, text: done } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };
  const dealt = state.currentPeriod?.phase && state.currentPeriod.phase !== "pre-deal" && state.currentPeriod.phase !== "finalized";
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Manage a Roster</h3>
      <p className="pp-sub">
        Set any team's lineup or scheme for this week, for a manager who can't get in. Every
        lock and rule the manager's own screen has still applies. The activity log says "a
        Week to Week admin" changed it; a scheme's line never says what it is.
        A commissioner can do the same for his league, also in the open.
      </p>
      {!dealt ? <p className="pp-hint">Not now - there is no dealt week to change.</p> : (
        <div className="pp-field" style={{ marginBottom: 0 }}>
          <label className="pp-label" htmlFor="admin-roster-team">Team</label>
          <select id="admin-roster-team" className="pp-select" value={teamId} onChange={(e) => { setTeamId(e.target.value); setMsg(null); }}>
            <option value="">Pick a team...</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
      )}
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")} style={{ marginTop: 8 }}>{msg.text}</p> : null}
      {dealt && team ? (
        <div style={{ marginTop: 10 }}>
          <MyTeamTab
            state={state}
            team={team}
            onSwap={(slot, benchIndex) => send({ kind: "swap", slot, benchIndex }, "Lineup changed.")}
            onMoveStarter={(fromSlot, toSlot, benchIndex) => send({ kind: "move", fromSlot, toSlot, benchIndex: benchIndex ?? null }, "Lineup changed.")}
            onSubmitScheme={(_teamId, scheme) => send({ kind: "scheme", scheme }, "Scheme submitted.")}
            onGoTo={() => {}}
          />
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------ locks and live numbers -- */

/* Off the commissioner's Enter Stats tab since 2026-12-11 (OQ-41, step #8b; Scott: "stats
 * are auto, kyle and I if we need to adjust a stat have the power in our admin tools, the
 * commissioners do not"). Neither lock is pressed in an ordinary week: processing schemes
 * locks the rosters, and each player locks at his own kickoff. They are here to fix one
 * league. */
const ROSTER_LOCK_PHASES = ["dealt", "schemes-processed", "stats"];
const PLAYER_LOCK_PHASES = ["schemes-processed", "stats"];

function LocksTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const cur = state?.currentPeriod ?? null;
  const teams = state ? periodTeams(state) : [];
  const [teamId, setTeamId] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (data.league?.mode === "lastdigit" || !state) return null;

  const rostersLocked = !!state.rosterLocked;
  const canRosters = !!cur && ROSTER_LOCK_PHASES.includes(cur.phase);
  const canPlayers = !!cur && PLAYER_LOCK_PHASES.includes(cur.phase);
  const team = teams.find((t) => t.id === teamId) || null;
  const onRoster = team?.roster
    ? [...STARTER_SLOTS.map((s) => [s, team.roster.starters?.[s]]), ...(team.roster.bench || []).map((id, i) => ["Bench " + (i + 1), id])]
        .filter(([, id]) => !!id)
        .map(([where, id]) => ({ where, player: state.playerPool.find((p) => p.id === id) }))
        .filter((x) => !!x.player)
    : [];
  const player = onRoster.find((x) => x.player.id === playerId)?.player ?? null;
  const byHand = !!(player && (state.lockedPlayerIds || {})[player.id]);
  const byKickoff = !!(player && !byHand && isPlayerLocked(state, player.id));

  const flipRosters = async () => {
    const next = !rostersLocked;
    const words = next
      ? "Lock the rosters for " + (cur ? periodTitle(state) : "this week") + "?\n\nScheme submission closes and stats can go in."
      : "Unlock the rosters for " + (cur ? periodTitle(state) : "this week") + "?\n\nStats stop going in - the pull and Stat Correction both wait - until they are locked again.";
    if (!globalThis.confirm?.(words + "\n\nThe league's activity log will say an admin did it.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminSetRosterLock(leagueId, next);
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: next ? "Rosters locked." : "Rosters unlocked." } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };
  const flipPlayer = async () => {
    const next = !byHand;
    if (!globalThis.confirm?.((next ? "Lock " : "Unlock ") + player.name + " on " + team.name + "?\n\n" + (next
      ? "He cannot be swapped in or out of the lineup, even before his game kicks off."
      : "He goes back to locking at his own kickoff.") + "\n\nThe league's activity log will say an admin did it.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminSetPlayerLock(leagueId, team.id, player.id, next);
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: player.name + (next ? " locked." : " unlocked.") } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };

  return (
    <div className="pp-card">
      <h3 className="pp-h3">Locks</h3>
      <p className="pp-sub">
        Commissioners cannot change these. Processing schemes locks the rosters by itself, and
        each player locks at his own kickoff, so in an ordinary week there is nothing to press.
      </p>
      <p className="pp-sub" style={{ marginTop: 8 }}>
        <strong>Rosters:</strong> {rostersLocked ? "locked" : "open"}{cur ? " for " + periodTitle(state) : ""}.
        {" "}{rostersLocked ? "Schemes are closed and stats can go in." : "Schemes are open; stats wait until they lock."}
      </p>
      {canRosters ? (
        <button className={"pp-btn " + (rostersLocked ? "" : "pp-btn-gold")} disabled={busy} onClick={flipRosters}>
          {rostersLocked ? "Unlock Rosters" : "Lock Rosters"}
        </button>
      ) : <p className="pp-hint">Not now - {cur ? "the week is '" + cur.phase + "'" : "there is no week"}.</p>}

      <p className="pp-sub" style={{ marginTop: 14 }}><strong>One player, by hand</strong></p>
      {!canPlayers ? (
        <p className="pp-hint">Not now - a player can be locked by hand once schemes have run, until the week is finalized.</p>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div className="pp-field" style={{ marginBottom: 0 }}>
              <label className="pp-label" htmlFor="lock-team">Team</label>
              <select id="lock-team" className="pp-select" value={teamId} onChange={(e) => { setTeamId(e.target.value); setPlayerId(""); setMsg(null); }}>
                <option value="">Pick a team...</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            {team ? (
              <div className="pp-field" style={{ marginBottom: 0 }}>
                <label className="pp-label" htmlFor="lock-player">Player</label>
                <select id="lock-player" className="pp-select" value={playerId} onChange={(e) => { setPlayerId(e.target.value); setMsg(null); }}>
                  <option value="">Pick a player...</option>
                  {onRoster.map(({ where, player: p }) => (
                    <option key={p.id} value={p.id}>{where}: {p.name}{(state.lockedPlayerIds || {})[p.id] ? " (locked by hand)" : ""}</option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
          {player ? (
            <div style={{ marginTop: 8 }}>
              <p className="pp-sub" style={{ margin: 0 }}>
                <strong>{player.name}</strong> is {byHand ? "locked by hand" : byKickoff ? "locked - his game has kicked off" : "not locked"}.
              </p>
              {byKickoff ? null : (
                <button className="pp-btn" style={{ marginTop: 6 }} disabled={busy} onClick={flipPlayer}>
                  {byHand ? "Unlock " + player.name : "Lock " + player.name}
                </button>
              )}
            </div>
          ) : null}
        </>
      )}
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")} style={{ marginTop: 8 }}>{msg.text}</p> : null}
    </div>
  );
}

/* Scott, 2026-12-17: a league whose commissioner has disappeared without naming a
 * co-commissioner. Pick a manager; they become a commissioner and keep their team. They can
 * then hand the old commissioner's team to somebody new, which takes the old one out. */
function MakeCommissionerTool({ data, store, leagueId, onDone }) {
  const [teamId, setTeamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const members = data.members || [];
  const commissioners = members.filter((m) => m.role === "commissioner");
  const managers = members.filter((m) => m.role === "manager" && m.teamId);
  const make = async () => {
    const m = managers.find((x) => x.teamId === teamId);
    if (!m || !globalThis.confirm?.("Make " + m.team + "'s manager (" + m.email + ") a commissioner of this league?\n\nThey keep their team. The league's activity log will say an admin did it.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminSetCommissioner(leagueId, teamId);
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: m.team + "'s manager is now a commissioner." } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    if (r?.ok) setTeamId("");
    onDone();
  };
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Make Commissioner</h3>
      <p className="pp-sub" style={{ marginBottom: 8 }}>
        For a league whose commissioner has disappeared. Commissioner now:{" "}
        {commissioners.length ? commissioners.map((c) => c.email + (c.team ? " (" + c.team + ")" : "")).join(", ") : "nobody"}.
        The new one keeps their team, and can then hand the old commissioner&apos;s team to someone new.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select className="pp-select" style={{ flex: 1, minWidth: 180 }} value={teamId} disabled={busy} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Pick a manager...</option>
          {managers.map((m) => <option key={m.teamId} value={m.teamId}>{m.team + " - " + m.email}</option>)}
        </select>
        <button className="pp-btn pp-btn-sm" disabled={busy || !teamId} onClick={make}>Make Commissioner</button>
      </div>
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")}>{msg.text}</p> : null}
    </div>
  );
}

/* OQ-42's live, unofficial in-game numbers, per league. Display only: they show on the
 * Scoreboard, My Team and Rosters marked LIVE and never count - the stats pull is what
 * scores the week, and it replaces them as official numbers land. */
function LiveNumbersTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (data.league?.mode === "lastdigit" || !state) return null;
  const on = !!state._meta?.liveStats;
  const flip = async (next) => {
    if (!globalThis.confirm?.((next ? "Show" : "Stop showing") + " live in-game numbers in this league?\n\nThey are display only - nothing scores from them.\n\nThe league's activity log will say an admin changed it.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminSetLiveStats(leagueId, next);
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: next ? "Live numbers on." : "Live numbers off." } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Live Numbers</h3>
      <label className="pp-field" style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: busy ? "wait" : "pointer" }}>
        <input type="checkbox" checked={on} disabled={busy} style={{ marginTop: 4 }} onChange={(e) => flip(e.target.checked)} />
        <span>
          <strong>Show live numbers during games (unofficial)</strong>
          <span className="pp-sub" style={{ display: "block" }}>
            Commissioners cannot change this. Marked LIVE on the Scoreboard, My Team and Rosters.
            Nothing scores from them - the stats pull every 3 hours is what counts.
          </span>
        </span>
      </label>
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")}>{msg.text}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------- lineup lock -- */

/* Scott, 2026-12-10 (OQ-41): every league runs on the clock and no commissioner can
 * turn it off. He and Kyle keep the three switches here, to stop one league that has
 * gone wrong or to put an older league onto the clock. Each saves the moment it is
 * ticked, after a confirm. */
function ClockTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const auto = data.league?.auto || {};
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (data.league?.mode === "lastdigit") return null;
  const schemesAt = state ? standardSchemeDeadlineWords(state) : "Thursday 3am";
  const advanceAt = state ? advanceDeadlineWords(state) : "Tuesday 6am";
  const flip = async (key, next, label) => {
    const words = next
      ? "Turn ON for this league: " + label + "."
      : "Turn OFF for this league: " + label + ".\n\nNothing will do it until somebody presses the button for it here.";
    if (!globalThis.confirm?.(words + "\n\nThe league's activity log will say an admin changed it.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminSetClock(leagueId, { [key]: next });
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: "Clock changed." } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };
  const row = (key, label, body) => (
    <label className="pp-field" style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: busy ? "wait" : "pointer" }}>
      <input type="checkbox" checked={!!auto[key]} disabled={busy} style={{ marginTop: 4 }} onChange={(e) => flip(key, e.target.checked, label)} />
      <span>
        <strong>{label}</strong>
        <span className="pp-sub" style={{ display: "block" }}>{body}</span>
      </span>
    </label>
  );
  const allOn = auto.processSchemes && auto.advanceWeek && auto.pullStats;
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Clock</h3>
      <p className="pp-sub">
        Commissioners cannot change these. {allOn
          ? "This league runs on its own."
          : <strong>Not all on - anything unticked waits for somebody to press its button.</strong>}
      </p>
      {row("processSchemes", "Process schemes at " + schemesAt, "Wednesday 3am in a week with a Wednesday game.")}
      {row("advanceWeek", "Finalize and deal at " + advanceAt, "Waits until every game of the week is final.")}
      {row("pullStats", "Pull stats every 3 hours", "Never overwrites a number corrected by hand.")}
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")}>{msg.text}</p> : null}
    </div>
  );
}

/* Scott, 2026-12-10: every league locks each player at his own kickoff and no
 * commissioner can change it - but he and Kyle keep the switch here, to fix a specific
 * league. Saves the moment a choice is picked, after a confirm. */
function LineupLockTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const mode = state ? lineupLockMode(state) : LINEUP_LOCK.GAMETIME;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (data.league?.mode === "lastdigit") return null;
  /* The kickoff times the lock fires on. Read at every deal and every 3 hours by the clock; re-read here only when a game
   * has moved since (moved off the commissioner's screen 2026-12-10). */
  const kickoffs = state ? kickoffsFor(state) : {};
  const teamsKnown = Object.keys(kickoffs).length;
  const first = firstKickoff(kickoffs);
  const nflWeek = state?._meta?.nflWeek ?? null;
  const readAt = state?._meta?.kickoffsReadAt ?? null;
  const expect = state?._meta?.versions?.period != null ? { period: state._meta.versions.period } : null;
  const reread = async () => {
    setBusy(true); setMsg(null);
    const r = await store.adminStep(leagueId, "refreshKickoffs", { expect });
    setBusy(false);
    setMsg(r?.ok
      ? { good: true, text: "Read " + (r.report?.teams ?? 0) + " teams for NFL week " + (r.report?.nflWeek ?? "?") + "." }
      : { good: false, text: "Not read: " + (r?.message || "unknown error") });
    onDone();
  };
  const choose = async (next) => {
    if (next === mode) return;
    const words = next === LINEUP_LOCK.WEEKLY
      ? "Every lineup in this league will lock at the week's first kickoff - straight away if that game has already started."
      : "Each player in this league will lock at his own kickoff again.";
    if (!globalThis.confirm?.("Change this league's lineup lock?\n\n" + words + "\n\nThe league's activity log will say an admin changed it.")) return;
    setBusy(true); setMsg(null);
    const r = await store.adminSetLineupLock(leagueId, next);
    setBusy(false);
    setMsg(r?.ok ? { good: true, text: "Lineup lock changed." } : { good: false, text: "Not changed: " + (r?.message || "unknown error") });
    onDone();
  };
  const choice = (value, title, body) => (
    <label className="pp-field" style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: busy ? "wait" : "pointer" }}>
      <input type="radio" name="admin-lineup-lock" checked={mode === value} disabled={busy} onChange={() => choose(value)} style={{ marginTop: 4 }} />
      <span>
        <strong>{title}</strong>{value === LINEUP_LOCK.GAMETIME ? " (every league's default)" : ""}
        <span className="pp-sub" style={{ display: "block" }}>{body}</span>
      </span>
    </label>
  );
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Lineup Lock</h3>
      <p className="pp-sub">
        Commissioners cannot change this. Every league locks each player at his own kickoff
        unless you switch it here.
      </p>
      {choice(LINEUP_LOCK.GAMETIME, "Each player at his own kickoff", "A manager can keep changing his lineup all Sunday, but only with players whose games have not started.")}
      {choice(LINEUP_LOCK.WEEKLY, "Everyone at the week's first kickoff", "Whatever a manager has in his lineup when the first game of the week starts is what plays.")}
      <p className="pp-sub" style={{ marginTop: 10 }}>
        <strong>Kickoff times:</strong>{" "}
        {teamsKnown === 0
          ? "none read for this week" + (nflWeek == null ? " (no NFL week set)" : "") + " - nothing locks on the clock."
          : teamsKnown + " teams for NFL week " + nflWeek + "." + (first ? " First kickoff " + formatKickoff(first) + "." : "") + (readAt ? " Read " + when(readAt) + "." : "")}
        {" "}Read at the deal and every 3 hours after; press this only if a moved game looks stuck.
      </p>
      <button className="pp-btn" disabled={busy} onClick={reread}>{busy ? "Reading..." : "Refresh Kickoff Times"}</button>
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")}>{msg.text}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------ injury report -- */

/* The NFL injury report (OQ-29). Read for every league every hour by itself; this is the
 * "now" button, off the commissioner's screen since 2026-12-10 (Scott). Display only -
 * it changes nothing about the deal or the game. */
function InjuryTool({ data, store, leagueId, onDone }) {
  const state = data.view;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (data.league?.mode === "lastdigit" || !state) return null;
  const all = state._meta?.injuries || {};
  const nflWeek = state._meta?.nflWeek ?? null;
  let listed = 0;
  for (const weeks of Object.values(all)) if (weeks && nflWeek != null && weeks[nflWeek]) listed += 1;
  const reread = async () => {
    setBusy(true); setMsg(null);
    const r = await store.adminRefreshInjuries(leagueId);
    setBusy(false);
    setMsg(r?.ok
      ? { good: true, text: "Read " + (r.report?.matched ?? 0) + " players" + (r.report?.changed ? ", " + r.report.changed + " with something new." : ", nothing new.") }
      : { good: false, text: "Not read: " + (r?.message || "unknown error") });
    onDone();
  };
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Injury Report</h3>
      <p className="pp-sub">
        {nflWeek == null
          ? "This week has no NFL week set, so there is no report to read."
          : listed + " of this league's players " + (listed === 1 ? "is" : "are") + " on the NFL week " + nflWeek + " report."}
        {" "}Read automatically every hour; press this only if it looks stuck.
      </p>
      <button className="pp-btn" disabled={busy || nflWeek == null} onClick={reread}>{busy ? "Reading..." : "Refresh Injury Report"}</button>
      {msg ? <p className={"pp-hint " + (msg.good ? "pp-hint-good" : "pp-hint-bad")}>{msg.text}</p> : null}
    </div>
  );
}

/* A pool refresh or stats pull says what it did. Short, because the details are in the
 * league's own activity log. */
function reportWords(report) {
  if (!report) return "";
  const bits = [];
  if (report.filled != null) bits.push((Array.isArray(report.filled) ? report.filled.length : report.filled) + " stat boxes filled");
  if (Array.isArray(report.added) && report.added.length) bits.push(report.added.length + " players added");
  if (report.retired) bits.push(report.retired + " retired");
  return bits.length ? " " + bits.join(", ") + "." : "";
}
