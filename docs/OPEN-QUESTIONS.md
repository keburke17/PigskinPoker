# Open Questions

Decisions that are **yours**, not mine. Two kinds:

- **OQ-1 .. OQ-9** - things the artifact sandbox forced, which are now genuinely open for
  the first time. The code cannot tell us whether these were choices or workarounds.
- **OQ-A .. OQ-G** - places where the code and the written rules disagree, or where the
  behaviour is surprising. Per the ground rules I have **changed none of these**. They are
  written down and waiting on you.

Each has a recommendation so you have something to say yes or no to.

> **Answered 2026-08-17:** OQ-1 **yes, decompose** (with standard web conventions) /
> OQ-2 **yes, seasons** / OQ-4 **manual entry was the only option - treat it as a stopgap** /
> OQ-9 **yes, public once resolved** / OQ-A **deferred to the original designer**.
> OQ-B **provisionally yes, confirm with him**. OQ-8 **checked in Phase 1 - see below**.
> **OQ-10 (one league or many?) is newly open** and shapes Phase 3.
> The rest are still open and cost nothing to change.
>
> **Answered 2026-08-19, scoping Phase 3:** OQ-10 **yes, multi-league** - and league
> ownership lands *with* accounts, not after them. OQ-5 **both**: real accounts become the
> credential, and invite codes stay as *invitations* rather than logins. The commissioner
> code is confirmed a testing artefact and retires with league creation.
> **The season archive (OQ-2's other half) is held for the original designer**, not built
> this phase. See `docs/PHASE-3-PLAN.md`.
>
> **Answered 2026-08-28, scoping Phase 4 with Scott:** OQ-4c **yards and touchdowns split
> into passing / rushing / receiving**, each with its own customizable rate - and OQ-4b
> **the pool was typed out of necessity; rebuild it from live NFL starters**. Both are
> recorded in full below and planned in `docs/PHASE-4-PLAN.md`. **OQ-4c is a real rules
> change**, the first in the port; nothing already on the board moves.
>
> **Answered 2026-09-06 by Scott - the standing agenda, cleared.** OQ-A **yes, the sixth
> tiebreaker applies**, built the same day: the first change to how standings are decided
> since the port. OQ-B **confirmed** - Block protects one of your own players from being
> stolen, nobody else's. OQ-C **confirmed** - weekly ties use the same tiebreakers as the
> standings, which is what the code already does. OQ-D **confirmed** - the Coach is part of
> your roster, so he can be your best player. OQ-E **confirmed** - keep the guard. The
> **season archive is tabled**, not declined: he likes it, and wants the smaller cleanups
> done first. Two Phase 4 questions closed, and **one new request opened - the pool should
> refresh itself at the weekly rollover** rather than waiting to be pressed. See
> `docs/PHASE-4-PLAN.md` section 8.
>
> **Answered 2026-09-07 - OQ-14, the weekly cycle on a clock.** Scott asked for rosters
> dealt automatically on Tuesday morning and schemes processed at 3am Thursday "just how
> waivers would process in real fantasy football". Built as **two per-league switches,
> both defaulting to off**, so nothing moves until a commissioner turns it on. This is
> the boundary `CLAUDE.md` protects, so it is recorded as a decision rather than as a
> feature: the two things it changes about playing in the league - a real scheme deadline
> and an unattended finalize - are written out in full below, along with two defaults
> chosen rather than asked for. **The honest gap is that nobody is notified** (OQ-6).
>
> **Answered 2026-09-07 by Scott - two rules changes, both his own.** **OQ-15: scoring
> carries decimals.** A yard now counts for the fraction of a point it is worth, so 58
> rushing yards is 5.8 rather than 5, and the split categories stop throwing away every
> partial ten twice over. **OQ-16: the playoffs start themselves** at an NFL week the
> league nominates, and the Start Playoffs button is gone - it could not survive the
> weekly cycle running on a clock, which would deal week 16 rosters to teams that had
> already missed the cut. Both are recorded in full below. Finished weeks do not move:
> decimals apply to the split scoring path only, and every line recorded before the
> 2026-08-28 split still scores exactly as it did.

> **Answered 2026-09-08 by Kyle - OQ-13, the standings ladder stops being a setting.**
> "Per discussion - should just stick with a simple reverse ladder for reg season scoring;
> if X teams in league, winner gets X points and 2nd place getting one less and so forth."
> That is the third option below, taken part-way: the ladder is now fixed in the engine at
> `teamCount .. 1` and the Standings Cfg tab is gone, but `standingsPointsOverride` stays
> in the state shape and in the database, unread. Nothing about any existing league moves,
> because no league ever changed the default. In its place the Scoring tab opens with a
> plain-English explanation of how a week becomes standings points.
>
> **Reversed in part 2026-12-20 by Scott - OQ-51.** The ladder is a choice again, made when
> a Full Season league is created (Standard, By 2s, Top 3 Bonus or Custom) and fixed from the
> first deal. Standard is still the default.

---

## Part 1 - Constraints that are gone

### OQ-1. What are the entities, now that one blob is no longer forced? **[ANSWERED: decompose]**

A single JSON blob under one key was the only shape a key-value store allowed. It was never
a data-modeling decision.

**Recommendation: decompose into real tables.** Not for tidiness - because a whole-league
write is *what causes* the silent-clobbering bug (P1). Two people editing different things
should not be able to conflict at all, and under one blob they always do. Full reasoning in
`DATA-MODEL.md` section 1. This is the hardest decision to reverse later, which is why it
is the one I most want you to actually read.

### OQ-2. Should past seasons exist? **[ANSWERED: yes]**

Today `CommResetPanel` (line 2028) is the only way to start a new year and it destroys the
league: standings, results, activity log, all of it. Nothing archives. That is invisible in
the current design only because it was impossible.

**Recommendation: add a `seasons` table now**, and turn "Reset League" into "Archive this
season and start a new one." Last year's champion stays on the wall, and season-over-season
records become possible. Nearly free today; effectively unrecoverable once a second year has
been played on a season-less schema, because the first year is already gone by then.

**Half delivered, and the other half is no longer a rename (2026-09-08).** The `seasons`
table shipped. The archive did not, and **Reset League was removed on 2026-09-08** - see
OQ-18's follow-up - so there is nothing left to rename. That is deliberate rather than a
loss: Reset was the wrong shape for this job, because the whole point of an archive is that
last year survives and Reset threw it away. `archiveSeasonAndStartNew` is now a new
operation to be designed on its own terms, not an existing button wearing a better label.

**It also now has a date.** Until it exists, a commissioner whose season ends has no way to
start the next one except Delete and recreate - losing every player-pool correction (a new
league takes a fresh `copy_player_pool_into` from a template that is stale by design),
scoring, standings point values, playoff config, the lineup-lock and auto-cycle switches,
and every membership, so all his managers need re-inviting. Nobody is exposed to that yet:
the 2026 season began in September, so the first league to finish one lands around January
2027. That is the deadline.

### OQ-3. Should history be queryable rather than prose? **[assumed: yes]**

`activityLog` is strings and `weeklyResults` is a flat array. Also, `finalizeCurrentPeriod`
(line 792) **deletes every roster** at the end of each week - so there is currently no record
of who was on whose team in Week 4.

**Recommendation: keep rosters and schemes as historical rows, and give every event a
structured `payload` alongside its existing prose.** The prose is preserved verbatim so the
activity feed looks identical. What it buys: head-to-head records, best week ever, how a
player did across a season, who gets stolen from most. None of these are askable today.

### OQ-4. Is commissioner-typed stat entry a preference, or was it the only option? **[ANSWERED: it was the only option]**

There was no network, so typing stats in was the only possibility. The code cannot tell us
which it is.

**Answer: it was the only option, and should not continue except where it is needed or
convenient for testing before a feed exists.**

What this changed, immediately rather than in Phase 4: `stat_lines` now carries provenance
(`source`, plus `feed_*` columns holding what the feed last reported even after a manual
override). That is five nullable columns today versus a migration and a backfill over live
season data later. The commissioner still overrides anything, and manual entry remains the
only working path until a provider is wired - it just stops being the design centre.

Still open, and it drives Phase 4's shape: the hardcoded `TEAM_ROWS` pool (242-275). Was it
hand-typed because a roster could not be fetched, or because you want to curate exactly
which players are in the game? "Curated on purpose" and "typed out of necessity" imply very
different Phase 4s - the first keeps a hand-maintained list that a feed only enriches, the
second replaces it wholesale.

**OQ-4b answered 2026-08-28: typed out of necessity - rebuild it.** Scott wants the pool to
be the league's current starters and to track injuries and depth-chart moves: "I need this
game to have the current and most up to date rosters to combat injuries and depth chart
changes, however for roster dealing purposes, I only want relevant starters in the game."

Per NFL team that means **1 QB, 2 RB, 2 WR, 1 TE, 1 head coach** - 224 rows, against 223 in
the hand-typed pool today, so dealing is unaffected. Two backs because of 1A/1B backfields;
deliberately no WR3s and no second tight ends. The commissioner keeps every manual override
he has now, and a refresh never overwrites one. Refreshes are commissioner-pressed and never
mid-week: a player who stops being a starter finishes the week and is simply absent from the
next deal.

`src/data/teamRows.js` **does not move** - `tests/parity.test.js` replays dealing against it,
so it becomes a test fixture rather than the live pool. Full plan in `docs/PHASE-4-PLAN.md`.

### OQ-4c. What counts as "yards"? **[ANSWERED 2026-08-28: split into three categories]**

> **Scott's answer, 2026-08-28.** One yards box becomes three, and one touchdown value
> becomes three, each customizable exactly as `yardsPerPoint` is today:
>
> | | Rate | Touchdown |
> |---|---|---|
> | Passing | 1 point per **25** yards | **4** |
> | Rushing | 1 point per **10** yards | **6** |
> | Receiving | 1 point per **10** yards | **6** |
>
> - **Return yards, two-point conversions and fumble-recovery touchdowns do not count** -
>   neither the yards nor the scores.
> - **A starter who does not play scores zero**, not a blank. Same bad break as starting
>   any inactive player.
> - **It takes effect next week, mid-season.** Weeks already finalized keep the scores they
>   were given, so the rest of this season's standings are part old-scoring, part new.
>
> Why he chose it, in his words: under one rate for every position a quarterback "would
> make the position dominant and protected or stolen almost every time." A 300-yard, 3-TD
> passing day drops from 45 points to 24; a 120-yard, 1-TD receiver goes from 17 to 18.
>
> **This is a genuine rules change** - the first deliberate one since the port - and the
> whole build plan is `docs/PHASE-4-PLAN.md`. It does not renumber anything already played:
> old stat lines hold one combined yards figure that cannot be split after the fact, so they
> keep being scored the way they were entered, which is also what keeps
> `tests/parity.test.js` green.

The original question, kept for the reasoning:


Nowhere in the app - not in the rules screen, not in the code, not in the original
artifact - does anything say *which* yards go in the Yards box. The rules say "1 point per
10 yards" and stop. The engine takes one number and does not care where it came from.

That has never mattered, because you have been typing the numbers in, so whatever you type
*is* the rule. It stops working the moment a stats feed types them instead, because the
feed has to be told exactly what to look up.

Here is why it is not a small detail. One rate applies to every position:

```
Josh Allen    300 passing yards + 3 TDs  ->  30 + 15 = 45 points
Puka Nacua     90 receiving yards + 1 TD ->   9 +  5 = 14 points
```

If a quarterback's passing yards go in at face value, the QB slot decides almost every
week and the other five slots barely move the score. That might be exactly what you want -
you built a game where you are dealt a quarterback and it matters. Or you might have been
entering something smaller for quarterbacks all along. **We cannot tell from the code, and
guessing would silently change everybody's scores.**

**No recommendation on this one, because there is no right answer to recommend.** The
question is not "what should the rule be", it is "what have you been putting in the box
for a quarterback?" Whatever that is, that is the rule, and we write it down.

The same gap repeats a few times, and a feed needs all of it settled:

- Do passing touchdowns count the same as rushing and receiving ones?
- Does a quarterback's rushing yardage get added on top of his passing yardage?
- Do a running back's receiving yards count? A receiver's rushing yards?
- Kick and punt return yards - in or out?
- A starter who does not play at all: zero, or left blank?

Nothing changes until you answer, and answering changes nothing on its own - the numbers
already in the league stay exactly as they are. Full context, and everything the feed needs
besides this, is in `docs/LIVE-DATA.md`.

### OQ-4d. Who owns the head coaches, and how are injuries tracked? **[ANSWERED 2026-09-04]**

Raised by Scott after running the first real refreshes against his local league: "the
rosters when refreshed are very much not up to date... many coaches still wrong as well."

**What was actually wrong, checked against his database rather than assumed.** The refresh
was working. It had written 224 correct rows from a depth-chart snapshot stamped that
morning, and retired 30 stale hand-typed ones. Three separate things made it look broken:

1. **The pool screen listed retired players beside live ones**, with the position count
   including them - the WR card read 75 when 64 were dealable - and eight of the retired
   rows were one letter from a correct row sitting next to it ("Derek Henry" beside
   "Derrick Henry", "Kalil Shakir" beside "Khalil Shakir"). Presentation, not data:
   retiring means OUT rather than deletion on purpose, because a deleted player would
   break the rosters and results that reference him. **Fixed** - the pool screen now
   counts and lists only what can be dealt, and the rest are behind a toggle.
2. **Genuine starters outside a 2-deep pool.** Matthew Golden, Ricky Pearsall and Jakobi
   Meyers are all WR3s; Tyler Higbee is a TE2. Correctly excluded by OQ-4b's own depth,
   but they read as missing. **No change** - that is the answered rule working.
3. **The coaches were wrong, and not because of our code.** nflverse's `games.csv` listed,
   for all 17 games of 2026: John Harbaugh with the **Giants**, Jesse Minter at Baltimore,
   Mike McCarthy at Pittsburgh, Todd Monken at Cleveland, Robert Saleh at Tennessee - and
   it spelled Klint Kubiak **"Klint Kubliak"**. Internally consistent, so nothing was
   scrambling on our end; the app was faithfully reporting a badly-maintained file.

> **Scott's answer, 2026-09-04: head coaches are the commissioner's.** The refresh does not
> add, rename, retire or restatus a single Coach row - enforced by position in
> `server/pool.js`, which is deliberately stronger than the `source = 'manual'` rule,
> because the coach rows already in his league were written by an earlier refresh and would
> otherwise count as the feed's own work to revise. `buildPool` produces 192 rows now
> rather than 224; a league still holds 224 players, and the feed is responsible for 192.
> Pool rows gained an **Edit** control in the same change, because a list nobody may edit
> is not a list anybody maintains.
>
> `coachesFromGames` stays exported and tested. The results half of that file is still the
> plan for scoring the Coach slot's Win/Tie/Loss; only its coach columns are distrusted.

**And injuries, which was the question underneath the question.** Scott: "Jayden Higgins
of the Houston Texans is supposed to be their WR2, but he is out for the season... does he
just fall into the IR category? is it pulling that type of live information?"

It was not. The depth-chart extract carries twelve columns and none is injury status - the
"IR" ESPN shows on its own site is dropped before we see it. **Rank was doing the work
by accident**: ESPN demotes an injured player, and it had Higgins at Houston's **WR7**, so
he fell out of a 2-deep pool on his own. Verified at the time: all 192 skill players then
in the pool matched a roster row and **none was on reserve**.

> **Scott's answer, 2026-09-04: pull it properly, and skip the injured man.** Roster status
> is read from nflverse's weekly roster file, where `RES` (reserve/injured) maps to **IR**
> and anything else off the active roster maps to OUT. When a listed starter is hurt, the
> **next healthy player takes the slot** - so every NFL team always contributes a full
> 1 QB / 2 RB / 2 WR / 1 TE and the dealable pool does not thin out every time somebody
> gets hurt. The injured player is still added, carrying IR, because a pool that simply
> omits him cannot explain where he went.
>
> **The injury pull is allowed to fail on its own.** That file is ~940KB per week, reached
> 15.4MB by the end of 2025, is not in week order and does not compress on the wire, so
> there is no prefix to stop after and no tail to range-request. A failure there leaves the
> refresh to finish on depth charts alone and says so on screen - losing it costs a day or
> two of lag, and treating it as fatal would cost the refresh entirely.
>
> It also does not take the highest week in the file: that file runs to week 22, and week
> 22 is the two teams left in the Super Bowl. Taking it would leave thirty teams with no
> roster row and mark every one of their starters OUT.

**Not a rules change.** Dealing has always drawn only from `status === "Active"`, and
`tests/parity.test.js` is green - this changes who is in the pool, not how the game plays.

#### OQ-4d part two: retired is not OUT **[ANSWERED 2026-09-04, same conversation]**

Scott, after the first refresh on the live site: "the players that it took out of the game
for misspellings or whatever reason, it has them listed as OUT... so when a team manager
looks at the free agent pool and clicks on the OUT tab, they will see james cook there.
whilst the real updated roster james cook III could be listed on someones starting roster.
those players that are replaced, probably should just be removed in a pool that only the
commissioner can see."

The first fix that day only cleaned up the COMMISSIONER's pool screen. `FreeAgentsTab` -
what every manager sees - gives OUT, IR and BYE a tab each and listed every player with
that status, so retiring somebody by setting him OUT put him in front of the whole league.

> **Scott's answer: retired players belong to the commissioner alone.** `players.retired`
> is now a column of its own, and the two ideas are kept apart:
>
> - **OUT / IR / BYE** are football statements about a player who is IN the pool. Managers
>   see them, and should - that is what the tabs are for.
> - **retired** means a refresh dropped him: no longer a listed starter, or a misspelling
>   the feed replaced. Hidden from managers entirely; shown to the commissioner under
>   "Retired" on his pool screen, with **Restore** to put one back.
>
> **Still not deleted.** `legacyOf` resolves a missing player to null, so deleting one
> would silently blank a starter slot in a week that has already been played.
>
> **And not derived from `status` + `status_source` either**, though that pair identifies
> exactly these rows today and is what the migration backfills on. The moment the
> commissioner touched a retired player's status dropdown, `decompose.js` would record
> `status_source = 'manual'` and the player would quietly reappear for everybody.

**One loose end, worth checking.** Scott's own example was "James Cook" retired beside an
active "James Cook III" - but `normalizeName` strips suffixes, so those two match and the
feed's spelling simply wins. They should never both be in a pool. The only way they can is
if the pool already held the same man twice; both cases are now asserted in
`tests/pool.test.js`. If he is genuinely seeing both on the live site, that is a second
bug and this fix hides the symptom rather than curing it.

#### OQ-4e: the coaches are wrong in every league at once **[ANSWERED 2026-09-07]**

Three days after OQ-4d, Scott again: the coaches are still off. They were. OQ-4d settled
*who owns* a head coach - not the feed - and stopped there, so nothing ever corrected the
ones already written. Issue #40 lays out the state: `player_pool`, the template every new
league is copied from, still holds the six names Scott rejected (Jesse Minter at Baltimore,
John Harbaugh at the **Giants**, "Klint Kubliak"), `copy_player_pool_into` hands them to
every league created since 2026-08-29, and the only correction path was the commissioner's
Edit button - seven edits, in every league separately, by every commissioner separately.

**Scott's answer, 2026-09-07, and it is two answers.**

> **First: the Coach card is the TEAM.** It scores its NFL team's result - Win, Tie or Loss
> - and the coach's name has never been part of that arithmetic. The name is on the card
> because it is more fun than reading the team twice. So a wrong coach is a cosmetic
> annoyance and cannot cost anybody a point.
>
> This was already how the code worked and is now pinned as a promise rather than left as
> a property: `feedValuesFor` matches the Coach slot by `nfl_team` and never by name
> (`server/stats.js`), `computeStarterPoints` reads only `result`, and
> `tests/coaches.test.js` asserts a rename changes nothing - including against a real
> database, in `tests/server.test.js`. **If a rule ever starts reading a coach's name,
> everything below becomes unsafe.**
>
> **Second: the 32 names are ONE list, kept by the game's admins.** Not the feed, and not
> the commissioner either. A head coach is one fact about the NFL - wrong in every league
> at once - so correcting him should be one edit, not one edit per league.

**What that changed.** A role above the league, which this schema had never had: a
`site_admins` table (Scott and Kyle, by email) and a `/admin` screen listing the 32 teams.
Editing one there writes the template AND renames that team's live coach row in every
league already playing. That crosses a boundary the app otherwise never crosses - one
league's `players` rows are its own, and `tests/server.test.js` asserts it - and the first
answer above is the entire reason it is allowed to: nothing scores off the name.

**What it deliberately will not do.** Add or delete a coach; touch a retired coach row;
or pick between two live coach rows for one team when a league has both. Each is reported
on screen instead. And a commissioner may still rename a coach in his own league - it just
stops being the last word.

**A loose end, unchanged by this.** `player_pool` never got the 09-06 retired-duplicates
backfill, so it still carries both spellings of the Raiders coach where a live league has
one retired. The screen shows the retired count per team and leaves them alone; tidying
them is a separate, smaller decision.

### OQ-5. Join codes, or real accounts? **[ANSWERED: both - accounts authenticate, codes invite]**

No auth primitives existed in the sandbox, so join codes were the only option.

**Answer: real accounts, with the codes kept for what they are actually good at.** Multi-
league forces this: today the code *is* the identity, which cannot express "commissioner of
one league, manager in another".

So the code stops being a credential and becomes an invitation - you sign in as yourself,
redeem a code once, and a `league_members` row is minted. Sharing a code then stops being
account sharing, and rotating one stops locking anybody out. The social flow you liked -
paste a code into the group chat - is unchanged.

Nothing moves for the existing league until each person chooses: both credentials are
accepted, and code-as-login is switched off only at a season boundary. Full model in
`docs/PHASE-3-PLAN.md`.

> **Update, 2026-08-20 - the gradual half did not happen, and did not need to.** Every
> deployed league is test data due to be wiped, so there was no population of
> code-holders to migrate and no season boundary to wait for. Join codes are **deleted**,
> along with the `sessions` table and the login rate limiter. The answer above stands
> exactly as written - accounts authenticate, a code invites - it just arrived directly
> rather than through a cutover. See `docs/AUTH.md`.

### OQ-6. Do you want to be able to notify people? **[ANSWERED 2026-09-20: yes, three emails, per league, off by default]**

There was no email, no push, nothing. So "rosters are dealt - submit your scheme before
Sunday" could not exist. For a commissioner chasing 12 managers, this is plausibly the
single biggest quality-of-life feature in the app.

**Recommendation: out of scope now, but say if you want it**, because it slightly affects
whether Phase 3 collects email addresses. Collecting them later is a chore; collecting them
while building the members table is free.

---

**ANSWERED 2026-09-20 by Kyle, as issue #57.** It stopped being a quality-of-life
feature when OQ-14 shipped. With the clock on, rosters are dealt at 6am Tuesday and
schemes close at 3am Thursday, and **the step the automation removed is the commissioner
posting in the group chat**. A manager was left to find out by remembering to open the
app, which OQ-14 recorded at the time as the honest gap rather than pretending otherwise.

**Three messages, and no more.** Each is a thing that happened to your team and that you
may have to act on:

| Kind | Sent when | To |
|---|---|---|
| `week_dealt` | a week is dealt - button or clock | every manager dealt in |
| `scheme_reminder` | 12 hours before the scheme deadline | only managers with nothing on file, only where the deadline is a clock |
| `schemes_processed` | schemes are resolved - button or clock | every manager dealt in |

The first carries last week's result, so a recap is not a second email. The third carries
what the schemes did to your roster and when your lineup locks.

**How it is switched on.** One switch per league (`leagues.notify_members`,
**default false**, Commish -> Weeks), and each member can turn off each kind for
themselves from the footer of any message, without signing in. A league email nobody can
stop is a spam complaint against the sending domain - and that domain also carries the
magic links that are the only way into this app.

#### Decisions taken as provisional defaults, for Scott

**The wording is a first draft and it is his.** These were settled so the plumbing could
be built; every one is a sentence to change, not a rebuild:

1. **Off by default per league**, because switching it on starts mail landing in twelve
   inboxes.
2. **Each manager opts out per kind**, not all-or-nothing.
3. **Reminder 12 hours out** - about 3pm Wednesday in the league's own time.
4. **A league with no clock still gets the dealt and processed emails** when the
   commissioner presses the buttons; the reminder needs a real deadline, so it stays off
   there. A "nudge" button for those leagues is unbuilt.
5. **The processed email sends when it happens, 3am included.** No quiet hours.
6. **A knocked-out playoff team hears nothing further.**
7. **Replies go nowhere.** There is no inbox behind the sending address; the footer says
   so, and anything a manager needs to say still goes to the commissioner.

#### What it cost, and what is guarded

- **A send log** (`notifications`), unique on (period, kind, person), whose row id is the
  provider's idempotency key. The hourly cycle is built so a retried run is harmless, and
  that property does not survive an email sender without this.
- **A mail failure never fails a week.** The send happens after the write and everything
  it can go wrong with lands in a row the hourly drain retries.
- **Nothing sends from a development machine**, key or no key.
- **League mail sends from its own subdomain** so a complaint cannot reach the sign-in
  mail's reputation.

Still unbuilt, and deliberately: a digest, anything at all for the commissioner (he is the
one pressing the buttons), and any notification that is not email.

### OQ-7. Backup/restore is now a convenience, not a lifeline. **[ANSWERED 2026-09-07: removed]**

The JSON export existed because storage was not trustworthy. With Postgres and real backups
it is no longer load-bearing.

The standing recommendation was to keep it, on two grounds: it was still useful, and it was
how the existing league's history would migrate over in Phase 5.

**ANSWERED 2026-09-07 by Kyle: take it out.** Neither ground survived. Phase 5 never
happened and is not going to - the Artifact league was a worked example, not real history
(see the Backup import row in CLAUDE.md), so there is nothing to carry across. And the
export was never the safety net the tab claimed it was: it serialized the browser's
`state`, which does not contain pending schemes, past weeks' rosters, or past weeks'
stat lines. Restoring one would not have brought them back, because they were never in the
file. That was recorded as finding 4 in `docs/MIGRATION-NOTES.md` and as item 4 in
`docs/FOR-THE-DESIGNER.md`; removing the tab closes both.

**What this means for the league.** The commissioner has no in-app download and no in-app
restore. The remaining backup is `npm run db:backup`, which is Kyle's - it dumps the
hosted schema, every public row and the auth schema, and it is strictly more complete than
the JSON ever was. The cost is that a commissioner can no longer take or restore one
himself, with no tools and nobody's help. **Scott: if you want that back, say so** - the
honest version would be a server-side export that reads the database rather than the
browser's view of it, and it is a different feature from the one that was removed.

### OQ-8. Phone check. **[DONE in Phase 1; the touch-target finding TABLED 2026-09-08]**

Measured at 375x812 with the demo league loaded, not assumed:

- **No horizontal page overflow** - `scrollWidth` equals the viewport exactly.
- **Stat entry wraps properly** - the yards/TDs boxes drop to their own line instead of
  squeezing, and the nav row scrolls sideways as intended.
- **Every interactive control is below the 44px minimum touch target** - all 114 of them,
  from 28px (header buttons) through 33px (nav) to 37px (stat inputs).

The layout holds up. The touch targets are the finding: usable, but fiddly for people
checking scores one-thumbed on a Sunday. It is a CSS-only fix (padding plus `min-height`)
but it changes the proportions of every screen, so it is a design call rather than a port
call. **Want me to raise the touch targets, or leave the look exactly as he designed it?**

**Answered 2026-09-08 - tabled, with a preference on the record.** Scott was shown four
phone mockups at true size (today; 44px targets alone; a quiet header folding the
housekeeping behind one button; and the nav moved to a bottom bar), with every control
outlined and measured. His read: **"the buttons dont seem to be that big a deal honestly"**
- so this is NOT being built now. **If it is ever built, he picked the quiet header**: 44px
targets, with Log Out and Save Now folded into a single button rather than sitting in the
header. He did not choose the bottom nav.

**Part of it has since happened by another route.** Kyle removed the Save Now button
altogether on 2026-09-08 (OQ-19, issue #69) because it did nothing in the port, which took
16px off the header on its own. What is left of the fold-away idea is Log Out and the
signed-in-as line.

So the three pieces, in the order he would take them:

1. **Raise the targets to 44px** - one stylesheet, no game logic. On its own it makes the
   header TALLER, which is why it was never worth doing alone.
2. **Fold Log Out, Save Now and the signed-in-as line behind one button** - the part he
   actually liked, and the only one that buys screen back. The cost he accepted in
   principle: the save status shrinks to a dot, so you trust the auto-save rather than
   watch it.
3. **The bottom nav** - not chosen. Leave it here as the option that was declined, not as
   the next step.

The header's height (OQ-8's other half) was not separately answered and is still open.

**Answered 2026-12-20 - see OQ-50.** Scott asked for the top of the league screen cleaned
up himself and picked the quiet header from a new round of mockups: one button behind your
initials, the "Saved at" line gone outright (not even a dot - a failed save still raises its
banner), and the header and tab buttons at 44px or more. He looked at the bottom bar again
and passed on it again.

### OQ-9. Should resolved schemes become public? **[ANSWERED: yes, once resolved]**

You asked for more detail before deciding, so here is what I checked in the code.

The rule is *"Schemes are never shown to other managers - only the resulting roster"*
(line 1770), and the artifact enforces it by **deleting** schemes after processing
(line 655). The question was whether keeping them, readable once resolved, leaks anything.

**It does not - because the activity log already publishes all of it, in prose.** Every
scheme type writes an event naming the acting team:

| Scheme | Already public today? | Activity-log text |
|---|---|---|
| Block | **Yes** | "Team A blocked Josh Allen (QB) from being stolen this week." |
| Steal (success) | **Yes** | "Team B stole QB X from Team C (dropped Y). Team C received Z..." |
| Steal (no target) | **Yes** | "Team B tried to steal a QB but no eligible target was found..." |
| Redraw | **Yes** | "Team D redrew Player X (WR) for Player Y (free agent)." |
| No Action | No event | - |

So only `noaction` is unlogged, and it is **already inferable by elimination**: every team
that acted is named in the log, so the teams absent from a week's scheme events are exactly
the ones that did nothing.

Two genuine wrinkles, which is why this was worth checking rather than assuming:

1. **A silently skipped scheme looks identical to No Action.** If a scheme's player has
   moved by resolution time, `processSchemes` skips it and logs nothing (line 590). So
   today's inference is *slightly* ambiguous, and publishing schemes would remove that
   ambiguity - a small but real new disclosure. I have added a `schemes.outcome` column
   recording `applied / skipped / no-victim / no-replacement`, which makes the history
   honest instead of merely more exposed.
2. **`submitted_at` is genuinely new.** It is stored on every scheme (line 1337) but
   **never displayed anywhere in the app** - I checked every use. Publishing it would newly
   reveal who submitted early and who submitted late, which is the one thing here with any
   social charge.

**Decision, and what I built: schemes are readable once `resolved_at` is set, but
`submitted_at` is withheld** via a column-level grant alongside the row policy. Secrecy
during the week is untouched - an unresolved scheme is invisible to everyone, so nobody can
counter-scheme. Afterwards you get the OQ-3 history features (head-to-head, who gets stolen
from most, block success rates) while disclosing nothing the league cannot already read off
the activity feed.

If you would rather have the simpler story, option (c) - delete on resolve, exactly as today
- is still available at the cost of those history features. Say so and I will change it;
it is one policy and one column.

#### The mid-week half, answered 2026-08-26

OQ-9 settled what happens to a scheme *after* it resolves. It never asked what the
**commissioner** may see *before* that, and the answer had been decided by accident: the
`resolved_at` gate hides an unresolved scheme from every browser read, his included, so his
Weeks panel counted only the schemes he submitted himself and reported 0 for everyone
else's. He could still process them - that runs server-side - so the screen and the button
disagreed all week.

**Scott's decision: the commissioner may see WHO has submitted, and not WHAT they chose.**
The count and the pending-teams list are his to see; the type, the position and the player
stay secret until the schemes resolve, exactly as they do for everyone else. He is the
referee, not a player, and knowing the moves in advance is not part of the job.

Built as `schemeStatus` in `server/operations.js` - commissioner-only, returns a list of
team ids and nothing else. Deliberately NOT a widening of the RLS policy: no migration, and
the browser's read of `schemes` is exactly as narrow as it was.

**Still open, and found while building it:** every write response returns a server-built
view assembled with the secret key, so a manager who submits a scheme currently receives
*every other team's pending scheme* - type, player and `submitted_at`, the one column the
schema deliberately withholds from browsers - in the reply. The UI never draws it, but it
is in the payload. Confirmed against the running app on 2026-08-26. That contradicts the
rule this whole question is about and wants fixing in `server/`; it is not a schema change.

---

### OQ-10. One league, or many? **[ANSWERED: many - and ownership lands with accounts]**

The Artifact stored everything under a single `window.storage` key, so "one league" was
never a decision - it was the only thing a key-value store could express. That constraint
is gone, and it is worth deciding deliberately rather than by default.

**The database is already multi-league.** `leagues` is an ordinary table with a UUID key
and nothing limiting it to one row; `league_secrets.league_id` is the *primary key*, so a
commissioner code is per-league rather than global; and 11 foreign keys already scope
teams, players, seasons and sessions to a league. Ten leagues could exist tomorrow with
no migration.

What is single-league is the **application**:

*(The table below describes the state BEFORE Phase 3d. All four gaps are closed:
`/l/<id>` selects a league, the app creates them, the creator is the commissioner, and
every read policy is league-scoped. `scripts/bootstrap-league.mjs` no longer exists.)*

| Gap | Where |
|---|---|
| No league selection | The adapter loads "the only league", or matches `VITE_LEAGUE_NAME` |
| No league creation | `scripts/bootstrap-league.mjs` is a CLI script an operator runs |
| No commissioner claim | The code is set out-of-band by whoever runs that script |
| **Reads are not league-scoped** | Every read policy is `using (true)` |

That last row is the one that matters. With one league it is correct and intentional -
league data is public to anyone holding the link. With several leagues sharing a
database, League A's members could read League B's rosters and standings straight off the
API, and the app-level picker would make it *look* separated while the policies were not.
Multi-league therefore requires a real RLS change (`using (league_id = ...)`), not just a
dropdown.

**Recommendation: stay single-league for now, and if you want many, build it WITH Phase
3's real accounts rather than before them.**

Today "commissioner" means *whoever knows a code* - a league has no owner. That is
exactly why `bootstrap-league.mjs` sets the code up front instead of letting the first
visitor claim it: with no identity, an unclaimed league on a public URL is a land-grab.

With accounts, that inverts cleanly - **whoever creates a league becomes its
commissioner** - and one change delivers the signup flow, the creation flow, and the fix
for the land-grab together. Building self-serve league creation first means solving "who
owns this league" twice, and throwing the first answer away.

**The decision needed now is only this:** is multi-league on the roadmap at all? If yes,
league ownership should land *with* accounts in Phase 3 rather than be retrofitted
afterwards. If it is a "one league forever" project, Phase 3 gets simpler and
`VITE_LEAGUE_NAME` can go away entirely.

Worth noting the current arrangement costs nothing either way: one Netlify site plus one
Supabase project plus one league is the simplest and safest setup for your friend's
league, and nothing in it blocks the multi-league path later.

---

### OQ-11. When do lineups lock? **[ANSWERED 2026-09-05: it is a league option, defaulting to today's behaviour]**

Another constraint that has just stopped existing. The artifact had no schedule and no
clock it could trust, so "locked once his game starts" could only ever mean *the
commissioner presses Lock on that player*. The rules screen has described the rule since
day one (legacy line 1786: "right up until that player's game begins"); nothing has ever
enforced it except somebody sitting with the app open on a Sunday afternoon.

Now that the feed carries the NFL schedule, the honest question is which rule the league
wants - and the two answers are genuinely different games:

| | What it feels like to play |
|---|---|
| **`gametime`** | Keep tinkering all Sunday, using anyone who has not kicked off. Rewards watching the inactives at 11:30. |
| **`weekly`** | Thursday night is the deadline. What you have then is what plays, injuries included. |

**Answer: build both, per league, defaulting to `gametime`.** So no existing league's
rules move - `gametime` IS what they are already playing, only now enforced by the clock
instead of by hand - and a commissioner who wants the Thursday deadline chooses it on
the Weeks screen.

What that changed, 2026-09-05:

- `seasons.lineup_lock` holds the choice; `periods.kickoffs` holds this week's times,
  read from nflverse's `games.csv` (`gameday` + `gametime`, Eastern, converted properly -
  a hardcoded offset would lock a December league an hour late and a September one four
  hours early).
