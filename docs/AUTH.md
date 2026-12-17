# Authentication and Authorization

How logging in works, and why it changed twice.

**Short version, as of the Phase 3 follow-up:** you sign in with your email address and a
link. There is one credential, it is a real Supabase account, and a role is a
`league_members` row. Join codes, the hand-rolled `sessions` table and our own login
rate limiter are **gone** -
`supabase/migrations/20260820000000_retire_join_codes.sql` drops them.

The history below is kept because it explains why the schema is shaped the way it is, and
because the reasoning about migrating a real league from codes is the right shape if one
is ever onboarded. Read it as the road here, not as how it works now.

---

## What was wrong (P2)

In the Artifact, `commissionerCode` and every team's `joinCode` were stored **inside the
league blob** and compared in the browser (legacy lines 2225-2247). That means:

- every visitor's browser downloaded **all** the codes;
- `isCommissioner` (line 2464) only decided what UI rendered;
- nothing stopped a client writing any state it liked.

Among friends on a private Artifact link that was a reasonable call. On a public domain
it isn't.

## What it is now

| | Before | Now |
|---|---|---|
| Where codes live | in the league blob, downloaded by everyone | hashed, in `league_secrets` / `team_secrets` |
| Who can read them | anyone who opened the app | nobody - no RLS policy, no grant, not even via the publishable key |
| Where they're checked | in the browser | in a Netlify Function holding the secret key |
| What a login returns | a boolean in React state | an opaque session token |
| What enforces the rules | UI conditionals | server-side checks on every privileged write |

### The flow

1. Someone types a code. The client POSTs it to `/api` (`loginCommissioner` or
   `loginManager`). The code is sent once, over HTTPS, and never stored client-side.
2. The function verifies it with **scrypt** against the stored hash
   (`server/auth.js`).
3. On success it creates a row in `sessions` and returns a 32-byte random token. Only
   `sha256(token)` is stored - the token itself exists solely in that browser.
4. The client keeps the token in `localStorage` and sends it as
   `Authorization: Bearer <token>` on every write.
5. Every privileged operation re-verifies the session and re-checks the role.

### What the browser can still see

Only `has_commissioner_code` and `teams.has_join_code` - booleans saying whether a code
*exists*. The login screen needs that to choose between "enter your code" and "create
the commissioner login", and the team picker needs it to show which teams are joinable.
"This league has a commissioner" is a public fact; the code is not.

### Authorization rules, now actually enforced

| Action | Who |
|---|---|
| Deal, process schemes, enter stats, lock rosters, finalize, start playoffs | commissioner only |
| Edit a lineup, submit a scheme | that team's manager (or the commissioner) |
| Everything else (read) | anyone with the link |

Asserted in `tests/server.test.js`: a manager cannot enter stats, cannot finalize, and
cannot touch another team's lineup - each returns 403 from the server, not a hidden
button.

---

## The consequence you should know about

**Join codes can no longer be read back.** They are hashed, and hashing is one-way. The
Commissioner -> Invite panel used to list every team's code; it now shows only whether a
code is set.

If someone loses their code, the commissioner sets a **new** one for that team and sends
it. That is the direct cost of taking codes out of every visitor's browser, and it is
the right trade - but it is a real workflow change, so it is called out in the UI rather
than left to be discovered.

---

## Why this landed in Phase 2 rather than Phase 3

Phase 2 needed manager writes authorized *somewhere*. The options were to trust the
client until Phase 3, or to bring the session mechanism forward. Shipping a
half-enforced write path and then hardening it later tends to mean the hardening never
quite happens, and in the meantime the app is on a public domain. So auth was done once,
properly.

---

## The path to real accounts

The schema was built so this is **additive**, not a migration.

### Already in place

- `auth.users` is Supabase's, and is **not** shadowed by a `users` table of our own -
  that is the mistake that makes real accounts a data migration later.
