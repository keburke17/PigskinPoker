# Migration Notes

What changed moving from the Claude Artifact (`LegacyProject/PigskinPokerCode.jsx`) to
this repo, and why. **Everything I decided on my own is written down here**, so nothing
has to be reverse-engineered from a diff.

Rule followed throughout: **restructuring was mine to decide, game behaviour was not.**
Where something looked like a bug, it is recorded in `OPEN-QUESTIONS.md` and left alone.

---

## Phase 1 - Scaffold and restructure

### Verified identical, not just "moved carefully"

The engine move is backed by [`tests/parity.test.js`](../tests/parity.test.js), which
runs the original code and the new engine head-to-head on identical seeds. Coverage
includes every dealing error path, the no-victim steal, the empty free-agent pool, the
full tiebreak chain, and **two complete simulated seasons through the playoffs to a
champion** - compared as whole state objects, not spot-checked.

That test is why the following can be stated as fact rather than intention: the game
plays exactly as it did.

### The one permitted signature change: injected randomness

`src/engine/rng.js`. Every engine function that needs randomness takes an `rng`
parameter defaulting to `Math.random`, replacing the six internal `Math.random()` calls
(legacy lines 329, 336, 534, 535, 584, 617).

**One addition to the audit in the kickoff prompt:** `uid()` (legacy line 336) also
calls `Math.random()` and is used inside `processSchemes`, `finalizeCurrentPeriod` and
`startPlayoffs`. It was not in the prompt's list of six sites. Without threading it too,
"deterministic tests" would still produce non-deterministic activity-log ids, so it is
part of the seam.

The clock is deliberately **not** part of this seam - `nowStamp()` still calls the real
`Date`. Tests freeze it with `vi.setSystemTime()`, which keeps the change to precisely
"inject the randomness" and nothing more.

### Storage

The four `window.storage` call sites (legacy 2135, 2168, 2187, 2209) now go through
`src/storage/`. There is no `window.storage` anywhere in `src/`.

Per-device identity moved to `localStorage`, where it always belonged - it only ever
recorded which team is logged in on *this* browser.

**The Phase 1 interface is deliberately blob-shaped** (`loadLeague` / `saveLeague`),
because that is a drop-in for `window.storage` and keeps this phase mechanical. It is
not the final shape: `docs/DATA-MODEL.md` section 6 defines the operation-shaped interface that
Phase 2 replaces it with. A `version` field is already plumbed through so the
optimistic-concurrency path has somewhere to land.

### Load-failure behaviour, preserved and slightly strengthened

The refusal to silently start blank survives intact. The mechanism changed: the artifact
string-matched the error message (`/not found|no such key|404/i`) to decide whether a
failure meant "new league" or "storage broke". The interface now makes that explicit -
`loadLeague()` **resolves `null`** for "no league yet" and **rejects** for anything else.

Same behaviour, but it no longer depends on how a backend happens to word an error,
which would have been a real hazard once a second backend existed.

### CSS and data

- `GLOBAL_CSS` (legacy 10-238) is `src/styles/global.css`, imported once in `main.jsx`.
  The `<style>` tag that was injected in all four render paths is gone.

  **Correction (found in production):** this originally said the CSS was "byte-for-byte
  unchanged". That was true and still wrong. `GLOBAL_CSS` was a JS *template literal*,
  so a CSS unicode escape had to be written with a double backslash (`"\\2666"`) to
  survive JavaScript string parsing. Copied verbatim into a real `.css` file, those same
  bytes mean an escaped backslash followed by literal digits - so every rule bullet on
  the Rules page rendered as `\2666` instead of a diamond. One occurrence, fixed, and
  `tests/styles.test.js` now asserts no such escapes remain.

  Worth noting the shape of the mistake: "the bytes are identical" is not the same as
  "the meaning is identical" when text moves between two languages that both use
  backslash escapes. The original author warned about exactly this hazard in the other
  direction - escapes rendering literally in JSX text.
- `TEAM_ROWS` (legacy 242-275) is `src/data/teamRows.js`, unchanged. Phase 4 makes it
  regenerable; it is a plain data module now so that is a small step.

### Components

47 components (legacy 859-2097) split across 14 files in `src/components/`, grouped by
the screen they serve. **No component body was edited** - only imports added and
`export` prepended. They were all already at module scope in the original, which is why
this was mechanical.

### Two deletions, both behaviour-neutral

1. **A dead local in `processSchemes`.** The original declared
   `const rostered = allRosteredPlayerIds(next)` at the top of the steal branch (legacy
   line 611) and never read it - `freeAgentIdOfPosition` computes its own. Removed so
   the `no-unused-vars` lint rule can stay on. Parity tests confirm no behaviour change.
2. **The injected `<style>` tags**, superseded by the real stylesheet.

### One lint rule turned off, deliberately

`react/no-unescaped-entities` is disabled in `eslint.config.js`. It flagged 23 ordinary
apostrophes and quotes in JSX text. Satisfying it would mean editing ~20 component
bodies that were otherwise moved verbatim, for zero behavioural gain - and the original
author specifically warned that escape sequences in JSX text render literally and caused
real bugs during development. Leaving the text alone is the safer call.

### Not done, on purpose

`externalIds` on players was briefly added and then removed. It is a Phase 4 item, it
would have changed the shape `createDefaultState()` produces, and Phase 1 changes no
data. It goes in when Phase 4 has a provider to reconcile against.

---

## Findings recorded, not acted on

| Finding | Where |
|---|---|
| The 6th tiebreaker never applies; ties fall to team creation order | OQ-A |
| Blocks are not validated engine-side as being your own starter | OQ-B |
| A steal's "empty free-agent pool" branch is near-unreachable (see below) | `tests/schemes.test.js` |
| Every touch target is under the 44px guideline on a phone | OQ-8, below |

### The steal / redraw ordering asymmetry

Not a bug - worth knowing before anyone "tidies" it:

- **Steal** overwrites the acting team's slot *first* (legacy 620-621), *then* looks up
  the victim's replacement (623). So the player just dropped is already un-rostered and
  can become the victim's replacement. That is the documented rule: *dropped players go
  straight back into the free-agent pool, even mid-processing.*
- **Redraw** looks up the replacement *first* (641), *then* overwrites the slot. So you
  can never be handed back the player you just dropped.

Both orderings are correct and deliberate. The consequence is that a steal only leaves
an empty slot if the dropped player is *also* ineligible (marked OUT/IR/BYE after the
deal), which is what the test has to set up to reach that branch.

### Phone check (OQ-8) - measured, not assumed

Checked at 375x812 with the demo league loaded:

- **No horizontal page overflow.** `scrollWidth` equals the viewport exactly.
- **Stat entry wraps correctly.** The yards/TDs inputs drop to their own line rather
  than squeezing, and the nav row scrolls horizontally (`overflow-x: auto`) as intended.
- **Every interactive control is below the 44px minimum touch target.** All 114 of them,
  ranging 28-39px: header buttons 28px, nav 33px, stat inputs 37px.

The last one is the real finding. It is usable but fiddly, and the people using it will
be on phones on a Sunday afternoon with one thumb. It is a CSS-only fix (padding and
`min-height`), but it changes the look of every screen, so it is a design decision rather
than a port decision - flagged rather than made.

---

## Phase 2 - Real persistence, real authorization

### 2a - Schema

14 tables, decomposing the single blob (docs/DATA-MODEL.md). Verified against a real
local Postgres rather than shipped unrun, which caught two defects immediately:

1. **RLS policies alone left every table unreachable, including to the secret key.**
   PostgREST roles also need table-level `GRANT`s: RLS decides *which rows*, grants
   decide *whether you may touch the table at all*. The secret key bypasses RLS but not
   privileges. Supabase's hosted defaults usually hide this, which is exactly why the
   migration now does it explicitly - it has to reproduce identically in a project
   without those defaults.
2. **A column-level grant makes `select('*')` fail outright**, not silently omit the
   column. Since `schemes.submitted_at` is withheld, any client doing `select('*')` on
   schemes gets a hard 42501. Documented in the migration and asserted in the tests.

### 2b - The write path

`update(s => ...)` is gone. Each handler calls one named operation that writes only what
it touches. Two more real bugs surfaced in testing:

3. **`decompose()` never emitted `version`**, so `existing.version + 1` was `NaN`, and
   because `NaN !== NaN` every second write to a row looked stale.
4. **The period version was a bare integer.** After a finalize the current period is a
   *different row*, and a fresh row also starts at version 1 - so a client holding
   "period v1" for Week 2 would match Week 3's v1 and its stale write would be accepted.
   Now identity-qualified (`"week-2#1"`).

### 2c - Supabase, functions, and authorization

Reads go straight to PostgREST with the publishable key (which is what makes Realtime
work); writes go through one Netlify Function holding the secret key. Two more defects,
both found by driving the real app rather than by reading the code:

5. **The client had no way to know whether a commissioner code was set.** It correctly
   cannot read `league_secrets`, so it assumed none existed and offered to *create* one -
   on a league that already had a commissioner. Fixed by adding public
   `has_commissioner_code` / `has_join_code` booleans (migration
   `20260818010000`). Whether a code exists is a public fact; the code is not.
6. **The client dropped the session token on login.** `call()` returned only
   `{ ok, view }`, so the app looked signed in while every privileged write would have
   401'd.

Both are the kind of bug that a green test suite would never have caught, because both
components worked correctly in isolation.

### Decisions taken unilaterally

- **Auth was borrowed forward from Phase 3**, with the repo owner's agreement. Phase 2
  needed manager writes authorized somewhere, and a half-enforced write path on a public
  domain is worse than doing auth once. See docs/AUTH.md.
- **scrypt from `node:crypto`** for code hashing - no new dependency, and the standard
  library answer. Parameters are modest (N=16384) because these are short shared codes,
  not passwords; a login costs ~20ms.
- **A Vite plugin serves the Netlify Function locally** (`vite-plugin-api.js`) so
  `npm run dev` exercises the real privileged path. The alternative was a dev-only
  bypass in the client, which is how write paths end up unenforced in production.
- **Test files run sequentially** (`fileParallelism: false`). Several suites drive the
  same Postgres, and the demo seed deliberately refuses to run where unexpected data
  exists - so parallel files made them see each other's fixtures.
- **Commissioner admin operations still write the whole league** (`replaceLeague`).
  Adding a team or editing scoring is low-frequency, single-user and genuinely
  league-wide; giving each its own row-level path would be ceremony without benefit. The
  hot path - stat entry, lineup swaps, schemes - is fully fine-grained, which is what P1
  and P3 were about.

### Known gaps, carried forward deliberately

- **No rate limiting on login.** A short shared code with unlimited attempts is
  brute-forceable; scrypt makes each guess cost ~20ms, which helps but is not a
  substitute. Should land before a real league is on a public URL.
- **Sessions never rotate**, and changing a team's join code does not invalidate
  existing sessions. One-line fix in `setTeamJoinCode`, deferred to Phase 3 with the
  rest of the session work.
- **`sessions` is hand-rolled** and should be replaced by real Supabase sessions rather
  than grown.

---

## Pre-deployment: the blank-league path

Adding a bootstrap for deployment surfaced the most dangerous bug in the project so far.

### Two gaps that made deployment impossible

1. **No bootstrap.** `supabase db push` creates the schema but runs no seed, so a freshly
   deployed database has zero leagues. `loadLeague()` correctly returned `null`, and the
   app then sat on "Loading Pigskin Poker..." forever. The Artifact bootstrapped by
   calling `createDefaultState()` in the browser; that path disappeared when state moved
   to Postgres. `scripts/bootstrap-league.mjs` replaces it.
2. **No way to create a league.** No endpoint, no UI. Nobody noticed because the
   in-memory adapter always has the demo league.

### The identity bug (would have destroyed the real league)

`decomposeLeague()` derived **every row id** from `leagueKey`. Two callers passing
different leagueKeys for the same league therefore produced different ids for every row.
So persisting an ordinary edit **inserted a whole new league and deleted the old one** -
and because `sessions` and `league_secrets` cascade from `leagues`, that wiped the
commissioner's code and every session.

In practice: **adding the first team to a real league would have permanently locked the
commissioner out of it.** Observed exactly that in the browser - four teams added, one
survived, `has_commissioner_code` flipped to false, subsequent requests 401'd.

It never appeared against the demo league because `"demo"` was hardcoded as the
leagueKey on both sides. 177 passing tests did not catch it, and neither would code
review, because both halves were individually correct.

**Fix:** identity is now *preserve-then-derive*. Existing rows are matched by NATURAL
KEY (team `legacy_id`, period `type-number`, stat line `(period, team, slot)`, and so
on) and keep their ids; derivation is only the fallback for genuinely new rows. Callers
no longer have to agree on a leagueKey for identity to be stable.

**Defence in depth:** `persistBlob` now refuses to delete from `leagues` or `seasons` at
all. No ordinary state write should ever remove one, and the blast radius when it does
is total.

**Regression guard:** `tests/bootstrap.test.js` bootstraps with one leagueKey, persists
with a deliberately different one, and asserts the league id, its secrets, live sessions
and the player pool all survive.

### A smaller one alongside it

`has_commissioner_code` was being cleared on every state write. `decompose` read only
`state.commissionerCode` (the plaintext), but a hydrated view carries just
`commissionerCodeSet` - because the code never reaches the browser. The flag now accepts
either shape, so it survives a round trip.

### Decisions taken

- **The commissioner code is set at bootstrap, not claimed in the UI.** The Artifact let
  the first person to type a code become commissioner, which was fine behind a private
  link and is a land-grab on a public URL. `scripts/bootstrap-league.mjs` requires
  `PIGSKIN_COMMISSIONER_CODE` (min 8 characters) so there is never an unclaimed slot.
- **Secrets come from the environment, never from CLI arguments** - arguments land in
  shell history and process listings.
- The bootstrap refuses to run against a database that already has a league, unless
  `--force`.

---

## Deploying: what only the hosted project could reveal

### Hosted default privileges silently undid the grant model

The first `db push` to a real Supabase project produced this:

```
GRANT ALL ON TABLE public.league_secrets TO anon;
GRANT ALL ON TABLE public.team_secrets   TO anon;
GRANT ALL ON TABLE public.sessions       TO anon;
```

`anon` is the role the **public, browser-side publishable key** authenticates as, and
those three tables exist precisely to be unreachable from a browser.

**Cause:** a hosted project ships with default privileges roughly equivalent to
`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated,
service_role`. Every table a migration creates is therefore *born* with `GRANT ALL` to
`anon`. The initial migration's `grant select ...` was **additive** and never took that
away. The local stack has no such defaults - which is why the local RLS suite passed and
why this was invisible until the first real push.

**Was anything exposed? No.** RLS was enabled on all 14 tables and those three have no
policy at all, so every row was denied. The data was safe throughout.

