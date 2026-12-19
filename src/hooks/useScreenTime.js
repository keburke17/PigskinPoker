/* Counts roughly how long the screen in front of a signed-in person stays there, for the
 * admin console's Usage tab (2026-12-19). See server/usage.js for what is made of it.
 *
 * WHAT COUNTS AS TIME: the page is visible AND the person has touched it - a tap, a key,
 * a scroll - in the last IDLE_MS. A phone that locks, a tab in the background, and a
 * laptop left open on My Team overnight all stop the count. It is a rough measure and
 * meant to be: a five-second tick, sent every couple of minutes.
 *
 * NOTHING ABOUT WHAT THEY DID is sent - which screen, which league, when, how long.
 * Failures are dropped silently; this must never get in the way of the game.
 */

import { useEffect, useRef } from "react";
import { MAX_SCREEN_BATCH, MAX_SCREEN_SECONDS } from "../storage/screenTime.js";

const TICK_MS = 5000;
const IDLE_MS = 3 * 60 * 1000;
const FLUSH_MS = 2 * 60 * 1000;

/**
 * @param {object} store     the storage adapter (needs logScreenTime)
 * @param {string|null} screen  a SCREEN_KEYS value, or null to count nothing
 * @param {string|null} leagueId
 */
export function useScreenTime(store, screen, leagueId) {
  const seg = useRef(null);
  const queue = useRef([]);
  const lastInput = useRef(Date.now());
  const where = useRef({ screen, leagueId });

  /* Close the stretch in progress, if it has any time in it. */
  const close = () => {
    const s = seg.current;
    seg.current = null;
    if (s && s.seconds > 0) queue.current.push(s);
  };
  const flush = (keepalive = false) => {
    close();
    if (!queue.current.length || !store?.logScreenTime) return;
    const batch = queue.current.splice(0, MAX_SCREEN_BATCH);
    Promise.resolve(store.logScreenTime(batch, { keepalive })).catch(() => {});
  };

  /* A change of screen starts a new stretch. Moving between screens is activity too. */
  useEffect(() => {
    if (where.current.screen !== screen || where.current.leagueId !== leagueId) close();
    where.current = { screen, leagueId };
    lastInput.current = Date.now();
  }, [screen, leagueId]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const touched = () => { lastInput.current = Date.now(); };
    const inputs = ["pointerdown", "keydown", "scroll", "touchstart", "wheel"];
    inputs.forEach((e) => window.addEventListener(e, touched, { passive: true, capture: true }));

    const tick = setInterval(() => {
      const { screen: s, leagueId: l } = where.current;
      const now = Date.now();
      if (!s || document.visibilityState !== "visible" || now - lastInput.current > IDLE_MS) { close(); return; }
      if (!seg.current) seg.current = { screen: s, leagueId: l ?? null, startedAt: new Date(now - TICK_MS).toISOString(), seconds: 0 };
      seg.current.seconds += TICK_MS / 1000;
      if (seg.current.seconds >= MAX_SCREEN_SECONDS) close();
    }, TICK_MS);
    const sender = setInterval(() => flush(false), FLUSH_MS);

    /* Leaving: send now, with keepalive, because the page may not get another chance. */
    const hidden = () => {
      if (document.visibilityState === "hidden") flush(true);
      else lastInput.current = Date.now();
    };
    document.addEventListener("visibilitychange", hidden);
    const leaving = () => flush(true);
    window.addEventListener("pagehide", leaving);

    return () => {
      inputs.forEach((e) => window.removeEventListener(e, touched, { capture: true }));
      clearInterval(tick);
      clearInterval(sender);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leaving);
      flush(true);
    };
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
}
