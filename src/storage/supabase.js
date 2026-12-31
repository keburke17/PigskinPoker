/* Supabase adapter - the store. (It had a sibling: an in-memory adapter, deleted
 * once local development moved to the real stack. See src/storage/index.js.)
 *
 * SPLIT ON PURPOSE:
 *   READS  go straight to PostgREST with the PUBLISHABLE key. That key is public and
 *          ships to every browser; RLS is what makes that safe, and reading directly
 *          is also what lets Realtime work.
 *   WRITES go to a Netlify Function holding the SECRET key, which authenticates the
 *          session and enforces the commissioner/manager rules server-side. The
 *          publishable key has no write grant on any table, so a client cannot route
 *          around that function even if it tries.
 *
 * The session token lives in localStorage and travels in an Authorization header.
 */

import { createClient } from "@supabase/supabase-js";
import { hydrateLeague, recapPeriodId } from "./hydrate.js";
import { selectAll } from "./selectAll.js";
import { profileFromRow } from "./profile.js";
import { authLinkErrorForThisPageLoad } from "./authCallback.js";

/* schemes must be selected by explicit columns: the column-level grant withholds
 * submitted_at, and `*` would fail outright with 42501 rather than omitting it. */
const SCHEME_COLS = "id,period_id,team_id,type,position,player_id,resolved_at,outcome";

