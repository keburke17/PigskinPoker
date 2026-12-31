# Live in-game stats - a pilot on balldontlie

**Status: built 2026-12-02, off by default.** Prepared by Kyle on 2026-11-28; the
screen questions (OQ-42 in `docs/OPEN-QUESTIONS.md`) were answered by Kyle on 2026-12-02,
standing in for Scott, who may change any of them. **It needs the migration
`20261202000000_live_stats.sql` pushed (`npm run db:push`) before it does anything live**,
and then a commissioner ticks "Show live numbers during games (unofficial)" on the stats
screen.

### What was built

| Piece | Where |
|---|---|
| The switch and the snapshot table | `supabase/migrations/20261202000000_live_stats.sql`, `SECRETS` in `scripts/verify-grants.mjs` |
| balldontlie client - stops rather than waits on a 429, an empty limit or the run's 20s budget | `server/feed/balldontlie.js` |
| When to read, matching, the snapshot, one league's slice - pure | `server/liveStats.js` |
| The minute job and the read | `server/livePull.js`, `netlify/functions/live-stats-scheduled.mjs`, `netlify.toml` |
| Routes `liveStats` (any member) and `setLiveStats` (commissioner) | `server/operations.js`, `netlify/functions/api.mjs` |
| The overlay onto a COPY of the state | `src/engine/live.js`, `src/hooks/useLiveStats.js`, `src/App.jsx` |
| LIVE tags, the commissioner's checkbox | `roster.jsx`, `scoreboard.jsx`, `weekByWeek.jsx`, `stats.jsx`, `global.css` |
| Tests | `tests/liveStats.test.js`; the job and routes in `tests/server.test.js`; the table in `tests/rls.test.js` |

Two changes from the plan below, both found while building: the job reads stats by
**game** (every game in progress, plus each game once when it goes final) rather than by
`player_ids[]`, because matching needs the provider's names anyway and a full slate is
~10 requests - well inside ALL-STAR's 60 a minute, the lowest plan it needs. And the compare run confirmed live
numbers really do move: on 2026-11-29 `/stats` changed every 12 minutes through the
afternoon.

## Decided (Kyle, 2026-11-28)

- **Display only.** balldontlie is not a source for scoring. Final numbers stay with
  nflverse and the existing stats pull; changing that would be a separate decision.
- **Opt-in per league, off by default.** A new `leagues.live_stats` boolean, default
  false, beside `auto_pull_stats` / `notify_members`, turned on by the commissioner -
  so Scott can switch it on for his own league first. The minute job makes no request
  unless at least one league has it on AND a game is in progress.
- **Storage A, the table.** The switch is a migration anyway, so the table rides in the
  same one: a single `db:push`, server-only, added to `SECRETS` in
  `scripts/verify-grants.mjs`.
- **The plan continues after the trial.** The trial is 7 days; Kyle intends to keep a
  paid plan afterwards, so the trial's 5/min is a limit for the first week only. Until
  then the compare tool on the Mac mini (through 2026-12-05) shares the same key and
  the same 5/min - pace by the headers, and expect skipped minutes.
- **Which plan (Kyle, 2026-12-02; ALL-STAR since 2026-12-19).** The key was on **GOAT**
  until 2026-12-19 and is on **ALL-STAR** now. The pilot is built to
  need only **ALL-STAR**: it calls `/games` (free) and `/stats` (ALL-STAR) and nothing
  else, and paces itself by the rate-limit headers rather than assuming a tier - a full
  Sunday slate is ~10 requests a minute against ALL-STAR's 60. GOAT's extras (injury
  designations with practice days, depth charts) are what the compare report through
  Friday 2026-12-05 is judging. **If the key drops to ALL-STAR, live stats carry on
  unchanged** - no code or setting moves. Only a plan below ALL-STAR would stop them
  (the job then logs "balldontlie refused the key" each minute a game is on).
- **The key is in Netlify, production only.** Deploy previews have no key and show no
  live numbers, which is the intended behaviour, not a fault.

## The idea in one paragraph

Today nothing moves on a Sunday afternoon: nflverse publishes stats after each group of
games, so the Scoreboard sits still until a stats pull lands hours later. balldontlie
says its `/stats` and `/games` endpoints update "in real-time for games currently in
progress". The pilot shows those numbers **beside** the game, as an unofficial running
score, and changes nothing about how a week is scored, ranked or finalized.

