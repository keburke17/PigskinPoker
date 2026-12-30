/* Pigskin Poker UI - player profiles (Scott, 2026-12-15).
 *
 * "when the game is played and people change their team names in the game, nobody can
 * tell who is who unless they know the teams name. it would be nice to see the team name
 * and maybe next to it the actual users first name."
 *
 * Three pieces, all drawn from mockups he picked
 * (https://claude.ai/artifact/As3jd4uXLsGNW4urojPndX):
 *
 *   - OwnerName: "Mike D." UNDER a team name (option A), wherever a team is listed. The
 *     names come from the database's pp_league_owner_names, for members only, and reach
 *     the screens through OwnerNamesContext - never through the league state, which the
 *     server rebuilds on every write and could not carry them.
 *   - WelcomeSeat: the one screen after sign-in. A first-timer gives a first and last
 *     name; someone arriving from an invite also names their team and picks colours on
 *     the same screen, then joins the league.
 *   - MyAccount: the person's own page - name, favourite team, a line about them, their
 *     leagues, sign out. Opened from the initials on the homepage and from Settings.
 *
 * Sign-in itself is unchanged: the emailed link, no password.
 */

import { playoffRoundName } from "../engine/index.js";
import { createContext, useContext, useEffect, useState } from "react";
import { BIO_MAX, FAVORITE_TEAMS, NAME_MAX, shortName } from "../storage/profile.js";
import { TrophyCase, usePlayerCardOpener } from "./offseason.jsx";
import { ColorGrid } from "./colorSchemes.jsx";

/* ------------------------------ names ---------------------------------- */

/* { byId: { teamId: "Mike D." }, byName: { "Blitz Brothers": "Mike D." } } */
const OwnerNamesContext = createContext({ byId: {}, byName: {} });
export const OwnerNamesProvider = OwnerNamesContext.Provider;

/** "Mike D." for a team's legacy id, or null. */
export function useOwnerName(teamId) {
  const names = useContext(OwnerNamesContext);
  return teamId && names && names.byId ? (names.byId[teamId] ?? null) : null;
}

/** Every owner's short name by team id ({} outside a league) - for the chat's @tags. */
export function useOwnerNames() {
  const names = useContext(OwnerNamesContext);
  return (names && names.byId) || {};
}

/** Build the provider's value from the id map and the league's teams. */
export function ownerNamesValue(byId, teams) {
  const byName = {};
  const shown = {};
  for (const t of teams ?? []) {
    const owner = t && byId ? byId[t.id] : null;
    if (!owner) continue;
    /* A team already called by its owner's name - the usual thing in Last Digit, where
     * the board line IS the player - would read "Dana K. (Dana K.)". Say it once. */
    if (sameName(t.name, owner)) continue;
    shown[t.id] = owner;
    if (t.name && !byName[t.name]) byName[t.name] = owner;
  }
  // Teams the league state has not got yet keep their name; nothing to compare it with.
  for (const id of Object.keys(byId || {})) if (!(teams ?? []).some((t) => t && t.id === id)) shown[id] = byId[id];
  return { byId: shown, byName };
}

const sameName = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/** The owner's short name on its own line under a team name. Nothing when unknown. */
export function OwnerName({ teamId, inline = false, tappable = false }) {
  const name = useOwnerName(teamId);
  const openCard = usePlayerCardOpener();
  if (!name) return null;
  /* OQ-48: on the standings and the Leaderboard the name opens that player's card and
   * trophy case. Only where it is not already inside another button. */
  if (tappable && openCard) {
    return (
      <button type="button" className={(inline ? "pp-owner-inline" : "pp-owner") + " pp-owner-tap"} onClick={() => openCard(teamId)}>
        {inline ? " (" + name + ")" : name}
      </button>
    );
  }
  return inline
    ? <span className="pp-owner-inline"> ({name})</span>
    : <span className="pp-owner">{name}</span>;
}