**What was lost was the second gate.** The stated model is "a grant denies it *and* a
policy denies it". It had degraded to "a policy denies it" - one `disable row level
security` during debugging away from publishing commissioner code hashes and live
session tokens.

**Fix:** `20260818020000_revoke_default_grants.sql`, written revoke-then-grant so it
produces an identical, correct end state on any project regardless of the defaults it
started with. It also alters default privileges so later tables do not inherit the
problem.

**Guard:** `npm run verify:grants` dumps the linked remote schema and asserts the live
posture - RLS on everywhere, zero browser-role grants on the secrets tables (now four,
with `auth_throttle`), SELECT-only on the ten readable ones, and
column-level-with-`submitted_at`-withheld on `schemes`. Structural tests cannot cover
this, because the environment that has the problem is not the one the tests run against.

**And the guard is now wired into the push itself.** `npm run db:push` runs
`supabase db push && verify:grants`, so the check is the default path rather than a
step to remember. A guard that depends on someone recalling it at the right moment is
most of a guard, and this one already failed that way once.

### A caught bug in the checker itself

The first version of `verify-grants.mjs` reported `schemes` as having no grants at all.
It did have them: `pg_dump` emits column-level grants one per column with the name
quoted (`GRANT SELECT("id") ON TABLE ...`), and the pattern omitted the quote character,
so it matched nothing. Worth recording because the failure mode of a checker with a
too-narrow pattern is a **false all-clear** - the same shape of mistake as the earlier
`grep` that reported the secrets tables as ungranted when they were not.

### Making misconfiguration loud instead of plausible

Three failure modes that were silent or unexplained, all found by walking the deployment
path rather than by testing:

1. **A production build with missing Supabase variables fell back to the in-memory demo
   league.** That deploys a site which looks entirely healthy - six teams, standings, a
   week in progress - but is a throwaway copy in each visitor's tab that saves nothing
   and resets on refresh. One typo in a hosting dashboard produced exactly that, with no
   error anywhere. Production now refuses to start and names the missing variable;
   development keeps the friendly fallback.
2. **The league was looked up by exact name**, so `VITE_LEAGUE_NAME` had to match what
   the bootstrap created, punctuation included, or the app hung on "Loading..." forever.
   The name is now an optional disambiguator: one league just works, and a real mismatch
   reports which names the database actually contains.
3. **A database with schema but no league** - the state immediately after `db push` -
   rendered the loading spinner indefinitely, which reads as a hang rather than a setup
   step nobody ran. It now explains itself and prints the bootstrap command.

The common thread: each one produced a *plausible* screen rather than an error, and the
person seeing it had no way to tell configuration from breakage.

### Codes could not be changed at all

Codes are stored as one-way hashes, so a mistyped commissioner code meant hand-editing
the database - a position nobody should be in mid-season. `npm run set-code` sets or
rotates it, and **deletes existing commissioner sessions** while doing so: a code change
usually means "someone should no longer have this", and a 30-day token surviving the
rotation would defeat the point. That closes one of the three gaps recorded in `AUTH.md`.

Two related fixes came out of using it for real:

- **Shell quoting leaked into the stored code.** A code passed as `'pigskinPoker'` with
  the quotes intact hashed the quotes, so nothing typed at the login screen could match.
  Both scripts now strip a matching surrounding quote pair, warn about non-ASCII
  characters (smart quotes are invisible in most terminals), and print the effective code
  between markers with a character count.
- **The script declared success without checking its own work.** It confirmed the write
  landed, not that the code would log anyone in. Those are different claims and only the
  second is useful. `set-code` now verifies the stored hash through the real verify path
  before reporting success - which would have caught the quoting problem at the point of
  failure instead of at the login screen.

Also: re-running `bootstrap` on an existing league correctly refused, but said nothing
about the commissioner code being left unchanged - so a second run with a new code
*looked* like it had worked. The refusal message now says so and points at `set-code`.

### What the deployment actually proved

Verified against the live site, not inferred:

- reads reaching Postgres, and Realtime pushing changes with no refresh;
- the publishable key - taken from the shipped bundle - can read the ten league-visible
  tables and **write to nothing**, with the three secrets tables returning `42501`;
- no secret key, server module, or hash material in the client bundle;
- login through the function: scrypt verification, session created, opaque token issued,
  stored only as a hash;
- **the identity fix holding under the exact operation that would have broken it** -
  adding a team left the league id, its secrets, live sessions and all 223 players intact.

### A pattern worth naming

Four separate times, a verification step reported "nothing found" when the data was fine:
a `grep` that missed quoted identifiers, a dump parser expecting `COPY` when pg_dump
emitted `INSERT`, a grant checker whose pattern omitted a quote character, and a shell
glob that silently ate part of a commit message.

Every one produced a **false all-clear** rather than an error. A checker that finds
nothing is making a claim about itself as much as about the data, and the habit that
caught these was refusing to report "clean" without first confirming the checker could
see anything at all.

---

## 2026-08-20: local development becomes the real stack, and codes are retired

Five changes, in the order they were made. The first two were the point; the last three
were what the first two unblocked.

### 1. `npm run dev` starts everything

It checks Docker, starts the Supabase stack, applies any migration the repo has and the
database does not, seeds the demo league and the development accounts, writes `.env.local`
from the running stack, and starts Vite. The old instructions were five manual steps
ending in copying four values into a file by hand - and none of them failed loudly when
skipped. You got a dev server pointed at nothing, or a green `npm test` that had silently
skipped the RLS and authorization suites.

### 2. The development accounts are real accounts

`scripts/seed-accounts.mjs` creates genuine Supabase Auth users with genuine
`league_members` rows, through the same admin API the tests use. Magic links are captured
by the local mail catcher and **printed to the dev console as they are sent**
(`npm run link` fetches the newest on demand), so signing in locally is one click without
going to look for the mail.

There is deliberately no dev-only sign-in bypass in the client. A bypass is how a login
path ends up unenforced in production.

**A bug this uncovered:** `tests/server.test.js` resets the demo league between tests by
piping `supabase/seed.sql` into psql, which deletes and rebuilds the league row -
cascading every `league_members` row away while the `auth.users` rows survive. The symptom
is an account that signs in perfectly and then lands on "You are not in a league yet".
`npm test` now restores the accounts when it finishes, rather than teaching the seed file
about accounts, which would make fixtures materialize in the middle of the security suite.

### 3. The in-memory adapter was deleted

It had no backend, so it could not authenticate anybody - meaning the fastest development
loop was the one that could not exercise accounts, memberships, invitations or league
scoping, i.e. everything added from Phase 3b onwards. It was also a second full
implementation of every operation, free to drift from the one that ships.

`tests/operations.test.js` went with it: it tested that second implementation. Before
deleting, its assertions were compared one by one against `tests/server.test.js`, which
exercises the real one. All but one were already covered there. The exception - that the
period version is qualified with the period's identity, so a client holding Week 2's `v1`
cannot match Week 3's fresh `v1` - was carried across with a comment saying where it came
from.

### 4. Join codes, `sessions` and the login throttle were dropped

`supabase/migrations/20260820000000_retire_join_codes.sql`. `verifySession` now accepts
exactly one credential: a Supabase access token, resolved against `league_members`.
`server/auth.js` no longer hashes, stores or compares a secret of our own; the scrypt
primitives moved to `server/hash.js`, whose only consumer is invite secrets.

`docs/AUTH.md` had described the hand-rolled `sessions` table as the piece most likely to
become a permanent security problem. The only thing keeping it alive was the in-memory
adapter needing something it could check without a backend - so step 3 is what made step 4
free.

Deleted with it: `scripts/bootstrap-league.mjs` and `scripts/set-commissioner-code.mjs`.
Bootstrap existed to close a land-grab - the Artifact let the first person to type a code
become commissioner - and with creation tied to an account there is no window to close.

**A vacuous test, found while doing this.** The RLS fixture for `invites` was written with
the wrong column names (`reference`/`secret_hash` rather than `code_ref`/`code_hash`). The
insert failed silently, so "anon cannot read invites" was passing with no invite in the
table. The fixture now throws if it fails to insert - the same lesson as the pattern named
above, in a new place.

### 5. The player pool became a table

`player_pool` is a global template, seeded by migration from `src/data/teamRows.js`
(`npm run pool:sql` generates the rows, so there is one source and no second copy to
drift). Creating a league copies it in a single `INSERT ... SELECT` through a
`SECURITY DEFINER` function, instead of shipping 223 rows of JSON per league from three
different code paths.

Per-league `players` rows stay, deliberately: a commissioner marking someone OUT is a
statement about *their* league, and sharing one row would leak it into everybody else's.
There is a test asserting exactly that.

### The hosted database was wiped, once, by hand

Applying the retire migration signs everybody out, and authorization becomes a
`league_members` row - which the deployed data had almost none of, because everyone was
still getting in by code. Two leagues, four accounts, one finalized week: all of it test
data, and the plan had always been to start the real league clean.

So it was deleted deliberately, in the SQL editor, before the push:

```sql
delete from public.leagues;   -- everything under a league cascades
delete from auth.users;       -- profiles and memberships cascade
```

Two statements really is all of it, because every public table hangs off `leagues` by a
chain of `on delete cascade`: seasons -> periods -> roster_slots / stat_lines / schemes /
period_results, teams -> the same four plus team_totals, and players, invites,
league_members and events directly. `auth.users` then takes `profiles` with it. The four
credential tables need no attention at all - the migration drops them.

`auth.users` is in the **auth** schema, which is why it does not appear in the dashboard's
table list while that is filtered to `public`.

**`player_pool` is the one table never to wipe.** It is the global template every new
league is stocked from, it has no foreign keys, and nothing cascades into it - so the
statements above cannot reach it whichever order they run in. `players` is the opposite:
per-league copies, which is what lets one commissioner mark someone OUT without touching
anybody else, and they go with their league.

**This is recorded here rather than in the migration or the runbook, on purpose.** It
was tried both of those ways first and both were wrong:

- *In the migration* - a first attempt had it delete leagues with no commissioner. A
  schema change that quietly empties a table is a landmine for whoever reads the
  migration list in a year and reasonably expects "retire join codes" to retire join
  codes.
- *In `DEPLOYMENT.md`* - as a numbered step it implied every deployment faces this
  choice. None will. Migrations run once per database, so every database after this one
  applies the retire migration while empty, and the code that could produce a
  code-only member no longer exists. The hazard is not just handled; it is unreachable.

A one-time act on one database is history, not procedure.

### What this costs

Docker is now required to run the app at all. That was a deliberate trade - it is what
both people working on this have - and it buys a single mode where "it works locally"
means it works against the same Postgres, the same RLS, the same auth and the same
privileged-write function that deploys.

---

## 2026-08-20: the sign-in loop

Reported by the league's owner the day after codes were retired: the first sign-in
worked; after signing out, no link ever worked again. Enter your email, get the email,
tap it, and land on a page asking for your email.

**Two bugs, in front of one dashboard setting.**

### The loop itself

A failed magic link comes back with its reason in the URL fragment -
`#error=access_denied&error_code=otp_expired&...` - and nobody read it. The Supabase
client has no use for it, so it drops it; the app dropped it too, and the failure had no
representation on screen at all. You are simply back at the sign-in box.

What made that a **loop** rather than an annoyance is that the obvious response makes it
worse: requesting another link **invalidates the one already in the inbox**. Confirmed
against a local GoTrue - ask twice, and the first token returns `otp_expired`. So anyone
who taps a stalled link, gets nothing, and asks again has cancelled the link they were
about to receive help from, and every subsequent attempt looks identical.

There are four ways to arrive holding a spent link, and no way to tell them apart from
the outside: already used, superseded, aged out, or opened by a mail scanner before the
human got there.

`src/storage/authCallback.js` now reads the fragment before the client consumes it and
says which. It reads at import time, not at store construction: the reading strips the
fragment from the address bar, and doing that during a React render meant StrictMode's
second render built a store from an already-cleaned URL and found nothing. The fix
worked in production and not in development, which is the wrong way round.

### Signing out walked you back in

`onLogout` called `setTab("home")` - and `home` is a TAB, so that builds `/l/<leagueId>`.
Signing out therefore navigated INTO the league just left, where being signed out means
the reads return nothing and the screen says the league is private. It also never
cleared `account`, so the landing page went on offering "Your Leagues" and a sign-out
button to someone who had just used it.

Both are now what they should be: clear the account, go to the front door.

### The setting behind them

The hosted project's **Site URL was still `http://localhost:3000`**, the Supabase
default, from the day magic links went live (2026-08-19). The redirect allow-list was
correct, which is exactly why nobody noticed - Site URL is consulted only when a
redirect is *rejected*,
so a healthy allow-list hides it completely, and the failure it produces is a member
being dropped on a dead address on somebody else's laptop.

`verify:redirects` now answers this without sending anything, by asking the auth server
to verify a token that was never valid and reading where it sends the rejection. That is
the same decision it makes for a real link. Running it against production is what turned
up the localhost fallback.

```bash
VITE_SUPABASE_URL=https://<ref>.supabase.co npm run verify:redirects -- https://your-site
```

The prefix is not optional, and the reason is the next section. **Site URL was fixed on
2026-08-21**, along with the domain move below.

---

## 2026-08-21: the domain move, and a third bug in the same family

The site moved from `pigskinpoker.netlify.app` to `pigskin.ballsohard.org` - a subdomain,
chosen so the root and `www` stay free for whatever else the domain is for. It is a
Netlify domain alias over a Cloudflare CNAME, DNS-only. The sending domain was already
`mail.ballsohard.org`, so the move made the URL and the from-address agree rather than
pulling them apart, which was luck rather than planning.

**Site URL was set first, deliberately, to the address that already worked.** Every
mistake available during a domain move produces exactly one symptom - the person lands on
the Site URL - so the first move is to make that a working front door. Pointing it at the
new domain before DNS resolved would have aimed the fallback at nothing, which is the
problem rather than the fix. It moved to the new domain last, after the certificate
existed and the allow-list had been proved.

Both domains stay in the redirect allow-list for a season. A magic link already sitting in
an inbox carries the old address inside it, and that address is checked at the auth server
before any browser redirect happens - so tidying the list early is the one action that
breaks somebody mid-flight.

The one thing no dashboard warns about: **everybody is signed out, once.** The session
lives in `localStorage`, which is per-origin. Unannounced, "the site moved and now it wants
your email again" is indistinguishable from a phishing message.

### The check was answering about the wrong stack

`verify:redirects` reads `.env.local`, which `npm run dev` writes from the LOCAL stack. Run
exactly as this repo's own docs gave it, with a production site, it probed `127.0.0.1` and
printed a report that read precisely like a production report: the local stack's `site_url`
reported as WRONG, a correct hosted allow-list reported as missing. Every line true, about
the wrong project.

This is worse than having no check. An unwritten check is merely absent; a confident one
about the wrong system is believed - and this one exists specifically to be believed about
a setting nothing else in the repo can see. It now refuses the combination rather than
answering it.

### Netlify does not redirect its own subdomain

Setting a primary domain does not retire the old address. A project stays "always
accessible at a netlify.app subdomain", and it answered 200, cache-busted. Two origins
serving the same app is not broken - but with per-origin sessions it turns a clean one-time
cutover into people being intermittently logged out depending on which URL they arrived by,
which is far harder to explain than the cutover would have been. One host-scoped rule in
`netlify.toml` closes it, and it must sit above the SPA fallback, whose `from = "/*"`
carries no hostname and matches every host.

### The sign-in screen flashed on the way into a league

Selecting a league showed the "give us your email" screen for a moment first.

Changing the league in the URL starts two independent round trips - the league read, and
re-asking `whoami` - and the read wins. That leaves a window with the league loaded and the
role still unknown, which the render gate read as a signed-out visitor.

The part worth keeping: **a flag existed for exactly this and could not do the job, because
it was only ever set true.** `accountChecked` meant "the answer is not known yet", and on
the second run of the effect - which is what changing league IS - it was already true
before the effect began. A guard that can only fire once is not a guard; it is a
description of the first page load.

A single-league stack resolves too fast to lose the race, so it was reproduced by inserting
a temporary delay before `whoami` and sampling which screen was rendered every 50ms. Before:
`LANDING -> LOGIN-SCREEN` at 471ms. After: `LANDING -> LOADING` at 94ms. Inducing a race you
cannot otherwise observe is cheaper than arguing about whether it exists.

The same change made two definite answers CLEAR a cached role - no account, and a server
answer placing you in a league with no role - because identity is one `localStorage` key
rather than one per league, so a commissioner of one league walked into another still
holding the panel. Never a hole, since the role has never come from the client and the
writes were already refused; the screen was lying about it. An error is not a definite
answer and leaves the cached value alone, so a blip does not sign anybody out.

### The pattern, again

Three bugs across two days, one shape: **not knowing looked exactly like being refused.**

- A magic link that failed had no representation on screen, so you got the sign-in box -
  which reads as "we do not know you."
- A redirect that was rejected was silently sent to the Site URL, so a link that worked
  looked like a link that was broken.
- An identity still being resolved was rendered as an identity that was absent.

In an authentication flow the absence of an answer and a negative answer are different
facts that produce the same screen unless somebody deliberately keeps them apart. All three
were found from the outside, by someone using the thing, because from the inside each one
looks like the state machine working.


---

## 2026-08-27: the blob write deletes what the browser cannot see

Found while working out why the commissioner's "N of M teams have submitted" count sat at
0 (fixed separately in `83bc6d4`). The count was one symptom; the same asymmetry has three
others, and one of them destroys data.

### The asymmetry

Reads and writes see different leagues, on purpose:

- the **browser** reads PostgREST with the publishable key, so RLS applies. After
  `20260818050000`, every table gates on `pp_can_read_league` - except `schemes`, which
  carries `resolved_at is not null` on top (OQ-9). It is the only table in the schema whose
  row policy is narrower than league membership, and the only one with a column-level
  grant.
- the **server** reads with the secret key, which bypasses RLS entirely.

Nothing reconciles the two at the boundary. PostgREST returns `[]` for a forbidden row
exactly as it does for a row that does not exist, so the narrowing is invisible to the
caller.

### What it costs

**1. `mutateLeague` deletes league history.** `src/storage/supabase.js` builds the blob
from a client-side `readView()`, `server/league.js` `persistBlob` diffs it against the
server's full rows, and deletes anything absent - *"Delete rows that no longer exist (e.g.
a removed team, a cleared scheme)."* The blob is a lossy projection of the database, so
"absent" and "deleted" are not the same fact:

- pending schemes are invisible to the client (RLS), so they are never in it;
- resolved schemes cannot round-trip at all - `hydrate.js` only ever emits *unresolved
  current-period* schemes, so the OQ-9 history dies too;
