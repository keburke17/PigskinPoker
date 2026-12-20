/* THE GAME PREVIEWS (Scott, 2026-12-20).
 *
 * "I'm going to advertise the game soon, but when people come to the page it looks
 * boring and it's essentially just links that won't open because the leagues are closed
 * for the year." Each game card on the homepage has a small "How it plays" link; it
 * opens this - a few screens of the game, each with the rule it shows, and the game's
 * PLAY button at the end.
 *
 * THE SCREENS ARE DRAWN, NOT PHOTOGRAPHED. They are small copies of the real screens
 * built from the site's own colours, so they never go stale when a screen is restyled,
 * they read crisp on any phone, and the made-up names never belong to anybody's league.
 * The player names are invented on purpose. Swapping a drawing for a real screenshot is
 * a matter of putting an <img> in its place.
 *
 * Every open is counted (server/previews.js) for the admin console's Overview tab -
 * signed out too, since those are the people the previews are for.
 *
 * Rules wording follows docs/RULES.md. Change the game there first, then here.
 */

import { useEffect, useState } from "react";
import { CP } from "../engine/constants.js";
import { GameIcon, badgeTone } from "./games.jsx";

const DOT = " " + CP(0x00b7) + " ";

/* ------------------------------------------------------------------ the drawings -- */

function Phone({ title, sub, children }) {
  return (
    <div className="pp-pv-phone" aria-hidden="true">
      <div className="pp-pv-phone-top">
        <span className="pp-pv-phone-title">{title}</span>
        {sub ? <span className="pp-pv-phone-sub">{sub}</span> : null}
      </div>
      <div className="pp-pv-phone-body">{children}</div>
    </div>
  );
}

const ROSTER = [
  ["QB", "Marcus Hale", "KC", "21.4"],
  ["RB", "Dante Okafor", "DET", "17.8"],
  ["WR", "Jalen Brooks", "MIA", "14.2"],
  ["TE", "Cole Avery", "SF", "9.6"],
  ["FLEX", "Tre Whitfield", "CIN", "12.1"],
  ["COACH", "Philadelphia", "PHI", "2"],
];

function RosterDrawing({ title = "My Team", sub = "Week 9" }) {
  return (
    <Phone title={title} sub={sub}>
      {ROSTER.map(([slot, name, team, pts]) => (
        <div key={slot} className="pp-pv-row">
          <span className="pp-pv-slot">{slot}</span>
          <span className="pp-pv-name">{name}<em>{team}</em></span>
          <span className="pp-pv-pts">{pts}</span>
        </div>
      ))}
      <div className="pp-pv-bench">+ 6 on the bench</div>
    </Phone>
  );
}

const SCHEMES = [
  ["BLOCK", "Protect one of your players from being stolen."],
  ["STEAL", "Drop a player. Take a random one at his position off another team."],
  ["REDRAW", "Drop a player. Draw a random free agent at his position."],
];

function SchemeDrawing() {
  return (
    <Phone title="Play a Scheme" sub="One move a week">
      {SCHEMES.map(([name, what], i) => (
        <div key={name} className={"pp-pv-scheme" + (i === 1 ? " pp-pv-picked" : "")}>
          <strong>{name}</strong>
          <span>{what}</span>
        </div>
      ))}
    </Phone>
  );
}

function ScoreDrawing() {
  return (
    <Phone title="Scoreboard" sub="Sunday, live">
      <div className="pp-pv-line">
        <span className="pp-pv-slot">QB</span>
        <span className="pp-pv-name">Marcus Hale<em>285 pass yds{DOT}2 TD</em></span>
        <span className="pp-pv-pts">19.4</span>
      </div>
      <div className="pp-pv-line">
        <span className="pp-pv-slot">RB</span>
        <span className="pp-pv-name">Dante Okafor<em>88 rush yds{DOT}1 TD</em></span>
        <span className="pp-pv-pts">14.8</span>
      </div>
      <div className="pp-pv-line">
        <span className="pp-pv-slot">WR</span>
        <span className="pp-pv-name">Jalen Brooks<em>72 rec yds</em></span>
        <span className="pp-pv-pts">7.2</span>
      </div>
      <div className="pp-pv-line">
        <span className="pp-pv-slot">COACH</span>
        <span className="pp-pv-name">Philadelphia<em>Won 27-20</em></span>
        <span className="pp-pv-pts">2</span>
      </div>
      <div className="pp-pv-total"><span>Week total</span><strong>86.3</strong></div>
    </Phone>
  );
}

