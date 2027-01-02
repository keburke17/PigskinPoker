# Pigskin Poker - orientation

Read this before changing anything. It exists so a Claude Code session can be productive
here without first re-deriving how the project is shaped, and - more importantly -
without "helpfully" fixing things that are deliberate.

---

## What this is

A custom fantasy-football league game. Each week every team is dealt a fresh random
12-player roster, managers play one scheme (block / steal / redraw), the commissioner
enters stats, and the week is finalized into standings. Playoffs run the same cycle until
one team is left.

It began as a single-file React app running as a published Claude.ai Artifact, designed
and built by the league's owner. **The original is preserved untouched in
`LegacyProject/`.** This repo is that app ported to run as a real website, with the game
itself unchanged.

Live at <https://www.week2week.games>.

**Players see it as "Week to Week" since 2026-12-15** (Scott: "Pigskin Poker" implied
gambling). The two poker games are **Grab Bag - Full Season / Weekly** (`GAME_FAMILY` in
`src/components/homeStatus.js`; it was Fresh Twelve for a day and Scott brought Grab Bag
back on 2026-12-16); Last Digit is unchanged. Only words a
player reads changed. **Left as "Pigskin Poker" on purpose:** the repo, file headers,
localStorage keys, the engine's default `leagueName` (parity pins the artifact's state
shape), and the local demo league's name, which `server/operations.js` matches on. The
domain, the email from-name (`NOTIFY_FROM`) and the hosted sign-in email are Kyle's.

---

## Who you are working with

Two people run sessions in this repo, and they want different things from you.

**Scott - the designer.** He invented the game and built the original Artifact. He is a
football guy, not a developer: he works on rules, screens, wording and feel, and he is
here to keep making the app more his. Talk about the game, not the codebase - "Week 2's
standings" rather than "finalizeCurrentPeriod". **Do the mechanical work yourself**
(see "Doing the git work" below); a list of commands for him to run is a worse answer
than running them.

**He is the designer this file keeps deferring to.** Every "ask the designer" here, and
every open question in `docs/OPEN-QUESTIONS.md`, is addressed to him. So when he is the
one in the session he can simply answer - that is not a rules change made behind
anyone's back, it is the decision the question was waiting for. When he decides one:

1. Say plainly what it does to the league *before* changing anything - "teams level on
   the first five tiebreakers currently get ranked by whichever joined first; this makes
   them a real tie" - then do what he says. Do not talk him into it, and do not let him
   change a rule without realising he did.
2. Make the change in `src/engine/`, and follow "If you are changing game rules" below.
3. Record the answer and the date in `docs/OPEN-QUESTIONS.md` in the same change.

**Kyle - the plumbing.** He did the port and owns the hosted services the game runs on:
Supabase, Netlify, Resend, DNS, the secrets, and applying migrations to the live database.
Technical, wants the reasoning rather than the summary. **He used to drive his own git
and asked on 2026-09-07 for that to be driven too**, up to the pull request - the merge
stays his. See "Doing the git work". **He owns the
configuration, not the code** - `server/`, `netlify/` and the migration files themselves
are ordinary repository code and Scott changes them too. The intent is that the services
stay put and both of them iterate on the app on top of them - so if a request needs the
hosting, the secrets or the live database changed, that is worth saying out loud rather
than quietly doing.

If you cannot tell which of them you are talking to, ask once, early.

---

## Doing the git work

**Drive it for both of them, up to and including the pull request.** Scott should be able
to say "save this" and have it happen; Kyle asked for the same on 2026-09-07, having
previously pushed himself. Do not hand either of them a list of commands to run - a list
is a worse answer than running them.

**`gh pr merge` is still Kyle's, and only his.** Merging is publishing (step 4), and it is
the one step in the git flow that puts something in front of the league. Offer it, say
what it will do, and let him press it.

**Approval comes from the permission prompt, not from a second conversation.** `git push`
and `gh pr create` are deliberately absent from `.claude/settings.json` - see the note at
the end of this section - so each one asks once, in the moment, with the branch and the
title on screen. That is the approval. Do not ask "shall I push?" in prose first and then
trigger the prompt as well; and do not add them to the settings file to skip it.

1. **Never commit on `main`.** Branch off the remote, so a bare `git push` cannot land on
   main: `git checkout -b scott/<short-name> --no-track origin/main`.
2. `npm test` before committing: **1673 passed, 83 files**. If the output says
   files were *skipped*, Docker is not running, the security tests did not execute, and
   you have not verified what the green tick suggests. Say so rather than reporting a
   pass.
3. Conventional commit, push the branch, open the pull request. Use `gh pr create` if the
   GitHub CLI is signed in; otherwise push and hand him the link:
   `https://github.com/keburke17/PigskinPoker/compare/<branch>?expand=1`.
   **GitHub Actions runs the full suite on the pull request** (`.github/workflows/ci.yml`),
   with the Supabase stack up, and fails if any suite skipped itself. That is a second
   pair of eyes, not a replacement for step 2 - a red tick after the push is a slower way
   to learn the same thing.
4. **Merging is publishing.** Netlify rebuilds <https://www.week2week.games> from
   `main` a minute or two after a merge, with no further step. Say that out loud before
   merging, every time. Nothing else is automatic - migrations never run themselves.

Hand these back to Kyle rather than doing them in Scott's session:

- `npm run db:push`, `npm run db:wipe`, `npm run db:backup`, or any other command that
  touches the hosted database
- environment variables, keys, DNS, and the hosted service settings - Netlify, Supabase,
  Resend

**Repository code is not on that list, and that includes `server/` and `netlify/`.** Scott
works server-side as well as on screens: `83bc6d4` is his, and it added a route to
`server/operations.js` and wired it through `netlify/functions/api.mjs`. What is Kyle's is
the hosted *configuration*, and anything that changes the live database - not the code in
this repository that runs against them.

Writing a migration on a branch is fine; applying one is not. The live database holds a
season people are actually playing, and there is no undo.

**That split is a two-person rule, not a limit on what Scott is allowed to do**, and it is
worth knowing which - so a session does not send him away for a permission he is not
actually missing. `db:push` needs a Supabase account with access to the project
(`supabase login`, then `supabase link`, both per-machine and neither of them in this
repository). It is Kyle's because the account is; nothing in the code gates it, and an
organization invitation would change that whenever they decide to. It stays with him
because applying a migration is the one step here with no undo: they are forward-only, so
a mistake is corrected by writing another one against a live season, and hosted Supabase
grants `GRANT ALL` to `anon` on every new table - which `verify:grants` reports only after
the push has already happened. Scott writes the migration; Kyle runs `db:push`.

If something breaks live, the fastest fix is Netlify's own **rollback to the previous
deploy** (`docs/DEPLOYMENT.md`), not a hurried commit.

`.claude/settings.json` pre-approves the local, reversible half of that list - inspecting,
committing, branching, pulling, the test and build scripts - so a session is not four
prompts deep before anything happens. **`git push`, `gh pr create`, `gh pr merge`,
`npm run dev` and every `db:` script are deliberately left out.** Those are the moments
something leaves the machine or changes a database, and one prompt there is worth having.
Do not add them.

**That is unchanged by Kyle asking for pushes and pull requests to be driven for him**
(2026-09-07), and the two fit together on purpose: a session now goes ahead and runs
`git push` and `gh pr create` rather than handing over a command to copy, and the prompt
in front of each is where he says yes. Moving them into the settings file would remove the
approval rather than automate the typing, which is the opposite of what he asked for.

---

## The rule that matters most

**The game rules belong to the original designer. Restructuring is fair game; behaviour
is not.**

If something looks like a bug in the game logic, it may well be one - several are known.
Write it down in `docs/OPEN-QUESTIONS.md` and ask. Do not fix it. A silent rules change
in a league that is actually being played is worse than a bug everyone has adapted to.

### Specific things that look wrong and must stay

- **`rankTeamsWithTiebreak` now compares all 6 tiebreakers** (`src/engine/standings.js`).
  It used to compare five. **OQ-A was answered by Scott on 2026-09-06: the sixth applies**
  - best single-player score in a week, exactly as the rules screen has always said. This
  is a real rules change and `tests/parity.test.js` records it as a deliberate difference
  from the artifact. It is listed here because the old behaviour is still in
  `LegacyProject/`: do not "restore" it, and do not read the parity difference as a bug.
- **Scoring carries decimals, and the LEGACY branch still floors** (`src/engine/scoring.js`).
  **OQ-15 was answered by Scott on 2026-09-07**: a yard is worth the fraction of a point it
  earns, rounded to one decimal, so 58 rushing yards is 5.8 rather than 5. The split path
  used to floor each category separately, which threw the same yards away twice - 5 rushing
  and 5 receiving at 1pt/10 scored NOTHING. **Do not "tidy" the legacy branch to match.** It
  is frozen on purpose: it scores every line recorded before the 2026-08-28 split, it is
  what keeps finalized weeks where they are, and `tests/parity.test.js` replays the artifact
  through it.
