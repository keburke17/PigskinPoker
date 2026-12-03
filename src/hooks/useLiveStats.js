/* OQ-42: ask the server for live, unofficial in-game numbers while a game is on.
 *
 * Asks only when the league opted in and its week is being played: every minute while a
 * game of the week is on, once otherwise (a finished Sunday's live numbers still beat a
 * blank card until the official ones land), and again whenever the page comes back into
 * view. It reads OUR server's shared snapshot, never the provider, so how often people
 * look costs balldontlie nothing.
 *
 * What comes back is laid over a COPY of the state by withLiveStats - see
 * src/engine/live.js. Nothing here writes anything.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { liveGameOn, liveStatsOn } from "../engine/index.js";

const EVERY_MS = 60 * 1000;

export function useLiveStats(store, state) {
  const on = liveStatsOn(state);
  const week = state && state.currentPeriod ? state.currentPeriod.type + ":" + state.currentPeriod.number : "";
  const [live, setLive] = useState(null);
  /* The interval reads the latest state through this, so a write does not restart it. */
  const latest = useRef(state);
  latest.current = state;

  const load = useCallback(async () => {
    if (!on || !store.liveStats) return;
    try {
      const r = await store.liveStats();
      /* A failed read keeps the last good numbers rather than blanking the screen. */
      if (r && r.ok) setLive(r.on ? { lines: r.lines || {}, teams: r.teams || {}, readAt: r.readAt || null } : null);
    } catch {
      /* Same: a dropped request is not worth a banner on a display-only number. */
    }
  }, [store, on]);

  /* A new week, or the switch going off, starts clean. */
  useEffect(() => {
    setLive(null);
  }, [week, on]);

  useEffect(() => {
    if (!on) return undefined;
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && liveGameOn(latest.current)) load();
    }, EVERY_MS);
    const onShow = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [on, week, load]);

  return on ? live : null;
}