- Roles are a column on the session, not an inference from which code was typed.
- Every authorization decision goes through `isCommissioner()` / `canActForTeam()` in
  `server/auth.js`. Two functions, one file.

### What adding email or Google sign-in involves

1. **Turn the provider on** in the Supabase dashboard. No schema change.
2. **Add `profiles`**, keyed to `auth.users(id)`, for display name and anything else of
   ours. Never add columns to `auth.users`.
3. **Add `league_members`** - `(league_id, user_id, role, team_id)`. This is the table
   the current `sessions` row is standing in for.
4. **Accept either credential** in `verifySession()`: a Supabase JWT *or* a join-code
   session. Both resolve to the same `{leagueId, role, teamId}` shape, so nothing
   downstream changes.
5. **Migrate existing members** by invitation, not by force: a manager who is already
   holding a join code signs in with email, and the first time they do, their
   `league_members` row is created from the session they already had. Nobody is locked
   out mid-season, and the join code keeps working until they choose otherwise.

### What becomes possible afterwards

- **RLS-scoped direct writes.** Right now every write goes through the function because
  in Phase 2 there is no JWT for a policy to scope *by* - the publishable key is
  anonymous and identical for everyone. With real sessions, manager lineup and scheme
  edits could become direct writes governed by a policy like
  `team_id = (select team_id from league_members where user_id = auth.uid())`. That is
  an optimization, not a correctness fix - the function path stays correct either way.
- **Notifications.** "Rosters are dealt - submit your scheme before Sunday" needs an
  email address, which is the one thing join codes cannot give you. See OQ-6.

### What Phase 3a closed

Phase 2c shipped real authorization and left four gaps open on purpose. Phase 3a shuts
them. Each is asserted in `tests/server.test.js`, which **skips silently without a local
Supabase stack** - check the skip count before believing a pass.

- **Rate limiting on login** - `server/throttle.js`, backed by the `auth_throttle`
  table. Two buckets per attempt, and they are deliberately different controls: the
  **per-IP** bucket is a real lockout with exponential backoff (a minute, doubling,
  capped at an hour), while the **per-target** bucket (league or team) is a fixed
  few-second slowdown that never escalates. An escalating per-target lock would let
  anyone lock the real commissioner out of his own league by hammering the login - a
  denial of service an attacker would choose on purpose, and worse than a slow brute
  force. Ten failures are free; the eleventh attempt is refused with a 429 and a
  `Retry-After`. A successful login clears its buckets. The IP is hashed with a
  server-side pepper before storage, so the table is a counter and not a visitor log.

  **It fails open.** If the throttle table itself errors, login proceeds. A broken
  counter must not become an outage that locks the league out on a Sunday.

- **Rotating a team's join code now signs that team out.** `setTeamJoinCode` deletes
  that team's sessions, matching what commissioner code rotation already did. Without
  it the rotation was cosmetic: the person being removed kept a 30-day token.

- **Join code policy** - minimum 8 characters (matching `PIGSKIN_COMMISSIONER_CODE`),
  maximum 64, printable ASCII. Enforced **on set, never on verify**, so no existing code
  stops working: hashes are one-way, so there is no query that finds which live codes
  are short, and enforcing at login would sign those people out mid-season with no way
  to warn them first. The rule lives in `src/storage/codePolicy.js` because the browser
  and the server must not disagree about it. The UI states it inline rather than only
  enforcing it.

- **Session idle expiry** - 14 days, alongside the unchanged absolute 30-day cap, with
  `last_used_at` refreshed on use (coarsely, at most hourly, to avoid a write per
  request). An active manager is never signed out mid-season; an abandoned token dies
  well before the cap. A commissioner "sign out devices" action per team covers the lost
  phone, where the code is fine and only the live sessions are the problem.

## Phase 3b + 3c - accounts

The inversion begins here, and it begins **additively**. Nothing was switched over.

### The two credentials, one answer

`verifySession()` is the hinge. It accepts either a join-code session token or a
Supabase access token and resolves both to the same `{leagueId, role, teamId}`, so
nothing in `server/operations.js` knows there are two kinds of sign-in at all.