- historical `roster_slots` and `stat_lines` are not in it either. `decompose.js` says so
  in its own header: past periods are reconstructed from `weeklyResults` and get `periods`
  + `period_results` only. Written as a note about *importing* the artifact blob, where
  lossy is harmless. Wired to `mutate`, lossy becomes destructive.

Simulated against the demo league plus the rows a genuinely-played week leaves behind:

```
table            previous  in blob   DELETED
roster_slots          144       72        72
stat_lines             24       18         6
schemes                 2        0         2
```

Reachable from all ten `ops.mutate` call sites (`src/App.jsx`) at any phase:
`replaceLeague` is not in `PHASE_RULES` and never calls `guard()`. `mutateLeague` re-reads
rather than using the view on screen, so a preceding write does not save it.

**2. A manager's own pending scheme is invisible after a reload.**
`src/components/scheme.jsx` reads `state.schemes[team.id]`; `SchemeSummary` renders nothing
and `SchemeForm` resets to No Action, so the screen denies a submission that happened.

**3. The stale-write check on `submitScheme` is inert.** `hydrate.js` builds
`versions[vkey.scheme(t)]` only from unresolved schemes, so the browser never holds one,
and `guard` skips a key the client did not send (`server/operations.js`, `expect[key] ==
null) continue`). Every other operation has working optimistic concurrency; this one has
none.

**4. Backup export is lossy the same way.** `onDownloadBackup` serializes the client's
`state`, while `commissioner.jsx` tells the commissioner backups are his *primary* safety
net. **Closed 2026-09-07 by removing the feature** (OQ-7) rather than by fixing it: nothing
downstream needed it - Phase 5's history import never happened and is not going to - and
`npm run db:backup` already dumps everything this file could not. `src/storage/backup.js`,
the validator written for P9, went with it.

### Why nothing caught it

`replaceLeague` and `mutateLeague` have no test at all. Neither does the submitted-scheme
count. `tests/rls.test.js` has asserted the narrowing all along - *"still hides an
UNRESOLVED scheme even with the granted columns"* - but nothing asserts what the code above
it does with an empty answer.

### The pattern

The same shape as the sign-in family recorded above, moved one layer down: **an empty
answer and a forbidden one are the same value.** A missing scheme reads as no scheme; a row
the reader may not see reads as a row that was deleted. The write path then acts on that
reading with no way to tell the difference.

Worth noting the mirror image, recorded in OQ-9 the same day: write responses carry a
server-built view, so a manager who submits a scheme currently receives every rival's
pending scheme in the reply. Server views are too wide going down, and client views too
narrow coming back up. One boundary, two directions, both unguarded.

---

## Phase 4 stage 1 - the scoring split (2026-08-28)

**The first deliberate change to game behaviour since the port.** Everything above this
line preserved the artifact's rules; this one changes them, on the designer's decision.

### What changed

Yards and touchdowns were a single number each, converting at one rate for every
position. They are now three of each - passing, rushing, receiving - with six
commissioner-editable settings:

| | Yards | Touchdown |
|---|---|---|
| Passing | 1 pt per 25 | 4 |
| Rushing | 1 pt per 10 | 6 |
| Receiving | 1 pt per 10 | 6 |

Only those three count. Return yards, two-point conversions and fumble-recovery
touchdowns score nothing, and a starter who does not play scores zero rather than being
excluded. Coach scoring is untouched.

### Why

OQ-4c. Under one shared rate a 300-yard, 3-TD passing day was worth 45 points against a
120-yard, 1-TD receiver's 17, so the QB slot decided most weeks and was blocked or stolen
almost every time. The same day now scores 24 against 18. The designer's words: a
quarterback "would make the position dominant and protected or stolen almost every time."

This was never a written rule - the rules screen said "1 point per 10 yards" and stopped.
Manual entry meant the commissioner's fingers were the specification, which only became a
problem once a feed had to be told what to look up. See `docs/PHASE-4-PLAN.md`.

### How parity survived a rules change

`computeStarterPoints` has two branches. A stat line carrying any per-category value
scores the new way; one carrying only the artifact's combined `yards` / `tds` scores the
old way, at the old rates, which are kept in `scoringConfig` for exactly that purpose.

That is not caution for its own sake - it is forced by the data. A combined total does
not record how much of it was passing, so a row written before the split cannot be
converted, and any backfill would be inventing numbers.

The payoff is that **`tests/parity.test.js` still passes**, including both full simulated
seasons through the playoffs to a champion, because the simulation enters combined-shape
lines and therefore takes the frozen branch. The only recorded difference is the six new
`scoringConfig` keys, and the test asserts that everything outside them still matches the
artifact object-for-object. A hard cutover would have meant rewriting the safety net
around the change instead of keeping it.

`tests/scoring.test.js` (new, 20 tests) covers the per-category math.

### Two consequences worth knowing

**Each category floors on its own.** 15 rushing plus 15 receiving yards is 1 + 1, not 3 -
yards at different rates cannot be summed before dividing. Under the old single box the
same day would have been entered as 30 and scored 3. Documented on the rules screen.

**The stat entry screen shows two boxes, not six.** Each position leads with the pair it
needs (QB: passing, RB: rushing, WR/TE: receiving) and the rest open behind a "+ more"
toggle, which auto-expands when a line already has values in them. Entering a normal week
costs the same keystrokes it always did.

### Schema

`supabase/migrations/20260828000000_split_stat_categories.sql` adds six nullable columns
plus six `feed_*` mirrors to `stat_lines`. Forward-only; nothing is rewritten and the
legacy columns keep what they hold. No migration for `scoring_config` - the engine and
both screens fall back to the defaults for any key a stored config predates, so existing
leagues keep working untouched.

---

## Phase 4 stage 4 - the pool refresh (2026-08-28)

The other half of OQ-4b: the hand-typed pool is rebuilt from each NFL team's current
starters, so it tracks depth-chart moves and injuries instead of going stale.

### What it does

A commissioner-pressed button, **pre-deal only**, that reads the live depth charts and
makes the pool 1 QB, 2 RB, 2 WR, 1 TE and 1 head coach per team - 224 rows. Then it
reports what it changed, because the value is not that the pool refreshed, it is seeing
what moved before dealing.

The first run against the real feed corrected, among others: "Derek Henry" to Derrick
Henry, "Kalil Shakir" to Khalil Shakir, "Tet McMillan" to Tetairoa McMillan, "Jaxson
Smith-Njigba" to Jaxon, "Chubba Hubbard" to Chuba, and Arizona's head coach from Mike
LaFleur to Jonathan Gannon.

### Why pre-deal only

In pre-deal no rosters exist - finalize deletes them - so a refresh cannot move a player
who is on somebody's team. It is also the designer's rule: a player who stops being a
starter finishes his week and is simply absent from the next deal. Nothing is automatic
and nothing runs mid-week.

### The rule, and where it lives

**A refresh may correct its own work and nothing a person decided.** `players.source`
records where a row came from (`seed` / `feed` / `manual`) and `players.status_source`
records who last set its status. A player the commissioner added is never touched; a
status he set is never overwritten, and the feed's opinion is recorded in `feed_status`
beside it and shown as a disagreement.

The decision logic is `server/pool.js`, deliberately free of I/O so it is tested directly
(`tests/pool.test.js`, 26 tests). Retiring means status OUT, never deletion - a deleted
player would break the rosters, stat lines and results that reference him.

### Two bugs this turned up, both found in the running app

**Manual status changes were not recorded as manual.** Pool edits go through the blob
path (`replaceLeague` -> `decompose`), which wrote no provenance, so setting a player OUT
left `status_source` at `default` and the next refresh would have silently put him back -
defeating the entire rule above. `decompose.js` now marks a status that differs from the
stored row as `manual`, which is sound because that path is only ever driven by the
commissioner's own screens. `newPlayerSource` distinguishes the seed generator from a
person adding a player.

**`decompose` reset `external_ids` to `{}` on every blob write.** The app-state shape has
no field for provider ids, so an ordinary pool edit silently cleared them and the next
stats pull would have had nothing to match on. They are now carried forward from the row
already in the database.

Neither was reachable before this stage, and neither would have failed a test - both were
found by driving the real UI and reading the table afterwards.

### Not downloading 45MB

`depth_charts_<season>.csv` is the whole season's snapshots in one file, ~45MB, written
newest first with a `dt` column per snapshot. `readLatestSnapshot` reads until `dt`
changes and aborts the request - a few hundred KB, about 700ms, which is why the refresh
can live in an ordinary request handler with no scheduler and no new deploy surface. If
nflverse ever reorders the file it still returns the right answer, just reads further.

Head coaches come from `games.csv` (`home_coach` / `away_coach`), since depth charts do
not carry coaches. That is the same file the Coach slot's Win/Tie/Loss will come from.

### Schema

`supabase/migrations/20260828010000_pool_feed_sync.sql` adds `depth_rank`, `source`,
`status_source`, `feed_status` and `feed_updated_at` to `players`; the unique index on
`external_ids->>'gsis'` the initial schema anticipated, for both `players` and
`player_pool`; and `periods.nfl_week`, which a stats pull cannot fetch without. Existing
non-Active statuses are marked `manual` so the first refresh cannot overrule a decision
made before the column existed. Forward-only; no row deleted, no status changed.

### The refresh wrote one row at a time

Found on 2026-08-29, before the first live refresh rather than during it.

`planPoolRefresh` produces patches carrying an id and only the columns that change, and
`refreshPlayerPool` applied them in a `for` loop of `update().eq("id", id)` - one
PostgREST request per changed player. Locally a round trip is free, so a full 224-row
refresh looked instant and the shape never drew attention.

It is not free from a Netlify function against hosted Postgres. Measured against the
demo league, a refresh that claims 100 players and retires the rest issues **225
requests**, sequentially, on a 10-second default function timeout. The first real
refresh is the worst case, because the `external_ids` fix above means nearly every
matched row needs a write.

`poolWriteRows` (`server/pool.js`) now merges each patch onto the row it came from and
returns chunks of complete rows, which `refreshPlayerPool` upserts on `id` - 2 requests
instead of 224. Merging is what makes the upsert safe: a patch on its own would INSERT a
half-built player, so a patch whose row has vanished between the read and the write is
dropped rather than written. `version` is carried through untouched, exactly as the
per-row updates left it.

Nothing about the resulting rows could ever have revealed this, which is why the test
counts requests (`tests/server.test.js`) as well as checking the rows. Against the old
loop it fails with "expected 225 to be less than 10".

### The template was still the 2025 pool

Phase 4's refresh rewrites ONE LEAGUE's `players` rows. Nothing ever wrote back to
`player_pool`, the template `copy_player_pool_into` copies at league creation - so it
still held the names typed by hand for the artifact, and every league created after the
refresh shipped was born with "Derek Henry", "Kalil Shakir" and Arizona's coach from two
coaches ago. Correct within a minute of pressing Refresh, wrong until somebody did.

`supabase/migrations/20260829000000_pool_template_from_feed.sql` replaces it with a
snapshot of the live depth charts (2026-08-29T12:56:08Z): 224 rows - 32 coaches, 32 QB,
64 RB, 64 WR, 32 TE - carrying the `gsis` and `espn` ids the refresh and the coming stats
pull match on, which is how a league now starts with provider ids instead of needing them
backfilled.

Generated by `npm run pool:sql:feed`, which refuses rather than guesses in the two cases
that would otherwise fail a push halfway through: a position the depth chart cannot fill,
and two rows sharing a `gsis` (a traded player listed by both teams for a day), which
`player_pool_gsis_uniq` would reject.

**It does not touch any league that already exists.** Their `players` rows diverged on
purpose the moment they were created, and the only thing allowed to correct them is the
commissioner pressing Refresh. The template just moves the starting point from a year
stale to a few days stale.

The pool is 224 rows rather than 223, which moved the count in `tests/server.test.js`.
`tests/bootstrap.test.js` still says 223 and is still right: it builds its league from
`createDefaultState()`, which expands `teamRows.js`, rather than from the template.

Verified against the local stack rather than reasoned about: a league created after this
migration holds 224 players, 192 of them carrying `gsis` ids (the 32 coaches have none),
and refreshing it immediately against the live feed added nothing, retired nothing and
renamed nothing - it only stamped provenance on rows that were already correct.

### The feed became recordable

Two things were impossible to work on before this. Refreshing the pool against the live
depth charts retires whoever moved this morning, so no assertion about a refresh could
survive a day. And the stats half of Phase 4 could not be started at all:
`stats_player_week_2026.csv` returns 404 until games are played, so there was nothing to
pull, parse or score before the season it is meant to serve.

`server/feed/fixture/` is a committed recording - the newest depth-chart snapshot, one
season of `games.csv` cut to the columns the coach lookup reads, and one real week of
player stats filtered to players in the pool. `npm run feed:record` regenerates it.
`server/feed/fixture.js` serves it through the live module's own parsing, by handing
`fetchDepthChart` a `fetch` that answers from disk - so a fixture run exercises the real
code path with the network removed, not a second implementation.

**The stat lines are last season's week 1, relabelled to this season.** They are real
numbers from a real week; they are not a prediction and not that week in this season, and
`manifest.json` and the directory's README both say so at length. It is the only stat data
that exists while the pull is being built.

`server/feed/index.js` chooses between the two, and the choice is guarded twice:
`PIGSKIN_FEED=fixture` asks, and the database must ALSO be local. A fixture served in
production would freeze a league's pool at whatever was recorded and report success while
doing it - the failure would look like nothing at all - so the environment variable is
deliberately not sufficient on its own. `tests/feed.test.js` asserts the refusal with the
variable set and a hosted URL. `isLocalUrl` moved to `server/localUrl.js` because the
development scripts and this gate now guard the same mistake and must not drift.

Also landed with it: `parseWeeklyStats` in the live feed module (parsing only - stage 5
still has to decide how the file is fetched, which is a measurement to make rather than a
default to pick), and three provenance cases planted in the demo seed so the disagreement
screens have something to show on a fresh reset. They are derived against the recording
rather than hard-coded, so re-recording re-picks them: today they land on Jeremiyah Love
(OUT by hand, still starting per the feed), Jacoby Brisset (the artifact's misspelling,
marked as added by hand) and Derek Henry (already retired by the feed). `periods.nfl_week`
is seeded too, so a stats pull has a week to ask for - the real write path is stage 3.

---

## Phase 4 stage 3 - which NFL week a league week plays (2026-08-29)

The smallest stage in the plan and the one everything else was waiting on.
`periods.nfl_week` had existed since the M2 migration on 2026-08-28, and nothing but the
demo seed had ever written it, so an actual stats pull would have had no week to ask
nflverse for. `scripts/generate-seed.mjs` said so in a comment: *"nothing writes the
mapping yet (stage 3)"*.

**Why the column exists at all.** `periods.number` counts the weeks THIS LEAGUE has
played and nflverse publishes by NFL week. They coincide for a league that opened on
opening weekend and for nothing else - a league that started late, one playing through a
bye, next season. Deriving one from the other would be a guess that looks like a fact.

### The default counts forward from the mapping

`server/schedule.js` is the whole rule, and it is I/O-free for the same reason
`server/pool.js` is: the rule is the thing worth testing. A new period is mapped to one
week later than the furthest-along mapping the season already has. With nothing mapped
it falls back to the league's own week number - right for a league opening on opening
weekend, which is the reset league's case, and correctable when it is not.

Counting from the mapping rather than from `number` buys the property that matters:
**correct one week and every week after it follows.** Tell it league week 3 is NFL week 5
and week 4 becomes NFL week 6 by itself. That turns the control into a once-a-season
thing instead of a weekly chore, which is the difference between a mapping that stays
right and one that quietly rots.

A playoff round with nothing to count from stays **null**. "Playoff round 1" says nothing
about which Sunday it lands on, and a pull that refuses because the week is unmapped is a
question the commissioner can answer; a wrong number that looks right is not. Past week 23
it returns null for the same reason rather than clamping.

### It is kept off the blob path, and that is the design

The obvious way to make the mapping "correctable by the commissioner" is to put it in app
state and let it flow through `decompose`. That would have been the bug.

The artifact's state shape has no field for it, so the moment `nfl_week` appears in
decompose's period row it joins the upsert's `SET` list on every ordinary blob write -
deal, process schemes, finalize, every pool edit - and any path where the blob does not
carry it writes null straight over a correction. **That is exactly what happened to
`external_ids`** (see the 2026-08-28 notes above), on a column a stats pull cannot work
without.

So it is a server-owned column in the same family as `deal_seed` and `scheme_seed`:
written by direct update from `operations.js` in `afterPersist`, never derived from state.
Three places write it - `createLeague` for a blank league's week 1, and `mapNewPeriod`
after `finalizePeriod` and `startPlayoffs` create one - and `setNflWeek` is the
commissioner's correction. It reaches the UI through `_meta.nflWeek`, which is where
non-artifact facts live precisely so the state shape parity depends on stays untouched.

