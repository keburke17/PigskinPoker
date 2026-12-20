# Deployment

How Pigskin Poker gets from this repo onto the internet, written for someone who has
never deployed a site before. Every step below has actually been run, and the
troubleshooting section lists the things that really went wrong rather than a guess at
what might.

---

## What the live setup is

Three services, each doing one job:

| Service | Holds | Costs |
|---|---|---|
| **GitHub** | The code | Free |
| **Netlify** | The website, plus one server-side function | Personal plan, $9/mo (credit-billed - see "Usage and plan headroom") |
| **Supabase** | The database | Free tier |

Netlify watches GitHub. Push to `main` and it rebuilds and republishes automatically.
Supabase is separate - **pushing code never changes the database**, and that is
deliberate.

Current deployment:

- Site: <https://www.week2week.games>
- Supabase project ref: `wzzrxoslcwpyopdvvxmn`
- Repo: <https://github.com/keburke17/PigskinPoker>

The site moved to `www.week2week.games` on 2026-12-19. Worth knowing before touching DNS:

- **`week2week.games` is registered at Squarespace and its DNS is there too.** `www` is a
  CNAME to `pigskinpoker.netlify.app`; the bare domain is an A record to `75.2.60.5`,
  Netlify's load balancer, because Squarespace refuses an ALIAS while DNSSEC is on. `www` is
  the primary and Netlify sends the bare domain to it. If Netlify ever changes that
  address, the A record has to be changed by hand.
- **`pigskin.ballsohard.org` 301s here**, by a rule in `netlify.toml`, except `/unsubscribe`
  and `/api`, which it still answers - the comment there says why.
- **Email did not move.** Sign-in links still come from `mail.ballsohard.org` and league
  mail from `notify.ballsohard.org`, so **`ballsohard.org` must stay registered**.

From the first move, off `pigskinpoker.netlify.app` on 2026-08-20:

- **`ballsohard.org` is served by Cloudflare** (`sunny`/`gabriel.ns.cloudflare.com`),
  whatever any registrar panel shows you. `dig +short NS ballsohard.org @8.8.8.8` is the
  only authority on that. The old address is a CNAME on `pigskin` pointing at
  `pigskinpoker.netlify.app`, and it must stay **DNS only (grey cloud)**: proxied,
  Cloudflare terminates TLS itself, Netlify's certificate challenge never completes, and
  a "Flexible" SSL mode adds a redirect loop that reads as an application bug.
- **`pigskinpoker.netlify.app` 301s here**, but only because `netlify.toml` says so.
  Setting a primary domain did not do it: Netlify's project stays "always accessible at a
  netlify.app subdomain" and answered 200. Two live origins would have meant two session
  stores, since `localStorage` is per-origin - somebody arriving by an old bookmark signed
  in there separately, never told the address had changed. The rule is first in the file,
  above the SPA fallback, and the comment there explains why. **The netlify.app entry
  stays in the Supabase allow-list regardless**: the auth server decides whether to honour
  a sign-in link before any browser redirect happens.

---

## The one thing to understand first

**The browser and the server use different keys, and mixing them up is the one mistake
that matters.**

- The **publishable key** ships inside the JavaScript every visitor downloads. It is
  public on purpose. Row Level Security is what makes that safe: with it, a visitor can
  read what the league is meant to see and write *nothing*, anywhere.
- The **secret key** bypasses Row Level Security completely. It lives only in Netlify's
  environment variables, is read only by the server-side function, and must never reach
  a browser.

Vite (the build tool) will copy any environment variable starting with `VITE_` into the
browser bundle. That is why the secret key is named `SUPABASE_SECRET_KEY` with **no**
prefix. Renaming it to `VITE_SUPABASE_SECRET_KEY` would silently publish full
read/write access to your database to every visitor, and the app would keep working
perfectly, so nothing would look wrong.

`tests/bundle.test.js` fails the build if any secret reaches the client.

---

## First-time setup

### 1. Supabase project

Create one at <https://supabase.com/dashboard>. Note the **project ref** - the random
string in the project URL, e.g. `wzzrxoslcwpyopdvvxmn`.

