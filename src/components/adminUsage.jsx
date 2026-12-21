/* The admin console's Usage tab (2026-12-19): who uses the app, when in the week, and how
 * the league chat is used. Read-only. The numbers are built by server/usage.js, which
 * explains the windows; site admins are left out of all of them.
 */

import { useEffect, useState } from "react";
import { ErrorBanner } from "./atoms.jsx";
import { GAME_LABEL } from "../admin/console.js";
import { SCREEN_KEYS, SCREEN_LABELS } from "../storage/screenTime.js";
import { STAT_PART_LABELS } from "../storage/statClicks.js";

/* What each window is called on screen. Thursday/Wednesday follows the week's deadline. */
export const WINDOW_LABELS = {
  schemes: "Deal to deadline",
  lineup: "Deadline to kickoff",
  games: "Game days",
  between: "Between weeks",
};
const WINDOW_SHORT = { schemes: "Deal > deadline", lineup: "Deadline > kickoff", games: "Game days", between: "Between" };
const WINDOWS = ["schemes", "lineup", "games", "between"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const fmtMin = (m) => {
  if (!m) return "-";
  if (m < 60) return Math.round(m) + "m";
  const h = Math.floor(m / 60);
  return h + "h " + String(Math.round(m - h * 60)).padStart(2, "0") + "m";
};
const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "-");
const ago = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "-");

function Tile({ label, value, sub }) {
  return (
    <div className="pp-stat-tile" style={{ textAlign: "left", padding: "12px 14px" }}>
      <span>{label}</span>
      <strong style={{ fontSize: 28, margin: "2px 0" }}>{value}</strong>
      {sub ? <span>{sub}</span> : null}
    </div>
  );
}

/* A plain bar, for the chat-by-window and by-day rows. */
function Bar({ value, max }) {
  const w = max ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div style={{ background: "var(--surface-2, rgba(127,127,127,.15))", borderRadius: 4, height: 10, width: "100%" }}>
      <div style={{ background: "var(--accent, #3a7)", borderRadius: 4, height: 10, width: w + "%" }} />
    </div>
  );
}

/** One row per person, everything the table shows and a little more. */
export function usageCsv(people) {
  const head = ["Name", "Email", "Leagues", "Days used", "Total minutes",
    ...WINDOWS.map((w) => "My Team - " + WINDOW_LABELS[w]),
    ...WINDOWS.map((w) => "Whole app - " + WINDOW_LABELS[w]),
    "Chat minutes", "Messages", "Trash talk"];
  const q = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const rows = people.map((p) => [p.name ?? "", p.email ?? "", p.leagues, p.daysUsed, p.totalMinutes,
    ...WINDOWS.map((w) => p.myTeam[w]), ...WINDOWS.map((w) => p.app[w]), p.chatMinutes, p.posts, p.moves]);
  return [head, ...rows].map((r) => r.map(q).join(",")).join("\n");
}

