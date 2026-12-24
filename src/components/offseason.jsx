/* Pigskin Poker UI - the off-season, renewal and the trophy case (OQ-48, Scott 2026-12-17).
 *
 * From mockups he picked (https://claude.ai/artifact/GPWLq8jvDQwvX4MAt1q8af):
 *
 *   - OffSeasonPage: a league two weeks past the Super Bowl. "Thanks for playing", the top
 *     3 and Past Champions, and nothing else - "it kind of locks for the off season". The
 *     profile and everything else is on the homepage.
 *   - WelcomeBack: once, the first time a manager opens a renewed league. Their team is
 *     simply back ("managers ... will just have their team renewed when they log back in").
 *   - TrophyCase: the numbers and one row per finished season, on My Account and on
 *     another player's card.
 *   - PlayerCard: another player's profile - "First L.", favourite team, bio, trophy case.
 *     Never an email or a whole last name.
 *
 * Every place and name here comes from the server (season_finishes), which wrote it at the
 * close with the same engine calls the Final Standings use - see src/engine/finishes.js.
 */

import { createContext, useContext, useEffect, useState } from "react";
import { lineupWords } from "../champ/board.js";
import { Clubs } from "./champClubs.jsx";
import { placeWord } from "../engine/index.js";
import { FAVORITE_TEAMS } from "../storage/profile.js";

const GAME_TAG = { season: "SEASON", table: "WEEKLY", lastdigit: "LAST DIGIT" };
const GAME_ACCENT = { season: "orange", table: "blue", lastdigit: "scarlet" };

/* ------------------------------------------------------------ player card -- */

/* Who opens another player's card: App provides it inside a league. Absent, names are
 * plain text, as they always were. */
const PlayerCardContext = createContext(null);
export const PlayerCardProvider = PlayerCardContext.Provider;
export const usePlayerCardOpener = () => useContext(PlayerCardContext);