## Lines that do not move

- **Live numbers never reach finalize.** They are never written to `stat_lines`, never
  passed to `setStatLine` / `pullStats`, and never read by `finalizeCurrentPeriod`.
  nflverse (`server/stats.js`, `server/autoPull.js`) stays the source of final numbers.
  A live view READS (CLAUDE.md); this is one more of those.
- **A saved line always wins.** Where a slot already has a line - pulled from nflverse or
  typed by the commissioner - that is what shows. Live numbers fill only blank slots.
- **The key never reaches a browser.** `BALLDONTLIE_API_KEY` is server-only;
  `tests/bundle.test.js` fails if the name or the API host appears in the bundle.
- **No engine change.** `src/engine/` scoring and ranking are untouched, so
  `tests/parity.test.js` cannot move. The "live" column is `projectCurrentPeriod` run on a
  throwaway copy of the state with blank slots filled in.

## The playoffs (Grab Bag - Playoffs, OQ-55)

balldontlie does not document what week number it gives a playoff game - 1 to 4, or 19 to 22
as nflverse has it. So for nflverse weeks 19 to 22 the job asks for the season's whole
postseason (`season_types[]=3`, 13 games at most, one request) and `roundGames` in
`server/liveStats.js` keeps the games whose two teams kick off together in our own schedule.
Everything after that is the same as a regular week.