`tests/server.test.js` carries a test named for it - **"SURVIVES AN ORDINARY BLOB
WRITE"** - which runs finalize, deal and process-schemes and then reads the column back.
"decompose never writes it" is a claim about code; that is a check against a real
PostgREST.

### Checked rather than assumed: an omitted column is preserved

Worth recording because the first reading of this was wrong. **A PostgREST upsert that
omits a column does not null it** - the `ON CONFLICT DO UPDATE SET` list is built from the
payload's keys, so a column that is not in the payload is not in the SET list. Probed
against the running local stack with decompose's exact period column set, and `nfl_week`
came back untouched.

Which means the `external_ids` bug was never about omission. `decompose` wrote a literal
`external_ids: {}`, an explicit empty object, and PostgREST duly applied it. The lesson
generalises the other way round from how it first read: **omitting a column is safe;
writing a default for one you do not know about is not.**

### The fetch, measured

Stage 5's open engineering question, settled the same day. `stats_player_week_2025.csv`
is **8.66 MB**, served with no compression (the release blob store ignores
`Accept-Encoding: gzip`), supports byte ranges, downloads in 0.52-0.74 s, and is
**ordered by week ascending** - 19,423 rows across weeks 1 to 22. So the depth chart's
stream-and-abort trick applies verbatim, capped at the whole file for a late week, which
is under a second inside a 10 s function budget. No ranges, no cache, no new
infrastructure. `stats_player_week_2026.csv` is still a 404, so stage 5 is built entirely
against the recorded fixture - which is what it was recorded for.

`npm test`: **334 passed, 1 skipped, 20 files** with the local stack up.

<!-- stage 3's entry ends here; stage 5 follows. -->

---

## Phase 4 stage 5 - the stats pull (2026-08-29)

The Sunday-night payoff. A commissioner presses **Pull Stats** on the Live Stats screen
and every starter's boxes fill in from one NFL week of the nflverse feed.

**No migration.** The `feed_*` mirror columns went in with the scoring split the day
before precisely so this stage would not need one, and they did.

### The rule, and where it lives

`server/stats.js`, pure and free of I/O for the same reason `server/pool.js` is - and it
is the same rule, because it is the same promise:

> **A pull may write its own work and nothing a person typed.**

`stat_lines.source` says who last set a line. `'feed'` is the pull's own and it may
correct it; `'manual'` is the commissioner's and is never overwritten. The `feed_*`
mirrors are written **either way**, so "the feed says 91, you set 84" is available
whether or not anybody has typed over the numbers - which is what stage 6 renders beside
each box.

### Two identity spaces, deliberately

A skill player is matched on `gsis`, the id the depth charts and the stats file share,
and never on name: a wrong number that looks right is the worst outcome available here.
A head coach has no player id at all, so the Coach slot resolves **by team** - which also
means a team that changed coach mid-season still scores off the right game.

### An unplayed game is not a tie

`games.csv` carries the whole schedule from the day it is published with the score
columns empty, and `Number("")` is `0`. Read as a number, a blank would have given every
coach in the league a tie on Saturday morning. Absent from the results map means "no
result yet", and the pull reports it rather than writing it.

### A player the feed has nothing for is left blank, not zeroed

Scott's answer to OQ-4c is that a starter who does not play scores zero, and a blank
already scores zero - so writing an explicit `0` would claim the feed reported one. On a
Sunday afternoon with half the games still to kick off that is a different statement.
The report names those slots instead, and says which kind of nothing it was: a bye, a
game not finished, or a player with no provider id.

### Three things this turned up

**A batched upsert is not a faster loop.** PostgREST builds ONE insert statement whose
column list is the union of the keys across the batch - so the moment any row carried
`id`, every new row beside it was sent an explicit NULL and `default gen_random_uuid()`
never ran. It fails loudly (not-null violation) rather than corrupting anything, but only
once a pull has both new and existing lines in it, which is every pull after the first.
`statWriteRows` mints the ids. **Same shape as the bug `poolWriteRows` documents, and the
second time on this project** - which is why it is written down in both places.

**The demo league had no provider ids at all.** Its pool is the artifact's hand-typed one,
so every skill slot came back "no provider id" and the button looked broken locally.
`scripts/generate-seed.mjs` now attaches the recorded feed's ids by name, matching the
same pool the provenance scenarios are derived from. That is also what really happens:
`player_pool` was rebuilt from the feed with ids on it and `copy_player_pool_into` carries
them into a new league. A pull against a league whose pool has never been refreshed still
reports exactly that, and says to refresh it.

**A pre-split line cannot be compared field by field.** The demo league's week 2 lines are
the old combined shape, so comparing column by column reported six disagreements ("you
have passing yards blank, the feed says 295") about a line that was filled in perfectly
well. It is said once, on totals, and only when the totals actually differ. Only
historical rows and the seed reach this; nothing written since 2026-08-28 has the shape.

### The fixture grew

One recorded week was not enough - the demo league is dealt past week 1, so a pull asked
for a week the recording did not have and got an empty answer that looked like a fault.
`npm run feed:record` now takes `--stats-weeks` (default `1-4`) and also records
`results-week.csv`, a few weeks of finished games for the Coach slot. **Weeks outside the
recorded range still come back empty on purpose:** that is what the live feed does before
a game is played, so the "nothing for this week yet" path is reachable locally instead of
existing only in production.

### Refusals, each leaving the week exactly as it was

- **an unmapped period** - a pull needs a week of football to ask for, and guessing one
  would write another week's numbers into this one;
- **unlocked rosters** - the same rule `setStatLine` enforces (OQ-E): stats are keyed by
  slot, so a lineup change after a pull would move the numbers to a different player;
- **a feed that is down, late, or 404** - which before the season's first game is the
  ordinary state of affairs rather than a fault, and the message says so.

Nothing here finalizes anything. The week still ends when the commissioner says it does.

`npm test`: **365 passed, 1 skipped, 21 files** with the local stack up.

---

## Phase 4b - the week in progress got a screen (2026-09-04)

Issues #29 and #30, and the first change since the port that is about the shape of the app
rather than the shape of the data. **No engine behaviour changed. `parity.test.js` is
untouched and was never expected to move.**

### The problem, stated once

Between the deal and the finalize - six days out of seven - nothing in the app answered
"how is the league doing". League Home showed the last FINALIZED week's standings. My Team
showed your lineup with no points on it, not even your own. Weekly Results said "No weeks
finalized yet". The one running scoreboard that existed was `LiveScoresBar`, filed as the
third sub-tab of **Rosters**, below the commissioner's stat-entry wall - so a manager who
found it scrolled past the answer into a screen full of inputs they could not use.

The working answer was: open All Rosters, scroll through six cards of twelve players, and
add up thirty-six numbers in your head, on a phone.

### What was built

- **`results` is now the Scoreboard**, and the tab a bare `/l/<id>` opens. It carries the
  week in progress at the top - your team, your score, your rank, your top scorer, your six
  starters with points, then the league table with your row marked - and every finished
  week underneath it, unchanged.
- **Team totals exist on screen.** On the roster card, on your own team's header, and on
  each team's heading in the commissioner's stat entry. The number was one function call
  away from every one of those screens and appeared on none of them.
- **Rosters became a browse.** One line per team, name and total, expanding on a tap; yours
  first and open already.
- **The commissioner's stat entry moved to the Commissioner tab**, where it opens by
  default while a week is live. Lock Rosters, Pull Stats and Finalize Week went with it -
  one tap in rather than two.
- **The nav wraps on phones.** Short labels were not enough: five manager pills want 410px
  of a 347px row at 375px, and the commissioner has six. It scrolled with a zero-height
  scrollbar, so the sixth was clipped mid-word with nothing saying it could be scrolled -
  "Weekly Results" read as "Weekly R".

### The engine change that is not a behaviour change

`finalizeCurrentPeriod`'s first half - build a score row per team - is now
`periodScoreRows`, and `projectCurrentPeriod` is the read-only view over it. Both live in
`src/engine/standings.js`; finalize still calls the first.

**This is the whole point of the change.** A dashboard that added the scores up its own way
would be a second implementation of the most important arithmetic in the game, and the
disagreement would surface at the moment the week became permanent. `tests/live.test.js`
asserts the agreement directly: same state, project it and finalize it, demand identical
scores, ranks and standings points.

`teamRunningScore` and `LiveScoresBar` were deleted from `stats.jsx`; the sum is
`teamPeriodScore` in the engine, which is also what let `roster.jsx` show a total without
importing from `stats.jsx` - `stats.jsx` already imports `RosterSlotRow` the other way, so
that would have been a cycle.

### The bug found on the way: team order was not stable

The teams query carried no `ORDER BY` (`src/storage/supabase.js`), and `hydrateLeague` does
not sort `teamRows`, so team order was whatever PostgREST returned and was not promised to
be the same between two reads. Two screenshots on issue #29 showed different teams first.

Visible half: the roster list shuffled under people. **The other half is that `state.teams`
order is load-bearing in the engine.** `rankTeamsWithTiebreak` leaves teams it cannot
separate in *input* order - that is OQ-A - so an unstable read made the beneficiary of such
a tie unstable too. OQ-A documents the winner as "whichever team joined first"; that was an
intent, not a guarantee. The query now orders by `created_at`, then `id`.

**OQ-A itself is untouched.** The `i < 5` loop is unchanged and the skipped test is still
skipped. Ordering the read only makes the documented behaviour deterministic instead of
database-dependent - and the live scoreboard, which ranks through the same function, now
puts that behaviour on a screen people read mid-week. See the 2026-09-04 addendum in
`docs/OPEN-QUESTIONS.md`.

### For the designer

Three of the calls above are Scott's to send back, and each is one line to reverse. They
are written up as **OQ-G** in `docs/OPEN-QUESTIONS.md`: what a bare league link opens,
whether the projected Std Pts column should be there at all, and whether Rosters should
start collapsed.

`npm test`: **390 passed, 1 skipped, 23 files** with the local stack up. (Recorded as 379
and 22 while this was being written, which was true of an earlier commit on the branch
and not of what merged - `tests/live.test.js` and `tests/guidance.test.js` were still
landing. Corrected 2026-09-05 against the merge commit itself.)

---

## Lineup lock timing becomes a league option (2026-09-05)

**What was asked for:** a league can play either "change your lineup up until each
player's game" or "everything locks Thursday", chosen per league, with each league
behaving accordingly.

**Why it is not a rules change for anybody.** The first of those is what the rules screen
has always described - legacy line 1786, *"right up until that player's game begins"* -
and it is the default, so no existing league's rules moved. What changed for a `gametime`
league is only WHO enforces it: the clock now does, instead of the commissioner pressing
Lock on twelve players through a Sunday afternoon. His manual lock is untouched and still
outranks everything, because a late scratch is a fact about a player, not about a
kickoff. The choice itself is recorded as **OQ-11** in `docs/OPEN-QUESTIONS.md`.

**The two policies** (`src/engine/lineupLock.js`):

| | Locks | Feels like |
|---|---|---|
| `gametime` (default) | each player at his own team's kickoff | keep tinkering all Sunday with whoever has not played |
| `weekly` | every lineup at the week's FIRST kickoff | Thursday night is the deadline |

`weekly` deliberately says "the week's first kickoff" rather than "Thursday": the 2026
season opens on a **Wednesday**, and a rule that hardcoded the weekday would have been
wrong in week 1 of the season it shipped in.

**Where the clock comes from.** `games.csv` - already the source of the head coaches and
the Coach slot's results - carries `gameday` and `gametime` for every game from the day
the schedule is published. `kickoffsFromGames` reads one week of it into
`periods.kickoffs`, keyed by the full team names the pool uses so a lock can be decided
from a player row alone.

**Those times are Eastern wall clock with no offset written down**, and the offset is not
constant: the same "13:00" is 17:00Z in September and 18:00Z in December. `kickoffIso`
asks `Intl` what America/New_York was doing at that instant rather than hardcoding -4 or
-5. Read as UTC it would have locked every league four hours early; with a fixed -5,
every September game an hour late. `tests/lineupLock.test.js` pins all three cases.

**Server-owned, like `nfl_week`.** `periods.kickoffs` is written by direct update and
kept out of `decompose.js`, so an ordinary blob write cannot put null over a week's
times - the same rule, and the same regression test, as the `external_ids` and `nfl_week`
cases above. Read when a week is dealt, re-readable on demand because flex scheduling
moves Sunday games as late as twelve days out.

**Enforced on the server, not only on screen.** `swapLineupSlot` refuses a swap whose
starter OR bench player is locked - the bench half matters as much, since promoting a
receiver whose game has finished is exactly the move the lock exists to prevent. The
browser reaches the same verdict from the same times, so a row greys out at kickoff
without a round trip, and `src/hooks/useNow.js` ticks so it happens without a reload.

**A player with no kickoff never locks on the clock.** A bye, a team the schedule did not
name, a week whose times were never read: the honest answer is "no game time known", and
locking on a guess takes a team off a manager for a game nobody is playing.

**The recorded fixture grew three columns.** `games.csv` in `server/feed/fixture/` now
carries `gameday`, `weekday` and `gametime`, taken from the same live file the rest of it
came from, so the lock can be exercised locally. `scripts/test.mjs` also asks for the
fixture feed, because dealing a week now reads the schedule and a unit test must not
download nflverse's games file to do it.

`npm test`: **426 passed, 1 skipped, 24 files** with the local stack up - 390 as of the
section above, plus 21 engine and feed tests, a second lock-copy case, and 14
database-backed ones. All of it green, including the 14, which is worth saying because
the change was authored on a machine with no Docker: they were written blind and did not
run until the migration was applied. **What caught that was a real failure**, not a
review - 10 of them failed on the first run against a local database that had not been
told about the migration yet. See the note below.

### `db:push` is the hosted database, `npm run dev` is yours

Two databases, one migration, and the gap between them cost a confusing test run. `npm
run db:push` applies migrations to the HOSTED project; it does nothing to the local
Supabase stack. A stack that was already running when you pulled a migration is a stack
that has never seen it, and PostgREST answers "column does not exist" to every query
touching the new columns - which arrives as ten failing assertions rather than one
obvious error.

`npm run dev` applies any migration the local database is missing, and `npm run db:reset`
rebuilds it from scratch. Either fixes it. **After pulling a branch that adds a
migration, run one of them before trusting `npm test`** - the same way `docs/DEPLOYMENT.md`
says to reset and test locally BEFORE pushing to the hosted project.

---

## The stats pull runs on a schedule (2026-09-05)

Stage 7 of `docs/PHASE-4-PLAN.md`, and the last piece of the live-stats feed except the
disagreement view.

**What was asked for:** the numbers should simply be there, without the commissioner
pressing a button.

**The premise turned out to be half wrong, which made this much smaller.** The working
assumption - written into `docs/LIVE-DATA.md` and repeated since - was that nflverse is a
Sunday-night feed. It publishes after games FINISH, which is true, but that happens about
six times in a game week rather than once: nightly, plus post-TNF, post-early-window,
post-late-window, post-SNF and post-MNF. And `fetchWeeklyStats` has always read the live
file at request time with no cache, so every one of those points was already reachable by
whoever pressed the button. **Nothing about the data half needed building.** The corrected
cadence is now recorded in `LIVE-DATA.md` section 5, with the caveat that it is nflverse's
documented intent rather than a contract and wants observing over a live week.

**The pull was already safe to repeat**, which is the other reason this was cheap. A
`feed` line may be corrected by a later pull and a `manual` line never is; a player the
feed has nothing for is left blank rather than zeroed; a coach whose game has not finished
gets no result. Those were written for "a Sunday afternoon with half the games still to
kick off" - which is exactly what a scheduled pull sees. Nothing in `server/stats.js`
changed.

**No new credential, and that is the main design decision.** The obvious shape is a
scheduled function POSTing to `/api` with a shared secret. That would have added a secret
to store and rotate, and an unauthenticated route that writes to every league - guarding
an operation we already have. It is unnecessary: a Netlify scheduled function runs inside
our own deployment and reads the same `SUPABASE_SECRET_KEY`, so
`netlify/functions/pull-stats-scheduled.mjs` is a peer of `api.mjs` and calls
`server/operations.js` directly. `verifySession` is untouched. `scheduledStatsPull` is
deliberately absent from the `ROUTES` table, with a comment there saying why.

**One implementation.** `runStatsPull` was split out of `pullStats` so the job and the
button write identically; only the authorization and how a refusal is reported differ.

**Opt-in per league**, `leagues.auto_pull_stats`, default false (M5,
`20260905010000_auto_pull_stats.sql`). Deploying a job must not start writing into leagues
that never asked. On `leagues` rather than `seasons` because it is operational, not a rule.

**Every guard is a skip.** Not opted in, no current week, wrong phase, unlocked rosters,
unmapped week: each is a normal Tuesday, so a run that skipped everything reports success.
Collapsing that into failure is how a job cries wolf weekly until nobody reads it. The
guards run before the fetch, so an ineligible league costs no outbound request.

**Every three hours**, not six crons chasing nflverse's timetable (Netlify allows one
schedule per function, and their times are not a contract) and not hourly (168 downloads
of an 8.6 MB file per week from a free community source, to save an hour of staleness on
numbers read in the morning).