Which one a request is carrying is decided on **shape** - a JWT is three dot-separated
segments, a session token is 64 hex characters - rather than by trying one lookup and
falling back to the other, which would cost a wasted round trip on every request.

| | Join code | Account |
|---|---|---|
| Who you are | whoever holds the team's code | a person |
| Where the role lives | the `sessions` row | `league_members` |
| Verified by | scrypt hash comparison here | Supabase, then `league_members` |
| Expiry | 30 days absolute, 14 days idle | refreshes itself |

**The role never comes from the token.** Supabase says who you are; `league_members`
says what you may do. A perfectly valid account that nobody invited is correctly nobody
in this league - which is what will make multi-league safe in 3d.

Verification is delegated to Supabase rather than done locally with the JWT secret.
Checking a signature here would miss the things that matter in practice - a revoked
session, a deleted user, a rotated key - for the sake of saving a round trip.

### Migration by invitation

`linkAccount` is the whole migration, and it needs **both** credentials at once:

- the **join-code session** proves what you are allowed to be (this league, this role,
  this team). The membership is minted from the session, never from the request body.
- the **account token** proves who you are.

An account therefore cannot grant itself a role, which is the obvious attack and is
asserted in `tests/server.test.js`. It is idempotent - `unique (league_id, user_id)`
makes that a guarantee rather than a matter of getting a check-then-insert right - and it
will not rewrite an existing role, so a commissioner who happens to hold a manager's join
code is not demoted by signing in.

In the app this is one prompt, after you are already in: *"Connect your email so you do
not need the join code on every device."* It can be ignored forever. Coming back from the
magic link completes the link automatically, because pressing Connect and then opening
the emailed link is consent enough - asking again at that point would be asking someone
who has already done everything right.

**The join code keeps working afterwards.** That is asserted directly, because if it ever
stopped, this would be a forced cutover wearing an invitation's clothes. Code-as-login is
switched off only when everyone has an account, at a season boundary, never mid-season.

> **Update, 2026-08-19 - this migration will not happen.** Every league in the deployed
> database is test data and will be wiped before the app moves to its long-term domain,
> so there is no population of code-holders to migrate. Join codes are **invitations
> only**; accounts authenticate. The end state below is reached directly rather than via
> a cutover, and "at a season boundary, never mid-season" is not a live constraint for
> it. The reasoning is kept because it is the right shape if a real league is ever
> onboarded from codes.

### Who can read what

`profiles` and `league_members` are the first tables in the schema about **people** rather
than about the game, so read access is narrow: a signed-in person sees their own rows and
nothing else, and `anon` gets no grant at all. A signed-out visitor can still read the
standings; they cannot enumerate who belongs to which league.

Both policies are scoped to `auth.uid()` alone rather than asking "is the reader a member
of this league?" - that question queries `league_members` from inside `league_members`'
own policy and recurses. The app reads teams, not memberships, so nothing is lost.

Every write still goes through the Netlify function. Direct RLS-governed writes become
possible now that there are real JWTs, but that is an optimization, not a correctness fix.

## Phase 3d - invitations, and more than one league

### The inversion, completed

| | Join code | Invite |
|---|---|---|
| What it does | authenticates every session, forever | authorizes ONE join, then is spent |
| Rotating it | signs that team out | affects only future joins |
| Sharing it | is account sharing | is an invitation |
| Readable back | no, and that is a real workflow cost | moot - reissue freely |

Those last three rows are the payoff. An invite can be revoked without locking anybody
out, because it was never what kept them in.

### Why an invite code has two halves

Codes are scrypt-hashed and scrypt salts randomly, so **a hash cannot be looked up by**.
Join codes get away with this because you pick your team first and only then is one hash
checked. An invite arrives with no context at all - someone pastes a code - so its row
has to be findable.