Connect this repo to it:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref YOUR_PROJECT_REF
```

Linking writes `supabase/.temp/project-ref`, which is git-ignored - so linking is
per-machine and never travels through GitHub.

### 2. Create the tables

```bash
npm run db:push
```

**Use `npm run db:push`, not `npx supabase db push`.** It runs the push and then
`verify:grants`, because the check afterwards is not optional and must not depend on
anyone remembering it - see "Hosted defaults differ from local" below. If it reports a
problem, the push still happened; fix it with a follow-up migration.

This applies everything in `supabase/migrations/` and records what it applied, so next
time only new files run. It creates the tables and **no data**.

`supabase/seed.sql` is *not* run by `db push`. That file is the local demo league, and
it refuses to run against a database holding real data.

### 2b. Email - REQUIRED, it is the only way anybody signs in

Magic-link sign-in needs SMTP configured on the hosted project, and it is a dashboard
job rather than a migration. **`docs/EMAIL-SETUP.md` has the steps.**

This is not optional, and it is not a feature that degrades gracefully: without working
email **nobody can get in at all**, including you. The built-in sender throttles silently
rather than erroring, which fails in the way nobody notices until someone is locked out.

Do it before step 3 - you cannot create a league without signing in first. Then prove it
rather than assuming:

```bash
npm run verify:email -- you@your-address.com
```

### 3. Create the league - in the app, not from a script

The database now has tables but no leagues. **There is no bootstrap step any more.**

Open the deployed site, sign in with your email, and press **Create A League**. Whoever
creates it is its commissioner, and everybody else joins through
**Commissioner -> Invite**.

There used to be a `npm run bootstrap` script here, which created the league and set a
commissioner code before anyone could claim it. That existed to close a land-grab: the
Artifact let the first person to type a code become commissioner, which is fine behind a
private link and a free-for-all on a public URL. With league creation tied to an account
there is no window to close - the creator is the owner, and an account nobody invited is
nobody in anyone else's league.

### 4. Netlify

New site -> import from GitHub -> pick the repo. **Take the build settings as offered**;
they come from `netlify.toml`:

| Setting | Value |
|---|---|
| Branch | `main` |
| Base directory | *(empty)* |
| Build command | `npm run build` |
| Publish directory | `dist` |
| Functions directory | `netlify/functions` |

Node 22 is pinned in `netlify.toml`, so it does not need to be set here.

Then add four environment variables (Site configuration -> Environment variables):

| Variable | Value | In the browser? |
|---|---|---|
| `VITE_SUPABASE_URL` | `https://YOUR_REF.supabase.co` | Yes - fine |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` | Yes - fine |
| `SUPABASE_URL` | the same URL again | No |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | **No - never add `VITE_`** |

Both keys are in the Supabase dashboard under **Settings -> API Keys**.

`VITE_LEAGUE_NAME` is optional and usually best left unset. With one league the app
finds it automatically; setting it creates a string that has to match exactly.

Deploy. The build works even with no environment variables set, so a first build that
runs before you have saved them will not fail - the site would just refuse to start at
runtime until they are there.

---

## Verifying a deploy

In this order, because each failure looks different:

1. **The build log.** The likeliest failure is the function, which imports from
   `../../server` and `../../src` - outside its own directory.
2. **Load the site.**
   - Login screen -> working.
   - *"No league here yet"* -> the database is fine, step 3 was not run.
   - *"...is not configured"* -> an environment variable is missing; the message names it.
3. **Sign in** with your email and open the link. This is the real test: it exercises
   the mail provider, Supabase Auth, the function and the secret key together.
4. **Add a team.** This exercises the privileged write path.

An attacker's-eye check, using the public key from your own shipped bundle:

```bash
curl -s "https://YOUR_REF.supabase.co/rest/v1/invites?select=*" -H "apikey: YOUR_PUBLISHABLE_KEY"
```

```bash
curl -s "https://YOUR_REF.supabase.co/rest/v1/site_admins?select=*" -H "apikey: YOUR_PUBLISHABLE_KEY"
```

Both must return a `42501` permission error. If either returns data, stop and fix it
before anyone uses the site. These are the two SECRETS-class tables - `invites` holds
hashed invitation secrets, `site_admins` holds the list of people who can edit every
league's head coaches - and both are what `npm run verify:grants` checks structurally.