**Found while building it: the two locks do not meet.** A league playing the `weekly`
lineup lock freezes every lineup automatically at Thursday's kickoff - and the scheduled
pull then still does nothing, because `periods.roster_locked` is a separate, manual
toggle and a pull refuses without it. Deliberately NOT resolved here: letting a clock open
the stats window is a change to the commissioner-driven weekly flow, which is Scott's.
Recorded as **OQ-12**; the scheduler shipped respecting `roster_locked` as it stands.

`npm test`: **313 passed, 149 skipped, 26 files** with no local stack, after merging
main (the lineup lock, the Scoreboard tab and the Help copy). With the stack up that
should read **461 passed, 1 skipped**. The 6 new
database-backed tests in `tests/server.test.js` are in the skipped set and **have not been
run** - they want a green run before this is trusted against a live league. The 12 in
`tests/autoPull.test.js` run anywhere and pass.

---

## The head coaches become one list, kept by the game's admins (2026-09-07)

> **A gap in this file, stated rather than papered over.** There is no entry for
> 2026-09-06 - the `players.retired` column and the retired-players-out-of-sight work that
> merged as #39. That change is documented in OQ-4d part two and in its own migration; it
> never got a note here, and this entry does not try to write it after the fact.

Issue #40. Scott, three days after OQ-4d: the coaches are still wrong. They were, and the
reason is that OQ-4d answered who OWNS a head coach and stopped there. Nothing ever
corrected the ones already written.

### The state it was actually in

`player_pool` - the template `copy_player_pool_into` copies into every new league - was
rebuilt on 2026-08-29 by `pool:sql:feed`, which read its coach column out of the same
`games.csv` OQ-4d then declared untrustworthy. So the applied migration still held Jesse
Minter at Baltimore, Todd Monken at Cleveland, John Harbaugh at the **Giants** and "Klint
Kubliak", and every league created since was born holding them. `server/pool.js` filters
Coach out before it matches anything, which is the answered rule working correctly and
also why nothing would ever fix it. The only correction path was the commissioner's Edit
button: seven edits, per league, per commissioner.

### The two answers, and why the order matters

**The Coach card is the team.** It scores its NFL team's Win, Tie or Loss, matched on
`nfl_team`, and no rule reads a coach's name - `feedValuesFor` matches the Coach slot by
team, `computeStarterPoints` reads only `result`. This was already true and was not
asserted anywhere. It is now: `tests/coaches.test.js` covers the pure side, and
`tests/server.test.js` renames a coach against real Postgres and asserts every stat line,
period result and team total is byte-identical afterwards.

**The 32 names are one list.** Which needed the first role in this schema above a league:
`site_admins`, keyed on email rather than `auth.users(id)` so it is seedable in a
forward-only migration before either person has signed in - see `docs/AUTH.md`. RLS on with
no policy, nothing granted to a browser role, added to `SECRETS` in `verify-grants`.
`adminWhoami` answers for the caller alone; the table never reaches a browser.

`/admin` lists the 32 teams. `setCoach` writes the template AND renames that team's live
coach row in **every league already playing** - the one place this app crosses that
boundary, and the first answer is the entire justification for it. It refuses to add or
delete a coach, to touch a retired row, or to choose between two live coach rows for one
team; each is reported instead.

### The bug found on the way, and it was the dangerous one

`scripts/generate-pool-migration.mjs --from-feed` passed a `coaches` argument that
`buildPool` stopped accepting on 09-04, and never passed `rosterStatus`. Both were ignored
silently. A regeneration would have emitted a **192-row template with zero Coach rows** and
every status hardcoded `'Active'`, under a header claiming "224 - 32 Coach ...", and exited
0 - destroying the hand-maintained list this change exists to create, while reporting
success.

Fixed by making the generated SQL delete `where position <> 'Coach'` and carry no coach
row at all, numbering the skill rows `s1..s192` so nothing collides with the coaches'
existing `p1`, `p8`, `p15` ids. It reads roster status now, and refuses outright if
`buildPool` ever returns a coach. `tests/pool.test.js` checks both properties from the
source, since the script needs the network and cannot run in a suite.

### Verification

`npm test`: **520 passed, 27 files, no skips** - the 160 stack-dependent tests ran. The
migration was applied to the hosted database on 2026-09-07 and `verify:grants` reported 32
checks passed, including `RLS enabled on site_admins` and `no browser-role grants on
site_admins` - the hosted `GRANT ALL` default confirmed undone on the new table.

Recorded as **OQ-4e**.

---

## The roster row became a playing card (2026-09-07)

Issue #33 and a marked-up screenshot from Scott the same day. Presentation only: nothing
in `src/engine/` decides anything differently, and **`parity.test.js` is untouched and was
never expected to move.**

### What the row was

One line of facts strung together with pipe characters - `QB - Detroit Lions | 400 pass
yds, 9 rush yds, 2 TD` - to the right of a small grey `QB` label and a coloured suit
badge. Three things said the position (label, badge, meta line), and the stat line, which
is the part that changes every few hours during a week, trailed off the end of the
sentence at 11px in the faintest colour on the page.

### What it is now

- **The label and the badge are one miniature playing card** (`PositionCard` in
  `atoms.jsx`): the slot as the rank, the player's own position as the pip and the ink, on
  an ivory face. The suits keep the colours the badges had, so nothing about the theme
  moved - the row just stopped saying the same word twice next to itself.
- **The position appears once.** It leads the meta line only where the slot is not already
  saying it: FLEX and the bench, where "RB" beside "BN" is information rather than an echo.
- **The player's own kickoff, day and time**, read from `periods.kickoffs` through the new
  `playerKickoff` and rendered by `formatKickoffDay`. Two consequences worth stating: it is
  the same map the lineup lock reads, so a card cannot name a time the lock disagrees with;
  and a bye week, a team the schedule did not name, or a week whose times were never read
  produces no text at all rather than a guess. The date is on it, not just the weekday,
  because a roster can be read weeks later and a bare "Sun" names no particular Sunday.
- **Status and LOCKED are pills on the name line**, and the stat line has a line of its own.
- **Points stay hard right**, in a column that lines up down the card.

### One thing was deleted

`SlotLockHint` - "Locks Sun 1:00 PM (Detroit Lions)" under every row of a `gametime`
league. The row now carries that time itself; under `gametime` the kickoff IS when the slot
closes, and `LineupLockNote` above the lineup already says so once. It was three sayings of
one fact on a 375px screen.

### Five callers, one component

`MyTeamTab`, `lineup.jsx`, `rosterTabs.jsx`, `scoreboard.jsx` and the commissioner's
`stats.jsx` all render `RosterSlotRow`, and the issue's caution was that a row which reads
well on My Team still has to work above a row of number inputs. It does, and the
commissioner's own variant (which builds its header by hand, because the inputs sit inside
the row) shares the second line through `slotMetaLine` rather than describing the same
player differently. No variant was needed.

### What was measured

Rendered at 375x812 and screenshotted, because the whole change is visual: no horizontal
overflow, no rank text overhanging its card (`COACH` is the long one and set the type
size), names ellipsing rather than pushing the points off the row. A starter row is 70px
where it was about 44, and a bench row 64 - denser in facts per row, taller in pixels,
which is the trade issue #33 asked for and **OQ-J** puts back to Scott along with whether
the bench should have been included at all.

`npm test`: **360 passed, 160 skipped, 27 files** with no local stack - Docker was not
available in the session this was built in, so `rls`, `server` and `bootstrap` did not run.
The change touches no storage, no schema and no authorization; the 5 new engine tests for
`playerKickoff` and `formatKickoffDay` run anywhere and pass.

---

## The weekly cycle runs on a clock (2026-09-07)

Issue #52, answered as **OQ-14**. Scott asked for the league he described: "Rosters are
dealt automatically Tuesday morning. Schemes are processed Thursday morning at like 3am
(just how waivers would process in real fantasy football) ... Tuesday morning rosters are
dealt automatically for the next week. Standings are updated."

**Recorded as a decision before it was built**, because `CLAUDE.md` says "do not automate
away the commissioner's control". That line defers to Scott, so his asking IS the answer -
but the two things it costs the league belong written down beside it, and OQ-14 is where
they are.

**Two switches, both default off**, and the split is the point. `auto_process_schemes`
makes 3am Thursday a real deadline; `auto_advance_week` finalizes the week and deals the
next one on Tuesday morning. Finalize is the one step with no undo, so a commissioner can
take the Thursday deadline and keep the finalize in his own hands - which is probably the
sensible middle setting. Finalize and deal are ONE switch because they are one act:
`finalizeCurrentPeriod` creates the period the deal acts on.

**The readiness guard asks whether the FOOTBALL is over, not whether the stat boxes are
full**, and that distinction is the whole safety argument. `finalizePeriod` is legal from
`schemes-processed` and will happily commit a week of zeros. The obvious guard - "the pull
reported nothing missing" - is wrong, because a missing line is also what a healthy
starter who was inactive looks like, and OQ-4c says he scores 0. So every team with a
kickoff in the mapped NFL week must have a result in the schedule. A postponed game has a
kickoff and no result, so the job waits and retries an hour later - precisely the case an
unattended finalize would damage most. An empty `kickoffs` map is NOT vacuously complete;
that is a skip.

**Hourly, not twice a week, and it is a timezone decision rather than a freshness one.**
Cron is UTC and both deadlines are local: 3am Eastern is 07:00Z under EDT and 08:00Z under
EST, and **the 2026 season crosses the change on 1 November**. A single UTC schedule would
fire an hour wrong for half the season - 2am or 4am relative to the deadline the league
was told about. So `run-cycle-scheduled.mjs` runs every hour and each league answers for
its own `leagues.tz`. The guards are pure comparisons on two rows and run before anything
is fetched, so an ordinary hour costs one small query.

**Hourly also makes a missed tick harmless**, which is why the guard is `dealt_at <
lastLocalDeadline(...)` rather than "is it 3am right now". An hour lost to a deploy is
picked up on the next one; it cannot fire twice because acting moves the phase; and a week
dealt LATE - on a Friday - correctly waits for the following Thursday instead of
processing itself thirty seconds later.

**The bug that would have shipped in the timezone maths**, found by writing the test
first: stepping back N days by subtracting `N * 24h` is wrong across a DST transition. 1
November 2026 is a 25-hour local day, so 24 hours back from late on that Sunday lands at
00:30 ON THE 1ST rather than on the 31st, moving the deadline by a whole day. `server/tz.js`
does the arithmetic on a date-only UTC value instead, where there are no transitions. The
same file also fixes a latent trap in the old code: `hour12: false` lets some ICU builds
format midnight as "24" belonging to the previous day, so it pins `hourCycle: "h23"`.

**One implementation, three times over.** `runLifecycle` was split out of
`commissionerLifecycle`, and `applyDeal` / `applyProcessSchemes` / `applyFinalize` out of
their operations, so the clock runs the same code the buttons run - authorization and how
a refusal is reported are the only differences. `runPoolRefresh` was split out of
`refreshPlayerPool` for the same reason, so an automatic deal refreshes the pool exactly
as "Refresh Pool & Deal Rosters" does. The precedent is `runStatsPull` from stage 7.

**No new credential**, following `pull-stats-scheduled.mjs` exactly: a peer of `api.mjs`,
not a client of it, reading the same secret from the same environment. No scheduler token,
no new route, `verifySession` untouched.

**Found while building it: finalize and deal had to become two steps.** The first version
was "finalize, then deal the period that created" - which skips a league forever whenever
the commissioner finalizes himself on Monday night, because the week is then already in
`pre-deal` with nothing to finalize. The deal is now its own step with its own window:
open when the last week ended before the most recent Tuesday deadline, or when it is
currently Tuesday morning. That also gets "do not deal at 11pm on Monday" right, which was
the actual request.

**Three things the clock deliberately will not do.** Deal a season's first week (no
finished week behind it; week 1 waits for teams and invites). Deal past week 18 - nothing
in the engine knows how long a regular season is, so it would otherwise deal week 19, 20
and 21 into January; it finalizes 18, writes one note in the activity log, and stops.
Start the playoffs, which takes a bracket size.

**Issue #45 landed first, because the readiness guard depends on it.** `nextNflWeek` now
takes the season's week-start times and defaults a new period to the NFL week about to be
played, rather than to the league's own week number. A league created in October used to
map its week 1 to NFL week 1 - fetching September's stats and, worse, locking rosters
against September's kickoffs. An existing mapping still wins, so a commissioner's
correction carries forward exactly as before, and a schedule that cannot be read falls
back to the old behaviour. `server/schedule.js` stays I/O-free: the rows are passed in.

**What is NOT built, and it is the honest gap: nobody is told anything.** A manager finds
out his roster was dealt, or that schemes close in twelve hours, by opening the app. That
works today because a human deals and then posts in the group chat - which is exactly what
the clock removes. **OQ-6 is the real prerequisite** for leaning on the second switch.
What this pass does instead is make the clock visible: `src/engine/weeklyClock.js` holds
the deadlines so the browser can NAME them, every screen that describes the week branches
on the league's own switches, Help gained a "What happens on its own" card, and everything
the clock does is written into the activity log under a new `auto` event type with its own
icon.

**Where the deadlines live, and why it is `src/engine/`.** The server decides whether a
deadline has passed; the browser has to tell people it exists. `server/` may import from
`src/` and not the reverse (`tests/bundle.test.js` enforces it), so the constants sit on
the side both can reach - the same arrangement `lineupLock.js` has.

`npm test`: **623 passed, 28 files** with the local stack up, from a baseline of 524 in 27.
The 18 new database-backed tests in `tests/server.test.js` DID run. `tests/autoCycle.test.js`
(52) and the #45 additions to `tests/schedule.test.js` run anywhere. `tests/parity.test.js`
is untouched and green - **no engine behaviour changed**; the clock presses existing
buttons.


---

## 2026-09-07 - decimals in scoring, and the playoffs on a calendar

Two rules changes in one pass, both Scott's, both recorded in `docs/OPEN-QUESTIONS.md` as
OQ-15 and OQ-16. They are the third and fourth deliberate changes to the game since it left
the Artifact, after the scoring split (OQ-4c) and the sixth tiebreaker (OQ-A).

### Scoring carries decimals (OQ-15)

`computeStarterPoints` no longer floors on the split path. Each category still converts at
its own rate, the fractions are summed, and the player's total is rounded to one decimal -
then the team's total is rounded again, because twelve exact tenths still add up to
40.99999999999999 in binary floating point.

**The bug this closes was worse than the one reported.** Scott noticed that 55 and 58 yards
both scored 5. What he had not spotted is that the 2026-08-28 split made each category floor
*separately*, so the same yards were discarded twice over: at 1 point per 10, a player with
5 rushing and 5 receiving scored **zero**. Under decimals he scores 1, which is what Scott
expected all along.

**Finished weeks do not move, and that is structural rather than careful.** Decimals were
added to the SPLIT path only. The legacy branch - every line recorded before 2026-08-28,
and the one `tests/parity.test.js` replays - still floors exactly as the artifact does. A
full simulated season through the playoffs still comes out identical to the artifact's,
number for number, and that assertion is now doing double duty as the proof that no
finalized week changed.

The visible consequence in a live league is a seam: whole-number weeks followed by decimal
ones. That was the choice, not an accident.

### The playoffs start themselves (OQ-16)

The Start Playoffs button is gone, along with its server route and the whole storage path
behind it. A league instead sets `seasons.playoff_start_nfl_week`, and
`finalizeCurrentPeriod` seeds the bracket when the next NFL week reaches it.

**Why it had to happen at finalize and not in the scheduler.** The bug Scott found is
specific to the automatic weekly cycle that shipped the day before (OQ-14): week 15 ends,
6am Tuesday deals week 16 rosters to every team, and by the time anyone presses Start
Playoffs the teams who missed the cut are already holding lineups. The obvious fix - teach
`server/autoCycle.js` to start the bracket - would have solved it only for leagues with the
clock switched on, and left every manual league unable to reach the playoffs at all once the
button was gone. Finalize is the one place both hands pass through.

**Three things moved to make it fit.**