The tempting fix, an extra fast deterministic hash to index on, would quietly make that
fast hash the weakest link and defeat the point of scrypt. So a code reads
`REFERENCE-SECRET`: the reference is public, indexed, and proves nothing; the secret is
what scrypt protects. A wrong reference and a wrong secret return the **identical** error,
or the public half becomes an oracle for enumerating live invites.

The alphabet excludes `O/0`, `I/1/L` and `U`. These get read aloud, texted, and retyped
from a photo of a whiteboard, and each of those is a support conversation waiting to
happen. It also means a character outside the alphabet is a genuine mistake rather than a
transcription artefact, so it can be rejected honestly.

### Reads are league-scoped now

Every read policy used to be `using (true)` - correct for one public league, wrong the
moment there are two. All eleven now ask one question through one `SECURITY DEFINER`
helper: may this reader see this league? Definer rights are **required**, not tidy: the
policy on `leagues` calls the function and the function selects from `leagues`, which
under caller rights is infinite recursion.

`leagues.visibility` is a checked text column, not a boolean, so a later `'listed'` state
for a public directory needs no policy change. New leagues default to `'members'`, so
forgetting to choose fails closed; leagues that already existed were set `'public'`, so
nothing changed for the league being played.

### Roles, and the one guard that matters

A role is a `league_members` row, which is what makes "commissioner of one league,
manager in another" expressible. Commissioner transfer and second commissioners are the
same act.

**The last commissioner cannot step down or be removed.** Such a league could not deal a
week, add a team, or issue an invite, and no screen in the app could repair it. Transfer
is promote-then-demote, and the guard makes the wrong order impossible.

**Since 2026-12-17 (Scott) there are no commissioner invites.** A co-commissioner is
somebody already playing, named from inside the league (`nameCoCommissioner`), and keeps
their team; a site admin can do the same for a league whose commissioner vanished
(`adminSetCommissioner`). A commissioner steps down by naming a co-commissioner, who then
invites somebody new to the outgoing commissioner's team: accepting that invite takes the
old commissioner out of the league (`handOverTeam`). `createInvite` refuses to hand over a
commissioner's own team until another commissioner exists, and an old commissioner invite
is refused at redemption. OQ-47 in `docs/OPEN-QUESTIONS.md`.

### Identity is per league

`whoami` is re-asked whenever the league in the URL changes. Resolving it once at startup
was right when there was one league and is a bug now - you would walk into a league you
had just created and be shown a login screen for it.

---

### The one role that is NOT a league role (2026-09-07)

Everything above is true with one exception, added for issue #40: **`site_admins`**.

`server/auth.js` says there is no league-independent answer to "what is this person", and
that held until something had to be edited that no league owns. `player_pool` is a single
template table shared by every league, and its 32 head-coach rows are one fact about the
NFL rather than 32 decisions each commissioner makes. Somebody has to own that list, and
it is not a role a league can grant.

```
site_admins (email primary key, note, created_at)
```

**Keyed on EMAIL, not on `auth.users(id)`,** which is the opposite of `profiles` and
`league_members` and is deliberate:

- it has to be seedable in a forward-only migration, before either person has signed in on
  that database - a `user_id` column would need a lookup against an `auth.users` that is
  empty on a fresh local stack;
- a magic link proves an **email**. That is the fact Supabase actually verified, and an
  account deleted and recreated is the same admin;
- the list is legible in the repository rather than only in a table nobody reads.

The cost, written down rather than discovered: changing your email address changes who you
are here.

**How it is enforced.** `verifySiteAdmin(db, token)` verifies the account the ordinary way
and then looks the address up. It is deliberately NOT part of `verifySession` - a site
admin is nobody in a league he has not joined, and the coaches screen is the whole of what
the role unlocks. Four operations use it (`adminWhoami`, `listCoaches`, `setCoach`,
`syncCoaches`) and every one takes an `accountToken`, like `createLeague`, because there is
no league to resolve a role against.

