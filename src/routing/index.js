/* Routing, hand-written.
 *
 * WHY NO DEPENDENCY. CLAUDE.md is explicit that dependencies stay boring, because this
 * is handed to a hobbyist and every one of them is something he has to maintain.
 * react-router would be the obvious reach, and its last three major versions were each
 * effectively a rewrite - that is precisely the maintenance this project is avoiding.
 * What is actually needed here is small enough to read in one sitting:
 *
 *   /                        the landing page - sign in, redeem a code, create a league
 *   /join/<code>             a shared invite link, code prefilled
 *   /l/<leagueId>            a league, default tab
 *   /l/<leagueId>/<tab>      a league, on a named tab
 *   /admin                   the site admins' console - NOT inside a league (issue #40):
 *                            /admin/problems, /admin/coaches, /admin/l/<leagueId>
 *
 *   /beat-the-champ          the homepage's quick game - no sign-in, no league
 *   /beat-the-champ/leaderboard            its daily leaderboard
 *   /beat-the-champ/leaderboard/<handId>   the same, from the sign-in email: the hand to post
 *
 *   /notify                  "email me when leagues open", from its sign-in email
 *
 * That is seven shapes and no nesting. `/admin` sits outside `/l/` deliberately: the head
 * coaches are one list shared by every league, so hanging it off a league id would be a
 * lie about what it edits. It is a route rather than a tab for the same reason, even
 * though the app draws a nav pill for it. A router that also does data loading, lazy routes
 * and nested layouts would be solving problems this app does not have.
 *
 * The History API is doing the work. `popstate` covers the back button, which is the
 * thing people actually miss when navigation is component state.
 */

/* These are the tab KEYS from App's NAV, not their labels - `hub` is the one that
 * catches you out, because it is labelled "Rosters". They must match exactly: a key
 * missing from this list is written into the URL happily and then silently parsed back
 * as DEFAULT_TAB, so the address bar and the screen disagree and a shared deep link takes
 * someone to the wrong tab. */
export const TABS = ["home", "myteam", "hub", "results", "rules", "comm", "schedule", "chat"];

/**
 * Where a bare /l/<leagueId> lands, and the tab whose segment buildPath omits.
 *
 * It was "home" - the season standings - until issues #29 and #30 moved the week in
 * progress onto `results` and made that the screen the app is for. Every other fantasy
 * app opens on the current week; standings are a place you visit, not a place you land.
 *
 * ONE CONSTANT ON PURPOSE. Changing this changes what an existing bookmark to /l/<id>
 * opens, which is a real consequence and should be one edit made deliberately rather
 * than three literals that have to be found. Nothing breaks either way: /l/<id>/home is
 * still the standings, and every deep link that names its tab is unaffected.
 */
export const DEFAULT_TAB = "results";

/** Parse a path into a route. Unknown shapes fall back to the landing page rather than
 *  erroring - a bad URL should show something, not a blank screen. */
export function parsePath(pathname) {
  const parts = String(pathname || "/").split("/").filter(Boolean);

  // Not league-scoped, and its own gate: the screen asks the server whether the signed-in
  // account is a site admin. A URL is not authorization - anyone may type this one.
  if (parts[0] === "admin") {
    /* The console's three places: /admin/problems, /admin/coaches, and one league at
     * /admin/l/<id>. A bare /admin, or anything else under it, is the league list. */
    if (parts[1] === "l" && parts[2]) return { name: "admin", leagueId: decodeURIComponent(parts[2]) };
    if (parts[1] === "problems" || parts[1] === "coaches" || parts[1] === "overview" || parts[1] === "people" || parts[1] === "feedback" || parts[1] === "copies" || parts[1] === "chat" || parts[1] === "usage" || parts[1] === "traffic" || parts[1] === "champ") return { name: "admin", section: parts[1] };
    return { name: "admin" };
  }

  if (parts[0] === "beat-the-champ") {
    if (parts[1] !== "leaderboard") return { name: "champ" };
    return parts[2] ? { name: "champ", view: "board", hand: parts[2] } : { name: "champ", view: "board" };
  }

  if (parts[0] === "notify") return { name: "notify" };

  if (parts[0] === "join") {
    // The code may legitimately be absent - /join is still the redeem screen, just with
    // an empty box.
    return { name: "join", code: parts[1] ? decodeURIComponent(parts[1]) : "" };
  }

  if (parts[0] === "l" && parts[1]) {
    /* `help` was a tab until 2026-11-14, when it folded into Rules. An old link to it
     * still lands somewhere sensible rather than on the default tab. */
    const seg = parts[2] === "help" ? "rules" : parts[2];
    const tab = seg && TABS.includes(seg) ? seg : DEFAULT_TAB;
    return { name: "league", leagueId: parts[1], tab };
  }

  return { name: "landing" };
}

/** The inverse. Kept next to parsePath so the two cannot drift apart. */
export function buildPath(route) {
  if (!route) return "/";
  if (route.name === "admin") {
    if (route.leagueId) return "/admin/l/" + encodeURIComponent(route.leagueId);
    if (route.section === "problems" || route.section === "coaches" || route.section === "overview" || route.section === "people" || route.section === "feedback" || route.section === "copies" || route.section === "chat" || route.section === "usage" || route.section === "traffic" || route.section === "champ") return "/admin/" + route.section;
    return "/admin";
  }
  if (route.name === "champ") return "/beat-the-champ" + (route.view === "board" ? "/leaderboard" + (route.hand ? "/" + encodeURIComponent(route.hand) : "") : "");
  if (route.name === "notify") return "/notify";
  if (route.name === "join") return route.code ? "/join/" + encodeURIComponent(route.code) : "/join";
  if (route.name === "league") {
    const tab = route.tab && route.tab !== DEFAULT_TAB ? "/" + route.tab : "";
    return "/l/" + route.leagueId + tab;
  }
  return "/";
}

export const currentRoute = () => parsePath(globalThis.location?.pathname ?? "/");

/**
 * Navigate.
 *
 * `replace` matters more than it looks: redeeming an invite should REPLACE /join/<code>
 * rather than push, so pressing back afterwards does not drop someone onto a code they
 * have already spent.
 */
export function navigate(route, { replace = false } = {}) {
  const path = buildPath(route);
  if (!globalThis.history) return;
  if (path === globalThis.location.pathname) return; // no-op, and no spurious popstate
  globalThis.history[replace ? "replaceState" : "pushState"]({}, "", path);
  // pushState does not fire popstate, so listeners are told explicitly. One event name
  // for both directions keeps the subscriber in useRoute trivial.
  globalThis.dispatchEvent(new PopStateEvent("popstate"));
}

/** Subscribe to route changes. Returns an unsubscribe. */
export function onRouteChange(handler) {
  const fn = () => handler(currentRoute());
  globalThis.addEventListener?.("popstate", fn);
  return () => globalThis.removeEventListener?.("popstate", fn);
}