export function UsagePanel({ store, onOpen }) {
  const [days, setDays] = useState(7);
  const [n, setN] = useState(0);
  const [st, setSt] = useState({ data: null, error: null, loading: true });
  useEffect(() => {
    let cancelled = false;
    setSt((s) => ({ ...s, loading: true }));
    Promise.resolve(store.adminUsage(days)).then((r) => {
      if (cancelled) return;
      if (r?.ok) setSt({ data: r, error: null, loading: false });
      else setSt({ data: null, error: r?.message || "That did not load.", loading: false });
    }).catch((e) => { if (!cancelled) setSt({ data: null, error: e?.message || "That did not load.", loading: false }); });
    return () => { cancelled = true; };
  }, [store, days, n]);
  const { data, error, loading } = st;

  const download = () => {
    const blob = new Blob([usageCsv(data.people)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "pigskin-usage-" + days + "d.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <>
      {error ? <ErrorBanner message={{ headline: error }} /> : null}
      <div className="pp-card">
        <h3 className="pp-h3">Usage</h3>
        <p className="pp-sub">
          How people spend their time in the app, split by where each league's week was at that moment:{" "}
          <strong>deal to scheme deadline</strong>, <strong>deadline to the first kickoff</strong> (setting a lineup),
          and <strong>game days</strong> (first kickoff until the week is scored). Time counts only while a screen
          is in front of someone who has touched it in the last 3 minutes. Site admins are left out.
        </p>
        <div className="pp-settings-row">
          {[7, 28, 90].map((d) => (
            <button key={d} className={"pp-btn pp-btn-sm" + (days === d ? " pp-btn-gold" : " pp-btn-ghost")} onClick={() => setDays(d)}>
              Last {d} days
            </button>
          ))}
          <button className="pp-btn pp-btn-sm" disabled={loading} onClick={() => setN((x) => x + 1)}>{loading ? "..." : "Refresh"}</button>
        </div>
      </div>

      {data ? (
        <>
          {!data.screenTimeReady ? (
            <div className="pp-card pp-card-tight">
              <p className="pp-sub" style={{ margin: 0 }}>
                Screen time is not being recorded here yet - its database table needs adding (Kyle's <code>npm run db:push</code>).
                Chat below is complete.
              </p>
            </div>
          ) : !data.screenTime.recorded ? (
            <div className="pp-card pp-card-tight">
              <p className="pp-sub" style={{ margin: 0 }}>No screen time recorded in this range yet. It starts counting from the day this went live.</p>
            </div>
          ) : null}

          <h3 className="pp-h3" style={{ margin: "14px 0 6px" }}>Time in the app</h3>
          <div className="pp-stat-tiles" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
            <Tile label="People in the app" value={data.screenTime.people} sub={"of " + data.peopleInLeagues + " in a league"} />
            <Tile label="Time in all" value={fmtMin(data.screenTime.minutes)}
              sub={data.screenTime.people ? fmtMin(data.screenTime.minutes / data.screenTime.people) + " each, on average" : null} />
            <Tile label="Not seen" value={data.neverSeen} sub="in a league, no time or posts in range" />
          </div>

          <div className="pp-card pp-card-tight">
            <div className="pp-table-scroll">
              <table className="pp-table pp-table-wide">
                <thead>
                  <tr><th>Screen</th>{WINDOWS.map((w) => <th key={w} style={{ textAlign: "right" }}>{WINDOW_SHORT[w]}</th>)}<th style={{ textAlign: "right" }}>Total</th></tr>
                </thead>
                <tbody>
                  {SCREEN_KEYS.map((k) => {
                    const row = data.screenTime.byScreen[k] ?? {};
                    const total = WINDOWS.reduce((a, w) => a + (row[w] ?? 0), 0);
                    return (
                      <tr key={k}>
                        <td style={{ fontWeight: k === "myteam" ? 700 : 400 }}>{SCREEN_LABELS[k]}</td>
                        {WINDOWS.map((w) => <td key={w} style={{ textAlign: "right", whiteSpace: "nowrap" }}>{fmtMin(row[w])}</td>)}
                        <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtMin(total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pp-card pp-card-tight">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h3 className="pp-h3" style={{ margin: 0 }}>By person ({data.people.length})</h3>
              <button className="pp-btn pp-btn-sm" disabled={!data.people.length} onClick={download}>Download</button>
            </div>
            <p className="pp-sub">
              My Team in the scheme window and before kickoff, then the whole app on game days. The download has every window for both.
            </p>
            {data.people.length ? (
              <div className="pp-table-scroll">
                <table className="pp-table pp-table-wide">
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th style={{ textAlign: "right" }}>My Team: deal &gt; deadline</th>
                      <th style={{ textAlign: "right" }}>My Team: deadline &gt; kickoff</th>
                      <th style={{ textAlign: "right" }}>App: game days</th>
                      <th style={{ textAlign: "right" }}>Chat</th>
                      <th style={{ textAlign: "right" }}>Posts</th>
                      <th style={{ textAlign: "right" }}>Total</th>
                      <th style={{ textAlign: "right" }}>Days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.people.map((p) => (
                      <tr key={p.userId}>
                        <td>
                          <strong style={p.name ? null : { color: "var(--text-dim)" }}>{p.name || "(no name)"}</strong>
                          <div className="pp-sub" style={{ fontSize: 11 }}>{p.email || ""}</div>
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{fmtMin(p.myTeam.schemes)}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{fmtMin(p.myTeam.lineup)}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{fmtMin(p.app.games)}</td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{fmtMin(p.chatMinutes)}</td>
                        <td style={{ textAlign: "right" }}>{p.posts || "-"}</td>
                        <td style={{ textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{fmtMin(p.totalMinutes)}</td>
                        <td style={{ textAlign: "right" }}>{p.daysUsed || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="pp-sub">Nobody in this range.</p>}
          </div>

          <ChatSection chat={data.chat} onOpen={onOpen} />
          <AdvancedStatsSection adv={data.advancedStats} />
        </>
      ) : loading ? <p className="pp-sub">Loading...</p> : null}
    </>
  );
}

/* League -> Advanced Stats (Scott, 2026-12-21): how many people looked at each part, and
 * how many clicks. Nothing about who - he asked for totals only. */
function AdvancedStatsSection({ adv }) {
  if (!adv) {
    return (
      <>
        <h3 className="pp-h3" style={{ margin: "14px 0 6px" }}>Advanced Stats</h3>
        <div className="pp-card pp-card-tight">
          <p className="pp-sub" style={{ margin: 0 }}>
            Not counting yet - its database table needs adding (Kyle's <code>npm run db:push</code>).
          </p>
        </div>
      </>
    );
  }
  const opened = adv.parts.find((p) => p.part === "open") || { clicks: 0, people: 0 };
  const parts = adv.parts.filter((p) => p.part !== "open").sort((a, b) => b.clicks - a.clicks || b.people - a.people);
  const max = Math.max(0, ...parts.map((p) => p.clicks));
  return (
    <>
      <h3 className="pp-h3" style={{ margin: "14px 0 6px" }}>Advanced Stats</h3>
      <div className="pp-stat-tiles" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
        <Tile label="People who opened it" value={opened.people} sub={opened.clicks + " time" + (opened.clicks === 1 ? "" : "s") + " in all"} />
        <Tile label="Clicks inside it" value={adv.clicks - opened.clicks} sub={"by " + adv.people + " " + (adv.people === 1 ? "person" : "people")} />
      </div>
      <div className="pp-card pp-card-tight">
        <strong className="pp-sub">What gets looked at - most clicked first</strong>
        <div className="pp-table-scroll">
          <table className="pp-table">
            <thead><tr><th>Part</th><th></th><th style={{ textAlign: "right" }}>Clicks</th><th style={{ textAlign: "right" }}>People</th></tr></thead>
            <tbody>
              {parts.map((p) => (
                <tr key={p.part}>
                  <td>{STAT_PART_LABELS[p.part]}</td>
                  <td style={{ width: "40%" }}>{p.clicks ? <Bar value={p.clicks} max={max} /> : null}</td>
                  <td style={{ textAlign: "right" }}>{p.clicks || "-"}</td>
                  <td style={{ textAlign: "right" }}>{p.people || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="pp-sub" style={{ margin: "8px 0 0" }}>
          A click is each time a part is shown, including the part Advanced Stats opens on. Site admins are left out.
        </p>
      </div>
    </>
  );
}

function ChatSection({ chat, onOpen }) {
  const maxWindow = Math.max(...WINDOWS.map((w) => chat.byWindow[w] ?? 0));
  const maxDay = Math.max(...chat.byWeekday);
  const unused = chat.byMove.filter((m) => !m.uses && !m.revenge);
  return (
    <>
      <h3 className="pp-h3" style={{ margin: "14px 0 6px" }}>Chat</h3>
      <div className="pp-stat-tiles" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
        <Tile label="Messages" value={chat.messages} sub={chat.text + " typed - " + chat.moves + " trash talk"} />
        <Tile label="People posting" value={chat.posters}
          sub={pct(chat.posters, chat.membersOfChatLeagues) + " of members in leagues that chat"} />
        <Tile label="Read, never posted" value={chat.readOnly} sub={chat.readers + " opened Chat in all"} />
        <Tile label="Leagues chatting" value={chat.leaguesWithChat} sub={"of " + chat.leaguesInAll + " leagues"} />
      </div>

      <div className="pp-card pp-card-tight">
        <p className="pp-sub" style={{ margin: "0 0 8px" }}>
          {chat.replies} repl{chat.replies === 1 ? "y" : "ies"} ({pct(chat.replies, chat.messages)}) - {chat.aboutPlayers} on a player's sheet -
          trash talk at one team {chat.atOneTeam}, at @Everyone {chat.atEveryone} - revenge moves {chat.revenge} -
          daily limit of trash talk reached {chat.dailyLimitHits} time{chat.dailyLimitHits === 1 ? "" : "s"} -
          reported {chat.reports}, deleted {chat.removed}.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
          <div>
            <strong className="pp-sub">When in the week</strong>
            {WINDOWS.map((w) => (
              <div key={w} style={{ display: "grid", gridTemplateColumns: "150px 1fr 36px", gap: 6, alignItems: "center", fontSize: 13 }}>
                <span>{WINDOW_LABELS[w]}</span><Bar value={chat.byWindow[w]} max={maxWindow} /><span style={{ textAlign: "right" }}>{chat.byWindow[w]}</span>
              </div>
            ))}
          </div>
          <div>
            <strong className="pp-sub">Day of the week</strong>
            {[2, 3, 4, 5, 6, 0, 1].map((d) => (
              <div key={d} style={{ display: "grid", gridTemplateColumns: "40px 1fr 36px", gap: 6, alignItems: "center", fontSize: 13 }}>
                <span>{WEEKDAYS[d]}</span><Bar value={chat.byWeekday[d]} max={maxDay} /><span style={{ textAlign: "right" }}>{chat.byWeekday[d]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="pp-card pp-card-tight">
        <h3 className="pp-h3" style={{ marginTop: 0 }}>Trash talk moves</h3>
        {unused.length ? (
          <p className="pp-sub">Never used in this range: {unused.map((m) => m.head).join(", ")}.</p>
        ) : null}
        <div className="pp-table-scroll">
          <table className="pp-table">
            <thead><tr><th>Move</th><th style={{ textAlign: "right" }}>Used</th><th style={{ textAlign: "right" }}>By</th></tr></thead>
            <tbody>
              {chat.byMove.map((m) => (
                <tr key={m.id}>
                  <td>{m.head}{m.revenge ? <span className="pp-tag" style={{ marginLeft: 6 }}>Revenge</span> : null}</td>
                  <td style={{ textAlign: "right" }}>{m.uses || "-"}</td>
                  <td style={{ textAlign: "right" }}>{m.senders || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="pp-card pp-card-tight">
        <h3 className="pp-h3" style={{ marginTop: 0 }}>Leagues</h3>
        {chat.leagues.length ? (
          <div className="pp-table-scroll">
            <table className="pp-table pp-table-wide">
              <thead>
                <tr><th>League</th><th style={{ textAlign: "right" }}>Posting</th><th style={{ textAlign: "right" }}>Messages</th><th style={{ textAlign: "right" }}>Trash talk</th><th style={{ textAlign: "right" }}>Last</th></tr>
              </thead>
              <tbody>
                {chat.leagues.map((l) => (
                  <tr key={l.leagueId}>
                    <td>
                      <button type="button" className="pp-linkbtn" onClick={() => onOpen(l.leagueId)}>{l.name}</button>
                      {l.mode ? <span className="pp-tag" style={{ marginLeft: 6 }}>{GAME_LABEL[l.mode] ?? l.mode}</span> : null}
                    </td>
                    <td style={{ textAlign: "right" }}>{l.posters} of {l.members}</td>
                    <td style={{ textAlign: "right" }}>{l.messages}</td>
                    <td style={{ textAlign: "right" }}>{l.moves}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{ago(l.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="pp-sub">No chat in this range.</p>}
      </div>
    </>
  );
}
