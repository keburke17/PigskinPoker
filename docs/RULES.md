# Pigskin Poker - the rules

The complete statement of how the game is played. Written 2026-09-06, at Scott's
instruction, because until now the only full account of the rules was the code itself.

**This document describes the game. `src/engine/` implements it.** Where the two disagree,
one of them is a bug - say so rather than quietly picking a winner. Every section names the
file that enforces it, so that check is possible.

Numbers marked `[configurable]` are commissioner settings, not fixed rules; the defaults are
given. Everything else is the game.

---

## 1. The shape of it

A league of teams plays a season of weeks. **Every week, every team is dealt a brand new
random 12-player roster.** Nothing carries over - not your stars, not your sleepers, not
last week's lucky pick. All you keep from week to week is your standings points.

Between the deal and kickoff each manager plays **one scheme** - a single move to improve
the hand he was dealt, or to protect it. Then the real NFL weekend happens, the stats come
in, the week is finalized into standings, and everyone is dealt a fresh 12.

The commissioner drives the week: he deals it, resolves the schemes and finalizes it, and
**no week ever advances itself**. Two things do run on the clock inside a week - lineups
lock at real kickoff times (section 10), and a league can opt in to having its stats pulled
on a schedule (section 2) - but neither moves the week on.

---

## 2. The weekly cycle

Five phases, in order, each moved along by the commissioner - or, in a league that has
opted in, partly by the clock (see below):

| Phase | What happens |
|---|---|
| **pre-deal** | The week exists but no rosters do. The player pool can be refreshed or edited here, and only here. |
| **dealt** | Every team has 12 players. Managers submit schemes. |
| **schemes-processed** | Schemes have resolved. Rosters can be locked for the weekend. |
| **stats** | The games are played; stat lines are entered or pulled. |
| **finalized** | Scores, ranks and standings points are recorded. Rosters clear, and the next week begins at pre-deal. |

Enforced by `PHASE_RULES` in `server/operations.js`. A step out of order is refused, not
guessed at.

**Where the stat lines come from.** The commissioner can type them, or press *Pull Stats* to
fill every starter's boxes from the real NFL week. **A pull never overwrites a number he
typed** - his line stands and the feed's opinion is recorded beside it. A league can also
opt in to having that pull run on a schedule.

### The clock `[configurable]`

Two of the phase changes can run on a clock instead of on the commissioner's attention.
Both are **per league and off by default** (OQ-14, answered 2026-09-07), so a league that
changes nothing plays exactly as it always has.

| Switch | What runs, and when |
|---|---|
| **Process schemes automatically** | `dealt` -> `schemes-processed` at **3am Thursday**, league local time. Like waivers. |
| **Finalize and deal automatically** | `stats` -> `finalized`, and the next week dealt, on **Tuesday morning at 6am** local. |

**What the deadline does to a manager.** A team with no scheme on file when the schemes
are processed plays **No Action** - that has always been true, but until now the
commissioner was waiting for stragglers. On a clock the deadline is real and there is no
appeal.

**The finalize waits for the football, not for the stat boxes.** Every team with a
kickoff in the mapped NFL week must have a result before the week is scored. A postponed
game makes it wait and try again an hour later. It is deliberately *not* "every stat box
is filled", because an empty box is also what a healthy starter who did not play looks
like, and he scores 0 (section 6).

**Three things the clock never does:**

- deal the **first week of a season** - there is no finished week behind it, and week 1
  waits until the teams are in;
- deal **past week 18** - it finalizes the last week of the regular season, says so in the
  activity log, and stops. A league that reaches this has no playoff week set;
- **decide anything.** It starts the playoffs only because the league already told it
  which week to start them (section 8), and it runs that on the same code path the
  commissioner's own Finalize button takes.

**Every button still belongs to the commissioner.** He can deal, process or finalize
earlier at any point, and doing so simply means the clock finds nothing to do. Anything
the clock does is written into the activity log with its own marker, so the week always
says who moved it.

**Nobody is notified.** A manager finds out the roster is dealt, or that the deadline is
approaching, by opening the app. That is the known gap (OQ-6).

---

## 3. The roster

