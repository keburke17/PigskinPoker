/* Beat the Champ's clubs: the trophies for a 110, 130 or 150 point game, and one that is a
 * secret until you are in it (Scott, 2026-12-24). The marks are in src/champ/board.js.
 * Styles are `.pp-club*` in global.css: fixed colours, so they read on every scheme. */

import { clubsFor } from "../champ/board.js";

/** One pill per club. `goals` also shows the ones still to get, for your own eyes only. */
export function Clubs({ best, goals = false }) {
  const list = clubsFor(best).filter((c) => c.won || goals);
  if (!list.length) return null;
  return (
    <ul className="pp-clubs" aria-label="Beat the Champ clubs">
      {list.map((c) => (
        <li key={c.at} className={"pp-club" + (c.won ? " pp-club-" + c.at : "")}>
          {c.at} Club{c.won ? null : <span className="pp-sr"> not yet</span>}
        </li>
      ))}
    </ul>
  );
}

/** The moment you get in. `saved` is whether the server has the score: without it, or
 * without an account, nothing has reached a trophy case and the banner must not say so. */
export function ClubBanner({ club, saved = false, signedIn = false }) {
  if (!club) return null;
  return (
    <div className={"btc-club pp-club-" + club.at} role="status">
      <b>You made the {club.at} Club</b>
      <p>{club.secret ? "A secret club. Almost nobody ever gets here." : "Your first game of " + club.at + " points or more."}
        {!saved ? "" : signedIn ? " It is in your trophy case." : " Sign in and it goes in your trophy case."}</p>
    </div>
  );
}
