/* THE GAME PREVIEWS (Scott, 2026-12-20).
 *
 * "I'm going to advertise the game soon, but when people come to the page it looks
 * boring and it's essentially just links that won't open because the leagues are closed
 * for the year." Each game card on the homepage has a small "How it plays" link; it
 * opens this - a few screens of the game, each with the rule it shows, and the game's
 * PLAY button at the end.
 *
 * THE SCREENS ARE THE REAL ONES, with real NFL players (Scott, same day: drawn screens
 * with invented names made it look like the game "doesn't follow actual football").
 * gamePreviewScreens.jsx draws the game's own components from a sample league the
 * engine deals out of the real player pool, so a restyled screen restyles its preview.
 * The one drawing left is Last Digit's "score the last digit" - it illustrates a rule,
 * with no player in it.
 *
 * Every open is counted (server/previews.js) for the admin console's Traffic tab -
 * signed out too, since those are the people the previews are for.
 *
 * Rules wording follows docs/RULES.md. Change the game there first, then here.
 */

import { CLOSED_HEAD, CLOSED_WORDS } from "./gameDoor.js";
import { useEffect, useState } from "react";
import { GameIcon, badgeTone } from "./games.jsx";
import { DealScreen, LastDigitScreen, PlayoffDealScreen, PlayoffLadderScreen, PlayoffSchemeScreen, SchemeScreen, ScoreScreen, StandingsScreen, WeekScreen } from "./gamePreviewScreens.jsx";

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

function LastDigitScores() {
  /* Real finals from Week 1 of last season - the same games as the board's. */
  const games = [["BUF", 41, "1"], ["LAC", 27, "7"], ["DAL", 20, "0"], ["HOU", 9, "9"]];
  return (
    <Phone title="Week 1" sub="Real finals, last season">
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

/* ------------------------------------------------------------------ the slides -- */

const DEAL = {
  head: "A brand-new 12 every week",
  text: "Every Tuesday each team is dealt a random 12-player roster from the real NFL - a Coach, QB, RB, WR, TE and FLEX starting, and six more on the bench. Nothing carries over. Not your stars, not last week's lucky pick.",
  draw: <DealScreen />,
};
const SCHEME = {
  head: "Run one scheme",
  text: "Before the weekly deadline every manager makes one secret move. Block a player so he cannot be stolen, Steal a random player off another team, or Redraw from the free agents. Everyone sees the new rosters - nobody sees the moves.",
  draw: <SchemeScreen />,
};
const SCORE = {
  head: "Real games, real points",
  /* No point values on purpose (Scott, 2026-12-20): each league can change them, so the
   * preview only says where points come from. */
  text: "Points come from your players' real NFL games. Your commissioner can adjust the scoring to suit your league.",
  draw: <ScoreScreen />,
};

export const PREVIEWS = {
  season: [
    DEAL,
    SCHEME,
    SCORE,
    {
      head: "Climb the standings, win the playoffs",
      text: "Every week your finish earns standings points - the higher you finish, the more you get - so every week counts, even a bad one. They add up all season, and the top teams go to the playoffs to crown a champion. 2 to 12 teams.",
      draw: <StandingsScreen />,
    },
  ],
  table: [
    DEAL,
    SCHEME,
    SCORE,
    {
      head: "Win the week, stack the dubs",
      text: "The top score of the week takes the win. Join any time, even mid-season, and sit in or sit out any week - your spot is kept. The Leaderboard counts every win. 2 to 12 players.",
      draw: <WeekScreen />,
    },
  ],
  playoffs: [
    {
      head: "A new 10 every round",
      text: "Four rounds, Wild Card to Championship. Before each one every team is dealt a random 10-player roster from the teams still playing - 6 starting, 4 on the bench.",
      draw: <PlayoffDealScreen />,
    },
    {
      head: "One Block, one Steal",
      text: "Every round you protect one player and steal another. A Steal is a trade: give up a running back, get a random running back from another team. In the Championship steals are 1 for 1 - want their WR1? You give up yours.",
      draw: <PlayoffSchemeScreen />,
    },
    {
      head: "High scores go through",
      text: "The top scores move on and the rest go home - 8, 6, 4, 2, then a champion. You pick the league size and how many are left each round. 5 to 12 teams, or start at the Divisional round with 5 to 8.",
      draw: <PlayoffLadderScreen />,
    },
  ],
  lastdigit: [
    {
      head: "Hold one NFL team all season",
      text: "Every player gets one NFL team - dealt at random or picked by the commissioner - and keeps it to Week 18. One team per player, up to 32 players. Great for an office pool.",
      draw: <LastDigitScreen week={1} />,
    },
    {
      head: "Score the last digit",
      text: "Each week you score the last digit of your team's final score. Buffalo's 41 scores 1. The Chargers' 27 scores 7. Dallas's 20 scores nothing - and Houston's 9, in a 14-9 loss, scores 9. A bye keeps the week before's points.",
      draw: <LastDigitScores />,
    },
    {
      head: "Most points after Week 18 wins",
      text: "Points add up every week. Level on points? The most 9s wins, then the most 8s, and on down.",
      draw: <LastDigitScreen />,
    },
  ],
};

/* ------------------------------------------------------------------ the sheet -- */

/**
 * @param {object} p
 * @param {object} p.game     the GAMES entry (key, mode, name, icon, accent)
 * @param {Function} p.onClose
 * @param {Function} p.onPlay the card's own PLAY - opens the create screen
 * @param {boolean} p.closed   no new leagues right now: the last screen says when it is
 *                             back, and offers the "leagues are open" email, not PLAY
 * @param {Function|null} p.onNotify null when they are already on that list
 */
export function GamePreview({ game, onClose, onPlay, closed = false, onNotify = null }) {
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
        {last && closed ? <p className="pp-pv-closed"><strong>{CLOSED_HEAD}.</strong> {CLOSED_WORDS}</p> : null}

        <div className="pp-pv-dots" role="tablist" aria-label="Screens">
          {slides.map((s, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === at} aria-label={"Screen " + (i + 1) + ": " + s.head}
              className={"pp-pv-dot" + (i === at ? " active" : "")} onClick={() => setAt(i)} />
          ))}
        </div>
        <div className="pp-pv-nav">
          <button type="button" className="pp-btn pp-btn-ghost" disabled={at === 0} onClick={() => setAt(at - 1)}>Back</button>
          {last && closed ? (
            onNotify
              ? <button type="button" className="pp-btn pp-btn-gold" onClick={() => { onClose(); onNotify(); }}>Notify me</button>
              : <button type="button" className="pp-btn pp-btn-gold" onClick={onClose}>Done</button>
          ) : last ? (
            <button type="button" className="pp-play-btn" onClick={() => { onClose(); onPlay(game); }}>PLAY</button>
          ) : (
            <button type="button" className="pp-btn pp-btn-gold" onClick={() => setAt(at + 1)}>Next</button>
          )}
        </div>
      </div>
    </div>
  );
}
