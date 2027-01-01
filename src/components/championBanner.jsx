/* Grab Bag - Playoffs: the champion's banner (Scott, 2027-01-01: "more glamorous for the
 * winner"). Stadium lights, a gold cup, the final score, every round on the way there and
 * the podium. The winner's own screen says so and rains confetti; tapping the cup runs it
 * again.
 *
 * GOLD WHATEVER COLOURS A PLAYER PICKED, like the injury tags: a green trophy is not a
 * trophy. The cup is a plain loving cup ON PURPOSE - never a football on a stand, which is
 * the NFL's own trophy. The colours and movement are .pp-champ in global.css.
 */

import { useState } from "react";
import { FINAL_ROUND, placeWord, playoffsTable, roundPoints, roundsOf } from "../engine/index.js";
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

/** `myTeam` is the reader's own: the winner's screen is the one that celebrates. */
export function PlayoffsChampionCard({ state, myTeam }) {
  const [again, setAgain] = useState(0);
  const { rows } = playoffsTable(state);
  const [first, second] = rows;
  const mine = Boolean(myTeam && myTeam.id === first.teamId);
  const year = (state._meta && state._meta.seasonYear) || "";
  const score = (r) => (r ? r.scores[FINAL_ROUND] : null);
  const [won, lost] = [score(first), score(second)];
  const margin = won != null && lost != null ? roundPoints(won - lost) : null;
  const final = (state.weeklyResults || []).find((r) => r.teamId === first.teamId && r.period && r.period.type === "playoff" && r.period.number === FINAL_ROUND);
  const star = final && final.bestPlayer && final.bestPlayer.name ? final.bestPlayer : null;
  return (
    <section className={"pp-champ" + (mine ? " pp-champ-mine" : "")} aria-label="Champion">
      <div className="pp-champ-lights" aria-hidden="true" />
      {mine ? <Confetti key={again} /> : null}
      <div className="pp-champ-in">
        {mine
          ? <button type="button" className="pp-champ-cupbtn" aria-label="Celebrate again" onClick={() => setAgain(again + 1)}><Cup /></button>
          : <div className="pp-champ-cupbtn"><Cup /></div>}
        <div className="pp-champ-eb">{year ? year + " " : ""}Grab Bag Playoffs</div>
        <div className="pp-champ-word">{mine ? "You won it all" : "Champion"}</div>
        <h2 className="pp-champ-name">{first.name}</h2>
        <OwnerName teamId={first.teamId} />
        {margin != null ? (
          <p className="pp-champ-score">
            <b>{won}</b> to <b>{lost}</b> over {second.name}
            {margin > 0 ? <span>Won the Championship by {margin}</span> : <span>Won the Championship on a tiebreaker</span>}
          </p>
        ) : null}
        {star ? <p className="pp-champ-star">Championship MVP <b>{star.name}</b> {roundPoints(star.points)} pts</p> : null}
        <div className="pp-champ-road">
          {roundsOf(state).filter((r) => first.scores[r.number] != null).map((r) => (
            <div key={r.number}><span>{r.name}</span><b>{first.scores[r.number]}</b></div>
          ))}
        </div>
        <div className="pp-champ-podium">
          {[1, 0, 2].map((i) => rows[i]).filter(Boolean).map((r) => (
            <div key={r.teamId} className={"pp-champ-step pp-champ-step-" + r.place}>
              <b>{placeWord(r.place)}</b><span>{r.name}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