**12 players: 6 starters and 6 bench.**

Starters, one of each:

- **Coach**
- **QB**
- **WR**
- **RB**
- **TE**
- **FLEX** - dealt a WR or an RB, never a TE. **After the deal a manager may start a WR,
  an RB or a TE there** (OQ-33, Scott 2026-10-26), so a team can play both its tight ends.

Bench: one more Coach, QB, WR, RB and TE, plus one more flex player (again dealt as a WR or
an RB). The bench is not slotted - it is simply six players, each shown at his real position.

**Every team is capped at 2 TEs**, the same cap as QB and Coach. Before OQ-33 that followed
from the FLEX refusing tight ends; it now follows from the deal, which hands out exactly
two, and from every scheme swapping a TE for a TE.

**Only starters score.** A bench player can put up 200 yards and it is worth nothing.

Defined in `src/engine/constants.js`; dealt by `src/engine/deal.js`.

---

## 4. The deal

Rosters are dealt at random from the league's player pool, and **only Active players are
dealt** - anyone marked OUT, IR or BYE is skipped.

**A player whose NFL team has no game that week is not dealt either** (Scott's ruling,
2026-09-08). He cannot be dealt, stolen or redrawn into a roster, and he returns
automatically the week his team plays again - nothing is written down and nothing has to be
undone, because the question is asked of the schedule every time it is asked.

Two things follow, and both are deliberate:

- **The dealable pool is smaller in bye weeks** - about a sixth smaller at the peak, and
  thinnest at Coach and QB where each NFL team contributes exactly one, so 32 becomes 26.
  Every team still gets a full hand of 12.
- **If the schedule cannot be read, everybody is dealt**, exactly as before the rule
  existed. A week whose kickoff times are unknown looks identical to a week in which all
  32 teams are on a bye, and a deal that refused forty players because a file was slow
  would be far worse than the problem. Same principle as the lineup lock: never act on a
  guess.