function Board({ title, sub, head, rows }) {
  return (
    <Phone title={title} sub={sub}>
      <div className="pp-pv-board-head">
        <span>#</span><span>Team</span>{head.map((h) => <span key={h} className="pp-pv-num">{h}</span>)}
      </div>
      {rows.map(([team, ...nums], i) => (
        <div key={team} className={"pp-pv-board-row" + (i === 1 ? " pp-pv-me" : "")}>
          <span className="pp-pv-rank">{i + 1}</span>
          <span className="pp-pv-team">{team}</span>
          {nums.map((n, j) => <span key={j} className="pp-pv-num">{n}</span>)}
        </div>
      ))}
    </Phone>
  );
}

function LastDigitScores() {
  const games = [["BUF", 31, "1"], ["DAL", 27, "7"], ["GB", 30, "0"], ["SEA", 19, "9"]];
  return (
    <Phone title="This Week" sub="Your team's final score">
      <div className="pp-pv-digits">
        {games.map(([team, score, pts]) => (
          <div key={team} className={"pp-pv-digit" + (pts === "9" ? " pp-pv-picked" : "")}>
            <span className="pp-pv-digit-team">{team}</span>
            <span className="pp-pv-digit-score">{String(score).slice(0, -1)}<b>{String(score).slice(-1)}</b></span>
            <span className="pp-pv-digit-pts">{pts} pt{pts === "1" ? "" : "s"}</span>
          </div>
        ))}
      </div>
    </Phone>
  );
}

function LastDigitTeam() {
  return (
    <Phone title="Your Team" sub="Week 1 to Week 18">
      <div className="pp-pv-held">
        <span className="pp-pv-held-abbr">SEA</span>
        <span className="pp-pv-held-name">Seattle</span>
        <span className="pp-pv-held-note">Yours all season</span>
      </div>
      <div className="pp-pv-bench">One NFL team per player{DOT}up to 32</div>
    </Phone>
  );
}

/* ------------------------------------------------------------------ the slides -- */

const DEAL = {
  head: "A brand-new 12 every week",
  text: "Every Tuesday each team is dealt a random 12-player roster from the real NFL - a Coach, QB, RB, WR, TE and FLEX starting, and six more on the bench. Nothing carries over. Not your stars, not last week's lucky pick.",
  draw: <RosterDrawing />,
};
const SCHEME = {
  head: "Run one scheme",
  text: "Before the weekly deadline every manager makes one secret move. Block a player so he cannot be stolen, Steal a random player off another team, or Redraw from the free agents. Everyone sees the new rosters - nobody sees the moves.",
  draw: <SchemeDrawing />,
};
const SCORE = {
  head: "Real games, real points",
  text: "Your starters score off their real NFL games: a point for every 25 passing yards and every 10 rushing or receiving yards, 4 for a passing touchdown and 6 for a rushing or receiving one. The Coach scores 2 when his team wins. Each player locks at his own kickoff.",
  draw: <ScoreDrawing />,
};

