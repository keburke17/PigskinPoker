/* Pigskin Poker - application root.
 *
 * Originally LegacyProject/PigskinPokerCode.jsx lines 2102-2529. The RENDER half is
 * unchanged from that file; what changed is everything above it.
 *
 * PHASE 1 replaced window.storage with a storage interface.
 * PHASE 2b replaced the write path. The artifact's `update(s => ...)` cloned and
 * re-saved the ENTIRE league on every change; each handler below now calls one named
 * operation that writes only what it touches. That is the fix for P1 (two people
 * editing at once silently clobbering each other) and P3 (a full league write per
 * keystroke). The mechanics live in hooks/useLeague.js and storage/writeQueue.js.
 *
 * DELIBERATELY UNCHANGED - see docs/DATA-MODEL.md "Do not change":
 *   - the refusal to silently start blank on a load error (the blocking screen below);
 *   - the save guarantee: aggressive saving, retries, and the status bar;
 *   - the commissioner-driven weekly flow.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { createStore } from "./storage/index.js";
import { viewLeagueId } from "./storage/types.js";
import { useRoute } from "./routing/useRoute.js";
import { DEFAULT_TAB, buildPath } from "./routing/index.js";
import { LandingScreen } from "./components/LandingScreen.jsx";
import { BeatTheChamp } from "./components/beatChamp.jsx";
import { FeedbackButton } from "./components/feedback.jsx";
import { previewVisitorId } from "./storage/previews.js";
import { pageOfRoute, sourceOf } from "./storage/traffic.js";
import { useLeague } from "./hooks/useLeague.js";
import {
  isNflPlayoffs,
  ICON,
  hostTitle,
  isLastDigit,
  isTable,
  leagueTimeZone,
  withLiveStats,
} from "./engine/index.js";
import { OneForOneNote, championshipAhead } from "./components/nflPlayoffs.jsx";
import { EmptyState, ErrorBanner } from "./components/atoms.jsx";
import { LoginScreen } from "./components/LoginScreen.jsx";
import { LeagueHomeTab } from "./components/LeagueHomeTab.jsx";
import { MyTeamTab } from "./components/MyTeamTab.jsx";
import { TeamSettingsSheet, colorSchemeClasses } from "./components/colorSchemes.jsx";
import { LeagueHeader } from "./components/leagueHeader.jsx";
import { RosterHubTab } from "./components/RosterHubTab.jsx";
import { ScoreboardTab } from "./components/ScoreboardTab.jsx";
import { RulesTab } from "./components/RulesTab.jsx";
import { WelcomeOverlay } from "./components/WelcomeOverlay.jsx";
import { isBrandNewLeague, wednesdayBanner } from "./components/guidance.js";
import { hasBeenWelcomed, hasSeenPlayoffIntro, hasSeenRecap, markPlayoffIntroSeen, markRecapSeen, markWelcomed } from "./storage/firstRun.js";
import { PlayoffBanner, PlayoffIntro } from "./components/playoffs.jsx";
import { readWaitingHands, saveWaitingHands } from "./storage/champRecord.js";
import { readColorScheme, saveColorScheme } from "./storage/colorScheme.js";
import { hasName } from "./storage/profile.js";
import { MyAccount, OwnerNamesProvider, WelcomeSeat, initialsOf, ownerNamesValue } from "./components/profile.jsx";
import { ChatTab, PlayerChatterProvider, chatUnreadCount, useChat } from "./components/chat.jsx";
import {
  OffSeasonPage, PlayerCardProvider, PlayerCardSheet, WelcomeBack, markWelcomeBackSeen, welcomeBackDue,
} from "./components/offseason.jsx";
import { RecapReminder, WeeklyRecap } from "./components/weeklyRecap.jsx";
import { NoSchemeTicket, ResultStrip, SchemeTicket, schemesOpenFor } from "./components/schemeTicket.jsx";
import { CommissionerTab } from "./components/commissioner.jsx";
import { MySeatCard, seatCardOnTop } from "./components/table.jsx";
import { AdminScreen } from "./components/AdminScreen.jsx";
import { GoalpostIcon, TitleBall } from "./components/games.jsx";
import { LeagueTracker, ModeBadge } from "./components/leagueTracker.jsx";
import {
  LastDigitBoardTab,
  LastDigitCommishTab,
  LastDigitRulesTab,
  LastDigitScheduleTab,
  useLastDigitGames,
} from "./components/lastDigit.jsx";
import { useFreshVersion } from "./hooks/useFreshVersion.js";
import { useLiveStats } from "./hooks/useLiveStats.js";
import { useScreenTime } from "./hooks/useScreenTime.js";



/* THE HOMEPAGE WEARS BLACK AND TURF GREEN for everyone (Scott, 2026-12-16), whatever
 * colours a person picked inside their leagues - and so does the name screen that comes
 * before it. It is the Black & Green scheme, which is also both poker games' default. */
const HOME_THEME = " sn-theme sn-c-black-green";