/**
 * An activity-log line with "(Mike D.)" after each team named in it. The log is stored
 * as text when the thing happens, so the names are added as it is drawn - which also
 * means a line written before profiles existed picks them up.
 *
 * Longest team name first, so "Blitz Brothers II" is never read as "Blitz Brothers".
 */
export function WithOwners({ text }) {
  const byName = (useContext(OwnerNamesContext) || {}).byName || {};
  const known = Object.keys(byName)
    .map((name) => ({ name, owner: byName[name] }))
    .sort((a, b) => b.name.length - a.name.length);
  if (!known.length || typeof text !== "string") return text ?? null;
  const parts = [];
  let rest = text;
  let key = 0;
  while (rest) {
    let best = null;
    for (const t of known) {
      const at = rest.indexOf(t.name);
      if (at >= 0 && (best == null || at < best.at)) best = { at, team: t };
    }
    if (!best) { parts.push(rest); break; }
    const end = best.at + best.team.name.length;
    parts.push(rest.slice(0, end));
    parts.push(<span key={key++} className="pp-owner-inline"> ({best.team.owner})</span>);
    rest = rest.slice(end);
  }
  return <>{parts}</>;
}

export function initialsOf(first, last) {
  const f = String(first ?? "").trim();
  const l = String(last ?? "").trim();
  return ((f[0] ?? "") + (l[0] ?? "")).toUpperCase() || "?";
}

/** What the Settings sheet's "About you" card shows. Null without a name. */
export function meCard(profile) {
  const short = shortName(profile?.firstName, profile?.lastName);
  if (!short) return null;
  const team = FAVORITE_TEAMS.find((t) => t.abbr === profile.favoriteTeam);
  return {
    short,
    initials: initialsOf(profile.firstName, profile.lastName),
    bio: profile.bio || "",
    teamWord: team ? team.name.split(" ").slice(-1)[0] : null,
  };
}

/* ---------------------------- the name fields --------------------------- */

function NameFields({ first, last, setFirst, setLast, idPrefix }) {
  return (
    <>
      <div className="pp-name-row">
        <div className="pp-field">
          <label className="pp-label" htmlFor={idPrefix + "-first"}>First name</label>
          <input id={idPrefix + "-first"} className="pp-input" autoComplete="given-name" maxLength={NAME_MAX}
            value={first} onChange={(e) => setFirst(e.target.value)} />
        </div>
        <div className="pp-field">
          <label className="pp-label" htmlFor={idPrefix + "-last"}>Last name</label>
          <input id={idPrefix + "-last"} className="pp-input" autoComplete="family-name" maxLength={NAME_MAX}
            value={last} onChange={(e) => setLast(e.target.value)} />
        </div>
      </div>
      {/* No "The league will see you as" card here (Scott, 2026-12-20): the line below
        * already says it, and at a glance the card read as "type your first name and last
        * initial". */}
      <p className="pp-sub" style={{ margin: "8px 0 0" }}>Other players see only the first letter of your last name, and never your email.</p>
    </>
  );
}

/* ----------------------------- WelcomeSeat ------------------------------ */

/**
 * @param {object} p
 * @param {boolean} p.needName       ask for first and last name
 * @param {object|null} p.profile    what we already know
 * @param {string|null} p.email
 * @param {object|null} p.team       { id, name } - the team just joined; null asks no team questions
 * @param {string|null} p.leagueName
 * @param {"season"|"weekly"|null} p.game  whose colours to offer; null offers none (Last Digit)
 * @param {string|null} p.colorScheme
 * @param {(id: string) => void} p.onPickColors
 * @param {(answers: {firstName, lastName, teamName}) => Promise<{ok, message?}>} p.onSubmit
 * @param {() => void} [p.onSkip]    only when the name cannot be saved here (an old database)
 * @param {boolean} [p.boardName]    Last Digit: the "team" is the player's line on the board,
 *                                   so it follows the name typed above until it is edited
 */
