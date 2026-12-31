/* The front door, Phase 3d.
 *
 * Before multi-league there was one league and the app simply WAS it, so the first
 * screen could go straight to "which team are you". With leagues that are created and
 * joined, the first question changes, and the plan named three doors:
 *
 *   1. Sign in            - then your leagues. One league, go straight in.
 *   2. I have a code      - type the code FIRST. That is the texted-to-you flow, and
 *                           gating it behind a sign-in wall gets it abandoned.
 *   3. Create a league    - sign in, name it, and you are its commissioner.
 *
 * Door 2 leading before sign-in is the deliberate bit. Redemption still requires an
 * account - it mints a membership, and a membership belongs to a person - but the code
 * is what arrives in a text message, so it is what the screen asks for first.
 */

import { useEffect, useRef, useState } from "react";
import { ErrorBanner } from "./atoms.jsx";
import { TIME_ZONES, guessTimeZone } from "./timeZones.js";
import { DEFAULT_SCORING, LADDER, TABLE_SEATS_MAX, playoffFormatProblem, playoffPlanProblem, playoffRoundName } from "../engine/index.js";
import { dealDay } from "./dealDate.js";
import { ScoringFields, scoringToSave } from "./scoringFields.jsx";
import { StandingsLadderPicker, ladderPayload, ladderProblem } from "./standingsLadder.jsx";
import { PlayoffPicker, startingFormat } from "./playoffPicker.jsx";
import { PlayoffFormatPicker, StartRoundPicker, startingPlayoffFormat } from "./nflPlayoffs.jsx";
import { GamePreview } from "./gamePreview.jsx";
import { DealScreen, LastDigitScreen, PlayoffDealScreen, SchemeScreen, StandingsScreen, WeekScreen } from "./gamePreviewScreens.jsx";
import { CLOSED_HEAD, CLOSED_WORDS, gameDoor } from "./gameDoor.js";
import { ChampCard } from "./beatChamp.jsx";
import { CP } from "../engine/constants.js";
import { ChevronIcon, GAMES, GameIcon, TitleBall, accentForGame, badgeTone, iconForGame } from "./games.jsx";
import { gameName, leagueStatus, leagueSubtitle } from "./homeStatus.js";
import { initialsOf } from "./profile.jsx";
import { ordinal } from "./weeklyRecap.jsx";
import { shortName } from "../storage/profile.js";

/* "Friday, Jan 15" */
const dayWords = (iso, tz) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "short", day: "numeric" });