**The table is unreadable from a browser.** RLS is on with no policy at all, `anon` and
`authenticated` are granted nothing, and it is listed in `SECRETS` in
`scripts/verify-grants.mjs` so the hosted `GRANT ALL` default is actually checked. Not
because the addresses are secret - one is in the git log - but because "the list of people
who can edit every league" is a target and nothing in the app needs it. A client asks
`adminWhoami`, which answers **for the caller alone** and never names anybody.

`/admin` is a route rather than a league tab for the same reason the table is not
league-scoped. Anyone may type the URL; the screen asks the server.

---

### When a link does NOT work

This was the worst bug the project has had, and every piece of it worked.

A magic link that succeeds comes back with tokens in the URL fragment, and the Supabase
client picks them up. A link that FAILS comes back with an explanation in that same
fragment:

```
#error=access_denied&error_code=otp_expired&error_description=Email+link+is+...
```

The client has nothing to do with that, so it drops it. The app dropped it too. What
that looked like from a chair: tap the link in your email, land back on the sign-in
screen, and be asked for your email again. Nothing said, nothing wrong on screen. So
you ask for another link - **which cancels the one still sitting in your inbox** - and
round you go, indefinitely.

Links fail for four boring reasons, none of them visible and all of them recoverable:

- it was already used - they work exactly once;
- a newer link was requested, superseding it. This is the trap, because asking again is
  precisely what people do when one seems not to work;
- it aged out (`otp_expiry`, an hour by default);
- a mail scanner opened it first. Some corporate filters and webmail previewers follow
  links to check them, spending the token before the human ever clicks.

`src/storage/authCallback.js` reads that fragment before the client consumes it, turns
it into one sentence, and takes it out of the address bar so a reload does not resurrect
a complaint with no link left to blame. `tests/authCallback.test.js` pins it.

It is read at IMPORT time rather than when the store is built, and that is deliberate:
capturing it in `createSupabaseStore` meant capturing it during a React render, and the
reading has a side effect. StrictMode renders twice, so the first store read the error
and cleaned the URL and the second - built moments later from the cleaned URL - found
nothing. The banner then appeared for nobody, in development only.

---

### The operational dependency - READ THIS BEFORE DEPLOYING

Magic links are only as good as the email behind them, and this is the part that is not
done by code:

**`docs/EMAIL-SETUP.md` is the runbook.** In short: Resend SMTP and a verified sending
domain, the redirect allow-list, and the branded template pasted into the dashboard -
because the hosted project does not read `supabase/config.toml` or
`supabase/templates/`.

Then prove it, rather than assuming:

```bash
npm run verify:email -- you@your-address.com
```

That sends one real sign-in email and names the two failures worth naming - a 429 from
the built-in sender's throttle, and a rejected redirect URL. Both are otherwise silent,
which is why the check exists as a command rather than a paragraph.

And for where those links LAND, which is a different question and costs no email:

```bash
VITE_SUPABASE_URL=https://<ref>.supabase.co npm run verify:redirects -- https://your-site
```

The prefix is not decoration. Both scripts read `.env.local`, which `npm run dev` writes
from the LOCAL stack - so the bare command asks 127.0.0.1 about your production site and
answers, in detail, about the wrong project. `verify:email` labels which stack it is
talking to; `verify:redirects` now refuses the mismatch outright rather than reporting a
correct hosted allow-list as broken.

Site URL and the redirect allow-list are separate settings and fail differently. The
allow-list rejects an address outright; the Site URL is where the rejected are sent, is
consulted at no other time, and ships as `http://localhost:3000`. A project with a
correct allow-list therefore looks entirely healthy while carrying a fallback pointing
at a dead address on somebody else's machine.

All of it is one-time, and the same SMTP setup is exactly what OQ-6 notifications would
need - so doing it here turns "rosters are dealt, submit your scheme" into a feature
later rather than an infrastructure project.

---

### What was deliberately weak in Phase 3a - and how it ended

The first two bullets were written during Phase 3a and describe that phase's position. The
third is what actually happened to them.