export function WelcomeSeat({ needName, profile, email, team, leagueName, game, colorScheme, onPickColors, onSubmit, onSkip = null, boardName = false, wantsNews = false }) {
  const [first, setFirst] = useState(profile?.firstName ?? "");
  const [last, setLast] = useState(profile?.lastName ?? "");
  const [teamName, setTeamName] = useState(team?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [teamEdited, setTeamEdited] = useState(false);
  /* "Email me when new leagues open" - unticked until they tick it (Scott, 2026-12-20), or
   * they came here by asking for exactly that ("Notify me", 2026-12-24). */
  const [news, setNews] = useState(wantsNews || profile?.newsEmails === true);
  useEffect(() => { if (team?.name) setTeamName((cur) => cur || team.name); }, [team?.name]);
  /* Last Digit: "Dana K." on the board, written as the name is typed - unless they have
   * typed one of their own in the box. */
  const typed = boardName && needName && !teamEdited ? shortName(first, last) : null;
  const shownTeamName = typed || teamName;

  const ready = (!needName || (first.trim() && last.trim())) && (!team || (typed || teamName).trim());
  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const r = await onSubmit({ firstName: first, lastName: last, teamName: shownTeamName.trim(), newsEmails: needName ? news : undefined });
    setBusy(false);
    if (r && r.ok === false) setError(r.message || "Could not save that - try again.");
  };

  const joining = !!team;
  return (
    <div className="pp-login-wrap">
      <form className="pp-login-card" onSubmit={submit}>
        <div className="pp-eyebrow">Week to Week</div>
        <h1 className="pp-h1" style={{ fontSize: 28, margin: "4px 0 6px" }}>Welcome to the league.</h1>
        <p className="pp-sub" style={{ marginTop: 0 }}>
          {joining && leagueName
            ? <>You are joining <strong>{leagueName}</strong>. {needName
              ? "Tell everyone who you are" + (boardName ? " - that is your name on the board." : game ? ", name your team, and pick your colors." : " and name your team.")
              : boardName ? "Check your name on the board." : game ? "Name your team and pick your colors." : "Name your team."}</>
            : "One quick thing before you jump in: tell everyone who you are. Team names change - your name doesn't."}
        </p>

        {needName ? (
          <div className="pp-seat-card">
            <div className="pp-seat-heading">About you</div>
            <NameFields first={first} last={last} setFirst={setFirst} setLast={setLast} idPrefix="seat" />
            <NewsTick checked={news} onChange={setNews} id="seat-news" />
          </div>
        ) : null}

        {joining ? (
          <div className="pp-seat-card">
            <div className="pp-seat-heading">{boardName ? "On the board" : "Your team"}{leagueName ? " in " + leagueName : ""}</div>
            <div className="pp-field">
              <label className="pp-label" htmlFor="seat-team">{boardName ? "Your name on the board" : "Team name"}</label>
              <input id="seat-team" className="pp-input" maxLength={40} value={shownTeamName}
                onChange={(e) => { setTeamEdited(true); setTeamName(e.target.value); }} />
              <p className="pp-sub" style={{ margin: "6px 0 0" }}>You can change it any time from Settings.</p>
            </div>
            {game ? (
              <div className="pp-field">
                <div className="pp-label">Your colors</div>
                <ColorGrid value={colorScheme} game={game} onPick={onPickColors} />
                <p className="pp-sub" style={{ margin: "6px 0 0" }}>Saved to your account, so your phone and computer match. Nobody else sees your colors.</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {email ? <p className="pp-sub" style={{ margin: "0 0 12px" }}>Signed in as <strong>{email}</strong>.</p> : null}
        {error ? <div className="pp-hint-bad" role="alert" style={{ marginBottom: 10 }}>{error}</div> : null}
        <button type="submit" className="pp-btn pp-btn-gold pp-btn-block" disabled={!ready || busy} style={{ minHeight: 48, fontSize: 16 }}>
          {busy ? "Saving..." : joining ? "Join the league" : "Get started"}
        </button>
        {needName ? <p className="pp-sub" style={{ textAlign: "center", margin: "10px 0 0" }}>Favorite team and a line about you can wait - they are in My Account.</p> : null}
        {onSkip ? (
          <button type="button" className="pp-btn pp-btn-ghost pp-btn-block" style={{ marginTop: 8 }} onClick={onSkip}>Not now</button>
        ) : null}
      </form>
    </div>
  );
}

/* The leagues-open tick box (Scott, 2026-12-20): on the first screen after sign-in and in
 * My Account. Off until ticked; one email on June 1, with its own unsubscribe link. */
export function NewsTick({ checked, onChange, id, disabled = false }) {
  return (
    <label className="pp-news-tick" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <strong>Email me when leagues open</strong>
        <span className="pp-sub">We'll also tell you when we launch a new game. Every email has an unsubscribe link.</span>
      </span>
    </label>
  );
}

/* ------------------------------ MyAccount ------------------------------- */

const MODE_BADGE = { season: "SEASON", table: "WEEKLY", lastdigit: "LAST DIGIT", playoffs: "PLAYOFFS" };

function leagueWhere(l) {
  if (l.seasonOver) return l.champion ? "Champion" : "Season over";
  const p = l.period;
  if (!p) return "Not started";
  if (l.game === "playoffs") return playoffRoundName(p.number);
  if (p.type === "playoff") return "Playoffs";
  return "Week " + (l.game === "table" && p.nflWeek ? p.nflWeek : p.number);
}

/**
 * The person's own page. An overlay, so it opens the same from the homepage and from
 * inside a league without a route of its own.
 */
export function MyAccount({ profile, trophies = null, email, leagues = [], listLeagues = true, onSave, onOpenLeague, onSignOut, onClose }) {
  const [first, setFirst] = useState(profile?.firstName ?? "");
  const [last, setLast] = useState(profile?.lastName ?? "");
  const [fav, setFav] = useState(profile?.favoriteTeam ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const [newsOn, setNewsOn] = useState(profile?.newsEmails === true);
  const [newsBusy, setNewsBusy] = useState(false);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const changed = first !== (profile?.firstName ?? "") || last !== (profile?.lastName ?? "") ||
    (fav || null) !== (profile?.favoriteTeam ?? null) || bio !== (profile?.bio ?? "");
  const ready = first.trim() && last.trim() && bio.length <= BIO_MAX;
  const save = async (e) => {
    e.preventDefault();
    if (!changed || !ready || busy) return;
    setBusy(true);
    setNote(null);
    const r = await onSave({ firstName: first, lastName: last, favoriteTeam: fav || null, bio });
    setBusy(false);
    setNote(r?.ok === false ? { bad: true, text: r.message || "Could not save that." } : { text: "Saved." });
  };

  const fullName = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ");
  const favTeam = FAVORITE_TEAMS.find((t) => t.abbr === profile?.favoriteTeam);
  const since = profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : null;
  const playing = leagues.filter((l) => !l.seasonOver).length;
  /* The trophy case counts every finished season, in leagues since left or deleted too
   * (OQ-48); before it loads, the leagues you are in now. */
  const titles = trophies?.stats ? trophies.stats.titles : leagues.filter((l) => l.champion).length;

  return (
    <div className="pp-overlay" onClick={onClose}>
      <div className="pp-overlay-card pp-settings" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="My Account">
        <button className="pp-overlay-x" onClick={onClose} aria-label="Close">x</button>
        <div className="pp-me-card" style={{ background: "none", padding: 0, marginBottom: 4 }}>
          <span className="pp-avatar pp-avatar-lg" aria-hidden="true">{initialsOf(profile?.firstName, profile?.lastName)}</span>
          <span className="pp-me-lines">
            <h2 className="pp-h2" style={{ margin: 0 }}>{fullName || "My Account"}</h2>
            <span className="pp-sub">
              {shortName(profile?.firstName, profile?.lastName) ? shortName(profile.firstName, profile.lastName) + " to other players" : "No name yet"}
              {favTeam ? " - " + favTeam.name.split(" ").slice(-1)[0] + " fan" : ""}
            </span>
            {since ? <span className="pp-sub">Playing since {since}</span> : null}
          </span>
        </div>

        <div className="pp-stat-tiles">
          <div className="pp-stat-tile"><strong>{leagues.length}</strong><span>{leagues.length === 1 ? "league" : "leagues"}</span></div>
          <div className="pp-stat-tile"><strong>{playing}</strong><span>playing now</span></div>
          <div className="pp-stat-tile"><strong>{titles}</strong><span>{titles === 1 ? "title" : "titles"}</span></div>
        </div>

        {trophies ? <TrophyCase trophies={trophies.trophies} stats={trophies.stats} champ={trophies.champ} withTitles={false} /> : null}

        {/* Not from inside a league (Scott, 2026-12-20): there the initials menu has Home
          * and the league name changes league, so a list here would be the homepage twice. */}
        {listLeagues && leagues.length ? (
          <div className="pp-settings-section">
            <div className="pp-label">My leagues</div>
            {leagues.map((l) => (
              <button key={l.id} type="button" className="pp-btn pp-btn-ghost pp-acct-league" onClick={() => onOpenLeague(l.id)}>
                <span className="pp-me-lines">
                  <strong>{l.name}</strong>
                  <span className="pp-sub">{(l.teamName || (l.role === "commissioner" ? "Commissioner" : "Manager")) + " - " + leagueWhere(l)}</span>
                </span>
                <span className="pp-tag">{MODE_BADGE[l.game] ?? "SEASON"}</span>
              </button>
            ))}
          </div>
        ) : null}

        <form className="pp-settings-section" onSubmit={save}>
          <div className="pp-label">Profile</div>
          <div className="pp-name-row">
            <div className="pp-field">
              <label className="pp-label" htmlFor="acct-first">First name</label>
              <input id="acct-first" className="pp-input" maxLength={NAME_MAX} value={first} onChange={(e) => { setFirst(e.target.value); setNote(null); }} />
            </div>
            <div className="pp-field">
              <label className="pp-label" htmlFor="acct-last">Last name</label>
              <input id="acct-last" className="pp-input" maxLength={NAME_MAX} value={last} onChange={(e) => { setLast(e.target.value); setNote(null); }} />
            </div>
          </div>
          <div className="pp-field">
            <label className="pp-label" htmlFor="acct-fav">Favorite NFL team (optional)</label>
            <select id="acct-fav" className="pp-select" value={fav} onChange={(e) => { setFav(e.target.value); setNote(null); }}>
              <option value="">None</option>
              {FAVORITE_TEAMS.map((t) => <option key={t.abbr} value={t.abbr}>{t.name}</option>)}
            </select>
          </div>
          <div className="pp-field">
            <label className="pp-label" htmlFor="acct-bio">A line about you (optional, {BIO_MAX} letters)</label>
            <textarea id="acct-bio" className="pp-textarea" rows={2} maxLength={BIO_MAX} value={bio} onChange={(e) => { setBio(e.target.value); setNote(null); }} />
          </div>
          <button type="submit" className="pp-btn pp-btn-gold pp-btn-block" disabled={!changed || !ready || busy}>{busy ? "Saving..." : "Save"}</button>
          {note ? <div className={note.bad ? "pp-hint-bad" : "pp-settings-note"} role="status" style={{ marginTop: 6 }}>{note.text}</div> : null}
        </form>

        <div className="pp-settings-section">
          <div className="pp-label">Email</div>
          <p style={{ margin: "0 0 4px" }}>{email}</p>
          <p className="pp-sub" style={{ margin: "0 0 10px" }}>You sign in with a link sent here. League emails can be turned off from the link at the bottom of any of them.</p>
          <NewsTick id="acct-news" checked={newsOn} disabled={newsBusy} onChange={async (on) => {
            setNewsOn(on);
            setNewsBusy(true);
            const r = await onSave({ newsEmails: on });
            setNewsBusy(false);
            if (r?.ok === false) { setNewsOn(!on); setNote({ bad: true, text: r.message || "Could not save that." }); }
          }} />
        </div>

        {onSignOut ? (
          <div className="pp-settings-section">
            <button type="button" className="pp-btn pp-btn-ghost pp-btn-block" onClick={onSignOut}>Sign out</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