**Still to be proved with the real key** (Kyle's, not in this repository): that
`/games?seasons[]=2025&season_types[]=3` returns last January's games, and
`/stats?game_ids[]=<one of them>` its player lines.

## How the data would flow (recommended)

```
 every minute, only while a game is on
 netlify/functions/live-stats-scheduled.mjs
        |  1 x /games?seasons[]=2026&weeks[]=N
        |  1-3 x /stats?game_ids[]=..&player_ids[]=..   (pool players only)
        v
 match to gsis (name + team + position)  ->  ONE snapshot for the NFL week
        |
        v
 stored once, shared by every league
        ^
        |  `liveStats` route in netlify/functions/api.mjs (league-scoped, read-only)
 browser: Scoreboard overlays blank slots, re-runs projectCurrentPeriod on a copy
```

**Why one shared pull and not one per viewer.** The trial key is limited to **5 requests
a minute** (`x-ratelimit-limit: 5`, seen by `tools/compare/`). A pull per page view would
hit that with two people looking. The NFL is the same for every league, so - exactly like
`server/feed/shared.js` - one pull serves all of them, and viewers read our copy, never
balldontlie.

**Why only while a game is on.** The job checks the week's kickoffs (already known from
nflverse's games file) before making any outbound request, so Tuesday to Wednesday it
costs nothing - the same guard-before-fetch rule as `server/autoPull.js`.

**Why `player_ids[]`.** A whole Sunday slate is hundreds of stat rows (every player who
touched the ball, defence included), which is many pages at 100 a page. Filtering to the
~200 skill players in the pool brings a refresh to roughly 3-4 requests. **To verify:**
that `/stats` accepts `player_ids[]` together with `game_ids[]`, and how many ids fit in a
URL. If it does not, the refresh is slower during the trial (see below), not broken.

### Request budget

| | per refresh | Sunday (~10 live hours, 1/min) | a full week |
|---|---|---|---|
| `/games` | 1 | ~600 | ~900 |
| `/stats` (filtered) | 2-3 | ~1,500 | ~2,500 |
| **total** | **3-4** | **~2,100** | **~3,400** |

The same for 1 league or 1,000 - it does not grow with leagues or viewers. On the trial's
5/min that is one refresh a minute with no headroom, so the job must read balldontlie's
`x-ratelimit-*` headers (as `tools/compare/bdl.js` does) and simply skip a minute when it
is out. On ALL-STAR's 60/min (the plan since 2026-12-19) a full slate is about a sixth of
the allowance; on GOAT's 600/min it was under 1%.

**Netlify limits.** One schedule per function (`* * * * *` is allowed) and about 30
seconds a run. 3-4 requests fit easily if balldontlie lets them through as a burst; if the
trial key paces them 12 seconds apart, a run refreshes fewer games and catches up next
minute. To verify on the trial key.

### Webhooks: not for this

balldontlie's plan includes 1 webhook endpoint and 100 deliveries a month. A "game final"
hook would be ~16 a week - it fits - but final numbers are not what this pilot is for:
nflverse already supplies those, and the live numbers are needed *before* the final.
Skip it; revisit only if we ever let balldontlie trigger the nflverse pull early.

## Storage: three options

| | A. one table | B. Netlify Blobs | C. nothing stored |
|---|---|---|---|
| What | `live_stat_snapshots` (season, nfl_week, read_at, lines jsonb, games jsonb), server-only | one blob per NFL week | 60-90s cache in the API function's memory |
| Migration / `db:push` | **yes** (Kyle), plus `SECRETS` in `scripts/verify-grants.mjs` | no | no |
| New dependency | no | yes, `@netlify/blobs` | no |
| Tested by `npm test` against the local stack | yes | no (needs `netlify dev`) | yes |
| Fits the trial's 5/min | yes - one writer | yes - one writer | **risky** - each warm function instance pulls on its own |
| To back out | stop the job; table sits empty, or a later migration drops it | delete the code | delete the code |

**Recommendation: A.** It is how every other server-owned fact here is kept, it needs no
new dependency, it is testable locally, and it is the only option that keeps one writer
on the trial's rate limit without a new service. C is the fallback if we want something up
fast and accept 429s during the trial (stale-but-shown, not broken).

## Matching players

balldontlie has no gsis or espn ids. `tools/compare/match.js` (branch
`kyle/balldontlie-compare`) matches on normalized name + NFL team + position, falling back
to name + position and an override list, at about 99% in testing. The job matches **once,
centrally**, against the nflverse depth-chart pool, and stores lines keyed by gsis - so a
league's own `players` rows are never touched and every league reads the same answer.

`server/stats.js` refuses to match scored numbers on names ("a wrong number that looks
right is the worst outcome available here"). That still holds: a live number is display
only and is replaced by the gsis-matched nflverse line when it lands. An unmatched player
shows no live number rather than a guessed one.

## Backing out

If we do not keep the plan after the trial:

1. Remove `BALLDONTLIE_API_KEY` from Netlify. The job no-ops, the route answers "off", and
   the screen shows what it shows today. **This alone is the off switch** - no deploy.
2. Revert the pilot's pull request(s) when convenient.
3. With option A, the table is left empty (harmless) or dropped by a new forward-only
   migration. No league's data depends on it.

Nothing finalized, no stat line and no standings would have been written from it, so
there is nothing to repair.

## What needs whom

**Scott** - OQ-42: everything a manager sees. Where live numbers appear, whether the
projected standings points move with them, how "live" is told apart from "official",
what a Coach card says mid-game, and how often the screen refreshes.

**Kyle** - done except two steps:
- ~~Add `BALLDONTLIE_API_KEY` in Netlify~~ - done 2026-11-28, production only.
- ~~Trial end, storage, opt-in~~ - decided, above.
- ~~Which plan~~ - **ALL-STAR since 2026-12-19** (Kyle moved the key down from GOAT).
  ALL-STAR is enough for live stats and the injury news line (above); nothing changed on
  the site. `docs/DEPLOYMENT.md`, "Usage and plan headroom", has what GOAT added.
- ~~`npm run db:push`~~ - applied 2026-12-02, grants verified. Then tick the box on a
  league.

## Rough size

| Piece | Files | |
|---|---|---|
| balldontlie client (from `tools/compare/bdl.js`) | `server/feed/balldontlie.js` | small |
| Match + snapshot rules, pure | `server/liveStats.js` + tests | medium |
| Minute job, guarded on kickoffs and the key | `netlify/functions/live-stats-scheduled.mjs`, `netlify.toml` | small |
| Read route | `server/operations.js`, `netlify/functions/api.mjs` | small |
| Table + `leagues.live_stats` switch | one migration, `scripts/verify-grants.mjs` | small |
| The commissioner's on/off switch | league settings screen, `setLiveStats` route | small |
| Overlay on a copy of state, pure | `src/engine/` or `src/components/` helper + tests | small |
| The screen | Scott's design | depends on OQ-42 |

About two working sessions for the plumbing; the screen on top once Scott has said what
it should be.