- The rule is `src/engine/lineupLock.js`, and the server enforces it in `swapLineupSlot`
  rather than only greying out a select box.
- **The commissioner's manual Lock still wins**, and is still there for late scratches.
  Nothing about the weekly flow is automated away: he deals, he processes, he finalizes.
- The times are read when a week is dealt and re-readable on demand, because flex
  scheduling moves Sunday games.

**Still his to decide, and deliberately not decided here: which one his own league
plays.** It is a per-league setting a commissioner changes in two clicks, and switching
mid-season is legitimate - it just wants saying out loud in the group chat first, because
a manager who thinks he has until Sunday finds out otherwise by losing a week.

---

### OQ-12. Should the clock be allowed to open the stats window? **[FOR SCOTT]**

Raised 2026-09-05 while building the scheduled stats pull. Nothing is broken; two
features simply do not meet yet, and joining them is a rules decision rather than a
tidy-up.

There are **two different locks** in the league and they have confusingly similar names:

| | What it stops | Who fires it |
|---|---|---|
| the lineup lock | a manager changing his lineup | the clock, per the league's policy (OQ-11) |
| `roster_locked` | anyone writing stats into the week | the commissioner, pressing "Lock Rosters" |

The second is what a stats pull - by hand or scheduled - refuses without, and for a good
reason: stats are keyed by SLOT, so numbers that arrive while a lineup can still move
would land on whoever occupies that slot afterwards, with nothing on screen to say so.

**Where they fail to meet.** In a league playing the `weekly` lineup lock, every lineup
freezes automatically at Thursday's kickoff - and then the automatic stats pull still
does nothing all weekend, because nobody pressed Lock Rosters. "Set it and forget it" is
only half true. The commissioner still has one button to remember, and it is the one
that is easiest to forget precisely because everything else stopped needing him.

**The question:** when a league's own lineup lock has already fired - every lineup frozen
by the clock, nothing left that can move - should that be enough to let stats be written,
or should pressing Lock Rosters stay a deliberate act?

- **Keep it deliberate.** One human decision before numbers enter a week that ends in
  standings. The cost is a button on a Thursday.
- **Let the clock do it** when the league plays `weekly` and the first kickoff has
  passed. The safety reason for the guard is genuinely satisfied - under `weekly` no
  lineup can move once it fires - and the commissioner keeps the manual lock for
  everything else.

**Not decided here, and deliberately not built either way.** This is the boundary
`CLAUDE.md` protects: the commissioner-driven weekly flow is his, and a clock that starts
writing stats into a week without him is a change to it, however reasonable the argument.
The scheduler shipped respecting `roster_locked` exactly as it stands, and moving to the
second option later is a small change.

**Update 2026-09-07: most of this arrived from a different direction, and the question is
still open.** OQ-14 put the SCHEME step on a clock, and `processSchemes` sets
`rosterLocked = true` as it always has (matching the artifact, legacy line 2305). So in a
league that has switched that on, the stats window opens at 3am Thursday without anyone
pressing Lock Rosters, and the scheduled pull becomes eligible on its own - the "set it
and forget it" gap this question describes is closed in practice for those leagues.

What is still genuinely open is the narrower question as asked: whether the LINEUP lock
firing should be enough on its own, for a league that has automated nothing else. Nothing
was built for that, and a commissioner who leaves both OQ-14 switches off is in exactly
the position described above.

It only bites a league playing `weekly`. Under `gametime` - the default - the two locks
are answering different questions anyway.

### OQ-13. Is "Standings Point Values by Rank" a rule anyone wants? **[ANSWERED 2026-09-08: no - the reverse ladder is fixed]**

Raised 2026-09-07 by Kyle, who opened the panel, could not work out what it was for, and
still could not once it was explained. Nothing is broken. The question is whether a knob
you built in the artifact is one you actually want on the board.

**What it does.** It sets what each finishing position is paid in standings points. First
number to whoever wins the week, second to the runner-up, and so on down. Left alone it is
team count down to 1 - in a six-team league, `6, 5, 4, 3, 2, 1`.

It is read in exactly one place, `currentStandingsPointsArray` (`src/engine/scoring.js:93`),
and used by two: `finalizeCurrentPeriod`, which adds the number to a team's season total,
and `projectCurrentPeriod`, which shows the same number mid-week on the Scoreboard. The
Rules tab prints the ladder as a quick-reference tile.

**Why it is not nothing.** Standings points are the first thing the standings sort on, and
the playoff bracket is seeded off them, so this ladder decides how much a big week is
worth. `6, 5, 4, 3, 2, 1` is nearly flat: winning a week by 80 points earns one more point
than finishing second by two. Something top-heavy like `100, 50, 20, 5, 2, 1` makes a
single dominant week close to decisive, and makes a bad week survivable in a way the flat
ladder does not. That is a genuine feel decision about the season - it is just one nobody
has ever made, because the default has never been changed.

**The question:** is that a lever you want a commissioner to have, or was it something you
put in because it was easy to put in?

- **Keep it.** It costs nothing while unused - `null` means "derive from team count" - and
  it is the only way to change the shape of a season without touching per-play scoring.
- **Hide it.** Take the button out of the commissioner nav and leave the engine field
  where it is. The nav is eleven buttons wrapping onto two rows inside a sticky header
  that already eats 217px of an 812px phone (**OQ-8**), and this is the least-used of the
  eleven, sitting next to Enter Stats. Nothing about the game changes; the ladder stays at
  the default it has always been at.
- **Remove it properly.** Every league is permanently on `teamCount .. 1`. This is the
  expensive one: the field is part of the artifact's state shape, so `tests/parity.test.js`
  compares it field by field, `tests/roundtrip.test.js` asserts it survives a save, and
  `seasons.standings_points_override` would need a forward-only migration to drop. Worth
  doing only if the answer is a firm no.

**My recommendation: hide it.** It keeps the option in the engine for the day you want a
top-heavy season, and it takes a button off a crowded phone nav today.

**One thing to fix if it stays**, and it argues for hiding rather than keeping. **A saved
ladder silently stops applying if it is shorter than the team count.** The override is
honoured only when it has at least as many entries as there are teams
(`src/engine/scoring.js:94`), and is discarded whole otherwise - back to `teamCount .. 1`,
with nothing on any screen saying so. That bites twice:

- Save `6, 5, 4, 3, 2, 1` for six teams, add a seventh, and the league quietly returns to
  the default ladder mid-season.
- In a league with no teams yet the panel shows `1`, because it falls back to
  `state.teams.length || 1`. Pressing Save there stores `[1]`, which is then ignored
  forever - harmless, but it is a setting that accepts a value and does nothing with it.
  Kyle's screenshot is this case.

The guard is doing something sensible - a ladder with no entry for last place would leave
somebody unpaid - it just does it silently, and it is the only setting in the app that can
be saved and then disregarded.

**Nothing has been changed.** This is the boundary `CLAUDE.md` protects - the panel is
yours, it came over from the artifact working exactly as it does now, and taking a rule off
the board is still a rules change. Tracked as issue #48.

**ANSWERED 2026-09-08 by Kyle, on issue #48, after discussing it with Scott:** *"should
just stick with a simple reverse ladder for reg season scoring; if X teams in league,
winner gets X points and 2nd place getting one less and so forth."*

So the answer is the third option, done the cheap half of the way:

- **The ladder is fixed in the engine.** `currentStandingsPointsArray` returns
  `standingsPointsArray(teamCount)` and nothing else. Six teams pay `6, 5, 4, 3, 2, 1`;
  add a seventh and it pays `7, 6, 5, 4, 3, 2, 1` from that week on. The silent-discard
  bug above is gone with it - there is no longer anything that can be saved and then
  disregarded.
- **`standingsPointsOverride` stays.** It is still in `createInitialState`, still in
  `decompose`/`hydrate`, still in `seasons.standings_points_override`. Removing it means a
  parity edit, a roundtrip edit and a forward-only migration for a column that costs
  nothing, and leaving it means the day a top-heavy season sounds fun the reinstatement is
  one line. `tests/finalize.test.js` and `tests/live.test.js` now assert it is IGNORED,
  which is the guard against it quietly coming back to life.
- **The Standings Cfg tab is gone**, and the Scoring tab opens with "How Scoring Works" -
  what scores, at what rate, and then the ladder, stated rather than typed. That is the
  half of the recommendation about the crowded phone nav (**OQ-8**): the commissioner nav
  is nine buttons now rather than ten.

**No league's rules moved.** The default was never changed anywhere, so every league was
already on the reverse ladder; a league that had saved an override would come back to it
silently, which is why the tests pin that case rather than deleting it.

**Still Scott's if he wants it back.** Taking a lever off the board is reversible - the
engine field survived exactly so that it is.

---

### OQ-14. Should the weekly cycle run on a clock? **[ANSWERED 2026-09-07: yes, per league, off by default]**

Raised as issue #52, from Scott's own description of the league he wants:

> Rosters are dealt automatically Tuesday morning. Schemes are processed Thursday morning
> at like 3am (just how waivers would process in real fantasy football), and then you have
> until players' games to adjust lineups until each player individually locks once their
> game starts. The weekend is played. Monday night game is over. Stats are all compiled in
> real time. Tuesday morning rosters are dealt automatically for the next week. Standings
> are updated.

**This needed recording as a decision before anything was built**, because `CLAUDE.md`
says plainly: *"The commissioner-driven weekly flow: pre-deal -> dealt ->
schemes-processed -> stats -> finalized. Do not automate away the commissioner's
control."* That line exists to stop a session doing this unasked. It is not a veto on
Scott asking for it - he is the person it defers to - but it does mean the answer belongs
here, dated, with what it costs written down beside it.

**Answer: build it, per league, both switches defaulting to OFF.** So no league's rules
move until a commissioner turns it on, and the commissioner keeps every button he has -
the clock presses the same ones, it does not replace them.

#### What it does to the league, in Scott's own terms

Two things are worth him seeing spelled out, because they are changes in FEEL rather than
in plumbing:

- **3am Thursday becomes a real deadline.** `processSchemes` skips a team with no scheme
  on file - it is not an error, nothing happens for them. Today the commissioner waits
  until everyone is in. On a clock, "forgot to pick" costs you your scheme for the week,
  with no appeal. That is the waivers analogy working exactly as intended, and it is
  still a change: a manager who has never had a deadline now has one.
- **An unattended finalize is the one step with no undo.** `finalizePeriod` is legal from
  `schemes-processed` as well as `stats`, and it will happily finalize a week whose stat
  boxes are blank, writing a week of zeros into `cumulative` for everybody. **The guard
  built for this asks whether the FOOTBALL is over, not whether the boxes are full** -
  every team with a kickoff this week must have a result in the schedule. A postponed
  game makes the job wait and try again an hour later. That distinction matters because
  "a missing stat line" is also exactly what a healthy starter who was inactive looks
  like, and OQ-4c says he scores 0.

Because the finalize is the riskier half, the two are **separate switches**: a
commissioner can let the Thursday deadline run itself and still finalize by hand.

#### What was built, 2026-09-07

- `leagues.auto_process_schemes` and `leagues.auto_advance_week`, both default false, plus
  `leagues.tz`. Migration `20260907010000_auto_weekly_cycle.sql`.
- One scheduled Netlify function, `run-cycle-scheduled.mjs`, **hourly**. Not because it
  acts hourly - it acts twice a week - but because cron is UTC and both deadlines are
  local: 3am Eastern is 07:00Z under EDT and 08:00Z under EST, and **the season crosses
  the change on 1 November 2026**. Each league answers for its own timezone instead.
- The rules are `server/autoCycle.js` - pure, testable without a database, and every
  guard is a reason to SKIP rather than to fail. The steps themselves are the same
  `applyDeal` / `applyProcessSchemes` / `applyFinalize` the commissioner's buttons run;
  there is no second implementation of dealing a week.
- The commissioner's switches live on Commissioner -> Weeks -> "Run the week on a clock".

#### Two defaults I chose rather than ones you asked for

1. **Tuesday morning means 6am**, league local time. You named 3am Thursday exactly and
   left "Tuesday morning" loose. 6am leaves the longest gap after Monday night football
   for the numbers to be published, and still has the roster there before anyone is up.
2. **Both hours are constants in code**, not settings. Changing either is a one-line edit;
   making them settings would put two more knobs on a commissioner nav that OQ-8 already
   calls too crowded. Say if you want a different hour.

#### Three things the clock deliberately will not do

- **Deal the first week of a season.** There is no finished week behind it to follow, and
  week 1 should wait until the teams are in and the invites sent.
- **Deal past the end of the regular season.** Nothing in the engine knows how long a
  regular season is - left alone the job would deal week 19, 20 and 21 into January. It
  finalizes week 18, writes a line in the activity log saying the season is over, and
  stops.
- **Start the playoffs.** That takes a bracket size and an advancement ladder. No clock
  can choose those, and it stays a human act.

#### The sharp edge of the second switch, found while checking it

**Finalizing a week deletes its per-slot stat lines.** Measured, not inferred - finalizing
week 2 of the demo league takes it from 18 `stat_lines` rows to 0, leaving only the six
`period_results` aggregates: rank, raw score, standings points, tds, yards, best player.

So "a finalize cannot be undone" is stronger than it sounds. It is not only that the
standings are committed - it is that **the detail needed to work out whether they are
right has been deleted in the same write.** A commissioner who spots a wrong number on
Tuesday afternoon has nothing left to compare against.

**This is not new and this feature did not cause it.** It is `persistBlob`'s delete pass
(`server/league.js`), already recorded as item 1 of "things waiting to be fixed" in
`docs/FOR-THE-DESIGNER.md` - though that write-up blames the commissioner admin tools, and
it turns out an ordinary finalize does it too. Raised properly as **issue #56**.

What it means for OQ-14 is a recommendation rather than a blocker: **turn on the Thursday
switch first and leave the Tuesday one off** until #56 is fixed. The scheme deadline is
the half Scott actually described as the point ("just how waivers would process"), it is
reversible in the sense that matters - a wrong scheme costs one week, not the season - and
it does not commit anything.

#### What is NOT built, and is the honest gap

**Nobody is told anything.** If the roster lands at 6am Tuesday and schemes lock at 3am
Thursday, a manager finds out by remembering to open the app. That is survivable today
because a human deals and posts in the group chat; it is much less survivable when
nothing human is involved. **OQ-6 (notifications) is the real prerequisite** and Resend is
already wired up for magic links. Raised as **issue #57**.

What this pass does instead is make the clock visible: every screen that describes the
week now names the deadline in the league's own timezone, there is a "What happens on its
own" card in Help, and everything the clock does is written into the activity log with its
own icon. That is not a substitute for an email.

---

## Part 2 - Code that disagrees with the rules

I have not changed any of these.

### OQ-A. The sixth tiebreaker never applied, and ties were broken by team creation order instead. **[ANSWERED 2026-09-06: it applies]**

The most concrete thing I found. `RulesTab` (line 1784) documents six tiebreakers:

> Standings Points -> Week Wins -> Coach Wins -> Total TDs -> Total Yards -> Best single-player score in a week

`rankTeamsWithTiebreak` builds a six-element `tb` array (line 740) but the comparator loops
`for (let i = 0; i < 5; i++)` (line 687) - it compares indices 0 through 4 only. **Best
single-player score is never used to break a tie.**

It gets worse than "the rule is ignored," which is why I am flagging it rather than just
noting it. The *rank grouping* three lines later compares all six:

```js
const same = prev.rawScore === cur.rawScore && prev.tb.every((v, idx) => v === cur.tb[idx]);
```

So two teams level on the first five tiebreakers but differing on best-player points are
**sorted arbitrarily** (the comparator returns 0, so the stable sort keeps input order) and
then **given different ranks** - and therefore different standings points. Input order is
team-creation order. So in that situation the team that was added to the league first wins
the tiebreak, permanently and invisibly.

Rare - it needs an exact tie across score plus five cumulative stats - but it is a real
standings-points difference when it happens, and it is the kind of thing that surfaces as an
argument in Week 15.

**ANSWERED 2026-09-06. Scott: "yes that should be a 6th tiebreaker if at all necessary.
it does already keep track of that if i am not mistaken? so it should matter as a 6th
tiebreaker if needed."** It does keep track of it - every team carries a season-long
`cumulative.bestPlayer` record: name, position, points, and the week it happened. It was
recorded and displayed all along, and simply never consulted.

**Built the same day.** `rankTeamsWithTiebreak` now loops `i < 6`, so the comparator and the
rank-grouping check agree. Three consequences worth writing down:

- **Weekly ties are fixed by the same change.** There is one ranking function and one
  tiebreaker list; the weekly result and the season standings both run through it. See OQ-C.
- **Two identical teams now genuinely share a rank.** Under the old bound they might not: if
  a third team sorted between them on input order, the grouping check broke the run and
  handed two teams level on all six different ranks, and different standings points. That is
  the case `tests/parity.test.js` now asserts as a deliberate difference from the artifact.
- **Both full simulated seasons still match the artifact object-for-object.** The tie never
  fires in either, which is a fair measure of how rare it is - and of why nobody in the
  league would have noticed until the week it decided something.

The original decision is kept below, because it explains the shape of the tests.

Deferring a known defect needed a plan, or the next person silently "fixes" it. So through
Phases 1-4 the engine kept the artifact behaviour verbatim, one test asserted that behaviour
so a reflex "fix" would fail loudly and land the reader here, and a second skipped test
encoded the documented six-tiebreaker rule ready to be unskipped.

That is exactly how the change was made on 2026-09-06: one character, unskip one, delete the
other. **Both of those tests are now gone**, replaced by tests of the real rule. The plan
worked; it does not need preserving.

**Two findings from 2026-09-04 that the fix has now overtaken, kept because they change what
the defect actually did while it was live:**

- **"The team created first" was not even true.** Input order is `state.teams` order, and the
  teams query carried no `ORDER BY` (`src/storage/supabase.js`), so it was whatever PostgREST
  happened to return - not promised to be stable between two reads of the same league. Two
  screenshots on issue #29 showed different teams first. So an OQ-A tie was being awarded to
  an *arbitrary* team, not to the earliest one. The query now orders by `created_at`, then
  `id`, which is worth keeping on its own account: it makes team order deterministic
  everywhere, not only here. **If a tie of this kind ever fired before 2026-09-06, the winner
  may not have been the team the old text said it was.**

  **Half of that sentence was untrue until 2026-09-08 (issue #60).** The `ORDER BY` went
  into the CLIENT's read. `server/league.js` read teams unordered - and finalize runs
  server-side, on those rows, so the read that actually decides an OQ-A tie was still
  handing the engine Postgres heap order. What is left to decide, now that two teams level
  on all six share a rank and share standings points, is where equal ranks are sliced by
  array order: the champion of a dead-tied final (`standings.js:259`) and the last playoff
  slot (`standings.js:276`). Both were going to an arbitrary team; both now go to the one
  that joined first, which is what this page has said all along. **Nothing here was
  decided, and no rule moved** - a sentence that was aspirational became true. Scott is
  told because it makes a documented rule real, not because it changes one. The visible
  half was worse: the team cards traded places on every save while he entered stats.
- **It was visible mid-week, not only at finalize.** The live scoreboard added for issues #29
  and #30 ranks the week in progress through `rankTeamsWithTiebreak`, which was the point of
  routing the projection through the same function finalize uses. So the sixth tiebreaker now
  applies to the running scoreboard too, and the mid-week order matches the one the week will
  actually award.

### OQ-B. Blocks are not validated engine-side. **[ANSWERED 2026-09-06: confirmed]**
`SchemeForm` (line 1295) only offers your own **starters** when the scheme type is `block`.
`processSchemes` (line 565) does not re-check: it adds whatever `playerId` it is given to
`protectedIds`. In the artifact that is harmless, since the only way to submit is the form.

It stops being harmless when writes move server-side, because a crafted request could block
*another team's* player, or a bench player. The server has to enforce what the form
currently enforces.

**Provisional answer: yes - Block protects one of your own starters.** The server will
validate exactly that, which preserves today's real behaviour (the form already allows
nothing else). Flagged as a **final confirmation item for the original designer**, since it
is his rule: the code has never enforced it, so the only evidence of intent is the form.

