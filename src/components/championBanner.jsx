/* The champion's banner, in Grab Bag - Playoffs and Full Season (Scott, 2027-01-01: "more
 * glamorous for the winner"). Stadium lights, a gold cup, the final score, every round on the way there and
 * the podium. The winner's own screen says so and rains confetti; tapping the cup runs it
 * again.
 *
 * GOLD WHATEVER COLOURS A PLAYER PICKED, like the injury tags: a green trophy is not a
 * trophy. The cup is a plain loving cup ON PURPOSE - never a football on a stand, which is
 * the NFL's own trophy. The colours and movement are .pp-champ in global.css.
 */

import { useState } from "react";
import { FINAL_ROUND, placeWord, playoffPicture, playoffsTable, roundPoints, roundsOf } from "../engine/index.js";
import { OwnerName } from "./profile.jsx";

const PIECES = 36;
/* Spread without Math.random, so a redraw never makes the pieces jump. */
const piece = (i) => ({
  left: ((i * 37) % 100) + "%",
  animationDelay: ((i * 53) % 40) / 10 + "s",
  animationDuration: 3 + ((i * 29) % 20) / 10 + "s",
  "--drift": ((i * 41) % 60) - 30 + "px",
});

function Confetti() {
  return (
    <div className="pp-champ-confetti" aria-hidden="true">
      {Array.from({ length: PIECES }, (_, i) => <i key={i} style={piece(i)} />)}
    </div>
  );
}

function Cup() {
  return (
    <svg className="pp-champ-cup" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <linearGradient id="champ-gold" x1="0" x2="1">
          <stop offset="0" stopColor="#a87518" />
          <stop offset="0.3" stopColor="#fff0b8" />
          <stop offset="0.55" stopColor="#f0c048" />
          <stop offset="1" stopColor="#8c5c0e" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#champ-gold)" strokeWidth="6" strokeLinecap="round">
        <path d="M34 24H17c0 22 8 32 24 35" />
        <path d="M86 24h17c0 22-8 32-24 35" />
      </g>
      <g fill="url(#champ-gold)">
        <path d="M30 12h60c0 36-8 56-30 60-22-4-30-24-30-60z" />
        <path d="M55 70h10l3 18H52z" />
        <rect x="42" y="87" width="36" height="7" rx="2" />
        <rect x="34" y="96" width="52" height="14" rx="3" />
      </g>
      <rect x="27" y="8" width="66" height="7" rx="3.5" fill="#fff0b8" />
      <path d="M60 24l4.7 9.6 10.6 1.5-7.7 7.4 1.9 10.5-9.5-5-9.5 5 1.9-10.5-7.7-7.4 10.6-1.5z" fill="#7a4d08" />
    </svg>
  );
}

/**
 * The banner itself. `mine` is the winner's own screen, the one that celebrates.
 * `places` are the finishers in order, [{ teamId, name }]; `scores` the final's two;
 * `road` is [{ key, label, score }], every round on the way.
 */
export function ChampionBanner({ eyebrow, mine, places, scores, star, road }) {
  const [again, setAgain] = useState(0);
  const [first, second] = places;
  const [won, lost] = scores;
  const margin = second && won != null && lost != null ? roundPoints(won - lost) : null;
  return (
    <section className={"pp-champ" + (mine ? " pp-champ-mine" : "")} aria-label="Champion">
      <div className="pp-champ-lights" aria-hidden="true" />
      {mine ? <Confetti key={again} /> : null}
      <div className="pp-champ-in">
        {mine
          ? <button type="button" className="pp-champ-cupbtn" aria-label="Celebrate again" onClick={() => setAgain(again + 1)}><Cup /></button>
          : <div className="pp-champ-cupbtn"><Cup /></div>}
        <div className="pp-champ-eb">{eyebrow}</div>
        <div className="pp-champ-word">{mine ? "You won it all" : "Champion"}</div>
        <h2 className="pp-champ-name">{first.name}</h2>
        <OwnerName teamId={first.teamId} />
        {margin != null ? (
          <p className="pp-champ-score">
            <b>{roundPoints(won)}</b> to <b>{roundPoints(lost)}</b> over {second.name}
            {margin > 0 ? <span>Won the Championship by {margin}</span> : <span>Won the Championship on a tiebreaker</span>}
          </p>
        ) : null}
        {star && star.name ? <p className="pp-champ-star">Championship MVP <b>{star.name}</b> {roundPoints(star.points)} pts</p> : null}
        <div className="pp-champ-road">
          {road.map((r) => <div key={r.key}><span>{r.label}</span><b>{roundPoints(r.score)}</b></div>)}
        </div>
        <div className="pp-champ-podium">
          {[1, 0, 2].filter((i) => places[i]).map((i) => (
            <div key={places[i].teamId} className={"pp-champ-step pp-champ-step-" + (i + 1)}>
              <b>{placeWord(i + 1)}</b><span>{places[i].name}</span><OwnerName teamId={places[i].teamId} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const yearOf = (state) => (state._meta && state._meta.seasonYear ? state._meta.seasonYear + " " : "");
const resultsOf = (state, round) => (state.weeklyResults || []).filter((r) => r.period && r.period.type === "playoff" && r.period.number === round);

/** Grab Bag - Playoffs. */
export function PlayoffsChampionCard({ state, myTeam }) {
  const { rows } = playoffsTable(state);
  const [first, second] = rows;
  const final = resultsOf(state, FINAL_ROUND).find((r) => r.teamId === first.teamId);
  return (
    <ChampionBanner
      eyebrow={yearOf(state) + "Grab Bag Playoffs"}
      mine={Boolean(myTeam && myTeam.id === first.teamId)}
      places={rows}
      scores={[first, second].map((r) => (r ? r.scores[FINAL_ROUND] : null))}
      star={final && final.bestPlayer}
      road={roundsOf(state).filter((r) => first.scores[r.number] != null).map((r) => ({ key: r.number, label: r.name, score: first.scores[r.number] }))}
    />
  );
}

/** Grab Bag - Full Season: the same banner, from its own bracket and final standings. */
export function SeasonChampionCard({ state, myTeam }) {
  const pic = playoffPicture(state);
  if (!pic || !pic.completed || !pic.places.length) return null;
  const first = pic.places[0];
  const final = resultsOf(state, pic.round).sort((a, b) => a.rank - b.rank);
  const start = Number(state.playoffConfig.startNflWeek) || null;
  return (
    <ChampionBanner
      eyebrow={yearOf(state) + "Week to Week"}
      mine={Boolean(myTeam && myTeam.id === first.teamId)}
      places={pic.places}
      scores={[0, 1].map((i) => (final[i] ? final[i].rawScore : null))}
      star={final[0] && final[0].bestPlayer}
      road={Object.entries(first.rounds).filter(([, r]) => r.score != null)
        .map(([n, r]) => ({ key: n, label: start ? "Week " + (start + Number(n) - 1) : "Round " + n, score: r.score }))}
    />
  );
}