---

## Routine operations

### Changing the code (frontend or function)

```bash
git push origin main
```

Netlify rebuilds automatically. Nothing happens to the database.

### Changing the database schema

Write a new migration in `supabase/migrations/`, test it locally, then:

```bash
npx supabase db reset && npm test
```

```bash
npm run db:push
```

**Migrations are forward-only.** Never edit one that has already been applied - add a
new one. `db:push` runs `verify:grants` for you, because a newly created table is born
with permissive grants on hosted Supabase and that is not a thing to leave to memory.

**`db:push` does not touch your local database.** The reset above is not a formality: it
is the only thing that puts the migration into the stack your tests run against. The same
applies to a migration you did not write - after pulling a branch that adds one, `npm run
dev` applies whatever your local database is missing, or `npm run db:reset` rebuilds it.
Skip that and every query touching the new columns fails with "column does not exist",
which arrives as a page of failing assertions rather than one obvious error.

**If your migration adds a table that must be unreachable from a browser**, add its name
to `SECRETS` in `scripts/verify-grants.mjs` in the same change. The verifier only checks
the tables it is told about, so a new secret table it does not know about passes
silently - which is the one case where a green check would be actively misleading.

### Changing who the site admins are

There is no screen for this, deliberately - a two-row table that grants authority over
every league is not something to put a button on. It is a row in `site_admins`, added
through the Supabase SQL editor or a new migration:

```sql
insert into site_admins (email, note) values ('lowercase@address.com', 'who this is')
  on conflict (email) do nothing;
```

**Lowercase, or it silently does nothing** - `verifySiteAdmin` compares exactly and the
check constraint will reject anything else, which is the failure you want rather than an
admin who can never sign in. Removing one is the matching `delete`; it takes effect on
their next request, since the role is looked up per call and never carried in a token.

The list is seeded by `20260907000000_site_admins.sql`, so a migration is the better route
if the change should reach a database rebuilt from scratch. And note what admin does NOT
grant: it is not a role in any league. A site admin who is not a member of your league
still cannot see it, and the head-coach screen is the whole of what the role unlocks.

### Changing who the commissioner is

There is no commissioner code to change. Commissioner is a `league_members` row:
**Commissioner -> Members** promotes a second one, and demotes the first. Transfer is
promote-then-demote, and the server refuses to remove the last commissioner - a league
without one could not deal a week, add a team, or issue an invite, and no screen in the
app could repair it.

### Taking a backup

```bash
npm run db:backup
```

Three timestamped files into `backups/` (git-ignored): the schema, every row in
`public`, and the `auth` schema's accounts. It dumps the **linked** project, so there is
no second place to configure a target.

**This is now the only backup there is.** Until 2026-09-07 there was a second one in
the app - Commissioner -> Backup -> Download Backup (JSON) - whose selling point was that
a commissioner could take it and restore it with no tools and nobody's help. It was
removed (OQ-7): it serialized the browser's view of one league, so it carried neither
pending schemes nor any past week's rosters and stat lines, and it had nothing to say
about the accounts, memberships, invitations or site admins either. This covers all of it.

**Which means the schedule matters more than it did.** Take one weekly, and take one
**before anything irreversible** - a migration, a wipe, a restore.

The `auth` dump holds credential material and every member's email address. The script
refuses to run if `backups/` has stopped being git-ignored, and it asks git rather than
trusting the `.gitignore` file to still say what it says today.

### Wiping the database

The one-time cutover from "everything in there is test data" to "everything in there is
a season people are playing".

```bash
npm run db:backup
```

```bash
SUPABASE_URL=https://YOUR_REF.supabase.co SUPABASE_SECRET_KEY=sb_secret_... npm run db:wipe
```

It shows every league, account and finalized week it is about to destroy, then asks you
to **type the project ref** - so a wipe cannot be confirmed by a reflex `y`. `--dry-run`
stops after the inventory. `--keep-accounts` leaves `auth.users` alone.

It deletes `leagues`, and the ON DELETE CASCADE takes the rest: seasons, teams, players,
periods, rosters, stats, schemes, results, events, memberships, invitations. It leaves
two things on purpose:

