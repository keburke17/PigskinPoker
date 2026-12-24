/* BEAT THE CHAMP (Scott, 2026-12-22) - the quick game on the homepage, for people who
 * turn up when no league is open. Built from the mock-up he and his friends played.
 *
 * The rules are src/champ/engine.js; this only draws a hand and passes taps to it. The
 * 700KB of real games is its own file, fetched when somebody presses PLAY, so the
 * homepage does not carry it.
 *
 * THE LEADERBOARD is the server's (server/champ.js). It deals each hand and scores it
 * from the taps, so no score is ever sent. When it cannot be reached - or the database
 * does not have the tables yet - the browser deals its own hand and the game is exactly
 * the same, just not for the board, and nothing on screen mentions one.
 *
 * Always Black & Green, like the homepage it opens from. Styles are `.btc-*` in
 * global.css.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { CP } from "../engine/constants.js";
import { lineupWords, untilReset } from "../champ/board.js";
import { USERNAME_MAX, USERNAME_MIN, checkUsername } from "../champ/username.js";
import { CrestLogo } from "./games.jsx";
import {
  POSITIONS, SLOTS, STARTERS, STEP,
  block, buildPool, canSwap, deal, finalWords, gameFromIds, isMonster, lockIn, longDate, redraw, redrawTo, statLine,
  steal, sum, swapLineup, teamName, totalLine,
} from "../champ/engine.js";
import {
  addResult, champRulesSeen, keepWaiting, markChampRulesSeen, readChampRecord, readWaitingHands, saveChampRecord, saveWaitingHands,
} from "../storage/champRecord.js";
import { SAMPLE_HAND } from "../champ/sampleHand.js";
import { Screen } from "./gamePreviewScreens.jsx";
import { previewVisitorId } from "../storage/previews.js";
import { dayOf } from "../storage/traffic.js";

const STEPS = ["Steal", "Redraw", "Block", "Lineup"];
/* The scoring reveal: a beat per slot, and a longer one before the last. */
const BEAT = 750;
const LAST_BEAT = 1300;
const END_BEAT = 600;
const pts = (n) => n.toFixed(1);

/** The homepage card's one line about you: null until you have played. The best is the
 * higher of this device's and the account's; the wins are this device's. */
export function champBestLine(record, accountBest = 0) {
  const best = Math.max(record.best, accountBest);
  if (!best) return null;
  return "Your best: " + pts(best) + "." + (record.played ? " Won " + record.won + " of " + record.played + "." : "");
}

/** The homepage card. `loadBoard` asks for today's leader; without an answer, no board.
 * `picture` draws the game's own first screen under it, for a visitor. */