- `seedPlayoffBracket` was lifted out of `src/engine/playoffs.js` into
  `src/engine/standings.js`. It had to: finalize lives in standings.js, playoffs.js already
  imports standings.js, and importing it back would have made a cycle out of two files with
  a perfectly clear order. `startPlayoffs` survives in playoffs.js as a thin clone-and-call
  wrapper, and is now purely a test seam - `tests/parity.test.js` replays the artifact's own
  `startPlayoffs` through it, which is the safety net the whole port rests on.
- `playoffConfig` gained `startNflWeek`, so the state shape diverges from the artifact's
  again. `tests/parity.test.js` records it the same way it records the six split-scoring
  keys: stripped before comparison, with everything else still required to match exactly.
- The engine reads the NFL week from `state._meta.nflWeek`, the same server-owned channel
  the lineup lock reads kickoff times through. It is not in the artifact's state shape and
  `decompose.js` does not carry it.

**The trap this introduces, written down because it is real.** There is no manual start any
more, so a league that never sets a week plays regular weeks until the schedule runs out and
never crowns a champion. Every league that existed before this migration has a null week.
It is guarded in three places rather than left to memory: the setup checklist carries it as
a step that will not tick, the Playoffs panel says so in as many words, and the scheduler's
end-of-season log line now names it instead of pointing at a button that no longer exists.

### The column that was missed (2026-09-08)

`period_results.raw_score` was still an `integer`. Finalizing a week died on
`invalid input syntax for type integer: "26.2"`, and because `persistBlob` has no
transaction, `periods` had already committed - the league advanced three weeks with no
results behind them. Fixed by `20260908010000_raw_score_decimal.sql`, which widens the
column to `numeric(8,1)`; the scale is the rule, matching `roundPoints`.

**Why the tests did not catch it.** The engine tests that cover decimal scoring never
touch a database, and the server suite finalized weeks with stat lines that happened to
land on whole numbers. `tests/server.test.js` now has two tests that force a fractional
score through a real finalize and read it back out of the table - both reproduce the exact
error when the column is put back to `integer`.

The partial-write behaviour that turned a type error into three broken weeks is recorded
separately as **OQ-17**; it is a pre-existing gap that this was simply the first thing to
expose.

### Deleting a league, and the league's name in the header (2026-09-08)

Two of Scott's asks, both in `OQ-18`.

**`deleteLeague`** is a new operation in `server/operations.js`, routed like every other
write and authorized like every other commissioner one. It is a single
`delete from leagues where id = ...`; everything else goes with it because every
league-scoped table has hung off `leagues` with `on delete cascade` since the initial
schema. **No migration was needed, and that is the point worth remembering** - the
cascade is a schema promise, and a table added later without it would leave rows behind
in a league the app says is gone. `tests/server.test.js` counts the rows in five tables
after a delete rather than trusting the statement, so that promise now has a test.

Three things about its shape:

- **It does not use `context()`.** Every other league operation does, and that hydrates
  the whole league to reach a role. The league most likely to be deleted is the one that
  has gone wrong, so this resolves the role straight from `league_members` - a league too
  broken to load is still removable.
- **The commissioner types the league's name, and the server checks it.** Deliberately
  twice, and deliberately not a stock phrase - the comparison at the time was Reset
  League's `RESET LEAGUE`, which was removed the following day (below). Everywhere else a
  write aimed at the wrong league is corrected by writing again; this one cannot be, so
  the id is never the only thing pointing at what dies. Case and stray spaces are forgiven
  - those are transcription, not intent.
- **It is not an `ops.mutate()`.** Mutate saves a new version of the league, and a moment
  later there is no league to save into. `onDeleteLeague` calls the server directly and
  leaves for the front door on success.

**The header now leads with the league's name**, with "Pigskin Poker" as the eyebrow above
it - one line of 11px caps, so the sticky header grows by about 14px rather than a row.
Every screen inside a league used to open with the same three words, which said nothing
about which league you were in; that only started mattering when one person could be in
several. The name is user-typed, so `.pp-league-title` clamps and wraps it rather than
letting a long one push the nav further down a phone (OQ-8).

### The stat screen stopped moving under the commissioner (2026-09-08, issue #60)

Two bugs on the same screen, from a recording Scott made of entering a week: the team
cards traded places at the instant each save landed, and a box could show `e345` while
the row beside it read `0 pts`.

**The cards.** `server/league.js` read `teams` with no `ORDER BY`. The client's read has
ordered by `created_at, id` since issue #29 - but every write returns a whole freshly
hydrated league (`return good({ view: hydrate(...) })`) and the client adopts it wholesale
in `handle`, so the ordered list was replaced by Postgres heap order on every save, and put
back 500ms later when the Realtime event triggered the client's own ordered re-read. Save,
shuffle, re-read, unshuffle - once per box, under a cursor parked on the next one. Nothing
was ever lost; what moved was the row, which is worse, because it reads as loss and invites
retyping into whatever team is now underneath. **The fix for issue #29 went into the client
read and never reached the server read**, and the server read is the one the engine runs
on. Both now carry the same two `.order()` calls, `players` included.

**That fixes a rule as well as a flicker.** Finalize runs server-side, on these rows, and
`rankTeamsWithTiebreak` leaves teams it cannot separate in *input* order - so array order is
what picks the champion out of a dead-tied final (`standings.js:259`) and what slices the
last playoff slot between two teams level on all six tiebreakers (`standings.js:276`). That
was Postgres heap order. OQ-A says it goes to whichever team joined first; now it does.
Rare, like every tie at that depth, but it was being decided by nothing. The engine is
untouched and `tests/parity.test.js` is unaffected - it feeds the engine directly.

**`players` was ordered on the same beat**, on both sides. It is the pool and free-agent
lists on screen, and `dealRosters` shuffles it, so a seeded deal is only replayable from a
stable input order.

**The test is written against the contract, not the symptom.** Whether heap order actually
shifts on a given write depends on the plan; a test that saves twice and looks for a
shuffle passes with the bug present most of the time, which is how this sat for a week
behind a green client-side fix. So the fixture backdates `created_at` to the *reverse* of
insertion order and asserts the server's hydrate hands back created_at order - which no
unordered read can be accidentally right about. Four assertions in `tests/server.test.js`,
all four red without the change.

**The boxes.** `<input type="number">` accepts `e`, `E`, `+` and `-` in Chrome and then
reports `e.target.value` as `""` when the text is not a number. So `e345` stayed on screen,
nothing reached state, and `0 pts` sat beside it with nothing to say which was real. On the
last box of the night that is a starter scoring zero into a finalized week. They are now
text boxes filtered to digits (`digitsOnly` in `src/components/stats.jsx`), so what is on
screen is always what is stored. Two smaller holes close with it: the scroll wheel can no
longer increment a focused box - autosave fires 400ms later, on a screen six teams deep -
and negatives are out, which no `min` was stopping.

`inputMode` is `numeric` rather than the `decimal` the issue suggested: yards and
touchdowns are whole numbers and both columns are `int`. The decimals OQ-15 introduced
belong to the *points* these convert into, which nobody types, and a mobile keypad offering
a point the box will not take is a worse box.

**Not fixed here, and still Scott's call:** the boxes are too narrow for their own labels
(`Pass Y`, `Rec Yc`, `Rush >`) - the OQ-4c split to six categories kept widths sized for the
artifact's two. Losing the number spinner buys a few pixels back but does not solve it.


### The white screen on the way into a league (2026-09-08)

Scott reported a white screen when he signed in, cured by hitting reload. It was not a slow
load: it was a crash. React unmounted the tree, and `body` has no background of its own -
the felt is on `.pp-root` - so what was left was the browser's blank page. `#root` had zero
children and `document.body.innerText` was empty.

**Three things had to line up, and a second league lined the last one up.**

1. **The store is built from the URL you arrived at.** `createStore` sits in a `useMemo`
   with no dependencies, on purpose: moving between leagues repoints the existing store so
   the Realtime channel and the write queue survive the move. Arrive at `/` and it has no
   league pinned, so `fetchRows` falls back to scanning - and with two leagues visible it
   cannot choose. It returns `{ _ambiguous }`, which `useLeague` then parked in `view`.
   Nothing has ever read that field.
2. **A stale role survives the landing page.** With no league pinned, the store's internal
   `leagueId` was still null when `whoami` went out, `verifySession` cannot resolve a role
   without one, and the answer was 401. App reads a non-ok `whoami` as "a blip, keep what
   we had" - right for a blip, and here it means the role left in `localStorage` by the
   last league was still in hand.
3. **Tapping a league re-renders before the effect that repoints the store.** `go()` fires
   `popstate` synchronously inside the click handler, so there is one render where the
   address bar says league B, the state is `{ _ambiguous }`, and a truthy role walks it
   past the sign-in gate.

`state.teams.find(...)` on the line that resolves a manager's team. `state.teams` was
undefined. As commissioner it died one line further on, in `currentPeriod.phase`, which is
the same bug wearing a different stack.

Reload fixed it because reloading makes `/l/<id>` the URL the store is *built* from, and a
pinned store never returns `_ambiguous`.

**Why now.** Only from the landing page, and only with two or more leagues visible. With
one league the scan picks it and the click-through merely flashes the wrong league's data
for a moment. Scott got his second league on 2026-09-08. It reads as "when I log in"
because that is when you are on `/`: the magic link returns you to the landing page, "Your
Leagues" appears, you tap one.

**Three fixes, because there were three holes.**

- **The view says which league it is, and the gate asks.** `showingAnotherLeague` compares
  `_meta.leagueId` against the URL and holds the loading screen until they agree. It sits
  *below* the no-league and load-failed screens deliberately - both of those are answers
  about a league, and swallowing them would hang forever at a URL with nothing behind it.
  This also closes the wrong-league flash on any move between leagues, which was never a
  crash but was never right either.
- **An ambiguous read no longer becomes a view.** `view` means "a league or nothing" again.
- **The store names its league from the moment it is built** (`let leagueId = pinnedLeagueId`).
  That closes the same race on a direct `/l/<id>` load, where `whoami` could beat the league
  read and 401 for want of a league the store already knew.

**What is not covered by a test.** The render gate itself. The suites run in `node` with no
DOM (`vite.config.js`), and jsdom is a dependency this fix does not justify on its own -
CLAUDE.md is explicit that they stay boring. `tests/leagueSwitch.test.js` pins the two
predicates the gate turns on and the store's league id, and the gate was checked by hand
against the real stack, both roles, before and after. An error boundary would turn any
future version of this into a message rather than a blank page; it is a seatbelt, not this
fix, and it is not here.

---

### Reset League was removed (2026-09-08)

One day after Delete League shipped beside it. The Commish tab's **Reset / Delete** is now
just **Delete League**, and `CommResetPanel` and `onResetLeague` are gone. Closes issues #47
(what is Reset for?) and #49 (it fails once a manager has joined).

**Reset was the artifact's, and the artifact's constraints are gone.** There, it was the
only way to start a new year, because there was one league, one blob, and no way to make a
second of anything. Sorted by who serves each of its jobs today, it had none left:

| The job | Who does it now |
|---|---|
| Clear out a test league | **Delete League** - which is why Scott asked for it |
| "I set this league up wrong" | Delete and recreate |
| Start next season | **Nothing yet.** OQ-2's archive, unbuilt - and Reset was never right for it, because an archive exists to keep last year and Reset threw it away |

**It had also been broken since accounts shipped, and nobody reported it.** `onResetLeague`
set `teams = []` and went through `ops.mutate` -> `replaceLeague` -> `persistBlob`, whose
delete pass removed the team rows. `league_members.team_id` is
`references teams(id) on delete set null`, and the same table carries
`check (role = 'commissioner' or team_id is not null)`
(`20260818040000_profiles_and_league_members.sql`), so the cascade violated the check:

```
ERROR:  new row for relation "league_members" violates check constraint "league_members_check"
CONTEXT:  SQL statement "UPDATE ONLY "public"."league_members" SET "team_id" = NULL WHERE $1 = "team_id""
```

`persistBlob` threw, the function returned the raw Postgres message as a 500, and the write
queue retried five times with backoff. So the commissioner typed RESET LEAGUE, watched
nothing happen for about fifteen seconds, and got a constraint violation in the save bar. It
worked only in a league nobody had joined - that is, only before it was worth pressing. No
lasting damage, and only by luck: `teams` is third in `persistBlob`'s table order, so it
failed before reaching `roster_slots` and `stat_lines`.

**The other half of #49 had already dissolved.** `replaceLeague` was also how Restore from
backup wrote, and a cross-league restore left a league with *twice* the teams - the upsert
pass lands before the delete pass fails, and nothing wraps the two. The Backup tab was
removed on 2026-09-07 (OQ-7), taking that path with it.

**What this does NOT change.** `replaceLeague` is untouched and just as load-bearing:
`mutateLeague` (`src/storage/supabase.js`) is the write behind *every* `ops.mutate` call
(`src/hooks/useLeague.js`), which is every commissioner edit in the app. Removing Reset
retires no code path and does nothing for #56 or #58 - `persistBlob`'s delete pass is
exactly where it was.

**What a commissioner lost.** Reset kept the league's id, its scoring and standings
settings, its playoff config, its lineup-lock and auto-cycle switches, and its corrected
player pool. Delete and recreate keeps none of those - a new league takes a fresh
`copy_player_pool_into` from a template that goes stale from the day it is taken - and drops
every membership, so all his managers need re-inviting. That gap belongs to OQ-2's archive,
which now carries a date: the 2026 season began in September, so the first league to finish
one lands around January 2027.

**One sentence went with it.** Playoff Settings, once a bracket has started, ended "Use
Reset League to start over." Dropped rather than repointed at Delete: those settings are
locked for the season precisely so a bracket cannot be re-cut around teams already playing
in it, and Reset was never a good escape from that.

**Provenance, because the reversal is quick.** OQ-18's decision 2, recorded 2026-09-08, was
Scott confirming Reset stayed. His agreement to remove it came the same day, relayed by
Kyle, and softly - "he seems fine with it." Recorded that way in OQ-18's follow-up rather
than as a second direct answer, so the file does not gain false precision about a decision
that flipped inside a day.

### The delete pass stopped speaking for rows it cannot see (2026-09-08, issue #56)

Finalizing a week deleted every `stat_lines` row for it. Measured against the local demo
league, finalizing Week 2 went from eighteen stat lines to none, keeping only the six
aggregate rows in `period_results` - rank, raw score, standings points, tds, yards, best
player. The per-slot detail behind those numbers was gone, so there was no way to see,
check or correct what an individual player had scored in a finished week. `roster_slots`
and `schemes` went the same way in the same write.

**The seam, and which side of it is ours.** The blob-shaped write is the artifact's:
`window.storage.set(LEAGUE_KEY, JSON.stringify(s), true)`, legacy line 2187. One key, the
whole state, on every change - and no delete pass, because there is nothing to delete.
Overwriting the key *is* the state, so anything absent from the object stops existing by
construction. The port kept that call shape and put it on top of tables whose rows have
independent lifetimes. `persistBlob`'s delete pass is ours, added with the Supabase adapter
in `538234b`. Under `window.storage`, "absent from the blob" meant *was never there*. Under
Postgres we made it mean *delete this row*, and the blob is structurally incapable of
speaking for a finished week - `decomposeLeague` emits `roster_slots` and `stat_lines` for
the CURRENT period only, because the artifact's state shape has nowhere else to put them,
and `finalizeCurrentPeriod` clears `statsEntry`, clears `schemes` and nulls every roster as
it rolls to the next week. We told the delete pass to read incompleteness as intent.

**Schemes were not merely incomplete, they were invisible.** Their RLS policy opens only
once `resolved_at` is set (OQ-9), so a blob built in a browser - which is every
`replaceLeague` call, and so every `ops.mutate` - can never carry an unresolved scheme, and
`hydrate` drops the resolved ones deliberately. No blob from any caller can describe a
scheme row. So schemes are not deletable through `persistBlob` at all now, rather than
scoped like the other two. Nothing needs them to be: a manager changing a scheme upserts on
`(period_id, team_id)`, and removing a team or a player reaches them through the foreign
key's `on delete cascade`, not through this pass.

**Two paths, one bug, and only one of them was suspected.**
`docs/FOR-THE-DESIGNER.md` had carried this since 2026-08-27 as "commissioner admin tools
throw away schemes and past weeks" - correct about the cause, too narrow about the reach. It
happens on the ordinary, correct path too: every finalize, by every commissioner, doing
nothing unusual. That half was found on 2026-09-07 while working out what the clock in OQ-14
would be committing unattended, which is what makes it sharper than it reads - a finalize
cannot be undone, and until now it deleted the evidence needed to work out whether its own
result was right, in the same write.

