# Handoff: league chat (OQ-49) - for Kyle

Scott, 2026-12-17. Branch `scott/league-chat`, one commit plus this note. What it is, what it
needs from you, and in what order.

## What it is

A Chat tab in every game (Full Season, Weekly, Last Digit), members only:

- a normal group chat, with game moments (a deal, a steal, a player passing 20) drawn as
  cards - worked out from the league in the browser, **never stored**;
- "trash talk": a fixed list of 16 moves fired at a team or @Everyone, 3 a day, plus 4
  revenge moves that unlock when a player stolen from you scores under 5;
- player chatter: tap a player for who has had him this season and comments on him;
- a word list that refuses slurs (not swearing), Report -> a new admin console
  **Chat Reports** tab, per-device Mute, and the commissioner's Delete.

Nothing in the game reads a message. Full decisions: `docs/OPEN-QUESTIONS.md`, OQ-49.

## What it needs from you

**One migration: `20261219000000_league_chat.sql`.** Additive - two new tables and one
function, nothing existing touched.

| | |
|---|---|
| `chat_messages` | SELECT to `authenticated` only, through a members-only policy (`pp_is_league_member`, new, security definer) - **not** `pp_can_read_league`, which lets a public league's visitors in. No browser write; `server/chat.js` writes with the secret key. Added to the `supabase_realtime` publication so an open Chat tab hears new messages. Listed under `ACCOUNT_TABLES` in `scripts/verify-grants.mjs`, so `verify:grants` checks anon gets nothing. |
| `chat_reports` | Server-only, like `feedback`. In `SECRETS`. |

It was numbered `20261217000000` until this note - the same number as the renewal branch's
`20261217000000_renewal.sql`, which would have collided in `schema_migrations`. Renumbered
before either merged. **Renumbered again on 2026-12-19, to `20261219000000`**, when #176
was pushed and merged first: the hosted database then already had `20261218000000`, and
Supabase refuses a migration numbered before the newest one applied. The same day it gained
a last section that adds `chat_messages` to OQ-48's saved copies (and lists `chat_reports`
as kept), because the safety net's own test fails on any league table it does not copy.

**Realtime.** First feature that leans on Realtime for something people sit and watch. One
channel per open Chat-capable screen (all league screens, for the red count), filtered to
the league. Worth a glance at the project's Realtime connection limit for the plan you are
on. If it is ever a problem, the tab still works: it re-reads every 3 minutes without it.

**Server calls.** Each open league screen calls `chatFeed` once on load, after each new
message, and every 3 minutes. Netlify function invocations go up accordingly.

## Order

1. **`npm run db:push`** (runs `verify:grants` after). It applies every pending migration
   in one go - see below.
2. **Merge** the pull request. Netlify rebuilds the site a minute or two later.

The other order is safe too, just uglier for a minute: merged without the migration, the
Chat tab says "Chat did not load" and nothing else on the site changes. Merged code never
depends on the migration for anything outside chat.

## What else is pending on the database

`db:push` applies everything the hosted database is missing, so this is one command, not
one per feature. As of 2026-12-19:

| Migration | Where | Status |
|---|---|---|
| `20261215000000_player_profiles.sql` | main | applied (checked 2026-12-19) |
| `20261216000000_feedback.sql` | main | applied (checked 2026-12-19) |
| `20261217000000_renewal.sql` | main (#176) | applied 2026-12-19 |
| `20261218000000_league_snapshots.sql` | main (#176) | applied 2026-12-19 |
| `20261219000000_league_chat.sql` | `scott/league-chat` | pending |

`db:push` only pushes files in the checkout you run it from, so run it from a checkout with
the branches you mean to ship merged in - or once per branch, right before each merge.
`npx supabase migration list` shows which the hosted database already has.

## Tested

`npm test`: 1379 passed, 65 files, none skipped (two new: `tests/chat.test.js` pure rules,
`tests/chatDb.test.js` against the local stack - membership, RLS on both tables including
the browser read for Realtime, the 3-a-day limit across the league's midnight, return fire,
revenge, Delete, Report and the admin route). Driven by hand in the local app at phone size,
Realtime delivery included.