export function createSupabaseStore(config) {
  const { url, publishableKey, apiPath = "/api", leagueName = null } = config;
  /* Phase 3d. WHICH league this store is looking at, set from the URL by the router.
   * Before multi-league there was only ever one, discovered by scanning; now the route
   * is the authority and the scan is a fallback for a single-league deployment that has
   * not been given an id. */
  let pinnedLeagueId = config.leagueId ?? null;
  /* Phase 3c turns the auth half of this client ON.
   *
   * `persistSession` is what makes an account worth having: without it a magic-link
   * session would evaporate on reload and people would be signing in every visit, which
   * is strictly worse than the join code they already have.
   *
   * `detectSessionInUrl` is how a magic link completes - Supabase puts the tokens in
   * the URL fragment on the way back, and this is what picks them up and then cleans
   * the address bar.
   *
   * Reads are unaffected. Once someone is signed in, PostgREST sees `authenticated`
   * rather than `anon`, and every read policy and grant in the schema names both roles
   * deliberately. */
  const sb = createClient(url, publishableKey, {
    auth: { persistSession: true, detectSessionInUrl: true, autoRefreshToken: true },
  });

  /* The league every server call names, and it starts as the pinned one.
   *
   * It used to start null and was first assigned inside fetchRows, which meant that on a
   * fresh load of /l/<id> it was null until the league read came back - and `call()`
   * reads it synchronously. `whoami` races that read, so roughly half the time it went
   * out naming no league at all; verifySession cannot resolve a role without one, so the
   * answer was a 401. App reads a non-ok whoami as "a blip, keep what we had", which is
   * right for a blip and wrong here: what it kept was whatever role localStorage held
   * from the last league. The scan below still assigns it when nothing was pinned. */
  let leagueId = pinnedLeagueId;
  let listeners = new Set();
  let channel = null;
  let pushTimer = null;
  /* The access token of a signed-in account, mirrored here so `call` stays synchronous.
   * Kept current by onAuthStateChange below, which also fires on token refresh - so a
   * long session does not start sending a stale token an hour in. */
  let accountToken = null;
  sb.auth.getSession().then(({ data }) => { accountToken = data?.session?.access_token ?? null; });
  sb.auth.onAuthStateChange((_event, session) => {
    accountToken = session?.access_token ?? null;
  });

  /* For the few routes anybody may call, signed in or not. The session is asked for fresh:
   * `accountToken` is still empty while the first page loads. */
  async function callOpen(action, params, timeout = 5000) {
    try {
      const { data } = await sb.auth.getSession();
      const token = data?.session?.access_token ?? null;
      const res = await fetch(apiPath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, params: { ...params, ...(token ? { accountToken: token } : {}) } }),
        signal: AbortSignal.timeout(timeout),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.ok) return { ...body, ok: true };
      return { ok: false, reason: res.status >= 500 ? "network" : "invalid", message: body.error };
    } catch (e) {
      return { ok: false, reason: "network", message: e?.message || "Network error" };
    }
  }

  /* For operations that identify an ACCOUNT rather than a league session: creating a
   * league, listing your leagues, redeeming an invite. The token goes in the BODY,
   * because the Authorization header means "this league session" to the server. */
  async function callWithAccount(action, params, { keepalive = false } = {}) {
    if (!accountToken) {
      return { ok: false, reason: "unauthorized", message: "Sign in first." };
    }
    let res;
    try {
      res = await fetch(apiPath, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, params: { ...params, accountToken } }),
        /* Only screen time asks for it: a send as the page closes (useScreenTime.js). */
        ...(keepalive ? { keepalive: true } : {}),
      });
    } catch (e) {
      return { ok: false, reason: "network", message: e?.message || "Network error" };
    }
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) return { ...body, ok: true };
    return { ok: false, reason: res.status === 401 ? "unauthorized" : "invalid", message: body.error };
  }

  /* A league-scoped call for a league the store is not pointed at - Renew on the
   * homepage. Same authorization as `call`: the account's token, as a league session. */
  async function callLeague(id, action, params) {
    if (!id) return { ok: false, reason: "invalid", message: "No league." };
    let res;
    try {
      res = await fetch(apiPath, {
        method: "POST",
        headers: { "content-type": "application/json", ...(accountToken ? { authorization: "Bearer " + accountToken } : {}) },
        body: JSON.stringify({ action, params: { ...params, leagueId: id } }),
      });
    } catch (e) {
      return { ok: false, reason: "network", message: e?.message || "Network error" };
    }
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.ok) return { ...body, ok: true };
    return { ok: false, reason: body.reason || (res.status === 401 ? "unauthorized" : "invalid"), message: body.error };
  }

  async function call(action, params) {
    /* The account's access token, and there is no other kind. Supabase refreshes it;
     * nothing of ours is stored in localStorage for the server to trust. */
    const token = accountToken;
    let res;
    try {
      res = await fetch(apiPath, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({ action, params: { ...params, leagueId } }),
      });
    } catch (e) {
      // Network-shaped failures are retryable; the write queue will back off.
      return { ok: false, reason: "network", message: e?.message || "Network error" };
    }
    let body;
    try {
      body = await res.json();
    } catch {
      return { ok: false, reason: "network", message: "Server returned a non-JSON response" };
    }
    // Pass the whole body through. Returning only { ok, view } silently dropped the
    // session token on login, so the app looked signed in while every privileged write
    // would have 401'd. Found by driving the real login in the browser.
    if (res.ok && body.ok) return { ...body, ok: true };
    if (res.status === 409) {
      return { ok: false, reason: body.reason || "stale", view: body.view, key: body.key, message: body.error };
    }
    if (res.status === 429) {
      // Rate limited. `retryAfter` is seconds, and the login screen shows it rather
      // than telling someone to "try again later" with no idea how much later.
      return { ok: false, reason: "throttled", message: body.error, retryAfter: body.retryAfter ?? null };
    }
    if (res.status === 401) return { ok: false, reason: "unauthorized", message: body.error };
    if (res.status === 403) return { ok: false, reason: "forbidden", message: body.error };
    if (res.status >= 500) return { ok: false, reason: "network", message: body.error };
    return { ok: false, reason: "invalid", message: body.error, view: body.view };
  }

  async function fetchRows() {
    /* WHICH LEAGUE.
     *
     * The URL decides, when it says. `/l/<id>` is now the normal way to reach a league,
     * so the id arrives from the route and nothing has to be guessed.
     *
     * The scan below is what happens without one - a single-league deployment opened at
     * `/`, which is every deployment that existed before this phase. It stays because
     * taking it away would mean the existing league's bookmarks stop working.
     *
     * Note what the scan now returns: reads are league-scoped, so `select *` returns
     * only leagues this visitor may see. "More than one" therefore means genuinely
     * ambiguous FOR THEM, not merely that the database holds several. */
    let chosen = null;

    if (pinnedLeagueId) {
      const one = await sb.from("leagues").select("*").eq("id", pinnedLeagueId).maybeSingle();
      if (one.error) throw new Error("Couldn't read the league: " + one.error.message);
      /* Null here is indistinguishable from "exists but you may not see it", and that
       * is deliberate: telling a stranger a private league exists is the leak the read
       * policies were rewritten to prevent. */
      if (!one.data) return null;
      chosen = one.data;
    } else {
      const all = await sb.from("leagues").select("*");
      if (all.error) throw new Error("Couldn't read the league: " + all.error.message);

      const leagues = all.data ?? [];
      if (leagues.length === 0) return null; // nothing bootstrapped, or nothing visible

      if (leagueName) {
        // VITE_LEAGUE_NAME is retired by multi-league but still honoured, so an existing
        // deployment that sets it does not break on upgrade.
        chosen = leagues.find((l) => l.name === leagueName);
        if (!chosen) {
          throw new Error(
            'No league named "' + leagueName + '". This database has: ' +
            leagues.map((l) => '"' + l.name + '"').join(", ") +
            ". Fix VITE_LEAGUE_NAME, or remove it to use the only league."
          );
        }
      } else if (leagues.length === 1) {
        chosen = leagues[0];
      } else {
        // Ambiguous. The landing page's league picker is the answer, not an error.
        return { ambiguous: leagues.map((l) => ({ id: l.id, name: l.name })) };
      }
    }

    leagueId = chosen.id;
    const league = { data: chosen };

    const seasons = await sb.from("seasons").select("*").eq("league_id", leagueId);
    if (seasons.error) throw new Error("Couldn't read seasons: " + seasons.error.message);
    const seasonIds = (seasons.data ?? []).map((s) => s.id);

    const [teams, players, periods] = await Promise.all([
      /* ORDERED, and it matters twice.
       *
       * Without this the order is whatever PostgREST hands back, which is not promised to
       * be stable between reads - two screenshots of All Rosters in issue #29 showed
       * different teams first. That is the visible half.
       *
       * The other half is that `state.teams` order is load-bearing in the engine:
       * rankTeamsWithTiebreak leaves teams it cannot separate in INPUT order (OQ-A, the
       * five-of-six tiebreaker loop), so an unstable read makes the beneficiary of such a
       * tie unstable too. OQ-A documents that tie as going to "whichever team joined
       * first"; ordering by created_at is what makes that sentence true rather than
       * aspirational. `id` is the tiebreak of last resort so the order is total.
       *
       * `players` joined them on 2026-09-08 (issue #60): it is the pool and free-agent
       * lists on screen, and dealRosters shuffles it, so a seeded deal is only
       * replayable from a stable input order. server/league.js orders both the same
       * way - it has to, because a write hands its own hydrate back and the client
       * adopts it. */
      selectAll(() => sb.from("teams").select("*").eq("league_id", leagueId).order("created_at").order("id")),
      selectAll(() => sb.from("players").select("*").eq("league_id", leagueId).order("created_at").order("id")),
      selectAll(() => sb.from("periods").select("*").in("season_id", seasonIds).order("id")),
    ]);
    const periodIds = (periods.data ?? []).map((p) => p.id);
    const inPeriods = (t, cols = "*") =>
      periodIds.length
        ? selectAll(() => sb.from(t).select(cols).in("period_id", periodIds).order("id"))
        : Promise.resolve({ data: [] });

    const [totals, slots, stats, schemes, results, events] = await Promise.all([
      selectAll(() => sb.from("team_totals").select("*").in("season_id", seasonIds).order("id")),
      inPeriods("roster_slots"),
      inPeriods("stat_lines"),
      inPeriods("schemes", SCHEME_COLS),
      inPeriods("period_results"),
      selectAll(() => sb.from("events").select("*").in("season_id", seasonIds).order("id")),
    ]);

    for (const r of [teams, players, periods, totals, slots, stats, schemes, results, events]) {
      if (r.error) throw new Error("Couldn't read the league: " + r.error.message);
    }

    /* OQ-28: bench and free-agent points, and season averages. Display only - nothing
     * scores from it. NOT in the loop above, deliberately: a failure here must never be
     * a load failure, because a load failure blocks the whole app (useLeague.js) and a
     * database without this table yet is an ordinary state, not a broken one. It costs
     * the grey numbers and nothing else. */
    const weekLines = seasonIds.length
      ? await selectAll(() =>
          sb.from("player_week_lines").select("*").in("season_id", seasonIds).order("nfl_week").order("player_id")
        )
      : { data: [] };
    /* OQ-29: the injury report. Display only, and forgiving for the same reason. */
    const injuries = seasonIds.length
      ? await selectAll(() =>
          sb.from("player_injuries").select("*").in("season_id", seasonIds).order("nfl_week").order("player_id")
        )
      : { data: [] };
    /* The unofficial injury news (balldontlie ALL-STAR). Forgiving for the same reason. */
    const news = await selectAll(() =>
      sb.from("player_news").select("*").eq("league_id", leagueId).order("player_id")
    );
    /* OQ-31: the latest finalized week's recaps. Forgiving for the same reason - a
     * database without the table yet costs the pop-up and nothing else. */
    /* OQ-45: the stat corrections. Forgiving for the same reason - a database without
     * the table yet costs the Stat Corrections tab and nothing else. */
    const corrections = await selectAll(() =>
      sb.from("stat_corrections").select("*").eq("league_id", leagueId).order("created_at").order("id")
    );
    /* YOUR OWN unresolved scheme (Scott, 2026-12-16). The read above can never return it:
     * read_resolved_schemes hides every unprocessed scheme from every browser (OQ-9), the
     * owner's included, so the ticket showed after you submitted and was gone the next
     * time the page loaded. The server answers for your own team only. Forgiving like the
     * reads above it: a failure costs the ticket, never the load. */
    const ownSchemes = await readOwnSchemes();
    const schemeRows = schemes.data ?? [];
    const seenScheme = new Set(schemeRows.map((s) => s.id));
    const allSchemes = schemeRows.concat(ownSchemes.filter((s) => !seenScheme.has(s.id)));
    const recapPeriod = recapPeriodId(seasons.data, periods.data);
    const recaps = recapPeriod
      ? await sb.from("weekly_recaps").select("*").eq("period_id", recapPeriod)
      : { data: [] };
    return {
      leagues: [league.data],
      seasons: seasons.data ?? [],
      teams: teams.data ?? [],
      players: players.data ?? [],
      periods: periods.data ?? [],
      team_totals: totals.data ?? [],
      roster_slots: slots.data ?? [],
      stat_lines: stats.data ?? [],
      schemes: allSchemes,
      period_results: results.data ?? [],
      events: events.data ?? [],
      player_week_lines: weekLines.error ? [] : (weekLines.data ?? []),
      player_injuries: injuries.error ? [] : (injuries.data ?? []),
      player_news: news.error ? [] : (news.data ?? []),
      stat_corrections: corrections.error ? [] : (corrections.data ?? []),
      weekly_recaps: recaps.error ? [] : (recaps.data ?? []),
    };
  }

  /* The token is mirrored into accountToken by a getSession() that may not have come back
   * yet on the very first load, so ask for it here rather than skip the read. */
  async function readOwnSchemes() {
    try {
      if (!accountToken) {
        const { data } = await sb.auth.getSession();
        accountToken = data?.session?.access_token ?? null;
      }
      if (!accountToken || !leagueId) return [];
      const r = await call("myScheme", {});
      return r.ok && Array.isArray(r.schemes) ? r.schemes : [];
    } catch {
      return [];
    }
  }

  async function readView() {
    const rows = await fetchRows();
    if (!rows) return null;
    // More than one visible league and nothing chosen - the caller shows a picker.
    if (rows.ambiguous) return { _ambiguous: rows.ambiguous };
    return hydrateLeague(rows);
  }

  return {
    /* ------------------------------- reads ------------------------------- */
    async loadLeague() {
      // Throws on a genuine failure and resolves null only for "no league yet".
      // That distinction is what keeps the app from starting blank and saving
      // emptiness over real data.
      return readView();
    },

    /** Live updates so a manager watching on Sunday sees stats without refreshing. */
    subscribe(fn) {
      listeners.add(fn);
      if (!channel) {
        /* One re-read per burst, not one per row.
         *
         * Every event here costs a full league read - a dozen queries - and stat
         * entry produces them in bursts: a row changes for each box the
         * commissioner fills in, and every connected client re-reads the whole
         * league for each one. Coalescing on the trailing edge means a minute of
         * typing costs one refresh per pause instead of one per number. */
        const readAndPush = async () => {
          try {
            const v = await readView();
            if (v) listeners.forEach((l) => l(v));
          } catch {
            /* a dropped refresh is not fatal; the next event will retry */
          }
        };
        const push = () => {
          if (pushTimer) clearTimeout(pushTimer);
          pushTimer = setTimeout(() => {
            pushTimer = null;
            readAndPush();
          }, 500);
        };
        channel = sb.channel("league");
        // Realtime respects RLS, so this leaks nothing beyond the read policies.
        // `schemes` is deliberately NOT in the publication - a change event would
        // reveal that a scheme was submitted, mid-week.
        for (const table of [
          "periods", "roster_slots", "stat_lines", "period_results", "team_totals", "events", "teams",
        ]) {
          channel.on("postgres_changes", { event: "*", schema: "public", table }, push);
        }
        channel.subscribe();
      }
      return () => {
        listeners.delete(fn);
        if (listeners.size === 0 && channel) {
          if (pushTimer) {
            clearTimeout(pushTimer);
            pushTimer = null;
          }
          sb.removeChannel(channel);
          channel = null;
        }
      };
    },

    /* ----------------------------- chat (OQ-49) ---------------------------- */

    /* The feed comes through the server, which adds "First L." names; Realtime only says
     * that something changed. A separate channel from the league's on purpose: a message
     * must not cost every open screen a full league re-read. Members only - the table's
     * select policy, which Realtime applies, answers no to anybody else. */
    /* `forLeagueId` names the league outright. The Chat tab reloads the moment the address
     * changes, BEFORE the router has pointed this store at the new league - so without it
     * a league switch read the OLD league's messages and drew them against the new
     * league's teams ("a team that left the chat") until a refresh. */
    chatFeed: (playerId = null, forLeagueId = null) =>
      callLeague(forLeagueId || pinnedLeagueId || leagueId, "chatFeed", playerId ? { playerId } : {}),
    sendChat: (message) => call("sendChat", { message }),
    removeChatMessage: (id) => call("removeChatMessage", { id }),
    reportChatMessage: (id) => call("reportChatMessage", { id }),
    adminChatReports: (show = "new") => callWithAccount("adminChatReports", { show }),
    adminChatReportDone: (id, remove = false) => callWithAccount("adminChatReportDone", { id, remove }),
    subscribeChat(fn, forLeagueId = null) {
      const id = forLeagueId || pinnedLeagueId || leagueId;
      if (!id) return () => {};
      let timer = null;
      const ch = sb.channel("chat-" + id);
      ch.on("postgres_changes", { event: "*", schema: "public", table: "chat_messages", filter: "league_id=eq." + id }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; fn(); }, 300);
      });
      ch.subscribe();
      return () => {
        if (timer) clearTimeout(timer);
        sb.removeChannel(ch);
      };
    },

    /* ------------------------------- auth -------------------------------- */

    /**
     * Why the magic link that brought us here failed, if it did.
     *
     * detectSessionInUrl consumes the URL fragment. When the link WORKED that is
     * exactly right; when it did not, that fragment held the only explanation anyone
     * was ever going to get, and it went in the bin - which is what turned one
     * expired link into a sign-in loop nobody could see the cause of. The reading is
     * taken in authCallback.js before React starts; this just hands it over.
     */
    getAuthLinkError() {
      return authLinkErrorForThisPageLoad();
    },

    async logout() {
      /* Nothing server-side to destroy any more - Supabase owns the session, and
       * signOut revokes it there. The local variable is cleared first so an in-flight
       * request cannot use a token that is on its way out. */
      accountToken = null;
      try {
        await sb.auth.signOut();
      } catch {
        /* already signed out, or offline: the local token is gone either way */
      }
      return { ok: true };
    },

    /* ----------------------------- accounts ------------------------------ */

    /**
     * Send a magic link. Chosen over passwords deliberately: nothing to store, no reset
     * flow to build, and it suits a dozen people who sign in a few times a season.
     */
    async signInWithEmail(email, redirectTo = null) {
      const { error } = await sb.auth.signInWithOtp({
        email: String(email || "").trim(),
        options: {
          /* COME BACK TO THE PAGE THEY LEFT, not to the front door.
           *
           * This matters most on `/join/<code>`: sending them to the origin would
           * discard the invite code, and the screen has just promised them it would be
           * waiting. They would have to go and find the text message again.
           *
           * The hosted project's redirect allow-list must therefore permit paths -
           * `https://your-site/**`, not just the bare origin - or these are rejected
           * outright and look like broken links. docs/EMAIL-SETUP.md says so. */
          emailRedirectTo: redirectTo || globalThis.location?.href || globalThis.location?.origin,
          /* Typing an address creates an ACCOUNT and nothing else. An account only
           * becomes a member of a league by redeeming an invitation, so a stray
           * sign-up is inert - it can see nothing and act on nothing.
           *
           * NOTE FOR ANYONE DEBUGGING EMAIL: this is what decides which template
           * Supabase sends. A brand new address gets "Confirm signup"; one that
           * already exists gets "Magic Link". Both must be branded in the hosted
           * dashboard or first-time members get the unbranded default - see
           * tests/config.test.js and docs/EMAIL-SETUP.md. */
          shouldCreateUser: true,
        },
      });
      if (error) return { ok: false, reason: "invalid", message: error.message };
      return { ok: true };
    },

    /** @returns {{email, userId}|null} - the signed-in account, if any. */
    async getAccount() {
      const { data } = await sb.auth.getUser();
      if (!data?.user) return null;
      return { email: data.user.email, userId: data.user.id };
    },


    /* Player profiles (Scott, 2026-12-15). The person's own row is read straight from
     * the database (RLS lets you read your own and nobody else's); every save goes
     * through the server, which checks it. `null` means "could not read" - a database
     * without the profile columns yet, or offline - and the screens then never block
     * anybody on a name they cannot save. */
    async getProfile() {
      const { data: u } = await sb.auth.getUser();
      if (!u?.user) return null;
      const { data, error } = await sb.from("profiles")
        .select("user_id, first_name, last_name, favorite_team, bio, color_schemes, created_at")
        .eq("user_id", u.user.id).maybeSingle();
      if (error) return null;
      /* The leagues-open tick box lives with the email switches; a database without
       * the column yet reads as unticked. */
      const { data: prefs } = await sb.from("notification_prefs").select("site_news").eq("user_id", u.user.id).maybeSingle();
      return profileFromRow({ ...data, news_emails: prefs?.site_news === true });
    },
    saveProfile: async (profile) => {
      const r = await callWithAccount("saveProfile", { profile });
      return r.ok ? { ok: true, profile: profileFromRow(r.profile) } : r;
    },
    /* Who holds each team in this league, as "First L.", keyed by the team's legacy id.
     * Members only - the database answers nobody else (pp_league_owner_names). Empty on
     * any failure: a missing name is never worth an error. */
    async ownerNames(forLeagueId = null) {
      const id = forLeagueId || pinnedLeagueId || leagueId;
      if (!id) return {};
      const { data, error } = await sb.rpc("pp_league_owner_names", { l: id });
      if (error || !Array.isArray(data)) return {};
      const out = {};
      for (const row of data) if (row.team_legacy_id && !out[row.team_legacy_id]) out[row.team_legacy_id] = row.owner_name;
      return out;
    },

    /** What the server says this credential is - the only authority on an account's role. */
    whoami: () => call("whoami", {}),

    /* --------------------- leagues, invites, membership ------------------ */

    /** Point this store at a league. The router calls it; nothing else should. */
    setLeagueId(id) {
      if (id === pinnedLeagueId) return false;
      pinnedLeagueId = id ?? null;
      leagueId = id ?? null;
      return true; // changed - the caller reloads
    },
    getLeagueId: () => pinnedLeagueId || leagueId,

    /* These three are about an ACCOUNT rather than a league, so they carry the account
     * token in the body. `call` would send it as the Authorization header, which the
     * server reads as a league session - correct everywhere else, wrong here. */
    /* `opts` is issue #75's table: { mode: "table", seats, fill, teamName }. A season sends
     * { teamName } - its commissioner gets a team too (OQ-35). */
    createLeague: (name, year, visibility, opts = {}) =>
      callWithAccount("createLeague", { name, year, visibility, ...opts }),
    myLeagues: () => callWithAccount("myLeagues", {}),
    myLeagueScores: () => callWithAccount("myLeagueScores", {}),
    /* OQ-48 (Scott, 2026-12-17): renewing a league for next season, and the trophy case.
     * Renew is pressed from the homepage, outside any league, so these name the league
     * themselves rather than using the one the store is pointed at. */
    renewalStatus: (id) => callLeague(id, "renewalStatus", {}),
    renewLeague: (id, startWeek = null) => callLeague(id, "renewLeague", { startWeek }),
    leagueHistory: (id = null) => callLeague(id || pinnedLeagueId || leagueId, "leagueHistory", {}),
    playerCard: (teamId, id = null) => callLeague(id || pinnedLeagueId || leagueId, "playerCard", { teamId }),
    myTrophies: () => callWithAccount("myTrophies", {}),
    leaveLeague: (id = null) => callLeague(id || pinnedLeagueId || leagueId, "leaveLeague", {}),
    /* OQ-41: the NFL weeks a new season league may start in. */
    seasonStartOptions: (year, tz) => callWithAccount("seasonStartOptions", { year, tz }),
    /* `teamName` names the team an open invite makes for you; ignored when the invite
     * hands over an existing team. */
    redeemInvite: (code, teamName = null) => callWithAccount("redeemInvite", { code, teamName }),

    /* The site-admin screen (issue #40). Account-scoped for the same reason: the head
     * coaches are ONE list shared by every league, so there is no league to be a
     * commissioner of. `adminWhoami` answers only for the caller - the list of admins
     * is never sent to a browser. */
    adminWhoami: () => callWithAccount("adminWhoami", {}),
    /* The Feedback button (2026-12-15): anyone signed in sends; the admins read. */
    sendFeedback: (feedback) => callWithAccount("sendFeedback", { feedback }),
    /* Screen time (2026-12-19) for the admins' Usage tab: src/hooks/useScreenTime.js. */
    logScreenTime: (entries, opts = {}) => callWithAccount("logScreenTime", { entries }, opts),
    adminUsage: (days = 7) => callWithAccount("adminUsage", { days }),
    /* Advanced Stats clicks (2026-12-21). Failures dropped: it must never get in the way. */
    statClick: (leagueId, part) => Promise.resolve(callWithAccount("statClick", { leagueId, part })).catch(() => {}),
    /* The homepage game previews (2026-12-20). Counted signed OUT as well - the people
     * the previews are for have no account yet - so the account token goes only if
     * there is one. Never awaited by the screen: a count that fails changes nothing. */
    previewOpened: async (game, visitor) => {
      try {
        const res = await fetch(apiPath, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "previewOpened", params: { game, visitor, ...(accountToken ? { accountToken } : {}) } }),
        });
        return { ok: res.ok };
      } catch {
        return { ok: false };
      }
    },
    /* The site's traffic (2026-12-20): every page shown, signed out too, like the
     * previews. Fire and forget. */
    pageViewed: async (view) => {
      try {
        /* Asked fresh rather than read from `accountToken`, which is still empty on the
         * first page while the session loads - that would count every returning player's
         * homepage visit as a stranger's. */
        const { data } = await sb.auth.getSession();
        const token = data?.session?.access_token ?? null;
        await fetch(apiPath, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "pageViewed", params: { ...view, ...(token ? { accountToken: token } : {}) } }),
        });
      } catch { /* a count, not a feature */ }
    },
    /* Beat the Champ (2026-12-22). Works signed out; the token goes along when there is
     * one. A slow or missing server must never hold up a hand, so each call gives up. */
    champBoard: (top) => callOpen("champBoard", { top }),
    dealChampHand: (hand) => callOpen("dealChampHand", hand, 2500),
    redrawChampCard: (move) => callOpen("redrawChampCard", move),
    finishChampHand: (handId, moves) => callOpen("finishChampHand", { handId, moves }, 10000),
    setChampName: (name) => callOpen("setChampName", { name }, 10000),
    claimChampHands: (handIds) => callOpen("claimChampHands", { handIds }, 10000),
    adminChampNames: (ask = {}) => callWithAccount("adminChampNames", ask),
    adminClearChampName: (name) => callWithAccount("adminClearChampName", { name }),
    adminChampUsage: () => callWithAccount("adminChampUsage", {}),
    adminRemoveChampName: (name, allow = false) => callWithAccount("adminRemoveChampName", { name, allow }),
    adminTraffic: () => callWithAccount("adminTraffic", {}),
    adminFeedback: (show = "new") => callWithAccount("adminFeedback", { show }),
    adminSavedCopies: (query = "") => callWithAccount("adminSavedCopies", { query }),
    adminRestoreCopy: (snapshotId) => callWithAccount("adminRestoreCopy", { snapshotId }),
    adminFeedbackDone: (id, done = true) => callWithAccount("adminFeedbackDone", { id, done }),
    listCoaches: () => callWithAccount("listCoaches", {}),
    setCoach: (team, name) => callWithAccount("setCoach", { team, name }),
    syncCoaches: () => callWithAccount("syncCoaches", {}),
    /* The admin console (docs/PLAN-AUTOMATIC-LEAGUES.md step 4). Read-only; the server
     * refuses anybody who is not in site_admins. */
    adminLeagues: () => callWithAccount("adminLeagues", {}),
    setSeasonStart: (startWeek, maxTeams) => call("setSeasonStart", { startWeek, maxTeams }),
    adminAlerts: () => callWithAccount("adminAlerts", {}),
    adminPeople: () => callWithAccount("adminPeople", {}),
    adminLeague: (leagueId) => callWithAccount("adminLeague", { leagueId }),
    adminRefreshInjuries: (leagueId) => callWithAccount("adminRefreshInjuries", { leagueId }),
    adminSetLineupLock: (leagueId, mode) => callWithAccount("adminSetLineupLock", { leagueId, mode }),
    adminSetClock: (leagueId, patch) => callWithAccount("adminSetClock", { leagueId, ...patch }),
    adminStatLine: (leagueId, teamId, slot, opts = {}) =>
      callWithAccount("adminStatLine", { leagueId, teamId, slot, line: opts.line ?? null, revert: !!opts.revert }),
    adminSetRosterLock: (leagueId, locked) => callWithAccount("adminSetRosterLock", { leagueId, locked }),
    adminSetPlayerLock: (leagueId, teamId, playerId, locked) =>
      callWithAccount("adminSetPlayerLock", { leagueId, teamId, playerId, locked }),
    adminSetLiveStats: (leagueId, enabled) => callWithAccount("adminSetLiveStats", { leagueId, enabled }),
    adminSetCommissioner: (leagueId, teamId) => callWithAccount("adminSetCommissioner", { leagueId, teamId }),
    /* OQ-41, step #8c (2026-12-11). `change` is { action, playerId, name, position, team, status }. */
    adminSetNflWeek: (leagueId, nflWeek) => callWithAccount("adminSetNflWeek", { leagueId, nflWeek }),
    adminPoolPlayer: (leagueId, change) => callWithAccount("adminPoolPlayer", { leagueId, ...change }),
    adminSetPlayoffSettings: (leagueId, settings) => callWithAccount("adminSetPlayoffSettings", { leagueId, ...settings }),
    adminSetStandingsLadder: (leagueId, kind, custom) => callWithAccount("adminSetStandingsLadder", { leagueId, kind, custom }),
    /* OQ-41, step #9. `change` is { teamId, kind: swap | move | scheme, slot, benchIndex, fromSlot, toSlot, scheme }. */
    adminManageRoster: (leagueId, change) => callWithAccount("adminManageRoster", { leagueId, ...change }),
    adminStep: (leagueId, step, opts = {}) =>
      callWithAccount("adminStep", { leagueId, step, expect: opts.expect ?? null, week: opts.week ?? null, apply: !!opts.apply }),

    createInvite: (teamId, role, opts = {}) =>
      call("createInvite", { teamId, role, expiresAt: opts.expiresAt ?? null, maxUses: opts.maxUses ?? null }),
    listInvites: () => call("listInvites", {}),
    revokeInvite: (inviteId) => call("revokeInvite", { inviteId }),
    listMembers: () => call("listMembers", {}),
    setMemberRole: (userId, role) => call("setMemberRole", { userId, role }),
    setLeagueVisibility: (visibility) => call("setLeagueVisibility", { visibility }),

    /* Deleting takes the league and everything in it, so it carries the name the
     * commissioner typed and the server checks it against the row before anything
     * happens. See deleteLeague in server/operations.js. */
    deleteLeague: (confirmName) => call("deleteLeague", { confirmName }),

    /* ------------------------------- writes ------------------------------ */
    swapLineupSlot: (teamId, slot, benchIndex, expect) =>
      call("swapLineupSlot", { teamId, slot, benchIndex, expect }),
    swapStarterSlots: (teamId, fromSlot, toSlot, benchIndex, expect) =>
      call("swapStarterSlots", { teamId, fromSlot, toSlot, benchIndex, expect }),
    submitScheme: (teamId, scheme, expect) => call("submitScheme", { teamId, scheme, expect }),

    /* A team's name. A manager may rename his OWN team and the commissioner may rename
     * any of them - the server decides that, and it is a route of its own rather than a
     * whole-blob write because a manager cannot make one of those. See renameTeam in
     * server/operations.js. No `expect`: last writer wins on a label. */
    renameTeam: (teamId, name) => call("renameTeam", { teamId, name }),
    /* No refreshPlayerPool or setNflWeek since 2026-12-11 (OQ-41, #8c) - both are the
     * site admins', above. */

    /* The lineup lock, kickoff and injury refreshes, and the three clock switches are
     * the site admins' since 2026-12-10 (OQ-41) - see the admin* calls above. */
    /* OQ-42: live, unofficial in-game numbers - display only, nothing is scored from them.
     * The switch is the site admins' since 2026-12-11 (adminSetLiveStats above).
     * `liveStats` reads the server's shared snapshot, never the provider. */
    liveStats: () => call("liveStats", {}),
    /* WHICH teams have a scheme in this week - team ids only, commissioner only (the
     * server refuses anyone else). See schemeStatus in server/operations.js. */
    schemeStatus: () => call("schemeStatus", {}),
    setNotifyMembers: (enabled) => call("setNotifyMembers", { enabled }),
    setTimeZone: (tz) => call("setTimeZone", { tz }),
    /* Issue #75: "seated", "sitting_out" or "left", for your own team - or anybody's, if you
     * are the commissioner. "waiting" is read as "seated" (2026-12-16, no line any more). */
    setSeat: (teamId, seat) => call("setSeat", { teamId, seat }),
    /* The Weekly league's size, and removing a player - both commissioner-only. */
    setTableSeats: (seats) => call("setTableSeats", { seats }),
    removeFromTable: (teamId) => call("removeFromTable", { teamId }),
    /* OQ-37, Last Digit. The scores are read through the server rather than straight from
     * nflverse, so the browser sees exactly the games the server's lock rule sees. */
    lastDigitGames: () => call("lastDigitGames", {}),
    nflSchedule: () => call("nflSchedule", {}),
    dealLastDigitTeams: () => call("dealLastDigitTeams", {}),
    setLastDigitTeam: (teamId, nflTeam) => call("setLastDigitTeam", { teamId, nflTeam }),

    /* No mutateLeague since 2026-12-11 (OQ-41, step #10): the whole-league save is gone,
     * and each commissioner screen sends only its own change. */
    addTeam: (name) => call("addTeam", { name }),
    removeTeam: (teamId) => call("removeTeam", { teamId }),
    nameCoCommissioner: (teamId) => call("nameCoCommissioner", { teamId }),
    setScoring: (config) => call("setScoring", { config }),
    setPlayoffSettings: (settings) => call("setPlayoffSettings", settings),
    setPlayoffsFormat: (format, startRound) => call("setPlayoffsFormat", { format, startRound }),
    /* OQ-51: the standings ladder, until the first deal. */
    setStandingsLadder: (kind, custom) => call("setStandingsLadder", { kind, custom }),
  };
}
