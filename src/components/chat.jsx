/* League chat - the screens. OQ-49, Scott 2026-12-17.
 *
 * A normal group chat (Scott: "is it like a normal chat, then if you want to talk trash you
 * click a button?" - yes): the feed, a text bar and a green Send button at the bottom, and
 * a yellow flag to their left that opens the Talk Trash drawer over the chat.
 *
 *   - Game moments (a deal, a steal, a player passing 20) sit in the feed as their own
 *     cards, worked out from the league in src/chat/moments.js - never stored.
 *   - Trash talk aimed at you waits in an "AIMED AT YOU" box at the top of this tab, with
 *     Return fire (free) on each and Decline all. NO POP-UP when the app opens - only the
 *     red count on the Chat tab (Scott: guys spamming each other would never stop it).
 *   - Hold a message for Report / Mute / (commissioner) Delete. Mutes, declines and what
 *     you have reported are remembered on this device only.
 *   - Tap a player's name on a roster to open his sheet: his season week by week (who he
 *     played, his line, who had him, his points), the games he has left, and
 *     what the league is saying about him - player chatter, inside this league only.
 *
 * NOTHING IN THE GAME READS ANY OF THIS.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CP } from "../engine/constants.js";
import { getPlayer } from "../engine/state.js";
import { CHAT_MAX, cleanChatText } from "../chat/filter.js";
import { PLAYBOOK, REVENGE, TRASH_PER_DAY, moveText, pointsText } from "../chat/moves.js";
import { chatMoments, playerSeason, revengeOptions } from "../chat/moments.js";
import { formatKickoffDay } from "../engine/lineupLock.js";
import { statLineText } from "./atoms.jsx";

const ARROW = CP(0x2192);
const TIMES = CP(0xd7);
const DOT = CP(0xb7);

/* ------------------------------ this device ------------------------------ */

function readList(key) {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function writeList(key, list) {
  try { globalThis.localStorage?.setItem(key, JSON.stringify(list.slice(-500))); } catch { /* private mode */ }
}
const keys = (leagueId) => ({
  read: "pp-chat-read-" + leagueId,
  muted: "pp-chat-muted-" + leagueId,
  declined: "pp-chat-declined-" + leagueId,
  hidden: "pp-chat-hidden-" + leagueId,
});
function readStamp(leagueId) {
  try { return globalThis.localStorage?.getItem(keys(leagueId).read) || ""; } catch { return ""; }
}
function writeStamp(leagueId, at) {
  try { globalThis.localStorage?.setItem(keys(leagueId).read, at); } catch { /* private mode */ }
}

function useDeviceList(leagueId, which) {
  const key = keys(leagueId || "none")[which];
  const [list, setList] = useState(() => readList(key));
  useEffect(() => { setList(readList(key)); }, [key]);
  const add = useCallback((ids) => {
    setList((prev) => {
      const next = [...new Set(prev.concat(ids))];
      writeList(key, next);
      return next;
    });
  }, [key]);
  const remove = useCallback((id) => {
    setList((prev) => {
      const next = prev.filter((x) => x !== id);
      writeList(key, next);
      return next;
    });
  }, [key]);
  return [list, add, remove];
}

/* --------------------------------- data ---------------------------------- */

/**
 * The league chat's feed, kept fresh by Realtime. Used once, by App, so the Chat tab and
 * its red count share one copy and one channel.
 */
export function useChat(store, leagueId, enabled) {
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState(null);
  /* A first read can lose a race with the sign-in on a fresh page, so a failure is tried
   * twice more before the tab says it did not load. A failure with a feed already on
   * screen keeps the feed - the next message or poll puts it right. */
  const reload = useCallback(async () => {
    if (!store?.chatFeed) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await store.chatFeed();
      if (r?.ok) { setFeed(r); setError(null); return; }
      if (attempt < 2) await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
      else setError(r?.message || "Chat did not load.");
    }
  }, [store]);
  useEffect(() => {
    setFeed(null);
    if (!enabled || !store?.chatFeed || !leagueId) return undefined;
    reload();
    const off = store.subscribeChat ? store.subscribeChat(reload) : () => {};
    /* Realtime can drop quietly on a phone that slept; a slow poll covers it. Every
     * three minutes, not one: each poll is a server call for every open screen. */
    const t = setInterval(reload, 3 * 60 * 1000);
    return () => { off(); clearInterval(t); };
  }, [store, leagueId, enabled, reload]);
  return { feed, error, reload, setFeed };
}