export function PlayerCardSheet({ teamId, load, onClose }) {
  const [card, setCard] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(load(teamId)).then((r) => {
      if (cancelled) return;
      if (r?.ok) setCard(r);
      else setFailed(true);
    });
    return () => { cancelled = true; };
  }, [teamId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const p = card?.player;
  const fav = p?.favoriteTeam ? FAVORITE_TEAMS.find((t) => t.abbr === p.favoriteTeam) : null;
  const since = p?.since ? new Date(p.since).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : null;
  return (
    <div className="pp-overlay" onClick={onClose}>
      <div className="pp-overlay-card pp-settings" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Player">
        <button className="pp-overlay-x" onClick={onClose} aria-label="Close">x</button>
        {failed ? <p className="pp-sub">This player could not be loaded right now.</p>
          : !card ? <p className="pp-sub">Loading...</p>
            : (
              <>
                <div className="pp-me-card" style={{ background: "none", padding: 0, marginBottom: 4 }}>
                  <span className="pp-avatar pp-avatar-lg" aria-hidden="true">{p?.initials || "?"}</span>
                  <span className="pp-me-lines">
                    <h2 className="pp-h2" style={{ margin: 0 }}>{p?.name || card.team}</h2>
                    <span className="pp-sub">{card.team}{fav ? " - " + fav.name.split(" ").slice(-1)[0] + " fan" : ""}</span>
                    {since ? <span className="pp-sub">Playing since {since}</span> : null}
                    {p?.bio ? <span className="pp-sub">&quot;{p.bio}&quot;</span> : null}
                  </span>
                </div>
                {p ? <TrophyCase trophies={card.trophies} stats={card.stats} champ={card.champ} /> : <p className="pp-sub">Nobody holds this team right now.</p>}
              </>
            )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- trophies -- */

export function TrophyStats({ stats, withTitles = true }) {
  if (!stats) return null;
  return (
    <div className={"pp-stat-tiles" + (withTitles ? " pp-stat-tiles-4" : "")}>
      {withTitles ? <div className={"pp-stat-tile" + (stats.titles ? " pp-stat-tile-win" : "")}><strong>{stats.titles}</strong><span>{stats.titles === 1 ? "title" : "titles"}</span></div> : null}
      <div className="pp-stat-tile"><strong>{stats.best ? placeWord(stats.best) : "-"}</strong><span>best finish</span></div>
      <div className="pp-stat-tile"><strong>{stats.seasons}</strong><span>{stats.seasons === 1 ? "season" : "seasons"}</span></div>
      <div className="pp-stat-tile"><strong>{stats.weeksWon}</strong><span>Weekly weeks won</span></div>
    </div>
  );
}

/** The extra line on a trophy, per game. */
export function trophyLine(t) {
  const d = t.detail || {};
  if (t.game === "table") return (d.weeksWon ?? 0) + " " + ((d.weeksWon ?? 0) === 1 ? "week" : "weeks") + " won of " + (d.weeksPlayed ?? 0) + " played";
  if (t.game === "lastdigit") return (d.nflTeam ? "Held " + d.nflTeam + " - " : "") + (d.points ?? 0) + " points";
  if (t.champion && d.seasonPlace && d.seasonPlace !== 1) return placeWord(d.seasonPlace) + " after the regular season";
  return null;
}

export function TrophyCase({ trophies = [], stats = null, champ = null, withTitles = true, mine = false, empty = "No finished seasons yet - a season's finish lands here two weeks after the Super Bowl." }) {
  return (
    <div className="pp-settings-section">
      <TrophyStats stats={stats} withTitles={withTitles} />
      <div className="pp-label" style={{ marginTop: 10 }}>Trophy case</div>
      {/* Beat the Champ (Scott, 2026-12-22): the best score they ever had, win or lose. */}
      {champ ? (
        <div className="pp-trophy">
          <div className="pp-trophy-head">
            <strong>Personal best: {champ.score.toFixed(1)}</strong>
            <span className="pp-tag">BEAT THE CHAMP</span>
          </div>
          <span className="pp-sub">{lineupWords(champ.lineup)}</span>
          <Clubs best={champ.score} goals={mine} />
        </div>
      ) : null}
      {!trophies.length ? <p className="pp-sub" style={{ margin: 0 }}>{empty}</p> : trophies.map((t, i) => {
        const line = trophyLine(t);
        return (
          <div key={i} className={"pp-trophy" + (t.champion ? " pp-trophy-win" : "")}>
            <div className="pp-trophy-head">
              <strong>{t.champion ? t.year + " Champion" : t.year + " - " + placeWord(t.place) + " of " + t.of}</strong>
              <span className={"pp-tag pp-accent pp-accent-" + (GAME_ACCENT[t.game] || "gold")}>{GAME_TAG[t.game] || "SEASON"}</span>
            </div>
            <span className="pp-sub">{t.league} - {t.team}</span>
            {line ? <span className="pp-sub">{line}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------ off-season -- */

/** Past Champions, newest first. */
export function PastChampions({ champions }) {
  if (!champions?.length) return null;
  return (
    <div className="pp-card">
      <h3 className="pp-h3">Past Champions</h3>
      {champions.map((c, i) => (
        <div key={i} className="pp-offseason-row">
          <span>{c.year} - {c.team}</span>
          <span className="pp-sub">{c.owner || ""}</span>
        </div>
      ))}
    </div>
  );
}

export function OffSeasonPage({ state, isCommissioner, loadHistory, onHome }) {
  const [history, setHistory] = useState(null);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(loadHistory()).then((r) => { if (!cancelled && r?.ok) setHistory(r); });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const year = state?._meta?.seasonYear ?? history?.year ?? "";
  return (
    <div style={{ paddingTop: 14 }}>
      <div className="pp-card pp-offseason">
        <h2 className="pp-h2" style={{ fontSize: 26 }}>Thanks for playing</h2>
        <p style={{ margin: 0 }}>
          The {year} season is in the books. See you next season - the league can be renewed from June 1.
        </p>
        <p className="pp-sub" style={{ margin: "8px 0 0" }}>
          {isCommissioner
            ? "Renew it from My Leagues on the homepage once renewal opens. Your profile and trophy case are there too."
            : "Your profile and trophy case are on the homepage."}
        </p>
      </div>
      {history?.top?.length ? (
        <div className="pp-card">
          <h3 className="pp-h3">{year} Top 3</h3>
          {history.top.map((r, i) => (
            <div key={i} className={"pp-offseason-row" + (r.place === 1 ? " pp-offseason-first" : "")}>
              <span>{placeWord(r.place)} - {r.team}</span>
              <span className="pp-sub">{r.owner || ""}</span>
            </div>
          ))}
        </div>
      ) : null}
      <PastChampions champions={history?.champions} />
      <button type="button" className="pp-btn pp-btn-block pp-home-tap" onClick={onHome}>Back to the homepage</button>
    </div>
  );
}

/* ---------------------------------------------------------- welcome back -- */

const seenKey = (leagueId, year) => "pp-renewed-seen:" + leagueId + ":" + year;

/** Shown once per renewed season, the first time this browser opens it. */
export function welcomeBackDue(state, storage = typeof localStorage === "undefined" ? null : localStorage) {
  const meta = state?._meta;
  if (!meta?.renewedAt || !storage) return false;
  if ((state.weeklyResults || []).length) return false;
  try {
    return !storage.getItem(seenKey(meta.leagueId, meta.seasonYear));
  } catch {
    return false;
  }
}

export function markWelcomeBackSeen(state, storage = typeof localStorage === "undefined" ? null : localStorage) {
  try {
    storage?.setItem(seenKey(state._meta.leagueId, state._meta.seasonYear), "1");
  } catch {
    /* Private browsing: it shows again next time, which is harmless. */
  }
}

export function WelcomeBack({ state, team, lastDigit, onLeave, onClose }) {
  const year = state?._meta?.seasonYear;
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const leave = async () => {
    setBusy(true);
    setErr(null);
    const r = await onLeave();
    setBusy(false);
    if (!r?.ok) setErr(r?.error || "Could not leave the league.");
  };
  return (
    <div className="pp-overlay" onClick={onClose}>
      <div className="pp-overlay-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Welcome back">
        <button className="pp-overlay-x" onClick={onClose} aria-label="Close">x</button>
        <h2 className="pp-h2">{team ? "Welcome back, " + team.name : "Welcome back"}</h2>
        <p style={{ marginTop: 0 }}>
          The league is renewed for {year} and {team ? "your team is in" : "everyone is back"}. Standings start fresh, and last
          season&apos;s finish is in your trophy case on the homepage.
        </p>
        {lastDigit ? <p className="pp-sub">NFL teams are handed out fresh for {year} - yours arrives when the commissioner deals them.</p> : null}
        {onLeave ? (
          leaving ? (
            <p className="pp-sub">
              Leave the league for {year}? Your team goes, and your trophies stay with you.{" "}
              <button type="button" className="pp-btn" disabled={busy} onClick={() => setLeaving(false)}>Stay</button>{" "}
              <button type="button" className="pp-btn pp-btn-danger" disabled={busy} onClick={leave}>Leave league</button>
            </p>
          ) : (
            <p className="pp-sub">
              Sitting this one out? You can leave before the first week is dealt.{" "}
              <button type="button" className="pp-link" onClick={() => setLeaving(true)}>Leave the league</button>
            </p>
          )
        ) : null}
        {err ? <p className="pp-sub" style={{ color: "var(--danger)" }}>{err}</p> : null}
        <div className="pp-overlay-actions">
          <button type="button" className="pp-btn pp-btn-gold" onClick={onClose}>Let&apos;s go</button>
        </div>
      </div>
    </div>
  );
}