export default function App() {
  /* THE URL DECIDES WHICH LEAGUE, from Phase 3d.
   *
   * The store is built once with whatever league the initial URL named. Moving between
   * leagues afterwards goes through store.setLeagueId + retryLoad rather than a new
   * store, so the realtime channel and the write queue are not torn down and rebuilt on
   * every navigation. */
  const [route, go] = useRoute();
  const routeLeagueId = route.name === "league" ? route.leagueId : null;
  const store = useMemo(() => createStore(undefined, { leagueId: routeLeagueId }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const league = useLeague(store);

  const {
    view: state,
    identity,
    setIdentity,
    loading,
    loadFailed,
    noLeague,
    loadErrorDetail,
    retryLoad,
    saveState,
    conflict,
    dismissConflict,
    opError,
    dismissOpError,
    ops,
  } = league;

  /* An old copy of the site kept by a phone reloads itself onto the new one when it
   * comes back into view - but never with a save still on its way (Scott, 2026-11-05,
   * "I still see Log Out until I refresh"). src/hooks/useFreshVersion.js. */
  /* Nor in the middle of a Beat the Champ game, which lives only on the page. */
  useFreshVersion(() => saveState.status !== "saving" && saveState.status !== "error" && route.name !== "champ");

  /* OQ-37: a Last Digit game's NFL scores, read only inside one and only once somebody is
   * signed in to it. Up here with the other hooks because the render below returns early. */
  const lastDigitData = useLastDigitGames(store, !!state && isLastDigit(state) && !!identity.role);
  /* OQ-42: live, unofficial in-game numbers, for a league that opted in. `liveState` is
   * a COPY with them in the blank slots, for the Scoreboard, My Team and this week's
   * Rosters (grid and full) to DRAW - every other screen, and every write, keeps using
   * `state`. See src/engine/live.js. */
  const live = useLiveStats(store, state && !isLastDigit(state) && identity.role ? state : null);
  /* League chat (OQ-49): one feed and one Realtime channel for the Chat tab and its red
   * count. Members only - a visitor to a public league has no chat. */
  const chat = useChat(store, route.name === "league" ? route.leagueId : null, !!state && !!identity.role);
  const liveState = useMemo(() => (state && live ? withLiveStats(state, live) : state), [state, live]);
  /* Which week the Schedule tab opens on - set by the board's "Full schedule" link so it
   * lands on the week you were looking at. */
  const [scheduleWeek, setScheduleWeek] = useState(null);

  /* Why the last magic link failed, if it did - captured on the first render so that
   * dismissing the banner does not bring it straight back. */
  const [linkError] = useState(() => store.getAuthLinkError?.() ?? null);
  const [loginError, setLoginError] = useState(linkError);
  /* The tab lives in the URL now, so it is shareable and the back button works - which
   * is the whole of what P6 was about. Local state would immediately disagree with the
   * address bar the first time someone pressed back. */
  const tab = route.name === "league" ? route.tab : DEFAULT_TAB;
  const setTab = (next) => go({ name: "league", leagueId: routeLeagueId ?? store.getLeagueId?.(), tab: next });
  /* Which sub-tab League opens on. Only the week card's "All weeks" link sets it, so
   * that link can land on the activity log rather than dropping you on the standings and
   * making you find it (OQ-20). It stays OUT of the URL deliberately: TABS is the
   * shareable unit, and adding sub-tabs to the route means every League link carries one.
   * LeagueHomeTab reads it once, at mount, so it is keyed below - without the key,
   * pressing the League pill while already on League would leave you where you were. */
  const [leagueSub, setLeagueSub] = useState(null);
  /* The Week screen's tab and week, and the team opened from it (OQ-54). Held here because
   * opening a roster leaves the Week screen, and Back has to land where you were. Each
   * carries its league, so switching leagues starts clean. Pressing any tab clears both. */
  const [weekView, setWeekView] = useState(null);
  const [rosterPeek, setRosterPeek] = useState(null);
  const thisLeague = (v) => (v && v.leagueId === routeLeagueId ? v : null);
  const goToTab = (next) => { setLeagueSub(null); setRulesOpen(null); setWeekView(null); setRosterPeek(null); setTab(next); };
  const openTeamRoster = (teamId, period, from) => {
    setWeekView({ ...from, leagueId: routeLeagueId });
    setRosterPeek({ teamId, period, backTo: from.tab === "activity" ? "Activity" : "the Scoreboard", leagueId: routeLeagueId });
    setTab("hub");
    window.scrollTo(0, 0);
  };
  const closeTeamRoster = () => { setRosterPeek(null); setTab("results"); window.scrollTo(0, 0); };
  const goToActivity = () => { setLeagueSub("activity"); setTab("home"); };
  const goToPlayoffRules = () => { setRulesOpen("playoffs"); setTab("rules"); };
  const goToFinalStandings = () => { setLeagueSub("final"); setTab("home"); };
  /* The signed-in ACCOUNT, if there is one. Separate from `identity` on purpose:
   * identity is "what may this device do here", which a join code can answer on its
   * own; this is "who is the person", which only an account can. */
  const [account, setAccount] = useState(null);
  const [accountChecked, setAccountChecked] = useState(false);
  /* Screen time for the admins' Usage tab (2026-12-19): signed-in people only, the
   * homepage and the tabs of a league they are in. src/hooks/useScreenTime.js. */
  useScreenTime(
    store,
    !account ? null : route.name === "landing" ? "homepage" : route.name === "league" && identity.role ? tab : null,
    route.name === "league" ? route.leagueId : null,
  );

  /* Pick up an account session on load - either restored from a previous visit, or
   * just arrived from a magic link, which the Supabase client strips out of the URL.
   *
   * The ROLE is asked of the server rather than remembered locally. A join code answers
   * "which team" by itself, because the code was for exactly one team; an account is
   * just a person until league_members is consulted, and that answer is the server's to
   * give. Getting this wrong would mean a stale localStorage identity deciding what UI
   * someone sees. */
  useEffect(() => {
    let cancelled = false;
    /* Not known yet - and this effect re-runs whenever the league in the URL changes, so
     * the flag has to go back to false each time. Left true from the first resolution, it
     * cannot say "still asking", which is what let the render below read an unanswered
     * question as a signed-out visitor and flash the sign-in screen on the way into a
     * league. */
    setAccountChecked(false);
    (async () => {
      try {
        const acct = await store.getAccount();
        if (cancelled) return;
        setAccount(acct);
        if (!acct) {
          /* A definite answer: no account, so no role. A role left in localStorage by a
           * previous visit is not evidence of one. */
          setIdentity({ role: null, teamId: null });
        } else if (store.whoami) {
          let me = await store.whoami();
          if (cancelled) return;

          /* An account with no membership in this league is correctly nobody here, and
           * gets the sign-in screen rather than a role. A call minting a membership
           * from a join-code session held on the same device used to sit at this point;
           * codes are gone, and an invitation is the only way in. */
          if (me?.ok && me.role) setIdentity({ role: me.role, teamId: me.teamId ?? null });
          /* "You are nobody HERE" has to CLEAR a role, because identity is one
           * localStorage key rather than one per league: a commissioner of another
           * league would otherwise walk in still holding the panel. Only on a definite
           * answer - a server error leaves what we had rather than signing someone out
           * over a blip. */
          else if (me?.ok) setIdentity({ role: null, teamId: null });
        }
      } catch {
        /* Offline, or auth unreachable. This must never block the app from rendering -
         * it just means no account was detected, and the sign-in screen is shown. */
      } finally {
        if (!cancelled) setAccountChecked(true);
      }
    })();
    return () => { cancelled = true; };
  }, [store, setIdentity, routeLeagueId]);

  /* Following the URL to another league. Reuses the store rather than rebuilding it, so
   * the realtime channel and write queue survive the move. */
  useEffect(() => {
    if (!routeLeagueId || !store.setLeagueId) return;
    if (store.setLeagueId(routeLeagueId)) retryLoad();
  }, [routeLeagueId, store, retryLoad]);

  /* Which leagues am I in. The landing page lists them, and since 2026-10-28 the league
   * switcher in the header does too, so it is read inside a league as well - it used to
   * be skipped there, which left Log Out as the only way to another league.
   *
   * Keyed on route.name, not the league id, so moving from one league to the next does
   * not re-ask; arriving back at the landing page does, which is what picks up a league
   * just created or joined. */
  const [myLeagues, setMyLeagues] = useState([]);
  const [leaguesLoading, setLeaguesLoading] = useState(false);
  /* 2026-12-01: when this read failed, the homepage said "You are not in a league yet"
   * - and on the morning the server was down, Scott and Kyle both read that as every
   * league deleted. A failed read now SAYS it failed, and the list it had is kept. */
  const [leaguesFailed, setLeaguesFailed] = useState(false);
  const [leaguesTry, setLeaguesTry] = useState(0);
  useEffect(() => {
    if (!account) { setMyLeagues([]); setLeaguesFailed(false); return; }
    let cancelled = false;
    setLeaguesLoading(true);
    Promise.resolve(store.myLeagues())
      .then((r) => {
        if (cancelled) return;
        if (r?.ok) { setMyLeagues(r.leagues ?? []); setLeaguesFailed(false); }
        else setLeaguesFailed(true);
      })
      .catch(() => { if (!cancelled) setLeaguesFailed(true); })
      .finally(() => { if (!cancelled) setLeaguesLoading(false); });
    return () => { cancelled = true; };
  }, [route.name, account, store, leaguesTry]);

  /* YOUR SCORE AND PLACE on each homepage row (Scott, 2026-12-16). A second read, after
   * the list: it hydrates each league, so the list must never wait on it, and a failure
   * only leaves the rows without numbers. Not asked inside a league - the switcher there
   * lists leagues but shows no scores. */
  const [myScores, setMyScores] = useState({});
  useEffect(() => {
    if (!account || route.name === "league" || !store.myLeagueScores) { if (!account) setMyScores({}); return; }
    let cancelled = false;
    Promise.resolve(store.myLeagueScores())
      .then((r) => { if (!cancelled && r?.ok) setMyScores(r.scores ?? {}); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [route.name, account, store, leaguesTry]);

  /* SITE ADMIN, issue #40. A role that is not a league role - see server/auth.js.
   *
   * Asked of the server for the signed-in account and nothing else: the client is told
   * whether IT is an admin, never who the admins are. `null` means "not asked yet",
   * which is why this is not a plain boolean - the difference between "no" and "do not
   * know" is what stops the Admin pill flickering into view on every load.
   *
   * Re-asked whenever the account changes, and cleared on sign-out, for the same reason
   * `identity` is: a stale yes left in a variable is a screen someone should not see. */
  const [siteAdmin, setSiteAdmin] = useState(null);
  /* How many problems the hourly checker has open, for the count on the Admin button -
   * the console's only alarm, since it emails nobody (Scott, 2026-11-30). Re-asked on
   * every move between screens, which is often enough for something checked hourly. */
  const [adminProblems, setAdminProblems] = useState(0);
  /* And the Feedback tab's notes nobody has marked done (2026-12-15). */
  const [adminFeedback, setAdminFeedback] = useState(0);
  /* And chat messages a member reported (OQ-49, 2026-12-17). */
  const [adminChatReports, setAdminChatReports] = useState(0);
  /* And Beat the Champ usernames that look doubtful (2026-12-23). */
  const [adminChampFlags, setAdminChampFlags] = useState(0);
  useEffect(() => {
    if (!accountChecked) return;
    if (!account) { setSiteAdmin(false); setAdminProblems(0); setAdminFeedback(0); setAdminChatReports(0); setAdminChampFlags(0); return; }
    let cancelled = false;
    store.adminWhoami?.()
      .then((r) => {
        if (cancelled) return;
        setSiteAdmin(!!(r?.ok && r.admin));
        setAdminProblems(r?.ok && r.admin ? (r.openProblems ?? 0) : 0);
        setAdminFeedback(r?.ok && r.admin ? (r.newFeedback ?? 0) : 0);
        setAdminChatReports(r?.ok && r.admin ? (r.chatReports ?? 0) : 0);
        setAdminChampFlags(r?.ok && r.admin ? (r.champFlags ?? 0) : 0);
      })
      .catch(() => { if (!cancelled) setSiteAdmin(false); });
    return () => { cancelled = true; };
  }, [account, accountChecked, store, route.name]);

  /* The coach list. Only read on the admin route, and only by an admin - the operation
   * refuses anybody else, so this is about not making a pointless request rather than
   * about safety. */
  const [coaches, setCoaches] = useState(null);
  const [adminError, setAdminError] = useState(null);
  useEffect(() => {
    if (route.name !== "admin" || route.section !== "coaches" || !siteAdmin) return;
    let cancelled = false;
    store.listCoaches?.().then((r) => {
      if (cancelled) return;
      if (r?.ok) { setCoaches(r); setAdminError(null); }
      else setAdminError(r?.message || "Could not read the coach list.");
    });
    return () => { cancelled = true; };
  }, [route.name, route.section, siteAdmin, store]);

  /* Both writes return the WHOLE list back, so the screen re-renders from what the
   * server actually holds rather than from what the client hoped it wrote. */
  const onSetCoach = async (team, name) => {
    const r = await store.setCoach?.(team, name);
    if (r?.ok) { setCoaches(r); setAdminError(null); } else setAdminError(r?.message || "That did not save.");
    return r;
  };
  const onSyncCoaches = async () => {
    const r = await store.syncCoaches?.();
    if (r?.ok) { setCoaches(r); setAdminError(null); } else setAdminError(r?.message || "That did not run.");
    return r;
  };

  const onOpenLeague = (id) => go({ name: "league", leagueId: id, tab: DEFAULT_TAB });

  /* Invites, for the commissioner panel. Loaded only when that tab is open - it is an
   * administrative list, not something the weekly flow needs. */
  /* Dismissed in THIS session. The durable half of the answer lives in
   * src/storage/firstRun.js; this is what makes the card disappear the instant someone
   * presses the x, without waiting on a re-read. Declared up here with the other state
   * because the render below has early returns and hooks cannot sit after them. */
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  /* Your Colors (Scott, 2026-11-16): this person's own colour scheme for each poker game,
   * remembered on this device. Only the root's class reads it. The gear beside the team
   * name opens the sheet that sets it (and renames the team). */
  const [colorSchemes, setColorSchemes] = useState(() => ({ season: readColorScheme("season"), weekly: readColorScheme("weekly") }));
  /* Since 2026-12-15 the pick follows the ACCOUNT (Scott): kept on this device as before,
   * so the page draws in the right colours before the profile arrives, and saved to the
   * profile so the next device picks it up. */
  const pickColorScheme = (game, id) => {
    saveColorScheme(game, id);
    setColorSchemes((cur) => ({ ...cur, [game]: id }));
    store.saveProfile?.({ colorSchemes: { [game]: id } });
  };

  /* PLAYER PROFILES (Scott, 2026-12-15). `undefined` while asking, `null` when it cannot
   * be read (signed out, or a database without the profile columns yet - then nobody is
   * stopped for a name they could not save). */
  const [profile, setProfile] = useState(undefined);
  const [accountOpen, setAccountOpen] = useState(false);
  /* OQ-48: your trophy case, read when My Account opens; another player's card; and the
   * welcome-back card on a renewed league, closed for this visit. */
  const [trophies, setTrophies] = useState(null);
  const [playerCardFor, setPlayerCardFor] = useState(null);
  const [welcomeBackClosed, setWelcomeBackClosed] = useState(false);
  useEffect(() => {
    if (!accountOpen || !store.myTrophies) return;
    let cancelled = false;
    Promise.resolve(store.myTrophies()).then((r) => { if (!cancelled && r?.ok) setTrophies(r); });
    return () => { cancelled = true; };
  }, [accountOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Whose profile has been read. `profile` is null both before the read and when there is
   * none, and /notify below has to tell the two apart. */
  const [profileOf, setProfileOf] = useState(null);
  useEffect(() => {
    if (!account) { setProfile(account === null ? null : undefined); return; }
    let cancelled = false;
    Promise.resolve(store.getProfile?.()).then((p) => {
      if (cancelled) return;
      setProfile(p ?? null);
      setProfileOf(account);
      /* The account's colours win over this device's, and are copied down to it. */
      const saved = p?.colorSchemes ?? {};
      for (const game of ["season", "weekly"]) if (saved[game]) saveColorScheme(game, saved[game]);
      if (saved.season || saved.weekly) setColorSchemes((cur) => ({ ...cur, ...saved }));
    }).catch(() => { if (!cancelled) { setProfile(null); setProfileOf(account); } });
    return () => { cancelled = true; };
  }, [account, store]);
  const saveMyProfile = async (fields) => {
    const r = await store.saveProfile?.(fields);
    if (r?.ok) {
      setProfile(r.profile);
      setOwnerNamesTry((n) => n + 1);
    }
    return r ?? { ok: false, message: "Could not save that." };
  };
  const needName = !!account && !!profile && !hasName(profile);

  /* "Notify me when leagues open" (Scott, 2026-12-24). The link in that sign-in email
   * lands on /notify: somebody we know is put on the list and shown the homepage saying
   * so. A new account is asked its name first, with the box already ticked. */
  const [justListed, setJustListed] = useState(false);
  useEffect(() => {
    if (route.name !== "notify" || !account || profileOf !== account || needName) return;
    go({ name: "landing" }, { replace: true });
    if (!profile) return;
    if (profile.newsEmails) { setJustListed(true); return; }
    saveMyProfile({ newsEmails: true }).then((r) => {
      if (r?.ok) setJustListed(true);
      else setLoginError(r?.message || "You are signed in, but not on the list yet. Tap Notify me again.");
    });
  }, [route.name, account, profileOf, needName]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Beat the Champ hands played signed OUT become this person's once they sign in: the
   * ones this device kept, and the one the sign-in link carries in its address. */
  const [champClaimed, setChampClaimed] = useState(0);
  const linkHand = route.name === "champ" ? route.hand ?? null : null;
  useEffect(() => {
    if (!account || !store.claimChampHands) return;
    const ids = [...new Set([linkHand, ...readWaitingHands().map((h) => h.id)].filter(Boolean))];
    if (!ids.length) return;
    let cancelled = false;
    store.claimChampHands(ids).then((r) => {
      if (!r?.ok) return; // still kept, and asked again next time
      saveWaitingHands([]);
      if (cancelled) return;
      setChampClaimed((n) => n + 1);
      if (linkHand) go({ name: "champ", view: "board" }, { replace: true });
    });
    return () => { cancelled = true; };
  }, [account, store, linkHand]); // eslint-disable-line react-hooks/exhaustive-deps

  /* THE SITE'S TRAFFIC (Scott, 2026-12-20): every page shown, signed out as well, for the
   * admin console's Traffic tab. Once per page per league - not per tab inside a league,
   * which screen_time already covers. Where they came from rides on the first page only.
   * Never awaited; a count that fails changes nothing. */
  const trafficKey = pageOfRoute(route) + ":" + (route.name === "league" ? routeLeagueId ?? "" : "");
  const firstView = useRef(true);
  useEffect(() => {
    if (!store.pageViewed) return;
    const source = firstView.current ? sourceOf(window.location.href, document.referrer, window.location.hostname) : null;
    firstView.current = false;
    store.pageViewed({ page: pageOfRoute(route), leagueId: route.name === "league" ? routeLeagueId : null, visitor: previewVisitorId(), source });
  }, [trafficKey, store]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Who holds each team here, "First L." by team - for the names under team names. */
  const [ownerNames, setOwnerNames] = useState({});
  const [ownerNamesTry, setOwnerNamesTry] = useState(0);
  const teamKey = state && Array.isArray(state.teams) ? state.teams.map((t) => t.id).join(",") : "";
  useEffect(() => {
    if (!account || !routeLeagueId || !store.ownerNames) { setOwnerNames({}); return; }
    let cancelled = false;
    Promise.resolve(store.ownerNames(routeLeagueId)).then((m) => { if (!cancelled) setOwnerNames(m || {}); });
    return () => { cancelled = true; };
  }, [account, routeLeagueId, store, teamKey, ownerNamesTry]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  /* The weekly recap (OQ-31), the same way: which recap was closed in this session, and
   * which one was opened again from the strip on My Team. Both name a recap by season and
   * week, so the next week's recap is never mistaken for one already closed. */
  const [recapClosed, setRecapClosed] = useState(null);
  const [recapReopened, setRecapReopened] = useState(null);
  const [playoffIntroClosed, setPlayoffIntroClosed] = useState(null);
  /* Which Rules section to open on arrival - the playoffs pop-up and League -> Playoffs
   * link straight to the playoff rules. */
  const [rulesOpen, setRulesOpen] = useState(null);

  /* Set by a successful redeem so the welcome card can say "you are already in" rather
   * than "you are in" (issue #26). Session-only on purpose: it describes what just
   * happened in this tab, not a fact about the account. */
  const [justJoined, setJustJoined] = useState(null);

  const [invites, setInvites] = useState([]);
  const refreshInvites = async () => {
    if (!store.listInvites) return;
    const r = await store.listInvites();
    if (r?.ok) setInvites(r.invites ?? []);
  };
  useEffect(() => {
    if (tab !== "comm" || identity.role !== "commissioner") return;
    refreshInvites();
  }, [tab, identity.role]); // eslint-disable-line react-hooks/exhaustive-deps

  const onCreateInvite = async (teamId, role) => {
    const r = await store.createInvite?.(teamId, role);
    if (r?.ok) refreshInvites();
    return r;
  };
  const onRevokeInvite = async (inviteId) => {
    const r = await store.revokeInvite?.(inviteId);
    if (r?.ok) refreshInvites();
    return r;
  };

  const onRedeemInvite = async (code, teamName = null) => {
    setLoginError(null);
    const r = await store.redeemInvite?.(code, teamName);
    if (!r || r.ok === false) {
      setLoginError(r?.message || "Could not redeem that code.");
      return;
    }
    /* `role` and `alreadyMember` used to be dropped on the floor here, which is half of
     * issue #26: re-spending a code you had already used looked exactly like a fresh
     * join, and nothing ever confirmed the join at all. The welcome card reads both. */
    /* `seat`: a fresh join gets the "Welcome to the league" screen first - team name and
     * colours, and a name if this is the person's first visit (Scott, 2026-12-15). */
    setJustJoined({ alreadyMember: !!r.alreadyMember, seat: !r.alreadyMember });
    /* A manager's own roster is their business; the league's standings are not, one tap
     * after joining. Land a manager on My Team and anyone else on the default tab.
     * REPLACE rather than push - pressing back from a league should not land someone
     * back on a code they have already spent. */
    const landing = r.role === "manager" ? "myteam" : DEFAULT_TAB;
    go({ name: "league", leagueId: r.leagueId, tab: landing }, { replace: true });
  };

  const onCreateLeague = async (name, opts = {}) => {
    setLoginError(null);
    const r = await store.createLeague?.(name, undefined, undefined, opts);
    if (!r || r.ok === false) {
      setLoginError(r?.message || "Could not create that league.");
      return;
    }
    go({ name: "league", leagueId: r.leagueId, tab: "comm" });
  };

  const onSignInWithEmail = async (email, { forNews = false } = {}) => {
    setLoginError(null);
    const r = await store.signInWithEmail(email, forNews ? window.location.origin + buildPath({ name: "notify" }) : null);
    if (!r.ok) setLoginError(r.message || "Could not send that sign-in link.");
    return r;
  };

  const saveStatus = saveState.status;
  const saveErrorDetail = saveState.error;


  const onLogout = async () => {
    try {
      await store.logout?.();
    } catch {
      /* logging out locally matters more than the round trip succeeding */
    }
    setIdentity({ role: null, teamId: null });
    /* CLEAR THE ACCOUNT, and leave for the front door.
     *
     * Both halves were wrong. `account` outliving the session left the landing page
     * offering "Your Leagues" and a sign-out button to somebody who had just signed
     * out. And this used to call setTab("home"), which is a LEAGUE route - so signing
     * out of the landing page navigated INTO the league just left, to be told it was
     * private. The front door is the only sane place to land. */
    setAccount(null);
    go({ name: "landing" });
  };

  /* ---- manager actions: one row each, not the whole league ---- */
  const onSwap = (teamId, slot, benchIdx) => ops.swapLineupSlot(teamId, slot, benchIdx);
  const onMoveStarter = (teamId, fromSlot, toSlot, benchIdx) => ops.swapStarterSlots(teamId, fromSlot, toSlot, benchIdx);
  const onSubmitScheme = (teamId, scheme) => ops.submitScheme(teamId, scheme);
  /* Renaming a team is a WRITE OF ITS OWN, not an ops.mutate().
   *
   * It used to be one, and that is why a manager pressing Rename on My Team watched the
   * name snap back with nothing on screen to say why (2026-09-09): mutate() sends the
   * whole league blob to `replaceLeague`, which is commissioner-only on purpose, and the
   * 403 it came back with was then dropped by the client. Both halves are fixed - see
   * renameTeam in server/operations.js and src/hooks/opError.js. The same call serves
   * the commissioner's Manage Teams field below; the server decides who may rename
   * which team, as it does for a lineup or a scheme. */
  const onRenameMyTeam = (teamId, name) => {
    const trimmed = (name || "").trim();
    if (!trimmed) return;
    ops.renameTeam(teamId, trimmed);
  };

  /* ---- commissioner: the weekly cycle ---- */
  const onSetSeasonStart = (week, maxTeams) => ops.setSeasonStart(week, maxTeams);
  /* In the league's own time zone, so the soonest week matches what the server allows. */
  const loadStartWeeks = () => store.seasonStartOptions?.(undefined, leagueTimeZone(state));
  const onSetNotifyMembers = (enabled) => ops.setNotifyMembers(enabled);
  const onSetTimeZone = (tz) => ops.setTimeZone(tz);
  const onSetSeat = (teamId, seat) => ops.setSeat(teamId, seat);
  /* OQ-39: the table's lobby. One object so the Dealer tab can hand it down whole. */
  const lobbyOps = { seats: ops.setTableSeats, remove: ops.removeFromTable };

  /* ---- commissioner: teams ---- */
  /* One save each since 2026-12-11 (OQ-41, step #10) - not the whole-league save. */
  const onAddTeam = (name) => ops.addTeam(name);
  const onRenameTeam = (id, name) => onRenameMyTeam(id, name);
  const onRemoveTeam = (id) => ops.removeTeam(id);
  const onNameCoCommissioner = (id) => ops.nameCoCommissioner(id);

  /* No player pool handlers since 2026-12-11 (OQ-41, step #8c; Scott: "the commissioner
   * should also not have access to create players or mark them as out or IR"). Adding,
   * status, rename, restore and delete are a site admin's, from Tools (adminPoolPlayer),
   * and the server sets aside any pool a whole-league save carries. */

  /* ---- commissioner: scoring / standings / playoffs / delete ---- */
  /* From the next week dealt (OQ-41 step #10): the server decides whether it waits. */
  const onSaveScoring = (cfg) => ops.setScoring(cfg);
  /* The standings ladder (OQ-51, Scott 2026-12-20) - a setting again, chosen when the
   * league is made and the commissioner's to change until the first deal. The server
   * refuses it after that; see setStandingsLadder. */
  const onSaveStandingsLadder = (kind, custom) => ops.setStandingsLadder(kind, custom);
  /* Playoff settings are a league rule now, not an action. OQ-16 replaced the Start
   * Playoffs button with a nominated NFL week, and finalize seeds the bracket when it
   * arrives - so this writes the rule and nothing starts. The values were already
   * validated by the engine's savePlayoffSettings before they got here. */
  const onSavePlayoffsFormat = (format, startRound) => ops.setPlayoffsFormat(format, startRound);
  const onSavePlayoffSettings = (settings) => ops.setPlayoffSettings(settings);

  /* Deleting the league, OQ-18. NOT an ops.mutate() like its neighbours above, and it
   * cannot be: mutate saves a new version of the league, and a moment later there is no
   * league to save into. So this calls the server directly, and on success leaves for
   * the front door - staying on a screen drawn from a league that no longer exists would
   * be showing someone a ghost, and the first autosave would fail against it.
   *
   * Returns the server's answer rather than swallowing it, so the panel can say why a
   * refusal happened (the wrong name typed, or not the commissioner) instead of just
   * doing nothing. */
  const onDeleteLeague = async (confirmName) => {
    const r = await store.deleteLeague?.(confirmName);
    if (!r || r.ok === false) {
      return r ?? { ok: false, message: "Deleting a league is not available here." };
    }
    setMyLeagues((ls) => ls.filter((l) => l.id !== r.leagueId));
    store.setLeagueId?.(null);
    go({ name: "landing" }, { replace: true });
    return r;
  };

  /* ------------------------------- render ------------------------------- */

  /* THE LANDING PAGE COMES FIRST, before every league gate below.
   *
   * Those gates all reason about a league that failed to load, and on the landing route
   * there is no league to load - so without this, arriving at `/` would show "no league
   * here yet" rather than the front door. The multi-league store correctly reports
   * nothing when it has not been pointed at one.
   *
   * Every route other than a league now lands on the front door. There used to be a
   * second case here: the in-memory demo had no auth provider, so `/` fell through to
   * the join-code login instead. That adapter is gone (see src/storage/index.js), and
   * with it the branch. */
  /* The admin route, ahead of the landing catch-all below - it is not a league, so every
   * league gate would send it to the front door. It does its own gating: signed out,
   * signed in but not an admin, and admin are three different screens. */
  if (route.name === "admin") {
    return (
      <AdminScreen
        account={account}
        admin={!!siteAdmin}
        checked={accountChecked && siteAdmin !== null}
        coaches={coaches}
        error={adminError}
        onSetCoach={onSetCoach}
        onSyncAll={onSyncCoaches}
        onSignInWithEmail={onSignInWithEmail}
        onLeave={() => go({ name: "landing" })}
        route={route}
        go={go}
        store={store}
        problems={adminProblems}
        feedback={adminFeedback}
        chatReports={adminChatReports}
        champFlags={adminChampFlags}
      />
    );
  }

  /* My Account, from the initials on the homepage or from Settings inside a league. */
  const myAccountSheet = accountOpen && account ? (
    <MyAccount
      profile={profile}
      trophies={trophies}
      email={account.email}
      leagues={myLeagues}
      listLeagues={!routeLeagueId}
      onSave={saveMyProfile}
      onOpenLeague={(id) => { setAccountOpen(false); onOpenLeague(id); }}
      onSignOut={() => { setAccountOpen(false); onLogout(); }}
      onClose={() => setAccountOpen(false)}
    />
  ) : null;
  /* Somebody who cannot SAVE a name - a database without the profile columns - never
   * gets here: getProfile answers null there, and needName is false. */
  const nameScreen = (extra = {}) => (
    <WelcomeSeat
      needName
      profile={profile}
      email={account?.email ?? null}
      team={null}
      game={null}
      onPickColors={() => {}}
      onSubmit={async ({ firstName, lastName, newsEmails }) => saveMyProfile({ firstName, lastName, newsEmails })}
      {...extra}
    />
  );

  /* BEAT THE CHAMP (Scott, 2026-12-22): the homepage's quick game. Nobody has to sign in,
   * so it comes before the homepage's own questions. */
  if (route.name === "champ") {
    /* Not even who you are: the board has usernames of its own, and the homepage asks a
     * new account its name when they get there. */
    return (
      <BeatTheChamp
        store={store}
        signedIn={!!account}
        view={route.view}
        claimed={champClaimed}
        onHome={() => go({ name: "landing" })}
        onPlay={() => go({ name: "champ" })}
        onBoard={() => go({ name: "champ", view: "board" })}
        onSignIn={(email, hand) => store.signInWithEmail(email, window.location.origin + buildPath({ name: "champ", view: "board", hand }))}
      />
    );
  }

  if (route.name !== "league") {
    /* THE FIRST SCREEN AFTER SIGN-IN asks who you are (Scott, 2026-12-15). Not while an
     * invite is waiting to be redeemed: the league's own welcome asks the name together
     * with the team name and colours, on one screen. */
    if (needName && route.name !== "join") {
      return (
        <div className={"pp-root" + HOME_THEME}>
          {nameScreen(route.name !== "notify" ? {} : {
            wantsNews: true,
            /* Off /notify before saving: once there is a name, staying there would tick the
             * box for somebody who has just unticked it. */
            onSubmit: async ({ firstName, lastName, newsEmails }) => {
              go({ name: "landing" }, { replace: true });
              const r = await saveMyProfile({ firstName, lastName, newsEmails });
              if (r?.ok && newsEmails) setJustListed(true);
              return r;
            },
          })}
        </div>
      );
    }
    return (
      <div className={"pp-root" + HOME_THEME}>
        {myAccountSheet}
        <LandingScreen
          scores={myScores}
          /* The Feedback button: the homepage only, for now (Scott, 2026-12-15 - "i dont
           * need it in the game itself"). The server still takes a league, week and
           * screen, so putting it inside a league later is one line. */
          feedback={account ? <FeedbackButton store={store} where={{ screen: route.name === "join" ? "Joining" : "Homepage" }} /> : null}
          profile={profile}
          onOpenAccount={account ? () => setAccountOpen(true) : null}
          account={account}
          leagues={myLeagues}
          leaguesLoading={leaguesLoading}
          leaguesFailed={leaguesFailed}
          onRetryLeagues={() => setLeaguesTry((n) => n + 1)}
          initialCode={route.name === "join" ? route.code : ""}
          /* Arriving from a link that did not work means the answer is "send me
             another", so open that door rather than showing the error above three
             buttons and leaving them to guess which one. */
          initialMode={linkError || route.name === "notify" ? "signin" : null}
          initialNotify={route.name === "notify"}
          justListed={justListed}
          onSignInWithEmail={onSignInWithEmail}
          onRedeemInvite={onRedeemInvite}
          onCreateLeague={onCreateLeague}
          onOpenLeague={onOpenLeague}
          onSignOut={onLogout}
          siteAdmin={!!siteAdmin}
          adminProblems={adminProblems}
          adminFeedback={adminFeedback}
          adminChampFlags={adminChampFlags}
          onOpenAdmin={() => go({ name: "admin" })}
          /* The game previews (Scott, 2026-12-20): every open counted, signed out too. */
          onPlayChamp={() => go({ name: "champ" })}
          onChampBoard={() => go({ name: "champ", view: "board" })}
          loadChampBoard={store.champBoard ? () => store.champBoard(1) : null}
          onPreviewOpened={store.previewOpened ? (game) => { store.previewOpened(game, previewVisitorId()); } : null}
          /* "Notify me when it opens" on a closed game (2026-12-20). */
          onNotifyMe={account && profile ? () => saveMyProfile({ newsEmails: true }) : null}
          loadStartWeeks={store.seasonStartOptions ? (tz) => store.seasonStartOptions(undefined, tz) : null}
          /* OQ-48: Renew, on a closed league's row, for its commissioner. */
          loadRenewal={store.renewalStatus ? (id) => store.renewalStatus(id) : null}
          onRenew={store.renewLeague ? async (id, week) => {
            const r = await store.renewLeague(id, week);
            if (r.ok) setLeaguesTry((n) => n + 1);
            return r;
          } : null}
          error={loginError}
          setError={setLoginError}
        />
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="pp-root">
        <div className="pp-login-wrap">
          <div className="pp-login-card">
            <div style={{ textAlign: "center", marginBottom: 14 }}>
              <div className="pp-eyebrow">Week to Week</div>
              <h1 className="pp-h1" style={{ fontSize: 26 }}>Couldn't load your league</h1>
            </div>
            <div className="pp-card">
              <p className="pp-sub" style={{ marginBottom: 10 }}>
                Storage couldn't be reached, so nothing has been shown or changed - your saved league data is safe.
                This screen stays up on purpose rather than showing an empty league, since that could get saved
                over your real data by accident.
              </p>
              <ErrorBanner message={{ headline: "Storage read failed", detail: loadErrorDetail }} />
              <button className="pp-btn pp-btn-gold pp-btn-block" onClick={retryLoad}>Try Again</button>
              <p className="pp-sub" style={{ marginTop: 10 }}>
                If this keeps happening: check your connection, make sure you opened this app's actual published
                link (not just the chat that built it), and try refreshing the page.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* Nothing to show at this URL. There are two ways to arrive here, and they want
   * different words:
   *
   *   - SIGNED OUT, at a league that is members-only. The reads are RLS-scoped, so an
   *     anonymous visitor genuinely cannot see it and "no league" is all the client can
   *     tell. Sending them to the front door is the right move; it used to be a join
   *     code box, which at least explained itself, and losing that made this screen the
   *     one people would actually hit.
   *
   *   - SIGNED IN, at a fresh deployment with no leagues in it at all. There is no
   *     bootstrap script to run any more - a league is created in the app, by whoever
   *     will own it.
   *
   *   - SIGNED IN, at a league address that is not theirs (Scott, 2026-12-17) - nearly
   *     always somebody taken out of a league (a hand-over, a removal, a commissioner
   *     stepping down) tapping an old email or bookmark. They get a plain "not in this
   *     league" and the way back to their own, not the set-up words below. */
  if (noLeague && account && routeLeagueId) {
    return (
      <div className="pp-root">
        <div className="pp-login-wrap">
          <div className="pp-login-card">
            <div style={{ textAlign: "center", marginBottom: 14 }}>
              <div className="pp-eyebrow">Week to Week</div>
              <h1 className="pp-h1" style={{ fontSize: 26 }}>You&apos;re not in this league</h1>
            </div>
            <div className="pp-card">
              <p className="pp-sub" style={{ marginBottom: 10 }}>
                This league isn&apos;t one of yours anymore - or the link is old. Your other
                leagues are right where you left them.
              </p>
              <p className="pp-sub" style={{ marginBottom: 10 }}>
                Think you should be in it? Ask the commissioner for an invite.
              </p>
              <button className="pp-btn pp-btn-gold" onClick={() => go({ name: "home" })}>
                Back to My Leagues
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
  if (noLeague) {
    return (
      <div className="pp-root">
        <div className="pp-login-wrap">
          <div className="pp-login-card">
            <div style={{ textAlign: "center", marginBottom: 14 }}>
              <div className="pp-eyebrow">Week to Week</div>
              <h1 className="pp-h1" style={{ fontSize: 26 }}>
                {account ? "No league here yet" : "Nothing to see here"}
              </h1>
            </div>
            <div className="pp-card">
              {account ? (
                <>
                  <p className="pp-sub" style={{ marginBottom: 10 }}>
                    The database is connected and working - there is just no league at this
                    address, or none you are a member of.
                  </p>
                  <p className="pp-sub">
                    If you are setting this deployment up, create one: whoever makes a league
                    is its commissioner, and everyone else joins by invitation.
                  </p>
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <button className="pp-btn pp-btn-gold" onClick={() => go({ name: "home" })}>
                      Create A League
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* A magic link can land here too - an old email pointing at a league
                      someone is no longer signed in to. Without this the failure is
                      silent again, just on a different screen. */}
                  {linkError ? <ErrorBanner message={linkError} /> : null}
                  <p className="pp-sub" style={{ marginBottom: 10 }}>
                    This league is private, or it does not exist. Sign in - if you are a
                    member, it will be waiting.
                  </p>
                  <p className="pp-sub" style={{ marginBottom: 10 }}>
                    Not a member yet? Ask your commissioner for an invite link. Signing in on
                    its own does not join you to a league.
                  </p>
                  <button className="pp-btn pp-btn-gold" onClick={() => go({ name: "home" })}>
                    Sign In
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* `accountChecked` belongs here as much as `loading` does. The league read and the
   * identity lookup are two independent round trips, and the read usually wins - so
   * without it there is a window with the league loaded and the role still unknown,
   * which the test below reads as "signed out". That is the sign-in screen appearing
   * for a moment on the way into a league someone is perfectly entitled to.
   *
   * AND SO DOES `showingAnotherLeague`, which is the blank screen of 2026-09-08.
   *
   * Moving between leagues repoints the STORE and re-reads, both in effects - and an
   * effect runs after the render that follows the click. So there is one render where
   * the address bar already says league B and everything under this line is still
   * league A's: A's rows, A's role, A's team id. That is wrong on its own, and with
   * more than one league it was fatal. Arriving from the landing page there is no A at
   * all, because a store with no league in the URL cannot choose between two and says
   * so; the view held a shape with no `teams` on it, `state.teams.find` threw, React
   * unmounted the tree, and the whole page went white until a reload - which worked
   * only because reloading makes /l/<id> the URL the store is BUILT from.
   *
   * The view carries the league it describes, so it can simply be asked. Note this sits
   * BELOW the noLeague and loadFailed screens deliberately: both of those are answers
   * about a league, and swallowing them here would hang on "Loading..." forever at a
   * URL that genuinely has nothing behind it. */
  const showingAnotherLeague = !!state && viewLeagueId(state) !== routeLeagueId;
  if (loading || !state || !accountChecked || showingAnotherLeague) {
    return (
      <div className="pp-root">
        <div className="pp-login-wrap"><p className="pp-sub">Loading Week to Week...</p></div>
      </div>
    );
  }

  if (!identity.role) {
    return (
      <div className="pp-root">
        <LoginScreen
          onSignInWithEmail={onSignInWithEmail}
          loginError={loginError}
          setLoginError={setLoginError}
        />
      </div>
    );
  }

  const isCommissioner = identity.role === "commissioner";
  const table = isTable(state);
  const lastDigit = isLastDigit(state);
  /* Last Digit has no My Team, and a manager who has just joined is sent there - so in
   * Last Digit it is the board. */
  const ldTab = lastDigit && tab === "myteam" ? "results" : tab;
  const colorGame = table ? "weekly" : "season";
  const closeSettings = () => setSettingsOpen(false);
  /* A manager's team - and a commissioner's too, when they play: the dealer at a table
   * (issue #75), or a season commissioner, who gets a team when they create the league
   * (OQ-35). A commissioner with no team - a league made before that - has no My Team. */
  const myTeam = identity.teamId
    ? state.teams.find((t) => t.id === identity.teamId) || null
    : null;

  /* WELCOME TO THE TABLE (Scott, 2026-12-15). Just joined by invite: name your team and
   * pick your colours - and, on a first visit, say who you are - on one screen, before
   * the league. Drawn inside the league's own colours, so a tap on a scheme repaints the
   * page at once. Last Digit has no team name or colours to pick, so it is only ever
   * asked the name. */
  const seatTeam = justJoined && justJoined.seat && myTeam ? myTeam : null;
  if (seatTeam || needName) {
    return (
      <div className={"pp-root" + (lastDigit ? " ld-theme" : colorSchemeClasses(colorSchemes[colorGame], colorGame))}>
        <WelcomeSeat
          needName={needName}
          profile={profile}
          email={account?.email ?? null}
          team={seatTeam}
          leagueName={state.leagueName}
          game={seatTeam && !lastDigit ? colorGame : null}
          boardName={lastDigit}
          colorScheme={colorSchemes[colorGame]}
          onPickColors={(id) => pickColorScheme(colorGame, id)}
          onSubmit={async ({ firstName, lastName, teamName, newsEmails }) => {
            if (needName) {
              const saved = await saveMyProfile({ firstName, lastName, newsEmails });
              if (!saved.ok) return saved;
            }
            if (seatTeam && teamName && teamName !== seatTeam.name) onRenameMyTeam(seatTeam.id, teamName);
            setJustJoined((j) => (j ? { ...j, seat: false } : j));
            setOwnerNamesTry((n) => n + 1);
            return { ok: true };
          }}
        />
      </div>
    );
  }

  /* The welcome card - issue #24 from the commissioner's side, #26 from a manager's.
   * Shown once per person per league; `hasBeenWelcomed` is the durable half and reads
   * localStorage, so a new device sees it again. That is a deliberate trade recorded in
   * src/storage/firstRun.js: the alternative is a column on league_members, which is a
   * migration against a season people are playing. */
  const leagueId = route.name === "league" ? route.leagueId : null;
  const accountId = account ? account.userId : null;
  /* The welcome card explains the poker week - the deal, schemes, lineups - so a Last Digit
   * game, which has none of them, does not show it. Its Rules tab is the whole explanation. */
  /* A season commissioner's card says "set up your league first", so it shows only in a
   * league that has never been played (Scott, 2026-11-14) - see isBrandNewLeague. */
  const commishNeedsSetup = !isCommissioner || table || isBrandNewLeague(state);
  const showWelcome = !lastDigit && commishNeedsSetup && !welcomeDismissed && !!leagueId && !hasBeenWelcomed(accountId, leagueId);
  const dismissWelcome = () => {
    markWelcomed(accountId, leagueId);
    setWelcomeDismissed(true);
  };

  /* OQ-48. A league two weeks past the Super Bowl is closed for the off-season: one page,
   * "thanks for playing", until it is renewed. A renewed one greets its managers once. */
  const offSeason = !!(state._meta && state._meta.closedAt);
  const showWelcomeBack = !offSeason && !showWelcome && !welcomeBackClosed && welcomeBackDue(state);
  const closeWelcomeBack = () => {
    markWelcomeBackSeen(state);
    setWelcomeBackClosed(true);
  };
  const onLeaveLeague = async () => {
    const r = await store.leaveLeague();
    if (r?.ok) {
      markWelcomeBackSeen(state);
      setLeaguesTry((n) => n + 1);
      go({ name: "landing" });
    }
    return r;
  };

  /* The weekly recap - OQ-31. Pops up once per week, the first time this person opens the
   * league after the finalize, and never on top of the welcome card. Written by the server
   * (src/recap/), so a manager without a team, a commissioner who plays none, or a week
   * before recaps existed simply has none. */
  const recapBox = state._meta && state._meta.recaps;
  const myRecap = myTeam && recapBox ? recapBox.byTeam[myTeam.id] || null : null;
  const wedBanner = wednesdayBanner(state);
  const recapKey = myRecap ? String(state._meta.seasonId) + ":" + recapBox.week : null;
  /* Not once the champion is crowned: the season's own write-up is on the Week tab then,
   * and a regular week's recap saying "On to Week 3" would be out of date. A Grab Bag -
   * Playoffs league's last one IS the Championship's. */
  const seasonOver = !!(state && state.playoffConfig && state.playoffConfig.completed);
  const nflPlayoffs = isNflPlayoffs(state);
  const showRecap = !!myRecap && !showWelcome && (recapReopened === recapKey || !seasonOver || nflPlayoffs) && (
    recapReopened === recapKey ||
    (recapClosed !== recapKey && !hasSeenRecap(accountId, leagueId, recapKey))
  );
  /* The playoffs pop-up (Scott, 2026-12-14): once per person per league per season, the
   * first time they open the league after its playoffs start, never on top of the welcome
   * card - and ahead of a weekly recap, which waits until it is closed. */
  const seasonKey = state && state._meta ? state._meta.seasonId : null;
  const showPlayoffIntro = !lastDigit && !table && !showWelcome && !!leagueId && !!seasonKey &&
    !!(state.playoffConfig && state.playoffConfig.started && !state.playoffConfig.completed) &&
    playoffIntroClosed !== seasonKey && !hasSeenPlayoffIntro(accountId, leagueId, seasonKey);
  const closePlayoffIntro = () => {
    markPlayoffIntroSeen(accountId, leagueId, seasonKey);
    setPlayoffIntroClosed(seasonKey);
  };
  const closeRecap = () => {
    markRecapSeen(accountId, leagueId, recapKey);
    setRecapClosed(recapKey);
    setRecapReopened(null);
  };

  /* ORDER AND LABELS, both deliberate (issue #30).
   *
   * The week comes first because the week is what people open the app for; `results` is
   * also the DEFAULT tab now, so a bare /l/<id> lands on the scoreboard - see DEFAULT_TAB
   * in src/routing/index.js, which is the one place that decision is written down.
   *
   * The labels are short because the nav clips rather than wraps - "Weekly Results"
   * rendered as "Weekly R" on a phone, on the tab this change is making the primary one.
   * Short labels alone did not fix that (five manager pills still want 410px of a 347px
   * row at 375px), so the nav also wraps on narrow screens - see .pp-nav in global.css.
   * Keep new labels short anyway: two rows of pills is fine, three is a menu. */
  /* LAST DIGIT HAS FOUR TABS AND NO OTHERS (OQ-37). No rosters, no lineups, no week to
   * run: the board, the NFL schedule, the rules, and the commissioner's setup. The board
   * sits on `results` so a bare /l/<id> lands on it, as every league's main screen does. */
  /* League chat (OQ-49) in every game. The red count is messages since you last had it
   * open - trash talk aimed at you included, which is its only alert (no pop-up). */
  const chatNav = { key: "chat", label: "Chat", icon: "chat", count: tab === "chat" ? 0 : chatUnreadCount(chat.feed, leagueId) };
  const LAST_DIGIT_NAV = [
    { key: "results", label: "Board", icon: "board" },
    { key: "schedule", label: "Schedule", icon: "schedule" },
    chatNav,
    { key: "rules", label: "Rules", icon: "rules" },
    ...(isCommissioner ? [{ key: "comm", label: "Commish", icon: "commish" }] : []),
  ];
  const NAV = [
    { key: "results", label: "Week", icon: "week" },
    ...(identity.role === "manager" || myTeam ? [{ key: "myteam", label: "My Team", icon: "myteam" }] : []),
    { key: "home", label: "League", icon: "league" },
    { key: "hub", label: "Rosters", icon: "rosters" },
    chatNav,
    { key: "rules", label: "Rules", icon: "rules" },
    ...(isCommissioner ? [{ key: "comm", label: "Commish", icon: "commish" }] : []),
  ];
  /* The Admin console is NOT a tab any more (2026-12-20): it leaves the league for /admin,
   * and an eighth tab would not fit across a phone. It is in the initials menu for the two
   * site admins, with its red count, and a red dot on the initials. */
  const adminCount = siteAdmin ? adminProblems + adminFeedback + adminChatReports + adminChampFlags : 0;
  /* Who you are, for the initials and the top of their menu - the lines that used to sit
   * under the league name ("COMMISSIONER - TEAM") and in "Signed in as". */
  const myFullName = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ");
  const headerMe = {
    initials: myFullName ? initialsOf(profile.firstName, profile.lastName) : String(account?.email || "?").slice(0, 1).toUpperCase(),
    name: myFullName || account?.email || "Visitor",
    roleLine: [myTeam ? myTeam.name : null, isCommissioner ? hostTitle(state) : identity.role === "manager" ? "Manager" : null].filter(Boolean).join(" - "),
    email: myFullName ? account?.email ?? null : null,
  };

  return (
    /* `ld-theme` is Last Digit's own look - the Game Program colours Scott picked
     * (2026-11-05), cream paper with navy and red - so nobody mistakes it for the poker
     * games, which keep the Midnight felt. It is only colour: see global.css.
     * `sn-theme` is Pylon orange, the Full Season look (Scott, 2026-11-14): charcoal
     * and end-zone orange, so a season league cannot be mistaken for a Weekly table.
     * NEITHER IS A DEFAULT ANY MORE (Scott, 2026-11-16): both poker games open in the
     * Classic Felt, and each person may pick their own scheme for each game from the gear
     * beside their team name. Pylon Orange was dropped on 2026-11-17. See colorSchemes.jsx
     * for how a pick becomes these classes. Last Digit keeps its own look. */
    <OwnerNamesProvider value={ownerNamesValue(ownerNames, state.teams)}>
    <PlayerChatterProvider state={state} store={identity.role ? store : null} myTeamId={myTeam ? myTeam.id : null}
      themeClass={lastDigit ? " ld-theme" : colorSchemeClasses(colorSchemes[colorGame], colorGame)}>
    <PlayerCardProvider value={store.playerCard ? setPlayerCardFor : null}>
    <div className={"pp-root" + (lastDigit ? " ld-theme" : colorSchemeClasses(colorSchemes[colorGame], colorGame))}>
      {myAccountSheet}
      {playerCardFor ? (
        <PlayerCardSheet teamId={playerCardFor} load={(id) => store.playerCard(id)} onClose={() => setPlayerCardFor(null)} />
      ) : null}
      {showWelcomeBack ? (
        <WelcomeBack
          state={state}
          team={myTeam}
          lastDigit={lastDigit}
          onLeave={!isCommissioner && myTeam && !table && store.leaveLeague ? onLeaveLeague : null}
          onClose={closeWelcomeBack}
        />
      ) : null}
      {settingsOpen ? (
        <TeamSettingsSheet
          team={myTeam}
          onRename={(name) => onRenameMyTeam(myTeam.id, name)}
          game={lastDigit ? null : colorGame}
          colorScheme={colorSchemes[colorGame]}
          onPickColors={(id) => pickColorScheme(colorGame, id)}
          onClose={closeSettings}
        />
      ) : null}
      {showWelcome ? (
        <WelcomeOverlay
          state={state}
          role={identity.role}
          team={myTeam}
          leagueName={state.leagueName}
          alreadyMember={!!(justJoined && justJoined.alreadyMember)}
          onDismiss={dismissWelcome}
          onGoTo={setTab}
        />
      ) : null}
      {showPlayoffIntro ? (
        <PlayoffIntro state={state} team={myTeam} onClose={closePlayoffIntro} onRules={goToPlayoffRules} />
      ) : showRecap ? <WeeklyRecap recap={myRecap} onClose={closeRecap} onGoTo={goToTab} /> : null}
      <div className="pp-container">
        <div className="pp-header">
          {/* THE TOP OF THE SCREEN (Scott, 2026-12-20) - three rows where there were eight.
            * Who you are, Settings, Home and Log Out are behind the initials; the league
            * name is the way to another league. leagueHeader.jsx has the whole story. */}
          <LeagueHeader
            leagueName={state.leagueName}
            crest={lastDigit ? <GoalpostIcon size={24} tone="ivory" /> : <TitleBall size={26} />}
            badgeRow={lastDigit ? (
              <div className="pp-track"><div className="pp-track-line"><span className="pp-track-left"><span className="pp-mode-badge">Last Digit</span></span></div></div>
            ) : <LeagueTracker state={state} badge={<ModeBadge state={state} />} />}
            below={lastDigit || table || isNflPlayoffs(state) ? null : <PlayoffBanner state={state} />}
            leagues={myLeagues}
            currentLeagueId={routeLeagueId}
            onSwitchLeague={onOpenLeague}
            onHome={() => go({ name: "landing" })}
            me={headerMe}
            onProfile={account ? () => setAccountOpen(true) : null}
            onSettings={() => setSettingsOpen(true)}
            onLogout={account ? onLogout : null}
            adminCount={adminCount}
            onAdmin={siteAdmin ? () => go({ name: "admin" }) : null}
            tabs={offSeason ? null : lastDigit ? LAST_DIGIT_NAV : NAV}
            activeTab={ldTab}
            onPickTab={(n) => goToTab(n.key)}
          />
          {conflict ? (
            <ErrorBanner
              message={{
                headline: conflict.message,
                detail: "Your change was not applied, so nobody's work was overwritten. The latest version is shown - make the change again if you still want it.",
              }}
              onDismiss={dismissConflict}
            />
          ) : null}
          {opError ? <ErrorBanner message={opError} onDismiss={dismissOpError} /> : null}
          {/* No button here, deliberately (issue #69). The retry is automatic and the banner
            * says so; the only thing a manual flush could add is skipping a backoff of at most
            * 15 seconds, which is not worth a control. */}
          {saveStatus === "error" && saveErrorDetail ? <ErrorBanner message={{ headline: "Save failed - retrying automatically.", detail: saveErrorDetail }} /> : null}
        </div>

        {offSeason ? (
          <OffSeasonPage
            state={state}
            isCommissioner={isCommissioner}
            loadHistory={() => (store.leagueHistory ? store.leagueHistory() : null)}
            onHome={() => go({ name: "landing" })}
          />
        ) : lastDigit ? (
          <div style={{ paddingTop: 14 }}>
            {ldTab === "results" && (
              <LastDigitBoardTab
                state={state}
                myTeam={myTeam}
                data={lastDigitData}
                onSeeSchedule={(week) => { setScheduleWeek(week); goToTab("schedule"); }}
              />
            )}
            {tab === "schedule" && <LastDigitScheduleTab state={state} data={lastDigitData} initialWeek={scheduleWeek} />}
            {tab === "rules" && <LastDigitRulesTab state={state} />}
            {tab === "comm" && isCommissioner && (
              <LastDigitCommishTab
                state={state}
                data={lastDigitData}
                invites={invites}
                onCreateInvite={onCreateInvite}
                onRevokeInvite={onRevokeInvite}
                onDeal={() => ops.dealLastDigitTeams()}
                onSetTeam={(teamId, nflTeam) => ops.setLastDigitTeam(teamId, nflTeam)}
                onDeleteLeague={onDeleteLeague}
              />
            )}
            {tab === "chat" && <ChatTab state={state} store={store} leagueId={leagueId} chat={chat} myTeamId={myTeam ? myTeam.id : null} ownerOf={(id) => ownerNames[id] || null} />}
            {!["results", "schedule", "rules", "comm", "chat"].includes(ldTab) || (tab === "comm" && !isCommissioner) ? (
              <EmptyState>Last Digit has no screen here. <button className="pp-btn pp-btn-sm" onClick={() => goToTab("results")}>Go to the board</button></EmptyState>
            ) : null}
          </div>
        ) : (
        <div style={{ paddingTop: 14 }}>
          {/* OQ-40's banner (Scott, 2026-12-10): a Wednesday-game week, from the deal until
            * schemes are processed, on every tab. See wednesdayBanner in guidance.js. */}
          {wedBanner ? (
            <div className="pp-wed-banner" role="alert">
              <span className="pp-wed-banner-icon" aria-hidden="true">{ICON.warn}</span>
              <span><strong>{wedBanner.headline}</strong> {wedBanner.detail}</span>
            </div>
          ) : null}
          {/* OQ-55: the Championship's 1-for-1 rule on every tab until its schemes run. My
            * Team's picker, and the card between rounds, carry it themselves. */}
          {championshipAhead(state) && !["myteam", "results", "home"].includes(tab) ? <OneForOneNote style={{ marginBottom: 12 }} /> : null}
          {/* Your scheme on every tab until it processes, and on My Team and Rosters a small
            * line saying what it did (Scott, 2026-10-16). The Week screen carries the full
            * answer in Around the league, so the strip is left off it on purpose. See
            * src/components/schemeTicket.jsx. */}
          {/* "Pick your scheme" shows on every tab too, like the ticket (Scott, 2026-12-17),
            * and tapping either lands on My Team. On My Team while schemes are open both
            * give way to SchemeBox, the ticket with the picker inside it (MyTeamTab). */}
          {myTeam && !(tab === "myteam" && schemesOpenFor(liveState, myTeam)) ? (
            <>
              <SchemeTicket state={state} team={myTeam} onOpen={() => goToTab("myteam")} />
              <NoSchemeTicket state={state} team={myTeam} onOpen={() => goToTab("myteam")} />
            </>
          ) : null}
          {/* Regular weeks only: once the playoffs are on, last regular week's recap has
            * had its moment and the strip would sit there all postseason. */}
          {myRecap && tab === "myteam" && (nflPlayoffs || state.currentPeriod.type === "week") ? (
            <RecapReminder recap={myRecap} onOpen={() => setRecapReopened(recapKey)} />
          ) : null}
          {myTeam && (tab === "myteam" || tab === "hub") ? (
            <ResultStrip state={state} team={myTeam} onSeeWeek={() => { goToTab("results"); setWeekView({ tab: "activity", period: null, leagueId: routeLeagueId }); }} />
          ) : null}
          {tab === "home" && <LeagueHomeTab key={leagueSub || "default"} state={nflPlayoffs ? liveState : state} myTeam={myTeam} initialSub={leagueSub} onRules={goToPlayoffRules}
            onStatsView={account && store.statClick ? (part) => store.statClick(routeLeagueId, part) : null} />}
          {/* A Weekly player's Sit Out / Leave: on top only when it explains why there is no
            * roster to look at, otherwise a quiet line under everything (seatCardOnTop,
            * Scott 2026-12-17). */}
          {tab === "myteam" && myTeam && table && seatCardOnTop(state, myTeam) ? <MySeatCard state={state} team={myTeam} onSetSeat={onSetSeat} /> : null}
          {/* Sitting out (or gone) with no roster this week: the status card is the whole
            * screen - no twelve empty slots under it, no scheme box (Scott, 2026-12-17). */}
          {tab === "myteam" && myTeam && !(table && !myTeam.roster && seatCardOnTop(state, myTeam)) && (
            <MyTeamTab state={liveState} team={myTeam} onSwap={(slot, benchIdx) => onSwap(myTeam.id, slot, benchIdx)} onMoveStarter={(from, to, fill) => onMoveStarter(myTeam.id, from, to, fill)} onSubmitScheme={onSubmitScheme} onGoTo={setTab} onFinalStandings={goToFinalStandings} />
          )}
          {tab === "myteam" && myTeam && table && !seatCardOnTop(state, myTeam) ? <MySeatCard state={state} team={myTeam} onSetSeat={onSetSeat} quiet /> : null}
          {tab === "myteam" && !myTeam && <EmptyState>Your team couldn't be found - ask your commissioner to check the team list.</EmptyState>}
          {tab === "chat" && <ChatTab state={state} store={store} leagueId={leagueId} chat={chat} myTeamId={myTeam ? myTeam.id : null} ownerOf={(id) => ownerNames[id] || null} />}
          {tab === "hub" && <RosterHubTab state={state} liveState={liveState} myTeam={myTeam} peek={thisLeague(rosterPeek)} onPeekBack={closeTeamRoster} />}
          {tab === "results" && <ScoreboardTab state={liveState} myTeam={myTeam} onSeeAllActivity={goToActivity} onGoTo={goToTab} onFinalStandings={goToFinalStandings}
            view={thisLeague(weekView)} onView={(v) => setWeekView({ ...v, leagueId: routeLeagueId })} onOpenTeam={openTeamRoster} />}
          {tab === "rules" && <RulesTab key={rulesOpen || "rules"} state={state} role={identity.role} initialOpen={rulesOpen} />}
          {tab === "comm" && isCommissioner && (
            <CommissionerTab
              state={state}
              onSetNotifyMembers={onSetNotifyMembers}
              onSetTimeZone={onSetTimeZone}
              onSetSeat={onSetSeat} lobbyOps={lobbyOps} myTeamId={myTeam ? myTeam.id : null}
              onAddTeam={onAddTeam} onRenameTeam={onRenameTeam} onRemoveTeam={onRemoveTeam}
              invites={invites} onCreateInvite={onCreateInvite} onRevokeInvite={onRevokeInvite}
              onNameCoCommissioner={onNameCoCommissioner}
              onSwap={onSwap} onMoveStarter={onMoveStarter} onSubmitScheme={onSubmitScheme}
              onSetSeasonStart={onSetSeasonStart} loadStartWeeks={loadStartWeeks}
              loadSchemeStatus={store.schemeStatus}
              
              onSaveScoring={onSaveScoring}
              onSavePlayoffSettings={onSavePlayoffSettings}
              onSavePlayoffsFormat={onSavePlayoffsFormat}
              onSaveStandingsLadder={onSaveStandingsLadder}
              onDeleteLeague={onDeleteLeague}
            />
          )}
        </div>
        )}
      </div>
    </div>
    </PlayerCardProvider>
    </PlayerChatterProvider>
    </OwnerNamesProvider>
  );
}