export function ChampCard({ onPlay, onBoard = null, loadBoard = null, picture = false }) {
  const [record] = useState(readChampRecord);
  const [board, setBoard] = useState(null);
  useEffect(() => {
    if (!loadBoard) return undefined;
    let cancelled = false;
    Promise.resolve(loadBoard()).then((r) => { if (!cancelled && r?.ok) setBoard(r); });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const best = champBestLine(record, board?.best?.score);
  const leader = board?.today?.[0];
  return (
    <section className="pp-home-champ" aria-labelledby="home-champ">
      <div className="pp-home-kicker"><span className="pp-game-badge"><CrownIcon /></span>Quick game, just for fun</div>
      <h2 id="home-champ" className="pp-home-big">Beat the Champ</h2>
      <p className="pp-home-copy">Real players from real games since 1999, points hidden. Steal one, redraw one, block one, and outscore the Champ.</p>
      <button type="button" className="pp-play-btn pp-home-play" aria-label="Play Beat the Champ" onClick={onPlay}>PLAY</button>
      <p className="pp-home-fine">Free, about a minute, no sign-in.</p>
      {leader || best ? (
        <p className="pp-home-fine">
          {leader ? <>Today's best: <b>{leader.me ? "you" : leader.name}, {pts(leader.score)}</b>. </> : null}
          {board?.me && !leader?.me ? <>You are number {board.me.place} today, {pts(board.me.score)}. </> : null}
          {best}
        </p>
      ) : null}
      {board && onBoard ? (
        <button type="button" className="pp-pv-link pp-home-link" onClick={onBoard}>See the leaderboard <span aria-hidden="true">{CP(0x203a)}</span></button>
      ) : null}
      {picture ? <ChampScreen height={350} /> : null}
    </section>
  );
}

function CrownIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#0a0c0e" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M4 18L3 7l5 4 4-7 4 7 5-4-1 11z" />
      <path d="M4.5 21h15" />
    </svg>
  );
}

/**
 * The whole screen: fetches the games, then plays hands until you leave. The leaderboard
 * and the sign-in step are drawn over the hand, which is kept underneath.
 *
 * @param {object} p
 * @param {object} p.store      the storage adapter; its five champ calls are the server's half
 * @param {boolean} p.signedIn
 * @param {string} p.view       "board" for the leaderboard, from the address
 * @param {number} p.claimed    goes up when hands played signed out become yours
 * @param {Function} p.onSignIn (email, handId) => sends the link that posts that hand
 */
export function BeatTheChamp({ onHome, store = {}, signedIn = false, view = null, claimed = 0, onBoard = null, onPlay = null, onSignIn = null }) {
  const [pool, setPool] = useState(null);
  const [failed, setFailed] = useState(false);
  const [rules, setRules] = useState(() => !champRulesSeen());

  useEffect(() => {
    let cancelled = false;
    window.scrollTo(0, 0);
    import("../champ/games.js")
      .then((m) => { if (!cancelled) setPool({ pool: buildPool(m.default), version: m.default.version }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  /* Is there a leaderboard to talk about? One small question when the game opens. */
  const [boardUp, setBoardUp] = useState(false);
  const [accountBest, setAccountBest] = useState(0);
  useEffect(() => {
    if (!store.champBoard) return undefined;
    let cancelled = false;
    Promise.resolve(store.champBoard(1)).then((r) => {
      if (cancelled || !r?.ok) return;
      setBoardUp(true);
      setAccountBest(r.best?.score ?? 0);
    });
    return () => { cancelled = true; };
  }, [store, signedIn, claimed]);

  /* The hand somebody signed out wants to post. */
  const [posting, setPosting] = useState(null);
  const onBoardView = view === "board";
  const covered = onBoardView || !!posting;
  /* No hand is dealt to somebody only looking at the leaderboard: it would count as one
   * they opened and never finished. Once dealt, it is kept underneath. */
  const [started, setStarted] = useState(!covered);
  useEffect(() => { if (!covered) setStarted(true); }, [covered]);

  const closeRules = () => { markChampRulesSeen(); setRules(false); };

  return (
    <div className="btc">
      {onBoardView ? <Board key={claimed + ":" + signedIn} store={store} signedIn={signedIn} onHome={onHome} onPlay={onPlay} /> : null}
      {posting && !onBoardView ? <PostScore hand={posting} onSignIn={onSignIn} onHome={onHome} onClose={() => setPosting(null)} /> : null}
      {pool && started ? (
        <div hidden={covered}>
          <Table pool={pool.pool} version={pool.version} store={store} signedIn={signedIn} boardUp={boardUp} accountBest={accountBest}
            onHome={onHome} onRules={() => setRules(true)} onBoard={onBoard} onPost={setPosting} />
        </div>
      ) : covered ? null : (
        <main className="btc-main">
          <Header onHome={onHome} onRules={() => setRules(true)} record={null} />
          {failed ? (
            <div className="btc-wait" role="alert">
              <p>The game did not load. Check your connection and try again.</p>
              {/* A reload, not a retry: after a new version goes out, an old page asks for
                * a file that is no longer there, and only a fresh page finds the new one. */}
              <button type="button" className="btc-btn btc-go" onClick={() => window.location.reload()}>Try again</button>
            </div>
          ) : <p className="btc-wait" role="status">Dealing...</p>}
        </main>
      )}
      {rules && !covered ? <Rules onClose={closeRules} /> : null}
    </div>
  );
}

function Header({ onHome, onRules = null, record = null, title = "Beat the Champ" }) {
  return (
    <>
      <header className="btc-header">
        <button type="button" className="btc-home" onClick={onHome} aria-label="Back to the homepage"><CrestLogo size={42} /></button>
        <h1>{title}</h1>
        {onRules ? <button type="button" className="btc-link" onClick={onRules}>Rules</button> : null}
      </header>
      {record?.played ? (
        <p className="btc-rec">
          <span>Personal best <b>{pts(record.best)}</b></span>
          <span>Won {record.won} of {record.played}</span>
          <span>Streak {record.streak}</span>
        </p>
      ) : null}
    </>
  );
}

function Rules({ onClose }) {
  const ok = useRef(null);
  useEffect(() => {
    ok.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      /* One button in the box, so Tab has nowhere else to go. */
      if (e.key === "Tab") { e.preventDefault(); ok.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="btc-rules" role="dialog" aria-modal="true" aria-labelledby="btc-rules-title">
      <div className="btc-rules-box">
        <h1 id="btc-rules-title">Outscore the Champ</h1>
        <p>You each get 8 real players from real games. Points are hidden.</p>
        <ol>
          <li><b>Steal</b> one of theirs</li>
          <li><b>Redraw</b> one of yours</li>
          <li><b>Block</b> one, so they can't steal him</li>
          <li><b>Set</b> your five starters</li>
        </ol>
        <button type="button" ref={ok} className="btc-btn btc-go" onClick={onClose}>I understand</button>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- the leaderboard -- */

const boardDate = (day) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

function Rows({ rows, dated = false }) {
  return (
    <ol className="btc-board">
      {rows.map((r) => (
        <li key={r.place} className={r.me ? "me" : ""}>
          <i>{r.place}</i>
          <span>
            <b>{r.name}</b>{r.me ? " (you)" : ""}{r.sweep ? <em> Clean sweep</em> : null}
            <small>{lineupWords(r.lineup)}{dated && r.day ? <><br />{boardDate(r.day)}</> : null}</small>
          </span>
          <strong>{pts(r.score)}</strong>
        </li>
      ))}
    </ol>
  );
}

/* Pick a username, or change it (Scott, 2026-12-22): "Steve S." could be anybody. */
function UsernameForm({ store, waiting, current = "", onDone, onClose = null }) {
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    const ok = checkUsername(name);
    if (ok.error) { setError(ok.error); return; }
    setBusy(true);
    setError(null);
    const r = await store.setChampName(ok.name);
    setBusy(false);
    if (r?.ok) onDone();
    else setError(r?.reason === "network" ? "That did not go through. Try again." : r?.message || "Try another.");
  };
  return (
    <form className="btc-sign" onSubmit={save}>
      <h2>{current ? "Change your username" : "Pick a username to post " + pts(waiting)}</h2>
      <p>{current ? "Your scores move to the new one." : "It is how you show on the leaderboard, and yours alone."} Letters and numbers, {USERNAME_MIN} to {USERNAME_MAX} characters.</p>
      <label htmlFor="btc-username">Username</label>
      <input id="btc-username" type="text" autoComplete="off" autoCapitalize="off" spellCheck="false" maxLength={USERNAME_MAX} value={name}
        onChange={(e) => { setName(e.target.value); setError(null); }} />
      {error ? <p className="btc-bad" role="alert">{error}</p> : null}
      <button type="submit" className="btc-btn btc-go" disabled={!name.trim() || busy}>{busy ? "Saving..." : current ? "Save" : "Post my score"}</button>
      {onClose ? <button type="button" className="btc-btn" onClick={onClose}>Cancel</button> : null}
    </form>
  );
}

function Board({ store, signedIn, onHome, onPlay }) {
  const [board, setBoard] = useState(null);
  const [failed, setFailed] = useState(false);
  const [left, setLeft] = useState(() => untilReset());
  const [allTime, setAllTime] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    Promise.resolve(store.champBoard?.(100)).then((r) => { if (r?.ok) setBoard(r); else setFailed(true); });
  }, [store]);
  useEffect(() => {
    window.scrollTo(0, 0);
    load();
    /* The countdown moves by the minute, and reads the new day's board as it turns. */
    const t = setInterval(() => {
      setLeft(untilReset());
      setBoard((b) => { if (b && b.day !== dayOf(new Date().toISOString())) load(); return b; });
    }, 30 * 1000);
    return () => clearInterval(t);
  }, [load]);

  const { today = [], yesterday = [], allTime: ever = [], name = null, waiting = null } = board ?? {};
  const mine = allTime ? board?.ever : board?.me;
  const rows = allTime ? ever : today;
  return (
    <>
      <main className="btc-main">
        <Header onHome={onHome} title="Leaderboard" />
        {waiting != null ? <UsernameForm store={store} waiting={waiting} onDone={load} /> : null}
        {renaming ? <UsernameForm store={store} current={name} onDone={() => { setRenaming(false); load(); }} onClose={() => setRenaming(false)} /> : null}
        <div className="btc-tabs">
          <button type="button" aria-pressed={!allTime} onClick={() => setAllTime(false)}>Today</button>
          <button type="button" aria-pressed={allTime} onClick={() => setAllTime(true)}>All time</button>
        </div>
        <p className="btc-sub">{allTime
          ? "The ten best winning scores ever. A spot is yours until somebody beats it."
          : "Best winning roster today, top 100. Resets in " + left + ", at midnight Eastern."}</p>
        {!allTime && yesterday.length ? (
          <section className="btc-yesterday" aria-label="Yesterday's top three">
            <h2>Yesterday's top three</h2>
            <ol>
              {yesterday.map((r) => (
                <li key={r.place}><i>{r.place}</i><b>{r.name}{r.me ? " (you)" : ""}</b><strong>{pts(r.score)}</strong></li>
              ))}
            </ol>
          </section>
        ) : null}
        {mine ? <p className="btc-mine">You are number {mine.place} {allTime ? "all time" : "today"}, with {pts(mine.score)}.</p> : null}
        {failed ? (
          <div className="btc-wait" role="alert"><p>The leaderboard did not load.</p><button type="button" className="btc-btn" onClick={load}>Try again</button></div>
        ) : !board ? <p className="btc-wait" role="status">Loading...</p>
          : !rows.length ? <p className="btc-wait">{allTime ? "Nobody is on it yet." : "Nobody has beaten the Champ yet today."} Be the first.</p>
            : <Rows rows={rows} dated={allTime} />}
        {board && !mine && waiting == null ? <p className="btc-sub">Beat the Champ to get on it{signedIn ? "" : ", then sign in to post your score"}. Your best win counts.</p> : null}
        {name && !renaming ? <p className="btc-sub">You post as <b>{name}</b>. <button type="button" className="btc-link" onClick={() => { setRenaming(true); window.scrollTo(0, 0); }}>Change</button></p> : null}
      </main>
      <div className="btc-bar"><div>
        <button type="button" className="btc-btn" onClick={onHome}>Home</button>
        <button type="button" className="btc-btn btc-go" onClick={onPlay}>Play</button>
      </div></div>
    </>
  );
}

/* Signed out with a win: the same emailed link as everywhere, carrying the hand, so it
 * is posted even when the link opens in a different browser from the one they played in. */
function PostScore({ hand, onSignIn, onHome, onClose }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState("ask");
  const [error, setError] = useState(null);
  const send = async (e) => {
    e.preventDefault();
    setState("sending");
    setError(null);
    const r = await onSignIn(email, hand.id);
    if (r?.ok) setState("sent");
    else { setState("ask"); setError(r?.message || "Could not send that link. Try again."); }
  };
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <main className="btc-main">
      <Header onHome={onHome} title="Post your score" />
      <div className="btc-sign">
        <h2>{state === "sent" ? "Check your email" : "Sign in to post " + pts(hand.mine)}</h2>
        {state === "sent" ? (
          <p>We sent a link to <b>{email}</b>. Open it, pick a username, and your score goes on the leaderboard.</p>
        ) : (
          <form onSubmit={send}>
            <p>Type your email and tap the link we send. No password. New here? The same link makes your account. You pick a username next.</p>
            <label htmlFor="btc-email">Email</label>
            <input id="btc-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            {error ? <p className="btc-bad" role="alert">{error}</p> : null}
            <button type="submit" className="btc-btn btc-go" disabled={!email.trim() || state === "sending"}>{state === "sending" ? "Sending..." : "Email me a link"}</button>
          </form>
        )}
        <button type="button" className="btc-btn" onClick={onClose}>{state === "sent" ? "Back to the game" : "Not now"}</button>
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------------ the hand -- */

/* Where a tapped card sat when each move was made: all the server needs to score it. */
const NO_MOVES = { give: null, take: null, drop: null, block: null };

function Table({ pool, version, store, signedIn, boardUp, accountBest, onHome, onRules, onBoard, onPost }) {
  /* Null while a hand is being dealt. `handId` is the server's, null when we dealt it. */
  const [game, setGame] = useState(null);
  const [handId, setHandId] = useState(null);
  const [moves, setMoves] = useState(NO_MOVES);
  const [busy, setBusy] = useState(false);
  /* What became of the score: null | "sending" | "failed" | { win, me, name }. */
  const [sent, setSent] = useState(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const start = async (last, lastId) => {
    const recent = last?.recent ?? [];
    const r = store.dealChampHand ? await store.dealChampHand({ version, after: lastId, visitor: previewVisitorId() }) : null;
    if (!alive.current) return;
    const dealt = r?.ok ? gameFromIds(pool, { ...r.hand, recent }) : null;
    setHandId(dealt ? r.hand.id : null);
    setGame(dealt ?? deal(pool, { recent }));
    setMoves(NO_MOVES);
    setSent(null);
    setBusy(false);
  };
  useEffect(() => { start(null, null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /* `sel` is a tap on your own card, `want` a tap on the Champ's (the steal only). */
  const [sel, setSel] = useState(null);
  const [want, setWant] = useState(null);
  /* How many slots of the scoring have been shown; past the last one, it is over. */
  const [shown, setShown] = useState(0);
  const [record, setRecord] = useState(readChampRecord);
  const [newBest, setNewBest] = useState(false);

  const done = game?.step === STEP.DONE;
  const over = done && shown > SLOTS.length;

  useEffect(() => {
    if (!done || over) return undefined;
    const beat = shown === SLOTS.length - 1 ? LAST_BEAT : shown === SLOTS.length ? END_BEAT : BEAT;
    const t = setTimeout(() => setShown((n) => n + 1), beat);
    return () => clearTimeout(t);
  }, [done, over, shown]);

  /* The record on screen moves once the reveal is over, so it never gives the score away. */
  useEffect(() => { if (over) setRecord(readChampRecord()); }, [over]);

  const go = (next) => {
    if (next.error) return;
    setGame(next);
    setSel(null);
    setWant(null);
    window.scrollTo(0, 0);
  };
  /* The one redraw on a ranked hand is the server's to draw. If it does not answer, the
   * hand goes on here and stops being one for the board. */
  const doRedraw = async () => {
    if (!handId) { go(redraw(game, sel, pool)); return; }
    const drop = sel;
    setBusy(true);
    const r = await store.redrawChampCard({ handId, give: moves.give, take: moves.take, drop });
    if (!alive.current) return;
    setBusy(false);
    const next = r?.ok ? redrawTo(game, drop, pool.cards[r.drawn]) : redraw(game, drop, pool);
    if (r?.ok) setMoves({ ...moves, drop });
    else setHandId(null);
    go(next);
  };
  const send = async (id, played, result) => {
    setSent("sending");
    const r = await store.finishChampHand(id, played);
    if (r?.ok && !signedIn) saveWaitingHands(keepWaiting(readWaitingHands(), { id, mine: result.mine, win: result.win, day: dayOf(new Date().toISOString()) }));
    if (alive.current) setSent(r?.ok ? { win: r.win, me: r.me ?? null, name: r.name ?? null } : "failed");
  };
  const finish = () => {
    const next = lockIn(game);
    if (next.error) return;
    if (handId) send(handId, { ...moves, lineup: next.result.you.map((c) => c.id) }, next.result);
    /* Saved as the lineup locks, not after the reveal - leaving early is still a loss. */
    const before = readChampRecord();
    saveChampRecord(addResult(before, next.result));
    setNewBest(before.played > 0 && next.result.mine > Math.max(before.best, accountBest));
    setShown(0);
    go(next);
  };
  const again = () => {
    if (busy) return;
    setShown(0);
    setNewBest(false);
    setGame(null);
    window.scrollTo(0, 0);
    start(game, handId);
  };

  const tapMine = (i) => {
    if (game.step === STEP.LINEUP && sel != null && sel !== i && canSwap(game, sel, i)) {
      setGame(swapLineup(game, sel, i));
      setSel(null);
      return;
    }
    setSel(sel === i ? null : i);
    if (game.step === STEP.STEAL && want != null && game.champ[want].pos !== game.mine[i].pos) setWant(null);
  };
  const tapChamp = (j) => {
    setWant(want === j ? null : j);
    if (sel != null && game.mine[sel].pos !== game.champ[j].pos) setSel(null);
  };

  /* The higher of this device's best and the account's. */
  const shownRecord = { ...record, best: Math.max(record.best, accountBest) };
  if (!game) {
    return (
      <main className="btc-main">
        <Header onHome={onHome} onRules={onRules} record={shownRecord} />
        <p className="btc-wait" role="status">Dealing...</p>
      </main>
    );
  }

  const mine = sel == null ? null : game.mine[sel];
  const theirs = want == null ? null : game.champ[want];
  let say, body, buttons;

  if (game.step === STEP.STEAL) {
    say = mine && theirs ? ["Ready to trade?", "You get " + theirs.name + ". The Champ gets " + mine.name + "."]
      : theirs ? ["Now tap the " + theirs.pos + " you will give up", "He goes to the Champ for " + theirs.name + "."]
        : STEAL_SAY;
    body = <Squads game={game} sel={sel} want={want} onMine={tapMine} onChamp={tapChamp} />;
    buttons = (
      <button type="button" className="btc-btn btc-go" disabled={!(mine && theirs)} onClick={() => { setMoves({ ...moves, give: sel, take: want }); go(steal(game, sel, want)); }}>
        {mine && theirs ? "Steal " + theirs.name : theirs ? "Pick your " + theirs.pos : "Pick one of the Champ's"}
      </button>
    );
  } else if (game.step === STEP.REDRAW || game.step === STEP.BLOCK) {
    const isRedraw = game.step === STEP.REDRAW;
    say = isRedraw ? ["Tap one of yours to redraw", "He is swapped for a random player at his position."]
      : ["Tap one of yours to block", "The Champ is about to steal somebody who is not blocked. The bigger his game, the likelier he goes."];
    body = <Squads game={game} sel={sel} onMine={tapMine} />;
    buttons = (
      <>
        {isRedraw ? <button type="button" className="btc-btn" disabled={busy} onClick={() => go(redraw(game, null, pool))}>Skip</button> : null}
        <button type="button" className="btc-btn btc-go" disabled={!mine || busy}
          onClick={() => { if (isRedraw) doRedraw(); else { setMoves({ ...moves, block: sel }); go(block(game, sel)); } }}>
          {busy ? "Redrawing..." : mine ? (isRedraw ? "Redraw " : "Block ") + mine.name : "Pick one of yours"}
        </button>
      </>
    );
  } else if (game.step === STEP.LINEUP) {
    say = mine
      ? [mine.name + " is a " + mine.pos, mine.pos === "QB" ? "He can only play QB." : "He can play " + mine.pos + " or FLEX. Tap who he swaps with."]
      : ["Set your lineup", "Tap two players to swap them. FLEX can be an RB, WR or TE."];
    body = <Lineup game={game} sel={sel} onMine={tapMine} />;
    buttons = <button type="button" className="btc-btn btc-go" onClick={finish}>Lock it in</button>;
  } else {
    const r = game.result;
    say = !over ? ["Head to head", ""]
      : [
        r.win ? (r.sweep ? "Clean sweep. All four calls right." : "You beat the Champ") : r.tie ? "A tie goes to the Champ" : "The Champ wins",
        (r.tie ? "" : "By " + pts(Math.abs(r.mine - r.theirs)) + " points.") + (newBest ? " A new personal best: " + pts(r.mine) + "." : ""),
      ];
    body = (
      <>
        <Scoring result={r} shown={Math.min(shown, SLOTS.length)} over={over} />
        {over ? <><Remember card={r.remember} /><Calls game={game} /></> : null}
      </>
    );
    if (over) say[1] += boardWords({ sent, result: r, signedIn, handId, boardUp });
    /* Signed out it asks for an email; signed in with no username yet, for that. */
    const post = r.win && handId && sent?.win && (signedIn ? !sent.name && onBoard : onPost);
    const second = !boardUp || !onBoard ? <button type="button" className="btc-btn" onClick={onHome}>Home</button>
      : r.win && sent === "failed" ? <button type="button" className="btc-btn" onClick={() => send(handId, { ...moves, lineup: r.you.map((c) => c.id) }, r)}>Send score again</button>
        : <button type="button" className="btc-btn" onClick={onBoard}>Leaderboard</button>;
    buttons = over
      ? post
        ? <><button type="button" className="btc-btn" onClick={again}>Play again</button><button type="button" className="btc-btn btc-go" onClick={() => (signedIn ? onBoard() : onPost({ id: handId, mine: r.mine }))}>Post my score</button></>
        : <>{second}<button type="button" className="btc-btn btc-go" onClick={again}>Play again</button></>
      : <button type="button" className="btc-btn" disabled>Scoring...</button>;
  }

  return <HandScreen onHome={onHome} onRules={onRules} record={shownRecord} step={game.step} say={say} body={body} buttons={buttons} />;
}

/* One screen of the hand. The homepage's picture of the game is this same screen. */
function HandScreen({ onHome, onRules, record, step, say, body, buttons }) {
  return (
    <>
      <main className="btc-main">
        <Header onHome={onHome} onRules={onRules} record={record} />
        <ol className="btc-steps" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined}>{s}</li>
          ))}
        </ol>
        <section className="btc-say" aria-live="polite"><b>{say[0]}</b><p>{say[1]}</p></section>
        <section>{body}</section>
        <footer className="btc-foot">
          Real regular-season games, 1999 to 2025, data from nflverse. A point per 25 passing yards or 10 rushing or
          receiving yards, 4 for a passing touchdown, 6 for any other.
        </footer>
      </main>
      {buttons ? <div className="btc-bar"><div>{buttons}</div></div> : null}
    </>
  );
}

const STEAL_SAY = ["Steal one of the Champ's players", "You trade back one of yours at the same position."];
const noop = () => {};

/** The homepage's picture of the game: the real opening screen, on one real hand. */
export function ChampScreen({ height }) {
  return (
    <Screen height={height}>
      <div className="btc">
        <HandScreen onHome={noop} onRules={noop} record={null} step={STEP.STEAL} say={STEAL_SAY}
          body={<Squads game={SAMPLE_HAND} sel={null} onMine={noop} onChamp={noop} />} />
      </div>
    </Screen>
  );
}

/* The line about the board once a hand is over - only ever about a win, and only when
 * there is a board to be on. */
export function boardWords({ sent, result, signedIn, handId, boardUp }) {
  if (!result.win || !boardUp) return "";
  if (!handId) return " The leaderboard could not be reached for this one.";
  if (sent === "sending") return " Sending your score...";
  if (sent === "failed") return " Your score did not reach the leaderboard.";
  if (!signedIn || !sent?.me) return "";
  return sent.me.score > result.mine ? " Your best today is still " + pts(sent.me.score) + ", number " + sent.me.place + "."
    : " That puts you at number " + sent.me.place + " today.";
}

function tagFor(game, card) {
  const { got, drawn, block: blocked, back } = game.log;
  if (card === got) return "Stolen, and safe";
  if (card === back) return "From the Champ";
  if (card === blocked) return "Blocked";
  if (card === drawn) return "Redrawn";
  return null;
}

function Card({ card, slot = null, look = "", tag = null, pressed = false, onTap = null }) {
  return (
    <button type="button" className={"btc-card" + (look ? " " + look : "")} disabled={!onTap} aria-pressed={onTap ? pressed : undefined} onClick={onTap ?? undefined}>
      {slot ? <span className="btc-slot">{slot}</span> : null}
      <span className="btc-card-top"><span className={"btc-pos btc-" + card.pos}>{card.pos}</span><span>{teamName(card.team)}</span></span>
      <strong>{card.name}</strong>
      <small>{card.season} Wk {card.week}, {finalWords(card)}</small>
      <small>{card.home ? "vs" : "at"} {teamName(card.opp)}</small>
      {tag ? <span className="btc-tag">{tag}</span> : null}
    </button>
  );
}

/* Both squads on one screen, yours on the left, lined up by position. */
const byPosition = (squad) => squad.map((_, i) => i)
  .sort((a, b) => POSITIONS.indexOf(squad[a].pos) - POSITIONS.indexOf(squad[b].pos) || a - b);

function Squads({ game, sel, want = null, onMine, onChamp = null }) {
  const stealing = game.step === STEP.STEAL;
  const target = want == null ? null : game.champ[want];
  const picked = sel == null ? null : game.mine[sel];
  const theirOrder = byPosition(game.champ);
  return (
    <div className="btc-two">
      <h2>Your team</h2>
      <h2>The Champ</h2>
      {byPosition(game.mine).map((i, row) => {
        const j = theirOrder[row];
        const mine = game.mine[i];
        const theirs = game.champ[j];
        /* The player you stole is safe already: nothing to redraw or block. */
        const safe = !stealing && mine === game.log.got;
        const mineLook = safe ? "rest" : i === sel ? "sel"
          : target ? (mine.pos !== target.pos ? "fade" : picked ? "" : "hint") : "";
        const theirLook = !stealing ? "rest" : j === want ? "sel" : !target && picked && theirs.pos !== picked.pos ? "fade" : "";
        return [
          <Card key={"m" + mine.id} card={mine} look={mineLook} tag={tagFor(game, mine)} pressed={i === sel} onTap={safe ? null : () => onMine(i)} />,
          <Card key={"c" + theirs.id} card={theirs} look={theirLook} pressed={j === want} onTap={stealing ? () => onChamp(j) : null} />,
        ];
      })}
    </div>
  );
}

function Lineup({ game, sel, onMine }) {
  const { lost, back } = game.log;
  const one = (card, i) => (
    <Card key={card.id} card={card} slot={i < STARTERS ? SLOTS[i] : "Bench"} tag={tagFor(game, card)} pressed={i === sel}
      look={i === sel ? "sel" : sel == null ? "" : canSwap(game, sel, i) ? "hint" : "fade"} onTap={() => onMine(i)} />
  );
  return (
    <>
      <div className="btc-raid"><b>The Champ stole {lost.name}</b>, worth {pts(lost.pts)}. You got {back.name} back.</div>
      <div className="btc-two btc-lineup">
        <div><h2>Starters</h2>{game.mine.slice(0, STARTERS).map(one)}</div>
        <div><h2>Bench</h2>{game.mine.slice(STARTERS).map((c, i) => one(c, i + STARTERS))}</div>
      </div>
    </>
  );
}

function Scoring({ result, shown, over }) {
  const a = sum(result.you.slice(0, shown));
  const b = sum(result.champ.slice(0, shown));
  const side = (card, other, i, champ) => i < shown ? (
    <span className={i === shown - 1 && !over ? "btc-flip" : ""}>
      {card.name}{i === 4 ? " (" + card.pos + ")" : ""}
      <b className={card.pts > other.pts ? "w" : ""}>{pts(card.pts)}</b>
      <small>{totalLine(card)}, {card.season}</small>
      {isMonster(card) ? <em>Monster game</em> : null}
    </span>
  ) : <span>{champ ? "" : card.name}<b>?</b></span>;
  return (
    <>
      <div className="btc-vs">
        <div className={a > b ? "up" : ""}><b>{pts(a)}</b>You</div>
        <div className={b > a ? "up" : ""}><b>{pts(b)}</b>Champ</div>
      </div>
      {SLOTS.map((slot, i) => (
        <div key={slot} className="btc-duel">
          {side(result.you[i], result.champ[i], i, false)}
          <i>{slot}</i>
          {side(result.champ[i], result.you[i], i, true)}
        </div>
      ))}
    </>
  );
}

function Remember({ card }) {
  return (
    <div className="btc-remember">
      <h2>Remember this one?</h2>
      <strong>{card.name}</strong>
      <p>{statLine(card)}</p>
      <p className="score">{teamName(card.team)} {card.us}, {teamName(card.opp)} {card.them}</p>
      <p className="when">{longDate(card.date)}, at {card.stadium}</p>
      {card.story ? <p className="story">{card.story}</p> : null}
      {card.facts ? <p>{card.facts}</p> : null}
      {card.biggest ? <p>His biggest fantasy game from 1999 to 2025.</p> : null}
      <b>{pts(card.pts)}</b>
    </div>
  );
}

function Calls({ game }) {
  const { got, gave, best, drop, drawn, block: blocked, top, lost } = game.log;
  const { calls, onBench } = game.result;
  const who = (c) => c.name + " (" + pts(c.pts) + ")";
  const rows = [
    [calls.steal, "Steal: " + who(got) + " for " + who(gave) + "." + (calls.steal ? "" : " Biggest gain was " + who(best.take) + " for " + who(best.give) + ".")],
    [calls.redraw, drop ? "Redraw: " + who(drop) + " became " + who(drawn) + "." : "Redraw: skipped."],
    [calls.block, "Block: " + who(blocked) + "." + (calls.block ? "" : " Your best was " + who(top) + ".") + " The Champ took " + who(lost) + "."],
    [calls.lineup, calls.lineup ? "Lineup: the best you could have set." : "Lineup: you left " + pts(onBench) + " on the bench."],
  ];
  return (
    <>
      <h2 className="btc-h2">Your four calls</h2>
      <ul className="btc-calls">
        {rows.map(([ok, text]) => <li key={text} className={ok ? "ok" : ""}><em>{ok ? "Right" : "Miss"}</em>{text}</li>)}
      </ul>
    </>
  );
}