- **`site_admins`** is keyed on email, not `user_id`, so deleting the accounts demotes
  nobody. Sign in again and you are still an admin.
- **`player_pool`** is the template a new league is *copied* from. It is repo state that
  a migration built, not league data.

**Then, in the new league, press Refresh Player Pool before dealing Week 1.** Creating
a league copies `player_pool` as it stands, and it holds the depth charts as of the day
`20260829000000_pool_template_from_feed.sql` was generated - stale by definition.
**Commissioner -> Player Pool -> Refresh Player Pool** reconciles that league against the
live feed in one button: adds, retires, and updates injury status. It is only permitted
in `pre-deal`, so it has to happen before the first deal.

Regenerating the **template** is a separate and optional job. It changes nothing about a
league that already exists - it only affects leagues created afterwards - so it is worth
doing at some point for hygiene and is not on the critical path:

```bash
PIGSKIN_FEED=live npm run pool:sql:feed
```

```bash
npm run db:push
```

That writes a **new** migration - never edit an applied one - and `db:push` runs
`verify:grants` for you. `PIGSKIN_FEED=live` is not optional: with `.env.local` pointing
at the local stack, the generator would otherwise read the recorded fixture and bake a
snapshot of last month into the migration.

#### Why not `supabase db reset --linked`

It rebuilds the hosted schema from the migrations, which sounds more thorough and is
more dangerous:

- It runs `supabase/seed.sql` unless you remember `--no-seed`, and on a database it has
  just emptied the seed's own safety guard passes - so the obvious invocation plants the
  six-team **demo league** into production and reports success.
- Rebuilding-from-migrations is already proven daily. `npm run db:reset` does exactly
  that locally and `npm test` runs against the result. There is nothing left to learn
  from doing it to the live project.
- It re-creates every table, and on hosted Supabase a new table is born with `GRANT ALL`
  to `anon`. That is the failure `20260818020000_revoke_default_grants.sql` exists for.
  Deleting rows cannot reintroduce it; recreating tables can.

The schema is not the thing that is wrong. The data is.

### Rolling back

- **The site:** Netlify -> Deploys -> pick a previous deploy -> "Publish deploy".
  Instant, no rebuild.
- **The database:** there is no undo. Restore from `npm run db:backup`'s most recent
  dump, or - for one league gone wrong - from the commissioner's JSON export, which is
  faster and far safer. Supabase's own daily backups are a paid-plan feature; on the
  free tier **Database -> Backups has nothing in it**, so the only backup of this project
  is one somebody took. This is why schema changes get tested locally first.

Rolling the site back does **not** roll the database back. If a deploy included a
migration, rolling back the site leaves the new schema in place - usually fine, since
the schema only ever adds things.

---

## Troubleshooting

These all actually happened.

### "No league here yet"

The database is reachable and empty. Sign in and press **Create A League** (step 3).

### "Pigskin Poker is not configured: ... is missing"

A Netlify environment variable is missing or misspelled. The message names it. Fix it
and **redeploy** - environment variables are read at build time for `VITE_` ones.

The app deliberately refuses to start unconfigured, in every build. There used to be an
in-memory demo league to fall back on, which would have deployed a site that looked
completely healthy - six teams, standings, a week in progress - but was a throwaway copy
in each visitor's tab that saved nothing.

### Nobody can sign in, and no email arrives

Email IS the login now, so this is a total outage rather than an inconvenience. Work
through `docs/EMAIL-SETUP.md`, then prove it:

```bash
npm run verify:email -- you@your-address.com
```

That names the two failures that are otherwise silent - a 429 from the built-in sender's
throttle, and a rejected redirect URL.

### Someone signed in but sees "no leagues"

Signing in proves who they are; it does not make them a member of anything. They need an
invite from **Commissioner -> Invite**. An account nobody invited being nobody is the
behaviour, not a bug.

### Hosted defaults differ from local

A hosted Supabase project grants `ALL` on every newly created table to `anon` - the role
the public key uses. The local stack does not, so this is invisible until the first
`db push`.

Row Level Security still denied every row, so nothing was exposed - but the second layer
of defence was gone. Migration `20260818020000` revokes those grants explicitly.

