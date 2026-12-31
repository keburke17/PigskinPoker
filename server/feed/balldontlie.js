/* balldontlie's NFL API - the live, in-game half of the stats (docs/LIVE-STATS-PILOT.md).
 *
 * DISPLAY ONLY. What this reads is shown as an unofficial running score and is never
 * scored: final numbers still come from nflverse (server/feed/nflverse.js) through the
 * stats pull. See server/liveStats.js for the rules and server/livePull.js for the job.
 *
 * SERVER ONLY. The key is sent as a bare Authorization header, so a browser that held it
 * could hand it to anyone; tests/bundle.test.js fails if the key's name or this host
 * reaches the bundle.
 *
 * ONE RUN IS ONE MINUTE AND ABOUT 30 SECONDS OF NETLIFY'S TIME. So this client never
 * waits out a rate limit: a 429, an exhausted `x-ratelimit-remaining`, or the run's
 * deadline stops it, and what was read so far is kept. The next minute carries on.
 * (tools/compare/bdl.js, which this is cut down from, waits instead - it has all day.)
 */

export const BDL_BASE = "https://api.balldontlie.io/nfl/v1";

/** Pages a list endpoint may take in one run. A full Sunday slate is ~10 pages; the
 * injury news list was ~6 through the comparison run. */
const MAX_PAGES = 15;

/** nflverse counts the playoffs on from the regular season: 19 is the Wild Card round. */
export const FIRST_PLAYOFF_WEEK = 19;

export class LiveFeedStopped extends Error {
  constructor(why) {
    super(why);
    this.name = "LiveFeedStopped";
  }
}

/** The key, from the environment, or null when live stats are switched off. */
export function balldontlieKey(env = process.env) {
  const k = env.BALLDONTLIE_API_KEY;
  return typeof k === "string" && k.trim() ? k.trim() : null;
}

/**
 * @param {{ key: string, fetchImpl?: Function, deadline?: number }} opts
 *   `deadline` is a Date.now() value after which no new request starts.
 */
export function balldontlie({ key, fetchImpl = fetch, deadline = Infinity } = {}) {
  if (!key) throw new Error("No balldontlie key.");
  let requests = 0;
  let remaining = null;

  async function once(pathAndQuery) {
    if (Date.now() >= deadline) throw new LiveFeedStopped("out of time for this run");
    if (remaining === 0) throw new LiveFeedStopped("rate limit used up for this minute");
    requests++;
    const res = await fetchImpl(BDL_BASE + pathAndQuery, { headers: { Authorization: key } });
    const h = (n) => (res.headers && res.headers.get ? res.headers.get(n) : null);
    const left = h("x-ratelimit-remaining");
    if (left != null && Number.isFinite(Number(left))) remaining = Number(left);
    if (res.status === 429) throw new LiveFeedStopped("rate limited (429)");
    if (res.status === 401 || res.status === 403) {
      /* Not a pause: the key is wrong, expired, or on a plan without this endpoint. */
      throw new Error("balldontlie refused the key (HTTP " + res.status + ")");
    }
    if (!res.ok) throw new Error("balldontlie returned HTTP " + res.status);
    return res.json();
  }

  /** Every page of a list endpoint, following `meta.next_cursor`. */
  async function list(path, params, { whole = false } = {}) {
    const query = params.map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
    const base = path + "?" + (query ? query + "&" : "");
    const rows = [];
    let cursor = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await once(base + "per_page=100" + (cursor != null ? "&cursor=" + cursor : ""));
      if (Array.isArray(body && body.data)) rows.push(...body.data);
      cursor = body && body.meta ? body.meta.next_cursor : null;
      if (cursor == null) break;
    }
    /* A list a caller will read absences from must be all of it, or a player on page 16
     * would look like he had dropped off. */
    if (whole && cursor != null) throw new LiveFeedStopped("more than " + MAX_PAGES + " pages");
    return rows;
  }

  return {
    /** Every game of one NFL week, with its state and score. For a playoff round (nflverse's
     * weeks 19 to 22) it is every playoff game of the season, 13 at most: the provider does
     * not say how it numbers those rounds, so nothing here depends on it - roundGames in
     * server/liveStats.js picks out the round. */
    games: ({ season, week }) =>
      list("/games", [["seasons[]", season], week >= FIRST_PLAYOFF_WEEK ? ["season_types[]", 3] : ["weeks[]", week]]),
    /** Player stat lines for the given games, in progress or finished. */
    stats: ({ gameIds }) =>
      gameIds.length ? list("/stats", gameIds.map((id) => ["game_ids[]", id])) : Promise.resolve([]),
    /** Everybody on the injury news list (ALL-STAR), whatever the week - see
     * server/injuryNews.js. ~6 pages. */
    injuries: () => list("/player_injuries", [], { whole: true }),
    requests: () => requests,
  };
}