**ANSWERED 2026-09-06. Scott: "when you choose to protect/block when selecting a play
scheme, that means you can protect one player from your roster so they are not stolen from
you. It does not protect someone else's player, that would not make sense. It only protects
one player from your roster, whatever one you select, can not be stolen by another
managers team."**

**No code change.** The server already enforces exactly that, and the wording gap between
his "one player from your roster" and the validator's "one of your own starters" turns out
to be no gap at all: `processSchemes` only ever considers `roster.starters` when picking a
steal target, so a bench player cannot be stolen in the first place. Blocking one would
protect a man who was never at risk. Starters are the only players the rule can mean.

If bench players are ever made stealable, this answer has to be re-read before that ships -
at that point "one player from your roster" and "one of your own starters" stop agreeing.

**Re-read 2026-11-05 (OQ-36): the bench became stealable, and Scott's own words won.** A
Block now protects any one player on your roster, bench included, and the server checks
"your own roster" rather than "your own starters". Still never another team's player, and
still never a coach.

### OQ-C. Weekly ties are broken by season-to-date standing. **[ANSWERED 2026-09-06: confirmed]**

In `finalizeCurrentPeriod` (line 740) the `tb` array is the team's **cumulative** totals
*before* this week is added. So when two teams tie on raw score in a given week, the tie goes
to whoever is already ahead in the season - the rich get richer.

This one is consistent with how `RulesTab` describes it, so I think it is deliberate. Noting
it because it is a design choice worth being sure about rather than an accident.
**Recommendation: leave as-is.** Confirm.

**ANSWERED 2026-09-06. Scott: "weekly ties should follow the same tiebreaker rules as the
standings."** That is what the code does, so nothing changed here directly - there is one
ranking function and one tiebreaker list, and both the weekly result and the season
standings go through it. Worth being explicit about what that means in play: the tiebreakers
are *season-to-date* totals as they stood before this week was added, so a weekly tie goes
to whoever is already ahead in the season.

**OQ-A changed this indirectly and he should know it did**: because they share the function,
best single-player score is now the sixth tiebreaker for a *weekly* tie too, not only for
the standings. That follows from his answer rather than cutting against it.

### OQ-D. The Coach can be your "best player." **[ANSWERED 2026-09-06: leave as-is]**

`bestThisPeriod` (line 735) considers all six starters including the Coach, so a Coach win
(2 pts by default) can be recorded as your best single-player performance - and given
default scoring, in a low-scoring week it sometimes will be. Elsewhere the rules treat the
Coach as a special case ("Coaches can never be stolen, redrawn, or blocked").
**Recommendation: leave as-is unless you meant best *player*, excluding the Coach.**

**ANSWERED 2026-09-06. Scott: "A coach can technically be your best player I guess.
technically the coach is a part of your roster, so we can just leave it as 'best player' if
somehow that ever happens that your coach got you the most points by a position on your
roster."** Left as-is. Note this now has slightly more weight than when it was written:
since OQ-A, best single-player score actually breaks ties, so a Coach can decide one.

### OQ-E. Stats stay with the slot, not the player.

`statsEntry` is keyed `[teamId][slot]` (line 415). If a lineup swap happened after stats were
entered, the numbers would stay attached to the slot and silently apply to whoever now
occupies it. In practice `rosterLocked` is set during the stats phase, so this is nearly
unreachable today.

My schema keys `stat_lines` the same way for behavioural fidelity, but also records
`player_id` at entry time so per-player history works. **Recommendation: keep slot-keyed,
and additionally have the server reject stat writes while the roster is unlocked**, which
closes the gap without changing anything you would notice.

**[IMPLEMENTED IN PHASE 3a; CONFIRMED 2026-09-06 - Scott asked for it in plainer terms, and once it was described as "stats are filed against the slot, not the man, so the server refuses stat entry whenever rosters are not frozen", kept the guard.]** `setStatLine` now
returns 409 if the roster is unlocked. The slot-keyed rule itself is untouched; only the
window in which it can misattribute points is closed. The rosters are already locked
throughout the stats phase in normal play, so this rejects only requests the weekly flow
cannot produce - nobody following it will ever see the message. Same footing as OQ-B: if
you want it the other way, it is a few lines in `server/operations.js`, not a schema
change.

### OQ-F. Locks are per-player today, per-slot in my schema.

`lockedPlayerIds` (line 414) is keyed by player id for the whole period; I put `locked` on
the roster slot. Equivalent in practice, since a player occupies exactly one slot at a time,
and simpler to enforce. Flagging it as a deliberate, behaviour-preserving change rather than
letting you discover it later. **Recommendation: proceed.** No action needed unless you see
a case I have missed.

> **Since 2026-09-05 (OQ-11), that column is only half the answer.** `roster_slots.locked`
> is now specifically the MANUAL lock - the one the commissioner presses. The other half
> is computed from the league's lineup-lock policy and this week's kickoff times, and is
> never stored, because a lock that fires at one o'clock is a fact about the clock rather
> than something to write down. Anything asking "can this player be moved?" asks
> `isPlayerLocked()`; the manual lock still wins over the schedule.

### OQ-G. The scoreboard-first layout. **[BUILT 2026-09-04 - three parts to confirm or send back]**

Issues #29 and #30 said the same thing from two ends: through the whole week the app is
actually being played, nothing on League Home, My Team or Weekly Results answered "how is
the league doing", and the running scoreboard that already existed was the third sub-tab of
Rosters, underneath the commissioner's stat-entry wall.

That is presentation, not rules - no engine behaviour changed and `parity.test.js` is
untouched - so it was built rather than deferred. But three of the calls inside it are
Scott's to redirect, and each is deliberately cheap to reverse:

1. **A bare league link now opens the Scoreboard, not the standings.** `/l/<id>` used to
   mean League Home. It means the week in progress now, and the standings are
   `/l/<id>/home`. Nothing breaks - every deep link that names its tab is unaffected - but
   an existing bookmark to a bare league URL opens somewhere different. **Reverse:** set
   `DEFAULT_TAB` back to `"home"` in `src/routing/index.js`. One line, one test.

2. **The live table shows a projected Std Pts column.** It says what the week would award
   if it finalized right now, and it is computed by the same three engine calls finalize
   makes, so it cannot disagree with the real thing. Two consequences worth saying out
   loud: it is a projection and moves as stats arrive, and because it ranks through
   `rankTeamsWithTiebreak` it puts **OQ-A** on a screen people read mid-week. **Reverse:**
   pass `showProjection={false}` in `src/components/scoreboard.jsx`.

3. **Rosters collapsed.** Each team is one line - name and total - and opens on a tap; your
   own opens by itself. It was six full cards of twelve players each, which is the
   scrolling both issues complained about. **Reverse:** default `open` to `true` in
   `TeamRosterCard`.

Also moved: the commissioner's stat entry left the Rosters hub for the Commissioner tab,
where it sits with Deal and Process Schemes and opens by default while a week is live. Lock
Rosters, Pull Stats and Finalize Week went with it and are one tap in, not two.

### OQ-H. First-run guidance. **[BUILT 2026-09-04 - four calls to confirm or send back]**

Issues #24, #25, #26 and #27 are one complaint from four angles: the app never says what
to do next. A new commissioner lands on an empty standings table with ten flat sub-tabs; a
new manager lands on everybody else's zeroes; nothing states the weekly cycle; and pressing
Submit Scheme appears to do nothing because the confirmation is several screens above the
button.

All of it is presentation - nothing touched `src/engine/`, and `parity.test.js` is
untouched - so it was built rather than deferred. Four of the calls inside it are Scott's:

1. **There is a seventh nav pill.** Help sits beside Rules rather than merging into it,
   because Rules reads out the league's live scoring config and is reference, while Help is
   a walkthrough. The cost is real and was warned about in the NAV comment in `src/App.jsx`:
   the nav wraps rather than clips, and a commissioner at 375px can now reach a third row of
   pills - the point at which that comment says it should be a menu. **Reverse:** drop
   `help` from `NAV` in `src/App.jsx` and render `HelpTab` as a sub-tab of Rules; the route
   can stay, so links keep working.

   **Answered by Scott, 2026-11-14: the Help tab is gone.** Most of it restated the Rules
   or described machinery a player never needs. What survives is one last section on the
   Rules tab, "Using the app" - where to do things, about six lines. `/help` links land on
   Rules. The welcome card and the Next line now point at Rules too.

2. **A welcome card interrupts on first entry.** Once per person per league, dismissible,
   with a 44px close button and a tap-anywhere backdrop. "Seen it" is in `localStorage`
   (`src/storage/firstRun.js`), which means it re-shows on a new device. The alternative is
   a column on `league_members`, which is a migration against a live season - the trade is
   written up in that file. **Reverse:** stop rendering `WelcomeOverlay` in `src/App.jsx`;
   the persistent `NextStepNote` underneath it stands on its own.

3. **Redeeming an invite now lands a manager on My Team, not League Home.** Standings for a
   league you joined ten seconds ago are not your business; your roster is. **Reverse:** one
   line in `onRedeemInvite`.

4. **The submitted scheme is rendered twice on My Team** - once where the artifact put it,
   at the top, and once immediately above the submit button, which is what issue #27 asked
   for. The button also has a busy state and a short "Scheme submitted" acknowledgement.
   **Reverse:** drop the second `SchemeSummary` in `src/components/scheme.jsx`.

**One thing worth Scott's eye more than the four above.** Writing the help text surfaced
that the app has **no automatic roster freeze at all** - no Thursday cutoff, no kickoff
timer, no scheme deadline on a clock. Both locks are buttons the commissioner presses:
"Lock Rosters for the Weekend" closes scheme submission, and a per-player lock (pressed as
each real game kicks off) is what freezes an individual starter. The Rules tab already
describes this correctly under "Lineup Lock & Injury Swaps", and every new sentence was
written to match it - `tests/guidance.test.js` carries a regression guard that fails if any
of the copy starts promising a weekday or a kickoff deadline.

That is a description of the app, not a complaint about it. But it means **the real scheme
deadline is whenever the commissioner happens to press Process Schemes**, which is a social
arrangement rather than a rule, and a league that grows past its founders will probably want
it to be a stated time. If Scott wants a deadline to actually exist in the product, that is
a rules change and a new question - it is not one of these four.

### OQ-I. A manager cannot see the scheme they submitted. **[FOUND 2026-09-04 - not fixed]**

Found while building the guidance for #27, and it makes that issue worse than it was
filed. #27 assumed the confirmation existed and was merely several screens above the
button. It does not exist at all: **`state.schemes` is always empty in a browser.**

Two conditions that cannot both be true:

- `read_resolved_schemes` (`supabase/migrations/20260818050000_invites_and_league_scoping.sql:160`)
  lets a browser select a scheme only where **`resolved_at is not null`**.
- `hydrate.js:203` builds `state.schemes` from exactly the rows where
  **`resolved_at == null`**.

So the intersection is empty, every time. Verified on the local stack: an unresolved
scheme inserted directly for a team's current period is invisible to that team's own
signed-in browser after a reload.

What that costs, all of it pre-existing:

- `SchemeSummary` never renders - the "Your submitted scheme for Week N" line is dead code
  in practice, on both of the places it is mounted.
- The submit button never becomes "Update Scheme", and the form never re-populates from
  what was submitted (`src/components/scheme.jsx`, the `useEffect`).
- A manager has no way at all to check what they picked, which is the actual complaint
  underneath #27.
- The new guidance inherits it: the next-step line goes on saying "submit a scheme" to
  somebody who already did.

**Not fixed here, deliberately.** The fix is a migration - let a member read their OWN
unresolved scheme while still hiding everyone else's - and that is `db:push` against a
live season, which is Kyle's to run. It also brushes against **OQ-9**, whose comment in
that migration says an unresolved scheme "must not leak mid-week even to the league it
belongs to". Reading the intent, that is aimed at other managers, and your own scheme is
not a leak to you - but it is the designer's information-visibility call to confirm, not
a drive-by change to an RLS policy.

The alternative, no migration: have the server return the submitting team's own scheme
from `submitScheme` and hold it in local state. Cheaper, and it survives a reload not at
all, which is most of the value.

---

### OQ-J. The roster row is a playing card now. **[BUILT 2026-09-07 - two calls left for Scott]**

Issue #33 asked for a denser player row - position chip left, points hard right, three
tight lines - and Scott's screenshot on 2026-09-07 marked up the same row with two
specific notes: make the position the loud thing, and put the game's date and time where
the repetition was.

Built, and presentation only. **No engine behaviour changed and `parity.test.js` is
untouched.** What a row says now:

- **The slot label and the suit badge are one miniature playing card**, rank in the
  corner and the position's pip under it. It was two objects saying nearly the same word
  next to a meta line that said it a third time.
- **The position is said once.** Beside the NFL team it is gone - except on FLEX and the
  bench, where the slot and the position are different facts (a running back in the FLEX)
  and dropping one would lose information rather than remove a duplicate.
- **This player's own kickoff, day and time**, in the reader's timezone. It is
  `periods.kickoffs` - the same schedule the lineup lock reads - so the card cannot name
  a time the lock disagrees with, and it says nothing at all for a bye week or a week
  whose times have not been read yet. **This answers question 3 on the issue: yes to the
  kickoff, no to the opponent** - the kickoff map is keyed by team, and two teams sharing
  a 1:00 PM slot are not thereby playing each other, so an opponent would be a guess.
- **Status (OUT, IR, BYE) is a pill on the name line**, beside LOCKED, instead of buried
  after a pipe in the middle of a sentence.
- **"Locks Sun 1:00 PM (Detroit Lions)" under every gametime row is gone.** The row now
  carries that time itself, and the note above the lineup already says what the league
  locks on. Three sayings of one fact.

**The two questions the issue left open, and what was assumed:**

1. **The bench got the same treatment** - same card, same kickoff line - because deciding
   a swap is exactly when a bench player's game time matters. It does not get points or a
   stat line, because a bench player has neither. **Send back if you want the bench thin.**
2. **A row is 70px tall where it was about 44** (64px on the bench), carrying two more
   facts. That is the trade the issue asked for - more per player - but it is the opposite
   of "shorter", so it is worth seeing on your own phone before it is settled. It does at
   least move every roster row past the 44px touch target **OQ-8** measured everything
   under.

## What is still open

Nothing blocks Phase 1. Remaining, in the order they are needed:

