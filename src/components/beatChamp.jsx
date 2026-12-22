/* BEAT THE CHAMP (Scott, 2026-12-22) - the quick game on the homepage, for people who
 * turn up when no league is open. Built from the mock-up he and his friends played.
 *
 * The rules are src/champ/engine.js; this only draws a hand and passes taps to it. The
 * 700KB of real games is its own file, fetched when somebody presses PLAY, so the
 * homepage does not carry it.
 *
 * Always Black & Green, like the homepage it opens from. Styles are `.btc-*` in
 * global.css.
 */

import { useEffect, useRef, useState } from "react";
import { CrestLogo } from "./games.jsx";
import {
  POSITIONS, SLOTS, STARTERS, STEP,
  block, buildPool, canSwap, deal, finalWords, isMonster, lockIn, longDate, redraw, statLine,
  steal, sum, swapLineup, teamName, totalLine,
} from "../champ/engine.js";
import { addResult, champRulesSeen, markChampRulesSeen, readChampRecord, saveChampRecord } from "../storage/champRecord.js";

const STEPS = ["Steal", "Redraw", "Block", "Lineup"];
/* The scoring reveal: a beat per slot, and a longer one before the last. */
const BEAT = 750;
const LAST_BEAT = 1300;
const END_BEAT = 600;
const pts = (n) => n.toFixed(1);

/** The homepage card's one line about you: null until you have played. */
export function champBestLine(record) {
  return record.played ? "Your best: " + pts(record.best) + ". Won " + record.won + " of " + record.played + "." : null;
}