export function LandingScreen({
  account,
  leagues,
  scores = {},
  leaguesLoading,
  leaguesFailed = false,
  onRetryLeagues,
  initialCode = "",
  initialMode = null,
  onSignInWithEmail,
  onRedeemInvite,
  onCreateLeague,
  onOpenLeague,
  onSignOut,
  profile = null,
  onOpenAccount = null,
  siteAdmin = false,
  adminProblems = 0,
  adminFeedback = 0,
  adminChampFlags = 0,
  feedback = null,
  onOpenAdmin,
  onPreviewOpened = null,
  onPlayChamp = null,
  onChampBoard = null,
  loadChampBoard = null,
  onNotifyMe = null,
  initialNotify = false,
  justListed = false,
  now = Date.now(),
  loadStartWeeks,
  loadRenewal = null,
  onRenew = null,
  error,
  setError,
}) {
  // An invite link (/join/<code>) lands here with the code already in hand, so the
  // redeem door opens itself rather than making someone find it.
  const [openMode, setMode] = useState(initialCode ? "code" : initialMode);
  /* The sign-in card is for somebody signed out: it closes itself once they are in. */
  const mode = account && openMode === "signin" ? null : openMode;
  /* Signing in because they asked to hear when leagues open (Scott, 2026-12-24): the
   * emailed link then lands on /notify, which ticks the box for them (App.jsx). */
  const [forNews, setForNews] = useState(initialNotify);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState(initialCode);
  const [leagueName, setLeagueName] = useState("");
  /* Issue #75: a season or a table, chosen once. A table also needs its seats and a
   * name for the dealer's own team, because the dealer plays at it. */
  const [leagueMode, setLeagueMode] = useState("season");
  /* The league size (12, unless the commissioner wants a smaller game) - members, not
   * players a week, since 2026-12-16. The fill choice went with the line; the route still
   * takes one, so it is sent as the old default. */
  const [seats, setSeats] = useState(12);
  const fill = "line";
  const [myTeamName, setMyTeamName] = useState("");
  /* OQ-37, Last Digit: the week it starts in, and how teams are handed out. */
  const [startWeek, setStartWeek] = useState(() => nflWeekGuess());
  const [teamDraw, setTeamDraw] = useState("random");
  const [busy, setBusy] = useState(false);
  /* OQ-41 (Scott, 2026-11-30): a season names the NFL week it starts in and how many
   * teams it takes. The weeks on offer come from the server, which knows the schedule:
   * the earliest is the next week whose Tuesday 6am deal is still ahead. */
  const [startOptions, setStartOptions] = useState(null);
  const [seasonStartWeek, setSeasonStartWeek] = useState(null);
  const [maxTeams, setMaxTeams] = useState(12);
  /* The league's time zone (Scott, 2026-12-01) - what "Tuesday 6am" means for it.
   * Starts on the browser's own zone when it is one of the six. */
  const [tz, setTz] = useState(() => guessTimeZone());
  /* OQ-51 (Scott, 2026-12-20): a Full Season league's standings points and playoffs are
   * chosen here and fixed once Week 1 is dealt. The playoff week has NO default on
   * purpose - an unset week means no playoffs (OQ-16), so it is asked for, not assumed. */
  const [ladder, setLadder] = useState(LADDER.STANDARD);
  const [ladderCustom, setLadderCustom] = useState(null);
  const [playoffs, setPlayoffs] = useState({ startWeek: "", bracketSize: 4, advancement: [4, 2, 1] });
  /* OQ-55: Grab Bag - Playoffs. The league size and the teams left each round are one
   * choice, and there is no start week: it starts at the Wild Card round. */
  const [format, setFormat] = useState(() => startingPlayoffFormat(8));
  /* Which round it starts in: whichever is still open, the Wild Card first. */
  const poRounds = startOptions?.playoffs?.rounds?.length ? startOptions.playoffs.rounds : [{ number: 1, dealsAt: null }];
  const [poPicked, setPoPicked] = useState(null);
  const poStart = poRounds.some((r) => r.number === poPicked) ? poPicked : poRounds[0].number;
  const poDealsAt = (poRounds.find((r) => r.number === poStart) || {}).dealsAt;
  useEffect(() => setFormat((f) => startingPlayoffFormat(f[0], poStart)), [poStart]);
  /* Scoring, chosen here too (Scott, 2026-12-20), for both poker games. */
  const [scoring, setScoring] = useState(() => ({ ...DEFAULT_SCORING }));

  useEffect(() => {
    if (initialCode) { setCode(initialCode); setMode("code"); }
  }, [initialCode]);

  useEffect(() => {
    if (mode !== "create" || !account || !loadStartWeeks || (startOptions && startOptions.tz === tz && startOptions.forMode === leagueMode)) return;
    let cancelled = false;
    Promise.resolve(loadStartWeeks(tz)).then((r) => {
      if (cancelled) return;
      const allWeeks = r?.ok ? (r.weeks ?? []) : [];
      /* OQ-44 (Scott, 2026-12-09): a Full Season league may only start in Weeks 1-10
       * unless an admin is making it. The server says the cap (null for an admin) and
       * whether creation is closed; a Weekly table ignores both. */
      const publicLatest = r?.ok ? (r.publicLatest ?? null) : null;
      const capped = leagueMode === "season" && publicLatest != null;
      const weeks = capped ? allWeeks.filter((w) => w <= publicLatest) : allWeeks;
      setStartOptions({ weeks, dealsAt: r?.ok ? (r.dealsAt ?? {}) : {}, failed: !r?.ok, tz, publicLatest, closedMessage: r?.ok ? (r.closedMessage ?? null) : null, weeklyClosedMessage: r?.ok ? (r.weeklyClosedMessage ?? null) : null, offSeasonMessage: r?.ok ? (r.offSeasonMessage ?? null) : null, playoffs: r?.ok ? (r.playoffs ?? null) : null, forMode: leagueMode });
      /* A different zone can move the soonest week by one near Tuesday morning, so a
       * chosen week that is no longer on offer falls back to the soonest. */
      if (weeks.length) setSeasonStartWeek((w) => (w != null && weeks.includes(w) ? w : weeks[0]));
    });
    return () => { cancelled = true; };
  }, [mode, leagueMode, account, startOptions, tz]); // eslint-disable-line react-hooks/exhaustive-deps

  const signedIn = !!account;
  /* THE TOUR: the headline and the games' own screens. For a visitor, and for somebody
   * signed in who is not in a league yet - still deciding what to play (2026-12-24). Not
   * while the leagues are being read, or a member would see it flash past. */
  const tour = !signedIn || (leagues.length === 0 && !leaguesLoading && !leaguesFailed);
  /* OQ-44: closed to this person (never to an admin, never for a Weekly table), and the
   * last week a Last Digit game may start in. */
  /* OQ-48: before June 1 every game is closed, Weekly included. OQ-52: a Weekly league
   * closes to everybody once the Week 18 deal has gone out. */
  const closedMessage = leagueMode === "playoffs" ? (startOptions?.playoffs?.closedMessage ?? null) : startOptions?.offSeasonMessage
    ?? (leagueMode === "season" || leagueMode === "lastdigit" ? (startOptions?.closedMessage ?? null)
      : leagueMode === "table" ? (startOptions?.weeklyClosedMessage ?? null) : null);
  const ldLast = startOptions?.publicLatest ?? 18;
  const ldStart = Math.min(startWeek, ldLast);

  const listed = !!profile?.newsEmails;
  const anyClosed = GAMES.some((g) => g.mode && !gameDoor(g.mode, now).open);
  const signIn = (news) => { setForNews(news); setSent(false); setMode("signin"); setError(null); };
  const [notifyError, setNotifyError] = useState(null);
  const notify = async () => {
    if (!signedIn) { signIn(true); window.scrollTo?.(0, 0); return; }
    setNotifyError(null);
    const r = await onNotifyMe();
    if (r?.ok === false) setNotifyError(r.message || "That did not save - try again.");
  };

  const submitEmail = async () => {
    const r = await onSignInWithEmail(email, { forNews: mode === "signin" && forNews });
    if (r?.ok) setSent(true);
  };

  const redeem = async () => {
    setBusy(true);
    await onRedeemInvite(code, null);
    setBusy(false);
  };

  /* The season's own choices, checked here so the button says what is missing. */
  const adv = playoffs.advancement || [];
  /* "Week 4 rosters are dealt Tuesday, Sep 22 at 6am." (Scott, 2026-12-20). */
  const firstDay = dealDay(startOptions?.dealsAt, seasonStartWeek, tz);
  const firstDealWords = seasonStartWeek
    ? "Week " + seasonStartWeek + " rosters are dealt " + (firstDay ? firstDay + " at 6am." : "the Tuesday of that week at 6am.")
    : "Your first week is dealt on a Tuesday at 6am.";
  const seasonProblem = leagueMode !== "season" ? null
    : ladderProblem(ladder, ladderCustom, maxTeams)
      || (playoffs.startWeek === "" ? "Pick the week your playoffs start." : null)
      || playoffPlanProblem(playoffs.startWeek, adv)
      || (Number(playoffs.bracketSize) > maxTeams ? "More teams make the playoffs than the league holds." : null)
      || (adv[0] !== Number(playoffs.bracketSize) || adv[adv.length - 1] !== 1
        ? "Teams left each round has to open with " + playoffs.bracketSize + " and end at 1." : null);

  const create = async () => {
    setBusy(true);
    await onCreateLeague(
      leagueName,
      leagueMode === "table"
        ? { mode: "table", seats, fill, tz, startWeek: seasonStartWeek, teamName: myTeamName.trim() || null, scoring: scoringToSave(scoring) }
        : leagueMode === "playoffs"
          ? { mode: "playoffs", format, startRound: poStart, tz, teamName: myTeamName.trim() || null, scoring: scoringToSave(scoring) }
        : leagueMode === "lastdigit"
          ? { mode: "lastdigit", startWeek: ldStart, teamDraw, teamName: myTeamName.trim() || shortName(profile?.firstName, profile?.lastName) || null }
          : {
              teamName: myTeamName.trim() || null, startWeek: seasonStartWeek, maxTeams, tz,
              scoring: scoringToSave(scoring),
              standingsLadder: ladder,
              customLadder: ladderPayload(ladder, ladderCustom),
              playoffs: { startNflWeek: Number(playoffs.startWeek), bracketSize: Number(playoffs.bracketSize), advancement: playoffs.advancement },
            }
    );
    setBusy(false);
  };

  /* The League section's last two fields and the Scoring section, the same in both poker
   * games (Scott, 2026-12-20: "they should about mirror each other"). */
  const teamNameField = (placeholder) => (
    <div className="pp-field">
      <label className="pp-label" htmlFor="create-team-name">Your Team Name</label>
      <input id="create-team-name" className="pp-input" type="text" value={myTeamName} onChange={(e) => setMyTeamName(e.target.value)} placeholder={placeholder} />
    </div>
  );
  const timeZoneField = (
    <div className="pp-field">
      <label className="pp-label" htmlFor="league-time-zone">Time Zone</label>
      <select id="league-time-zone" className="pp-select" value={tz} onChange={(e) => setTz(e.target.value)}>
        {TIME_ZONES.map(([zone, label]) => (
          <option key={zone} value={zone}>{label}</option>
        ))}
      </select>
      <span className="pp-sub" style={{ display: "block", marginTop: 4 }}>
        When {leagueMode === "playoffs" ? "\"Friday 6am\" and \"Saturday 3am\"" : "\"Tuesday 6am\" and \"Thursday 3am\""} happen for your league. You can change it later.
      </span>
    </div>
  );
  const scoringSection = (
    <>
      <h4 className="pp-create-section">Scoring</h4>
      <ScoringFields cfg={scoring} onChange={setScoring} idPrefix="create-sc" />
      <p className="pp-sub" style={{ marginTop: 0 }}>You can change scoring later. A change starts with the next {leagueMode === "playoffs" ? "round" : "week"} dealt.</p>
    </>
  );

  return (
    <div className={"pp-login-wrap" + (mode ? "" : " pp-home-wrap")}>
      <div className={mode ? "pp-login-card" : "pp-home" + (tour ? "" : " pp-home-in")}>
        {/* THE HEADER (Scott, 2026-12-16, from the Week to Week mockups): the Crest and
          * the name on the left - no separate DUBS tag, the Crest's band carries it -
          * and your initials, the way into My Account (2026-12-15), on the right. */}
        <header className="pp-home-header">
          <h1 className="pp-home-brand">
            <TitleBall size={36} />
            <span className="pp-home-brand-name">Week to Week</span>
          </h1>
          {signedIn && onOpenAccount ? (
            <button type="button" className="pp-account-btn" onClick={onOpenAccount}
              aria-label={"My Account" + (shortName(profile?.firstName, profile?.lastName) ? " - " + shortName(profile.firstName, profile.lastName) : "")}
              title="My Account">
              {initialsOf(profile?.firstName, profile?.lastName)}
            </button>
          ) : null}
          {!signedIn && !mode ? (
            <button type="button" className="pp-btn pp-home-tap" onClick={() => signIn(false)}>Sign In</button>
          ) : null}
        </header>
        {signedIn ? (
          <div style={{ marginBottom: 16 }}>
            <div className="pp-eyebrow">{profile?.firstName ? "Welcome back, " + profile.firstName : "Welcome back"}</div>
            <p className="pp-sub" style={{ margin: "2px 0 0" }}>A fresh roster every week. Work the scheme, stack the dubs.</p>
          </div>
        ) : null}
        {justListed && !mode ? <p className="pp-home-listed" role="status"><strong>You're on the list.</strong> We'll email you when leagues open.</p> : null}

        {error ? <ErrorBanner message={error} onDismiss={() => setError(null)} /> : null}

        {/* THE HOMEPAGE (Scott, 2026-11-04 - "option A" on the design canvas).
          * Your leagues on top, each with its game's picture and what is happening in it
          * this week; then every game the site offers. Sleeper's shape, the site's look. */}
        {/* THE ADMIN CONSOLE'S DOOR, for Scott and Kyle only - nobody else is told it
          * exists. The count is the hourly checker's open problems (2026-11-30): the
          * console emails nobody, so this is where a broken league shows up. */}
        {signedIn && !mode && siteAdmin && onOpenAdmin ? (
          <button className={"pp-btn pp-btn-block pp-home-tap" + (adminProblems || adminFeedback || adminChampFlags ? " pp-admin-alarm" : "")} style={{ marginBottom: 14 }} onClick={onOpenAdmin}>
            Admin Console
            {adminProblems
              ? <> - <span className="pp-admin-count">{adminProblems}</span> problem{adminProblems === 1 ? "" : "s"}</>
              : null}
            {adminFeedback
              ? <> - <span className="pp-admin-count">{adminFeedback}</span> new feedback</>
              : null}
            {adminChampFlags
              ? <> - <span className="pp-admin-count">{adminChampFlags}</span> username{adminChampFlags === 1 ? "" : "s"} to check</>
              : null}
            {!adminProblems && !adminFeedback && !adminChampFlags ? " - all clear" : null}
          </button>
        ) : null}

        {signedIn && !mode && (
          <section className="pp-home-section">
            <h2 className="pp-h2 pp-home-h">My Leagues</h2>
            {leaguesFailed && leagues.length === 0 ? (
              <div className="pp-card pp-card-tight">
                <p className="pp-sub" style={{ margin: 0 }}>
                  <strong>Your leagues could not be loaded right now.</strong> They are not gone -
                  this is a problem reaching the server. Try again in a minute.
                </p>
                <button className="pp-btn pp-btn-sm" style={{ marginTop: 8 }} disabled={leaguesLoading} onClick={onRetryLeagues}>
                  {leaguesLoading ? "Trying..." : "Try Again"}
                </button>
              </div>
            ) : leaguesLoading && leagues.length === 0 ? (
              <p className="pp-sub">Looking for your leagues...</p>
            ) : leagues.length === 0 ? (
              <p className="pp-sub">
                You are not in a league yet. Start a game below, or redeem an invite someone sent you.
              </p>
            ) : (
              leagues.map((l) => (
                <div key={l.id}>
                  <LeagueRow league={l} score={l.closed ? null : scores[l.id]} onOpen={() => onOpenLeague(l.id)} />
                  {l.closed && l.role === "commissioner" && loadRenewal && onRenew ? (
                    <RenewStrip league={l} loadRenewal={loadRenewal} onRenew={onRenew} />
                  ) : null}
                </div>
              ))
            )}
            <button className="pp-btn pp-btn-ghost pp-btn-block pp-home-tap" onClick={() => { setMode("code"); setError(null); }}>
              Redeem an invite
            </button>
          </section>
        )}

        {/* BEAT THE CHAMP (Scott, 2026-12-22): something to play with no league and no
          * sign-in. First thing a visitor sees; under your own leagues once you have some. */}
        {!mode ? (
          <div className="pp-home-hero">
            {/* THE FRONT PAGE FOR A VISITOR (Scott, 2026-12-24, from the mockup): what this
              * is in one line, the quick game to get them playing, then the weekly game,
              * which is the one he wants people in. Once you are in a league, your leagues
              * come first and the pictures go: you know what it looks like. */}
            {tour ? (
              <div className="pp-home-pitch">
                <h2 className="pp-home-headline">Fantasy football with a new team every week.</h2>
                <p className="pp-home-copy">No draft. Everybody gets 12 random NFL players every Tuesday, makes one move, and the high score wins the week.</p>
              </div>
            ) : null}
            {onPlayChamp ? <ChampCard key={account ? "in" : "out"} onPlay={onPlayChamp} onBoard={onChampBoard} loadBoard={loadChampBoard} picture={tour} /> : null}
          </div>
        ) : null}

        {/* Shown signed out as well: a first-time visitor sees what there is to play
          * before being asked for an email. PLAY on a game opens its create screen, which
          * asks them to sign in if they have not. */}
        {!mode && (
          <GameList onPlay={(g) => { setLeagueMode(g.mode); setMode("create"); setError(null); }} onPreviewOpened={onPreviewOpened}
            pictures={tour} now={now} anyway={siteAdmin} onNotify={listed || (signedIn && !onNotifyMe) ? null : notify} />
        )}
        {!mode ? (
          <div className="pp-home-foot">
            {signedIn ? null : (
              <>
                {/* "As long as create an account is listed somewhere" (Scott, 2026-12-20). */}
                <button type="button" className="pp-pv-link pp-home-link" onClick={() => signIn(false)}>Sign in or create an account</button>
                <button type="button" className="pp-pv-link pp-home-link" onClick={() => { setMode("code"); setError(null); }}>I have an invite code</button>
              </>
            )}
            {!anyClosed ? null : listed ? (
              <p className="pp-sub" style={{ margin: 0 }}>You're on the list for when leagues open. Change it any time in My Account.</p>
            ) : signedIn && !onNotifyMe ? null : (
              <button type="button" className="pp-pv-link pp-home-link" onClick={notify}>Notify me when leagues open</button>
            )}
            {notifyError ? <div className="pp-hint-bad" role="alert">{notifyError}</div> : null}
          </div>
        ) : null}

        {/* LOG OUT LIVES HERE, and only here (Scott, 2026-11-04). Inside a league the
          * header's corner is Home, which brings you to this page still signed in; this is
          * the one place to actually sign out, set apart from the leagues so nobody taps it
          * meaning "go back". */}
        {signedIn && !mode && (
          <div className="pp-account-foot">
            <span className="pp-hint">Signed in as {account.email}</span>
            <button className="pp-btn pp-btn-sm pp-btn-ghost" onClick={onSignOut}>Log Out</button>
          </div>
        )}
        {/* The Feedback button, under Log Out's row and out of its corner (Scott, 2026-12-15). */}
        {signedIn && !mode ? feedback : null}

        {mode === "signin" && (
          <div className="pp-card">
            <h3 className="pp-h3">{forNews ? "Get An Email When Leagues Open" : "Sign In or Create Account"}</h3>
            {sent ? (
              <p className="pp-sub">
                Check your email - we sent a sign-in link to <strong>{email}</strong>. Open it on
                this device. The link works once, and this is now the ONLY one that will - any
                earlier email has just been cancelled.
              </p>
            ) : (
              <>
                <p className="pp-sub" style={{ marginBottom: 10 }}>{forNews
                  ? "New leagues open June 1. Type your email and tap the link we send, and you're on the list. It makes you a free account, with no password."
                  : "No password. We email you a link and you tap it. New here? The same link makes your account."}</p>
                <div className="pp-field">
                  <label className="pp-label">Email</label>
                  <input className="pp-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </div>
                <button className="pp-btn pp-btn-gold" disabled={!email.trim()} onClick={submitEmail}>Email Me A Link</button>
              </>
            )}
            <button className="pp-btn pp-btn-ghost pp-btn-sm" style={{ marginTop: 10 }} onClick={() => { setMode(null); setSent(false); }}>Back</button>
          </div>
        )}

        {mode === "code" && (
          <div className="pp-card">
            <h3 className="pp-h3">Redeem An Invite</h3>
            <div className="pp-field">
              <label className="pp-label">Invite Code</label>
              <input
                className="pp-input"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="ABCDEF-GHJKMNPQRS"
                style={{ fontFamily: "ui-monospace, Menlo, Consolas, monospace", letterSpacing: "0.06em" }}
              />
            </div>
            {signedIn ? (
              <>
                {/* No team name here since 2026-12-15: the "Welcome to the league" screen that
                  * follows asks it, with your colours, on one screen (Scott). */}
                <button className="pp-btn pp-btn-gold" disabled={!code.trim() || busy} onClick={redeem}>
                  {busy ? "Joining..." : "Join League"}
                </button>
              </>
            ) : (
              /* The code is kept in the box across sign-in, so nobody has to find the
                 text message again after tapping the magic link. */
              <>
                <div className="pp-hint">
                  Codes are per-person from here on, so we need to know who you are. Sign in
                  and this code will be waiting.
                </div>
                <div className="pp-field" style={{ marginTop: 8 }}>
                  <label className="pp-label">Email</label>
                  <input className="pp-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </div>
                {sent ? (
                  <p className="pp-sub">Check {email} for your sign-in link.</p>
                ) : (
                  <button className="pp-btn pp-btn-gold" disabled={!email.trim()} onClick={submitEmail}>Email Me A Link</button>
                )}
              </>
            )}
            <button className="pp-btn pp-btn-ghost pp-btn-sm" style={{ marginTop: 10 }} onClick={() => { setMode(null); setSent(false); }}>Back</button>
          </div>
        )}

        {mode === "create" && (
          <div className={"pp-card pp-accent pp-accent-" + accentForGame(leagueMode)}>
            <div className="pp-create-head">
              <span className="pp-game-badge"><GameIcon icon={iconForGame(leagueMode)} size={28} tone="gold" /></span>
              <h3 className="pp-h3" style={{ margin: 0 }}>New {gameName(leagueMode)}</h3>
            </div>
            {signedIn ? (
              <>
                {/* The game was picked on the homepage, so there is no Season / Table
                  * toggle here any more - Back is how you choose the other one. */}
                <p className="pp-sub" style={{ marginBottom: 10 }}>
                  {leagueMode === "season"
                    ? "The same teams every week, a standings table, and playoffs at the end."
                    : leagueMode === "playoffs"
                    ? (poStart === 2 ? "Three rounds, from Divisional weekend" : "Four rounds, from Wild Card weekend") + " to the Championship. New rosters every round, and the high scores go through."
                    : leagueMode === "lastdigit"
                      ? "Everyone holds one NFL team for the season and scores the last digit of its real score every week. Most points after Week 18 wins. Up to 32 players."
                      : "One week at a time. Players sit out a week whenever they like and keep their spot, and the league keeps a tally of weeks won. No playoffs."}
                </p>
                {closedMessage || leagueMode === "lastdigit" ? null : <h4 className="pp-create-section">League</h4>}
                {closedMessage ? null : <div className="pp-field">
                  <label className="pp-label">{leagueMode === "lastdigit" ? "Game Name" : "League Name"}</label>
                  <input className="pp-input" type="text" value={leagueName} onChange={(e) => setLeagueName(e.target.value)} placeholder={leagueMode === "table" ? "Tuesday Night League" : leagueMode === "lastdigit" ? "The Office Pool" : "The Sunday Boys"} />
                </div>}
                {closedMessage ? (
                  <div className="pp-card pp-card-tight" style={{ margin: "6px 0 10px" }}>
                    <p className="pp-sub" style={{ margin: 0 }}><strong>Closed for this season.</strong> {closedMessage}</p>
                    {onNotifyMe ? <NotifyMe on={!!profile?.newsEmails} onNotifyMe={onNotifyMe} /> : null}
                  </div>
                ) : leagueMode === "lastdigit" ? (
                  <>
                    <div className="pp-field">
                      <label className="pp-label" htmlFor="ld-start-week">Starts In</label>
                      <select id="ld-start-week" className="pp-select" value={ldStart} onChange={(e) => setStartWeek(Number(e.target.value))}>
                        {Array.from({ length: ldLast }, (_, i) => i + 1).map((w) => (
                          <option key={w} value={w}>
                            Week {w}{w < nflWeekGuess() ? " (already played)" : w === nflWeekGuess() ? " (this week)" : ""}
                          </option>
                        ))}
                      </select>
                      <span className="pp-sub" style={{ display: "block", marginTop: 4 }}>
                        Weeks before it are left off the board. A week already played fills in straight away from the real scores.
                      </span>
                    </div>
                    <div className="pp-field">
                      <label className="pp-label">How Teams Are Handed Out</label>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button type="button" className={"pp-btn pp-btn-sm" + (teamDraw === "random" ? " pp-btn-gold" : "")} aria-pressed={teamDraw === "random"} onClick={() => setTeamDraw("random")}>Random</button>
                        <button type="button" className={"pp-btn pp-btn-sm" + (teamDraw === "manual" ? " pp-btn-gold" : "")} aria-pressed={teamDraw === "manual"} onClick={() => setTeamDraw("manual")}>Individual draw</button>
                      </div>
                      <span className="pp-sub" style={{ display: "block", marginTop: 4 }}>
                        {teamDraw === "random"
                          ? "Once everyone has joined, you press Deal Teams and the app gives each player a team at random."
                          : "Once everyone has joined, you pick each player's team yourself - from a hat, a draft, however you like."}
                      </span>
                    </div>
                    <div className="pp-field">
                      <label className="pp-label">Your Name</label>
                      <input className="pp-input" type="text" value={myTeamName} onChange={(e) => setMyTeamName(e.target.value)} placeholder={shortName(profile?.firstName, profile?.lastName) || "Scott"} />
                    </div>
                  </>
                ) : leagueMode === "playoffs" ? (
                  <>
                    {teamNameField("The Commish")}
                    {timeZoneField}
                    <StartRoundPicker value={poStart} onChange={setPoPicked} rounds={poRounds} />
                    <div className="pp-card pp-card-tight" style={{ margin: "6px 0 10px" }}>
                      <p className="pp-sub" style={{ margin: 0 }}>
                        <strong>{playoffRoundName(poStart)} rosters are dealt {poDealsAt ? dayWords(poDealsAt, tz) : "the Friday of " + playoffRoundName(poStart) + " weekend"} at 6am.</strong>{" "}
                        Schemes are due Saturday at 3am, every round.
                      </p>
                      <p className="pp-sub" style={{ margin: "6px 0 0" }}>
                        It starts with whoever has joined, as long as there are at least 5. <strong>After that deal nobody else can join.</strong>
                      </p>
                    </div>
                    <h4 className="pp-create-section">Teams And Rounds</h4>
                    <PlayoffFormatPicker key={poStart} startRound={poStart} value={format} onChange={setFormat} idPrefix="create-po" />
                    {scoringSection}
                  </>
                ) : leagueMode === "table" ? (
                  <>
                    {/* Scott, 2026-12-01: a Weekly table picks its start week like a season. */}
                    <div className="pp-field">
                      <label className="pp-label" htmlFor="table-start-week">Starts In</label>
                      {startOptions?.weeks?.length ? (
                        <select id="table-start-week" className="pp-select" value={seasonStartWeek ?? ""} onChange={(e) => setSeasonStartWeek(Number(e.target.value))}>
                          {startOptions.weeks.map((w, i) => (
                            <option key={w} value={w}>Week {w}{dealDay(startOptions.dealsAt, w, tz, { short: true }) ? " - " + dealDay(startOptions.dealsAt, w, tz, { short: true }) : ""}{i === 0 ? " (the soonest)" : ""}</option>
                          ))}
                        </select>
                      ) : (
                        <p className="pp-sub">{startOptions?.failed ? "The NFL schedule could not be read - try again in a minute." : startOptions ? "There is no week left this season to start a table in." : "Reading the NFL schedule..."}</p>
                      )}
                      <span className="pp-sub" style={{ display: "block", marginTop: 4 }}>
                        {firstDealWords} New rosters every Tuesday at 6am. It starts with whoever is in - at least 2, or it starts a week later. People can join any time after, up to your league size.
                      </span>
                    </div>
                    <div className="pp-field">
                      <label className="pp-label" htmlFor="table-max-teams">Number Of Teams</label>
                      <select id="table-max-teams" className="pp-select" value={seats} onChange={(e) => setSeats(Number(e.target.value))}>
                        {Array.from({ length: TABLE_SEATS_MAX - 1 }, (_, i) => i + 2).map((n) => (
                          <option key={n} value={n}>{n} teams{n === TABLE_SEATS_MAX ? " (the most)" : ""}</option>
                        ))}
                      </select>
                      <span className="pp-sub">The most teams in your league, yours included. Players can sit out any week and keep their spot; a spot opens when a team leaves. You can change this later.</span>
                    </div>
                    {teamNameField("The House")}
                    {timeZoneField}
                    {scoringSection}
                  </>
                ) : (
                  <>
                    <div className="pp-field">
                      <label className="pp-label" htmlFor="season-start-week">Starts In</label>
                      {startOptions?.weeks?.length ? (
                        <select id="season-start-week" className="pp-select" value={seasonStartWeek ?? ""} onChange={(e) => setSeasonStartWeek(Number(e.target.value))}>
                          {startOptions.weeks.map((w, i) => (
                            <option key={w} value={w}>Week {w}{dealDay(startOptions.dealsAt, w, tz, { short: true }) ? " - " + dealDay(startOptions.dealsAt, w, tz, { short: true }) : ""}{i === 0 ? " (the soonest)" : ""}</option>
                          ))}
                        </select>
                      ) : (
                        <p className="pp-sub">{startOptions?.failed ? "The NFL schedule could not be read - try again in a minute." : startOptions ? "There is no week left this season to start a league in." : "Reading the NFL schedule..."}</p>
                      )}
                    </div>
                    <div className="pp-field">
                      <label className="pp-label" htmlFor="season-max-teams">Number Of Teams</label>
                      <select id="season-max-teams" className="pp-select" value={maxTeams} onChange={(e) => {
                        const n = Number(e.target.value);
                        setMaxTeams(n);
                        /* The playoffs and a custom ladder follow the team limit. */
                        if (playoffs.bracketSize > n) {
                          setPlayoffs({ startWeek: playoffs.startWeek, bracketSize: n, advancement: playoffs.startWeek === "" ? [n, 1] : startingFormat(n, playoffs.startWeek) });
                        }
                        if (ladderCustom) setLadderCustom(Array.from({ length: n }, (_, i) => ladderCustom[i] ?? "0"));
                      }}>
                        {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => (
                          <option key={n} value={n}>{n} teams{n === 12 ? " (the most)" : ""}</option>
                        ))}
                      </select>
                    </div>
                    {teamNameField("The Commish")}
                    {timeZoneField}
                    <div className="pp-card pp-card-tight" style={{ margin: "6px 0 10px" }}>
                      <p className="pp-sub" style={{ margin: 0 }}>
                        <strong>{firstDealWords}</strong> Every week after: new rosters Tuesday at
                        6am, schemes due Thursday at 3am (Wednesday at 3am in a week with a Wednesday
                        game).
                      </p>
                      <p className="pp-sub" style={{ margin: "6px 0 0" }}>
                        <strong>It starts with whoever has joined.</strong> If {maxTeams} is your
                        number and only some are in by then, the league starts anyway with those
                        teams - as long as there are at least 2. With fewer than 2 it starts a week
                        later. If you would rather wait for everyone, move the start
                        week later on your Commish tab any time before the first deal.
                      </p>
                      <p className="pp-sub" style={{ margin: "6px 0 0" }}>
                        <strong>Once {seasonStartWeek ? "Week " + seasonStartWeek : "the first week"} is dealt, nobody else can join.</strong>
                      </p>
                    </div>
                    <h4 className="pp-create-section">Standings Points</h4>
                    <div className="pp-field">
                      <StandingsLadderPicker
                        kind={ladder} custom={ladderCustom} places={maxTeams}
                        onChange={(k, c) => { setLadder(k); setLadderCustom(c); }}
                      />
                    </div>
                    <h4 className="pp-create-section">Playoffs</h4>
                    <PlayoffPicker value={playoffs} onChange={setPlayoffs} maxTeams={maxTeams} idPrefix="season-po" />
                    <p className="pp-sub" style={{ marginTop: 0 }}>
                      <strong>The standings points and playoffs are fixed once {seasonStartWeek ? "Week " + seasonStartWeek : "the first week"} is dealt.</strong>{" "}
                      Until then you can change them on your Commish tab.
                    </p>
                    {scoringSection}
                  </>
                )}
                {closedMessage ? null : (<>
                <div className="pp-hint">
                  {leagueMode === "table"
                    ? "You will be its commissioner, and you play in it too. Leagues are private - people join with an invite you send them."
                    : leagueMode === "lastdigit"
                      ? "You will be its commissioner, and you hold a team too. Then send one join link to everyone else - up to 32 players. Joining closes at kickoff. Games are private - only players can see them."
                      : "You will be its commissioner, and you play in it with a team of your own. Then send your invite link to everyone else - up to " + (leagueMode === "playoffs" ? format[0] : maxTeams) + " teams. New leagues are private - only members can see them."}
                </div>
                {seasonProblem ? <p className="pp-sub" style={{ marginTop: 8 }}>{seasonProblem}</p> : null}
                <button className="pp-btn pp-btn-gold" style={{ marginTop: 8 }} disabled={!leagueName.trim() || busy || ((leagueMode === "season" || leagueMode === "table") && !seasonStartWeek) || (leagueMode === "playoffs" && (!startOptions || startOptions.failed || !!playoffFormatProblem(format))) || !!seasonProblem} onClick={create}>
                  {busy ? "Creating..." : leagueMode === "lastdigit" ? "Create Game" : "Create League"}
                </button>
                </>)}
              </>
            ) : (
              <>
                <p className="pp-sub" style={{ marginBottom: 10 }}>
                  Sign in first - a league belongs to a person, so it needs to know who you are. No account yet? Your email makes one.
                </p>
                <div className="pp-field">
                  <label className="pp-label">Email</label>
                  <input className="pp-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </div>
                {sent ? (
                  <p className="pp-sub">Check {email} for your sign-in link.</p>
                ) : (
                  <button className="pp-btn pp-btn-gold" disabled={!email.trim()} onClick={submitEmail}>Email Me A Link</button>
                )}
              </>
            )}
            <button className="pp-btn pp-btn-ghost pp-btn-sm" style={{ marginTop: 10 }} onClick={() => { setMode(null); setSent(false); }}>Back</button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Roughly which NFL week it is, for the Last Digit start-week picker's default. Week 1
 * opens the Thursday after Labor Day (the first Monday of September) and each week runs
 * Tuesday to Monday. Only a default - the commissioner picks the week, and the server
 * checks it is 1 to 18. Exported for the test.
 */
export function nflWeekGuess(now = new Date()) {
  const year = now.getFullYear();
  const sept1 = new Date(year, 8, 1);
  const laborDay = new Date(year, 8, 1 + ((8 - sept1.getDay()) % 7));
  const tuesdayBefore = new Date(laborDay.getFullYear(), laborDay.getMonth(), laborDay.getDate() + 1);
  const week = Math.floor((now - tuesdayBefore) / (7 * 24 * 3600 * 1000)) + 1;
  return Math.min(Math.max(week, 1), 18);
}

/* Renew, under a closed league's row, for its commissioner (OQ-48, Scott 2026-12-17:
 * "it can be on the league homepage once everything is open on the my leagues section").
 * Asks the server whether renewal is open - it knows the dates and the schedule - and
 * shows nothing at all until it is. */
export function RenewStrip({ league, loadRenewal, onRenew }) {
  const [status, setStatus] = useState(null);
  const [asking, setAsking] = useState(false);
  const [week, setWeek] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve(loadRenewal(league.id)).then((r) => {
      if (cancelled || !r?.ok) return;
      setStatus(r);
      setWeek(r.earliest ?? null);
    });
    return () => { cancelled = true; };
  }, [league.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!status?.can) return null;
  const weeks = status.earliest == null ? [] : Array.from({ length: (status.latest ?? 10) - status.earliest + 1 }, (_, i) => status.earliest + i);
  const renew = async () => {
    setBusy(true);
    setProblem(null);
    const r = await onRenew(league.id, week);
    setBusy(false);
    if (!r?.ok) setProblem(r?.message || "Could not renew the league.");
  };
  return (
    <div className="pp-card pp-card-tight pp-renew">
      {!asking ? (
        <>
          <p className="pp-sub" style={{ margin: "0 0 8px" }}>The {status.year} season is open. Renew to bring everybody back.</p>
          <button type="button" className="pp-btn pp-btn-gold pp-btn-block pp-home-tap" onClick={() => setAsking(true)}>
            Renew for {status.year}
          </button>
        </>
      ) : (
        <>
          <p style={{ margin: "0 0 8px" }}>
            Start the {status.year} season? Every team comes back with its name. Standings start from zero, and{" "}
            {status.year - 1} stays in everyone&apos;s trophy case.
          </p>
          {weeks.length > 1 ? (
            <div className="pp-field">
              <label className="pp-label" htmlFor={"renew-week-" + league.id}>Starts in NFL week</label>
              <select id={"renew-week-" + league.id} className="pp-input" value={week ?? ""} onChange={(e) => setWeek(Number(e.target.value))}>
                {weeks.map((w) => <option key={w} value={w}>Week {w}</option>)}
              </select>
            </div>
          ) : null}
          {problem ? <p className="pp-sub" style={{ margin: "0 0 8px", color: "var(--danger)" }}>{problem}</p> : null}
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" className="pp-btn pp-home-tap" style={{ flex: 1 }} disabled={busy} onClick={() => setAsking(false)}>Not yet</button>
            <button type="button" className="pp-btn pp-btn-gold pp-home-tap" style={{ flex: 1 }} disabled={busy} onClick={renew}>
              {busy ? "Renewing..." : "Renew"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* One of your leagues: its game's picture, its name, who you are in it, and what is
 * happening this week. The whole row is the button - a 44px-plus target, unlike the
 * header pills OQ-8 is about. */
function LeagueRow({ league, score, onOpen }) {
  const status = leagueStatus(league);
  const stats = scoreStats(score);
  return (
    <button type="button" className="pp-home-row" onClick={onOpen}>
      <span className={"pp-league-badge pp-accent pp-accent-" + accentForGame(league.game)}>
        <GameIcon icon={iconForGame(league.game)} size={26} tone={badgeTone(accentForGame(league.game))} />
      </span>
      <span className="pp-home-row-text">
        <span className="pp-home-row-name">{league.name}</span>
        <span className="pp-home-row-sub">{leagueSubtitle(league)}</span>
        {status ? <span className="pp-home-row-status">{status}</span> : null}
      </span>
      {stats.length ? (
        <span className="pp-home-row-stats">
          {stats.map((st) => (
            <span key={st.label} className="pp-home-stat">
              <span className="pp-home-stat-num">{st.num}</span>
              <span className="pp-home-stat-label">{st.label}</span>
            </span>
          ))}
        </span>
      ) : null}
      <ChevronIcon />
    </button>
  );
}

/**
 * The two numbers on the right of a league row (Scott, 2026-12-16), from the
 * myLeagueScores route (server/homeScores.js). Exported for the test.
 *
 *   Full Season  this week's score, and your place in the season standings
 *   Weekly       this week's score, and the place it puts you this week
 *   Last Digit   your points, and your place
 *
 * A number that is not known yet - no week dealt, or not in this week's game - is left
 * off rather than shown as 0.
 */
export function scoreStats(score) {
  if (!score) return [];
  const place = (p) => (p.tied ? "T-" : "") + ordinal(p.place);
  const out = [];
  if (score.kind === "lastdigit") {
    out.push({ num: String(score.points), label: "points" });
    out.push({ num: place(score), label: "of " + score.of });
    return out;
  }
  /* OQ-55: this round's score while you are in it, and your place either way. */
  if (score.kind === "playoffs") {
    if (score.week) out.push({ num: String(score.week.score), label: "this round" });
    if (score.place) out.push({ num: ordinal(score.place), label: score.champion ? "champion" : score.alive ? "of " + score.of : "finished" });
    return out;
  }
  if (score.week) out.push({ num: String(score.week.score), label: "this week" });
  if (score.kind === "season" && score.standings) {
    out.push({ num: place(score.standings), label: "of " + score.standings.of + " overall" });
  } else if (score.kind === "table" && score.week) {
    out.push({ num: place(score.week), label: "of " + score.week.of + " this week" });
  }
  return out;
}

/* Every game on the site. A coming-soon game is drawn but is NOT a button: there is
 * nothing behind it to open yet (games.jsx says how one goes live). */
/* "Notify me when it opens" (Scott, 2026-12-20) on a closed game: ticks the same box
 * as My Account's "Email me when leagues open". One email on June 1, with its own
 * unsubscribe link (server/news.js). */
function NotifyMe({ on, onNotifyMe }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (on) {
    return <p className="pp-sub" style={{ margin: "8px 0 0" }}><strong>You're on the list.</strong> We'll email you when leagues open. Change it any time in My Account.</p>;
  }
  return (
    <>
      <button type="button" className="pp-btn pp-btn-sm pp-btn-gold" style={{ marginTop: 8, minHeight: 40 }} disabled={busy}
        onClick={async () => { setBusy(true); setError(null); const r = await onNotifyMe(); setBusy(false); if (r?.ok === false) setError(r.message || "That did not save - try again."); }}>
        {busy ? "Saving..." : "Notify me when it opens"}
      </button>
      {error ? <div className="pp-hint-bad" role="alert" style={{ marginTop: 6 }}>{error}</div> : null}
    </>
  );
}

/* A picture of the game under its card, drawn only once it is nearly on screen: the
 * sample league behind it takes a moment to deal, and most visitors start at the top. */
function Picture({ height, children }) {
  const box = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") { setNear(true); return undefined; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: "400px" });
    io.observe(box.current);
    return () => io.disconnect();
  }, []);
  return <div ref={box} style={{ minHeight: height }}>{near ? children : null}</div>;
}

/* The weekly game in three pictures, in the order a week happens. */
const WEEKLY_STEPS = [
  ["Tuesday, a new team", "Everybody in the league gets 12 random players.", <DealScreen key="deal" height={420} />],
  ["Make one move", "Block a player, steal one from a friend, or redraw.", <SchemeScreen key="scheme" height={420} />],
  ["High score wins", "Points come from the real games that weekend.", <WeekScreen key="week" height={420} />],
];
const CARD_PICTURES = {
  season: <StandingsScreen height={330} />,
  lastdigit: <LastDigitScreen height={330} />,
  playoffs: <PlayoffDealScreen height={330} />,
};

function GameList({ onPlay, onPreviewOpened, pictures, now, anyway, onNotify }) {
  /* "How it plays" on each card (Scott, 2026-12-20) - the real screens and the rules, for
   * visitors from an ad while Full Season and Last Digit are closed to new leagues.
   * Each open is counted for the admin console, never awaited. */
  const [previewing, setPreviewing] = useState(null);
  const openPreview = (g) => {
    setPreviewing(g);
    onPreviewOpened?.(g.mode);
  };
  const howTo = (g) => (
    <button type="button" className="pp-pv-link pp-home-link" onClick={() => openPreview(g)}>
      How it plays <span aria-hidden="true">{CP(0x203a)}</span>
    </button>
  );
  /* A closed game says so where its PLAY was (Scott, 2026-12-24). A site admin may still
   * start one, so theirs is a quiet link under the words everybody else sees. */
  const playOf = (g) => gameDoor(g.mode, now).open ? (
    <button type="button" className="pp-play-btn" aria-label={"Play " + g.name} onClick={() => onPlay(g)}>PLAY</button>
  ) : (
    <div className="pp-home-closed">
      <strong>{CLOSED_HEAD}</strong>
      <span>{CLOSED_WORDS}</span>
      {anyway ? <button type="button" className="pp-pv-link" onClick={() => onPlay(g)}>Start one anyway (admins)</button> : null}
    </div>
  );
  const weekly = GAMES.find((g) => g.mode === "table");
  /* Games you can start now come before closed ones - in January that is Playoffs. */
  const rank = (g) => (g.comingSoon ? 2 : gameDoor(g.mode, now).open ? 0 : 1);
  const others = GAMES.filter((g) => g !== weekly).sort((a, b) => rank(a) - rank(b));
  return (
    <>
      <section className={"pp-home-weekly pp-accent pp-accent-" + weekly.accent} aria-labelledby="home-weekly">
        <div className="pp-home-weekly-top">
          <div>
            <div className="pp-home-kicker"><span className="pp-game-badge"><GameIcon icon={weekly.icon} size={30} tone={badgeTone(weekly.accent)} /></span>The weekly game, with your friends</div>
            <h2 id="home-weekly" className="pp-home-big">{weekly.name}</h2>
            <p className="pp-home-copy">This is the league game. Get your group together, 2 to 12 players, and everybody gets a new team every week. Play the weeks you want, skip the ones you don't, and stack the dubs.</p>
          </div>
          <div className="pp-home-actions">{playOf(weekly)}{howTo(weekly)}</div>
        </div>
        {pictures ? (
          <ol className="pp-home-steps">
            {WEEKLY_STEPS.map(([head, text, picture], i) => (
              <li key={head}>
                <h3>{i + 1}. {head}</h3>
                <p>{text}</p>
                <Picture height={420}>{picture}</Picture>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
      <section className="pp-home-more" aria-labelledby="home-more">
        <h2 id="home-more" className="pp-home-big">More games</h2>
        <div className="pp-home-cards">
          {others.map((g) =>
            g.comingSoon ? (
              <div key={g.key} className="pp-home-game pp-home-game-soon">
                <div className="pp-home-game-top">
                  <span className="pp-game-badge pp-game-badge-soon"><GameIcon icon={g.icon} size={30} tone="dim" /></span>
                  <h3>{g.name}</h3>
                  <span className="pp-soon-tag">Coming soon</span>
                </div>
                <p>{g.blurb}</p>
              </div>
            ) : (
              <div key={g.key} className={"pp-home-game pp-accent pp-accent-" + (g.accent || "gold")}>
                <div className="pp-home-game-top">
                  <span className="pp-game-badge"><GameIcon icon={g.icon} size={30} tone={badgeTone(g.accent)} /></span>
                  <h3>{g.name}</h3>
                </div>
                <p>{g.blurb}</p>
                {g.great ? <span className="pp-game-great"><b>Great for</b>{g.great}</span> : null}
                {pictures ? <Picture height={330}>{CARD_PICTURES[g.mode]}</Picture> : null}
                <div className="pp-home-actions">{playOf(g)}{howTo(g)}</div>
              </div>
            )
          )}
        </div>
      </section>
      {previewing ? (
        <GamePreview game={previewing} onClose={() => setPreviewing(null)} onPlay={onPlay}
          closed={!gameDoor(previewing.mode, now).open} onNotify={onNotify} />
      ) : null}
    </>
  );
}