| Question | Needed before | Why it can wait |
|---|---|---|
| **OQ-B** blocks validated server-side | **Done and confirmed 2026-09-06** | Enforced in `submitScheme`. Block protects one of your own players from being stolen - and since only starters are stealable, "your own starters" is the same rule. |
| **OQ-E** reject stat writes while unlocked | **Done (Phase 3a)** | Enforced in `setStatLine`, and in `pullStats` since 2026-08-29 for the same reason - a pull is stat entry done quickly, and a lineup change after one would move the numbers to a different player. Confirmed 2026-09-06. |
| **OQ-6** notifications | Phase 3c | Now nearly free: magic-link sign-in needs the same SMTP provider notifications would. |
| **league visibility** (new, from OQ-10) | Phase 3d | Members-only or link-public, per league. Recommended: a setting, defaulting to members-only, with the existing league set public so nothing changes for it. |
| **OQ-4c** what counts as "yards"? | **Done - answered 2026-08-28** | Split into passing / rushing / receiving, each customizable. A rules change; built in `docs/PHASE-4-PLAN.md` stage 1. |
| **OQ-4b** is `TEAM_ROWS` curated or typed? | **Done - answered 2026-08-28** | Typed out of necessity. The pool is rebuilt from live starters; `teamRows.js` becomes a test fixture. |
| **OQ-4d** who owns the coaches, and are injuries tracked? | **Done - answered 2026-09-04** | Coaches are the commissioner's - the refresh never touches one. Injuries come from roster status; a hurt starter is marked IR and the next healthy man takes his place. |
| **OQ-3** history depth | Phase 2 | Schema already preserves it; this is about what we surface. |
| **OQ-C / OQ-D / OQ-E** rules quirks | **All confirmed 2026-09-06** | Weekly ties use the standings tiebreakers (unchanged); the Coach can be your best player (unchanged); the roster-lock guard on stat writes stays. |
| **OQ-F** per-slot vs. per-player locks | Anytime | Behaviour-preserving; noted so it is not discovered later. |
| **OQ-H** first-run guidance | **Built 2026-09-04** | Presentation only. Four reversible calls for Scott, and one finding: nothing in the app freezes on a clock. |
| **OQ-I** you cannot see your own scheme | **Soon** | A real bug, not a preference. Needs a migration (Kyle) and a nod on OQ-9's intent (Scott). |
| **OQ-13** is the standings-points ladder a rule anyone wants? | Anytime | Nothing depends on it - the default has never been changed. Raised because the panel is a button on a crowded phone nav for a lever nobody has pulled. |
| **OQ-14** should the weekly cycle run on a clock? | **Done - answered 2026-09-07** | Yes, per league, both switches off by default. Built the same day (issue #52). Makes 3am Thursday a real deadline and lets a week finalize unattended once its football is over. |

**The standing agenda is cleared.** OQ-A, OQ-B, OQ-C, OQ-D and OQ-E were all answered by
Scott on 2026-09-06 and are recorded in full above. OQ-A was the only one that changed the
game; the rest confirmed what the code already did.

**OQ-10 is answered: many.** What that changed is recorded in `docs/PHASE-3-PLAN.md` -
accounts, an `invites` table replacing `team_secrets`, league-scoped read policies, and a
landing page with three doors (sign in / redeem a code / create a league).

**What is left for the designer**, now that OQ-A, OQ-B, OQ-C, OQ-D and OQ-E are all
answered:

- **OQ-G**, the scoreboard-first layout - built 2026-09-04, three parts to confirm or send
  back rather than a decision to make.
- **OQ-J**, the roster row as a playing card - built 2026-09-07 from issue #33 and your
  own screenshot. Two calls left: whether the bench gets the same row, and whether the
  taller row is the trade you wanted.
- **OQ-12**, whether the clock should be allowed to open the stats window. Raised while
  building the scheduled pull; it is a rules decision, not a tidy-up. **Mostly overtaken
  by OQ-14** - automating the scheme step opens the window anyway - but still open for a
  league that automates nothing.
- **OQ-14 is answered and built, and two things in it are yours to look at**: the
  Tuesday hour (6am was chosen, not asked for), and whether to actually switch either
  one on in your league. Nothing is on until you say so.
- **OQ-19**, the Save Now button - removed 2026-09-08 from issue #69, because against the
  write queue it did nothing in the state the bar is in almost all of the time. Nothing
  replaced it: a failed write retries itself, and the banner says so. Putting it back is
  two lines if you want it back.
- **OQ-13**, whether "Standings Point Values by Rank" earns its place. Keep it, hide the
  button and leave the engine field, or take the rule off the board. Recommendation: hide.
- **OQ-25 is answered and built** - raised by Scott on 2026-09-08 while looking at the OQ-24
  mockups, and answered by him the same day: a player whose NFL team has no game is not
  dealt, stolen or redrawn, and comes back by himself the week his team plays. The dealable
  pool is about a sixth smaller in peak bye weeks. **Nothing is left open on it.**
- **The season archive**, held rather than built. **Tabled 2026-09-06, not declined** - "i do
  kind of like that? but maybe we table that one for now until we hash out all the other
  small issues we need to clean up first." Raise it again when the Phase 4 stage list is
  empty.
**OQ-4c and OQ-4b were answered on 2026-08-28 and no longer block anything.** Yards and
touchdowns split into passing / rushing / receiving at customizable rates, and the player
pool is rebuilt from current NFL starters. Both are recorded above and planned in
`docs/PHASE-4-PLAN.md`, which supersedes `docs/LIVE-DATA.md` as the thing to build from;
`LIVE-DATA.md` remains the provider survey and the reasoning behind the choice.

Five smaller questions came out of answering those two, and are listed in
`PHASE-4-PLAN.md` section 8 - the biggest is how the "top 150-200" filter should rank
players.

**OQ-11 was answered on 2026-09-05: lineup lock timing is a league option**, `gametime`
(each player at his own kickoff) or `weekly` (everyone at the week's first one), and it
defaults to `gametime` so no league's rules moved. What is left for the designer is not a
question about the code - it is choosing which one his own league plays.

**OQ-12 was raised on 2026-09-05 and is still open.** The stats pull now runs on a
schedule, and a league playing the `weekly` lineup lock freezes every lineup on the clock
- but writing stats still waits on the commissioner pressing Lock Rosters, which is a
separate, manual lock. Whether the clock should be allowed to open the stats window is
his call, and nothing was built either way.


---

### OQ-15. Should a yard be worth a fraction of a point? **[ANSWERED 2026-09-07: yes, to one decimal]**

**The complaint.** Scott: "right now as it reads (if i am reading this correctly), a
player with 55 yards total is 5 points and a player with 58 yards total is 5 points. it
should be 5.5 and 5.8 since technically the 58 yards is more than 55 and it would help to
clear up point totals overall at the end of the week so they are very easily read."

He read it right, and the split categories made it worse than he thought. Since the
2026-08-28 split each category floored on its own, so the yards were thrown away twice:

- **1 point per 10 rushing and receiving yards, a player with 5 rushing and 5 receiving.**
  Rushing floored to 0. Receiving floored to 0. **He scored nothing at all.**
- Scott's own expectation: 0.5 + 0.5 = **1 point**. And 5 rushing with 6 receiving = **1.1**.

**ANSWERED 2026-09-07. Scott: "the scoring should include decimal points. this makes the
game easier to follow ... that way the team gets credit for the yard rather than a player
having to reach another 9 yards to make it a full 2 points."**

Asked how precise, he chose **one decimal place**.

**What it does to the league.** Every score from here on is finer-grained, and two things
follow that are worth saying out loud:

1. **Ties get rarer.** Two teams landing on the same total was common with whole numbers;
   at one decimal it is unusual. The six tiebreakers still work, they will just be needed
   less. Nothing about them changed.
2. **The season has a seam in it.** Weeks already finalized keep the whole numbers everyone
   saw - see below - so a season that switches mid-way reads as whole-number weeks
   followed by decimal ones. That was the deliberate choice, not an oversight.

**Finished weeks do not move.** Asked what should happen to weeks already played, Scott
chose to leave them alone. In code that is exact rather than approximate: decimals were
added to the SPLIT scoring path only, and the legacy path - every stat line recorded
before 2026-08-28, which is what `tests/parity.test.js` replays - still floors exactly as
the artifact did. A full simulated season still comes out identical to the artifact's,
number for number, which is the proof that no finished week moved.

Where it lives: `computeStarterPoints` and `roundPoints` in `src/engine/scoring.js`;
rounded once on the player's total, and again on the team's, because twelve exact tenths
still sum to 40.99999999999999 in binary floating point. Covered by `tests/scoring.test.js`,
including both of Scott's own examples.

---

### OQ-16. Should the playoffs wait for a button? **[ANSWERED 2026-09-07: no - they start on a set week]**

**The bug Scott found, in his words.** "if the league was to start playoffs in week 16 ...
the comish would not be able to click that button in time to start playoffs after week 15
ends. week 15 would end, new rosters would automatically be dealt out at 6 am tuesday
morning for week 16 to all teams in the league. then if the commish hit 'start playoffs'
the rosters are already dealt, and multiple teams that are not in playoff contention would
have rosters. which shouldnt happen."

He is right, and it is worse than one week. `server/autoCycle.js` stopped dealing at
**week 18** and left the playoffs to the commissioner, so a league starting its playoffs at
week 16 would have had **16, 17 and 18** dealt to every team before anyone could intervene.
The Start Playoffs button and the automatic weekly cycle (OQ-14, shipped the day before)
could not both exist.

**ANSWERED 2026-09-07. Scott: "the playoff settings tab should have a week set for playoffs
to start in and it should have an additional setting to select the number of teams who make
the playoffs, as well as the format for how teams advance ... it should save and be set that
way for the season rather than having to click a button to 'start playoffs'. that button to
start playoffs should just be erased from the game entirely as it would serve no purpose."**

**The week is an NFL week**, not the league's own counter. Scott: "if the league selects to
have playoff start in week 16, that would be week 16 of the nfl season." A league that
joined in NFL week 3 calls that its week 3, so the two differ and the football calendar
decides.

**What it does to the league.**

1. **The decision moved to finalize, not to the scheduler.** The bracket is seeded the
   moment the previous week is scored, whichever hand scored it - the clock at 6am Tuesday
   or the commissioner on Monday night. Putting it in the scheduler instead would have left
   every league with automation switched off unable to reach the playoffs at all once the
   button was gone.
2. **Teams that miss the cut are never dealt a roster.** That is the whole point, and
   `tests/playoffs.test.js` asserts it directly.
3. **An unset week means the playoffs never start.** There is no button to fall back on.
   This is a real trap, so it is guarded in two places rather than left to memory: the
   league setup checklist carries it as a step that will not tick, and the Playoffs panel
   says so in as many words. Every league created before this change has a null week and
   will need one set.
4. **The settings lock once the bracket is live**, so a size or a ladder cannot be re-cut
   around teams already playing in it.

**A bracket has to fit.** Scott raised it himself: "if there are 8 teams making playoffs
and the format is 8, 4, 2, 1 you would need at least 3 weeks of playoffs to be played, that
could mean playoffs start in week 14 or 15 or 16." A ladder of 8, 4, 2, 1 is three weeks of
football, not four - nobody plays a round to stay champion. The panel does that arithmetic
on screen and warns when a bracket would run past week 18.

Where it lives: `playoffsDueToStart` and `seedPlayoffBracket` in `src/engine/standings.js`,
`savePlayoffSettings` and `playoffWeekSpan` in `src/engine/playoffs.js`,
`seasons.playoff_start_nfl_week` from `supabase/migrations/20260908000000_playoff_start_week.sql`.
The `startPlayoffs` server route and its storage plumbing are gone; the engine function of
that name survives only as the seam `tests/parity.test.js` replays the artifact through.


---

### OQ-17. A failed write leaves the league half-changed. **[FOUND 2026-09-08 - one for Kyle]**

**How it surfaced.** Scott played test weeks locally the day after OQ-15 shipped and hit:

> couldn't save that change. upsert period_results: invalid input syntax for type integer: "26.2"

The immediate cause was a column that had been missed - `period_results.raw_score` was still
an `integer` after scoring gained decimals, fixed by
`supabase/migrations/20260908010000_raw_score_decimal.sql`. That part is closed.

**The part that is still open is what the failure DID.** `persistBlob` in `server/league.js`
walks the tables in order and upserts each one on its own:

```js
for (const table of WRITABLE) {
  ...
  const { error } = await db.from(table).upsert(rows, { onConflict: "id" });
  if (error) throw new Error("upsert " + table + ": " + error.message);
}
```

There is no transaction around the loop. `periods` is written before `period_results`, so
when the second one threw, the first had already committed. Scott's league advanced three
weeks with **no results rows behind them** - the Scoreboard showed nothing for weeks 3, 4
and 5 while the app cheerfully offered to deal week 6. Two facts that must always agree -
"this week is finalized" and "this week has results" - had silently come apart, and the only
sign was an error banner about a different thing.

**Why it has not bitten before.** Every previous failure in that loop was an authorization
or version conflict, and those are refused by `guard()` before any table is touched. A
mid-loop failure needs a write that is legal, passes every check, and is then rejected by
the database itself - which, until a column type went stale, essentially could not happen.

**Recommendation, and it is Kyle's call because it is his layer.** Wrap the whole decompose
write in one Postgres function and call it over RPC, so the loop either lands completely or
not at all. supabase-js cannot open a transaction across separate `.upsert()` calls, so this
is a schema change rather than a client one. The alternative - ordering the tables so the
most fragile writes go first - only narrows the window and would have to be re-reasoned
every time a table is added.

**Until then**, a write that dies mid-loop needs the league restored from the previous state
rather than retried, and the retry banner ("Save failed - retrying automatically") is
actively misleading in that case: it retries a write whose earlier half already succeeded.

Not urgent for a league that is not yet live on this branch, and squarely in the way of one
that is.

---

### OQ-18. A league you are finished with. **[ANSWERED 2026-09-08: the commissioner deletes it]**

**Asked and answered by Scott on 2026-09-08**, in one breath:

> i would like a league delete button. i have run a few test leagues on the live site and
> would like to delete a few of them when i start a real one for a season. I need the
> ability to delete leagues once they are over or for whatever reason. commissioner should
> have that ability.

Nothing in the product could remove a league. The only way was a database console, which is
Kyle's - so a season that ended, or a league made while learning the app, stayed on the
front door forever. **Built the same day.**

**What it does.** Commissioner -> **Reset / Delete** -> Delete League. It removes the league
row, and every league-scoped table cascades from it: teams, players, rosters, schemes, stat
lines, weekly results, standings, invitations, memberships and the activity log. The screen
says how many teams and finished weeks are about to go, and the commissioner types the
league's **own name** - not a stock phrase - to confirm. The server checks the name again
before it deletes anything. Afterwards the app returns to the front door, because there is
no longer a league to be looking at.

**Three calls made in the building of it. Scott confirmed all three on 2026-09-08**, so
they are settled rather than provisional:

1. **The commissioner's, not the site admin's.** It sits beside Reset League, which is
   already his, and it is authorized the same way - a `league_members` row saying
   commissioner. The alternative was to put it on `/admin` beside the head coaches, which
   would have made deleting somebody else's league a thing two people can do.
2. **Reset stayed.** They are different answers to different questions: Reset empties a
   league and leaves it standing for another season; Delete takes it away. The panel says
   so, and points at Reset for anyone who only wanted to start over.
3. **One league at a time, from inside it.** There is no "delete" beside each league on the
   front door. That list is where somebody taps quickly, and it is the one place where
   deleting the wrong one is easiest - so removing a league means opening it first. Three
   test leagues is three deliberate trips, which for a thing with no undo seemed the right
   trade. **Confirmed by Scott on 2026-09-08**: "i like the delete league within the league
   itself. not on the main league list page. so we will keep it within the league commish
   tools." So the front-door list stays a list of doors and nothing else - if a delete ever
   does appear there, it is a decision to reopen, not a gap to fill.

**What a commissioner loses, and it is worth knowing before pressing it.** There is no bin
and no undo. `npm run db:backup` is the only copy of a league that exists, it is Kyle's to
run, and it is not on a schedule - so a league deleted between backups is gone for good, and
so is it for every manager who was in it. They are not told; they simply find the league
missing. Notifying them is OQ-6's problem, unbuilt.

**The other half of the same ask: the header.** Scott, the same day - "the name of the
league itself should be displayed somewhere on the page where the league is being played.
at the very top it says PIGSKIN POKER, which is fine, but maybe it says the league name and
then pigskin poker is displayed somewhere else." Built as an eyebrow: PIGSKIN POKER in 11px
gold caps, the league's name in the h1 below it with the suits, the role badge under that.
**Confirmed by him on 2026-09-08 - "header looks good."** Nothing further is open here.

#### Follow-up, the same day: Reset League was removed after all

**Decision 2 above lasted a day.** It said Reset stayed - "different answers to different
questions" - and that is now reversed. Recording the provenance honestly, because the two
entries are hours apart: **Scott's agreement was relayed by Kyle rather than given here
directly, and it was soft** - "he seems fine with it." If Scott reads this and disagrees,
the decision is his and this is the entry to reopen; putting Reset back is a small change.

**What prompted it.** Kyle's reading, which the code bears out, is that the remaining case
for Reset was a scenario nobody actually has: resetting a *real* league. Sorted by who
serves each job once Delete exists:

- **A test league** - Delete serves it better, and it is the reason Scott asked for Delete
  (*"i have run a few test leagues on the live site and would like to delete a few of
  them"*). Locally it is `npm run db:reset`.
- **"I set this league up wrong"** - Delete and recreate. The cost is re-inviting managers,
  which only bites once managers have joined - and that is precisely the case where Reset
  failed anyway (see below). It covered this job only in the situation where nobody needed
  it.
- **"Start next season"** - Reset was structurally wrong for it, and always had been. See
  OQ-2.

Redundant on two, wrong on the third.

**It was also broken, and had been since accounts shipped.** Reset set `teams = []` and went
through `replaceLeague` -> `persistBlob`, whose delete pass removed the team rows;
`league_members.team_id` is `on delete set null` and the same table carries
`check (role = 'commissioner' or team_id is not null)`, so the cascade violated the check.
The commissioner typed RESET LEAGUE, watched five retries over ~15 seconds, and got a raw
Postgres message in the save bar. It worked only in a league nobody had joined. Issues #47
and #49 carry the detail; both close with this change. Nobody had reported hitting it,
which is its own evidence about how wanted the button was.

**One thing it did that Delete does not, and it is worth knowing.** Reset kept the league's
id, its settings and its corrected player pool. That gap is real, it is the archive's job,
and OQ-2 now carries it along with the January 2027 date by which it matters.

**A related sentence went with it.** The Playoff Settings card, once a bracket has started,
used to end "Use Reset League to start over." Scott's instruction was to drop it entirely
rather than repoint it at Delete, and that is the honest answer: those settings are locked
for the season precisely so a bracket cannot be re-cut around teams already playing in it,
and Reset was never a good escape from that.

### OQ-19. The Save Now button did nothing. **[ANSWERED 2026-09-08: it stays gone]**

**Raised as issue #69 by Kyle, built the same day, and the decision is still Scott's** - it
takes a control off the header, which is a look-and-feel call rather than a port cleanup.
If the answer is "put it back", putting it back is a two-line change.

**What it was.** The header save bar carried a **Save Now** button, straight out of the
artifact (`LegacyProject/PigskinPokerCode.jsx:942`). There it called `doSave(state)` - a
full write of the whole league blob - and it was a genuine escape hatch, because a failed
write left the league stale and there was nothing else to press.

**What it had become.** In the port it called `queue.flush()`. That opens with "if nothing
is pending, re-emit the same status and return". The bar reads **Saved** almost all of the
time, and in that state pressing the button wrote nothing, retried nothing, and changed
nothing on the screen. A control that claims to save and does not is worse than no control,
because somebody presses it and believes something happened.

The other theory - that it flushes a debounced write early - does not survive the numbers:
the debounce is 400ms and fires on its own regardless. No finger gets there first.

**What it could still do, and why nothing replaced it.** One case was real. After a failed
write the entry goes back on the queue behind a backoff of `3s x attempts`, up to 15
seconds, and a flush skips that wait. Issue #69 recommended re-homing that as a **Retry
now** button inside the save-failure banner, and it was built that way first.

**Kyle sent it back on 2026-09-08 - "drop it" - and he was right.** The banner already
appears under the bar and already says the retry is automatic, so the button would have been
a new control invented on the way out of removing one, for a wait of at most 15 seconds, in
a state almost nobody ever sees. Nothing was lost by not building it: the write still
retries, five times, on its own. **So the manual flush has no button anywhere in the app
now.** `queue.flush` is still called by `visibilitychange` and `beforeunload`; nothing
presses it by hand.

**Why it is worth the change at all.** OQ-8 measured the sticky header at 217px of an 812px
phone and every control under the 44px touch target - the header buttons at 28px, this one
among them. Removing it does not fix the header, but it is the easiest row to give back,
because nothing is lost with it.

**Nothing about the save guarantee moved.** Coalescing, the debounce, the retries, the
backoff and the promise that nothing is lost are all exactly as they were. What went is a
button, not a behaviour.
`docs/DATA-MODEL.md` says so in the "save guarantee" section, which used to list the button
among what was kept.

**The question for Scott:** the bar now reads "Saved at 3:42" with no button beside it. Is
that the header you want, or would you rather have the button back?

**Answered by Scott on 2026-09-08: "yeah im fine with save now being gone."** So the
removal stands and this is closed - no two-line change needed, and nothing is waiting on
him here.

One knock-on, recorded because it lands somewhere else: the button was 16px of the sticky
header, so its removal is also a small down-payment on OQ-8, which is about that header
being 217px of an 812px phone. Measured after the merge, the header is 236px for a manager
with the league name in it - the name arrived with OQ-18.

### OQ-20. The week's action was three taps down. **[ANSWERED 2026-09-08: it moves onto the week screen, and the tab is renamed]**

**Scott raised this himself on 2026-09-08**, and it is the sharpest statement of what the
game is that this file has:

> I think "activity" is a big part of the game. I believe one of the few things of this
> game is picking a play scheme and then getting to see who you stole or drew at random.
> It is also fun to see who else got stolen and blocked and redrew.

**What it cost to find.** Opening the app cold landed on the Scoreboard, which said nothing
had happened; the log was League, then Activity, the third sub-tab behind a standings table
nobody came for. What arrived was every week ever in one list, newest first, in 13px
`--text-dim` prose with no separation between three hours ago and last month.

**The decision, out of five placements and three treatments drawn at phone size:**

1. **The current week's events sit on the week screen**, in a card between your own team
   card and the league table. One list, everyone's events together, with the rows naming
   your team tinted and railed in gold. Not split into "yours" and "theirs" - the fun is
   partly that the whole league watched the same thing happen to you.
2. **The scheme becomes a coloured chip** - Block blue, Steal red, Redraw purple, reusing
   the suit colours a roster row already wears. Everything that is not a manager's action
   (a finalized week, the clock, a warning) takes a quiet chip so every row keeps one shape.
3. **The tab is called "Week"**, not "Scoreboard". The old name stopped being true when the
   screen stopped being a scoreboard; "Week" is also the shortest label in the nav, where
   "Scoreboard" was the longest, which buys back a little of the header room OQ-8 is about.
   **Only the label changed - the route key is still `results`, so no saved link breaks.**

**What was considered and not taken**, recorded so it is not re-proposed as new: its own
nav tab (a seventh pill, and still somewhere you must decide to go - it works better later
as the "All weeks" destination, which is what the link now does); a one-line ticker under
the week banner (one event at a time, and another line of header); rearranging the whole
screen into a single "everything" feed (the same idea with far more work); and putting the
action ABOVE your own score (right on Thursday, wrong on Sunday, and nothing on the screen
knows which day it is).

**The honest limit, and the question it leaves open.** An activity entry is
`{ id, period, periodLabel, ts, type, text }` - prose and nothing else. There is no acting
team on it, no player ids, no structured anything. So:

- The chip comes from `type`, which is solid.
- **The sentence is the engine's own words, verbatim.** The mockups Scott approved showed
  shorter, punchier lines ("You took Ja'Marr Chase from Full House Flyers, and gave up Tank
  Dell") - those are NOT what shipped, because rewording them means changing what
  `processSchemes` writes, and `tests/parity.test.js` compares whole states against the
  artifact after that call. That is a rules-adjacent change and it is his to ask for.
- **"Is this row mine" is a name match** against the text. A miss leaves a row untinted; a
  false positive tints a row that only mentions you. Both are better than the flat list this
  replaces, and neither can corrupt anything.

**So OQ-21 is the follow-up**: should the activity log carry real fields - the acting team,
the players, the position - instead of only a sentence? That would buy the punchier wording,
reliable "your row" marking, and a feed that could be filtered. It costs an engine change, a
parity update, and a migration, because `decompose.js` writes `payload` empty today and a new
field would not survive a save. Not started; waiting on him.

**REFINED the same day, after measuring the built screen.** The arrangement was chosen from
mockups in which "Your week" was drawn as a small card - team name, rank, big score, about
110px. **The real card was 599px**, because it also carried your six starters with their
stat lines, and that pushed the action card to 940px on an 812px phone. So the
commissioner, who has no team card at all, saw the action immediately, and a MANAGER - the
person it was built for - never saw it without scrolling a full screen. Measured, not
estimated, in the running app.

Scott's call: **the lineup comes off the week card entirely.**

> so i like having your own score displayed, but you dont need to see your roster under
> that tab. you would see your roster under "my team" and then everyone elses rosters and
> player pools on the "rosters" tab, right?

Right, and checked before acting: **My Team** carries your starters WITH their points, your
bench, your swaps and your scheme; **Rosters** carries every team's roster and the
free-agent pool. The block on the week card was duplication rather than the only copy - both
it and My Team's points arrived together in issue #29, when My Team showed a lineup with no
points on it at all. That is long fixed.

So the week card is now the part that answers "how am I doing" in one glance - week, team,
rank, gap to the leader, top scorer - plus a **"My lineup" link** to where the lineup lives.
That link was not asked for; it is one line and exists so a manager used to finding his
starters here is told where they went. **Scott kept it on 2026-09-08** - "keep the my
lineup link, looks good."

Measured after the change, same phone: the card is **121px**, the action card starts at
**462px** and all but its last 23px is on the first screen, and the league table follows at
848. The commissioner's view is unchanged.

### OQ-21. Should an activity entry carry real fields, or just a sentence? **[ASKED 2026-09-08 - ANSWERED: not now]**

Opened by the build of OQ-20, and **answered by Scott the same day: "for now the sentence
looks fine."** Not declined - deferred, and worth leaving written down because the reason it
is hard is not obvious.

**What an entry is today.** `{ id, period, periodLabel, ts, type, text }`. The prose is
written by the engine at the moment the scheme resolves, and it is the only record of what
happened - there is no acting team on it, no player ids, no position.

**What that costs the week card.** Two things, both visible:

- The sentence is the engine's own words and cannot be shortened or restructured by the UI.
  The mockups showed "You took Ja'Marr Chase from Full House Flyers, and gave up Tank Dell";
  what renders is "Pocket Aces stole WR Ja'Marr Chase from Full House Flyers (dropped Tank
  Dell). Full House Flyers received Rome Odunze (free agent) in return."
- "Is this row mine" is a **name match** against the text, so the gold rail is a good guess
  rather than a fact. A false positive tints a row that merely mentions you.

**Why it is not a small change.** Three things have to move together:

1. `processSchemes` and `finalizeCurrentPeriod` would have to write the extra fields, which
   is an engine change - and `tests/parity.test.js` compares whole states field for field
   against the artifact after those calls, so it fails by design until it is updated.
2. `decompose.js` writes `payload: {}` for every event, so a new field would not survive a
   save and reload. That means a migration and a change to both decompose and hydrate.
3. **Every event already recorded would still be prose only.** Whatever reads the new fields
   has to keep working without them, forever, or the log's own history stops rendering.

**What it would buy**, when it is worth doing: the shorter wording, a gold rail that is
correct rather than probable, and a feed that could be filtered - "just my team", "just
steals" - which is not possible against a sentence.

### OQ-22. Can a team block the same player two weeks running? **[ANSWERED 2026-09-08: yes - no cooldown]**

Scott raised it and answered it in the same breath on 2026-09-08: **"sure. why not. thats what
they were dealt they can do whatever they want."**

**This is a confirmation, not a change.** Nothing in the game remembers last week's scheme.
`processSchemes` clears the board when it is done (`next.schemes = {}`,
`src/engine/schemes.js:182`), so a new week opens with no record of who protected whom, and the
Block picker offers a manager all six of his current starters with nothing filtered out
(`src/components/scheme.jsx:58`). No code moved for this answer. It is written down so that a
later session reading "can you block the same guy every week?" as a loophole does not add a
cooldown to close it.

**What makes it rarer than it sounds, and it is worth knowing.** Rosters are re-dealt from the
whole active pool every week (`src/engine/deal.js`) - a manager does not carry a player forward
by choice. So blocking the same player two weeks running only comes up when the deal hands him
back, which is luck rather than strategy. The one case where it is a genuine repeated decision
is a star who keeps being dealt to the same team.

**And Block only stops a steal.** A protected player is skipped when another team's Steal looks
for a victim (`src/engine/schemes.js:86`); he is not protected from anything else, and blocking
does not hold him on the roster into next week. So the cost of repeating it is the same as it
ever was: the manager spent his one action for the week.

*Numbered OQ-22 rather than OQ-19: this was written on 2026-09-08 against a main that did
not yet have Kyle's OQ-19 (the Save Now removal, issue #69), and OQ-20 and OQ-21 went to the
week screen the same afternoon.*

---

### OQ-24. The roster row never said who a player was up against. **[ANSWERED 2026-09-08: it does now - option B of four]**

Scott: **"each player has their roster position, the team they play for, and their game time
and date. it also needs their opponent next to the date and time of the game. So maybe next
to each players name it has the abreviation of the players team next to their name, then
underneath the name it says the players game date, time, and opponent."**

**What the row was missing, and what it was wasting.** It already carried the kickoff - that
went in with the playing-card row (OQ-J, issue #33) - but it spelled the NFL team out in full
to do it: "Philadelphia Eagles - Sun 9/14 8:20 PM". On a 375px phone that is most of a line
spent on a fact you have already read off the player's name, and the fact a manager actually
wants before choosing a block - who the man is playing - was not on the screen anywhere.

**Four mockups were drawn and Scott picked B.** The others were A (kickoff first, opponent
trailing), C (the matchup on its own line above the time), and D (the game right-aligned in
its own column, the way ESPN does it).

What B is:

| | |
|---|---|
| Name line | the player, then his team as a small gold chip - `Jordan Love` `GB` |
| Under it | `at NYJ - Sun, 9/20 1:00 PM` - the matchup FIRST, the time trailing |

**The matchup leading the line is the whole of what made B different.** Every row starts with
the same kind of fact, so the matchups line up down the left edge of the card and read in one
pass, instead of being hunted for at the end of six sentences of different lengths.

**Three calls inside it, all reversible, all worth knowing:**

- **`vs` at home, `at` on the road.** Free: the schedule names both teams in a game, so
  knowing the opponent is knowing which side he is on. A road game at 8:20pm is a different
  proposition from the same time at home. **Reverse:** drop the preposition in
  `slotMetaLine`.
- **A bye says "No game this week" out loud** - but ONLY once the week's kickoff times have
  actually been read. Before that every player looks identical to a bye, and the row would
  announce thirty-two of them. `weekScheduleKnown` is what tells the two apart.
- **The commissioner's stat-entry row got the chip too.** It shares `slotMetaLine`, so
  without it that screen would have been the one place showing a player with no team on him
  at all. It earns its place there: for a Coach that row is where Win/Tie/Loss gets typed,
  and the opponent beside it is the game being recorded.

**Where the opponent came from: nowhere new.** `kickoffsFromGames` has always read
`home_team` and `away_team` to know which team to file a kickoff under, and then dropped both
names on the floor. Each entry in `periods.kickoffs` grew from a bare timestamp into
`{ at, opp, home }`. **No migration** - the column is jsonb - and **no rules moved**;
`src/engine/` changed only to read the new field.

**The compatibility half matters more than the feature.** Every period already finalized
holds bare timestamps, and so does a current week until its schedule is next read, so both
shapes are live at once and will be all season. `kickoffAt` reads either, and
`tests/lineupLock.test.js` keeps its whole suite on the OLD shape deliberately - so every
lock assertion in it is the compatibility test - then runs the interesting ones twice.

`src/engine/nflTeams.js` is new: the 32 teams and the three letters each is written as. The
feed's own team table is now derived from it, because two hand-written team tables in one
repository is one rename away from the screens and the schedule reader disagreeing.

---

### OQ-25. Should a player on a bye be dealt at all? **[ANSWERED 2026-09-08: no - not dealt, not stolen, not redrawn]**

Raised by Scott the moment he saw the mockups: **"kittle should not be rostered with no game
being played. he should be in the 'bye' pool of players right?"**

**Half of that is already true, and the half that is missing is the half that matters.**

- `dealRosters` deals only players whose status is `Active` (`src/engine/deal.js`). A player
  marked **BYE** is genuinely out of the deal, out of the free-agent lists, and unstealable.
  The status exists, the pool screen has a tab for it, and the engine honours it.
- **Nothing ever sets it.** The only way a player becomes BYE is the commissioner choosing it
  from the dropdown on the Player Pool screen, one player at a time. The weekly pool refresh
  reads the depth charts, which say who is fit - Active, OUT, IR - and know nothing about
  what week it is, so they never set BYE.

**So in a real week, six teams are on bye and their forty-odd players are dealt exactly like
everyone else**, unless somebody marked them all by hand on the Tuesday. A manager dealt one
holds a card that is guaranteed to score nothing, and nothing on the screen said so until
this change - which is how Scott came to notice.

**What makes this newly answerable:** the same schedule read that put the opponent on the row
knows precisely who is not playing. A team absent from a week's kickoffs is on bye. The
information is now sitting in `periods.kickoffs` at the moment a week is dealt.

**What it would do to the league, if the answer is yes - say it before changing anything:**

- **The dealable pool shrinks in bye weeks**, by roughly a sixth once byes are in full swing
  (six teams of the 32). Thinnest at Coach and QB, where each NFL team contributes exactly
  one: 32 becomes 26. Still more than a six-team league needs, but it is a real reduction in
  variety, and in the weeks with the most byes it is the difference between a deep pool and a
  shallow one.
- **Nobody is ever dealt a dead card again**, which is the point. Today a bye player is pure
  bad luck - not a decision anyone made, and not something a scheme can fix, because the free
  agents he could be swapped for are just as likely to be on a bye themselves.
- **It changes steals and redraws too**, not just the deal: a bye player would not be in the
  pool to be redrawn INTO, which is where most of the value is.
- **It must never fire on a guess.** If the schedule cannot be read at deal time, the deal has
  to go ahead exactly as it does today rather than exclude everybody - the same rule the
  lineup lock already follows. A deal that silently refuses forty players because a CSV was
  slow is worse than the problem.
- **It is a genuine rules change**, so it needs the parity test updated to record the
  difference, and `LegacyProject/` will disagree with it forever.

**ANSWERED THE SAME DAY IT WAS RAISED.** Scott: **"yes the deal should skip a player who has
no game scheduled. they cannot be redrawn, stolen, or dealt to teams at all. once they have
a game scheduled they will resume being placed in the deal."**

So it is all three doors, not just the Tuesday deal - which is the wider of the two answers
the question offered, and the right one: shutting only the deal would have left a redraw
free to hand somebody a guaranteed zero, and that is where the sting was worst. A redraw is
a manager's one action for the week, spent on purpose.

**Built 2026-09-08, and the consequence was stated before it was built:** in the thick of
the bye season the dealable pool is about a sixth smaller, thinnest at Coach and QB where
each NFL team contributes exactly one - 32 becomes 26. Every team still gets a full hand of
12; there is simply less variety in those weeks. Scott heard that and said go.

**Derived, never stored, which is what makes the second half of his sentence free.** The
alternative was to write BYE onto forty players' status rows every Tuesday and clear them
again the week after. Instead the schedule is asked each time the question comes up
(`src/engine/availability.js`), so a player is back in the deal the moment his team has a
game, with nothing to remember to undo and no way to get stuck. It also leaves the BYE
status as exactly what it always was - a commissioner's manual override - rather than
turning it into something a robot writes.

**The two ways of knowing nothing both deal the player, deliberately:**

- **The week's schedule has not been read.** Every player then looks exactly like a player
  on a bye, so filtering would deal nobody at all. The deal behaves as it did before this
  rule existed. Same principle as the lineup lock: never act on a guess.
- **The player is on a team the schedule cannot speak about.** A commissioner can type any
  team he likes when he adds a rookie by hand, and a typo would otherwise remove that
  player from every deal forever with nothing on screen saying why.

**The subtle half was not the rule, it was the ORDER.** A week's kickoff times used to be
read AFTER the deal, in `afterPersist` - harmless while they only fed the lineup lock, which
does not start mattering until Thursday. Left there, the deal would have filtered against
last week's schedule and this rule would have silently never fired on the first deal of a
new week, which is every deal. `tests/server.test.js` has a test for that ordering against
the real database, because nothing in the engine could have caught it.

**What it changed on screen.** The Free Agents BYE tab fills itself now - it used to list
only players a commissioner had flagged by hand, which meant it sat empty all season while
forty players a week sat out. Bye players no longer appear under QB / WR / RB / TE / Coach,
because no scheme can reach them and listing them would be the screen offering something the
rules refuse.

**Parity.** Every dealt roster still matches the artifact on every seed, because the parity
fixture has no schedule and the rule does not fire without one. What DID diverge is the
wording of five refusal messages ("Active" became "available", and the count now names the
byes), and `tests/parity.test.js` records that plus an explicit test of the divergence
itself - six teams on a bye, dealt against both engines, ours excluding them on every seed
and the artifact happily handing them out.

*Numbered OQ-24 and OQ-25 rather than OQ-23: written on 2026-09-08 against a main that ended
at the repeat-block ruling, while OQ-23 (all of league setup on one page) was open on
`scott/one-screen-league-setup` the same evening. Keep both when they merge.*

---

### OQ-28. Can you see what the bench and the free agents scored, and what everyone averages? **[ANSWERED 2026-10-16: yes - option A of four, average by games played]**

Scott: **"each week your starting lineup accumulates points toward your weekly total. I would
like to make it so you can see the point totals of the bench players and the free agents as
well ... the bench and FA totals obviously do not count toward a teams score, just the
starters do"** - and an average on every player "to help with sit start scheme advice".

**Why it needed anything new at all.** The game only ever recorded six stat lines per team:
`stat_lines` is keyed by (week, team, SLOT), because those six are what a week is scored from.
A bench player or a free agent had no line anywhere, so there was nothing to show. The stats
pull already downloads nflverse's whole weekly file and then threw away everyone who was not
starting.

**What was built.** A new table, `player_week_lines`: the feed's line for every pool player,
every NFL week. The stats pull fills it - WHOLE SEASON every time, so the first pull fills in
every week already played, including weeks a player spent on a bench - and it is written
after the starters, in a step that cannot fail the pull. **Nothing scores from it.** Finalize,
the projection, the standings and the playoffs never read it; `tests/playerPoints.test.js`
and `tests/server.test.js` both assert that a team's number does not move with or without it.

**Four mockups were drawn and Scott picked A.** B put the average on the matchup line, C made
it a chip beside the team, D added the last three weeks.

| | |
|---|---|
| Right of the row | this week's points, and `avg 18.2` under them |
| Bench and free agents | the same, in grey italics - real points that count for nobody |
| Bench heading | "Bench - does not count", said once rather than on every number |

**Three calls inside it, all reversible:**

- **Average by GAMES PLAYED** (Scott's choice over "every week so far"). A bye or a missed game
  is no row rather than a zero, so it cannot drag the average down. Reverse: divide by weeks
  elapsed in `playerSeasonAverage`.
- **Finished weeks only.** The current NFL week stays out of the average until the league
  finalizes it - half a Sunday averaged in would move every number while managers are looking
  at them. The week's own points sit beside it anyway.
- **The average is the feed's, not the commissioner's.** A starter whose line was corrected by
  hand still COUNTS at the corrected number for his team, but his average is built from what
  the feed reported - the same source the bench and free agents have, so every average on the
  screen means the same thing.

**What it needs to go live.** The migration (`20261016000000_player_week_lines.sql`) has to
be applied with `npm run db:push` - Kyle's step. Until it is, the site loads exactly as before:
a missing table reads as no numbers, never as an error, on both the browser's read and the
server's. A league that types every stat by hand gets bench and free-agent numbers once the
pull runs (the button, or the automatic pull every three hours).

*Numbered OQ-28 rather than OQ-26: on 2026-10-16 two unmerged branches -
`kyle/manager-rename-own-team` and `claude/fantasy-roster-apis-go06zn` - each already claimed
OQ-26, so they will land as 26 and 27. Keep all three when they merge.*

### OQ-29. Can managers see who is hurt? **[ANSWERED 2026-10-17: yes - a pill and a notepad, display only]**

Scott: **"players are being dealt to rosters with questionable injury tags. And then as the
week progresses, they may be listed as out. But managers don't have any way to see whether
or not these players are hurt for themselves unless they look at an actual depth chart on the
internet"** - and he wanted the tags "updated throughout the week as it's updated".

**Where it comes from.** nflverse publishes the NFL's official injury report as
`injuries_<season>.csv` - free, no key, the same source the pool and the stats already use,
and matched on the same `gsis` id. On 2026-10-17 it held weeks 1-6 and had been republished
that morning at 7:33am Eastern with Friday's final report. One row per player per week,
OVERWRITTEN as each day's report comes out; there is no date column.

**What was built.**

| | |
|---|---|
| Name line | a pill - **QUES**, **DOUBT** or **OUT** - once the NFL gives a game status |
| Beside it | a notepad, whenever he is on the report at all; a gold dot when it changed since you last opened it |
| Opened | the injury, his three practice days (DNP / LP / FP), and a key behind an asterisk saying what those mean |
| Where | every roster row (starters and bench), the free-agent list, and the commissioner's Enter Stats rows |
| When | read every three hours on a schedule, for EVERY league, plus a Refresh Injury Report button on the commissioner's Weeks tab |

Four rounds of mockups: A/B/C for the look (he liked B's pill and C's practice report), then
B1/B2 for where the practice days go, then N1/N2/N3 to make it quieter ("eventually this is
going to become too crowded on one card") - he picked **N1, the pill plus a notepad** - and
finally the key, which he asked for by name.

**It is display only, and he asked twice.** "This has nothing to do with the deal, correct?"
and then "Don't touch the deal quite yet. Don't do anything with the deal." The report lives
in its own table, `player_injuries`, and NOTHING deals, schemes, scores, locks or finalizes
from it. In particular it never touches `players.status`, which is what the deal reads: a
player listed Questionable or Out on the injury report is still dealt exactly as before.
`tests/injuries.test.js` and `tests/server.test.js` both assert it.

**Parked, not decided: keeping injured players out of the deal.** *(Decided 2026-12-20 - see OQ-53: Out or Doubtful are not dealt unless the injury news says they are coming back.)* Scott asked whether a
player already Out or Doubtful would be kept off rosters. Today he is not - the deal only
skips players off the active roster (IR, practice squad, cut). Doing it would be a rules
change, and it has a timing problem worth knowing before anyone builds it: rosters are
dealt Tuesday and the new week's first report is Wednesday, so the deal could only use LAST
week's final report. That catches most of them, misses anyone hurt in Sunday's or Monday's
game, and wrongly skips anyone returning this week. If he wants it, it is its own question.

**Three calls inside it, all reversible:**

- **How a reading gets its day.** The file has no date, so a reading is dated by when
  nflverse PUBLISHED the file (its Last-Modified time): before 4pm Eastern it holds
  yesterday's report, after 4pm today's. Each day is saved as it arrives, because the file
  will have overwritten it by tomorrow. Only a player's three practice days count - Wed/Thu/Fri
  for a Sunday game, Thu/Fri/Sat for Monday, Mon/Tue/Wed for Thursday - so a republish on a
  Saturday or Sunday does not grow a fourth box. `reportDateOf` and `practiceDays` in
  `src/engine/injuries.js`.
- **Last week's final report stands in on Tuesday and Wednesday**, labelled as last week's,
  until the new week's first report exists - otherwise a player Out last Sunday looks healthy
  for the two days managers are setting schemes. The moment anyone is on the new week's
  report, last week's stops showing.
- **Every league, no switch.** The stats pull and the weekly clock are opt-in because they do
  something a commissioner would otherwise do. This is a label beside a name.

**What it can't see.** Sunday-morning inactives are not in this file, so a late scratch does
not flip to OUT on its own. And the first week it runs, any practice day before it was
switched on stays a dash.

**What it needs to go live.** `20261017000000_player_injuries.sql` applied with
`npm run db:push` - Kyle's step. Until then the site loads exactly as before (a missing table
reads as nobody hurt, never as an error), and the scheduled job logs a failure every three
hours until the table exists.

**Added 2026-12-07 (Kyle, for Scott): an unofficial news line.** The comparison run
(`kyle/balldontlie-compare`, 2026-11-28 to 2026-12-05) found balldontlie's ALL-STAR injury
list showing a pool player's likely status well before the official designation reached
nflverse - Malik Nabers "Questionable" on the Wednesday, officially Friday evening, in
nflverse Saturday morning - with a one-line note on why. It was also wrong at least once
(Matthew Stafford "Questionable" with no other source agreeing), and it carries no practice
days - those are GOAT-only (`player_designations`), not ALL-STAR.

So it is a SEPARATE line inside the notepad, labelled "News - unofficial", with the
provider's status, its note and when it was dated. It never sets the pill, the practice days
or the recap's "Questionable", and a player who is only on the news gets the notepad and its
gold dot but no pill. Its own table, `player_news` (one row per player, cleared when he drops
off the list), filled by the same three-hourly injury job and the commissioner's refresh
button, and only when `BALLDONTLIE_API_KEY` is set. Display only, like the rest. **Scott may
want the pill to follow the news instead, or the news on the row itself** - both are look
calls left open. Needs `20261207000000_player_news.sql` pushed (`npm run db:push`); until
then the news line is simply absent.

---

### OQ-23. The setup checklist's Open buttons. **[ANSWERED 2026-09-08: they are gone - one page, top to bottom]**

Scott, on the create-a-league screen: **"the open button once you click on it opens the page
you need to edit, but it is waaaay at the bottom of that list. i think the open buttons are
irrelevant... essentially im looking for all of the intital settings in one screen like it is
that needs to be filled out and completed. basically just remove the open buttons and just
allow the commish to scroll the page filling out the settings."**

**What was wrong with them.** Each of the five steps carried an **Open** button that set the
Commissioner tab's sub-tab - and the sub-tab renders BELOW the sub-nav, which renders below
the checklist. So pressing Open on step 1 scrolled nothing: it changed a panel most of a
screen further down, and following the list in order meant five trips down the page and back
up to find the next line. The checklist read like navigation and behaved like a remote
control for something off-screen.

**What it is now.** Every panel a new league needs is rendered on the setup screen itself, in
the checklist's own order:

| | |
|---|---|
| 1 | Add a Team |
| 2 | Invite Someone |
| 3 | NFL Week |
| 4 | Playoff Settings, then Scoring |
| | Lineup Lock, then Run the week on a clock |
| 5 | Deal Week 1 |

The checklist stays exactly as it was otherwise - same five steps, same ticks, same
disappearing act the moment the first week is dealt - but it is now a map of what is below it
rather than a set of links. Nothing on it can be pressed.

**Three consequences worth knowing, all reversible:**

- **The sub-nav shrinks while a league is being set up**, to Player Pool and Delete League -
  the only two panels the setup screen does not hold. Listing Teams, Invite, Weeks, Scoring
  and Playoffs there as well would render each of them on the page twice. The full nine tabs
  come back the moment Week 1 is dealt. **Reverse:** one line in `CommissionerTab` - the
  `subs` ternary.
- **The Deal button is the last thing on the page**, which is deliberate: it is step 5, it is
  the one action there that cannot be taken back, and reaching it means having scrolled past
  everything else. It arrives via a new `CommWeekActionsPanel`, split out of `CommWeeksPanel`
  so the Weeks tab and the setup screen render the SAME card rather than two copies of it.
- **Two lines of copy stopped naming tabs.** "Add them under the Teams tab first" and "deal
  Week 1 from Weeks" were both true from the Weeks tab and wrong from a page that has Teams
  a few inches up. Neither names a tab now.

**No rule moved and no engine file was touched.** This is `src/components/commissioner.jsx`
only - the same panels, in a different order, on one screen.

*Numbered OQ-23 rather than OQ-20: written on 2026-09-08 against a main that ended at Kyle's
OQ-19, while OQ-20, OQ-21 (the week screen) and OQ-22 (the repeat-block ruling) were open on
other branches the same afternoon. Keep all four when they merge.*

---

### OQ-30. Table mode: a dealer, seats, and one hand at a time. **[ANSWERED 2026-09-30 by Kyle - Scott agreed Kyle takes point on this mode]**

The request, issue #75: *"instead of being a commissioner, you're a dealer and you have a
table and you can invite people to join your table and get in on that deal. After that hand
you can leave the table ... and come back in two weeks if you want, or you can play the next
hand."* Gamble mode - a buy-in - was split out to issue #85 and is not part of this.

**This is a second shape of league, not a change to the first.** A league is chosen as a
season or a table when it is created, and never changes. **No season's rules moved**:
`tests/parity.test.js` passes unchanged, and every table rule below is guarded so a league
that is not a table never reads it.

| Question | Answer |
|---|---|
| Does a table keep a running leaderboard? | **A tally of hands won and lost.** No running point totals, no standings table. |
| Is a big hand worth more than a small one? | **Moot.** Nothing adds points across hands, so the ladder only decides who won that hand. |
| When does the door close for a hand? | **At the deal.** |
| Fixed dealer, or does the deal pass? | **Fixed.** Whoever made the table deals it. |
| Are tables listed publicly? | **No.** Invites, as today. |
| After a hand, are you in the next one? | **Yes, unless you get up.** |
| How many players? | **2 to 13 seats**, set by the dealer. 13 is the most the deal can always serve: two Coaches per player, one per NFL team, and a week with six teams on a bye leaves 26. |
| Can a player leave? | **Two ways.** *Sit out* keeps your seat. *Leave* gives it up so somebody else can take it. |
| Whose is the record when a seat changes hands? | **The person's.** Leave and come back and you get your own team and record back; a newcomer in your old seat starts at 0-0. |

**What it does, in the game's terms:**

- **The dealer plays.** The dealer gets a seat when the table is made, like a home game, and
  can sit out a hand like anybody else. Underneath it is still the commissioner role.
- **One invite, many seats.** A table's invite names no team: whoever redeems it sits down
  and gets a team of their own, until the seats run out ("that table is full").
- **A hand is a week, played by whoever is seated.** The deal deals the seated players only
  and writes down who they were; that list is the hand. Sitting out, leaving or joining
  mid-hand applies from the next deal - nobody is pulled out of cards they were dealt, and
  only players in the hand can play a scheme or be stolen from.
- **A hand needs two.** The deal refuses one, and the clock waits rather than failing.
- **Places pay on a ladder sized to the hand** - 4 players, 4 down to 1 - because finalize
  already does that; it only decides who won. A **win is first place**, and a dead tie for
  first is a win for both, the same rule a season's "week wins" tiebreaker counts by.
- **No playoffs.** A table never sets a playoff week, and the engine refuses to seed one
  for a table regardless.
- **Leaving keeps your membership.** Leave gives up the seat; Rejoin takes one back if one
  is free. The dealer can unseat a player, which is the same as that player leaving.

**Calls made while building it, all reversible:**

- **The dealer playing** is the biggest. The request did not say; a dealer who only deals
  is one line in `createLeague` (do not make their team).
- **Leave keeps the membership** rather than removing it, so a returning player needs no new
  invite. A dealer wanting someone gone for good still has the members list.
- **A team at a table is named from the start of the player's email address** until they
  rename it.

**What it needs to go live.** `20261018000000_table_mode.sql` applied with `npm run db:push`
- Kyle's step. It adds three columns and relaxes one rule on invites; every existing league
is a season with every team seated, which a season never reads. **Either order works.** A
season never names the new columns, so the code can land first; until the migration is
applied, creating a table is refused (and leaves nothing behind) while everything else
works as it does today.

**Not built, and recorded so nobody thinks it was forgotten:** the poker-table view (seats
round a table, each showing the hand's points, tap a seat to see that hand once schemes have
processed) - issue #75's "later" section. And two players redeeming the last seat in the
same instant could both get in; nothing stops it but the odds.

---

### OQ-31. A recap of last week when you open the app. **[ANSWERED 2026-10-19 by Scott: yes - free, from a list of lines, never repeating in a season]**

Scott: when a week ends **"it just deals out the next weeks players, and the only way you
can see how you did was by looking at the weekly scoreboard ... a team logs in and then
they don't see anything unless they go looking for it"**. He asked for "funny write ups
after each week" - the final score, the place, the standings move, highlights and
lowlights, poking fun at a redraw or a steal that did nothing, at a bench that outscored
the starters, at the team that finished last - popping up "the first time you open the app"
after the week, with a way to the scoreboard and the standings, and readable again later.

**Paid or free.** Writing each recap fresh with an AI would cost roughly $2.50 a season on
Claude Sonnet for a 12-team league, and needs an account and a key on the hosting side. He
chose **free for now** - "i dont want to pay anything at all quite yet since this is all a
prototype. i want to see the response to this for a few weeks" - with "as many free version
lines i can get to make it so it isnt repetitive at all", and funnier. Switching to an AI
writer later changes only where the words come from; the pop-up, its timing and the stored
recap stay as they are.

**What was built.**

| | |
|---|---|
| When it is written | once, at finalize, for every team - by the server, so everyone reads the same words and a recap never changes afterwards |
| When it is seen | the first time each manager opens the league after the finalize; then a strip at the top of My Team ("Week 6 - 11th of 12 - Read recap") until the next week's arrives |
| What it says | a headline, the place, score, standings points and move, a short story, an MVP and a dud, two notes on the week's biggest moments, and a jab around the league |
| What it notices | steals, redraws and blocks (and what they netted), being robbed, a bench player who outscored a starter or a bench that outscored the lineup, a Questionable or Doubtful starter who flopped, a starter on zero, close finishes and ties, a Coach card loss that cost a place, win and bottom-three streaks, a first week win, blowouts |
| Where the words come from | `src/recap/lines.js` - about 2,800 lines in situation lists. Adding lines is safe and is the whole upkeep |
| Repeats | none in a season: each line is dealt once, and a spent list falls back to another list, a plain sentence of fact, or leaving the note out. `scripts/recap-season-check.mjs` plays simulated 12-team, 18-week seasons through it and reports any repeat or short list |

**Display only. NOTHING IN THE GAME READS A RECAP.** It decides no rule, score or standing.

**Four calls inside it, all reversible:**

- **Regular-season weeks only.** Playoff rounds would want their own words ("eliminated"),
  and a table's hands have no standings to talk about. Neither gets a recap yet.
- **Unknown is not zero.** A league whose commissioner types the stats in has no feed line
  for the bench, so the recap says nothing about the bench rather than call it a zero.
  Likewise a week whose schemes ran before this existed has no record of who did what, and
  the recap does not accuse anyone of sitting their scheme out.
- **Everyone in a league can read everyone's recap**, like the results they describe. Each
  manager is shown only their own.
- **"Seen" is remembered per device**, like the welcome card - a new phone shows the latest
  recap once more.

**What it needs to go live.** `20261019000000_weekly_recaps.sql` applied with
`npm run db:push` - Kyle's step, and it should go BEFORE the code is merged. In either
order nothing breaks: without the migration a finalize still finalizes and the pop-up simply
never appears (every recap write is caught and logged). But a week finalized before the
migration gets no recap, and its scheme jokes need the moves recorded when that week's
schemes ran.

### OQ-32. Better odds for each team's top RB and WR in the deal. **[ANSWERED 2026-10-26 by Scott: 2-to-1, RB and WR only]** **Raised to 3-to-1 on 2026-11-12 - see OQ-38.**

Until now every Active player at a position was equally likely to be dealt: a team's RB1
and RB2 went into one shuffled pile together. Scott asked for **"the #1 for the week"** at
RB and WR to have better odds of landing on a roster, settled on **2-to-1**, and chose to
leave **"TE and QB the same"** - the pool holds one of each per NFL team, so every one of
them is already the top man.

**What it does to the league.** Simulated over 20,000 twelve-team deals on the real pool:

| | Even (before) | 2-to-1 |
|---|---|---|
| Chance a given top RB/WR is dealt | 56% | 69% |
| Chance any other RB/WR is dealt | 56% | 44% |
| Top RB/WRs per roster, of 6 | 3.0 | 3.7 |
| Rosters with 0-1 of them | 10% | 3% |
| Rosters with 5-6 of them | 10% | 25% |

Rosters get a little stronger and a little more alike. It is a nudge, not a lock: a bad
hand still happens, and some big names still go undealt in any given week.

**"The #1 for the week" means the top HEALTHY one.** It is the best depth-chart rank among
the players who can actually be dealt that week, per NFL team and position - so when
Houston's RB1 is out, his RB2 (Woody Marks, week 8) gets the odds, not the RB3 who filled
the second spot. A commissioner marking a player OUT moves the odds to the next man the same
way.

**Three calls inside it:**

- **A player added by hand takes the normal odds.** He has no depth-chart rank, so the game
  cannot tell whether he is a team's top man; he neither gets the better odds nor takes them
  from the charted player above him. Scott agreed, 2026-10-26. A "#1" checkbox on the add
  form was offered and not wanted.
- **Redraws stay even.** A redraw still picks any free agent at the position at random. With
  more top players dealt, the free agents left lean slightly towards the backups, so a redraw
  is a touch weaker than it was. **Changed 2026-11-05 (OQ-36): redraws and steals now take
  the same 2-to-1 lean.**
- **A table's hands deal the same way**, since a hand is a week dealt.

**Reversible in one line.** `TOP_OF_CHART_WEIGHT` in `src/engine/deal.js` is the whole dial:
1 puts the even shuffle back exactly, down to the random numbers it draws, and 1.5 or 3 are
just as easy. Weeks already dealt are never touched by changing it. Parity is untouched, because the
artifact's pool carries no depth ranks and a deal with none falls back to the old shuffle.

### OQ-33. A TE in the FLEX. **[ANSWERED 2026-10-26 by Scott: yes - after the deal, not in it]**

The FLEX used to take a WR or an RB and never a TE, which is also why every team was capped
at two tight ends. Scott asked to keep the cap and keep the deal exactly as it is - the
FLEX and the bench flex are still dealt a WR or an RB - but to let a manager **move a TE
into the FLEX afterwards**, so a team can start both of its tight ends.

**What it does to the league.** A manager with a strong TE pair can start both, benching a
WR or RB. Nothing else moves:

- **The 2-TE cap holds.** The deal hands out exactly two, and every scheme swaps a TE for a
  TE, so no roster ever reaches three.
- **Steals.** A TE starting in the FLEX is a target for anyone stealing a TE, the same as
  one in the TE slot. The stolen TE lands where the thief's dropped TE was; the team robbed
  gets a free-agent TE in the FLEX, because replacements always match the position taken.
- **Redraws and blocks** work on a FLEX TE the same as on any other starter.
- **Scoring** is unchanged: a yard is a yard at every position.

**Enforced on the server too.** Until now only the lineup screen checked who fits which
slot; `swapLineupSlot` accepted any swap, so a hand-made request could already start a QB
in the FLEX. It now refuses a player who does not fit the slot he lands in.

**Reversible in one line.** `FLEX_POSITIONS` in `src/engine/state.js` - take `"TE"` out
and the old rule is back. Parity is untouched: the artifact's engine never checked a swap,
and the deal did not change.

---

### OQ-34. Moving players by tapping their card, and starters trading places. **[ANSWERED 2026-10-30 by Scott: yes - option A of three mockups]**

The lineup changed one way: a dropdown under each starter, "Swap in from bench...", and
every change routed through the bench - you could never move two starters directly. Scott
asked for it to work like ESPN, Yahoo and Sleeper: tap the position card next to the
name. He looked at three working mockups (MOVE and HERE like ESPN, rows that light up like
Sleeper, a pick-list like Yahoo) and chose **A**: the card you tap turns gold and reads
MOVE, every place that player can go pulses HERE, everything else fades back. A message
at the foot of the lineup says who is moving and, for four seconds after, who went where;
he asked for no "Cancelled" and no standing header.

And, his words, "I absolutely don't want it to go through the bench when swapping a WR, TE
or RB to a flex spot."

**What it does to the league.** Three moves are new:

- **Bench to starter from the bench end.** Tap a bench card and the starting spots he fits
  light up. The same one-for-one swap as before, started from the other player.
- **Two starters trading places**, when each fits the other's slot - so in practice the
  FLEX and the starter at the FLEX player's own position. Same position both ways, so the
  **same six players start and no score can move.** Steals do not move either: a steal
  already looks at every starter of a position, FLEX included.
- **The starting TE into a FLEX held by a WR or RB**, in one tap. The WR or RB cannot play
  TE, so the bench TE comes in at TE and the FLEX player goes to the bench - the same
  lineup as moving the bench TE into the FLEX, with the two TEs the other way round.
  Offered only when exactly one bench player fits the vacated slot, so the app never
  chooses between two of a manager's players; the two-TE cap makes that always true for
  the TE. An RB or WR in the same spot usually has two bench players who fit, and still
  goes through the bench in two taps.

**One guard, because stats are filed by slot.** A stat line belongs to a starting slot, not
the player in it, so two starters trading places after their lines were in would each
score the other's week. The lineup lock normally rules it out - a player with stats has
played - but a week with no kickoff times read locks nobody, so `swapStarterSlots` refuses
the move when either slot has a line.

**Where it lives.** `src/engine/lineupMoves.js` (which places light up, and the move),
`swapStarterSlots` in `server/operations.js` (every check the old swap makes, on every
player who moves), and `src/components/lineup.jsx`. Parity is untouched: the artifact's
engine never swapped a lineup at all, the dropdown did.

**Revised 2026-11-06, by Scott: option C, the list.** After a week of play some managers
said they missed the dropdown, and liked the pick-from-a-list mockup. So the card still
opens the move, but instead of HERE buttons across the lineup, a short list opens right
under the card: everyone that player can swap with, where they are now and their average,
with a locked player shown greyed and marked LOCKED. Tap a line to make the move; tap the
card again or Cancel to close it. **Nothing about who may go where moved** - the list is
exactly the players the HERE buttons lit up, including the three-way TE-to-FLEX, which
says who comes off the bench. The "who went where" message after a move stays.

---

### OQ-26. Who is allowed to name a team? **[ANSWERED 2026-10-30 by Scott: the manager names their own]**

**Found twice.** Kyle hit it on 2026-09-09 playing as a manager, and fixed it on
`kyle/manager-rename-own-team` - a branch that never merged, which is why this number was
reserved by the note under OQ-28. It was found again on 2026-10-29 while building OQ-34 and
parked as OQ-35 on `scott/commissioner-my-team`. **This entry replaces OQ-35**; drop that one
if the branch carrying it ever merges.

**What was wrong.** The **Rename** button on **My Team** took a new name and then quietly
put the old one back. It had never worked for a manager - only for the commissioner, whose
identical button on Manage Teams went through the same code and passed the permission check
the manager failed. Since OQ-34 it mattered more: a manager who leaves the team name blank on
the join screen starts with the front of their email address and had no working way to change it.

**The decision.** Scott, asked on 2026-10-30 whether the button was broken: "if it is, we
need to fix it". So a manager may rename their own team, whenever they like, without asking
the commissioner. The commissioner can still rename any team in the league, and their rename
wins simply by being the later one. Nobody can rename anybody else's team. To make team names
the commissioner's alone instead, the button comes off the manager's screen - a smaller change
than this one.

**Worth knowing about the timing.** A rename takes effect immediately, mid-week included, and
the new name shows in the standings and on the scoreboard for every week already played - the
league stores one name per team, not one per week. That is how the commissioner's rename has
always behaved; it is only now reachable by more people. The activity feed is the exception:
an entry already written keeps the old name, because it was a sentence composed the day it
happened rather than a lookup. Do not "fix" that.

**A name cannot touch a score.** Nothing in `src/engine/` reads a team name - the same
argument that lets the head-coach list write across leagues (OQ-4e).

*The technical half, and the second bug underneath it - the app throwing refusals away
without showing them - is in `docs/MIGRATION-NOTES.md` under "A manager could not rename
their own team".*

### OQ-35. Joining a season league the way you join a table. **[ANSWERED 2026-10-29 by Scott: the commissioner gets a team, one invite link fills the league, 12 teams at most]**

A table always filled itself: the dealer sits down with a team, sends one invite, and
everyone who redeems it gets a team of their own. A season did not. Its commissioner had
no team and no My Team tab, typed every team in by hand, and made one invite per team.
Scott asked for a season to work like a table:

> when you create a new season long league, the commissioner creates the league and
> automatically gets a team himself. ... the commissioner will be able to send an invite
> link to whoever wants to play. They click the link, put in an email, create a team.
> Done. They're in.

**What it does to the league.** No game rule moves - dealing, schemes, scoring, standings
and the playoffs never read who owns a team. What changes is how a league fills up:

- **The commissioner plays.** Creating a season makes their team, named on the form (or
  after their email address), tied to their membership. They get My Team, the weekly
  recap and - if league email is on - the manager emails, like anyone else, and still
  manage every team as commissioner.
- **One invite link.** Commish -> Invite makes a link that names no team. Whoever redeems
  it signs in, types a team name (or leaves it blank for their email's), and lands on My
  Team.
- **12 teams at most** (`SEASON_TEAMS_MAX` in `src/engine/table.js`). Scott: the pool's
  QBs and TEs have to stretch across every roster in a week with teams on a bye. The link
  and the commissioner's Add Team both stop at 12; a league that already had more keeps
  them. Tables stay at 2-13 for now - Scott wants those at 12 too, later.
- **The link closes when Week 1 is dealt.** The standings ladder is worth as many points
  as there are teams, so a team arriving in Week 6 would change what every later week is
  worth. The commissioner can still add a team by hand.
- **The team-specific invite survives, out of the way** ("Other Invites"), for the one job
  only it does: handing an existing team to a new manager mid-season. So does the invite
  for a second commissioner.

**Leagues made before this** keep working exactly as they did, and their commissioner keeps
running them without a team of their own. Scott, 2026-10-30: leave them that way.

**Found on the way:** My Team's Rename button was refused for a manager. Fixed separately,
as OQ-26.

### OQ-36. A steal can take a bench player. **[ANSWERED 2026-11-05 by Scott: yes - and Block covers the bench, and Steal and Redraw lean toward the 1s]**

**The hole.** A Steal only ever looked at another team's **starters**, and lineup swaps stay
open from the deal until schemes run. So a manager could bench his best player on Tuesday,
let schemes process Thursday morning, and move him back before kickoff - protected without
spending his Block. Scott: **"the steal should be able to steal anyone from rosters."**

**What changed - three things, one ruling:**

1. **Steal reaches the whole roster.** The target is a random unprotected player at that
   position on any other team's roster, starters and bench alike. The victim's free-agent
   replacement goes into the spot that was emptied, bench or starting.
2. **Block covers the bench.** Scott: block **"anyone on your roster, even if that player is
   on your bench."** This is OQ-B's own wording finally meaning what it says; the server now
   refuses only a player who is not on your roster.
3. **Steal and Redraw lean toward the 1s, like the deal (OQ-32).** Each NFL team's top
   healthy RB and WR is twice as likely to be the one picked. Scott's worry: a steal that
   could reach the bench would otherwise land on "a whole mess of terrible players". QB, TE
   and Coach stay an even pick, as in the deal.

**What it does to the league.**

- **Hiding a player on the bench no longer protects him.** The only protection is a Block.
- **A Steal has roughly twice the targets** at RB and WR. Without the lean that would make
  it noticeably weaker - most of the new targets are players their own managers chose to
  sit. With it, a starting 1 and a benched 1 are equally exposed.
- **Block is worth more**, since your bench star is now at risk and the 1s are the likelier
  targets.
- **A redraw is a little better than it was**, having been a touch weaker since OQ-32.

**Two calls made while building it, worth knowing:**

- **"A 1" is measured against the whole week's pool, not against who is left.** If a team's
  RB1 sits on a roster that blocked him, his RB2 does NOT become a 1 for that steal. The
  lean favours the players the depth chart rates - the deal's definition exactly.
- **The lean shares the deal's dial.** `TOP_OF_CHART_WEIGHT` in `src/engine/deal.js` drives
  all three; set it to 1 and the deal, steals and redraws all go back to even together.

**Nothing already played moves.** It applies from the next scheme run on. Parity records the
bench rule by writing it into the lifted artifact (`tests/parity.test.js`), so the rest of
scheme processing is still compared move for move; the lean is invisible to parity because
its pools carry no depth ranks, and with none the pick is the artifact's even pick, random
number for random number.

### OQ-37. Last Digit - a third game, with its own rules. **[ANSWERED 2026-11-05 by Scott: built from six rounds of mockups]**

**What it is.** Not poker, and it shares none of poker's rules. Each player holds ONE NFL
team for the whole season and scores the **last digit of that team's real final score**
every week: 31 scores 1, 45 scores 5, 30 scores 0, 7 scores 7. Named Last Digit so nobody
takes it for traditional squares (Scott: "I don't want people to think this is the
traditional squares game"). Up to 32 players, one per NFL team. `src/engine/lastDigit.js`
holds every rule; `tests/lastDigit.test.js` pins each one by Scott's own words.

**Scott's rules, as he gave them:**

- **A bye keeps the week before's points.** Lions score 45 in Week 5, so their Week 6 bye is
  worth 5.
- **A game that is never played is treated like a bye** (Bills-Bengals, 2023).
- **Most points after Week 18 wins.** Teams level on points are ranked by most 9s, then most
  8s, and on down. **The counts only matter when the points are exactly level** - 145 beats
  144 however many 9s the 144 has. Level on every count shares the spot; after Week 1, every
  team on a 9 is tied for first.
- **A game can start mid-season.** The commissioner picks the start week at creation, and
  may pick a week already played - its squares fill straight away from the real scores.
  Weeks before it are left off the board. **A bye in the first week copies the real NFL week
  before it**, even though the game had not started.
- **Teams are handed out one of two ways,** chosen at creation: **random** (the commissioner
  presses Deal Teams once everyone has joined) or **individual draw** (the commissioner picks
  a team beside each player's name; a team already picked drops off everyone else's list).
  The commissioner holds a team and plays too.
- **One join link for everybody** - "I don't want to have to invite everyone individually".
  A player joins with no team and waits for the commissioner.
- **Scores come from nflverse's games.csv**, the file the site already reads for the Coach
  card. Scott chose to keep the existing timing for now ("let's keep it how it is"), so no
  faster score check was built.

**The look**, each a lettered pick: just the points in a square (1A); a blue BYE square (2A);
unheld teams in a strip under the board (3A); this week's scores in a strip above it, with
arrows through the weeks (4A); a card per game on the Schedule tab (5A); the Tiebreaker as a
small table of points, 9s, 8s, 7s and 6s with names (6B); the team column and the total
pinned while the weeks scroll; a faded line between weeks; after Week 18, a champion banner
with the 1st/2nd/3rd podium under it; and the "Game Program" colours - cream, navy and red -
so it never looks like the poker games.

**Calls made while building it, worth Scott knowing about:**

- **When joining closes.** "Joining closes at the start week's kickoff" meets "a start week
  already played is allowed" head-on: such a game would be closed before anyone could join.
  So it closes at the **first kickoff, in the start week or later, after the game was made** -
  for an ordinary game that is simply the start week's first kickoff. Handing out teams closes
  at the same moment, so nobody can be given a team once its scores are known.
- **But a game started in a week already played lets the commissioner see those scores before
  he picks teams by hand.** That is the cost of allowing a past start week with an individual
  draw; random draw has no such edge. Worth a thought if office pools use it.
- **"Never played" means no score 60 hours after kickoff.** Long enough that a Monday-night
  game, or nflverse posting late, is never mistaken for one. If nflverse ever went quiet that
  long, a square would show NO GAME for a while - and correct itself the moment the score
  arrives, because nothing about a week is stored: the board is worked out from the real
  scores each time it is drawn.
- **A bye only counts once its week has started.** Otherwise a schedule that failed to load
  would read as eighteen byes and crown a champion of nothing.
- **Someone who quits** leaves their team on the board, still scoring; the commissioner hands
  it on with an invite made for that team (which works after kickoff).
- **A player's name on the board is the name they type when they join**, renamable like any
  team name.

**Where it lives.** `leagues.mode = 'lastdigit'`, with `leagues.start_week` and
`leagues.team_draw`, and `teams.nfl_team` for who holds what -
`supabase/migrations/20261106000000_last_digit.sql`. **That migration must be applied to the
live database (Kyle's `npm run db:push`) before anyone can create a Last Digit game there.**
Until then the site works exactly as before; only the Create Game button would fail.

**Nothing in Season League or the Weekly Table moved.** Parity passes unchanged.

### OQ-38. The top-of-the-chart lean goes from 2-to-1 to 3-to-1. **[ANSWERED 2026-11-12 by Scott: 3-to-1, for the deal, steals and redraws]**

**Why.** Scott, after his season-long league: the redraws and steals "were absolutely
horrendous". The Weekly Table mattered more to him: if tables ever open to people who buy
in, someone dealt bad players week after week "out of pure poor luck" will stop playing
and go back to daily fantasy, where he picks every player himself. "People want to see
Bijan Robinson in their lineups and not Evan Hull." A dud now and then is fine; a dud
every week is not.

**What changed.** `TOP_OF_CHART_WEIGHT` in `src/engine/deal.js` went from 2 to 3. It is the
one dial behind the deal (OQ-32) and the Steal and Redraw picks (OQ-36), so all three
moved together, in season leagues and tables alike. Still RB and WR only; QB, TE and Coach
stay even. Weeks already dealt are not touched.

**What it does to the league.** From a simplified simulation of a twelve-team week - about
thirty NFL teams' backs at a position, byes allowed for - so read the numbers to a few
points, not exactly:

| | Even | 2-to-1 (before) | 3-to-1 (now) |
|---|---|---|---|
| A team's top RB/WR is dealt | 57% | 69% | 76% |
| Any other RB/WR is dealt | 57% | 44% | 38% |
| Free agents left who are a team's top man | 50% | 36% | 28% |
| A Steal lands a top man | 50% | 76% | 86% |
| A Redraw lands a top man | 50% | 52% | 53% |

**The thing Scott knew before choosing it: a redraw barely moves.** The deal pulls more of
the top men out of free agency before any redraw runs, and the stronger lean on the redraw
very nearly cancels that out. The deal and steals get clearly better; a redraw stays about
a coin flip. A heavier lean for steals and redraws alone was offered (3-to-1 deal, 5-to-1
schemes: about 65% for a redraw, 91% for a steal) and Scott chose 3-to-1 everywhere. That
remains a one-constant change if redraws still feel bad: split the dial in two.

**Parity is untouched**, for the same reason as OQ-32: the artifact's pool has no depth
ranks, and with none the deal and the picks are the artifact's own.

---

### OQ-39. The table's lobby: 12 a hand, a line, and three ways to fill a seat. **[ANSWERED 2026-11-12 by Scott: from two rounds of mockups. THE LINE WAS TAKEN OUT 2026-12-16 by Scott - see the end of this entry]**

**The request.** A weekly table of 10 plays for six weeks; two people want out and two
others want in. Or 10 play for a while and two more join later, making 12. "Since it is
just weekly, they should be able to join the game." Somebody who joins mid-hand waits in a
lobby until the next hand is dealt; the dealer can add people and remove them; a removed
player plays out a hand they were dealt and stays in the record. **Never more than 12 in a
hand, never 13.**

**This changes a rule from OQ-30**, which Kyle wrote down: *sitting out keeps your seat.*
Under it a table of 12 with two sitting out dealt ten and let nobody in. Scott's rule:

| Question | Answer |
|---|---|
| What does 12 count? | **The hand (B).** Anyone invited can be a member; at most 12 are dealt each hand (or fewer, if the dealer set a smaller table). Everyone else is in the lobby. |
| Who moves people from the lobby into a seat? | **The dealer's choice, any time**, in Dealer -> Lobby and when the table is made: *Dealer decides* (E), *First come, first seated* (F, the default), or *Player says I'm In* (G). |
| Is the line kept when the dealer decides, or players do? | **Yes.** One line under all three settings, so switching to F later finds it already there. |
| Can the dealer change the order? | **Yes**: drag a name by its grip, or Up and Down. |
| When does the door close? | **At the deal, which stays Tuesday (H) - for now.** See the note below. |
| What is left of a removed player? | **Their record, greyed out (J).** A new invite gives them the same team back. |
| The Dealer tab | **A plain list (D)**: in for the next hand, the line, sitting out, left the table. |

**Small calls made while building it, shown to Scott on the mockup and not objected to:**

- **Sitting out is not waiting.** A player who skips a hand is in the lobby but not in line.
  I'm Back puts them at the back of the line.
- **Players already in stay in.** After a hand, everybody who played is in the next one
  unless they get up, as before. The line only fills seats that are open.
- **Only the dealer seats somebody by hand.** A player joins the line; the deal (under F
  and G) or the dealer (under E, or any time) seats them.
- **The dealer can hold somebody back** from the automatic fill under F and G.
- **Remove takes them out of the league as well as off the table.** Leave, by the player,
  keeps their membership as before. A removed player in the hand on the table keeps their
  membership until that hand is finalized, so they can play it out.
- **The setting the dealer picks at creation is 2 to 12 players a hand**, defaulting to 12.
  A table already made with 13 keeps all 13 members; the migration puts whoever sat down
  last at the front of the line.

**Note to come back to - the Tuesday deal may move (Scott, 2026-11-12).** A player often
decides to skip a week only after the week is finalized, and by then Tuesday's deal has
already put him in the next hand. Scott may move the deal to **Friday or Saturday and skip
the Thursday games altogether**. For now the deal stays Tuesday; this is his to circle back
to. Nothing in the lobby depends on the day - it fills at whatever moment the deal happens.

**Still parked, more detail (Scott, 2026-11-25).** The shape he has in mind for the weekly
table: deal Friday or Saturday, schemes process 3am Sunday, and players whose Thursday game
is already played are left out of the deal the way bye-week and OUT players are. Rosters
would be dealt later and on better injury news, and he expects to need it if the game ever
takes money. "For now, we'll keep it until I want to change it." Worth knowing when it is
picked up: **today the deal does not skip a player whose game has kicked off** - it skips
byes (OQ-25) and statuses only - so that part would be new.

**What it needs to go live.** `20261112000000_table_lobby.sql` applied with `npm run db:push`
- Kyle's step. **Apply it BEFORE merging, or at the same time**: the new code writes the new
columns (`lobby_order` and friends) whenever somebody joins a table, so a table invite
redeemed against the old schema fails. Season and Last Digit leagues never touch them.

**2026-12-16, Scott: sitting out keeps your spot, and there is no line.** He spotted the
problem with the line: with 12 playing and a 13th waiting, one week off handed your spot to
the 13th, and I'm Back put you at the back of the line - possibly for the rest of the season.
So everyone would keep playing just to hold their place. His answer, in his words "lets keep
it simple. only leaving the league will open a spot":

| Question | Answer |
|---|---|
| What does the commissioner's number count? | **Members** - the league size, 2-12, every team that has not left. It used to count players a week. |
| Sitting out? | **Any week, spot kept.** Out from the next week not yet dealt (Week 2 dealt, sit out -> out for Week 3). I'm Back before that week is dealt and you play it; after, you're in from the week after. Straight back in - no line. |
| The commissioner sitting someone out? | **Still allowed** (Scott: "if the commish needs to sit someone out they can"), and Put Back In. |
| Waiting in line? | **Gone**, and with it the three fill choices, I'm In, Hold Back and reordering. "If someone was waiting in line, that person would have been interested in playing anyway - so the commish can simply just invite them", the way a traditional league fills a spot in the off season. |
| What opens a spot? | **Only leaving, or being removed.** An invite to a full league is refused ("full - all 12 spots are taken"), and still works later. A team removed mid-week plays the week out, but its spot is open at once; a team invited that day is in from the next week. |
| A sitter who never comes back? | The commissioner talks to them, or removes them. No automatic limit "for now". |
| Leagues already over their size? | Scott: none exist. The code still deals anybody left in an old line front first as weeks have room, ignoring Hold Back and I'm In (nobody can see those now). |

Picked from mockup A on the canvas (https://claude.ai/artifact/5gQ2c6GsQHoyR2FQdjz75h). No
migration: `table_seats` is the same column with a new meaning, `table_fill` and the
`lobby_*` columns stay but nothing offers or reads them, and the reorder, I'm In / Hold Back
and fill-choice routes are gone. `src/engine/table.js` (`memberIds`, `spotsOpen`) holds the
rule; `setSeat`, `setTableSeats`, `addTeam` and `redeemInvite` in `server/operations.js`
enforce it.

### OQ-40. A week with a Wednesday game closes schemes on Wednesday. **[ANSWERED 2026-11-24 by Scott]**

**The problem.** Schemes resolve at 3am Thursday and know nothing about kickoffs. NFL Week
12 of 2026 has a Wednesday night game before Thanksgiving, so by 3am Thursday that game
is over: a manager could steal a player whose stat line is already known, a redraw could
land on a finished player, and a Block could be chosen in hindsight.

**Scott's rule:** "weeks that have a Wednesday game, the schemes are processed Wednesday at
3am instead of Thursday. Once the schedule reads back to normal, and games are just
Thursday Sunday Monday, the schemes go back to Thursday 3am like normal." And there should
be a disclaimer wherever the deadline is shown.

**What was built** (`src/engine/weeklyClock.js`, `schemeDeadlineFor`):

- The week's own kickoff times decide it - the ones the deal dealt against. Any game that
  kicks off on a Wednesday in the league's time zone makes it a Wednesday week. No
  setting; it switches itself on and off with the schedule.
- In a Wednesday week the deadline is the first of **Wednesday 3am or Thursday 3am after
  the deal**. Dealt on the Tuesday as normal, that is Wednesday 3am. **A week dealt late,
  on the Wednesday itself, falls back to Thursday 3am** rather than waiting a whole week
  for the next Wednesday - which would process schemes after every game had been played.
  The screen says so. A commissioner who wants a late week closed before the Wednesday
  game presses Process Schemes himself. (A call made while building it; Scott to confirm.)
- The 12-hour reminder email moves with it, to 3pm Tuesday.
- The disclaimer: the Rules tab states the rule every week; in a Wednesday week the
  deadline reads "Wednesday 3am" everywhere it appears (Rules, the next-step line, the
  scheme ticket, the homepage, the deal email) with "This week has a Wednesday game, so
  schemes process Wednesday 3am instead of Thursday." beside it.

**The banner (Scott, 2026-12-10).** In a Wednesday week a gold banner runs across the top of
the league's pages from the deal until schemes are processed: "Wednesday game this week:
schemes process Wednesday 3am, not Thursday. Wednesday-game players lock at kickoff, so set
your lineup before then." Lineups are NOT due at 3am Wednesday - each player still locks at
his own kickoff, which Scott confirmed. Only when the clock processes schemes and the
deadline really is Wednesday (`wednesdayBanner` in `src/components/guidance.js`).

**Nothing about how schemes RESOLVE changed** - only when. Tuesday games (there have been
none since 2010, bar 2020) are not covered: Scott named Wednesday.

**Considered and not taken:** freezing any player whose game has kicked off so he cannot
be stolen, redrawn or blocked. It would handle any day, but it is a change to what a
scheme can do rather than when it runs. Left for Scott if Wednesday is not enough.

### OQ-41. Every league on the clock; only the admins hold the step buttons. **[ANSWERED 2026-11-25 by Scott; open points answered 2026-11-26]**

**Why it came up.** The Week 12 incident (`docs/INCIDENT-2026-11-24.md`) and the double
deals before it, and Scott's aim of a public game next season with leagues nobody here
commissions. "Everything needs to run, smooth and in unison and the same way. Admin tools
for just me and Kyle to fix any issues that arrive in any number of leagues."

**What it does to the league - said plainly, because it reverses a rule CLAUDE.md
protects.** The weekly flow has been commissioner-driven since the artifact, with the
clock an opt-in exception (OQ-14). Under this answer the clock runs every league, always,
and a commissioner can no longer deal, process schemes, finalize, pull stats, refresh the
pool or type a stat. If the feed gets a number wrong, nobody in the league can fix it -
only an admin, or the feed's own correction.

**Scott's answers** (the whole plan is `docs/PLAN-AUTOMATIC-LEAGUES.md`):

| Question | Answer |
|---|---|
| What runs automatically? | **Everything**, in every league and all three games: deal, schemes, stats, pool refresh, finalize. The Weekly dealer and Last Digit's Deal Teams too. |
| Who holds the step buttons? | **Only Scott and Kyle**, in an admin console reached from the homepage, covering every league. |
| When does a league start? | **At a start week picked at creation, with whoever has joined by then's Tuesday 6am deal.** Earliest: Week 1 before the season, the following week during it. **The commissioner can push it back any time before it starts.** Nobody presses "ready". Same for all three games; this changes OQ-37's "a start week already played". |
| Stat corrections after a week is finished? | **Re-score automatically until Thursday 3am**, re-ranking the week and moving standings points and the week win if the order changes, **with a visible note of every correction**. Final after that. Closes most of OQ-38 (PR #114). |
| Settings after the start | **Email**: any time. **Scoring**: any time, never re-scoring a finished week. **Playoff start week**: set at creation, locked once the season begins. **Lineup lock**: always per player at his own kickoff. |

**Still open:**

- **(a) The playoff bracket.** Scott asked first how ESPN, Yahoo and Sleeper handle a
  correction that would change the seeding. What their help pages say: all three re-score
  automatically after the games - Sleeper "up to and including Thursdays", Yahoo "up until
  the first real life game in the next matchup week", ESPN until the Saturday after - and
  standings follow. Yahoo seeds from regular-season standings and lets the commissioner
  edit Week 1 playoff seeds until the first real game of the playoff week kicks off. None
  of the three says it re-seeds after that, and late corrections have flipped playoff
  results after the fact (a Buffalo D/ST correction Yahoo acknowledged changed a matchup;
  the Ezekiel Elliott fumble reversal, 2018). **Their position is easier than ours**: a
  re-seed costs them nothing because everyone keeps their own drafted roster. Here, Round 1
  rosters are DEALT from the bracket on Tuesday, so a re-seed means a re-deal. Options:
  wait to seed until Thursday 3am in the last regular-season week (Round 1 then needs its
  own scheme deadline); seed Tuesday and freeze, with a notice; or re-seed and re-deal
  Round 1 before it kicks off.
- **(b)** A scoring change made mid-week: the week being played, or from the next week dealt?
- **(c)** Fewer than two teams at the start week: push the start back a week by itself?
- **(d)** Leagues set to lock every lineup at the week's first kickoff move to per-player locks.
- **(e)** Last Digit's hand-picked draw: picks made before the start, and a random team for
  anyone without one at the start?

**Answered 2026-11-26 by Scott:**

- **(a) Playoffs get a consolation bracket, and the final seeding waits until Thursday 3am.**
  Teams that do not make the playoffs are still dealt and still play, in a consolation
  bracket for the final standings. **A consolation team cannot steal from a playoff team;
  a playoff team can steal from a consolation team** (said in the rules too). Because
  every team is dealt either way, a correction that changes who made the playoffs needs
  NO re-deal - the team just moves between the two brackets. The seeding is final at
  Thursday 3am, the moment schemes process, so the steal rule always runs on the final
  seeding: corrections land, the seeding settles, then schemes run. The last regular-season
  week is still finalized on Tuesday as normal; only the seeding stays open.
- **Stat corrections, in the rules, in their own section:** the game picks up stat
  corrections until the Thursday 3am scheme run; a finished week is finalized when it is
  finalized, but a correction before Thursday 3am still changes its scores, places and
  standings if it changes anything.
- **(c) Yes** - fewer than two teams at the start week pushes the start back a week by itself.
- **(d) Yes** - lineups lock at each player's own kickoff. **Built 2026-12-10:** the
  commissioner's choice is gone. Every league plays per-player by default, and only the
  site admins can switch one, from the admin console's Tools tab (Scott, 2026-12-10: "each
  league automatic and no commissioner can change that", with the tool kept "in the event
  I need to fix a specific league"). Scott confirmed both live leagues were already
  per-player, so none of them moved.

  **Every control taken off commissioners goes to Tools, not away** (Scott, 2026-12-10).
  The admin console's Fix It tab is renamed Tools and each later removal moves its
  controls there in the same change.

  **The clock switches went the same way** (2026-12-10): process schemes, finalize and
  deal, and the three-hourly stats pull are off the commissioner's screen - the Weeks
  card, the setup screen and the Stats tab's checkbox - and on Tools as a Clock card.
  The columns are unchanged, so a league keeps whatever it had; an older league goes on
  the clock when an admin ticks its three boxes.

  **Deal and Process Schemes went next** (2026-12-10, step #8a; Scott: "no commish needs
  these buttons since it is all automatic"). The week card is gone from the Weeks tab and
  from the foot of the setup screen, with the scheme count it carried, and the
  `dealPeriod` and `processSchemes` routes are gone with it. The clock deals and runs the
  schemes; a site admin presses either from Tools (`adminStep`, already there). A league
  with no start week - made before 2026-11-30 - has its first week dealt by an admin.
  Scott, the same day: every new league is born on all three clock switches and stays on
  them unless an admin turns one off - which the create screen already does, since it
  always names a start week.

  **The Enter Stats tab went next** (2026-12-11, step #8b; Scott: "stats are auto, kyle
  and I if we need to adjust a stat have the power in our admin tools, the commissioners
  do not"). Stat typing, Pull Stats, Finalize, the roster lock, the lock beside each
  player and the live-numbers checkbox are off the commissioner's screen, and their routes
  with them. Tools already had Finalize, Pull Stats and Stat Correction; it gained a Locks
  card (rosters, and one player by hand) and a Live Numbers switch. The feed fills every
  stat line every three hours, the clock finalizes, and a wrong number is an admin's
  correction. The live numbers stay display only - the pull is what scores. The
  commissioner's and dealer's "Next" hints and the dealer's welcome card now say what
  happens by itself rather than naming a button.

  **Live numbers are on for every new league** (Scott, 2026-12-11: "live numbers once
  again should always be checked. along with all of the other automatic check boxes.
  admin may uncheck this for a particular league to work on it, but it will always be on
  for every new league created"). A Full Season league or Weekly table is born with
  `live_stats` on beside the three clock switches; Last Digit has no players to show.
  Leagues made before this keep whatever they had until an admin ticks the box.

  **The player pool and the NFL week went last** (2026-12-11, step #8c; Scott: "the
  commissioner should also not have access to create players or mark them as out or IR.
  that is also an auto run job and admin only tool. no commissioner should be able to do
  that. adding in their own random players may cause the the live stat feed to not
  register the player anyway causing problems"). The commissioner's Player Pool tab
  (Refresh, Add Custom Player, the status picker, Edit, Restore, Delete) and NFL Week
  card are gone, with their routes. The clock refreshes the pool before every deal; on
  Tools an admin has Refresh Pool, an NFL Week card and the whole pool editor. A
  commissioner's whole-league save can no longer change a player: the server writes its
  own pool whatever the save carries. A player an admin adds is still not in the stats
  feed, so his numbers are a Stat Correction.

  **Manage Rosters stays with the commissioner, in the open** (2026-12-11, step #9;
  Scott: "manage rosters i feel is one that can maaaaybe stay ... if for whatever reason
  the commish needs to manage someones roster for whatever reason they are having
  connectivity issues, the commish may be able to help ... i still think admin needs
  this tool as well"). The one commissioner power that helps a person rather than runs
  the league. Kept, with every change he makes to a team that is not his own written to
  the league's activity log - "The commissioner changed Pocket Aces' lineup: ..." - and a
  scheme's line saying only that one was submitted, never what. Tools gains Manage a
  Roster, the same screen, logged as "a Pigskin Poker admin". Until this nothing recorded
  a commissioner's change to another team at all.

  **One save per setting, and scoring from the next week dealt** (2026-12-11, step #10;
  Scott: "yes build it that way", confirming plan question b of 2026-11-26). The
  whole-league save is gone: Add Team, Remove Team, Scoring and Playoff Settings each send
  only their own change. A scoring change saved while a week is being played waits for the
  next deal - that week keeps the values it was dealt under, and the deal puts the new
  ones in force with a line in the activity log; saved between the finalize and the deal
  it applies at once. A finished week never moves either way. The playoff start week is
  fixed once the season begins (the plan's settings table), except that a league which
  never set one may still set it, because an unset week means the playoffs never start;
  a site admin can move it from Tools. Bracket size and rounds stay changeable until the
  playoffs begin, as before.
- **(e)** The commissioner either hand-picks teams or sets the game to deal them
  automatically. Anyone without a team at the start is given a random one.

- **(b) Next week.** A scoring change takes effect from the next week dealt; the week being
  played keeps the values it was dealt with, and finished weeks never move.

- **(f) The consolation group.** Every team is dealt every playoff week. Knocked-out teams
  drop into the consolation group and play to the end; consolation points add up. Final
  standings come in groups by how far a team got - out in a later round always above an
  earlier one, every playoff team above every non-playoff team - and within a group the
  consolation total decides. Weekly consolation callout, one-way steals, every round
  settles at Thursday 3am. Worked example and the full rule in the plan.

**Added 2026-11-30 by Scott, and built the same day (season leagues):** the commissioner
also picks **how many teams** the league takes. If the league is set for 12 and only 10
have joined when the start week arrives, it starts with the 10 - the commissioner may
instead move the start a week later to wait, any time before Week 1 is dealt. The
**earliest start is the following week**: a league made in the middle of week 3 starts
in week 4 at the soonest. **Once Week 1 is dealt nobody else joins a season league** (a
Weekly table keeps its lobby). The create screen says all of this. **A league's weeks
carry the NFL's numbers** (Scott, same day: "it should be consistent with the week that
is being played"): a league starting in NFL week 13 opens on Week 13, not Week 1.

**Nothing left open on OQ-41.**

**Nothing is built.** The build order, and what each step needs from Kyle, is in the plan.

---

### OQ-42. Live numbers during the games. **[ANSWERED 2026-12-02 by Kyle, standing in for Scott - Scott to confirm or change]**

**The problem.** Nothing moves on a Sunday afternoon. nflverse posts stats after each
group of games, so the Scoreboard sits still until a pull lands hours later. Kyle has a
balldontlie trial that reports stats while games are being played, and wants to pilot
showing them. The plumbing is in `docs/LIVE-STATS-PILOT.md`; **how it looks and feels is
yours.**

**What is fixed either way:** live numbers are unofficial and display only. They never
finalize a week, never overwrite a line the commissioner typed or the nflverse pull
filled, and are replaced by the official numbers when those land. The trial may end with
the plan dropped, so the pilot must switch off cleanly. **Kyle, 2026-11-28:** it is a
per-league switch, off by default, so you can turn it on for your own league first.

**Questions:**

1. **Where do live numbers show?** Scoreboard only, or also My Team (per player) and
   Rosters?
2. **Does the projected standings column move live**, or only players' points and team
   totals? (Recommendation: it moves, labelled live - it is already a projection.)
3. **How is "live" told apart from "official"?** A badge, a colour, wording such as "LIVE -
   unofficial until stats are final"? And what, if anything, when the official number
   later differs from the last live one (it usually will, by a little)?
4. **The Coach card mid-game.** Show "leading 14-10", or nothing until the game is final?
5. **A player's game state.** Not started / in progress (with quarter and clock?) / final.
6. **Refresh.** Updates itself about once a minute, or a refresh button?
7. **Commissioner stat entry.** Should live numbers ever be offered as a one-tap fill?
   (Recommendation: not in the pilot - that is the line between a view and finalize.)

**Answered 2026-12-02 by Kyle**, because Scott had no time before the trial ran out and
the pilot is off by default - every answer below is Scott's to change, and each is a
screen change rather than a rule change:

1. **Scoreboard and My Team.** The week's table, your team card, and each of your
   starters' points on My Team. Not Rosters. **Changed 2026-12-04: Rosters too** - the
   Roster Grid and Full Rosters show every team's starters' live points, marked LIVE,
   for the week being played. A finished week picked from the week strip is drawn from
   what the league kept, never live numbers. **The bench too**, the same day: a bench
   player's grey not-counting number goes live as well, on Rosters and My Team, filled
   only where the stats pull has no line for him yet. **Free agents too**, the same
   day, on the Free Agents tab - greyed, counting for nobody.
2. **Yes, the projected standings column moves**, because it is already a projection.
   Only Finalize writes the standings, and it never sees a live number.
3. **A green LIVE tag** on a live player's points, beside your team card's heading, and
   "In progress - live, unofficial" on the scoreboard. Hovering the tag says the game's
   state and that the official numbers replace it. Nothing is shown when the official
   number later differs - it simply replaces the live one.
4. **The current lead counts**: a coach whose team leads shows a provisional Win, a
   trailing one a Loss, level a Tie, all marked LIVE. Nothing before kickoff.
5. **The game's state is in the LIVE tag's tooltip** ("3rd Quarter, 21-14"), not on the
   row. Not started shows no live number at all.
6. **It updates itself about once a minute** while a game of the week is on, and when the
   page comes back into view.
7. **No.** Live numbers never fill a stat line, in the pilot or otherwise without another
   decision.

**Scott, 2026-12-20, changed 4 and 5** (from the live-tracker mockups, option B):

- **4. A coach scores nothing until his game is final** - "coaches do not get their
  0-1-2 points until the game is over". Mid-game his row shows the game's score and
  "Scores when the game ends", with a dash for points; the Win / Tie / Loss comes in when
  the feed calls the game final (`provisionalResult`, `server/liveStats.js`). What it does
  to the league: only the screen and the mid-week projection stop moving on a coach's lead.
  Weeks were always scored from the official result, so no finished week moves.
- **5. The game is on the row now.** Once a player's game kicks off, the "at MIN - Sun
  12/20 8:20pm" line becomes a small TV-style scoreboard - his team and score, theirs, and
  the quarter - on My Team, Rosters and Free Agents (`LiveScoreBug`,
  `src/components/roster.jsx`). Once it is over it reads "at MIN - Final, W 27-24".
  The feed's game has no separate clock field, so the row shows its status text,
  shortened ("3rd Quarter" -> "Q3"); if that text carries the minutes, they show.
- **The LIVE tag shows only while the player's game is being played.** Once it is final
  the tag goes, even before the official numbers replace the feed's.

Built in `src/engine/live.js` (the overlay), `server/liveStats.js` and
`server/livePull.js` (the snapshot), `netlify/functions/live-stats-scheduled.mjs` (the
minute job). The commissioner's switch is "Show live numbers during games (unofficial)",
beside "Pull automatically" on the stats screen.

---

### OQ-43. A steal or redraw could vanish without a word, and a player could be stolen twice. **[ANSWERED 2026-12-09 by Scott: rules 1 and 2 - everyone gets what they select]**

**How it came up.** Scott asked for a what-if: every team playing Block, Steal and Redraw in
the same week. In it, one team's steal simply did not happen - the player it was giving up
had already been stolen by another team, so when its turn came there was nothing to trade
in - and nothing in the activity log said so. That is not a three-scheme problem. The engine
has always done it (`processSchemes` skipped "player no longer where expected" silently,
first noted next to the schemes-publishing decision above as "a silently skipped scheme
looks identical to No Action"), and nobody had ever asked the designer about it.

**Measured under the old rules**, 5,000 simulated weeks of the real engine, each team picking
Block, Steal or Redraw at random:

| League | Steals that vanished | Weeks losing somebody's scheme | Weeks with a player stolen twice |
|---|---|---|---|
| 12 teams | 1.7% | about 1 in 8 | about 1 in 15 |
| 12 teams, Week 11 (six teams on bye) | 1.6% | about 1 in 8 | about 1 in 14 |
| 8 teams | 1.6% | about 1 in 11 | about 1 in 20 |

Redraws vanished the same way - a redraw whose player was stolen first.

**Scott, 2026-12-09:** "A player selecting a single scheme like 'steal' would absolutely need
to be able to steal ... if money is on the line in a game where a guy selects steal and he
doesn't get to play his own scheme, that seems to be flawed ... Especially in a public
league." And: "Seeing a guy being added to your team and then stolen and then stolen again
seems insane and ridiculous and hard to follow from an outsider's perspective. I want to
prevent this. Clean stealing and redraws. Everyone gets what they select."

**The rules, as built:**

1. **A player put up in a Steal or Redraw cannot be stolen by anybody else.** That scheme
   still has him when its turn comes. The protection is worth nothing to his own team - he is
   leaving anyway - so it is not a back-door Block.
2. **A player can only be stolen from the team he was dealt to.** Anyone who has moved this
   week - stolen, or arrived from free agency as a redraw or as a steal's replacement - stays
   put until the next deal. Nobody is stolen twice. Scott chose to include the free-agent
   arrivals, not only stolen players.

Plus one thing that is not a rule: **a scheme that is skipped for any reason now writes a
line in the activity log.** With both rules only bad data reaches that branch (a scheme
naming somebody not on the roster).

**Measured with both rules**, same 5,000 weeks: no steal or redraw vanished, no player was
stolen twice, and no steal came back "no eligible target" - in 12-, 8-, 4- and 2-team
leagues, normal and bye weeks. `tests/schemes.test.js` runs 300 random 12-team weeks and
asserts every steal and redraw is played.

**What it costs, said before it was built:** the order schemes run in matters a little more,
since a late steal has fewer players to choose from; a "no eligible target" steal is still
possible in principle (every player at the position blocked, put up or already moved), and
if it ever happens the log says so out loud; and a team can still lose two different players
in one week - not asked about, not changed.

**Where:** `src/engine/schemes.js` (`protectedIds` takes the trade-ins, `movedIds` is new),
the Rules screen, `docs/RULES.md`. Parity patches both rules into the lifted artifact the way
OQ-36 did. Applies from the next time schemes are processed after it is merged; finished
weeks are untouched and nothing in the database changes.

---

### OQ-44. No new Full Season league or Last Digit game late in the season. **[ANSWERED 2026-12-09 by Scott: week 10]**

**The question.** The site is about to open to the public, and a Full Season league or a
Last Digit game made in December has a few weeks to play and no real season. When should
making one close, and when should it open again?

**The answer, as built:** a new Full Season league or Last Digit game may only **start in
NFL weeks 1 to 10**. For anybody who is not a site admin:

- Making one **closes the moment week 10's Tuesday 6am deal goes by** (early November).
  A league made right up to then can still start in week 10, which leaves it nine
  regular-season weeks and room for its playoffs.
- While open, the start-week choices stop at Week 10, for both games. A Full Season
  commissioner cannot move his start past Week 10 either.
- It **reopens by itself** - nobody switches it on. Once next season's NFL schedule is
  published (usually mid-May) its week 1 is ahead again and the create screen offers weeks
  1 to 10. Between the Super Bowl and the schedule release it stays closed.
- **A Weekly table is never closed** - it is played a week at a time.
- **The admins (Scott and Kyle) are not limited**: any game, any start week, any time.
- Leagues that already exist are untouched.

It is a week rather than a date so the cut-off needs no yearly upkeep. If the NFL schedule
cannot be read at all, creation stays open rather than turning people away over a feed
outage - it is a product rule, not a lock.

**Not changed, on purpose:** a Last Digit game may still start in a week already played (it
fills in from the real scores, as OQ-37 built it) - the cut-off is about *when it is made*.
And the clock's own move of a season's start week, when fewer than two teams have joined by
the deal, can still carry a league past Week 10 one week at a time; only the commissioner's
move is capped.

**Where:** `PUBLIC_START_LAST` and `publicCreationClosed` in `server/seasonStart.js`; the
checks in `createLeague`, `setSeasonStart` and `seasonStartOptions` in
`server/operations.js`; the create screen in `src/components/LandingScreen.jsx`.

---

### OQ-45. Stat corrections after a week is scored. **[ANSWERED 2026-12-11 to 2026-12-13 by Scott: until Thursday 3am, shown in Activity and its own tab]**

**The question.** The NFL corrects stats for a few days after the games. The week is
scored Tuesday 6am and the next one dealt at once. Does a correction that comes in after
Tuesday count, for how long, and how does anybody find out?

**The answer, as built:**

- **A correction counts until Thursday 3am**, then the week is final for good. Thursday 3am
  even in a week with a Wednesday game - the scheme deadline moves (OQ-40), this does not.
  A correction re-scores the week: scores, places, standings points and the week win can
  all change, and the season standings simply update.
- **Scoring stays Tuesday 6am** and still deals the next week; the write-ups stay Tuesday
  too ("nobody will truly care about the write ups if a stat correction changes the
  standings a day later").
- **The word "Final" does not appear for a week before its Thursday 3am** - "final implies
  it's over". The Week and Rosters screens show nothing under the week until then (no "Looking
  back" either, Scott 2026-12-13), the activity log's chip says Result and its line says "scored", and the email
  says "is scored". After Thursday 3am both say Final again.
- **No "pending" label anywhere** - no pill, tag or note on the Week tab or the standings.
  Scott: "guys will just assume that these are the scores until a stat correction comes in",
  as on the big sites. The explanation lives in two places only:
  - **the Activity log**: one line per corrected starter, with what it did to the week, and
    a "See Stat Corrections" link;
  - **League -> Stat Corrections** (Table -> Stat Corrections in a Weekly table), next to
    Activity: one row per week that had any, newest first, tapped open (option B of the
    mockup). Each correction: the player, Started / Bench - team / FA, the stat before and
    after, the points before and after, and who moved.
- **Bench and free-agent players are corrected too**, so a future stat-leaders screen can
  never disagree with a player's week. They change no team's score and are labelled
  "Bench - team" or "FA".
- **The Rules tab has a Stat corrections section.** The commissioner's old line, "a
  finalized week can't be corrected", is gone.

**Not built at first:** playoff rounds - built 2026-12-14 with the consolation group, OQ-46.
A starter line the commissioner typed by hand is never
overwritten. And a week whose scoring settings changed at Tuesday's deal cannot be
replayed exactly, so its starters are held (logged on the server) rather than re-scored on
the wrong settings; its bench and free agents still update.

**Where:** `src/engine/corrections.js` (re-scoring a finished week, refusing one it cannot
reproduce), `server/statCorrections.js` (what changed), `runStatCorrections` in
`server/operations.js` (run by the stats job every three hours, before the week's own
pull), the `apply_stat_corrections` database function and `stat_corrections` table
(migration `20261213000000`, **Kyle's `db:push`**), `src/components/statCorrections.jsx`.

### OQ-46. The playoffs: everyone plays, the rest play for place. **[ANSWERED 2026-11-26 and 2026-12-14 by Scott; built 2026-12-14]**

**The question.** Until now only the bracket was dealt in the playoffs and every other
team's season ended. How should the playoffs work, and what does everyone else do?

**The answer, as built** (the format Scott set out on 2026-11-26 in
`docs/PLAN-AUTOMATIC-LEAGUES.md`, his answers and mockup rounds of 2026-12-14):

- **Standings points only get you in.** "standing points only get you to the playoffs and
  seeding. the fantasy points are what make you advance." Each round, the bracket teams
  with the top fantasy scores move on; every round stands alone; no standings points are
  paid in a playoff round. A dead-level score goes to the higher regular-season finish
  (it used to read the bracket's own playoff standings points).
- **Every team is dealt every playoff week.** The rest are the consolation group: the
  teams that missed the cut, and each team knocked out from the next round on, playing for
  final place on their fantasy points added up through the last playoff week.
- **Final standings come in groups by how far a team got**; a group never passes the one
  above it. Ties: the score in the week the team went out, then the regular-season finish.
- **One-way steals**: a bracket team can steal from anyone, a consolation team only from
  another consolation team.
- **Every round settles at Thursday 3am.** Stat corrections reach playoff rounds, and a
  correction to a round - or to the last regular week - moves teams between groups or
  changes the champion. "there is no re deal if there is a stat correction that flip flops
  teams in the standings."
- **On screen** (mockup rounds, 2026-12-14): a playoff banner under the league name until
  next season; a one-time pop-up when a league's playoffs start, in whatever week it chose
  (option A, "at a glance", closed with an X and never shown again on that device, with a
  link to the playoff rules); League opens on Playoffs ahead of Regular Season, showing the
  bracket by live score with the cut line and every other group greyed out; Rules ->
  Playoffs rewritten; after the last round the Week tab shows the champion, a 1-2-3 podium
  and your own season, and League opens on Final Standings with a short, funny write-up for
  every team. **Never "seed" on screen** - "you finished 3rd in the regular season".

- **The Week screen keeps the groups apart too** (Scott, 2026-12-30). It had put everybody
  outside the bracket under one "Consolation" heading, numbered 1 to 8 by that week's
  score, as if the teams just knocked out were playing the ones that missed the cut. Each
  group now has its own heading ("Out in Round 1 - playing for 5th - 8th"), in order of
  its running total and numbered by final place, and the line under your team name says the
  same (`consolationGroups`, `src/engine/playoffStandings.js`). Display only.

**Nothing new is stored.** A round's results carry every team, ranked bracket first, so a
team was in a round's bracket exactly when its rank there is within the round's size.
Who went out when, the consolation totals, the final places and the write-ups are worked
out from the saved scores every time. `periods.participant_team_ids` still means the
bracket. No migration.

**Where:** `src/engine/standings.js` (`periodTeamIds`, `rankPlayoffRound`,
`finalizePlayoffRound`, `settlePlayoffGroups`), `src/engine/schemes.js` (one-way steals),
`src/engine/corrections.js` (`rescorePlayoffRound`), `src/engine/playoffStandings.js`,
`src/recap/season.js`, `server/statCorrections.js`, `src/components/playoffs.jsx`.
`tests/parity.test.js` records the difference; `tests/consolation.test.js` covers the rules.

**The season is over when the champion is crowned** (Scott, 2026-12-14: "the season is
over and the league is finished until the following season ... no new deals will happen
after the season ends"). Nothing is dealt again - the last round stays the current period,
finished, and every deal is refused (the clock's `dealEligibility` and the deal's own phase
guard). The champion card, the podium and Final Standings stay up. My Team shows your
season instead of an empty lineup; the Rosters tab shows the title round as it was played;
the welcome card and next-step box say "The season is over"; no weekly recap pops up.

**Found on the way, and fixed:** crowning the champion is the one finalize that opens no
next week, so the save that follows treated the title round as the current week and
DELETED its rosters and every player's stat line. A stat correction to the final then had
nothing to re-score. The round is now saved as finished and a finished period's rows are
never the save's to delete (`server/league.js`, `tests/server.test.js`). This was true
before OQ-46 too.

**The write-ups** follow how a season went - a champion from 1st or from the bottom half
of the bracket, a final lost by a whisker or a mile, a team out by a few points, the
regular season's leader knocked out - and `tests/consolation.test.js` plays every bracket
shape from 4 to 12 teams to a champion and checks no blank is left and no headline repeats.

**Not built:** the pop-up's seen-flag is per device, like the welcome card. A league
already in its playoffs under the old rules simply starts dealing everybody from its next
round. **Renewing a league for next season** (Scott, 2026-12-14: like Yahoo, Sleeper and
ESPN, a league rests after its season and the commissioner renews it before the next one)
is the next thing to design - until then a finished league simply stays finished.

---

### OQ-47. A Full Season league's teams are locked in once the season starts. **[ANSWERED 2026-12-17 by Scott]**

**The question.** The commissioner could remove a team (and add one by hand) at any
point in a Full Season league. What should happen once the season is under way?

**What removing a team actually did** (checked 2026-12-17, before the change): it deleted
the team's row, and the database deleted everything hanging off it - its standings,
its result in every finished week, its rosters, stat lines, schemes and recaps. The other
teams kept every standings point they had already earned (the ladder that week paid N
teams), so nobody's total moved, but the team vanished from the season as if it had never
played, and from then on the weekly ladder paid one fewer point at the top. Its manager
stayed a member of the league with no team ("Your team couldn't be found"). Adding a
team by hand mid-season started it on zero, weeks behind. The invite link already closed
at the first deal.

**The answer.** Scott: "for a season, just like in traditional leagues, once the league is
set, the teams are locked in once the season and game starts. up until then or after the
season/offseason, they can be removed." A Weekly league is different - people come and go
- and keeps its own Players screen.

**Then, the same day:** not unlocked at the end of the season either. Scott: "dont let the
commish have the power to remove a team until a new season starts. reason being, if there
is a shady commish out there that once the season ends and champion is crowned, he could
remove a team and that would erase it entierely. people may not have even seen the final
standings to that point yet. so it remains locked until a new season begins."

**As built.** `seasonTeamsLocked` (`src/engine/state.js`): locked from the first deal on,
champion crowned or not - only a season that has not been dealt yet is open. Never for a
Weekly league or Last Digit. The server refuses
`addTeam` and `removeTeam` in that window; the commissioner's Teams screen greys out Add
and every Remove and says "Locked in for the season". Renaming a team still works.
`tests/teamsLocked.test.js`, `tests/server.test.js`.

**Worth knowing:** renewing a league for next season is not built yet (OQ-46, "Not
built"), so a finished league stays locked for good until it is. When renewal is
designed, the new season should start pre-deal - that is what unlocks the teams - and
must keep the old season's history rather than delete it. Nor can a site admin remove a team mid-season -
there is no admin route for it; if a team is abandoned mid-season, a manager can still be
replaced by inviting someone new to that existing team.

**The hand-over (Scott, 2026-12-17, the same conversation).** The only way into a Full
Season league once it has started is a new manager taking over an existing team, by an
invite the commissioner makes for that team. Until now accepting it left the old manager
on the team too - both could set the lineup and the scheme, last one in won - and no
screen let the commissioner remove them. Now accepting the invite IS the hand-over
(`handOverTeam`, `server/operations.js`): the old manager leaves the league; if the old
holder was a commissioner, they stay commissioner with no team. The team's name, record,
standings and roster are untouched, and the activity log says "<team> has a new
manager." without naming anybody. It applies wherever an invite can name a team - Full
Season and Last Digit. **Weekly stays as it is** (Scott): an invite there is for a player,
and a newcomer takes an open spot with a fresh record. **No Remove Manager button for now**
(Scott: "do not worry about the button right now") - getting someone out with no
replacement, or removing a second commissioner, is done by Kyle by hand until it is
needed often enough to build.

**Commissioners (Scott, 2026-12-17, the same conversation).** Inviting a commissioner from
outside made no sense: they arrived with no team, possibly into a full league. So:

- **No commissioner invites.** `createInvite` refuses the role; one made earlier is refused
  when redeemed.
- **Name a Co-Commissioner** (Commish -> Invite, every game): the commissioner picks a team,
  and that team's manager becomes a commissioner too, keeping the team
  (`nameCoCommissioner`). The activity log says "<team>'s manager is now a co-commissioner."
- **Stepping down.** Scott: "if a commissioner wants to leave, they would have to name a co
  commisioner first, then the new co commissioner would have to invite a new member to take
  over the old commisioners team. the new commisioner becomses the sole commissioner and the
  new team taking over the old commissioners team just becomes a member in the league."
  Accepting that invite takes the old commissioner out of the league entirely - not left as
  a teamless commissioner, which is what the hand-over did for a few hours earlier the same
  day. `createInvite` refuses an invite for a commissioner's own team until another
  commissioner exists ("the current commisioner would not be able to leave the game and
  invite a new manager for himself without having a new co commisioner lined up first").
- **Make Commissioner** on the admin console's Tools tab (`adminSetCommissioner`), for a
  league whose commissioner disappeared without naming anyone.
- **A hand-over invite is single-use** (a second use would take the team straight back off
  the first newcomer). The join link stays multi-use.

Weekly has no team invites, so a Weekly commissioner who wants out names a co-commissioner
and leaves from My Team like anybody else.

### OQ-48. Renewing a league for next season. **[ANSWERED 2026-12-17 by Scott, in three rounds; built 2026-12-17]**

**The question.** A finished league stayed finished for good: the champion card and Final
Standings stayed up, nothing was dealt again, and a Full Season league's teams stayed
locked (OQ-47). All three games - Grab Bag Full Season, Grab Bag Weekly and Last Digit -
need a way to run the same league again next year.

**Already decided earlier the same day:** a Renew button for all three games; past seasons
keep only the bare minimum, on each player's profile; a renewed Full Season league starts
pre-deal, which is what unlocks its teams (OQ-47); no new teams at the team limit unless
one is removed to make room.

**Scott's answers, 2026-12-17:**

1. **The off-season.** When the season is over it stays as it is for a couple of weeks -
   champion crowned, and players can look around at the previous weeks. Then the league
   says "thanks for playing, see you next season" and is closed for the off-season. It
   opens again once the next NFL schedule is released (Scott asked when ESPN and Yahoo
   reopen and said "around then"). The commissioner renews from the league's row in My
   Leagues on the homepage, once it is open again.
2. **Everyone carries over.** Once the league reopens and is renewed, any manager may
   remove themselves. The commissioner can add and remove teams until the season's first
   deal. A manager who is not a commissioner has their team renewed simply by opening the
   league after it is renewed - nothing to confirm.
3. **Team names and colours carry over.**
4. **The trophy case** shows leagues won, if any, the final standing in each league, a
   best-finish figure, how many weeks won in Weekly, "and whatever else you think should
   go in there".
5. **No old seasons inside the league.** A renewed league starts fresh - fresh schedule,
   fresh standings and Leaderboard. Nobody needs last season's Week 5 by scrolling back
   through the Rosters or the Scoreboard. The profile shows your past finishes, and the
   league keeps a Past Champions list.
6. **Weekly resets to 0. Last Digit holds a fresh draw, or a fresh pick** if the
   commissioner picks.
7. **Anyone can see another player's trophy case and profile**, but still never their
   email or full last name - the "First L." rule (Player profiles, 2026-12-15) holds.

**ESPN and Yahoo, checked 2026-12-17.** Yahoo has historically opened each new season
around the NFL draft in late April, and renews private leagues automatically, carrying
every manager over. ESPN offers league managers an "auto-reactivate" setting. Neither
gives a fixed date. The NFL schedule comes out in mid-May, and the site already knows
when it has: that is the signal `publicCreationClosed` (`server/seasonStart.js`) uses to
reopen new leagues. Using the same signal keeps the two in step, within a few weeks of
the big sites.

**Second round, Scott 2026-12-17** (answering Claude's proposed fill-ins):

1. **The close is two weeks after the Super Bowl, for all three games** - not two weeks
   after each league's own last week. Until then the whole league stays open to look
   around. After it, the league shows "thanks for playing" with the top 3 finishers.
   A player still reaches their profile and everything else from the homepage.
2. **Trophies belong to the person, not the league.** Win a league one year, play in a
   different league with entirely different people the next, and the old trophy, finish
   and stats still show on the profile.
3. **A league that is not renewed is not renewed - and is eventually removed.** A Full
   Season league or Last Digit game cannot be renewed once that season's sign-up has
   closed (the week-10 cut-off, OQ-44). If it was not renewed by the end of that season,
   it is removed automatically during the following off-season, for inactivity. A
   Weekly league can be renewed at any point in the season, because it is played a week
   at a time; one with no activity for a whole season is removed automatically after
   that season ends.
4. **Deleting a league or removing a team never removes anyone's trophies.**
5. *(Not understood - asked again: whether scoring, the playoff start week and the team
   limit carry over, and the new season's start week.)*
6. **Renewal opens on June 1**, a buffer after the NFL schedule comes out in mid-May.

**Third round, Scott 2026-12-17** (settling what was still open):

5. **A renewal keeps the league's settings** - scoring, playoff settings, team limit,
   time zone. **The start week is chosen again**, and defaults to Week 1 when the league is
   renewed before Week 1 begins.
6. **June 1 is when new leagues open AND when leagues can be renewed** - the same date,
   for the buffer ("make sure schedules and nfl stuff is in order"). Until now new Full
   Season and Last Digit leagues reopened the moment the NFL schedule was published
   (mid-May); they now wait for June 1. **Claude's reading, for Scott to correct:** a
   new Weekly league waits for June 1 too, because between the off-season close and
   June 1 there is no NFL week for one to play.
7. **The renewal deadline and removal, confirmed.** No new Full Season or Last Digit
   league after week 10, and a league not renewed by then cannot be renewed; it is removed
   two weeks after the Super Bowl, when every league closes. A Weekly league with no
   activity and no renewal all season is removed at the same moment. Trophies stay.
8. **Renewal emails, to the commissioner of each league not yet renewed:** when leagues
   open again (June 1); before Week 1, "with enough time to set up"; and before week 10.
   **Claude's reading:** "before Week 1" is two weeks before Week 1's Tuesday deal, and
   "before week 10" one week before week 10's Tuesday deal. Weekly gets the first two -
   it has no week-10 deadline.

**Worth knowing:** removal deletes a league and everything in it, with no undo
(`npm run db:backup` is the only copy, and it is not on a schedule). It is the first time
the site deletes anything by itself, so Kyle should know before it goes live.

**As built, 2026-12-17.** What the league sees, and the choices Claude made inside Scott's
answers - each one a line to change if he reads it differently:

- **The close** (`closeSeason`, run by the hourly job; dates in `server/offseason.js`).
  Two weeks after the Super Bowl - the last postseason week in nflverse's schedule, or
  March 1 if the schedule cannot be read - every league writes each team's final place
  into the trophy case and shows only "Thanks for playing", its Top 3 and Past Champions.
  Full Season places come from the final standings when the bracket finished, else the
  regular season; Weekly places from the Leaderboard (teams that played at least one week);
  Last Digit's from its board.
- **Trophies** are `season_finishes`, server-only. A row is written for each manager
  holding a team at the close, with the league and team names copied in, so deleting a
  league, removing a team or leaving keeps it. Anyone in a league can open another
  player's card from the standings, the Leaderboard or the Last Digit board - "First L.",
  favourite team, bio, trophy case - and never an email or last name.
- **Renew** is a strip under the league's row in My Leagues, for the commissioner only,
  from June 1. It replaces last season with a fresh one in a single database step
  (`pp_renew_league`): same teams, names, colours, scoring (any scoring saved for "next
  week" comes into force), playoff settings, team limit and time zone; standings, recaps,
  rosters and the activity log start over. The clock switches go ON, as for a league made
  with a start week. A Weekly league drops teams that left or were removed and seats the
  rest; Last Digit clears every NFL team for a fresh draw or pick.
- **Leaving.** A manager can leave a renewed Full Season league until the first deal, and
  a Last Digit league until its start week kicks off - from the welcome-back card. That is
  new: before OQ-48 only the commissioner could take a team out. A commissioner cannot
  leave (the league would have nobody to run it). Weekly is left from My Team, as before.
- **The June 1 opening** now applies to new leagues of every game (it was the NFL schedule
  for Full Season and Last Digit). Site admins can still make one any time.
- **Removal** (`removalVerdict`). At the close, a Full Season or Last Digit league that
  was not renewed for the season just ended is removed; a Weekly league is removed when
  it was not renewed and dealt no week all season. Only a league whose finishes were
  already written can be removed.
- **Emails** go to each commissioner of a league not yet renewed, at most once each
  (`seasons.renewal_notices`): June 1, two weeks before Week 1's deal, and one week before
  week 10's (not Weekly).
- **Needs Kyle:** migration `20261217000000_renewal.sql` (`npm run db:push`). Without it
  the hourly off-season step fails and logs, and nothing closes or renews.

**Fourth round, Scott 2026-12-18:**

9. **Weekly, Last Digit and Full Season all open June 1, and renewal with them.**
   Confirmed - that is how it was built.
10. **A renewed league comes back without the teams that had left** - in every game now,
    not only Weekly. A team nobody holds at the renewal (its manager left, or it was
    never filled) is not carried over; the commissioner can add one again before the
    first deal.
11. **A safety net for a league or a team that vanishes** ("if for whatever reason a
    league just vanishes, i need a safety net"). Built the same day: before the hourly
    removal, a commissioner's Delete League, a renewal, a team being removed or a manager
    leaving, the server saves a full copy of the league (`league_snapshots`, migration
    `20261218000000_league_snapshots.sql`, `server/safetyNet.js`). The admin console's
    new **Saved Copies** tab lists them - gone or still on the site - and **Put back**
    returns the league exactly as it was in the copy: teams, members, weeks, standings,
    and its trophies linked back. A league still on the site is copied as it is first,
    so a put-back can itself be undone. A league put back after the hourly removal is
    not removed again until the next year's removal. Copies are kept about a year.
    **Only the site admins have it.** Putting a league back undoes everything that
    happened in it since the copy, which is too big a hammer for a commissioner; for one
    team gone from a league that is still playing, an admin puts back the copy from just
    before the removal. **Not built, and not wanted: putting back ONE team into a league
    that has played on since.** Scott, 2026-12-18: a team removed by accident is noticed
    almost at once; the commissioner adds it back into the open spot and it is dealt in
    the next week as normal - "unfortunate, but there is no reason to ruin the league for
    everyone else". A commissioner removing people on purpose is a bad commissioner, and
    that is what the Feedback button is for. (A Full Season team can only be removed
    before the first deal, so there it never arises.)
12. **The automatic clock at renewal, explained:** every league made since 2026-11-30
    runs its week by itself (deal Tuesday morning, schemes Thursday 3am, stats, finish);
    some older leagues still have a site admin pressing those buttons. A renewal turns
    the automatic week on, so a renewed old league runs itself like a new one - Scott's
    rule since OQ-41 ("each league automatic"). Nothing for a commissioner to do.
13. **The renewal reminder emails, in dates:** the commissioner of a league not yet
    renewed gets one on June 1, one about two weeks before Week 1's first deal (late
    August), and - Full Season and Last Digit only - one about a week before week 10's
    deal (early November), the last chance to renew.

### OQ-49. League chat, player chatter and trash talk. **[ANSWERED 2026-12-17 by Scott; built 2026-12-17]**

(OQ-48 is taken by league renewal, on its own branch.)

**The question.** Sleeper, ESPN and Yahoo all have league chat, and Sleeper and Yahoo have
chatter on each player. Could this game have it, kept clean of hate speech?

**The answer**, over five rounds of mockups the same day:

- **One chat per league, members only, in every game** - Full Season, Weekly and Last Digit
  each have a Chat tab. No private messages, no site-wide chat, no email: "chat lives in
  the app only".
- **Game moments in the feed, each as its own card** ("option A"): a week's rosters dealt,
  a steal ("X stole P from Y"), and a player passing 20 points - "BIG DAY", on whichever
  roster held him, bench included, with a second line when he was stolen that week.
  **Blocks are not a moment.** Worked out from the league each time (`src/chat/moments.js`),
  never stored.
- **Player chatter, in this league only:** tap a player's name for who has had him this
  season (week, team, points, BN / STOLEN) and what the league is saying about him.
- **Trash talk** - Scott's "poke": a yellow flag to the left of the text bar opens a drawer;
  pick one team or @Everyone, then a move. **Three a day**, @Everyone counting as one, in
  the league's own time zone. Each move posts as a headline, "Sender -> Target", and its
  line. Scott chose sixteen of fifty by number (1, 8, 15, 18, 22, 23, 31, 33, 34, 37, 38,
  39, 43, 44, 46, 47) and reworded two: TIMEOUT "Icing the manager. Sit with that for a
  minute." and WITH DEEPEST SYMPATHY "...you and your roster...". The words are in
  `src/chat/moves.js`.
- **Revenge moves, all four** (Buyer's Remorse, Return to Sender, Stolen Goods, Caught
  Red-Handed): unlocked only for the team stolen from, aimed only at the thief, when the
  stolen player finishes **under 5** points. The player's name and points fill themselves
  in - Scott: "nobody will type those numbers in themselves". Free, once per steal, gone
  when the next week is dealt.
- **Incoming trash talk never pops up when the app opens** - "in the event guys are spamming
  each other". The Chat tab's red count is the only alert; inside, an AIMED AT YOU box
  carries Return fire (free, once per move) and Decline all. Repeats fold into one line.
- **Keeping it clean: a word list, no AI.** "sometimes swearing and certain words can
  amplify the trash talk ... im more concerned about racial slurs". Slurs are refused,
  swearing is not. It matches whole words and does not read meaning - Scott asked, and was
  told, that "I hate you" goes through. The refusal says only "Not sent. Slurs and hate
  speech aren't allowed here." - never that swearing is fine ("i dont really want that
  promoted").
- **Hold a message** for Report to the site admins (a Chat Reports tab in the admin
  console, with a red count), Mute (this device only), and Delete (the commissioner, in his
  own league: "Message removed by the commish").

**As built.** `supabase/migrations/20261219000000_league_chat.sql` (`chat_messages`, read by
members for Realtime and written only by the server; `chat_reports`, server-only),
`server/chat.js`, `src/chat/`, `src/components/chat.jsx`. Mutes, declines, what you
reported and where you last read are kept on each device, not in the database - a new
phone starts clean, which costs a re-mute and saved a migration's worth of tables.
**Nothing in the game reads a message.** The migration needs Kyle's `db:push`; until then
the Chat tab says it did not load and nothing else changes.

---

### OQ-50. The top of a league's screen. **[ANSWERED 2026-12-20 by Scott, from two rounds of mockups; built the same day]**

Scott: "the top of the screen takes up almost half the page of a phone. Let's cleanup." It
was eight rows - the app's name over the league's name and SEASON / WEEKLY badge,
"COMMISSIONER - TEAM NAME" with a Settings pill, a Home button, the week tracker, "Saved at",
a "Signed in as" bar holding the league dropdown, and two rows of tabs - about 300px.

Mockups: the design canvas "League header cleanup mockups". Round one offered A (an account
menu top right), B (one line, a sheet from the bottom) and C (the tabs in a bottom bar). He
took A, then asked for a second round on the menu and for every tab on screen at once, and
picked board **A3 with A1's menu**:

| Question | His answer |
|---|---|
| Settings, Home and your profile | **One button, top right** - your initials. Its menu: your name, team and role, email, then **My Profile, Settings, Home, Log Out**, in that order. Settings is the old sheet (team name and colours). |
| The team-name / role line and the Settings pill | **Gone** - "redundant". They are at the top of that menu. |
| "Signed in as" | **Gone** from the screen; the email is in the menu. |
| Changing league | **Tap the league's name** - "I like the drop down at the top to cycle leagues". Every league you are in, then Home. |
| The league name and SEASON / WEEKLY | **Kept**, once each: the name on the top row, the tag leading the week line. "Week to Week - Grab Bag" over the name went. |
| The tabs | **All on screen at once**, an icon over each name, no sliding sideways. |
| What My Profile opens | **Not the homepage** - "the profile button doesn't need to have the home layout in it". My Account, without its list of leagues when opened from a league. Home is its own item. |
| The trophy case | **The list it already is** - four numbers and a line per finished season. A trophy-shelf picture was mocked up and parked: "that's good for now". |

**Calls made while building it, his to change:**

- **"Saved at" is gone completely**, not shrunk to a dot. A failed save still shows its red
  banner and retries on its own (issue #69).
- **The Admin tab moved into the menu** for the two site admins, as Admin Console with its
  red count, and a red dot on the initials when anything is waiting. Eight tabs do not fit
  across a phone, and it was never a league tab - it leaves the league for `/admin`.
- **The Settings sheet no longer repeats "About you"**: My Profile is one tap away in the
  same menu.
- **Last Digit gets the same top**, with LAST DIGIT where the SEASON tag sits, and its own
  five tabs (Board, Schedule, Chat, Rules, Commish).

**As built.** `src/components/leagueHeader.jsx` (the header, both menus and the tabs),
wired in `src/App.jsx`; `.pp-hdr*` and `.pp-tab*` in `global.css`, variables only so every
colour scheme carries it. `AccountBar`, `LeagueSwitcher`, `SaveStatusBar` and
`TeamSettingsButton` were deleted. Display only - nothing in the game changed.

---

### OQ-51. Should a commissioner be able to change the standings points? **[ANSWERED 2026-12-20 by Scott: yes, at creation, fixed from Week 1 - and the playoffs the same; built the same day]**

**How it came up.** While wording the homepage's "How it plays" previews, Scott said the
standings points "can be adjusted", so the Full Season preview should not advertise the
numbers. They cannot be adjusted today: since OQ-13 (2026-09-08) the ladder is fixed - in
an N-team league the week's top score takes N standings points and each place below takes
one fewer, down to 1 - and the Standings Cfg tab was removed. Scott: "I will assess the
standings points in a separate chat."

**What is already true, whatever he decides.** The preview names no values ("the higher
you finish, the more you get"), so it stays correct either way.

**If the answer is yes, the way back is short.** `standingsPointsOverride` is still in the
state shape, `decompose.js` and the database, and nothing reads it (see OQ-13 and
CLAUDE.md). Wiring it back is a rules change: `src/engine/scoring.js`, the assertions in
`tests/finalize.test.js` and `tests/live.test.js` that say it is ignored, a commissioner
screen, and a decision on when a change takes effect (a scoring change waits for the next
deal - the same would likely apply).

**Answered 2026-12-20 by Scott, in a second chat the same day.** "Commissioners should have
the power to set the standings points at league creation. It should be locked once
selected because teams may have received only a 10 point total for finishing in first in
week 1 when a team could potentially win with 20 points ... And it's not fair. ... ALSO, a
commissioner selects the playoff format and weeks played at the start of the season ...
can't be changed once the season is underway. Because once again a team that was in
playoffs or on the outside looking in could potentially be in or out with an edit. Right
before playoffs too. That shouldn't be allowed."

Three follow-ups, his answers:

- **How he picks: presets or his own numbers.** Standard (N down to 1, what every league
  plays today and the default), By 2s (2N, 2N-2 ... 2), Top 3 Bonus (Standard plus +3, +2,
  +1 for the top three), or Custom (one number per place up to the team limit). A first
  draft offered "Winner's Bonus", the winner taking double; Scott took it out the same day:
  "double the points is wild. a team goes back to back that should all but guarantee they
  make the playoffs. we cant have that large a bonus as a preset. maybe just a few extra
  points." The +3 / +2 / +1 is the "few extra points" (`TOP3_BONUS`, one line to change).
- **The playoff window: Week 14 to 18.** "make the earliest someone can make playoffs week
  13? i guess? maybe week 14?" - built as 14. The bracket must also be over by the end of
  Week 18. "Teams left each round" is offered as presets worked out from the start week and
  the bracket size ("if you select 8 teams ... week 18 ... it would go 8-1. week 17 would
  make it 8-4-1"), several shapes per number of rounds, each spelled out week by week, plus
  "Type my own". `src/engine/playoffFormats.js`. Site admins are not held to the window.
- **The create screen's sections are titled in turf green** - League, Standings Points,
  Playoffs - "so the commish" sees which settings are which.
- **Third round, same day.** Week 14 confirmed ("thats already a ton of combinations").
  **Presets only** - "no playoffs can be typed in at the moment. just preset" - enforced on
  the server too (`playoffPlanProblem` refuses a format not on offer); Type my own stays on
  the admins' Tools tab. The create screen drops the explaining clauses ("unnessesary to say
  this. make your point and thats it"), moves Your Team Name and Time Zone up under League,
  and gains a **Scoring** section, in both poker games: "they should about mirror each
  other regarding the settings they share". Weekly has League and Scoring, in the same order
  and with the same labels as Full Season; it has no standings points or playoffs. Scoring
  is not fixed at the first deal - a change still starts with the next week dealt.
- **When it locks: at the first deal**, for both the ladder and the whole playoff setup -
  the same moment the teams lock (OQ-47). Changeable on the Commish tab until then. A
  renewed league opens them again until its new season's first deal.
- **The site admins can still change them from Tools**, to fix a broken league, with a line
  in the league's Activity saying an admin did it. Weeks already scored keep what they were
  paid.

**What it did to the league.** Nothing for any league that exists: they all play Standard,
and the column defaults to it. The playoff change does reach them: until today a
commissioner mid-season could still change how many teams make the playoffs and how they
advance; now he cannot. The one gap left open on purpose is OQ-16's - a league that started
its season with no playoff week (so it would never have playoffs) may still have that week
set, once, by its commissioner, without touching the bracket.

**As built.** `src/engine/standingsLadder.js`, `src/components/standingsLadder.jsx` (the
picker on the create screen, the Commish tab's Scoring and setup screens, and Tools), the
create screen's playoff fields, `setStandingsLadder` / `adminSetStandingsLadder` and the
tightened `setPlayoffSettings` in `server/operations.js`. Migration
`20261222000000_standings_ladder.sql` needs Kyle's `db:push`. `docs/RULES.md` section 7.

### OQ-52. When does a Weekly league stop taking people? **[ANSWERED 2026-12-20 by Scott: at the Week 18 deal, for joining and for making one; built the same day]**

**How it came up.** Scott asked whether Weekly had a last date to join, since it "would have
to be before the week 18 deal takes place". Making a new Weekly league already stopped
there (the create screen offers only start weeks whose Tuesday 6am deal is still ahead),
except through the API with no start week named. Joining one that already existed had no
date check at all: somebody accepting an invite after the Week 18 deal got a team that
would play "from the next week dealt" - and the clock never deals past Week 18, so the
team sat there with nothing to play until the league closed after the Super Bowl.

**Answered 2026-12-20 by Scott.** "yes close it and make sure nobody that doesnt have a
league can create a league after the week 18 deal goes out as well."

**What it does.** Once the season's Week 18 deal (that week's Tuesday 6am, in the league's
time zone) has gone out:

- Accepting an invite to a Weekly league is refused - "That league's season is over" -
  and the invite is NOT used up, so it works again if the league is renewed for next
  season. A Full Season league already closed at Week 1's deal; Last Digit is unchanged.
- Nobody can make a new Weekly league - site admins included, since there is no week left
  to give it - with or without a start week named. The create screen shows "Closed for
  this season" as it does for the other two games.

Read off the NFL schedule (`weeklySeasonClosed` in `server/seasonStart.js`), so it needs
no migration, and like every schedule read there it fails open: a schedule that cannot be
read does not close anything, and the clock still deals nothing past Week 18. `now` is
never taken from the browser on the invite route. Tests in `tests/server.test.js`, in the
cut-off block.

### OQ-53. Should Out and Doubtful players be dealt? **[ANSWERED 2026-12-20 by Scott: no - one pill per player, and the deal follows it; built the same day. MAY NEED REVERTING - see the note to Kyle at the end]**

**How it came up.** Parked in OQ-29 (2026-10-17), when the injury report was display only
at Scott's request. On 2026-12-20 he asked that Doubtful players not be dealt, and then
brought two live cases from week 15:

- **Jahmyr Gibbs** sat on the Free Agents OUT tab all of week 15 while playing. The NFL had
  him **Questionable** in week 14 and he was **inactive** for that game. The OUT did not
  come from the injury report at all: the Tuesday pool refresh read the weekly ROSTER
  file, whose newest week at a Tuesday deal is last week, and mapped INA (game-day
  inactive) to OUT for the whole next week. In weeks 5-14 of 2026, 172 of 521 inactive
  skill players dressed the very next week.
- **Ollie Gordon** was Doubtful in week 14, inactive in 14 and 15, and showed on the OUT
  tab with a QUES pill - the OUT from the roster file, the QUES from the injury report.

**What the sources know on Tuesday.** The official report hands out game tags (QUES / DOUBT
/ OUT) only on Friday or Saturday; Wednesday and Thursday it lists practice only. The
injury news (balldontlie) updates any day but is sometimes wrong. The data agreed with
Scott's sense that the official tag alone is a poor guide: of 150 skill players officially
Out one week, 61 dressed the next.

**Answered 2026-12-20 by Scott**, after asking how ESPN, Yahoo and Sleeper do it: "yes i say
lets build it that way". Those platforms carry one status per player until it is updated,
from news feeds that run all week, with no "last week" label.

**What it does.**

1. **One pill per player** - `injuryTag` in `src/engine/injuries.js`. His latest tag, from
   whichever source spoke most recently: the official report (carried from last week's
   until this week's gives one; kept through Wednesday and Thursday while he is on this
   week's report untagged; cleared by this week's final report with no tag, or once this
   week's report starts without him) or the injury news (Out / IR / PUP / suspended ->
   OUT, Doubtful -> DOUBT, Questionable / day-to-day / probable -> QUES; ignored when more
   than 14 days older than the week's first kickoff). Only last week's official tag is
   carried, never older. Shown on every row, the Roster Grid, the opened notepad (which
   now says which source set it) and the player sheet, which gained an injury section.
2. **The deal follows the pill.** OUT or DOUBT when rosters are dealt - not dealt, stolen
   or redrawn. QUES or none - dealt. Through `isPlayerAvailable`, so the deal, both
   schemes and the free-agent list agree. A held-out free agent is listed on the Free
   Agents OUT tab marked NOT DEALT; the admin console's "in the deal" counts ask the same.
3. **Game-day inactive is no longer OUT** (`ROSTER_STATUS.INA`, `server/feed/nflverse.js`).
   IR, practice squad and cut still are.
4. **The safety net**: a position too thin to deal without the held-out players gets them
   back for that deal (`dealRosters`). Scott: the deal must never fail for lack of players.

**What it cannot see.** A player hurt Sunday or Monday with no news by Tuesday morning is
dealt; a steal or redraw handles him, as before. Not built, for later: a held-out starter's
backup taking his slot in the pool (raised the same day, left for after the season because
it changes how the pool is built), and Sleeper as a third source (Scott: not now).

**Note to Kyle - this may need reverting.** Scott asked for it in so many words: "make a
note to kyle that we may have to revert back to before this. because this is still
something that may need to be worked on." Two things in it reverse earlier decisions: the
NEWS now sets the pill and so the deal (kept off the pill since 2026-12-07 because it is
sometimes wrong), and INA is Active rather than OUT. To go back, revert the OQ-53 commits
on `scott/deal-skips-injured`; no migration was added, so nothing in the database needs
undoing. If he decides the Tuesday deal is the root of it, moving the deal and the scheme
deadline a day or two later next season is the bridge he named.

### OQ-54. The Week screen: the scoreboard was under everybody's moves. **[ANSWERED 2026-12-21 by Scott, from rounds of mockups; built the same day]**

**How it came up.** Scott, of both poker games: "once the games start happening, i want to
see the league scoreboard. and the activity ive already seen by then." On a phone the
scoreboard sat below Your Week and every team's scheme tile, and slid sideways.

**What it does.** The header, the tabs across the top, the league name and the week line
are untouched, at his request.

1. **Your Week is smaller**: name, score, one line for where you stand, then who you took
   and who was taken from you with what each is scoring. Top Scorer is gone from it.
2. **Two tabs under it, Scoreboard and Activity.** It opens on Activity from schemes
   running until the first kickoff, and on the Scoreboard the rest of the week.
3. **The scoreboard fits a phone.** Best Player, Wk Win, the strip of your own four numbers
   and the word "unofficial" came off. Under each team in the week being played: how many
   starters are playing and how many are left. A trophy marks the winner of a finished week.
4. **Tapping a team's name opens its roster**, for the week you were looking at, with a way
   back to the tab you came from.
5. **Last week stays up through Tuesday and Wednesday.** The new week used to replace it the
   moment rosters were dealt, so nobody saw the final scoreboard without clicking back.
   Scott: "once thursday schemes process, after that the scoreboard advances to the current
   week with 0s". The new week's button is there to tap meanwhile.

**Nothing in the game moved.** No deal, scheme, score or time changed and nothing new is
stored: what the screen opens on is read from the week's phase (`src/components/weekView.js`),
so a Wednesday-game week moves on when ITS schemes run. A playing count needs the live feed;
without it a started game is only "no longer left". Tests in `tests/weekView.test.js`.

### OQ-55. A playoff game, played on the NFL playoffs. **[ANSWERED 2026-12-24 to 2026-12-30 by Scott; BUILT 2026-12-30]**

**How it came up.** Scott: other fantasy sites run "an entire new season using the teams in
playoffs". This is a game of its own, separate from Full Season and Weekly, played the same
way: a deal, schemes, lineups, scoring. Nothing in the other games changes. He would like it
**this season**: the first deal would be Friday, January 15, 2027.

**The week**

1. **Rosters are dealt Friday morning and schemes run Saturday morning.** The times
   are Claude's, not yet Scott's: dealt **6am Friday**, schemes **3am Saturday**, scored **6am
   Tuesday**, in the league's own time zone.
2. **Only NFL teams with a game that round are dealt.** Byes and knocked-out teams are not.
3. **Fresh rosters every round.** Players lock at their own kickoff, as now.

**The roster: 10 players**

| | |
|---|---|
| Starters | Coach, QB, WR, RB, TE, Flex |
| Bench | QB, TE, and two more WRs / RBs |

4. **One coach each, none on the bench.** There are only as many as there are NFL teams.
5. **QB and TE come as a package**: an NFL team's top healthy man and the next one, who goes
   on the bench. His points count only if the manager starts him before kickoff. If only one
   is healthy, the hurt one fills the bench spot, marked OUT.
6. **No packages when there are enough to go round**: at least twice as many NFL teams
   playing as fantasy teams means two separate QBs and TEs each. Checked every round, not
   once - 6 teams get separate QBs in the wild card round (12 NFL teams) and packages in the
   divisional (8).

**The deal of WRs and RBs**

7. **WR1 to WR3 and RB1 to RB2 only.** No WR4s, no RB3s. When somebody is hurt the next
   healthy man moves up and counts as that number, which is the only way a WR4 or RB3 is
   ever dealt.
8. **Every team gets one WR1 and one RB1.**
9. **Every 1 and 2 is dealt before any 3.** In a full league each team therefore holds
   exactly RB1, RB2, WR1, WR2, WR3, and the luck is in whose.
10. **If the flex is a WR the first bench spot is an RB, and the other way round.**
11. **Nobody is dealt two WRs or RBs from the same NFL team.** A QB with his own receiver is
    fine, and a steal may still make a pair. It cannot fully hold with 4 or fewer NFL teams
    left (five players, four teams), so there they are split as evenly as they can be.

**Schemes: a Block AND a Steal for every team, every round. No Redraw**

A full league uses up every WR and RB there is (60 for 60 spots), so there is nobody to
redraw. That is also why the bench has two spots and not one: one spot only ever helped by
leaving free agents.

12. **Every steal is a straight trade.** The team that was robbed gets the player the thief
    gave up. Nobody comes from free agency.
13. **Nobody is robbed twice in a round.**
14. **A package is one player** to a Block and to a Steal: both men move together.
15. OQ-43 carries over: a player being given up cannot be stolen, and nobody moves twice.
    **Every steal happens** (Scott, 2026-12-30, after two tryouts where somebody got "nobody
    left to take": "it needs to be 0"). The first version took steals one at a time and at
    least one failed in 10% to 45% of rounds. Three things close it, in this order:
    - **The steals are planned together**, still at random and still leaning to the stars, so
      an early one never uses up the only team a later one could rob.
    - **A swap when a position runs short.** Teams left over after everybody else is matched
      all gave up the same position, so they trade those players with each other. This is the
      one time a player being given up goes to somebody other than a thief. It is not a
      robbery, so it does not count toward 13.
    - **A second choice, at another position**, for every steal in every round, not only the
      Championship. It is used when neither of the others can work: with 3 teams, both of the
      others blocking the position. Rare (0% to 3% of rounds, only when teams hold packages).
    Every combination of picks with 3 teams was tried (447,336) and none failed.

**The Championship: Block and Steal, 1 for 1. [ANSWERED 2026-12-30 by Scott: "i like the swap
1 for 1".]** With two teams left the ordinary steal breaks: both going for an RB means both
fail, and a lucky one could leave a team holding both RB1s. A draft from ranked lists was
offered and he turned it down: "everyone is used to getting a deal and selecting a scheme".

- The deal gives each finalist one NFL team's RB1 and the **other** team's WR1 (he likes the
  split). Both then hold the same seven spots: QB, TE, RB1, RB2, WR1, WR2, WR3.
- **A steal trades the same spot for the same spot**, so nobody can end up with both RB1s. He
  may still collect one NFL team's stars by stealing for them.
- Each names **one Block, a first-choice steal and a second**, three different spots. A Block
  can only stop one of the two, so a steal never fails.
- **Both landing on the same spot is one trade, not two**: each wanted the other's man.

**It has to be said in the app, more than once** (Scott): "otherwise they will be confused as to
why they are trying to steal a player and having to give up a star in return". Short and
plain, in four places: the rules shown when the league starts, the conference results, the
final's scheme picker, and the final's scheme results. The words in the tryout: "Championship
steals are 1 for 1. There are only two NFL teams left, so you trade the same spot. Want their
WR1? You give up yours." The picker also spells out each trade: who you get and who they get.

Every legal pair of choices was tried (44,100): nobody lost a blocked player and the rosters
stayed the same shape every time.

**Who goes home**

| Teams at the start | Wild card | Divisional | Conference | Championship |
|---|---|---|---|---|
| 9 to 12 | cut to 8 | cut to 4 | cut to 2 | champion |
| 5 to 8 | nobody | cut to 4 | cut to 2 | champion |

The smallest league is 5 and the largest 12.

That table is the standard format. **There are other presets and a Custom setting** (Scott,
2026-12-30), for every size from 5 to 12, chosen at creation. Custom may be anything that can
be played: **at most 8 teams left after the wild card, 3 or 4 after the divisional, and 2
after the conference** - there are only that many NFL teams to deal from, and a final needs
two. So 12 > 6 > 4 > 2 > 1 and 12 > 4 > 3 > 2 > 1 are fine, and 12 > 12 is not. A round that
sends nobody home adds to the next one.

16. **Highest fantasy scores go through.** There are no standings points.
17. **Rounds with no cut add up** into the next one that has one. In a league of 5 to 8, the
    first two rounds together decide the four.
18. **A knocked-out team is done and keeps the place it finished in.** No consolation group:
    there are not enough players.
19. **Ties: coach win, TDs, yards, best single player** - the usual order without standings
    points and week wins - **and then the higher-scoring bench**, which only this game uses.
    After rounds that add up, the tiebreakers add up too.
20. **Steals keep the 3-to-1 lean** toward an NFL team's top healthy WR and RB. Everybody
    steals and everybody blocks, so it evens out.
21. **It is called Grab Bag - Playoffs, and the last round is the Championship** (Scott,
    2026-12-30, asking "can i even use the name superbowl": "yes use championship"). No
    screen says "Super Bowl", no league logo is used, and "NFL" is never part of the game's
    name. `tests/nflPlayoffsScreens.test.js` reads every screen for it.
22. **Two details that follow the other games, not asked for by name:** a TE may still be
    moved into the FLEX (OQ-33), and stat corrections run until Thursday 3am (OQ-45) and may
    change who went through.

23. **A league may start in the Divisional round** (Scott, 2026-12-30: "you could open it to
    the second week of playoffs and once that deal goes out then it's closed up"). 5 to 8
    teams, three rounds: 8 > 4 > 2 > 1. Making one closes at the Divisional deal, not the Wild
    Card's. **Claude's addition, not asked for by name:** a Wild Card league still short of 5
    teams when that round kicks off moves itself to the Divisional round, the way a Full
    Season start moves back a week, rather than never starting.
24. **The cut line** is drawn through the scoreboard and the standings while a round is on,
    with how far each team is above or below it. Nothing shows when nobody goes home.
25. **Every round gets a write-up**, in the weekly recap's format and humor: finish, MVP, dud,
    what the schemes did, a jab at somebody. Its own lines for going through, going home and
    the final are in `src/recap/playoffLines.js`; the player jokes are the weekly recap's,
    minus any that would be untrue here. A stat correction that moves the round rewrites it.
26. **An email says how you finished** each round - through, out and in which place, champion -
    beside the roster and schemes emails. **League email starts ON in this game only**, because
    he expects those emails to go out; the commissioner can switch it off, and anybody can
    stop their own from any message. OQ-6's off-by-default stands everywhere else.
27. **Live numbers have to move during the games** ("if they don't, then this is worthless").
    They do: `docs/LIVE-STATS-PILOT.md`, "The playoffs".
28. **The Championship's pick list names both players** ("WR1 - get Ja'Marr Chase, give Mike
    Evans"), and swaps get their own card in Chat.
29. **Turned down:** knocked-out managers picking a champion ("an unnecessary thing").

**What it needs from Kyle: one `db:push`**, `20261230000000_nfl_playoffs.sql` and
`20261231000000_round_result_email.sql`. As planned: a migration, so a `db:push` before it can open: a new
`leagues.mode`; room for two schemes per team in a period (the engine holds one,
`state.schemes[teamId]`); and `nfl_week` is capped at 18 on several tables. The stats,
schedule and injury readers in `server/feed/nflverse.js` skip postseason rows on purpose.
nflverse does publish them: last season's file holds weeks 19 to 22. The pool carries one QB
and one TE per NFL team and two WRs, so it needs more depth for this game alone.