/** The homepage card. */
export function ChampCard({ onPlay }) {
  const [record] = useState(readChampRecord);
  const best = champBestLine(record);
  return (
    <section className="pp-home-section">
      <div>
        <h2 className="pp-h2 pp-home-h">Quick Game</h2>
        <p className="pp-sub" style={{ margin: 0 }}>Free, about a minute, no sign-in.</p>
      </div>
      <div className="pp-game-card">
        <span className="pp-game-badge"><CrownIcon /></span>
        <span className="pp-home-row-text">
          <span className="pp-game-eyebrow">Play now</span>
          <span className="pp-game-name">Beat the Champ</span>
          <span className="pp-home-row-sub">Real players, real games since 1999, hidden points. Steal one, redraw one, block one, and outscore the Champ.</span>
          {best ? <span className="pp-game-great">{best}</span> : null}
        </span>
        <button type="button" className="pp-play-btn" aria-label="Play Beat the Champ" onClick={onPlay}>PLAY</button>
      </div>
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

/** The whole screen: fetches the games, then plays hands until you leave. */
export function BeatTheChamp({ onHome }) {
  const [pool, setPool] = useState(null);
  const [failed, setFailed] = useState(false);
  const [rules, setRules] = useState(() => !champRulesSeen());

  useEffect(() => {
    let cancelled = false;
    window.scrollTo(0, 0);
    import("../champ/games.json")
      .then((m) => { if (!cancelled) setPool(buildPool(m.default)); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  const closeRules = () => { markChampRulesSeen(); setRules(false); };

  return (
    <div className="btc">
      {pool ? (
        <Table pool={pool} onHome={onHome} onRules={() => setRules(true)} />
      ) : (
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
      {rules ? <Rules onClose={closeRules} /> : null}
    </div>
  );
}

function Header({ onHome, onRules, record }) {
  return (
    <>
      <header className="btc-header">
        <button type="button" className="btc-home" onClick={onHome} aria-label="Back to the homepage"><CrestLogo size={42} /></button>
        <h1>Beat the Champ</h1>
        <button type="button" className="btc-link" onClick={onRules}>Rules</button>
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

/* ------------------------------------------------------------------------ the hand -- */

function Table({ pool, onHome, onRules }) {
  const [game, setGame] = useState(() => deal(pool));
  /* `sel` is a tap on your own card, `want` a tap on the Champ's (the steal only). */
  const [sel, setSel] = useState(null);
  const [want, setWant] = useState(null);
  /* How many slots of the scoring have been shown; past the last one, it is over. */
  const [shown, setShown] = useState(0);
  const [record, setRecord] = useState(readChampRecord);
  const [newBest, setNewBest] = useState(false);

  const done = game.step === STEP.DONE;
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
  const finish = () => {
    const next = lockIn(game);
    if (next.error) return;
    /* Saved as the lineup locks, not after the reveal - leaving early is still a loss. */
    const before = readChampRecord();
    saveChampRecord(addResult(before, next.result));
    setNewBest(before.played > 0 && next.result.mine > before.best);
    setShown(0);
    go(next);
  };
  const again = () => { setShown(0); setNewBest(false); go(deal(pool, { recent: game.recent })); };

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

  const mine = sel == null ? null : game.mine[sel];
  const theirs = want == null ? null : game.champ[want];
  let say, body, buttons;

  if (game.step === STEP.STEAL) {
    say = mine && theirs ? ["Ready to trade?", "You get " + theirs.name + ". The Champ gets " + mine.name + "."]
      : theirs ? ["Now tap the " + theirs.pos + " you will give up", "He goes to the Champ for " + theirs.name + "."]
        : ["Steal one of the Champ's players", "You trade back one of yours at the same position."];
    body = <Squads game={game} sel={sel} want={want} onMine={tapMine} onChamp={tapChamp} />;
    buttons = (
      <button type="button" className="btc-btn btc-go" disabled={!(mine && theirs)} onClick={() => go(steal(game, sel, want))}>
        {mine && theirs ? "Steal " + theirs.name : theirs ? "Pick your " + theirs.pos : "Pick one of the Champ's"}
      </button>
    );
  } else if (game.step === STEP.REDRAW || game.step === STEP.BLOCK) {
    const isRedraw = game.step === STEP.REDRAW;
    say = isRedraw ? ["Tap one of yours to redraw", "He is swapped for a random player at his position."]
      : ["Tap one of yours to block", "The Champ is about to steal your highest scorer who is not blocked."];
    body = <Squads game={game} sel={sel} onMine={tapMine} />;
    buttons = (
      <>
        {isRedraw ? <button type="button" className="btc-btn" onClick={() => go(redraw(game, null, pool))}>Skip</button> : null}
        <button type="button" className="btc-btn btc-go" disabled={!mine} onClick={() => go(isRedraw ? redraw(game, sel, pool) : block(game, sel))}>
          {mine ? (isRedraw ? "Redraw " : "Block ") + mine.name : "Pick one of yours"}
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
    buttons = over
      ? <><button type="button" className="btc-btn" onClick={onHome}>Home</button><button type="button" className="btc-btn btc-go" onClick={again}>Play again</button></>
      : <button type="button" className="btc-btn" disabled>Scoring...</button>;
  }

  return (
    <>
      <main className="btc-main">
        <Header onHome={onHome} onRules={onRules} record={record} />
        <ol className="btc-steps" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === game.step ? "on" : i < game.step ? "done" : ""} aria-current={i === game.step ? "step" : undefined}>{s}</li>
          ))}
        </ol>
        <section className="btc-say" aria-live="polite"><b>{say[0]}</b><p>{say[1]}</p></section>
        <section>{body}</section>
        <footer className="btc-foot">
          Real regular-season games, 1999 to 2025, data from nflverse. A point per 25 passing yards or 10 rushing or
          receiving yards, 4 for a passing touchdown, 6 for any other.
        </footer>
      </main>
      <div className="btc-bar"><div>{buttons}</div></div>
    </>
  );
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
  const { got, gave, best, drop, drawn, block: blocked, lost } = game.log;
  const { calls, onBench } = game.result;
  const who = (c) => c.name + " (" + pts(c.pts) + ")";
  const rows = [
    [calls.steal, "Steal: " + who(got) + " for " + who(gave) + "." + (calls.steal ? "" : " Biggest gain was " + who(best.take) + " for " + who(best.give) + ".")],
    [calls.redraw, drop ? "Redraw: " + who(drop) + " became " + who(drawn) + "." : "Redraw: skipped."],
    [calls.block, "Block: " + who(blocked) + ". The Champ took " + who(lost) + "."],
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