**This is why `npm run verify:grants` exists, and why `npm run db:push` runs it for
you.** Unit tests cannot catch it: the environment with the problem is not the
environment the tests run in. Pushing with `npx supabase db push` directly skips the
only check that would notice - which is exactly how it got missed the first time.

---

## Free tier notes

- **Projects pause after about a week of inactivity.** Invisible during the season,
  relevant in March. Resuming is one click in the dashboard. The first person back gets
  an error rather than a spinner, so do not panic - no data is lost. (The hourly
  scheduled jobs query the database all year, which probably counts as activity - not
  verified, so do not rely on it.)
- Netlify free tier is generous for a dozen people. Function cold starts add roughly a
  second to the first request after a quiet period, which is why the app updates the
  screen optimistically and saves in the background.

### Usage and plan headroom - snapshot 2026-12-19

Read off the Supabase dashboard (Kyle, 2026-12-19), mid-season, with league chat (#177)
and renewal (#176) not yet merged. A reference point for deciding when to pay, not a
live figure - re-read the dashboard before acting on it.

**Supabase - Free plan, well inside every quota:**

| | Used | Free limit | Pro ($25/mo) includes |
|---|---|---|---|
| Database size | 40 MB | 500 MB | 8 GB, then $0.125/GB |
| Egress | 0.24 GB | 5 GB | 250 GB, then $0.09/GB |
| Cached egress | 0 | 5 GB | 250 GB, then $0.03/GB |
| Monthly active users | 0 (as shown) | 50,000 | 100,000, then $0.00325/MAU |
| File storage | 0 | 1 GB | 100 GB |
| Realtime peak connections | 1 | 200 | |
| Realtime messages | 4 | 2,000,000 | |
| Edge Function invocations | 0 (we use Netlify) | 500,000 | |
| Log ingestion | 0.03 GB | 1 GB | |

**What Pro would actually buy us, in order of how much it matters here:**

1. **Daily backups, kept 7 days.** Free has none - `npm run db:backup` is the only copy
   of anything, it is manual, and since OQ-18 / OQ-48 leagues can be deleted. This is the
   strongest reason to upgrade, and it is not about usage at all.
2. **No pausing** after a week idle (the March problem above).
3. Email support and 7-day log retention.

Nothing in the usage table forces an upgrade. Free also limits an organization to two
active projects.

**Estimates for what is coming:**

- **League chat (#177).** Realtime counts one connection per open browser tab (the league
  and chat channels share a socket), and one message per chat line per member watching
  when it lands. A busy 12-team league - 50 lines a day, ~3 people watching - is roughly
  200 messages a day, 6,000 a month; the free 2M covers ~300 such leagues. The 200
  concurrent connections means 200 people with a league open at the same moment.
- **The Netlify side of chat is the one to watch.** Each open league screen calls
  `chatFeed` on load, after each new message, and every 3 minutes - about 20 function
  calls an hour per open tab, typing or not. 50 people with a league open an hour a day is
  ~30,000 calls a month. If that bites, skip the 3-minute re-read while Realtime is
  connected.
- **Netlify's scheduled jobs are a fixed floor**, before anyone opens the site:
  `live-stats-scheduled` every minute (~43,000 runs a month, most of them two small
  queries), plus four hourly jobs and the 3-hourly stats pull (~3,100). On the credit
  plan below these show up as Compute, not as a count against a limit.
- **Renewal's saved copies (#176)** are full JSON copies of a league kept 400 days - the
  first thing likely to move Database size noticeably, still far from 500 MB at this
  number of leagues.

**Netlify - Personal plan ($9/mo, 1,000 credits), credit-billed.** Cycle Nov 26 - Dec 26,
read 2026-12-19 (23 days in):

| | Credits | Note |
|---|---|---|
| Production deploys | 885 | 59 deploys - **about 15 credits each** |
| Compute | 103.9 | functions, scheduled jobs included |
| Web requests | 10.9 | 54,729 requests |
| Bandwidth | 2.9 | |
| **Total** | **1,002.8** | plan credits exhausted on day 23 |

**Deploys are the cost; running the site is not.** Running costs come to ~150 credits a
month. At the December pace (~77 deploys a month, ~1,300 credits) Personal does not cover
it; Pro ($20/mo, 3,000 credits, unused credits roll over one month, larger tiers $33 for
5,000 up to $126 for 20,000) covers ~190 deploys a month. Once development slows to
maintenance (~10 deploys a month, ~300 credits) Personal is ample - it fits ~55.

**When the plan credits run out, production deploys stop** - the site stays up on a small
separate allowance of "operational credits", but a merge to `main` is not published until
credits are added or the cycle resets. That happened on 2026-12-19. If a merge does not
appear on the live site, check the credit balance before debugging the build.

Cheapest lever: batch merges - three PRs merged together are one deploy. Skipping builds
for docs-only changes is not worth it: 2 of December's 52 merges were docs or tests only.
On 2026-12-19 Kyle bought $10 of credits to get deploys moving again before the reset.

**Build trend, Sep 20 - Dec 19** (Netlify's builds charts, read by eye - broad shape only):

- **Builds a day have roughly doubled since October.** October was mostly 1-6 a day with
  odd peaks near 10; late November and December run 5-15 on a working day, peaking at
  ~18 (Dec 17). These counts include deploy previews - every push to an open pull
  request - which is why they run well above production deploys (59 in the Nov 26 - Dec 19
  cycle). Only production deploys show up as credits in the breakdown above.
- **Build minutes stay small**: 1-5 minutes on an active day, never above ~8, because one
  build takes well under a minute. Minutes are not what costs credits here; the flat
  per-production-deploy charge is.
- So the curve to watch is production deploys per month, which tracks how fast Scott is
  shipping. A quiet month after the season should look like the left of this chart.

**Resend - Free plan, and the tightest limit we have.** Read off its dashboard by Kyle,
2026-12-20:

| | Used | Free limit | Pro ($20/mo) includes |
|---|---|---|---|
| Emails this month | 12 | 3,000 | 50,000, then $0.90 per 1,000 |
| Emails today | 12 | 100 | no daily limit |
| Domains | 2 (`mail.` and `notify.`) | 3 | 10 |
| Data retention | | 30 days | |

- **The 12 for the month is not a typical month.** It equals the day's count, so the
  monthly counter looks to have just reset. Read it again in mid-January for a real figure.
- **The daily 100 is the one to watch, not the 3,000.** Sign-in links and league email
  share it, so a busy day of league email can stop people signing in - see
  `docs/EMAIL-SETUP.md`.
- **The "leagues are open" email on June 1 is the likeliest thing to hit it**
  (`server/news.js`, #188). It sends up to 40 an hour, so a list near 100 people can use
  the whole day's allowance in three hours. It also marks each person as sent BEFORE
  sending, so anyone refused for being over the limit is not tried again that year. Before
  June 1, check the list size on the admin console's Traffic tab: if it is anywhere near
  100, take Pro for that month or have the job send fewer a day.

**balldontlie - ALL-STAR, $9/mo, since 2026-12-19** (was GOAT, 2026-12-02 to 2026-12-19; Kyle
moved it down). Its key drives the live in-game numbers (`live-stats-scheduled`) and
the unofficial injury news line (`server/injuryNews.js`). The code calls three endpoints -
`/games`, `/stats` and `/player_injuries` (`server/feed/balldontlie.js`) - and all three
are on ALL-STAR, so **nothing changed on the site**. What GOAT added and we no longer
have: practice days on the news line (`player_designations`) and depth charts, neither of
which the code reads; and 600 requests a minute instead of ALL-STAR's 60. A full Sunday
slate is ~10 a minute plus the hourly injury list, comfortably inside 60, and the client
paces itself by the rate-limit headers either way. Below ALL-STAR, live stats stop: the
job logs "balldontlie refused the key" each minute a game is on.

---

## Not safe yet

Read before running a league you care about on a public URL:

- **Sign-in rate limiting is Supabase's**, not ours. `[auth.rate_limit]` in
  `supabase/config.toml` documents the local values; the hosted project's live in the
  dashboard. Our own login endpoint and its throttle were retired with join codes.
- **Anyone with the URL can read the league** - by design, matching the original, but the
  URL is now guessable rather than a private link.
