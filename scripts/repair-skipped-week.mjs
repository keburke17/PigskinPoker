#!/usr/bin/env node
/* Pigskin Poker - PUT BACK A WEEK THE CLOCK FINALIZED BEFORE IT WAS DEALT.
 *
 * THE INCIDENT, 2026-11-24. A season league's Week 12 was finalized by the scheduled
 * cycle before it had ever been dealt: the clock had checked Week 11, something else
 * finalized Week 11 while it was reading results, and the clock then finalized whatever
 * week was current - an empty Week 12. Every team scored 0, the tiebreakers handed out
 * the whole standings ladder and a week win anyway, and the clock went on to deal Week 13
 * against NFL week 13's schedule. The code is fixed (samePeriodStill / wrongPhase in
 * server/operations.js); this script repairs a league it already happened to.
 *
 * WHAT IT DOES, for `--week N`:
 *   - takes Week N's results out of the league and out of every team's season totals
 *     (standings points, week wins, coach wins, TDs, yards, best player);
 *   - removes Week N+1 entirely - its rosters, schemes, stat lines and deal email row
 *     go with it (every period-scoped table cascades);
 *   - puts Week N back to "ready to deal", keeping its NFL week mapping, with its
 *     finalize stamp, deal seed and kickoff times cleared;
 *   - drops Week N's weekly recaps, and writes one line in the activity log saying what
 *     happened.
 * Then the commissioner presses Deal for Week N, as normal - which re-reads Week N's
 * schedule and emails every manager the new roster.
 *
 * IT REFUSES unless the league looks exactly like the incident: a season league whose
 * current week is N+1, whose Week N is finalized, was NEVER DEALT (no deal time), and
 * scored 0 for every team. Anything else and it stops and says why, changing nothing.
 *
 * DRY RUN BY DEFAULT. Without --apply it prints the plan and the standings before and
 * after, and writes nothing.
 *
 * HOSTED DATABASE: this is Kyle's to run, and it has no undo. Take `npm run db:backup`
 * first.
 *
 *   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SECRET_KEY=sb_secret_... \
 *     node scripts/repair-skipped-week.mjs --league <league uuid> --week 12          # look
 *   ... same ... --apply                                                             # do it
 */

import { createSecretClient } from "../server/supabase.js";
import { repairSkippedWeek } from "../server/repairSkippedWeek.js";

/* The logic is in server/repairSkippedWeek.js - see the note at its top for why it
 * must not live here. Re-exported so anything that imported it from this path still works. */
export { planRepair, repairSkippedWeek } from "../server/repairSkippedWeek.js";

/* ---------------------------------------------------------------- the CLI -- */

async function main() {
  const args = process.argv.slice(2);
  const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const leagueId = val("--league");
  const week = Number(val("--week"));
  if (!leagueId || !Number.isInteger(week)) {
    console.error("usage: node scripts/repair-skipped-week.mjs --league <uuid> --week <n> [--apply]");
    process.exit(1);
  }
  /* NO TOP-LEVEL AWAIT, here or anywhere a function might reach (#134, 2026-12-01). Nothing
   * in server/ imports this file any more, but the await stays inside main() so it cannot
   * break a CommonJS bundle if something ever does. */
  const db = createSecretClient();
  const out = await repairSkippedWeek(db, { leagueId, week, apply: args.includes("--apply") });
  if (!out.ok) {
    console.error("\nNOT REPAIRED: " + out.error + "\n");
    process.exit(1);
  }
}

main();