**Tests.** Four, in `tests/server.test.js`. Three of them fail on the previous code with
exactly the numbers the issue reported (`expected 0 to be 18`): a finished week keeps its
stat lines and rosters through an ordinary finalize; a resolved scheme survives the finalize
after it, which is OQ-9's retention actually holding; and a `replaceLeague` rename keeps past
weeks and pending schemes. The fourth guards the other direction - a player the blob really
did drop is still deleted - so the fix cannot be a delete pass quietly turned off.
`replaceLeague` had no test of any kind before this, which is why the admin-tool half went
unnoticed for six weeks.

**The bug found on the way, and it is older.** Removing a team that has already finished a
week fails: the `teams` delete lands first, then `period_results` is upserted from
`weeklyResults`, which still lists that team for the weeks it played, and the foreign key
refuses it. `persistBlob` has no transaction, so the team row is already gone when the error
is raised - the same partial-write shape as the decimal `raw_score` failure recorded above.
Verified against `origin/main` to be older than this change rather than caused by it, and
left alone: what *should* happen to a removed team's finished weeks is a designer question,
not a technical one. Raised as issue #70 and recorded as item 5 in
`docs/FOR-THE-DESIGNER.md`. The measured shape: six teams and six Week 1 results before,
five and five after, with the team row already gone when the foreign key raised - and a
retry then succeeds cleanly, so it reads on screen as a spurious error rather than as a
week's record being destroyed.

**What this does not undo.** Weeks finalized before the fix have already lost their stat
lines, rosters and schemes; only `period_results` remains for them. `decompose.js`'s header
said the gap stopped "from the first period played on this schema" - it did not, and now it
does.

**What it does not answer.** Whether read-whole-league / modify / write-whole-league is the
right persistence design at all is issue #58, and this fix is deliberately compatible with
every option there. What it does not do is remove the class: the next table added to
`decompose` inherits the same trap unless authority is declared rather than assumed, which
is #58's option 2. Two tables in `persistBlob` now carry a hand-maintained scope, and
nothing enforces that a third one added later gets the same thought.

---

## The standings ladder stopped being a setting (2026-09-08, OQ-13, issue #48)

**What changed.** `currentStandingsPointsArray` (`src/engine/scoring.js`) no longer reads
`state.standingsPointsOverride`. It returns `standingsPointsArray(teamCount)` and nothing
else: N teams, the winner of the week takes N, each place below takes one fewer, down to 1
for last. Kyle's words on the issue, after discussing it with Scott - "should just stick
with a simple reverse ladder for reg season scoring; if X teams in league, winner gets X
points and 2nd place getting one less and so forth."

**Why no league moved.** The override defaulted to `null`, meaning "derive from team
count", and no league in the artifact or since ever set it. Every league was already
playing this ladder; what changed is that it can no longer be changed.

**What was kept, and why.** `standingsPointsOverride` is still in `createInitialState`,
still decomposed into and hydrated out of `seasons.standings_points_override`. Removing it
would mean editing `tests/parity.test.js` (which compares the artifact's state shape field
by field), `tests/roundtrip.test.js`, and writing a forward-only migration to drop a column
that costs nothing - all to delete a seam that makes the decision reversible in one line.
`tests/finalize.test.js` and `tests/live.test.js` now assert the override is IGNORED by
both finalize and the mid-week projection; those two tests used to assert the opposite, and
were inverted rather than deleted precisely so the field cannot quietly come back to life.

**Parity is unaffected.** Parity never set an override, so both engines were always on the
reverse ladder in every replayed season. `tests/parity.test.js` needed no change, which is
the strongest available evidence that no finalized week moves.

**The bug it took with it.** A saved ladder shorter than the team count was discarded
whole, silently, back to the default - so adding a seventh team to a six-team league with a
saved ladder returned it to `7 .. 1` mid-season with nothing on screen saying so. It was
the only setting in the app that could be saved and then disregarded. There is now nothing
to save.

**On screen.** The commissioner's **Standings Cfg** tab is gone, and the **Scoring** tab
opens with a "How Scoring Works" card - what scores and at what rate, read live from the
league's own config, then the ladder stated in prose. That takes the commissioner nav from
ten buttons to nine, which is the small half of OQ-8. The Rules tab's standings card names
the reverse ladder and says it is fixed, rather than printing a list of numbers with no
account of where they came from. `docs/RULES.md` section 7 dropped its `[configurable]`
marker in the same change.

---

## The roster row names the opponent (2026-09-08, OQ-24)

Scott's request, built as option B of four mockups: each player's NFL team moved onto the
name line as an abbreviation, and the line under it leads with the matchup - `at NYJ - Sun,
9/20 1:00 PM` - instead of spelling the team out and stopping at the kickoff.

**No rule moved.** Dealing, scheme resolution, scoring, ranking and finalizing are untouched;
`tests/parity.test.js` needed no change. This is what a row says, not what a week does.

**The opponent was already being read and thrown away.** `kickoffsFromGames` has always
looked at `home_team` and `away_team` - that is how it knows which team to file a kickoff
under - and then kept only the timestamp. Each entry in `periods.kickoffs` grew from a bare
ISO string into `{ at, opp, home }`. **No migration:** the column is jsonb, and the two
alternates below are the reason it did not need a backfill either.

**Both shapes are live at once, and will be all season.** `periods.kickoffs` is only
rewritten when a week's schedule is read, so every period already finalized holds bare
strings and so does the current week until the next deal or Refresh Kickoff Times.
`kickoffAt()` in `src/engine/lineupLock.js` reads either, and every function that used to
index the map directly now goes through it. A lock verdict is the one thing here that must
not change for a week already being played.

`tests/lineupLock.test.js` keeps its whole suite on the OLD shape on purpose, so every lock
assertion in it doubles as the compatibility test, and a new block runs the interesting ones
against both.

**A new file, and one fewer hand-written team table.** `src/engine/nflTeams.js` holds the 32
teams and the three letters each is written as - one-to-one, which is what a display needs.
`NFL_TEAMS` in `server/feed/nflverse.js` is now derived from it, plus the two alternate
spellings nflverse actually uses (JAC for JAX, LA for LAR); that table is many-to-one and so
could never have answered "how do I write this team short?". Deriving it means a rename
cannot leave the screens and the schedule reader disagreeing about a team.

**The opponent is normalised through our own names** - abbr to full name to abbr - rather
than passed through from the file. Otherwise a row would read "at JAC" one week and "at JAX"
the next and look like two different teams.

**A bye is now said out loud, but only when it is knowable.** `weekScheduleKnown()` is the
guard: before a week's times are read every player looks exactly like a player on a bye, and
the row would have announced thirty-two of them. Once they are in, a player with no entry
genuinely is not playing and the row says so.

**Two screens, one function.** The commissioner's stat-entry row shares `slotMetaLine`, so it
took the chip as well - without it, that screen would have been the only place in the app
showing a player with no team on him at all. It reads best there, in fact: for a Coach that
row is where Win/Tie/Loss is typed, and the opponent beside it is the game being recorded.

**What it turned up.** Seeing a bye player on a mockup roster is what prompted OQ-25 - BYE
keeps a player out of the deal, but nothing ever sets it, so bye-week players are dealt like
everyone else. Recorded, not fixed.

---

## A player on a bye is no longer dealt (2026-09-08, OQ-25)

Scott's ruling, the same day he raised it: "the deal should skip a player who has no game
scheduled. they cannot be redrawn, stolen, or dealt to teams at all. once they have a game
scheduled they will resume being placed in the deal."

**This is a genuine rules change**, the second since the port (the first was OQ-A's sixth
tiebreaker). Before it, a player whose NFL team was on a bye was dealt like anyone else and
scored a guaranteed nothing - and no scheme could rescue the card, because the free agents he
might be swapped for were just as likely to be sitting out too.

**What was already there, and what was missing.** `dealRosters` has always taken only Active
players, and BYE has always been one of the statuses that keeps a player out. What never
existed was anything that SET it: the pool refresh reads depth charts, which say who is fit,
and know nothing about what week it is. So the status was only ever set by a commissioner
working down the pool screen by hand, and in practice never was.

**Derived, not stored.** `src/engine/availability.js` asks the schedule each time the
question is asked rather than writing BYE onto forty status rows every Tuesday and clearing
them the week after. That is what makes "they will resume being placed in the deal" free -
there is nothing to undo and no way for a player to get stuck sitting out. It also leaves the
BYE status as the commissioner's manual override, rather than something a robot writes over.

**Three doors, all shut**: the deal (`src/engine/deal.js`), the redraw and the steal (both in
`src/engine/schemes.js`). Shutting only the deal would have left a redraw free to hand
somebody a guaranteed zero, which is where the sting was worst - a redraw is a manager's one
action for the week.

**Two ways of knowing nothing, both of which deal the player:** a week whose schedule has not
been read (every player then looks like a bye, and filtering would deal nobody), and a player
on a team the schedule cannot speak about (a commissioner's hand-typed team, where a typo
would otherwise remove him from every deal forever). Same principle as the lineup lock.

**THE SUBTLE HALF WAS THE ORDERING, NOT THE RULE.** `readKickoffs` ran in `applyDeal`'s
`afterPersist` - after the deal - which was fine while the times only fed the lineup lock,
which does not matter until Thursday. Left there, the deal would have filtered against LAST
week's schedule, so the rule would have silently never fired on the first deal of a new week,
which is every deal. The fetch is now split from the write (`fetchKickoffsFor`), the deal
runs against the answer, and `afterPersist` stores the same reading rather than fetching a
second time - so a roster and the lock that freezes it cannot disagree about a flexed game.
`tests/server.test.js` pins the ordering against the real database and the real feed, on NFL
week 11 (13 games, six teams out); nothing in the engine could have caught it.

**Parity holds where it matters.** Every dealt roster still matches the artifact on every
seed, because the parity fixture has no schedule and the rule does not fire without one -
which is the same guard that protects a real league on a bad feed day. What diverged is the
wording of five refusal messages: "Not enough Active QBs" became "Not enough available QBs",
and the count now carries ", with N more on a bye this week", because the old sentence in
front of a pool screen showing 32 active quarterbacks reads as a bug.
`tests/parity.test.js` records that, and adds an explicit test of the divergence itself.

**On screen.** The Free Agents BYE tab fills itself now instead of sitting empty all season,
and bye players no longer appear under the position tabs - listing them would be the screen
offering something the rules refuse. The Rules tab and `docs/RULES.md` section 4 say the rule
in the league's own words.

## Bench and free-agent points, and season averages (2026-10-16, OQ-28)

**A new table, and nothing scores from it.** `player_week_lines` holds the feed's line for
every pool player, every NFL week - keyed (season, NFL week, player), per league, readable
wherever `players` is and writable by nobody but the secret key. It is listed in
`scripts/verify-grants.mjs` under READABLE, and `tests/rls.test.js` covers it like every other
league table (readable, not writable, hidden in a private league).

**Written by the stats pull, after the starters, and never able to undo them.**
`writeSeasonLines` in `server/operations.js` runs once the six `stat_lines` per team are in.
It reads the season file through the current week (`fetchSeasonStats`, `fetchSeasonResults`
in both feeds - no more expensive than the one-week read, because the file is ordered by week
and reaching week N streams past 1..N-1 anyway). Any failure - the feed, or a database without
the table yet - is a sentence in the report and a log line, not a failed pull. It also runs
when the current week has nothing yet, because a Thursday is exactly when the averages are
wanted.

**Read on both sides, and an error is an empty list.** `src/storage/supabase.js` and
`server/league.js` both read it and both treat an error as nothing, deliberately outside the
loop that turns a read failure into the blocking error screen. It is NOT in `server/league.js`'s
`TABLES`, because that list is also what `persistBlob` writes back. `hydrate.js` carries it in
`_meta.playerWeeks`, for the same reason `kickoffs` is there: the artifact's shape has no field
for it, and decompose must never carry it.

**Priced by the same function as a starter.** `src/engine/playerPoints.js` scores each line
with `computeStarterPoints`, so a bench player's grey number is exactly what he would have
scored in the lineup. Average by games played, finished weeks only - see OQ-28.

**Parity is untouched**: no engine path a week runs through changed.

## Every league read is paged (2026-10-19)

**Found because a fifth of the pool had no bench points or averages.** Scott, 2026-10-19:
Bijan Robinson a free agent with no points and no average, CeeDee Lamb with points and no
average, Josh Downs with an average and no points, Keenan Allen with neither. The feed had
every one of their weeks under the right `gsis` id, and so did the depth charts.

**The cause was the read, not the pull.** PostgREST returns at most `max_rows` rows per
request - 1000, hosted and in `supabase/config.toml` - and truncates silently. By week 6 a
league's `player_week_lines` is ~1300 rows (~224 players x six weeks, less byes), so every
load dropped ~300 of them, and which 300 depended on where the upserts had left them in the
heap. That is why the gaps looked random, and why a player could have some weeks and not
others.

**The same cap was waiting for the tables a week is played from.** `roster_slots` is 12 rows
per team per period, so a 10-team league passes 1000 around week 9 and a 12-team league
around week 7; `events` and `stat_lines` follow. A truncated `roster_slots` read would have
shown managers holes in their rosters, and `persistBlob` diffs a save against that read.

**The fix**: `src/storage/selectAll.js` reads a query a page at a time until a short page,
and both `src/storage/supabase.js` and `server/league.js` read every league table through it.
Each query is now ordered on something unique (`id`, or `nfl_week, player_id` for the two
feed tables), because paging an unordered read can skip or repeat rows. Nothing about the
game changed, and parity is untouched.

**The head-coach screen too** (same day). `coachTables` in `server/operations.js` reads the
live coach rows of EVERY league at once - 32 per league - so past ~31 leagues a rename on
`/admin` would have skipped whichever leagues fell past row 1000, and reported them as
having no coach row. It reads through `selectAll` now. Every other read outside the two
league loads asks for rows of one league, one period or one id.

## Roster status read through bye weeks (2026-10-20)

Week 7's deal, 6am Tuesday, dealt from week 5's roster statuses. A.J. Brown and Omar Cooper
Jr. both played in week 6 and were still tagged IR in free agency; David Montgomery, inactive
for week 6, was dealt as Active.

**The cause.** The IR tag comes from nflverse's weekly roster file (`status`: ACT, RES, INA
and so on), not from the injury report. The refresh used ONE week of that file for the whole
league - the newest week covering at least thirty teams, a guard against the playoff weeks
that hold only the teams still playing. Week 6 had four teams on a bye (DET, MIA, MIN, CIN),
so it covered twenty-eight, failed the guard, and the refresh read week 5 for everybody. The
file itself was current - republished 2:02am Eastern that morning with week 6 in it.

It was never a free-data delay: any week with more than two byes put every status a full week
behind, which is most of the middle of the season.

**The fix.** `currentRosterRows` in `server/feed/nflverse.js` takes each team's OWN newest
week. A bye now costs only that team, whose newest roster is the week before anyway, and the
playoffs still leave no team without one. Checked against the real file from 2026-10-20:
Brown and Cooper come out Active, Montgomery OUT (INA has always mapped to OUT - see
`ROSTER_STATUS`). No rule moved; the deal reads the same field, just from the right week.

**Not fixed by this, and worth knowing.** The pool is only refreshed when a week is dealt, so
this week's rosters stay as dealt; the next deal reads the right week. And a player inactive
for one game (INA) is kept out of the next deal, which is the long-standing mapping rather
than anything new.

## Top-of-chart RBs and WRs dealt at 2-to-1 (2026-10-26, OQ-32)

A rules change, Scott's. Each NFL team's top healthy RB and WR is now twice as likely to be
dealt as anyone else at his position. See OQ-32 for the numbers and the calls inside it.

**How the rank reaches the deal.** `players.depth_rank` has been written by the pool refresh
since 2026-08-28 and read by nothing. `hydrate.js` now carries it as `_meta.depthRanks`
(legacy player id -> rank), for the same reason `kickoffs` lives there: the artifact's state
shape has no field for it, and it is the feed's column, which `decompose.js` deliberately
does not write back. A player with no rank is simply absent from the map.

**How the deal uses it.** `dealPile` in `src/engine/deal.js` orders the RB and WR piles by
`rng() ^ (1 / weight)` - a weighted shuffle drawing one random number per player - with
weight 2 for each team's best-ranked dealable player (`topOfChartIds`). Every other check
the deal makes is unchanged: same pool, same counts, same refusals. **With nobody ranked it
falls back to the old Fisher-Yates shuffle**, so the artifact's pool, the demo league and
every hand-built pool deal byte-for-byte as before - which is why `tests/parity.test.js`
passes unmodified.

## A TE may start in the FLEX (2026-10-26, OQ-33)

A rules change, Scott's. The deal is unchanged; a manager may now swap a TE into the FLEX
after it. See OQ-33 for what that does to steals and the 2-TE cap.

**The rule moved into the engine.** It used to live inline in `eligibleBenchForSlot`
(`src/components/scheme.jsx`), lifted from the artifact. It is now `slotAcceptsPosition`
and `FLEX_POSITIONS` in `src/engine/state.js`, read by that screen and by
`swapLineupSlot` in `server/operations.js`, which until now accepted any swap at all.