/** How many messages from other people arrived since you last had the Chat tab open. */
export function chatUnreadCount(feed, leagueId) {
  if (!feed || !feed.items) return 0;
  const since = readStamp(leagueId);
  const muted = new Set(readList(keys(leagueId).muted));
  return feed.items.filter((m) =>
    m.authorId !== feed.me?.userId && !m.removed && !muted.has(m.authorId) && (!since || m.at > since)).length;
}

/* ------------------------------- pieces ---------------------------------- */

const teamName = (state, id) => {
  if (id === "all") return "@Everyone";
  const t = (state.teams || []).find((x) => x.id === id);
  return t ? t.name : "a team that left";
};

function when(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return time;
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) + " " + time;
}

/* The yellow flag - drawn, not an emoji, so it is the same yellow everywhere. */
function FlagIcon({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 3v18" stroke="#3a3000" strokeWidth="2" strokeLinecap="round" />
      <path d="M6 4h11l-2.5 4L17 12H6z" fill="#f5c400" stroke="#3a3000" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

function MomentCard({ state, m }) {
  const player = m.playerId ? getPlayer(state, m.playerId) : null;
  const chatter = usePlayerChatter();
  const pName = player ? player.name : "a player";
  const pl = player && chatter
    ? <button type="button" className="pp-chat-link" onClick={() => chatter.open(player.id)}>{pName}</button>
    : <strong>{pName}</strong>;
  let head, body, sub = null;
  if (m.kind === "deal") {
    head = "ROSTERS DEALT";
    body = <>{m.week} is out. Twelve new faces each.</>;
  } else if (m.kind === "steal") {
    head = "STEAL";
    body = <><strong>{teamName(state, m.teamId)}</strong> stole {pl} from <strong>{teamName(state, m.fromTeamId)}</strong>.</>;
  } else {
    head = "BIG DAY";
    body = <>{pl} just passed 20 for <strong>{teamName(state, m.teamId)}</strong> - {pointsText(m.points)} points.</>;
    if (m.stolenFrom) sub = <>Stolen from {teamName(state, m.stolenFrom)} this week. They are not taking questions.</>;
    else if (m.bench) sub = <>From the bench. Somebody check the lineup.</>;
  }
  return (
    <div className={"pp-chat-moment pp-chat-moment-" + m.kind}>
      <div className="pp-chat-moment-head"><span>{head}</span><span className="pp-chat-when">{when(m.at)}</span></div>
      <div className="pp-chat-moment-body">{body}</div>
      {sub ? <div className="pp-chat-moment-sub">{sub}</div> : null}
    </div>
  );
}

/* Long press (or right-click) a message for its menu. */
function useHold(onHold) {
  const timer = useRef(null);
  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  return {
    onPointerDown: () => { clear(); timer.current = setTimeout(() => { timer.current = null; onHold(); }, 500); },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e) => { e.preventDefault(); clear(); onHold(); },
  };
}

function Bubble({ state, m, mine, ownerOf, onHold }) {
  const hold = useHold(() => onHold(m));
  const who = m.teamId ? teamName(state, m.teamId) : (m.authorName || "Commish");
  const person = m.teamId ? (ownerOf(m.teamId) || m.authorName) : null;
  if (m.removed) {
    return (
      <div className={"pp-chat-row" + (mine ? " mine" : "")}>
        <div className="pp-chat-removed">Message removed{m.removedBy === "commissioner" ? " by the commish" : ""}</div>
      </div>
    );
  }
  if (m.kind === "move") {
    const t = moveText(m.moveId, m.extra);
    if (!t) return null;
    return (
      <div className={"pp-chat-row" + (mine ? " mine" : "")} {...hold}>
        <div className={"pp-chat-move" + (t.revenge ? " revenge" : "")}>
          <div className="pp-chat-move-head"><FlagIcon size={16} /> {t.head}{m.count > 1 ? <span className="pp-chat-x"> {TIMES}{m.count}</span> : null}</div>
          <div className="pp-chat-move-who">{who} {ARROW} {teamName(state, m.target)}{m.replyTo ? " " + DOT + " return fire" : ""}</div>
          <div className="pp-chat-move-line">{t.line}</div>
          <div className="pp-chat-when">{when(m.at)}</div>
        </div>
      </div>
    );
  }
  return (
    <div className={"pp-chat-row" + (mine ? " mine" : "")} {...hold}>
      <div className="pp-chat-bubble">
        {!mine ? <div className="pp-chat-who">{who}{person ? <span className="pp-chat-person"> {DOT} {person}</span> : null}</div> : null}
        <div className="pp-chat-text">{m.body}</div>
        <div className="pp-chat-when">{when(m.at)}</div>
      </div>
    </div>
  );
}

function MessageMenu({ m, me, who, onClose, onReport, onMute, onDelete }) {
  const mine = m.authorId === me?.userId;
  return (
    <div className="pp-chat-sheet-back" onClick={onClose}>
      <div className="pp-chat-menu" onClick={(e) => e.stopPropagation()}>
        {!mine ? <button type="button" className="pp-chat-menu-btn" onClick={() => onReport(m)}>Report to the site admins</button> : null}
        {!mine && m.authorId ? <button type="button" className="pp-chat-menu-btn" onClick={() => onMute(m)}>Mute {m.authorName || who || "this person"}</button> : null}
        {me?.commissioner ? <button type="button" className="pp-chat-menu-btn danger" onClick={() => onDelete(m)}>Delete</button> : null}
        <button type="button" className="pp-chat-menu-btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

/* --------------------------- the trash drawer ---------------------------- */

function TrashDrawer({ state, feed, myTeamId, preset, onSend, onClose }) {
  const [target, setTarget] = useState(preset?.target ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const replyTo = preset?.replyTo ?? null;
  const left = feed?.trashLeft ?? 0;
  const spent = new Set(feed?.usedRevenge || []);
  const revenge = replyTo ? [] : revengeOptions(state, myTeamId).filter((o) => !spent.has(o.stealKey));
  const others = (state.teams || []).filter((t) => t.id !== myTeamId);

  const fire = async (message) => {
    setBusy(true);
    setErr(null);
    const r = await onSend(message);
    setBusy(false);
    if (r?.ok) onClose();
    else setErr(r?.message || "Not sent.");
  };

  return (
    <div className="pp-chat-sheet-back" onClick={onClose}>
      <div className="pp-chat-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Talk Trash">
        <div className="pp-chat-drawer-head">
          <span><FlagIcon /> {replyTo ? "RETURN FIRE" : "TALK TRASH"}</span>
          <button type="button" className="pp-chat-close" onClick={onClose} aria-label="Close">{TIMES}</button>
        </div>
        {replyTo ? (
          <div className="pp-chat-drawer-note">Back at <strong>{teamName(state, target)}</strong>. Free - doesn't count against your {TRASH_PER_DAY}.</div>
        ) : (
          <>
            {revenge.map((o) => (
              <div key={o.stealKey} className="pp-chat-revenge">
                <div className="pp-chat-revenge-head">REVENGE UNLOCKED {DOT} free</div>
                <div className="pp-chat-drawer-note">{teamName(state, o.thiefId)} stole {o.player} from you. He scored {pointsText(o.points)}.</div>
                <div className="pp-chat-moves">
                  {REVENGE.map((mv) => (
                    <button key={mv.id} type="button" className="pp-chat-movebtn revenge" disabled={busy}
                      onClick={() => fire({ kind: "move", moveId: mv.id, target: o.thiefId, stealKey: o.stealKey })}>
                      <span className="pp-chat-movebtn-head">{mv.head}</span>
                      <span className="pp-chat-movebtn-line">{mv.line(o.player, pointsText(o.points), o.day)}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <div className="pp-chat-drawer-label">WHO <span className="pp-chat-left">{left} of {TRASH_PER_DAY} left today</span></div>
            <div className="pp-chat-who-row">
              <button type="button" className={"pp-chat-chip" + (target === "all" ? " on" : "")} onClick={() => setTarget("all")}>@Everyone</button>
              {others.map((t) => (
                <button key={t.id} type="button" className={"pp-chat-chip" + (target === t.id ? " on" : "")} onClick={() => setTarget(t.id)}>{t.name}</button>
              ))}
            </div>
          </>
        )}
        {err ? <div className="pp-chat-error">{err}</div> : null}
        <div className="pp-chat-moves">
          {PLAYBOOK.map((mv) => (
            <button key={mv.id} type="button" className="pp-chat-movebtn" disabled={busy || !target || (!replyTo && left <= 0)}
              onClick={() => fire({ kind: "move", moveId: mv.id, target, ...(replyTo ? { replyTo } : {}) })}>
              <span className="pp-chat-movebtn-head">{mv.head}</span>
              <span className="pp-chat-movebtn-line">{mv.line}</span>
            </button>
          ))}
        </div>
        {!replyTo && !target ? <div className="pp-chat-drawer-note">Pick who it's for first.</div> : null}
        {!replyTo && left <= 0 ? <div className="pp-chat-drawer-note">That's your {TRASH_PER_DAY} for today. More tomorrow.</div> : null}
      </div>
    </div>
  );
}

/* ------------------------------ the composer ----------------------------- */

function Composer({ onSend, onFlag, placeholder = "Message the league" }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const send = async () => {
    const checked = cleanChatText(text);
    if (checked.error) { setErr(checked.error); return; }
    setBusy(true);
    const r = await onSend(checked.body);
    setBusy(false);
    if (r?.ok) { setText(""); setErr(null); } else setErr(r?.message || "Not sent.");
  };
  return (
    <div className="pp-chat-composer-wrap">
      {err ? <div className="pp-chat-error">{err}</div> : null}
      <div className="pp-chat-composer">
        {onFlag ? (
          <button type="button" className="pp-chat-flag" onClick={onFlag} aria-label="Talk trash"><FlagIcon size={22} /></button>
        ) : null}
        <input
          className="pp-input pp-chat-input"
          value={text}
          maxLength={CHAT_MAX}
          placeholder={placeholder}
          onChange={(e) => { setText(e.target.value); if (err) setErr(null); }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!busy) send(); } }}
        />
        <button type="button" className="pp-chat-send" disabled={busy || !text.trim()} onClick={send}>Send</button>
      </div>
    </div>
  );
}

/* -------------------------------- the tab -------------------------------- */

/* Fold repeats: the same person firing the same move at the same target, back to back. */
function foldRepeats(items) {
  const out = [];
  for (const m of items) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === "move" && m.kind === "move" && !m.removed && !prev.removed &&
        prev.authorId === m.authorId && prev.moveId === m.moveId && prev.target === m.target && !m.replyTo && !prev.replyTo) {
      out[out.length - 1] = { ...prev, count: (prev.count || 1) + 1, at: m.at, ids: (prev.ids || [prev.id]).concat(m.id) };
    } else out.push({ ...m });
  }
  return out;
}

export function ChatTab({ state, store, leagueId, chat, myTeamId, ownerOf = () => null }) {
  const { feed, error, reload } = chat;
  const [drawer, setDrawer] = useState(null);
  const [menu, setMenu] = useState(null);
  const [notice, setNotice] = useState(null);
  const [muted, mute] = useDeviceList(leagueId, "muted");
  const [declined, decline] = useDeviceList(leagueId, "declined");
  const [hidden, hide] = useDeviceList(leagueId, "hidden");
  const bottom = useRef(null);
  const me = feed?.me;

  /* Seen: everything up to the newest message, while this tab is open. */
  const newest = feed?.items?.length ? feed.items[feed.items.length - 1].at : null;
  useEffect(() => { if (newest) writeStamp(leagueId, newest); }, [newest, leagueId]);

  const moments = useMemo(() => {
    const all = chatMoments(state);
    /* A BIG DAY by a player stolen that week gets the second line. */
    const stolen = new Map(all.filter((x) => x.kind === "steal").map((x) => [x.week + "|" + x.playerId, x.fromTeamId]));
    return all.map((x) => (x.kind === "big" && stolen.get(x.week + "|" + x.playerId) && x.teamId !== stolen.get(x.week + "|" + x.playerId)
      ? { ...x, stolenFrom: stolen.get(x.week + "|" + x.playerId) } : x));
  }, [state]);

  const mutedSet = new Set(muted);
  const hiddenSet = new Set(hidden);
  const items = (feed?.items || []).filter((m) => !mutedSet.has(m.authorId) && !hiddenSet.has(m.id));
  const firstAt = feed?.items?.length ? feed.items[0].at : null;
  /* Moments older than the oldest message shown would pile up above the conversation; the
   * feed carries the newest 200 messages, so moments start where they do. */
  const shownMoments = moments.filter((x) => !firstAt || (feed.items.length < 200) || x.at >= firstAt);
  const timeline = foldRepeats(
    items.map((m) => ({ ...m, _t: "msg" })).concat(shownMoments.map((x) => ({ ...x, _t: "moment" })))
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  );

  /* Aimed at you: moves at your team or @Everyone, by someone else, not answered, not declined. */
  const returned = new Set(feed?.returned || []);
  const declinedSet = new Set(declined);
  /* Folded first, so one Return fire answers a whole "x3" line rather than one of the three. */
  const aimed = foldRepeats(items.filter((m) => m.kind === "move" && !m.removed && m.authorId !== me?.userId &&
    (m.target === "all" || (myTeamId && m.target === myTeamId)) && !declinedSet.has(m.id)))
    .filter((g) => !(g.ids || [g.id]).some((id) => returned.has(id)));

  const lastCount = useRef(0);
  useEffect(() => {
    if (timeline.length > lastCount.current) bottom.current?.scrollIntoView({ block: "end" });
    lastCount.current = timeline.length;
  }, [timeline.length]);

  const send = async (message) => {
    const r = await store.sendChat(message);
    if (r?.ok) reload();
    return r;
  };

  if (!feed && error) return <div className="pp-card pp-chat-empty">Chat did not load. <button className="pp-btn pp-btn-sm" onClick={reload}>Try again</button></div>;

  return (
    <div className="pp-chat">
      {aimed.length ? (
        <div className="pp-chat-aimed">
          <div className="pp-chat-aimed-head">
            <span>AIMED AT YOU {DOT} {aimed.length} NEW</span>
            <button type="button" className="pp-chat-link" onClick={() => decline(aimed.flatMap((m) => m.ids || [m.id]))}>Decline all</button>
          </div>
          {aimed.map((m) => {
            const t = moveText(m.moveId, m.extra);
            const from = m.teamId ? teamName(state, m.teamId) : (m.authorName || "Commish");
            return (
              <div key={m.id} className="pp-chat-aimed-row">
                <div className="pp-chat-aimed-text">
                  <strong>{t ? t.head : ""}</strong>{m.count > 1 ? <span className="pp-chat-x"> {TIMES}{m.count}</span> : null}
                  <span className="pp-chat-aimed-from"> from {from}{m.target === "all" ? " (@Everyone)" : ""}</span>
                </div>
                {m.teamId && m.teamId !== myTeamId ? (
                  <button type="button" className="pp-btn pp-btn-sm pp-btn-gold"
                    onClick={() => setDrawer({ target: m.teamId, replyTo: (m.ids || [m.id]).slice(-1)[0] })}>Return fire</button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {notice ? <div className="pp-chat-notice" onClick={() => setNotice(null)}>{notice}</div> : null}

      <div className="pp-chat-feed">
        {!feed ? <div className="pp-chat-empty">Loading the chat...</div> : null}
        {feed && !timeline.length ? <div className="pp-chat-empty">Nobody has said anything yet. Go first.</div> : null}
        {timeline.map((x) => (x._t === "moment"
          ? <MomentCard key={x.id} state={state} m={x} />
          : <Bubble key={x.id} state={state} m={x} mine={x.authorId === me?.userId} ownerOf={ownerOf} onHold={setMenu} />))}
      </div>

      <Composer onSend={(body) => send({ kind: "text", body })} onFlag={() => setDrawer({})} />
      {/* After the text bar, not the last message: the bar is pinned to the bottom of the
        * screen, so scrolling the last message to the bottom put it underneath. */}
      <div ref={bottom} />

      {drawer ? (
        <TrashDrawer state={state} feed={feed} myTeamId={myTeamId} preset={drawer} onSend={send} onClose={() => setDrawer(null)} />
      ) : null}
      {menu ? (
        <MessageMenu
          m={menu} me={me} who={menu.teamId ? teamName(state, menu.teamId) : null} onClose={() => setMenu(null)}
          onReport={async (m) => {
            setMenu(null);
            const r = await store.reportChatMessage(m.id);
            if (r?.ok) { hide([m.id]); setNotice("Reported. The site admins will take a look. It's hidden for you."); }
            else setNotice(r?.message || "Could not report that.");
          }}
          onMute={(m) => { setMenu(null); mute([m.authorId]); setNotice("Muted on this device. Their messages are hidden for you."); }}
          onDelete={async (m) => {
            setMenu(null);
            const r = await store.removeChatMessage(m.id);
            if (r?.ok) reload(); else setNotice(r?.message || "Could not delete that.");
          }}
        />
      ) : null}
    </div>
  );
}

/* ---------------------------- player chatter ----------------------------- */

const PlayerChatterContext = createContext(null);
export const usePlayerChatter = () => useContext(PlayerChatterContext);

/**
 * Wrap a league's screens so a tap on a player's name opens his sheet. Outside a league
 * (or with no store) there is no provider and names stay plain text.
 */
export function PlayerChatterProvider({ state, store, myTeamId, themeClass = "", children }) {
  const [playerId, setPlayerId] = useState(null);
  const value = useMemo(() => ({ open: setPlayerId }), []);
  /* The season's NFL schedule, read once the first time a sheet opens and kept while the
   * league is open. Null until then; an empty list if it could not be read. */
  const [games, setGames] = useState(null);
  useEffect(() => {
    if (!playerId || games || !store?.nflSchedule) return;
    let live = true;
    store.nflSchedule().then((r) => { if (live) setGames(r?.ok ? r.games || [] : []); }, () => { if (live) setGames([]); });
    return () => { live = false; };
  }, [playerId, games, store]);
  return (
    <PlayerChatterContext.Provider value={store?.chatFeed ? value : null}>
      {children}
      {/* Drawn outside the league's screens, so it wears their colours itself: without the
        * pp-root and scheme classes it fell back to the old felt (Scott, 2026-12-20). */}
      {playerId ? (
        <div className={"pp-root pp-sheet-host" + themeClass}>
          <PlayerSheet state={state} store={store} playerId={playerId} games={games} myTeamId={myTeamId} onClose={() => setPlayerId(null)} />
        </div>
      ) : null}
    </PlayerChatterContext.Provider>
  );
}

/* Who had him that week, as one line: "Dan's Team (BN)" - or "Free agent" for a week the
 * league played with him on nobody's roster, and nothing for a week it did not play. */
function holderText(state, row) {
  if (row.holders.length) {
    return row.holders.map((h) => teamName(state, h.teamId) + (h.bench ? " (BN)" : "") + (h.stolenFrom ? " (STOLEN)" : "")).join(", ");
  }
  return row.inLeague ? "Free agent" : "";
}

function SeasonRow({ state, player, row, upcoming }) {
  const opp = row.bye ? "BYE" : row.opp ? (row.home ? "vs " : "@ ") + row.opp : "";
  const holder = holderText(state, row);
  let middle;
  let sub;
  if (upcoming) {
    middle = row.bye ? "" : row.underway ? "Playing now" : formatKickoffDay(row.kickoff);
    sub = holder && holder !== "Free agent" ? holder : "";
  } else {
    middle = row.result || "";
    const stats = row.line ? statLineText(state, player, row.line) : row.bye ? "" : row.result ? "Did not play" : "";
    sub = [stats, holder].filter(Boolean).join(" " + DOT + " ");
  }
  return (
    <div className={"pp-ps-row" + (row.bye ? " pp-ps-bye" : "")}>
      <div className="pp-ps-top">
        <span className="pp-ps-wk">Wk {row.week}</span>
        <span className="pp-ps-opp">{opp}</span>
        <span className="pp-ps-mid">{middle}</span>
        <span className="pp-ps-pts">{upcoming || row.points == null ? "" : pointsText(row.points)}</span>
      </div>
      {sub ? <div className="pp-ps-sub">{sub}</div> : null}
    </div>
  );
}

function PlayerSheet({ state, store, playerId, games, onClose }) {
  const player = getPlayer(state, playerId);
  const [feed, setFeed] = useState(null);
  const load = useCallback(async () => {
    const r = await store.chatFeed(playerId);
    if (r?.ok) setFeed(r);
  }, [store, playerId]);
  useEffect(() => { load(); }, [load]);
  const season = useMemo(() => playerSeason(state, playerId, games || []), [state, playerId, games]);
  if (!player) return null;
  return (
    <div className="pp-chat-sheet-back" onClick={onClose}>
      <div className="pp-chat-drawer pp-chat-player" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={player.name}>
        <div className="pp-chat-drawer-head">
          <span>{player.name} <span className="pp-chat-person">{player.position} {DOT} {player.team}</span></span>
          <button type="button" className="pp-chat-close" onClick={onClose} aria-label="Close">{TIMES}</button>
        </div>
        <div className="pp-chat-drawer-label"><span>HIS SEASON</span><span>PTS</span></div>
        {games === null && !season.played.length ? <div className="pp-chat-empty">Loading...</div> : null}
        {season.played.length || season.unplaced.length ? (
          <div className="pp-ps-list">
            {season.played.map((row) => <SeasonRow key={row.week} state={state} player={player} row={row} />)}
            {season.unplaced.map((h, i) => (
              <div key={"u" + i} className="pp-ps-row">
                <div className="pp-ps-top">
                  <span className="pp-ps-wk">{h.week}</span>
                  <span className="pp-ps-opp" />
                  <span className="pp-ps-mid">{teamName(state, h.teamId)}{h.bench ? " (BN)" : ""}{h.stolenFrom ? " (STOLEN)" : ""}</span>
                  <span className="pp-ps-pts">{h.points == null ? "" : pointsText(h.points)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : games !== null ? <div className="pp-chat-drawer-note">No games played yet.</div> : null}
        {season.upcoming.length ? (
          <>
            <div className="pp-chat-drawer-label">STILL TO PLAY</div>
            <div className="pp-ps-list">
              {season.upcoming.map((row) => <SeasonRow key={row.week} state={state} player={player} row={row} upcoming />)}
            </div>
          </>
        ) : null}
        <div className="pp-chat-drawer-label">LEAGUE CHATTER</div>
        <div className="pp-chat-feed pp-chat-player-feed">
          {!feed ? <div className="pp-chat-empty">Loading...</div> : null}
          {feed && !feed.items.length ? <div className="pp-chat-empty">Nobody has said anything about him yet.</div> : null}
          {(feed?.items || []).map((m) => (
            <Bubble key={m.id} state={state} m={m} mine={m.authorId === feed.me?.userId} ownerOf={() => null} onHold={() => {}} />
          ))}
        </div>
        <Composer placeholder={"Say something about " + player.name.split(" ").slice(-1)[0]}
          onSend={async (body) => { const r = await store.sendChat({ kind: "text", body, playerId }); if (r?.ok) load(); return r; }} />
      </div>
    </div>
  );
}

/* --------------------------- the admins' tab ----------------------------- */

export function ChatReportsPanel({ store, onOpen, onCount }) {
  const [show, setShow] = useState("new");
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(async () => {
    const r = await store.adminChatReports(show);
    if (r?.ok) { setData(r); setErr(null); onCount?.(r.count ?? 0); } else setErr(r?.message || "Could not load reports.");
  }, [store, show, onCount]);
  useEffect(() => { load(); }, [load]);
  const act = async (id, remove) => {
    const r = await store.adminChatReportDone(id, remove);
    if (r?.ok) load(); else setErr(r?.message || "That did not work.");
  };
  return (
    <div className="pp-card">
      <div className="pp-chat-admin-head">
        <strong>Chat reports</strong>
        <div>
          {["new", "done", "all"].map((s) => (
            <button key={s} type="button" className={"pp-btn pp-btn-sm" + (show === s ? " pp-btn-gold" : " pp-btn-ghost")} onClick={() => setShow(s)}>{s === "new" ? "New" : s === "done" ? "Dealt with" : "All"}</button>
          ))}
        </div>
      </div>
      <p className="pp-chat-drawer-note">A member held a message and chose Report. Remove takes it down in the league ("Message removed", no name); Fine closes the report and leaves it.</p>
      {err ? <div className="pp-chat-error">{err}</div> : null}
      {data && !data.items.length ? <div className="pp-chat-empty">Nothing reported.</div> : null}
      {(data?.items || []).map((r) => (
        <div key={r.id} className="pp-chat-report">
          <div className="pp-chat-report-body">{r.body || "(no words kept)"}</div>
          <div className="pp-chat-person">
            By {[r.author, r.team].filter(Boolean).join(", ") || "someone"} {DOT} reported by {r.reporter || "someone"} {DOT} {when(r.createdAt)}
            {r.leagueName ? <> {DOT} <button type="button" className="pp-chat-link" onClick={() => onOpen?.(r.leagueId)}>{r.leagueName}</button></> : null}
            {r.removed ? <> {DOT} removed</> : null}
          </div>
          {!r.doneAt ? (
            <div className="pp-chat-report-actions">
              {!r.removed ? <button type="button" className="pp-btn pp-btn-sm" onClick={() => act(r.id, true)}>Remove</button> : null}
              <button type="button" className="pp-btn pp-btn-sm pp-btn-ghost" onClick={() => act(r.id, false)}>Fine</button>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