**A player wearing an OUT or DOUBT tag when rosters are dealt is not dealt either**
(Scott's ruling, 2026-12-20, OQ-53). Each player wears one tag - his latest, from
whichever source spoke most recently: the NFL's official injury report or the injury news.
It is carried forward until something newer replaces it, so on a Tuesday a player still
wears last week's official tag unless the news has since said otherwise. QUES or no tag is
dealt; coaches never wear one. Steals and redraws follow the same rule. A player who was
merely inactive for last week's game is not held out for that alone. If holding the
injured out would leave too few at a position to deal at all, they go back in at that
position for that deal. A player hurt Sunday or Monday night with no news by Tuesday
morning is dealt.

**The deal goes on what is known when it runs**, and the Rules tab says so in those words
(Scott, 2026-12-20): a player Questionable at the deal and ruled out later stays on the
roster he was dealt to, and a player left out who is cleared later stays out for the week.
Steals and redraws read the tags as they stand when schemes are processed.

**Each NFL team's top healthy RB and WR is three times as likely to be dealt** as anyone
else at his position (Scott's ruling, 2026-10-26, OQ-32; twice until 2026-11-12, OQ-38). "Top healthy" is the best depth-chart rank
among the players who can be dealt that week, so when a team's RB1 is out his RB2 gets the
odds. QB, TE and Coach stay even - the pool holds one of each per NFL team, so each is
already the top man. A player the commissioner added by hand has no depth-chart rank and
takes the normal odds. Since 2026-11-05 (OQ-36) steals and redraws lean the same way - see
Schemes.

If the pool cannot fill every team - too few Coaches, say - the deal is refused with a
message saying so, rather than dealing partial rosters. That message names the byes when
byes are the reason, because "not enough available QBs (26)" in front of a pool screen
showing 32 active quarterbacks reads as a bug.

The deal is per-league. Two leagues dealing the same week get different rosters.

Implemented in `src/engine/deal.js`.

---

## 5. Play schemes

Each week every manager picks exactly one of four actions. **Schemes are private** - other
managers see the resulting rosters, never the moves.

- **Block** - protect one of your own players, starter or bench, from being stolen this week.
- **Steal** - drop a player at a position of your choosing, and take a random *unprotected*
  player at that same position from another team's roster - starters and bench alike.
- **Redraw** - drop a player at a position of your choosing, and get a random free agent at
  that exact position.
- **No Action.**

Rules that apply throughout:

- **The Coach can never be selected for a scheme** - not stolen, not redrawn, not blocked.
- **Replacements always match the position dropped.** Never flexible.
- **The bench can be stolen** (Scott, 2026-11-05, OQ-36). It used to be starters only, which
  let a manager hide his best player on the bench until schemes had run. The victim's
  free-agent replacement goes into whichever spot was emptied.
- **Steals and redraws lean toward the 1s.** Each NFL team's top healthy RB and WR is twice
  as likely to be the one stolen or drawn, exactly as in the deal. QB, TE and Coach are an
  even pick.
- **Dropped players return to the free-agent pool immediately**, and can be picked up within
  the same round of processing.
- **Every steal and redraw is played** (Scott, 2026-12-09, OQ-43: "Everyone gets what they
  select"). Two rules make sure of it:
  - **A player another team is dropping in its own Steal or Redraw cannot be stolen.** Before
    this, a steal could grab the very player another manager was giving up, and that
    manager's scheme was then skipped with nothing in the activity log - in a 12-team
    league, about one week in eight.
  - **A player can only be stolen from the team he was dealt to.** Once he has moved this
    week - stolen, or arrived from free agency as a redraw or as a steal's replacement - he
    stays where he landed until the next deal. **Nobody is stolen twice.**
- **A steal with no legal target is skipped**, with a note in the activity log, and the
  roster is left unchanged rather than half-executed. With the rules above it did not
  happen once in 5,000 simulated weeks, even with two teams.
- **A scheme naming a player who is not on the roster at all** (bad data only) is skipped
  with a line in the activity log saying so. It used to pass in silence.

### Resolution order, which is load-bearing

1. **All blocks resolve first**, and apply immediately.
2. **Steals and redraws then resolve together in a single randomly shuffled pass**, so a
   player freed by one manager's move can be picked up by another's in the same pass.

The shuffle means **there is no advantage to submitting early or late**.

Implemented in `src/engine/schemes.js`.

---

## 6. Scoring

Only three things score: **passing, rushing and receiving.** Return yards, two-point
conversions and fumble-recovery touchdowns are worth nothing. A starter who does not play
scores zero, the same as one who plays and does nothing.

**Yards count by type, each at its own rate** `[configurable]`:

| | Default |
|---|---|
| Passing yards per point | 25 |
| Rushing yards per point | 10 |
| Receiving yards per point | 10 |

**Each type converts on its own, and every yard counts.** A yard is worth the fraction of
a point it earns, and a player's total is rounded to **one decimal place**. So 55 rushing
yards is 5.5 and 58 is 5.8 - the two no longer read the same.

Yards at different rates still cannot be added before dividing, but nothing is thrown away
any more: 15 rushing plus 15 receiving is 1.5 + 1.5 = **3**.

**Touchdowns** `[configurable]`: passing 4, rushing 6, receiving 6.

**The Coach** scores on his real team's result `[configurable]`: 2 for a Win, 1 for a Tie,
0 for a Loss.

> **The Coach card is the team.** The result is read off the NFL schedule and matched by
> the team the card belongs to; the coach's NAME has never entered the arithmetic. That is
> why a wrong name is annoying and not dangerous - it cannot move a point, in this week or
> in one already played. The name is on the card because "Baltimore Ravens" twice would be
> duller. Scott, 2026-09-07, in issue #40.

> **Why yards split three ways.** Until 2026-08-28 all yards counted at one rate, which made
> a quarterback worth several times any other slot - a 300-yard, 3-TD passing day scored 45
> against a good receiver's 17. The same day now scores 24 against 18. This was the first
> deliberate rules change since the game left the Artifact (OQ-4c).

> **Why decimals.** Until 2026-09-07 each category was rounded DOWN on its own, which threw
> the same yards away twice: 5 rushing and 5 receiving floored to zero and zero, so a player
> who gained ten yards scored nothing. Scott: "that way the team gets credit for the yard
> rather than a player having to reach another 9 yards to make it a full 2 points." Ties are
> rarer as a result - the six tiebreakers are needed less often, but none of them changed.
> **Weeks finalized before the change keep the whole numbers everyone saw** (OQ-15).

Implemented in `src/engine/scoring.js`.

---

## 7. Standings and tiebreakers

Each week teams are **ranked by that week's raw score**, and earn **standings points by
finish**. What each place is worth is **the commissioner's choice, made when the league is
created** (**OQ-51**, Scott 2026-12-20):

| | |
|---|---|
| **Standard** | A reverse ladder: in a league of N teams the winner of the week takes N, and every place below takes one fewer, down to 1 for last. Six teams pay `6, 5, 4, 3, 2, 1`; twelve pay `12, 11 ... 1`. The default, and what every league made before 2026-12-20 plays. |
| **By 2s** | Standard, doubled all the way down: six teams pay `12, 10, 8, 6, 4, 2`. The gaps between places stay even. |
| **Top 3 Bonus** | Standard, plus a few extra points for the top three - +3, +2, +1: six teams pay `9, 7, 5, 3, 2, 1`. |
| **Custom** | The commissioner's own numbers, one per place up to the league's team limit, 1st first. Whole numbers, 0 or more; no place worth more than the place above it; 1st worth something. A league that fills fewer places plays its top places' numbers. |

The presets follow however many teams are in the league at the first deal. A preset that
paid the winner double ("Winner's Bonus") was offered for a few hours and taken out the
same day: "a team goes back to back that should all but guarantee they make the playoffs".

**The ladder is fixed once the first week is dealt.** The commissioner may change it until then, on
the Commish tab; after it, a week already paid one way and the next week paid another would
be unfair ("teams may have received only a 10 point total for finishing in first in week 1
when a team could potentially win with 20 points"). A renewed league opens it again until
its new season's first deal. A site admin can still change it from the admin console's
Tools tab, to fix a league; weeks already scored keep what they were paid.

History: a commissioner could type any ladder until 2026-09-08, when it was fixed at
Standard for everyone (**OQ-13**). OQ-51 brought the choice back, at creation only. A
custom ladder lives in `seasons.standings_points_override` (the artifact's own field); which
ladder a league plays is `seasons.standings_ladder`. Weekly leagues keep a tally of weeks won
and Last Digit scores digits, so neither has standings points to choose.

**The season standings are the sum of weekly standings points, not raw scores.** A team that
wins three weeks narrowly beats a team that wins one week enormously.

Teams that finish level share the higher rank and the next rank is skipped - so two teams
tied for 2nd are both 2nd, and the next team is 4th.

### The six tiebreakers, in order

1. Standings Points
2. Week Wins
3. Coach Wins
4. Total TDs
5. Total Yards
6. **Best single-player score in a week**

Two teams level on **all six** genuinely share a rank.

The sixth tracks the best single-week performance by any one player on your roster, and
records his name, position, points and the week - it updates whenever a later week beats it.
**The Coach counts** for this: he is part of your roster, so if he is somehow your highest
scorer in a week, that is your best player (OQ-D).

**Weekly ties use the same six tiebreakers as the season standings** (OQ-C), applied as
*season-to-date* totals as they stood before this week was added. So a weekly tie goes to
whoever is already ahead in the season.

> **The sixth tiebreaker did not work until 2026-09-06.** The comparator checked only the
> first five, so teams level through Total Yards were ranked by whichever joined the league
> first - and, worse, two teams identical on all six could be handed *different* ranks and
> different standings points. Both are fixed; see OQ-A in `docs/OPEN-QUESTIONS.md`. It is
> rare enough that it never once fired in two full simulated seasons.

Implemented in `src/engine/standings.js`.

### Stat corrections (OQ-45, 2026-12-13)

The NFL corrects stats for a few days after the games. A regular-season week is scored
Tuesday 6am, and **a correction counts if it arrives before Thursday 3am**: the week is
re-scored on the same settings, so scores, places, standings points, the week win and the
season totals can all move. After Thursday 3am the week is final for good.

- Every corrected player is listed under League -> Stat Corrections and each corrected
  starter gets an Activity line saying what it did to the week.
- Bench players and free agents are corrected too; they change nobody's score.
- A line the commissioner typed is never overwritten.
- No week is called Final before its Thursday 3am, and nothing on the Week screen or the
  standings marks a week as open to corrections.
- Playoff rounds are corrected the same way since 2026-12-14 (OQ-46), and a correction to
  a playoff round - or to the last regular week - can move a team between the bracket and
  the consolation group. Nobody is re-dealt. See section 8.

Implemented in `src/engine/corrections.js` and `server/statCorrections.js`.

---

## 8. Playoffs

The commissioner sets three things when the league is created, and may change them until
the first week is dealt - then **all three are fixed for the season** (OQ-51, Scott 2026-12-20: a
change mid-season could put a team in or out of the playoffs, "right before playoffs
too"):

| | |
|---|---|
| **Playoffs start in NFL week** | The week of the *NFL* season the bracket takes over. A league that joined in NFL week 3 calls that its week 3, so this is the football calendar, not the league's own count. |
| **Teams making the playoffs** | The top N by season standings. |
| **How teams advance** | Teams left after each round, ending at 1. Eight playing down to a winner is 8, 4, 2, 1. |

**The playoff window (OQ-51, Scott 2026-12-20): the playoffs start in NFL Week 14 to 18, and
are over by the end of Week 18.** The create screen offers the formats that fit the start
week and the bracket size, each spelled out week by week - 8 teams from Week 18 can only go
8 -> 1; from Week 17, 8 -> 4 -> 1 (Week 17: 8 play, Week 18: 4 play, then a champion). Every
format offered sends home at least a quarter of the field each round. A commissioner picks
from the list only (Scott, 2026-12-20: "just preset"). A site admin, from Tools, may type any
format and is not held to the window.
`src/engine/playoffFormats.js`.

**The playoffs start themselves.** When the last regular week is finalized and the next NFL
week is the nominated one, the bracket is seeded from the standings and the season moves to
Round 1. There is no Start Playoffs button, and nothing to press on the day.

- **Every team is dealt every playoff week** (OQ-46, Scott 2026-11-26 and 2026-12-14). Until
  2026-12-14 only the bracket was dealt and everyone else's season simply ended.
- **A ladder of 8, 4, 2, 1 is three weeks of football**, not four - nobody plays a round to
  stay champion. The Playoffs panel shows which weeks a bracket would occupy and warns if it
  runs past week 18.
- **If no week is set, the playoffs never start.** The league keeps playing regular weeks
  until the schedule runs out. The create screen asks for it for that reason. A league that
  somehow started its season without one may still have its week set by the commissioner,
  once - but not who gets in or how they advance.
- **The settings are fixed from Week 1's deal.** Before OQ-51 only the start week was; the
  number of teams and how they advance could change until the bracket went live. A site admin
  can still change any of them from Tools.
- **Once the playoffs start, regular-season standings freeze.**
- Playoff rounds run the identical cycle: deal, schemes, stats, finalize. You are dealt a
  fresh 12 in the playoffs exactly as in the regular season.
- **Standings points get you in and do nothing after that.** Each round, the bracket teams
  with the highest **fantasy scores** move on (8, 4, 2, champion). Every round stands alone.
  A dead-level score goes to the team that finished higher in the regular season. No
  standings points are paid in a playoff round.
- **The consolation group** is every team outside the bracket: the teams that missed the
  cut, and each team knocked out, from the next round on. They play every week for final
  place, on their fantasy points added up through the last playoff week.
- **One-way steals.** A bracket team can steal from anyone; a consolation team only from
  another consolation team. Blocks and redraws are the same for everyone.
- **Final standings come in groups by how far a team got**, and a group never passes the
  one above it: the final round by its own scores (1st, 2nd), then out in the last-but-one
  round, and so on, then the teams that missed the cut. Inside a group, the consolation
  total; ties go to the score in the week the team went out, then the regular-season finish.
- **Every round settles at Thursday 3am.** A stat correction before then can change who
  moved on, or the champion: teams switch groups, and nobody is re-dealt.
- Playoff periods are called **Round N**; the regular season uses **Week N**.
- **On screen:** a banner under the league name from the first playoff week until the next
  season; a one-time pop-up when the playoffs start; League opens on Playoffs (and, once
  the champion is crowned, Final Standings with a write-up for every team); the Week tab
  shows the champion and your own season. The word "seed" is never used on screen.

> **Why it is a week and not a button.** The button could not survive the weekly cycle
> running on a clock. A league whose last regular week is 15 has its week 16 rosters dealt
> to *every* team at 6am on the Tuesday; by the time a commissioner is awake to press
> anything, teams with no business in the playoffs are holding lineups. Scott found this the
> day after the clock shipped (OQ-16).

Implemented in `src/engine/playoffs.js`, `src/engine/standings.js` (`rankPlayoffRound`,
`settlePlayoffGroups`) and `src/engine/playoffStandings.js`; the write-ups in
`src/recap/season.js`; the screens in `src/components/playoffs.jsx`.

---

## 9. The player pool

**Each league has its own pool**, copied from a shared template when the league is created.
A commissioner marking someone OUT is a statement about *his* league and never reaches
anyone else's.

### Where the players come from

The pool is built from **the live NFL depth charts** - each NFL team's current 1 QB, 2 RB,
2 WR and 1 TE, plus its head coach, and it is refreshed **only in pre-deal**, when there are
no rosters to disturb.

**Dealing the week refreshes the pool first**, so every deal comes off live rosters. If the
feed cannot be reached the deal still goes ahead on the pool as it stands, and says so. The
commissioner also has a standalone refresh button, for looking at the pool and correcting it
before he deals. Either way the activity log records what the refresh changed.

A refresh may:

- add players who have become starters;
- retire players who are no longer on a roster - **marked OUT, never deleted**, because a
  deleted player would break the rosters, stat lines and results that already reference him;
- update injury status from the weekly roster file - **RES becomes IR**, and anything else
  off the active roster becomes OUT.

**An injured starter is skipped and the next healthy man takes the slot**, so every NFL team
still contributes a full 1 QB / 2 RB / 2 WR / 1 TE. The injured player is still added to the
pool carrying IR - a pool that simply omitted him could not explain where he went.

### What a refresh may never do

- **It never touches a Coach.** The only free source for head coaches is not maintained to
  the standard of the depth charts - it had John Harbaugh coaching the Giants - so no feed
  writes one (OQ-4d). Since 2026-09-07 the 32 names are ONE list kept by the game's admins
  on the /admin screen, not 32 lists kept league by league (OQ-4e, issue #40): correcting a
  coach there corrects him in every league at once, which is safe precisely because the
  card scores its team rather than its name.
- **It never overwrites a decision a person made.** A player the commissioner added himself,
  or a status he set himself, is left alone - the feed records what it thinks separately and
  reports the disagreement rather than acting on it.

### Player statuses

`Active`, `OUT`, `IR`, `BYE`. **Only Active players are dealt**, and since 2026-09-08 an
Active player whose NFL team has no game that week is not dealt either (section 4).

**The BYE status and a bye week are two different things**, which is worth knowing because
they sound identical. The status is a commissioner's manual override, set by hand on the
Player Pool screen and left alone by every refresh. Being on a bye is derived from the
schedule, changes by itself every week, and is never written to anybody's status row. The
Free Agents screen's BYE tab shows both.

A player dealt to a team **stays there for the week**, whatever happens in real life. If his
coach is fired on Tuesday or he lands on IR on Wednesday, he finishes your week; the change
shows up at the next deal.

Implemented in `server/pool.js` and `src/engine/pool.js`.

---

## 10. Lineup lock and injury swaps

After schemes are processed the commissioner can **lock rosters** for the weekend, which
closes scheme submission. In a league whose schemes are processed on a clock (section 2)
that happens at the same moment, without anyone pressing it.

**When lineups stop being changeable is a league option** `[configurable]`, set once by the
commissioner and then fired by the real NFL kickoff times rather than by anyone pressing a
button (OQ-11):

| Setting | The rule |
|---|---|
| **Each player at his own kickoff** (default) | A player freezes when *his* game starts. You can keep changing your lineup all day using players who have not kicked off yet - a 1pm starter is frozen at 1pm, a Sunday-night receiver can still come in at 7. |
| **Every lineup at the week's first kickoff** | The whole lineup freezes at the earliest game of the week. What you have in then is what plays, and injuries announced afterwards are your bad luck. |

The default is what the rules have always described and what every existing league is
already playing, so choosing it changes nothing - it only means the clock enforces it
instead of the commissioner.

Either way:

- **The commissioner can lock any individual player by hand at any time** - a late scratch,
  say - and that lock always holds, outranking the schedule.
- Managers can **freely move any non-locked player** between the starting lineup and the
  bench.
- **Two starters can trade places when each fits the other's slot** (OQ-34, Scott
  2026-10-30) - a WR in the FLEX with the WR, an RB with the RB, a TE with the TE. Only ever
  two players of the same position, so the same six start and nobody's score moves.
- **The starting TE can move into a FLEX held by a WR or RB in one go:** the bench TE comes
  in at TE and the FLEX player goes to the bench. Any other move a starter cannot make
  directly still goes through the bench.
- A team whose kickoff time is not known - a bye, or a week whose schedule was never read -
  **never locks on the clock**, and only the commissioner's own locks apply.

Kickoff times are read when the week is dealt, from the same NFL schedule the Coach results
come from, and can be re-read on demand because flex scheduling moves Sunday games.

Stats are filed against the **slot**, not the player, so the server refuses stat entry while
rosters are unlocked - which stops a late lineup change from silently moving one player's
numbers onto another (OQ-E). Nothing in normal play can trigger it.

---

## 11. Who does what

**The commissioner** advances every phase, deals the week, refreshes and edits the player
pool, enters or pulls the stats, locks rosters, sets the scoring rates, chooses when
lineups lock, decides whether the week runs on a clock, and configures the playoff bracket.
He chooses the standings ladder when the league is created, and it is fixed from Week 1's deal - see section 7. **Every phase change is his to make**, and in a league with the clock
switched off nothing moves the week along on its own.

**The clock**, where a league has opted in, presses two of those buttons on his behalf -
the scheme processing and the Tuesday finalize-and-deal. It presses the same buttons under
the same rules, it never gets a decision he would not have had, and he can always move
first. See section 2.

**A manager** submits one scheme a week, and manages his starting lineup.

---

## 12. What these rules do not yet cover

- **Stats disagreements.** The stats pull never overwrites a line the commissioner typed,
  but there is no view showing where his number and the feed's differ - stage 6 in
  `docs/PHASE-4-PLAN.md`.
- **Unattended pool updates.** Stats can be pulled on a schedule, but the *pool* refreshes
  only when the commissioner deals - so if a starter changes on Wednesday, the pool learns
  about it at the next deal, which is also the only moment it could safely act on it.
- **Whether the clock may open the stats window.** Under the weekly lock, lineups freeze on
  the clock but the stats phase still waits on the commissioner pressing a button, so a
  scheduled pull can sit idle. Recorded as OQ-12; it is a rules decision, not a bug.
  Largely moot in a league that processes schemes on a clock, since that locks rosters
  anyway - but still live for one that does not.
- **Telling anybody a deadline exists.** The week can now run on a clock, and nothing
  emails or notifies a manager that his roster is dealt or that schemes close in twelve
  hours. Recorded as OQ-6 and issue #57, and it is the real prerequisite for leaning on
  the clock.
- **Correcting a finalized week.** Finalizing keeps each team's totals, rank and standings
  points but not the per-slot stat lines behind them, so a wrong number cannot be found or
  fixed afterwards. A bug rather than a rule (issue #56), and the reason to check the
  numbers before a week is finalized.
- **Season archive.** Past seasons are preserved in the schema but there is no way to browse
  them. Tabled 2026-09-06.

---

## 13. Last Digit - a different game

Everything above is Pigskin Poker. **Last Digit shares none of it** - no deal, no schemes,
no stat lines, no standings ladder. Enforced by `src/engine/lastDigit.js`; decided as OQ-37.

- Every player holds **one NFL team for the whole season**, one player per team, up to 32.
- Each week a player scores **the last digit of their team's final score**: 31 scores 1,
  45 scores 5, 30 scores 0, 7 scores 7.
- **A bye, or a game never played, keeps the week before's points.** A game with no score 60
  hours after kickoff counts as never played.
- The game runs **from its start week to Week 18**. Earlier weeks are not on the board. A bye
  in the start week still copies the real NFL week before it.
- **Most points after Week 18 wins.** Level on points goes to most 9s, then 8s, and on down
  to 0s; level on everything shares the place.
- Teams are handed out **at random** or **picked by the commissioner**, chosen when the game
  is made. Joining and handing out both close at the first kickoff after the game was made,
  in the start week or later.

---

## 14. Grab Bag - Playoffs - a game of its own

OQ-55 (Scott, 2026-12-24 to 2026-12-30). Four rounds on the real playoffs: **Wild Card,
Divisional, Conference, Championship**. It shares the other Grab Bag games' scoring (section
6) and lineup lock (section 10). Everything else is here.

- **The clock:** new rosters every round, dealt Friday 6am; schemes run Saturday 3am; scored
  Tuesday 6am. Only NFL teams with a game that round are dealt.
- **Roster, 10:** Coach, QB, WR, RB, TE, FLEX start; the bench is a QB, a TE and two more WRs
  or RBs. A WR in the flex means the first bench spot is an RB, and the other way round.
- **QB and TE come with their backup** unless at least twice as many NFL teams are playing as
  fantasy teams. The pair moves together in a steal. A backup scores only if he is started.
- **WR1 to WR3 and RB1 to RB2 only**, counting healthy men. Every team gets one WR1 and one
  RB1, and every 1 and 2 is dealt before any 3. No two WRs or RBs from one NFL team, until too
  few teams are left to manage it.
- **Every team plays one Block and one Steal. No Redraw.** A steal is a trade at the same
  position: the thief gets a random player and that team gets the one he gave up. Blocks
  first, then the steals, planned together so that **every steal happens**: when a position
  runs short, teams who both gave one up swap with each other, and after that comes each
  team's **second choice**, which must be a different position. Nobody is robbed twice, nobody moves twice, a player
  being given up cannot be stolen or blocked by his own team, and coaches never move. The
  3-to-1 lean toward an NFL team's top WR and RB applies.
- **In the Championship steals are 1 for 1.** The same spot for the same spot: QB, TE, RB1,
  RB2, WR1, WR2 or WR3. A Block, a first choice and a second choice, three different spots;
  the second counts only if the first was blocked. Both teams on one spot is one trade.
- **The highest fantasy scores go through.** Miss the cut and the season is over; the team
  keeps the place it finished in. A round that sends nobody home adds its scores to the next.
- **Ties:** coach win, touchdowns, yards, best single player, then the higher bench.
- **5 to 12 teams.** Presets for every size, or custom: at most 8 left after Wild Card, 3 or 4
  after Divisional, 2 after Conference. If fewer teams join than planned, it is cut to fit.
- **A league may start in the Divisional round** with 5 to 8 teams, and plays three rounds. A
  Wild Card league with fewer than 5 teams when that round kicks off moves to it by itself.

---

## Where the rules came from

Pigskin Poker was designed and built by Scott as a single-file Claude Artifact, preserved
untouched in `LegacyProject/`. This repository is that game ported to a real website, and
the game itself is deliberately unchanged except where he has said otherwise.

**Exactly two rules have changed since the Artifact**, both at his instruction, and both
recorded in `tests/parity.test.js`:

| Date | Change | Question |
|---|---|---|
| 2026-08-28 | Yards and touchdowns split into passing / rushing / receiving, each at its own rate | OQ-4c |
| 2026-09-06 | The sixth tiebreaker (best single-player score) actually applies | OQ-A |

Everything else in `docs/OPEN-QUESTIONS.md` was answered by confirming what the code already
did. If you are about to change a rule, read that file first, along with "the rule that
matters most" in `CLAUDE.md`.