- **The playoffs start themselves, and there is no Start Playoffs button**
  (`playoffsDueToStart` / `seedPlayoffBracket` in `src/engine/standings.js`). **OQ-16,
  answered by Scott on 2026-09-07.** A league nominates the NFL week its bracket takes over
  and `finalizeCurrentPeriod` seeds it when that week arrives - deliberately at finalize
  rather than in the scheduler, so a league with automation off behaves identically. The
  button and its server route are gone; `startPlayoffs` in `src/engine/playoffs.js` survives
  only as the seam parity replays the artifact through, so **do not delete it and do not
  wire it back up.** `playoffConfig.startNflWeek` being null means the playoffs NEVER start,
  which is a real trap and is guarded on three screens rather than by a default.
- **`CP()` / `String.fromCodePoint` for every glyph** (`src/engine/constants.js`). The
  source is deliberately 100% ASCII. The original author hit real bugs with escapes in
  JSX text rendering literally. Do not "simplify" this to raw unicode or `\u` escapes.
- **The refusal to start blank on a load error.** If loading the league fails for any
  reason other than "no league exists", the app blocks with an error screen rather than
  falling back to an empty league - because auto-save would then write emptiness over
  real data. See `src/hooks/useLeague.js`.
- **The commissioner-driven weekly flow**: `pre-deal -> dealt -> schemes-processed ->
  stats -> finalized`. Do not automate away the commissioner's control **beyond the one
  exception below, which he asked for by name**. The Scoreboard tab shows a *projected*
  standings-points column mid-week; it is read-only and comes from
  `projectCurrentPeriod`, which is the same three engine calls finalize makes. **A live
  view reads. Only `finalizeCurrentPeriod` writes `cumulative`.**

  **The exception, added 2026-09-07 (OQ-14, issue #52).** Scott asked for the cycle to run
  on a clock: rosters dealt Tuesday morning, schemes processed 3am Thursday "just how
  waivers would process in real fantasy football". Two per-league switches,
  `leagues.auto_process_schemes` and `leagues.auto_advance_week`, **both default false**.
  The clock presses the SAME operations his buttons press - `applyDeal`,
  `applyProcessSchemes`, `applyFinalize`, shared rather than reimplemented - under the
  same phase guards, and every one of his buttons still works and still wins. It will not
  deal a season's first week, will not deal past week 18, and will not start the playoffs.
  See `server/autoCycle.js`.

  **Since 2026-12-10 no commissioner can switch the clock** (OQ-41, Scott: "each league
  automatic and no commissioner can change that"). The two switches and the stats pull's
  (`leagues.auto_pull_stats`) are the site admins', per league, on the admin console's
  **Tools** tab (`adminSetClock` in `server/operations.js`). The columns and their false
  defaults are unchanged - a league made with a start week is born with all three on, and
  an older one stays as it is until an admin ticks them.

  **In a week with a Wednesday game the scheme deadline is Wednesday 3am** (OQ-40, Scott
  2026-11-24), read off the week's own kickoffs by `schemeDeadlineFor` in
  `src/engine/weeklyClock.js`. A week dealt late on the Wednesday falls back to Thursday.

  **Every clock step re-checks the week after its slow reads** (`samePeriodStill`, and
  `wrongPhase` inside the shared steps, `server/operations.js`). On 2026-11-24 the clock
  checked Week 11, Week 11 was finalized by something else while it read results, and it
  finalized the undealt Week 12 instead, then dealt Week 13. The Nov 10 claim lock did not
  cover it. **Do not remove either check as redundant.** `docs/INCIDENT-2026-11-24.md`
  has the whole story and `scripts/repair-skipped-week.mjs` the repair.

  **This does not reopen the rule.** Anything else that would move the week without him
  is still his to ask for, and still gets written into `docs/OPEN-QUESTIONS.md` first.
- **The standings ladder is chosen when a league is made, and fixed from Week 1's deal**
  (`src/engine/standingsLadder.js`). **OQ-51, Scott 2026-12-20**, reversing OQ-13 (Kyle,
  2026-09-08, which had fixed every league on the reverse ladder): Standard (N teams, the
  winner takes N, down to 1 - the default, and what every older league plays), By 2s,
  Top 3 Bonus (+3/+2/+1), or Custom. **No preset pays the winner double** - Scott took
  that one out. Which one is `seasons.standings_ladder`, reaching
  the engine as `_meta.standingsLadder` - server-owned, absent from `decompose.js`. **A
  custom ladder is the artifact's own `standingsPointsOverride`**, and it is read ONLY when
  the kind is `custom`: a state with no kind (the artifact's, every fixture) still plays
  Standard and ignores the override, which is why parity did not move and why
  `tests/finalize.test.js` and `tests/live.test.js` still assert an override alone is
  IGNORED. **Do not make the override count without the kind**, and do not delete it.
  **The playoff settings lock at the same moment** - start week, teams in and how they
  advance - except that a league whose season began with NO start week may still set one,
  once, with the bracket unchanged (OQ-16). Commissioners change either until the first
  deal (`setStandingsLadder`, `setPlayoffSettings`); after it only a site admin, from Tools
  (`adminSetStandingsLadder`, `adminSetPlayoffSettings`). Do not loosen either lock: a
  week paid on one ladder and the next on another, or a bracket re-cut "right before
  playoffs", is exactly what Scott closed. **A commissioner's playoffs start in NFL Week
  14 to 18 and end by Week 18**; the formats offered come from `src/engine/playoffFormats.js`.
- **`commissionerCode` and each team's `joinCode` still exist in the engine's state
  shape** (`src/engine/state.js`, `src/storage/demoLeague.js`) even though nothing
  persists or checks them any more. That shape is the artifact's, and
  `tests/parity.test.js` compares against it field by field - removing them would break
  parity. `decompose.js` drops them on the floor instead, which
  `tests/roundtrip.test.js` asserts.
- **Blocks resolve before steals and redraws**, and steals resolve in a single shuffled
  pass so freed players can flow between actions (`src/engine/schemes.js`). The ordering
  is load-bearing.
- **The RB and WR deal is weighted, and the QB / TE / Coach deal is not**
  (`src/engine/deal.js`). **OQ-32, Scott 2026-10-26:** each NFL team's top healthy RB and WR
  is three times as likely to be dealt (twice until OQ-38, Scott 2026-11-12). The rank comes from `players.depth_rank` via
  `_meta.depthRanks`, server-owned like `kickoffs` and absent from `decompose.js`. A pool
  with no ranks falls back to the plain shuffle, which is why parity did not move - **do not
  "simplify" that fallback away**, it is what keeps the artifact's deal reproducible.
  `TOP_OF_CHART_WEIGHT` is the dial; 1 restores the even deal exactly.
- **A steal can take a BENCH player, and a Block can protect one** (`src/engine/schemes.js`).
  **OQ-36, Scott 2026-11-05.** The artifact stole starters only, which let a manager hide a
  star on the bench until schemes ran; `LegacyProject/` still does, and `tests/parity.test.js`
  patches the rule into it. Steal and Redraw also take the deal's 3-to-1 lean toward each
  team's top RB and WR (`pickWeighted` in `src/engine/deal.js`), falling back to the even
  pick with no ranks - **keep that fallback** for the same reason as the deal's.
- **A player being dropped in a Steal or Redraw cannot be stolen, and nobody is stolen twice**
  (`protectedIds` / `movedIds` in `src/engine/schemes.js`). **OQ-43, Scott 2026-12-09:**
  "Everyone gets what they select." Without them a steal could take another team's
  trade-in and that team's scheme vanished with no log line - about one 12-team week in
  eight. The two extra conditions on the victim list can look redundant beside the Blocks;
  **they are not**, and the skip branch now logs a line rather than passing in silence.
- **A TE may START in the FLEX, but the deal never PUTS one there** (`FLEX_POSITIONS` /
  `slotAcceptsPosition` in `src/engine/state.js`). **OQ-33, Scott 2026-10-26.** The flex and
  the bench flex are still dealt a WR or RB, so every team still holds exactly 2 TEs; a
  manager may swap his bench TE into the FLEX afterwards. `swapLineupSlot` enforces it on the
  server. **Do not "match" the deal to the swap rule**, and do not read the artifact's "never
  a TE" as the rule.

- **Every team is dealt every playoff week, and the bracket moves on by fantasy score alone**
  (`periodTeamIds`, `rankPlayoffRound` in `src/engine/standings.js`). **OQ-46, Scott
  2026-11-26 and 2026-12-14.** Standings points only get a team in. Everyone outside the
  bracket is the consolation group, playing for final place; steals from it are one-way;
  final standings come in groups (`src/engine/playoffStandings.js`). **Nothing new is
  stored**: a round's results rank the bracket first, so a team was in a round's bracket
  exactly when its rank is within the round's size - **do not "tidy" those ranks into one
  list by score**, it would lose who was alive. `participant_team_ids` on a playoff period
  still means the bracket, not everybody dealt. A stat correction can move teams between
  groups or change the champion (`settlePlayoffGroups`), with no re-deal. Never "seed" on
  screen - "finished 3rd in the regular season".

- **A scored week is re-scored by stat corrections until Thursday 3am, and is never called
  "Final" before then** (OQ-45, Scott 2026-12-13: "final implies it's over"). The stats job
  re-reads each scored regular week while `periods.corrections_close_at` is ahead
  (`runStatCorrections`, `server/statCorrections.js`, `src/engine/corrections.js`). The
  Week screen's label is BLANK until then, not "Pending" - **he rejected every pending
  label, pill and standings note**; the explanation is the Activity line and League -> Stat
  Corrections only. The engine's "Week N final - " log text is unchanged (parity pins it)
  and shown as "scored". `rescoreFinishedWeek` refuses any week whose stored result it
  cannot reproduce from the old stats - **do not loosen that** to "just re-score": it is
  what stops a scoring change made at Tuesday's deal from rewriting a finished week.

- **A Full Season league's teams are locked in from the first deal, and stay locked after
  the champion is crowned until a new season begins** (`seasonTeamsLocked`,
  `src/engine/state.js`; OQ-47, Scott 2026-12-17: "just like in traditional leagues").
  The server refuses `addTeam` / `removeTeam` and the Teams screen greys them out.
  Removing a team deletes its whole season by cascade, final standings included - **do not
  "open it up" once the season is over**: Scott closed exactly that, so a commissioner
  cannot erase a team before people have seen the final standings. A Weekly league and
  Last Digit are not locked by it.
  **The one way in mid-season is taking over an existing team**, and accepting that
  invite is an automatic hand-over (`handOverTeam`, `server/operations.js`, Scott
  2026-12-17): the old manager leaves the league, commissioner or not, and the team keeps
  everything. **There are no commissioner invites**: a co-commissioner is named from
  inside the league (`nameCoCommissioner`), and a commissioner's own team cannot be handed
  over until there is another commissioner - so a league is never left without one. A
  hand-over invite is single-use. Weekly invites name no team, on purpose.

### The lineup lock is a setting only the site admins can change

**When lineups lock** (`src/engine/lineupLock.js`, added 2026-09-05). A league plays
either `gametime` - each player locks when his own NFL team kicks off - or `weekly`,
where every lineup locks at the week's first kickoff. **`gametime` is the default and every
league plays it.** Until 2026-12-10 the commissioner chose; since then **no commissioner
can** (OQ-41 d, Scott 2026-11-26 and 2026-12-10: "each league automatic and no
commissioner can change that"). Scott and Kyle keep the switch, per league, on the admin
console's **Tools** tab (`adminSetLineupLock` in `server/operations.js`), "in the event I
need to fix a specific league". The commissioner has no Lineup Lock card at all - the
Rules tab already says when lineups lock (Scott, 2026-12-10).

Two things follow for anyone reading lock state: `state.lockedPlayerIds` is now only the
MANUAL half, so ask `isPlayerLocked(state, playerId, now)` rather than indexing it; and
`periods.kickoffs` is server-owned like `nfl_week`, deliberately absent from
`decompose.js`. The manual lock always outranks the clock. See OQ-11 in
`docs/OPEN-QUESTIONS.md` for why it became an option at all.

---

### One role sits above the leagues, and it owns exactly one list

**Head coaches** (`server/coaches.js`, `/admin`, added 2026-09-07). A `site_admins` table -
Scott and Kyle, keyed on email - and a screen listing the 32 NFL teams. Everything else in
this app is scoped to one league; editing a coach there writes the shared `player_pool`
template **and renames that team's live coach row in every league already playing**.

That crosses a boundary nothing else crosses, and `tests/server.test.js` asserts the
boundary holds everywhere else. **The reason it is allowed here is the whole of the
justification, so do not weaken it: the Coach card scores its NFL TEAM's Win, Tie or Loss,
matched on `nfl_team`, and no rule anywhere reads a coach's name.** Scott's framing on
2026-09-07 is that the card is really the team and the name is on it for fun. If a rule
ever starts reading that name, the cross-league write has to go. `tests/coaches.test.js`
pins it, and OQ-4e records the decision.

What the screen deliberately will not do: add or delete a coach, touch a retired coach row,
or choose between two live coach rows for one team. Each is reported instead. A
commissioner may still rename a coach in his own league; the admins' next push wins.

## Layout

```
src/
  engine/       pure game logic - no React, no I/O, fully tested
  recap/        the weekly recap's words (OQ-31) - pure, run by the server at finalize
  preview/      a dev-only page, /recap-preview.html, showing recaps on a demo league
  routing/      hand-written URL routing - no dependency, see the note in index.js
  storage/      ALL persistence, behind one interface
  hooks/        useLeague.js - the read/write lifecycle
  components/   the UI, extracted from the original single file
  styles/       global.css
  champ/        Beat the Champ, the homepage's quick game - its rules (pure) and its games
  data/         teamRows.js - player pool source data (see the note below)
server/         privileged operations. NEVER imported from src/
netlify/        the one HTTP endpoint, a thin wrapper over server/
supabase/       migrations (forward-only) and the local demo seed
tests/          83 suites
docs/           design, decisions, deployment
LegacyProject/  the original Artifact, untouched
```

### `src/engine/` is the valuable part

Dealing, scheme resolution, scoring, ranking, finalization, playoff advancement. All pure
functions: state in, state or `{ error }` out. No React, no I/O, no network. The same
server-side code runs in the Netlify function, so there is no second implementation to
drift.

The **one** concession is `rng.js`: functions needing randomness take an `rng` parameter
defaulting to `Math.random`. That is what makes tests deterministic and lets the server
store a seed so a week can be replayed.

### The feed is recorded locally, live in production

`npm run dev` reads the pool from `server/feed/fixture/` - a committed snapshot of the
nflverse depth charts - not from the network. Two reasons:

- **Determinism.** Against the live feed a refresh retires whoever the depth chart moved
  this morning, so nothing about it can be asserted, and the demo league's seeded
  provenance cases (a status set by hand, a player added by hand, a player the feed has
  already retired) would drift out of meaning.
- **The stats half does not exist yet.** `stats_player_week_2026.csv` is a 404 until games
  are played, so a recorded past week is the only stat data there is to build against.
  Those lines are real numbers from a real week, relabelled - see the README in that
  directory, which is emphatic about what they are not.

`server/feed/index.js` chooses. `PIGSKIN_FEED=fixture` asks for the recording, and it is
honoured **only when the database is local** - a fixture served in production would freeze
a league's pool and report success, so the variable alone is deliberately not enough.
`npm run dev` writes the variable, says which feed it picked, and `PIGSKIN_FEED=live` in
`.env.local` switches back. Re-record with `npm run feed:record`.

### The storage boundary

Nothing outside `src/storage/` knows how data is persisted. There is no `window.storage`
anywhere in `src/`. One adapter implements the interface:

- **Supabase** - reads directly via PostgREST, writes through the Netlify function

There was a second, in-memory adapter - the default with no configuration, seeded with a
demo league. It was deleted once local development moved to the real stack, because it
was a second full implementation of every operation that could not authenticate anybody.
`src/storage/index.js` carries the reasoning.

`hydrate.js` turns database rows back into the exact shape the original UI expects, which
is why ~90 components survived the port unchanged. `decompose.js` is the inverse.

### `server/` is not importable from `src/`

It holds the secret key, which bypasses Row Level Security. `tests/bundle.test.js` fails
if anything from `server/` - or any secret - reaches the browser bundle.

---

## Running it

Docker Desktop must be running. Then:

```bash
npm install && npm run dev
```

One command: it starts the local Supabase stack, applies migrations, seeds the demo
league, creates the development accounts, writes `.env.local` from the running stack, and
starts Vite. It does not reset the database unless you pass `--reset`.

**Local development is the real stack, deliberately.** Same Postgres, same RLS, same
Supabase Auth, same privileged-write function that deploys. The alternative - a
zero-config in-memory mode - could only ever exercise the join-code half of
`verifySession()`, which meant everything from Phase 3b onwards (accounts, memberships,
invites, multi-league) existed only in production and in tests. Local and hosted never
talk to each other; only migrations cross, and only when someone runs `db push`.

Sign in with an account - the only credential there is:

- **an account** - `commish@pigskin.test`, or `team1@pigskin.test` .. `team5@pigskin.test`.
  Magic links are captured at <http://127.0.0.1:54324> rather than sent, and `npm run dev`
  prints each one to its console as it arrives (`npm run link` fetches the newest on
  demand). Seeded by `scripts/seed-accounts.mjs` as genuine Supabase Auth users with
  genuine `league_members` rows. The link plumbing reads the mailbox a human would
  otherwise read - there is no dev-only sign-in bypass in the client, and adding one
  would defeat the point of developing against the real thing.
Team 6 is left unclaimed on purpose, with a standing invitation (`PGSKN2-DEMTEAM234`), so
the new-member path - unknown address signs in, redeems, lands on a team - can be tried
without issuing a code first. `scripts/seed-accounts.mjs` reissues it every run.

`npm run db:reset` is the way back to a clean, populated league. `npm run dev` also
applies any migration that is in the repo but not in your local database, so a pull that
adds one does not leave you running against a stale schema.

**If `tests/server.test.js` skips itself complaining about extra leagues**, you made one
through the UI (Phase 3d added that button). The demo seed refuses to run where other
leagues exist, on purpose. `npm run db:reset` clears it.


## Tests

```bash
npm test
```

1673 tests. Three groups worth knowing about:

- **`tests/parity.test.js`** is the safety net. It lifts the pure-JS region straight out
  of `LegacyProject/PigskinPokerCode.jsx`, runs it against `src/engine/` on identical
  seeds, and asserts identical results - including two full simulated regular seasons and the
  bracket they seed (the playoffs themselves differ on purpose since OQ-46), through the
  playoffs to a champion. **If it fails, the game has changed.** That is either a bug you
  just introduced, or a rules change that needs the designer's sign-off *and* an update
  to that file explaining what changed and why.
- **`rls.test.js`, `server.test.js`, `bootstrap.test.js`, `notifyDb.test.js`, `champDb.test.js`, `nflPlayoffsDb.test.js`** need the local Supabase stack
  (started for you by `npm run dev`) and **skip themselves silently without it** - about 435 of the 1673
  tests. They cover every Row Level Security assertion, all server-side authorization,
  and the regression guard for a bug that would destroy the league on the first team
  added.

  **A green `npm test` with no local stack has verified none of that.** Check the skip
  count before trusting a pass on anything touching storage, auth or the schema. CI does
  it for you on a pull request: `.github/workflows/ci.yml` starts the stack and then
  fails the job if any suite printed its `SKIPPED:` line anyway, because a CI that
  degrades quietly into a meaningless green tick is worse than no CI.
- Everything else runs anywhere.

Engine tests are deterministic - randomness is injected, the clock frozen where it
matters.

---

## If you are changing game rules

1. Check `docs/OPEN-QUESTIONS.md` first - it may already be a recorded question.
2. Change the engine, not the UI. Rules live in `src/engine/`.
3. `npm test` will fail on `parity.test.js`. That is correct and expected.
4. Update `tests/parity.test.js` to record the intended difference, with a comment saying
   what changed and why. Do not delete the test.
5. Update `docs/RULES.md` if it exists by then, and `docs/MIGRATION-NOTES.md`.

### The player pool lives in two places on purpose

`player_pool` is the table every league is created from; `src/data/teamRows.js` is the
artifact's hand-typed pool, and since Phase 4 the two have different jobs.

- **The table comes from the live depth charts.** `20260829000000_pool_template_from_feed.sql`
  rebuilt it as each NFL team's 1 QB, 2 RB, 2 WR, 1 TE and head coach - 224 rows with the
  provider ids attached - generated by `npm run pool:sql:feed`. It goes stale from the day
  it is taken, so it is a starting point, not a substitute for the pool refresh the
  clock runs before every deal. Regenerate into a NEW migration; never edit an applied one.
- **`teamRows.js` cannot move, and is no longer the pool.** `tests/parity.test.js` lifts
  `TEAM_ROWS` straight out of the original artifact and replays dealing against it, so it
  is a test fixture now. `npm run pool:sql` still expands it, for reading the artifact's
  own pool as SQL - it is not how the template is built any more.
- **`player_pool` is a TEMPLATE, not shared data.** Creating a league copies it into that
  league's own `players` rows (`copy_player_pool_into`). An admin marking someone OUT
  in one league (the commissioner's, until 2026-12-11) is a statement about that league, and sharing one row would leak it into
  everybody else's. `tests/server.test.js` asserts exactly that.
- **To correct the pool for future leagues**, change the table (forward-only migration).
  To change what the engine deals in tests and parity, change `teamRows.js`. Doing one
  without the other is legitimate; doing neither and editing a league's `players` rows
  directly only affects that league, which is often what you actually want.

## If you are changing the database

Migrations are **forward-only**. Never edit one that has been applied - add a new one.
Every table ships with its RLS policies in the same migration; a table without them is
unreachable.

**There are two databases, and `db:push` only touches one of them.** It applies
migrations to the HOSTED project and does nothing to your local stack. So a stack that
was running when you pulled a migration has never seen it, and every query touching the
new columns comes back "column does not exist" - which surfaces as a pile of failing
assertions rather than one clear error. `npm run dev` applies whatever the local database
is missing; `npm run db:reset` rebuilds it. **Run one of them after pulling a branch that
adds a migration, before trusting `npm test`.** This has already cost one confusing test
run (2026-09-05).

**Push with `npm run db:push`, never with `npx supabase db push` directly.**

```bash
npm run db:push
```

That runs the push and then `verify:grants`, which is not optional and must not be left
to anyone's memory. Hosted Supabase grants permissive defaults on new tables that the
local stack does not, so **every** table added by a migration is born with `GRANT ALL`
to `anon` - the role the public browser key uses. It is invisible locally, no unit test
can catch it, and it has happened once already on this project
(`supabase/migrations/20260818020000_revoke_default_grants.sql` exists because of it).

If you add a table that must be unreachable from a browser, add it to `SECRETS` in
`scripts/verify-grants.mjs` in the same change, or the verifier will not know to check
it. `docs/DEPLOYMENT.md` explains the whole failure mode.

---

## What is deliberately unfinished

| | |
|---|---|
| **Real accounts** | **Done.** Magic-link sign-in is the only way in. Join codes, the hand-rolled `sessions` table, our login rate limiter and the `has_*_code` flags were all dropped (`supabase/migrations/20260820000000_retire_join_codes.sql`). A role is a `league_members` row; people join by invitation. See `docs/AUTH.md`. |
| **Lineup lock** | **Done.** Every league: each player at his own kickoff (`seasons.lineup_lock`, default `gametime`). No commissioner can change it since 2026-12-10 (OQ-41 d); the site admins can, per league, from the admin console's Tools tab. Times come from the schedule and are re-readable, because flex scheduling moves games. |
| **The week on a clock** | **Done; the site admins' since 2026-12-10.** Two per-league switches (`leagues.auto_process_schemes`, `leagues.auto_advance_week`, both default off) let the scheme deadline and the Tuesday finalize-and-deal run themselves - Scott's request, recorded as OQ-14 and built 2026-09-07. `server/autoCycle.js` holds the rules, `netlify/functions/run-cycle-scheduled.mjs` runs hourly so the deadlines survive the daylight-saving change mid-season. Managers are now told by email, if their commissioner switched it on - OQ-6, below. **No commissioner can switch the clock since 2026-12-10** (OQ-41): the three switches, stats pull included, are on the admin console's Tools tab (`adminSetClock`). **The same hourly job re-reads every week-in-play's kickoff times every 3 hours** (Scott, 2026-12-10, for every league whatever its switches), so a game moved after the deal locks at its new time; a game already under way is never touched, and a moved time gets a line in the activity log (`server/kickoffRefresh.js`, `scheduledKickoffRefresh`). |
| **League checker** | **Live since 2026-11-28.** Every hour at twenty past, `netlify/functions/check-leagues-scheduled.mjs` reads every league and looks for states that should be impossible - a week finished with every team on 0, a league a week ahead of or behind the NFL, a deadline passed with the week not moved, a deal that never recorded its time, a roster email sent before the deal the league kept. The rules are `server/leagueHealth.js` (pure, and the overdue checks ask the clock's OWN eligibility functions two hours late, so the two cannot disagree); the reading and `league_alerts` are `server/leagueCheck.js`. **It changes nothing in any league** - it records. Each problem is one row, and clears itself when it goes away. **It emails nobody** (Scott, 2026-11-30): problems show as a red count on the admins' Admin button and in the admin console's Problems tab. Step 3 of `docs/PLAN-AUTOMATIC-LEAGUES.md`. Step 2, **one download of each NFL file per run** shared by every league, is `server/feed/shared.js`, used by all four hourly jobs. |
| **Admin console** | **Part 1 built 2026-11-30: look.** `/admin` is now three tabs for the `site_admins` (Scott and Kyle), reached from an **Admin Console** button on their homepage or the Admin Console item in the initials menu inside a league (a red dot on the initials), each carrying a red count of open problems: **Leagues** - every league on the site, searchable by name, commissioner email or id, problems first; **Problems** - the checker's open and recently cleared alerts; **Head Coaches** - issue #40's screen, unchanged. A league opens at `/admin/l/<id>`, READ-ONLY, whether or not the admin is a member: who is in it, its problems, each week's deal / finish / email times, and the same Week, Rosters, League and Activity screens a member sees, drawn from the same hydrated state. `server/adminConsole.js` reads other people's leagues with the secret key and **`verifySiteAdmin` is the only thing in front of it** - `tests/server.test.js` asserts a commissioner, a manager and a signed-out caller get nothing. **Part 2, built the same day: the Fix It tab.** Deal, Process Schemes, Pull Stats, Refresh Pool and Finalize for one league, and Put Back A Skipped Week (scripts/repair-skipped-week.mjs, check first, then apply). `adminStep` in `server/operations.js` presses the SAME steps the commissioner's buttons and the clock press - `applyDeal`, `applyProcessSchemes`, `applyFinalize`, the pool refresh and stats pull - through the same `guard` and `runLifecycle` claim, so an admin press racing the clock deals once. The league's activity log says "by a Pigskin Poker admin" and never names one; who pressed what goes in the server-only `admin_actions` (migration `20261130000000`, Kyle's `db:push`; without it the buttons work and the record is silently empty). Step 4 of `docs/PLAN-AUTOMATIC-LEAGUES.md`. |
| **Start weeks** | **Built 2026-11-30, OQ-41 section 3 (Scott).** A season league created from now on names, at creation, the NFL week it starts in (`leagues.season_start_week`, the earliest being the next week whose Tuesday 6am deal is still ahead - made mid-week 3, it starts week 4 at the soonest) and how many teams it takes (`leagues.max_teams`, 2-12), and is born with all three clock switches ON. **Its first week carries the start week's number** - a league starting in NFL week 13 opens on Week 13, "consistent with the week that is being played" (Scott, 2026-11-30) - so every "before the season starts" check asks `isSeasonOpening` (`src/engine/state.js`: a pre-deal regular week with nothing played) and never `number === 1`. **The clock deals that first week** at its Tuesday 6am to whoever has joined; with fewer than 2 teams, or if the week has already kicked off, it moves the start back a week itself - renumbering the week with it - and says so in the activity log (`firstWeekVerdict` in `server/seasonStart.js`, called from `dealIfDue`). The commissioner may move the start LATER, and change the team limit (never below the teams already in), until the first week is dealt (`setSeasonStart`); after that nobody joins. **A league with no start week - every league made before this - has its first week dealt by a site admin from Tools.** Both columns are server-owned, absent from `decompose.js`. The checker reports `start_overdue`. **No commissioner has a Deal or Process Schemes button since 2026-12-10** (OQ-41, step #8a), **and no Enter Stats tab since 2026-12-11** (#8b): no commissioner types a stat, pulls, finalizes, locks rosters or a player, or switches the live numbers. The clock does the week, the feed fills the stats, and a site admin does anything else from Tools (`adminStep`, `adminStatLine`, `adminSetRosterLock`, `adminSetPlayerLock`, `adminSetLiveStats`). **Since 2026-12-11 (#8c) no commissioner touches the player pool or the NFL week either**: the Player Pool tab and the NFL Week card are gone, the clock refreshes the pool before every deal, and a site admin adds, marks OUT / IR / BYE, renames, restores or deletes a player (`adminPoolPlayer`) and corrects the NFL week (`adminSetNflWeek`) from Tools. **There is no whole-league save since 2026-12-11 (#10)**: `replaceLeague` and the client's `mutate` are gone, and Add / Remove Team, Scoring and Playoff Settings each have their own route (`addTeam`, `removeTeam`, `setScoring`, `setPlayoffSettings`), which write a league the SERVER built from its own copy. Do not bring a blob write back for convenience. **A scoring change waits for the next deal** (Scott, "from the next week dealt"): saved while a week is in play it sits in `seasons.scoring_next` - server-owned, absent from `decompose.js` - and `applyDeal` puts it in force; saved in pre-deal it applies at once. **The whole playoff setup and the standings ladder are fixed from the first deal** (OQ-51, 2026-12-20; both chosen on the create screen), except that a start week never set may still be set once (unset means no playoffs - OQ-16); a site admin changes either from Tools (`adminSetPlayoffSettings`, `adminSetStandingsLadder`). The `standings_ladder` migration needs Kyle's `db:push`. The `scoring_next` migration needs Kyle's `db:push` before mid-week scoring saves work live. **Manage Rosters stays the commissioner's** (#9, Scott 2026-12-11), for helping a manager who cannot get in, but every change he makes to a team not his own writes a line to the activity log (`noteRosterHelp`; a scheme's line never says what it is), and a site admin has the same from Tools (`adminManageRoster`). **The public cut-off (OQ-44, Scott 2026-12-09):** a Full Season league or Last Digit game may only start in NFL weeks 1-10, and nobody but a site admin can make one after week 10's Tuesday deal; it reopens by itself when next season's schedule is out. A Weekly table is never closed by that - **but every Weekly league closes at the Week 18 deal** (OQ-52, Scott 2026-12-20): nobody joins one after it (the invite is kept for a renewal) and nobody, admins included, makes one (`weeklySeasonClosed`). `PUBLIC_START_LAST` in `server/seasonStart.js`. |
| **League email** | **Done, opt-in.** Three messages - a week dealt (carrying last week's result), a 12-hour scheme-deadline reminder, and schemes processed - answering OQ-6 as issue #57, built 2026-09-20. One switch per league (`leagues.notify_members`, **default false**); each member turns off each kind for themselves from any message's footer, with no sign-in. `server/notify.js` is the outbox, `notifications` is the send log that keeps a retried hourly run from mailing anybody twice, and nothing sends from a machine whose database is local. League mail has its own sending subdomain so a spam complaint cannot reach the magic links - `docs/EMAIL-SETUP.md` section 6. **Not built: a digest, anything for the commissioner, and any notification that is not email.** |
| **Live stats feed** | **Mostly done.** The pool refreshes from nflverse depth charts, scoring splits into passing / rushing / receiving (stages 1 and 4, live since 2026-08-29), each period carries the NFL week it plays (stage 3, `server/schedule.js`), the weekly stats pull is built (stage 5, `server/stats.js`), and **it now runs on a schedule** - every three hours, for leagues that opt in (stage 7, `server/autoPull.js`, `leagues.auto_pull_stats`). **Not built: the persistent disagreement view beside each box** - stage 6 in `docs/PHASE-4-PLAN.md`; `docs/LIVE-DATA.md` is the provider survey behind the choice, and carries nflverse's real publish cadence. |
| **Live in-game numbers** | **Built 2026-12-02, opt-in, display only (OQ-42, Kyle standing in for Scott).** balldontlie's in-progress stats, shown marked LIVE on the Scoreboard, My Team and this week's Rosters (grid and full, since 2026-12-04), starters, bench and free agents - a non-starter's live line goes into a COPY of `_meta.playerWeeks` - for a league with `leagues.live_stats` on (the column defaults false, but **every new season and table league is born with it on** since 2026-12-11, Scott; a site admin's switch on the Tools tab). A minute job (`netlify/functions/live-stats-scheduled.mjs`, rules in `server/liveStats.js`) writes ONE server-only `live_stat_snapshots` row per NFL week, shared by every league; the `liveStats` route hands a member their league's slice; `src/engine/live.js` lays it over BLANK slots of a COPY of the state. **Nothing scores from it - it never reaches `stat_lines` or finalize, and a saved line always wins; do not wire it into either without asking.** **Since 2026-12-20 (Scott) a row whose game is on shows a small scoreboard in place of its kickoff, "Final, W 27-24" once it ends, LIVE only while it is being played, and a Coach card scores nothing until his game is final** (OQ-42, `LiveScoreBug`, `provisionalResult`). Players are matched by name, team and position because the provider has no gsis - allowed only because the numbers are display only. No `BALLDONTLIE_API_KEY` means nothing runs, which is the off switch. `docs/LIVE-STATS-PILOT.md`. |
| **Weekly recap** | **Done, free.** A short, funny write-up of each team's week - finish, standings move, the steal that backfired, the bench that outscored the lineup - popping up once when a manager next opens the league after the finalize, then kept as a strip on My Team (OQ-31, Scott 2026-10-19). Written ONCE by the server at finalize (`src/recap/`, stored in `weekly_recaps`), from fill-in-the-blank lines in `src/recap/lines.js` that never repeat in a season - `scripts/recap-season-check.mjs` checks that. Two server-owned columns feed it and are deliberately absent from `decompose.js`: `periods.scheme_moves` (what each scheme did, captured when schemes run - the only moment it is known) and `seasons.recap_deck` (the lines used so far). **Nothing in the game reads a recap.** Regular-season weeks and every Grab Bag - Playoffs round; no AI - Scott chose free for now, and an AI writer later would change only where the words come from. |
| **Injury report** | **Done; display only except the deal (OQ-53).** The NFL's injury report on every player - a QUES / DOUBT / OUT pill and a notepad with the practice days - read every HOUR for every league (every three hours until 2026-12-10), with no switch (OQ-29, Scott 2026-10-17). **No commissioner button since 2026-12-10**: the "now" refresh is the admins' (`adminRefreshInjuries`, admin console Tools tab). Its own table, `player_injuries`, and **nothing scores or locks from it**, and it never touches `players.status`. **Since 2026-12-20 it DOES keep players out of the deal** (OQ-53, Scott): each player wears ONE pill, his newest tag from the official report OR the injury news below (`injuryTag`), and an OUT or DOUBT pill when rosters are dealt keeps him out of the deal, steals, redraws and free agents (`isPlayerAvailable` / `heldOutByInjury`); a position too thin without them gets them back for that deal. Game-day inactive (INA) is no longer OUT. **Scott asked that Kyle be told this may need reverting** - OQ-53 says how. `src/engine/injuries.js` holds the dating rules; the file has no date column, so each day is saved as it arrives. **Since 2026-12-07 the notepad also carries an UNOFFICIAL news line** - balldontlie's ALL-STAR injury list (status, a note, its date), often days ahead of the official tag. It lives in its own `player_news` table and `_meta.injuryNews`, read by `playerNews`, and never sets the practice days or the recap - `playerInjury` is the official report and must stay so. It DOES set the pill when it is the newest word (OQ-53). No key, no news. `server/injuryNews.js`. |
| **Table mode** | **Built 2026-10, issue #75, OQ-30 (Kyle, with Scott's agreement).** A second shape of league, chosen at creation (`leagues.mode`): a dealer, at most 2-12 players a hand (`leagues.table_seats`), and each player seated, waiting in the lobby line, sitting out or gone (`teams.seat`). **Since 2026-12-16 (Scott, revisiting OQ-39) the number counts MEMBERS and SITTING OUT KEEPS YOUR SPOT**: `leagues.table_seats` is the league size, an invite to a full league is refused, I'm Back goes straight back in, and only leaving or a removal opens a spot (`memberIds` / `spotsOpen`). There is no line and no fill choice any more - `leagues.table_fill` and the `teams.lobby_*` columns stay, unread, and anybody an old league still has waiting is dealt in front first. **Do not bring the line back** to "let more people play": it is what made a week off cost a player their place. The seat and a removal are server-owned `teams` columns, absent from `decompose.js`. A hand is a week dealt to whoever is seated plus the line's fill; the deal snapshots them into `periods.participant_team_ids` and that snapshot, not `teams.seat`, is who plays it. Everything a table knows reaches the engine through `_meta` (`src/engine/table.js`), so **a state without it is a season** and parity is untouched. The tally is weeks won and lost; no playoffs. **On screen it says WEEK, never hand** (Scott, 2026-12-01, stepping away from the poker words): each week is named by the NFL week it plays (`tableWeekNumber`), so the screens, emails and activity log agree with the NFL. The code still says `hand` in its names - that is not a leftover to tidy. **Nor table, dealer or seat since 2026-12-16** (Scott): the tabs are League and Commish as in a season, a player is IN for the week, OUT, or waiting in line, the record is the **Leaderboard** - wins and weeks played, with NO Lost column (nearly everyone loses most weeks, so it made every record look bad; `tableRecord` still counts losses and still breaks ties with them) - and the three fill choices read Commish picks / Next in line / Players opt in. `seat`, `table` and `dealer` stay in the code and the database. **Not built: the poker-table view, and gamble mode (#85).** |
| **Last Digit** | **Built 2026-11-05, OQ-37 (Scott).** A third game, chosen at creation (`leagues.mode = 'lastdigit'`), sharing NONE of poker's rules: each player holds one NFL team (`teams.nfl_team`) and scores the last digit of its real final score every week, from `leagues.start_week` to Week 18. Teams are dealt at random or picked by the commissioner (`leagues.team_draw`). **Nothing about a week is stored** - `src/engine/lastDigit.js` works the board out from nflverse's games.csv each time it is drawn, so do not add a scores table "for speed" without asking: it would be a second copy to disagree with the first. Its screens are `src/components/lastDigit.jsx` and its colours `.ld-theme` in global.css, scoped to that game alone. A Last Digit league still carries a blank poker season and week 1 in its rows, because members, invites and Delete League all hang off them - nothing ever deals it. **Its migration needs `db:push` before it works live.** |
| **Player profiles** | **Built 2026-12-15 (Scott).** Sign-in is still the emailed link; the first screen after it asks a first and last name, and an invite's first screen also asks the team name and colours (`WelcomeSeat`, `src/components/profile.jsx`). Other members see "First L." UNDER each team name (option A) - from `pp_league_owner_names`, members only, never the email or whole last name - reaching the screens through `OwnerNamesProvider`, **not** the league state, which the server rebuilds on every write. My Account (initials on the homepage, or My Profile in the initials menu inside a league) holds name, favourite team, a one-line bio and your leagues; colours follow the account (`profiles.color_schemes`). The admin console has **Overview** (people playing, active, leagues by game) and **People** (everyone, email, leagues, last seen, CSV) - `adminPeople` in `server/adminConsole.js`. Migration `20261215000000_player_profiles.sql` needs Kyle's `db:push`; without it nobody is asked a name and no names show. Not built: a photo, and a "turn off league emails everywhere" switch. |
| **Week to Week look** | **Built 2026-12-16 (Scott), from the mockup canvas, in two rounds the same day; `docs/PLAN-WEEK-TO-WEEK-LOOK.md` has the decisions.** The logo is the Crest (`CrestLogo` in `src/components/games.jsx`, drawn wherever `TitleBall` was): a shield outline, one W, and a DUBS band cut to the shield's curve. It is coloured from the scheme's own variables, so it FOLLOWS each player's colours - Scott's choice over one fixed colour. Scott was told it resembles ESPN's fantasy icon and chose it anyway. Last Digit keeps its goalpost. The homepage (and the name screen) always wear Black & Green, with no DUBS tag in the header - the Crest carries it. Each game has a homepage colour on its badges only - Full Season tangerine, Weekly blue, Last Digit scarlet (`.pp-accent-*`); **every PLAY button stays turf green on purpose** (the "calmer" homepage: green means tap this, the game colour means which game). Each My Leagues row shows your score and place from `myLeagueScores` (`server/homeScores.js`): the same engine calls the Scoreboard, Standings and Last Digit board make, read only. |
| **Renewing a league** | **Built 2026-12-17, OQ-48 (Scott).** Every league, all three games, closes two weeks after the Super Bowl: the hourly job (`closeSeason`, dates in `server/offseason.js`) writes each team's final place to its manager's trophy case and the league shows only "Thanks for playing", Top 3 and Past Champions. **Trophies are the person's forever**: `season_finishes` is server-only, keyed on the user, with the league and team names copied in and `league_id` set null on delete - so deleting a league or a team never removes one. Anyone in a league opens another player's card (First L., never the email) from the standings. From **June 1** - also when new leagues open now, for every game - the commissioner renews from My Leagues: `pp_renew_league` swaps the old season for a fresh one in one step, so **a league still has exactly one season row - do not start keeping old seasons**, Scott said no history inside the league. Same teams, names, colours and settings; a new start week. A manager may leave until the first deal (`leaveLeague`). **The hourly job also REMOVES leagues** - one not renewed by the season just ended (Weekly: not renewed and never dealt), at the close - the first thing on the site that deletes by itself, with no undo. Renewal emails go to commissioners June 1, two weeks before Week 1 and a week before week 10. A team nobody holds is not renewed, in any game. **The safety net** (Scott, 2026-12-18): before the removal, a Delete League, a renewal, a team removed or a manager leaving, the server saves a full copy of the league (`league_snapshots`, `server/safetyNet.js`); the admin console's **Saved Copies** tab puts one back in one database step (`pp_restore_league`), copying the league as it is first. **Every table holding a league's rows must be listed in `pp_snapshot_league` and `pp_restore_league`** - a copy records any it missed and `tests/server.test.js` fails on it. Migrations `20261217000000_renewal.sql` and `20261218000000_league_snapshots.sql` need Kyle's `db:push`. |
| **League chat** | **Built 2026-12-17 (Scott), OQ-49.** A Chat tab in every game, members only: a normal group chat (text bar, green Send) with game moments as their own cards - a deal, a steal, a player passing 20 ("BIG DAY"); never a block - worked out from the league by `src/chat/moments.js` and **never stored**. A yellow flag left of the text bar opens **trash talk**: Scott's sixteen moves (`src/chat/moves.js`, his words - change one only when he asks) at one team or @Everyone, three a day in the league's time zone, plus four **revenge** moves for a player stolen from you who finished under 5, aimed at the thief only, filled in by the game, checked on the server with the same `revengeOptions` the picker uses. Trash talk aimed at you waits in an AIMED AT YOU box on the tab - **no pop-up when the app opens**, on purpose; the red count is the only alert. Tap a player's name for his sheet, in the reader's own colours: his average, then a table of his whole NFL season - week, opponent, stats, points (as a starter, under this league's scoring; a week his team played with no line for him is "No stats", 0), and who had him (the manager, BN if benched, FA for any played week on nobody's roster, weeks before the league began included) - then the games he has left, and the league's chatter about him (Scott, 2026-12-20; the schedule is the `nflSchedule` route, the same cached games.csv read as Last Digit's board). **@tags** (same day): typing @ in either chat offers the league's managers by first name; a typed message stores the teams it tags in `chat_messages.extra.mentions` (no migration), and a player-chatter tag reaches the tagged manager as a TAGGED box on the Chat tab and in its red count, seen once opened or cleared (this device). **A word list, not an AI** (`src/chat/filter.js`): slurs refused, swearing allowed, whole words only, so "I hate you" passes - Scott knows. Hold a message to Report (admin console **Chat Reports** tab, red count), Mute (this device) or, for the commissioner, Delete. `server/chat.js` does every write; `chat_messages` is readable by MEMBERS only (not `pp_can_read_league`, which lets a public league's visitors in) so Realtime can tell a member's browser something arrived; `chat_reports` is server-only and in SECRETS. **Nothing in the game reads a message.** No DMs, no site-wide chat, no chat email - Scott's "not now". Migration `20261219000000_league_chat.sql` needs Kyle's `db:push`. |
| **Usage report** | **Built 2026-12-19.** The admin console's **Usage** tab: time in the app by screen and by where each league's week was - **deal to scheme deadline**, **deadline to first kickoff**, **game days** (kickoff until scored) - per person (My Team in the first two, the whole app on game days, CSV with everything), and how chat is used, read from `chat_messages` as it stands: who posts, who reads Chat and never posts, which trash-talk moves are used or never, the daily limit, when in the week. The time comes from `src/hooks/useScreenTime.js` - a 5-second count while a screen is in front of a signed-in person who has touched it in the last 3 minutes, sent every 2 minutes - into server-only `screen_time` (in SECRETS). **The windows are drawn when the report is read** from each league's `periods` (`server/usage.js`), never stored, and `screen_time.league_id` has **no foreign key on purpose**, so it stays off the safety net's list. Site admins are left out of every number. **Nothing in the game reads it.** Migration `20261220000000_screen_time.sql` needs Kyle's `db:push`; without it the app's sends fail quietly and the tab shows chat only. |
| **Feedback button** | **Built 2026-12-15 (Scott), for public testers.** A small Feedback button under Log Out's row on the HOMEPAGE only - not floating, and not inside a league "for now". Two topics (Game issue / General), 500 characters, ten an hour per person (`src/storage/feedback.js`). Notes land in the admin console's **Feedback** tab with a red count until marked done, showing the sender's "First L." and email to the admins only; nothing on the player's side promises a reply or names anyone. Server-only `feedback` table (`server/feedback.js`, in SECRETS in `scripts/verify-grants.mjs`). The server still takes a league, week and screen, so moving the button into a league is one line in `App.jsx`. Migration `20261216000000_feedback.sql` needs Kyle's `db:push`; without it Send shows an error. |
| **Playoff preview** | **Built 2026-12-20 (Scott, mockups D and F).** League -> Playoffs before the bracket is filled in shows a countdown card with your status, the 8 > 4 > 2 > 1 ladder, the standings with a playoff line, CLINCHED / ELIMINATED tags and "N back", and Hottest team / Biggest climb cards (`playoffPreview`, `src/engine/playoffPreview.js`). Once the playoffs start the same card and ladder carry on, lit on the round being played, with "N short" under each team below the line. **All of it reads**: who gets in is still `seedPlayoffBracket` at the finalize before the start week. Clinched and eliminated are cautious on purpose - a tie counts against a team, and every team behind is assumed to take the most every week - so a label can come late but is never wrong. No migration. |
| **Game previews, traffic and the leagues-open list** | **Built 2026-12-20 (Scott), before advertising.** Each homepage game card has a small **How it plays** link opening a few screens and the rule each shows, ending on the game's PLAY (`src/components/gamePreview.jsx`). **The screens are the REAL ones** (`src/components/gamePreviewScreens.jsx`) - the game's own My Team, scheme picker, scored roster, standings and Last Digit board, shrunk and untappable, drawn from a sample league the engine deals out of the real player pool (Scott turned down drawings with invented names: "people may think the game doesn't follow actual football"). The players are real and their numbers random, so each screen says SAMPLE LEAGUE; the sample teams have football names, never the recap preview's poker ones; Last Digit's board shows real finals from last season's Weeks 1-4; the wording follows `docs/RULES.md`, so change a rule there and then here. **Every page the app shows is counted, signed out too** (`page_views`, `server/traffic.js`), and so is every preview open (`preview_opens`, `server/previews.js`): `pageViewed` and `previewOpened` are the only routes that write with no sign-in, each one row to a server-only table (in SECRETS) holding the page or game, a random device id, signed-in-or-not and, on a first page, where they came from (an ad's `utm_source` or the referring site); past a per-device hourly cap they stop counting. The admin console's **Traffic** tab adds them up, day by day, with the admins left out. The homepage's button reads **Sign In / Create Account** - it always made an account for a new email. **"Email me when leagues open"** is a tick box, OFF until ticked, on the first screen after sign-in and in My Account, and "Notify me when it opens" on a closed game ticks it; it is `notification_prefs.site_news`, so the email's own unsubscribe link (kind `site_news`, NOT covered by "stop all league email") turns it off. On and after June 1, for 30 days, the hourly job sends ONE "Week to Week is open" email to whoever ticked it before June 1 (`server/news.js`), marking `news_sent_year` first. Migration `20261221000000_site_traffic.sql` needs Kyle's `db:push`; without it the previews open, nothing is counted, and the tick box reads unticked. |
| **The front page** | **Built 2026-12-24 (Scott, from a mockup).** Signed out, the homepage is: one line of what this is, **Beat the Champ** marked as a quick game just for fun, then **Grab Bag - Weekly** as the main event (Scott: the weekly game is "what im trying to get people" to play; the quick game is the bait), then Full Season, Last Digit and the coming-soon card. **The pictures are the game's own screens**, as in the previews - he turned down a drawn roster again. In a league, your leagues come first and there are no pictures; signed in with none yet, the pictures stay (`tour` in `LandingScreen.jsx`). **A closed game says it is closed and back June 1 where its PLAY was** (`src/components/gameDoor.js`, from the calendar because a visitor has no server answer; `tests/homepage.test.js` holds it to the server's rules); a site admin still gets a small link to start one. **Notify me when leagues open**, at the foot and on a closed game's last preview screen, signs a visitor in through `/notify`, which ticks the news box for them. **The sample league has its own players**, `src/preview/sampleRows.js`: `npm run pool:sample` rebuilds it from the live depth charts - run it before each season and before advertising. It used to be dealt from `teamRows.js`, which cannot move. The homepage's headings are Archivo (`src/assets/`); the game keeps its own lettering. **Shared links** show `public/share.png` and the words in `index.html`; an invite link gets its own words from `join.html`, written by the build (`vite.config.js`) and served by `netlify.toml`. No migration. |
| **Advanced Stats** | **Built 2026-12-21 (Scott, mockup round 2).** League -> Advanced Stats, beside Stat Corrections, Full Season leagues only: **My Stats** (your weeks with score, finish and the league average; where you rank; every scheme you played with the points it gained or lost; who was taken from you; your MVP), **League** (leaders by position and coach, top performances, records, rostered %, schemes by team, most stolen, who had who, team highs and lows) and **Players** (search the whole pool, sort, and open any player's season here - weeks on a team or a free agent, who had him, times stolen and blocked). Scott's rule from the mockups: every figure carries its number AND what it means, never a sentence of summary or a bare "2 of 4". **Scored regular-season weeks only**, so nothing moves mid-week. Worked out every time by `src/engine/advancedStats.js` from `weeklyResults`, `_meta.pastPeriods`, `_meta.chatLog` (scheme_moves) and `_meta.playerWeeks`: **nothing stored, no migration, and nothing in the game reads it.** The admin console's **Usage** tab counts its clicks by part - people and clicks, never who looked at what (Scott, same day) - in server-only `stat_clicks` (in SECRETS); migration `20261223000000_stat_clicks.sql` needs Kyle's `db:push`, and until then the card says it is not counting yet. |
| **Week screen in two tabs** | **Built 2026-12-21, OQ-54 (Scott), both poker games.** A smaller Your Week, then **Scoreboard** and **Activity** tabs. `src/components/weekView.js` decides what it opens on, from the week's PHASE: dealt - the Scoreboard still on LAST week (Tuesday and Wednesday, Scott's call, so people see the final score); schemes run - Activity until the first kickoff, then the Scoreboard. **Do not "fix" the scoreboard to jump to the new week at the deal.** The table fits a phone with no sideways scroll, so think before adding a column: Best Player, Wk Win and "unofficial" came off at his request. A finished week's winner wears a trophy; the week being played shows "N playing / N left" under each team. Tapping a team name opens its roster for that week (`TeamRosterPage`), with a way back. Display only, no migration. |
| **Beat the Champ** | **Built 2026-12-22 (Scott, from a mock-up his friends played); the leaderboard was built the same day.** The homepage's Quick Game, at `/beat-the-champ`: no sign-in and no league. You and the Champ each get eight real player-games since 1999 with the points hidden; steal one, redraw one (or skip), block one, set five, outscore the Champ. A tie is the Champ's. `src/champ/engine.js` is the rules - pure, sharing nothing with the league game - and its dials are TUNED: every deal is won by four right calls with the redraw skipped, picking at random wins about 1 in 75, somebody who knows football about 1 in 12, and "always block your QB" does not work. **The Champ steals ANYBODY not blocked or stolen, big games likelier, and never hands back the player you just gave it** (`raid`, Scott 2026-12-22: it used to take your top scorer, usually a QB, and give your own drop back); you get one of its others at that position at random. The luck is worked out from the cards and the moves, not `Math.random`, so the browser and the server agree - do not "fix" that. `WAYS_TO_WIN` is the dial that keeps it hard: the most of all the ways to play a hand that may win. **Do not loosen a dial for looks.** `src/champ/games.js` (6,439 games from nflverse, 119 with a hand-written story, all checked against the source) is fetched only when PLAY is pressed; `tests/bundle.test.js` keeps it out of the main file. Your record and personal best are on the device (`src/storage/champRecord.js`), saved as the lineup locks so leaving early is still a loss. **The daily leaderboard**: a top 100 of each person's best WIN of the day, starting again at midnight Eastern, with the day before's top three; each account's best score ever, win or lose, shows in the game and in the trophy case. **The server deals the hand, draws the redraw and works out the score by playing the taps again with the same engine** (`server/champ.js`) - no route accepts a score, and none should. Somebody signed out posts by signing in: the emailed link carries the hand (`/beat-the-champ/leaderboard/<handId>`), and the device keeps their best to claim. If the server or the tables are not there, the browser deals its own hand and nothing on screen mentions a board. **Beside it, All Time** (Scott, same day): the ten best winning scores ever, one a person, never cleared. **Both boards show a USERNAME, not First L.** - "Steve S." could be anybody - picked the first time somebody posts, unique, changeable, and kept for this game only (`champ_names`). **Picking one is what puts you on a board**: a win is stored without it but shown to nobody. `src/champ/username.js` refuses slurs AND swearing, looking inside the word; it is stricter than chat's list on purpose - do not merge the two. **A name that gets through but looks doubtful is flagged, not refused** (`usernameDoubt`, Scott 2026-12-23: "leave it up to the admin"): it goes on the board and waits in the admin console's **Beat the Champ** tab with a red count, where an admin says It's fine or Remove. Remove takes any name off every list and keeps anybody from picking it again (`champ_removed_names`); the player keeps their scores and goes back up under a new name. Names are read a page at a time - do not send the lot. **The same tab counts the game** (`champ_usage`, added up in the database): people, games, won, lost, came back, by day, admins left out, over the 30 days hands are kept. `champ_hands` (cleared after 30 days), `champ_daily`, `champ_bests`, `champ_names`, `champ_all_time` and `champ_removed_names` are server-only (in SECRETS). The four migrations `20261224000000` to `20261227000000` need Kyle's `db:push`; without it the game plays as it did before, with no board. |
| **Grab Bag - Playoffs** | **Built 2026-12-30, OQ-55 (Scott).** A game of its own on the real playoffs (`leagues.mode = 'playoffs'`): Wild Card, Divisional, Conference, Championship, 5 to 12 teams. Dealt Friday 6am from only the NFL teams playing, schemes Saturday 3am, scored Tuesday 6am (`ROUND_CLOCK`). Every team plays a Block AND a Steal, no Redraw, saved as one scheme of type `double`; a steal is a same-position trade, and **every steal happens** (Scott: "it needs to be 0") - `nflPlayoffsSteals.js` plans them together, swaps two teams who gave up the same position when it runs short, and falls back on each team's second choice, which must be another position. **Do not take steals one at a time or make the second choice optional.** The highest scores go through and a knocked-out team is done - no consolation group, no standings points. The homepage's preview and `/playoffs-preview.html` play a sample league from `src/preview/playoffsLeague.js`, whose players are a December 2026 list to retake before next January. The rules are `src/engine/nflPlayoffs*.js` and the screens `src/components/nflPlayoffs.jsx`; the shared engine and screens hand over with `isNflPlayoffs(state)`. **`playoffConfig.started` stays false on purpose** - it means Full Season's bracket. **In the Championship steals are 1 for 1 by spot, and Scott wants that reminder "plastered"**: welcome, rules, going into the round, every tab while its schemes are open, the picker, the results, the emails. One copy of the words (`ONE_FOR_ONE_*`) - do not trim the places. **Never "Super Bowl" on a screen, never "NFL" in the game's name, no league logos** (Scott); `tests/nflPlayoffsScreens.test.js` checks. A league may start in the Divisional round with 5 to 8 teams (`startNflWeek` 20); made until that deal, then closed until June 1, and a Wild Card league short of 5 teams moves to it by itself. Each round gets a write-up in the weekly recap's format (`src/recap/playoffs.js`, its lines in `playoffLines.js`) - **every steal happens and blocks and steals come together here, so the shared jokes pass a filter; do not drop it** - and a `round_result` email with your place. League email is ON from birth in this game only. The champion's banner (`championBanner.jsx`, shared with Full Season) is gold in every colour scheme, with confetti on the winner's screen only, and its cup is never the NFL's own trophy. The cut line and each team's distance to it come from `gap` in `rankPlayoffTeams`. Not built: Advanced Stats. Migrations `20261230000000_nfl_playoffs.sql` and `20261231000000_round_result_email.sql` need Kyle's `db:push`. |
| **Your Colors** | **Built 2026-11-16 (Scott).** In either poker game each person picks one of nine colour schemes for their own screen, from Settings in the initials menu at the top right (the gear beside the team name until 2026-12-20) - the same sheet renames the team, and is the only place that does now (the Rename button on My Team went). **Per game, and per ACCOUNT since 2026-12-15** (`profiles.color_schemes`, copied to `src/storage/colorScheme.js` on each device), like the welcome card's seen-flag - no migration. **Both games open in Black & Green** until a person picks (since 2026-12-16, when it came off the shelf as the default; briefly Classic Dark that day, the Classic Felt before that) - Full Season's Pylon Orange stopped being its default (Scott, 2026-11-16) and then stopped being a choice at all (2026-11-17), so the SEASON / WEEKLY badge is now what tells the games apart. `.sn-theme` still holds its values as the BASE every other scheme builds on - do not delete it as unused. Every other scheme is `.sn-theme` plus a `.sn-c-*` block of variables in global.css, and the four light ones add `.sn-light` (`src/components/colorSchemes.jsx` explains). **Two more are finished and PARKED** (`PARKED_COLOR_SCHEMES`, CSS kept): Scott may sell extra schemes one day and wants some in hand - do not offer them, and do not delete them as dead code. Generic names and colours ON PURPOSE - Scott does not want any scheme to read as an NFL team's, in case colours are ever sold, so keep new ones that way. The injury tags are fixed colours in every game now, so no scheme can turn QUES orange or red. Last Digit does not read the choice. |
| **Backup import** | **Dropped 2026-09-07.** The commissioner's Backup tab - JSON export and restore - was removed, along with `src/storage/backup.js`. It existed to carry the Artifact league's history across, and that league was a worked example rather than real history, so there was nothing to carry. `npm run db:backup` is the only backup now, and it is Kyle's. OQ-7 records the decision and what a commissioner lost. **Since 2026-09-08 a commissioner can also DELETE a league outright** (OQ-18), which makes that the only copy of a league there is - and it is not on a schedule. |
| **A phone-first shell** | The Scoreboard, roster and standings screens were rebuilt around the week in progress (issues #29, #30, OQ-G). **The header was rebuilt 2026-12-20 (OQ-50, Scott)**: three rows where there were eight - the league name (tap it to change league) and your initials, the week line, and every tab across the phone at once. Your name, team, role and email, My Profile, Settings, Home, Log Out and (for the site admins) the Admin Console are in the initials menu; "Saved at" and "Signed in as" are gone. `src/components/leagueHeader.jsx`. What is still not done: touch targets elsewhere in the app are under 44px (OQ-8). |
| **Public league directory** | `leagues.visibility` is a checked text column with room for a `'listed'` state; the directory itself is not built. |

---

## Where to read next

| Document | For |
|---|---|
| `docs/OPEN-QUESTIONS.md` | **Decisions waiting on Scott.** Start here if you are him. |
| `docs/PLAN-PUBLIC-LAUNCH.md` | **What is next (Scott, 2027-01-02, not built).** One session each: the clock for thousands of leagues and one league email a week, playoffs scoring, terms and privacy, automatic chat rules, public leagues. Google sign-in is on hold |
| `docs/PLAN-AUTOMATIC-LEAGUES.md` | **The next big piece (OQ-41, not built).** Every league on the clock, an admin console, one job per league |
| `docs/FOR-THE-DESIGNER.md` | Scott's own guide - setup, and what working with you looks like |
| `docs/LIVE-DATA.md` | **The stats-feed plan.** Provider survey, what it would take, and what it waits on |
| `docs/DATA-MODEL.md` | Schema, concurrency design, RLS plan |
| `docs/AUTH.md` | How login works, and why join codes were retired |
| `docs/EMAIL-SETUP.md` | **Making magic links arrive.** Dashboard steps; required before accounts work in production |
| `docs/DEPLOYMENT.md` | Getting it live, operations, troubleshooting |
| `docs/MIGRATION-NOTES.md` | What changed from the Artifact, and every bug found on the way |

---

## Conventions

- Source files are ASCII-only. So are the docs.
- Conventional commits.
- Dependencies stay boring. The original had exactly one (React); this has React, Vite,
  Vitest and the Supabase client. Anything beyond that needs justifying - it is being
  handed to a hobbyist, and every dependency is something he has to maintain.
- No UI kit, no state library, no CSS framework. The hand-written CSS is fine.
