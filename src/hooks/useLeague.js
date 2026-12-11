/* useLeague - the whole read/write lifecycle in one hook.
 *
 * Replaces the artifact's `update(s => ...)`, which cloned and re-saved the entire
 * league on every change. Each operation here writes only what it touches.
 *
 * PRESERVED BEHAVIOUR (docs/DATA-MODEL.md "Do not change"):
 *
 *   1. THE REFUSAL TO SILENTLY START BLANK. A load error that is not "no league yet"
 *      does NOT fall back to an empty league - it retries with staged backoff and then
 *      blocks. Starting blank would let the save path write emptiness over real data.
 *      This matters MORE now, not less.
 *   2. THE STRONG SAVE GUARANTEE. Aggressive saving, retries, the status bar and Save
 *      Now all survive; only the cost changed. See storage/writeQueue.js.
 *
 * NEW: conflicts are surfaced, never resolved by overwriting. There is no
 * last-write-wins path anywhere in this file.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { loadIdentity, saveIdentity } from "../storage/index.js";
import { isAmbiguousRead } from "../storage/types.js";
import { createWriteQueue } from "../storage/writeQueue.js";
import { vkey } from "../storage/hydrate.js";
import { moveStarter, unmoveStarter } from "../engine/index.js";
import { failureBanner } from "./opError.js";

const MAX_LOAD_ATTEMPTS = 3;

export function useLeague(store) {
  const [view, setView] = useState(null);
  const [identity, setIdentity] = useState({ role: null, teamId: null });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  /* Distinct from loadFailed: the database answered correctly and simply has no league
   * in it yet. That is a deployment step that has not been run, not an error - and it
   * needs its own screen, or the app just sits on "Loading..." forever. */
  const [noLeague, setNoLeague] = useState(false);
  const [loadErrorDetail, setLoadErrorDetail] = useState(null);
  const [saveState, setSaveState] = useState({ status: "saved", lastSavedAt: null, error: null });
  const [conflict, setConflict] = useState(null);
  const [opError, setOpError] = useState(null);

  const viewRef = useRef(null);
  const loadAttempt = useRef(0);
  const loadRetryTimer = useRef(null);
  const queueRef = useRef(null);
  /* A refresh arrived while our own writes were in flight and was set aside rather
   * than applied on top of them. Picked up once the queue drains. */
  const missedRefresh = useRef(false);

  viewRef.current = view;

  /* ------------------------------- loading ------------------------------- */
  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const next = await store.loadLeague();
      loadAttempt.current = 0;
      if (loadRetryTimer.current) {
        clearTimeout(loadRetryTimer.current);
        loadRetryTimer.current = null;
      }
      /* An ambiguous read is not a league, so it does not become the view.
       *
       * It is the store saying it was asked for a league without being told which, and
       * can see more than one. Parking it in `view` was a crash waiting for whichever
       * render reached it first, because every screen reads the view as a league -
       * `view.teams` and `view.currentPeriod` included - and it has neither. One did:
       * see the league gate in App.jsx. */
      setView(isAmbiguousRead(next) ? null : next);
      /* Still not "no league": there are several, and none of them was named. The
       * landing page is already showing them. */
      setNoLeague(next === null);
      setLoading(false);
    } catch (e) {
      // Do NOT fall back to an empty league. Retry a few times, then block.
      const detail = e?.message || String(e);
      setLoadErrorDetail(detail);
      loadAttempt.current += 1;
      if (loadAttempt.current <= MAX_LOAD_ATTEMPTS) {
        if (loadRetryTimer.current) clearTimeout(loadRetryTimer.current);
        loadRetryTimer.current = setTimeout(load, loadAttempt.current * 2000);
        return;
      }
      setLoadFailed(true);
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    setIdentity(loadIdentity());
    load();
    return () => {
      if (loadRetryTimer.current) clearTimeout(loadRetryTimer.current);
    };
  }, [load]);

  useEffect(() => {
    saveIdentity(identity);
  }, [identity]);

  /* --------------------------- the write queue --------------------------- */
  if (!queueRef.current) {
    queueRef.current = createWriteQueue({
      onStatus: (s) => setSaveState(s),
    });
  }
  const queue = queueRef.current;

  useEffect(() => () => queue.dispose(), [queue]);

  /* Live updates from the store (Phase 2c: Supabase Realtime lands here unchanged).
   *
   * A refresh is NEVER applied while our own writes are still in flight. Realtime
   * fires on our own rows too, so a lineup swap or a typed stat would be answered,
   * half a second later, by a snapshot taken before it - the change appearing, then
   * reverting, then re-appearing when the write finished. What we set aside is not
   * dropped: `missedRefresh` re-reads once the queue is empty. */
  useEffect(() => {
    if (!store.subscribe) return undefined;
    return store.subscribe((next) => {
      if (!next) return;
      if (queue.hasPending()) {
        missedRefresh.current = true;
        return;
      }
      setView(next);
    });
  }, [store, queue]);

  /* The catch-up for the subscription above: as soon as nothing of ours is in
   * flight, pick up the refresh it set aside. */
  useEffect(() => {
    if (saveState.status !== "saved" || !missedRefresh.current) return undefined;
    missedRefresh.current = false;
    let cancelled = false;
    store
      .loadLeague()
      .then((next) => {
        if (!cancelled && next && !queue.hasPending()) setView(next);
      })
      .catch(() => {
        /* the next realtime event will bring it round again */
      });
    return () => {
      cancelled = true;
    };
  }, [saveState.status, store, queue]);

  /* Flush on the three moments a pending write could otherwise be lost. */
  useEffect(() => {
    const flush = () => queue.flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [queue]);

  /* --------------------------- result handling --------------------------- */
  const handle = useCallback((result) => {
    if (!result) return;
    if (result.ok) {
      if (result.view) setView(result.view);
      return;
    }
    if (result.view) setView(result.view); // always show the truth
    if (result.reason === "stale") {
      setConflict({
        key: result.key,
        message: "Someone else just updated the league - reloaded.",
      });
      return;
    }
    /* EVERY OTHER REFUSAL BECOMES A BANNER, which used not to be true.
     *
     * This was a chain of else-ifs ending at `network` with nothing after it, so
     * `forbidden`, `unauthorized`, `throttled` and the server's `unlocked` fell off the
     * end in silence - the change did not happen, the server's view replaced it, and
     * the screen said nothing. See src/hooks/opError.js, which now owns the wording and
     * is where the reasoning lives. */
    setOpError(failureBanner(result));
  }, []);

  const versions = () => viewRef.current?._meta?.versions ?? {};


  const immediate = useCallback(
    (key, fn) => {
      setOpError(null);
      return queue.enqueue(
        key,
        async () => {
          const r = await fn();
          handle(r);
          return r;
        },
        true
      );
    },
    [queue, handle]
  );

  /* ------------------------------ operations ----------------------------- */

  /** Move the two players on screen NOW, then write it.
   *
   * A swap is a straight exchange of one starter and one bench player - the same
   * two lines the artifact ran in place (`onSwap`), and the same two the server
   * runs. Showing it immediately is therefore not a guess about what the server
   * will do; it is the same move, drawn without waiting for the round trip. A
   * refusal still wins: if it carries the real league (someone else moved first)
   * `handle` puts that on screen, and if it does not, swapLineupSlot below undoes
   * the move itself.
   *
   * Versions are untouched on purpose: the write still carries the versions we
   * last saw from the server, so the compare-and-swap still catches a conflict. */
  const applySwapLocally = useCallback((teamId, slot, benchIndex) => {
    setView((prev) => {
      const team = prev?.teams?.find((t) => t.id === teamId);
      if (!team || !team.roster) return prev;
      const starterId = team.roster.starters[slot];
      const benchId = team.roster.bench[benchIndex];
      /* The MANUAL locks only, deliberately - not the league's kickoff policy.
       *
       * This function is its own inverse: the refusal path below calls it again to put
       * the two players back. A clock check here could pass on the way out and fail on
       * the way back, in the second either side of a kickoff, and the screen would keep
       * a move the server refused. The lineup editor already hides a locked player, and
       * a refusal carries the server's own view, so nothing is lost by staying out of
       * it. See src/engine/lineupLock.js. */
      const locks = prev.lockedPlayerIds || {};
      if ((starterId && locks[starterId]) || (benchId && locks[benchId])) return prev;
      const nextBench = team.roster.bench.slice();
      nextBench[benchIndex] = starterId;
      return {
        ...prev,
        teams: prev.teams.map((t) =>
          t.id !== teamId
            ? t
            : {
                ...t,
                roster: {
                  ...t.roster,
                  starters: { ...t.roster.starters, [slot]: benchId },
                  bench: nextBench,
                },
              }
        ),
      };
    });
  }, []);

  const swapLineupSlot = useCallback(
    (teamId, slot, benchIndex) => {
      applySwapLocally(teamId, slot, benchIndex);
      return immediate(vkey.starterSlot(teamId, slot), async () => {
        const r = await store.swapLineupSlot(teamId, slot, benchIndex, versions());
        /* Put the two players back if the swap was refused and the refusal did not
         * carry the real league with it - "that player is locked" does not. Without
         * this the move would sit there on screen beside the message saying it did
         * not happen. A swap is its own inverse, so running it again undoes it
         * without disturbing anything else that moved in the meantime.
         *
         * A network failure is NOT a refusal: the queue is still retrying it, and
         * undoing would take away a move that is about to succeed. */
        if (r && !r.ok && !r.view && r.reason !== "network") {
          applySwapLocally(teamId, slot, benchIndex);
        }
        return r;
      });
    },
    [store, immediate, applySwapLocally]
  );

  /** Two starters trading places, or the three-way TE-to-FLEX move (OQ-34). Drawn at
   * once and undone on a refusal, exactly as swapLineupSlot above - except that a
   * three-way move is not its own inverse, so the undo is unmoveStarter. Manual locks
   * only, for the same reason given on applySwapLocally. */
  const moveSeq = useRef(0);
  const applyStarterMoveLocally = useCallback((teamId, fromSlot, toSlot, benchIndex, undo) => {
    setView((prev) => {
      const team = prev?.teams?.find((t) => t.id === teamId);
      if (!team || !team.roster) return prev;
      const r = team.roster;
      const locks = prev.lockedPlayerIds || {};
      const ids = [r.starters[fromSlot], r.starters[toSlot], benchIndex == null ? null : r.bench[benchIndex]];
      if (ids.some((id) => id && locks[id])) return prev;
      const roster = (undo ? unmoveStarter : moveStarter)(r, fromSlot, toSlot, benchIndex);
      return { ...prev, teams: prev.teams.map((t) => (t.id !== teamId ? t : { ...t, roster })) };
    });
  }, []);

  const swapStarterSlots = useCallback(
    (teamId, fromSlot, toSlot, benchIndex = null) => {
      applyStarterMoveLocally(teamId, fromSlot, toSlot, benchIndex, false);
      /* Its own queue key per move. The queue keeps one pending write per key, so a
       * key shared with the next tap would let that tap replace this move unsent -
       * after it had already been drawn. */
      moveSeq.current += 1;
      return immediate("move:" + teamId + ":" + moveSeq.current, async () => {
        const r = await store.swapStarterSlots(teamId, fromSlot, toSlot, benchIndex, versions());
        if (r && !r.ok && !r.view && r.reason !== "network") {
          applyStarterMoveLocally(teamId, fromSlot, toSlot, benchIndex, true);
        }
        return r;
      });
    },
    [store, immediate, applyStarterMoveLocally]
  );

  const submitScheme = useCallback(
    (teamId, scheme) =>
      immediate(vkey.scheme(teamId), () => store.submitScheme(teamId, scheme, versions())),
    [store, immediate]
  );

  /* Naming a team. A manager's own, or any of them if the commissioner is asking - the
   * server settles which (renameTeam in server/operations.js). It is a fine-grained
   * write like the two above rather than an ops.mutate(), because mutate() is the
   * commissioner-only whole-blob write and a manager's rename could never get past it. */
  const renameTeam = useCallback(
    (teamId, name) => immediate("renameTeam:" + teamId, () => store.renameTeam(teamId, name)),
    [store, immediate]
  );

  /* Rebuild the pool from the live depth charts. Returns the server's report of what it
   * changed so the screen can show it - the point of the button is not that the pool got
   * refreshed, it is seeing WHAT moved before dealing. */
  const [poolReport, setPoolReport] = useState(null);
  const refreshPlayerPool = useCallback(
    () =>
      /* The report is captured INSIDE the queued call, not from what `immediate`
       * resolves to: the write queue's flush() returns nothing per entry, so reading the
       * response from the outside always got undefined and the screen stayed blank while
       * the refresh had in fact worked. Found in the running app on 2026-08-28. */
      immediate("refreshPool", async () => {
        const r = await store.refreshPlayerPool(versions());
        setPoolReport(r && r.ok ? (r.report ?? null) : null);
        return r;
      }),
    [store, immediate]
  );

  /* Correct which NFL week this period plays. League week is not NFL week (see
   * server/schedule.js), and every later week counts forward from the correction, so
   * this is normally pressed once a season rather than weekly. */
  const setNflWeek = useCallback(
    (nflWeek) => immediate("setNflWeek", () => store.setNflWeek(nflWeek, versions())),
    [store, immediate]
  );

  /* OQ-41: move a season's start later, or change how many teams it takes - only until
   * Week 1 is dealt. The server checks both. */
  const setSeasonStart = useCallback(
    (startWeek, maxTeams) => immediate("setSeasonStart", () => store.setSeasonStart(startWeek, maxTeams)),
    [store, immediate]
  );

  /* Issue #57 / OQ-6: whether this league emails its managers when the week moves.
   * Off by default - switching it on starts mail landing in twelve inboxes, so it is a
   * decision rather than a setting that drifts on. Each member can still turn off any
   * message from its own footer. */
  const setNotifyMembers = useCallback(
    (enabled) => immediate("setNotifyMembers", () => store.setNotifyMembers(enabled)),
    [store, immediate]
  );

  /* The league's time zone - a setting of its own since 2026-12-01, chosen at creation. */
  const setTimeZone = useCallback(
    (tz) => immediate("setTimeZone", () => store.setTimeZone(tz)),
    [store, immediate]
  );

  /* Issue #75: sit out, come back, leave or rejoin a table. Your own seat, or anybody's
   * if you are the dealer - the server decides which, and whether a seat is free. */
  const setSeat = useCallback(
    (teamId, seat) => immediate("setSeat:" + teamId, () => store.setSeat(teamId, seat)),
    [store, immediate]
  );

  /* OQ-39: the lobby. The server decides who may do what - the dealer, or a player for
   * their own I'm In. */
  const setTableSeats = useCallback(
    (seats) => immediate("setTableSeats", () => store.setTableSeats(seats)),
    [store, immediate]
  );
  const setTableFill = useCallback(
    (fill) => immediate("setTableFill", () => store.setTableFill(fill)),
    [store, immediate]
  );
  const reorderLobby = useCallback(
    (order) => immediate("reorderLobby", () => store.reorderLobby(order)),
    [store, immediate]
  );
  const setLobbyFlag = useCallback(
    (teamId, flag, value) => immediate("setLobbyFlag:" + teamId, () => store.setLobbyFlag(teamId, flag, value)),
    [store, immediate]
  );
  const removeFromTable = useCallback(
    (teamId) => immediate("removeFromTable:" + teamId, () => store.removeFromTable(teamId)),
    [store, immediate]
  );

  /* OQ-37, Last Digit: hand out NFL teams - all at random, or one player at a time. */
  const dealLastDigitTeams = useCallback(
    () => immediate("dealLastDigitTeams", () => store.dealLastDigitTeams()),
    [store, immediate]
  );
  const setLastDigitTeam = useCallback(
    (teamId, nflTeam) => immediate("setLastDigitTeam:" + teamId, () => store.setLastDigitTeam(teamId, nflTeam)),
    [store, immediate]
  );

  /** Commissioner admin: low-frequency, genuinely league-wide. */
  const mutate = useCallback(
    (key, fn) => immediate(key, () => store.mutateLeague(fn)),
    [store, immediate]
  );

  return {
    view,
    poolReport,
    identity,
    setIdentity,
    loading,
    loadFailed,
    noLeague,
    loadErrorDetail,
    retryLoad: () => {
      loadAttempt.current = 0;
      setLoading(true);
      load();
    },
    saveState,
    /* No `saveNow` here since issue #69. It existed for the header's Save Now button, which
     * is gone; the lifecycle flushes (visibilitychange, beforeunload) call `queue.flush`
     * directly above, and a failed write retries itself. */
    conflict,
    dismissConflict: () => setConflict(null),
    opError,
    dismissOpError: () => setOpError(null),
    ops: {
      swapLineupSlot,
      swapStarterSlots,
      submitScheme,
      renameTeam,
      refreshPlayerPool,
      setNflWeek,
      setSeasonStart,
      setNotifyMembers,
      setTimeZone,
      setSeat,
      setTableFill,
      setTableSeats,
      reorderLobby,
      setLobbyFlag,
      removeFromTable,
      dealLastDigitTeams,
      setLastDigitTeam,
        mutate,
    },
    store,
  };
}