## Tap the card to move a player (2026-10-30, OQ-34)

Scott's. The "Swap in from bench..." dropdown under each starter is gone; every position
card on My Team (and the commissioner's Manage Rosters, which draws the same screen) is a
button, and the bench moved inside the lineup editor so its cards are too. New moves:
starter for starter of the same position, and the three-way TE-to-FLEX. See OQ-34.

**A second write, not a widened first one.** `swapLineupSlot` is untouched - still one
starter for one bench player. `swapStarterSlots` is new: two or three compare-and-swap
writes to `roster_slots`, putting back the ones already made if a later one finds its row
moved. It refuses a move into a slot with a stat line, because lines are keyed by slot.
In the browser each move is drawn at once and undone with `unmoveStarter` on a refusal,
and takes its own write-queue key so a second quick tap cannot replace it unsent.

The rules screen's "Swaps go through the bench." and the Help tab's "you can never swap
two starters directly" were both rewritten; they were true until this change.

---

## A manager could not rename their own team (found 2026-09-09, fixed 2026-10-30)

**What happened.** Pressing **Rename** on **My Team** as a manager, typing a new name and
pressing Save put the old name back, with nothing on screen to say why. Kyle found and fixed
it on 2026-09-09 on `kyle/manager-rename-own-team` (`55abc41`); that branch never merged, and
this is the same fix carried onto the main of 2026-10-30. The code applied cleanly; only
the docs needed rewriting. Decision recorded as OQ-26.

**Two independent defects, and either one alone would have hidden the other.**

**1. The button had no operation behind it.** Both rename controls - the manager's on My
Team and the commissioner's on Manage Teams - called `ops.mutate()`, which posts the whole
league to `replaceLeague`. That route is commissioner-only on purpose: the blob it accepts
can rewrite the pool, the scoring and every team. A manager's rename was refused every time.

**2. `handle()` in `src/hooks/useLeague.js` discarded the refusal.** It shaped its banner in
a chain of else-ifs - `stale`, `phase`, `locked`, `invalid`, `network` - with no final
`else`, so `forbidden` fell off the end silently. So did `unauthorized` (an expired
session), `throttled`, and the server's `unlocked` from `setStatLine`.

**The fix.**

- `renameTeam` in `server/operations.js`, authorized with `canActForTeam` - the question
  `swapLineupSlot` and `submitScheme` ask. Own team for a manager, any team for the
  commissioner. Both buttons call it, so the commissioner's rename stopped being a
  whole-league write too. No phase rule and no version key: no week makes naming your team
  illegal, and last writer wins on a label, as on a coach's name (`setCoach`).
- `src/hooks/opError.js` - a pure `failureBanner(result)` turning any refusal into a
  headline, preferring the server's own sentence. `handle()` is now conflict, or banner.
- Save is disabled on an empty box in both rename controls.

**Tests.** Six in `tests/server.test.js` for the route and eleven in `tests/opError.test.js`,
which pins coverage rather than wording: every reason, including one not invented yet, gets
a headline. Two of its cases read `useLeague.js` as text; on 2026-10-30 they learned to fold
CRLF, because a Windows checkout has it and the match is literal.

**Verified** in the running app as `team1@pigskin.test`: the rename saved, showed in the
header and the team card, and survived a reload.

**Not done.** The editor still closes on Save whether or not the write lands; the banner is
what tells you it did not. Carrying a per-write result back to the component is issue #58's
territory.

## A steal can take a bench player (2026-11-05, OQ-36)

**Rules change, Scott's.** Three parts: a Steal's targets are every unprotected player at the
position on another team's roster, bench included; a Block may protect anyone on your own
roster; and both a steal's victim and a redraw's free agent are picked with the deal's
2-to-1 top-of-the-chart lean at RB and WR.

- `src/engine/schemes.js` - the victim list walks the bench after the starters, and the
  replacement goes into whichever spot was emptied.
- `src/engine/deal.js` - `pickWeighted`, one weighted pick sharing `TOP_OF_CHART_WEIGHT`.
  With nobody ranked among the candidates it is `floor(rng() * n)`, the artifact's pick.
- `server/operations.js` - `submitScheme` checks a Block is on your roster, not your starters.
- `src/recap/moves.js` - `fromTeamId` looked only at starters, so a bench steal would have
  lost whose roster it came from in the recap.
- The scheme form offers your whole roster for a Block; the Rules, Help and welcome screens
  say the bench can be stolen.

**Parity.** `tests/parity.test.js` writes the bench rule into the lifted artifact as three
text patches, each asserting the line it replaces still exists, rather than dropping the
scheme comparisons. The older "every target blocked" tests now empty the bench at that
position first, since one Block can no longer cover two QBs.

**Revised 2026-11-06: a list instead of HERE buttons** (OQ-34, Scott, after league
feedback). Only `src/components/lineup.jsx` and its CSS changed: the picked card opens
`PickList` under its row, built from the same `lineupMoveTargets` the HERE buttons used,
and the dimming, MOVE and HERE faces are gone. No change to the engine or the server.

## The top-of-chart lean goes to 3-to-1 (2026-11-12, OQ-38)

**Rules change, Scott's.** `TOP_OF_CHART_WEIGHT` in `src/engine/deal.js` is 3, up from 2, so
each NFL team's top healthy RB and WR is three times as likely as anyone else at his
position to be dealt, stolen or redrawn. One constant drives all three. No schema, server or
storage change. The Rules screen reads the constant for both of its sentences now (the
Schemes one had "twice" typed in), and `tests/schemes.test.js` works its expected shares
out from the constant rather than assuming 2. Parity is unchanged.

## The table's lobby (2026-11-12, OQ-39)

A table's seat count became the most dealt into one hand (2 to 12, was 2 to 13), and
everybody else waits in a lobby: in a line, or sitting out. `teams.seat` gained `waiting`;
`teams.lobby_order`, `lobby_ready`, `lobby_hold`, `removed_at` and `removed_user_id` and
`leagues.table_fill` are new, all server-owned and absent from `decompose.js`. Before the
deal the hand is worked out by `handTeamIds` (seated plus the line's fill) rather than read
from a snapshot; once dealt it is the snapshot, as before. Season leagues are untouched and
parity does not move: a state without `_meta` is still a season.

## Every steal and redraw is played; nobody is stolen twice (2026-12-09, OQ-43)

**Rules change, Scott's.** Two rules on where a steal may look, both in
`src/engine/schemes.js`: a player another team is giving up in its own Steal or Redraw is
added to `protectedIds` alongside the Blocks, and a new `movedIds` holds everyone who changed
rosters during the pass (the stolen player, a steal's free-agent replacement, a redraw's free
agent), none of whom a later steal may take. Before this, a steal that grabbed another team's
trade-in made that team's scheme skip silently - about one 12-team week in eight.

- The skip branch ("player no longer where expected") now logs a `warning` instead of
  nothing. With both rules only bad data reaches it. `tests/schemes.test.js` had asserted the
  silence and now asserts the line.
- The Rules screen says both rules in the quick summary and the Schemes section.
- No server, storage or schema change. `src/recap/moves.js` needs nothing: a steal or redraw
  is simply never `skipped` now.

**Parity.** The seeds in `tests/parity.test.js` never hit either case, so it passed before and
after. Both rules are written into the lifted artifact anyway, as five more text patches in
`applyRuleChanges`, so it keeps comparing like with like. They only shorten the victim list
and draw the same random numbers.

## Stat corrections until Thursday 3am (2026-12-13, OQ-45)

**Rules change, Scott's.** A scored regular week used to be closed for good: the stats pull
only ever wrote the week in play. Now every stats run (every three hours) first re-reads
each scored week whose `periods.corrections_close_at` is still ahead - Thursday 3am after
its finalize, in the league's time zone, stamped by `applyFinalize` - and applies what the
feed changed.

- `rescoreFinishedWeek` (`src/engine/corrections.js`) replays the week through the SAME
  `periodScoreRows` / `rankTeamsWithTiebreak` / ladder finalize uses, against standings as
  they stood before the week (the weekly tiebreak, OQ-C). **It first replays the OLD stats
  and refuses unless every stored score and rank comes back exactly** - a week scored on
  settings since changed is held, not re-scored on the wrong ones.
- Season totals move by the difference, never recounted, so nothing outside the week
  can drift. The best-player tiebreaker is recomputed only where this week could affect it.
- Everything lands in one database function, `apply_stat_corrections`, which claims the
  league's current-week version - the same lock `runLifecycle` takes - so it cannot
  interleave with a deal, scheme run or finalize. **Not covered by that lock:** the
  whole-league writes that never claim (`writeServerBlob` - add / remove team, scoring,
  playoff settings - and the admin pool write) rewrite `team_totals` from what they read;
  one landing in the same second as a correction could put a total back. Narrow, and the
  same gap those writes already have against each other.
- Bench and free-agent lines (`player_week_lines`) are corrected in the same window and,
  for a scored week, no longer rewritten by the ordinary season pull afterwards.
- Screens: the word "Final" is gone from every view of a week until its Thursday 3am.
  The engine's own log text ("Week 3 final - ...") is unchanged because parity pins it; the
  Activity row shows it as "scored".
- Migration `20261213000000_stat_corrections.sql`: `periods.corrections_close_at`
  (server-owned, absent from `decompose.js`), the `stat_corrections` table (readable by
  league members, in `scripts/verify-grants.mjs`), and the function. **Needs Kyle's
  `db:push`**; without it the job logs an error per league and changes nothing.

**Parity** is untouched: nothing a live week does changed.

## The consolation group: everyone plays the playoffs (2026-12-14, OQ-46)

A rules change, Scott's. Every team is now dealt every playoff week; the bracket moves on by
fantasy score alone (a dead-level score to the higher regular-season finish), no standings
points are paid in a playoff round, the rest play for final place on added-up fantasy points,
steals are one-way, and final standings come in groups by how far a team got. Stat
corrections now reach playoff rounds and can move teams between groups, with no re-deal.

`tests/parity.test.js` still replays the artifact's regular season and its seeded bracket
exactly, and stops comparing there: from the first playoff deal the two games differ on
purpose. Nothing new is stored and there is no migration - who was in each round's bracket
is read back from the ranks a round's results carry (bracket first), and
`periods.participant_team_ids` keeps meaning the bracket. A league already in its playoffs
under the old rules starts dealing everybody from its next round.

## Sitting out keeps your spot; the line is gone (2026-12-16, OQ-39 revisited)

**Rules change, Scott's.** A Weekly league's `table_seats` now counts MEMBERS (every team
not `left`), not players a week. Sitting out keeps the spot and I'm Back goes straight to
`seated`; only leaving or a removal opens a spot, and `redeemInvite` / `addTeam` refuse a
full league. `memberIds` and `spotsOpen` are new in `src/engine/table.js`; `autoSeatIds`
now deals anybody still `waiting` front first, ignoring `table_fill`, `lobby_hold` and
`lobby_ready`. `setSeat` reads a `waiting` request as "come back in". The routes
`setTableFill`, `reorderLobby` and `setLobbyFlag` were removed with their screens.

- No migration. The columns stay; `table_fill` is still validated at creation and stored.
- Season and Last Digit leagues are untouched, and parity does not move.
- `tests/table.test.js` and the table-mode block of `tests/server.test.js` changed from
  asserting the line to asserting the new rule.

## Standings points chosen at creation; playoffs fixed at Week 1 (2026-12-20, OQ-51)

**Rules change, Scott's.** It reverses most of OQ-13 above. A Full Season league's
commissioner picks the standings ladder on the create screen - Standard (N down to 1, the
default and what every existing league keeps), By 2s (2N .. 2), Top 3 Bonus (Standard plus
+3/+2/+1) or Custom (his own numbers, one per place up to the team limit). He picks the playoffs
there too: start week (required, no default - OQ-16's trap), teams in, how they advance. He
may change either on the Commish tab until Week 1 is dealt, and then both are fixed. Before
this only the playoff start week was fixed; teams in and how they advance could change until
the bracket went live.

- `src/engine/standingsLadder.js` holds the three ladders and `cleanLadder`, the check the
  server and the screens share. `currentStandingsPointsArray` reads
  `_meta.standingsLadder`, and reads `standingsPointsOverride` ONLY when that is `custom`.
  A state with no ladder kind - the artifact's, every fixture - plays Standard and ignores
  the override exactly as before, so `tests/parity.test.js` did not move and the OQ-13
  assertions in `tests/finalize.test.js` and `tests/live.test.js` still hold.
- Migration `20261222000000_standings_ladder.sql` adds `seasons.standings_ladder`
  (`standard` / `by_twos` / `top3_bonus` / `custom`, default `standard`). Server-owned like
  `scoring_next`, absent from `decompose.js`. Renewal and the safety net copy the season row
  whole, so both carry it. **Needs Kyle's `db:push`.** Without it, a league created with
  Standard still works; one created with another ladder, and any ladder save, fails with a
  "column does not exist" error.
- New routes `setStandingsLadder` (commissioner, before the first deal, Full Season only) and
  `adminSetStandingsLadder` (Tools, any time). `setPlayoffSettings` now refuses any change
  once the season has started, except setting a start week that was never set, with the
  bracket left as it is. `createLeague` takes `standingsLadder`, `customLadder` and
  `playoffs`, all optional at the API.
- The playoff check uses `seasonOpening(ctx)` (pre-deal, nothing finalized) rather than the
  engine's `isSeasonOpening` alone, the same test `setSeasonStart` uses.
- The playoffs are held to NFL Week 14 to 18, over by Week 18, for a commissioner
  (`playoffPlanProblem`, `src/engine/playoffFormats.js`), at creation and in
  `setPlayoffSettings`; a site admin is not. The formats offered are worked out from the
  start week and bracket size (`advancementOptions`), shared by the create screen, the
  Commish tab and Tools through `src/components/playoffPicker.jsx`.
- Same day, third round: a commissioner's format must be one `advancementOptions` offers
  (no typing; admins still can). `createLeague` takes `scoring` for both poker games,
  checked by the same `cleanScoring` as `setScoring`. The scoring boxes are one component,
  `src/components/scoringFields.jsx`, shared by the create screen and the Commish tab.

## One injury pill, and the deal follows it (2026-12-20, OQ-53)

A rules change. `isPlayerAvailable` now also asks `heldOutByInjury`: an OUT or DOUBT pill,
where the pill (`injuryTag`) is the player's newest tag from the official report or the
injury news. It covers the deal, steals, redraws and the free-agent list. The pool refresh
no longer maps INA (game-day inactive) to OUT. `dealRosters` puts the injured back in at a
position too thin to deal without them. The artifact never read an injury report, and
parity states carry none, so `tests/parity.test.js` did not move. Scott asked that Kyle
be told it may need reverting - OQ-53.

## Grab Bag - Playoffs (2026-12-30, OQ-55)

A fourth `leagues.mode`, `playoffs`. The rules are `src/engine/nflPlayoffs*.js`, reached from
the shared deal / schemes / finalize by one branch each, so parity did not move.

- Rounds are ordinary `periods` of type `playoff`, numbered 1 to 4, on NFL weeks 19 to 22.
  `playoffConfig.started` stays FALSE for the life of the league: true would send every
  shared screen and check into Full Season's bracket code.
- A team's Block and Steal are one `schemes` row of type `double`. What happened is read from
  `periods.scheme_moves`, never back out of the activity log's sentences.
- Steals are planned for the whole league at once (`nflPlayoffsSteals.js`), and a move in
  `scheme_moves` may carry `swap` with `toTeamId`, or `second` with `missed`. A swap is not a
  robbery, so chat and Advanced Stats do not count it as one.
- `periods.playoff_deal` records how the round was dealt (packages or not, and each player's
  number), so a finished round is drawn as it was played.
- **Needs Kyle's `db:push`** (`20261230000000_nfl_playoffs.sql`). Without it every other game
  is untouched and creating one of these fails with an error.
- A Divisional start is `seasons.playoff_start_nfl_week = 20`: the first period is number 2
  and the format repeats its size, `[6, 6, 4, 2, 1]`, so every index still means its round.
- Write-ups are `src/recap/playoffs.js`, stored in `weekly_recaps` like a week's. The deck in
  `seasons.recap_deck` also keeps where the round began, so a corrected round rewrites the
  same way. The result email is that write-up, kind `round_result`, on the `week_dealt` switch
  and keyed on the round it is about (`20261231000000_round_result_email.sql`, `db:push`).
- Live numbers ask balldontlie for the whole postseason and pick the round by its teams and
  kickoffs, because its playoff week numbers are not the schedule's.
- `/playoffs-preview.html` in development plays a whole league in the browser with the real
  screens and the real engine.