- **`sessions` is hand-rolled.** It is small - a hashed token, a role, an expiry, a last
  use - and it is confined to this phase. Phase 3b/3c replaces it with Supabase Auth
  rather than growing it. The idle expiry above is maintenance on a mechanism that is
  meant to be retired, not investment in it. Hand-rolled auth that quietly becomes
  permanent is a normal way for a project like this to end up with a security problem.

- **Short codes already in the database still work**, by design - see the on-set/on-verify
  note above. **Rotating them once is an operational step at cutover**, not something the
  code can do for you. *(2026-08-19: moot for the current data, which is all test data
  and will be wiped. It applies to any real league onboarded from codes later.)*

- **`sessions` is retired.** This section described it as the piece most likely to become
  a permanent security problem, and it is now deleted along with `league_secrets`,
  `team_secrets`, `auth_throttle` and the two public `has_*_code` flags. `verifySession`
  accepts exactly one credential: a Supabase access token, resolved against
  `league_members`. `server/auth.js` no longer hashes, stores or compares a secret of our
  own; the scrypt primitives moved to `server/hash.js`, whose only consumer is invite
  secrets.

Neither weakness was worse than the Artifact's position, where the codes were simply
public - and as intended, both were resolved by the accounts layer rather than by
patching that one further.

---

## Operational notes

These describe the app as it is now. Their join-code equivalents - rotating a
commissioner code with `npm run set-code`, and the shell-quoting trap that could lock you
out of your own league - went with the mechanism, and survive as history in
`docs/MIGRATION-NOTES.md`.

### Invite codes cannot be read back either - but that no longer costs anything

`createInvite` returns the code **once**. What is stored is the public reference half and
a scrypt hash of the secret half, so there is no "show me that code again" anywhere.
`listInvites` shows a commissioner the reference and nothing else: enough to tell two
invites apart in a list, useless for getting in.

Under join codes that was a genuine workflow gap, because the code *was* the login and
losing it meant hand-editing the database. It is now a non-event - issue a new invite and
revoke the old one. Revoking deliberately does **not** sign anybody out: an invite
authorizes one join, it was never what kept you in.

### Changing who the commissioner is

There is no commissioner code to rotate. Commissioner is a `league_members` row, and
**Commissioner -> Members** promotes and demotes. Transfer is promote-then-demote, and
the server refuses to remove the last commissioner - such a league could not deal a week,
add a team, or issue an invite, and no screen in the app could repair it.

### The way to lock everyone out is now email, not shell quoting

Magic links are the only credential, which makes the mail path the single point of
failure: if it breaks, nobody signs in, including the commissioner. So the checks are
operational rather than optional.

```bash
npm run verify:email -- you@example.com
```

`npm run verify:redirects` checks the allow-list alongside it. Both read `.env.local`,
which `npm run dev` points at your LOCAL stack - so both are careful about which project
they are describing. `verify:email` names it on every run (`LOCAL - mail is captured, not
sent` / `HOSTED - this sends real email`), and `verify:redirects` outright refuses to
report on a local auth server while being asked about a production site, because a
confident report about the wrong project is worse than no report at all.
`docs/EMAIL-SETUP.md` has the setup; `docs/MIGRATION-NOTES.md` has why that refusal
exists.

### What the landing page offers, and why it no longer has to know anything

Nothing about a league's credentials is public any more, because there are none to be
public about. `LandingScreen` shows the same three doors to every visitor - **Sign In**,
**I Have An Invite Code**, **Create A League** - and what you can reach afterwards comes
from your `league_members` rows, resolved server-side by `whoami`.

The two public booleans that used to drive that choice, `leagues.has_commissioner_code`
and `teams.has_join_code`, were dropped in
`supabase/migrations/20260820000000_retire_join_codes.sql`. They existed so the login
screen could pick between "enter your code" and "create the commissioner login" without
being able to read a secret. With one credential and no per-league codes, there is no
longer a question to answer.