export const PREVIEWS = {
  season: [
    DEAL,
    SCHEME,
    SCORE,
    {
      head: "Climb the standings, win the playoffs",
      text: "Each week the top score takes the most standings points - in a 10-team league, 10 for first down to 1 for last - so every week counts, even a bad one. Points add up all season, and the top teams go to the playoffs to crown a champion.",
      draw: (
        <Board title="Standings" sub="After Week 9" head={["Pts"]}
          rows={[["Couch Cowboys", "71"], ["Hail Mary Poppins", "66"], ["Mahomes Alone", "60"], ["Sofa King Good", "52"], ["Gridiron Gangsters", "47"]]} />
      ),
    },
  ],
  table: [
    DEAL,
    SCHEME,
    SCORE,
    {
      head: "Win the week, stack the dubs",
      text: "The top score of the week takes the win. Play the weeks you want and sit out the ones you don't - your spot is kept. The Leaderboard counts every win and every week played. 2 to 12 players.",
      draw: (
        <Board title="Leaderboard" sub="Wins and weeks played" head={["W", "Played"]}
          rows={[["Couch Cowboys", "4", "9"], ["Hail Mary Poppins", "3", "8"], ["Mahomes Alone", "2", "9"], ["Sofa King Good", "1", "5"], ["Gridiron Gangsters", "1", "7"]]} />
      ),
    },
  ],
  lastdigit: [
    {
      head: "Hold one NFL team all season",
      text: "Every player gets one NFL team - dealt at random or picked by the commissioner - and keeps it to Week 18. One team per player, up to 32 players. Great for an office pool.",
      draw: <LastDigitTeam />,
    },
    {
      head: "Score the last digit",
      text: "Each week you score the last digit of your team's final score. 31 scores 1. 27 scores 7. 30 scores nothing - and a 19-34 loss scores 9. A bye keeps the week before's points.",
      draw: <LastDigitScores />,
    },
    {
      head: "Most points after Week 18 wins",
      text: "Points add up every week. Level on points? The most 9s wins, then the most 8s, and on down.",
      draw: (
        <Board title="Standings" sub="After Week 12" head={["Pts"]}
          rows={[["Seattle - Dana R.", "64"], ["Buffalo - Chris M.", "61"], ["Dallas - Pat L.", "58"], ["Green Bay - Sam T.", "51"], ["Detroit - Alex K.", "49"]]} />
      ),
    },
  ],
};

/* ------------------------------------------------------------------ the sheet -- */

/**
 * @param {object} p
 * @param {object} p.game     the GAMES entry (key, mode, name, icon, accent)
 * @param {Function} p.onClose
 * @param {Function} p.onPlay the card's own PLAY - opens the create screen
 */
export function GamePreview({ game, onClose, onPlay }) {
  const slides = PREVIEWS[game.mode] ?? [];
  const [at, setAt] = useState(0);
  const last = at === slides.length - 1;
  const slide = slides[at];

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setAt((i) => Math.min(i + 1, slides.length - 1));
      else if (e.key === "ArrowLeft") setAt((i) => Math.max(i - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, slides.length]);

  /* A swipe on a phone moves a slide, as a picture gallery would. */
  const [touchX, setTouchX] = useState(null);
  const onTouchEnd = (e) => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (dx < -40) setAt((i) => Math.min(i + 1, slides.length - 1));
    if (dx > 40) setAt((i) => Math.max(i - 1, 0));
    setTouchX(null);
  };

  if (!slide) return null;
  return (
    <div className="pp-overlay" onClick={onClose}>
      <div className={"pp-overlay-card pp-pv pp-accent pp-accent-" + (game.accent || "gold")}
        onClick={(e) => e.stopPropagation()} role="dialog" aria-label={"How " + game.name + " plays"}
        onTouchStart={(e) => setTouchX(e.touches[0].clientX)} onTouchEnd={onTouchEnd}>
        <button className="pp-overlay-x" onClick={onClose} aria-label="Close">x</button>
        <div className="pp-pv-head">
          <span className="pp-game-badge"><GameIcon icon={game.icon} size={24} tone={badgeTone(game.accent)} /></span>
          <span className="pp-home-row-text">
            <span className="pp-game-eyebrow">How it plays</span>
            <span className="pp-game-name">{game.name}</span>
          </span>
        </div>

        {slide.draw}

        <div className="pp-pv-step">{at + 1} of {slides.length}</div>
        <h3 className="pp-pv-title">{slide.head}</h3>
        <p className="pp-pv-text">{slide.text}</p>

        <div className="pp-pv-dots" role="tablist" aria-label="Screens">
          {slides.map((s, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === at} aria-label={"Screen " + (i + 1) + ": " + s.head}
              className={"pp-pv-dot" + (i === at ? " active" : "")} onClick={() => setAt(i)} />
          ))}
        </div>
        <div className="pp-pv-nav">
          <button type="button" className="pp-btn pp-btn-ghost" disabled={at === 0} onClick={() => setAt(at - 1)}>Back</button>
          {last ? (
            <button type="button" className="pp-play-btn" onClick={() => { onClose(); onPlay(game); }}>PLAY</button>
          ) : (
            <button type="button" className="pp-btn pp-btn-gold" onClick={() => setAt(at + 1)}>Next</button>
          )}
        </div>
      </div>
    </div>
  );
}
