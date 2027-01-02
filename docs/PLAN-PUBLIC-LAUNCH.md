# Plan: opening the site to everybody

Written 2027-01-02, from Scott's messages that day. **Nothing here is built.** He wants each
piece done in its own session, the way the admin console was: open a new chat, paste the
message at the end of the piece, and finish it before starting the next.

**The order (Scott, 2027-01-02). No pull request until he has played the finished game and says he
likes it.** Tick these off here as they are done.

- [ ] 1. Playoffs scoring: half PPR, -2 an interception, -2 a lost fumble (piece 2)
- [ ] 2. Scott plays the updated tryout and asks for changes, until he says it is final
- [ ] 3. The pull request; Kyle's `db:push`, live-score test and merge (piece 0)
- [ ] 4. The clock (piece 1). It can be built while Scott is still on step 2
- [ ] 5. League emails cut to one a week - only once the game is final
- [ ] 6. Terms and privacy (piece 3)
- [ ] 7. Automatic chat and name rules (piece 4)
- [ ] 8. Public leagues (piece 5), live by about January 11
- [ ] 9. A last check of everything on the live site, then advertise

Any time: Kyle reports the email limits. On hold: Google sign-in (1b).

**Until step 3 is merged, every new session must start from the branch
`claude/eager-thompson-y0jtq6`**, not `main`: the playoffs game and this plan are only there.

**Dates.** The Wild Card deal is Friday 2027-01-15, 6am Eastern; the Divisional deal is
2027-01-22. Scoring has to be live before the first playoffs deal. Pieces 1 to 4 come before
5: opening the door to strangers on the clock as it stands is the failure Scott described.

**For Kyle, outside the code:** the email plan (Resend's free plan is 100 a day for the whole
site, sign-in links included - `docs/EMAIL-SETUP.md`), Supabase's own sign-in email limit,
each `db:push`, and trying live stats on last January's games with the real key. Check the
monthly email allowance too: 100 ten-team leagues at about two emails a person a round is
about 2,000 emails in one weekend.

**Email, looked up 2027-01-02 (third-party price pages; check Resend's own).** Free: 3,000 a
month, 100 a day. Pro: $20 a month for 50,000, no daily limit, then about $0.90 per extra
1,000 if overage is switched on. A 12-team playoffs league sends up to about 100 emails from
first deal to champion, so 50,000 is roughly 500 leagues, sign-in emails aside. **Separately,
Supabase sends only 30 sign-in emails an hour by default with its own SMTP set up, for the
whole site, until somebody raises it** (Authentication -> Rate Limits). Check that one first:
paying Resend does not change it.

**One league email a week, in every game, until the limits are known (Scott, 2027-01-02).** It
goes out the morning rosters are dealt and says three things: your new roster, how you did last
week, and when schemes close. Each game keeps its own times: Grab Bag - Playoffs is dealt Friday
6am and closes Saturday 3am; Full Season and Weekly are dealt Tuesday 6am and close Thursday
3am (Wednesday 3am in a week with a Wednesday game). The scheme reminder, the scheme results and
the separate round result stop. A team knocked out of a playoffs league gets that morning's email
once more with its final place, and the last round's result still has to reach the two finalists.
A 12-team playoffs league goes from about 100 emails to about 40. Not built, and **not to be built until the
playoffs game is final** (Scott, same day).

---

## 1. The clock

**What is wrong.** `scheduledWeeklyCycle` (server/operations.js) runs once an hour and goes
through EVERY automatic league one after another, in no fixed order, inside one scheduled
function. Our notes put Netlify's limit at about 30 seconds.

Measured 2027-01-02: the playoffs database test's 6-team league, with 25ms added to every
database request to stand in for the hosted one. An estimate, not a reading of production.

| What the league needed that hour | Seconds |
|---|---|
| Nothing | 0.8 to 1.1 |
| Schemes | about 2.1 |
| A deal | about 2.5 |
| Scoring | about 3.0 |

That leaves out the emails, which are sent one at a time inside the same run (`drain`,
server/notify.js) - perhaps another 3 seconds for a full 12-team league. So:

- **about 5 to 10 leagues can be dealt in one run**, and a playoffs Friday makes them all due
  at the same minute;
- **even leagues with nothing due cost about a second each**, so past about 30 automatic
  leagues on the whole site, every game counted, a run can end before reaching the last of
  them. With no fixed order there is no promise the next hour reaches them either;
- a run cut off mid-step can leave a league half done.

The stats pull, injury and checker jobs loop over every league the same way.

**What to build.** Steps 5, 6 and 10 of `docs/PLAN-AUTOMATIC-LEAGUES.md`, in this order:

1. One cheap query that finds only the leagues with something due. An idle league costs
   nothing.
2. Longest-waiting first, several at once, and never start a league there is no time to
   finish. Run every few minutes rather than hourly.
3. Each league on its own: one that fails or is slow holds up nobody, and is retried.
4. Deal, schemes and scoring each all-or-nothing, so a run cut off leaves no league half
   done.
5. Email sent by its own job, never inside the deal. Sign-in links must never lose out to
   league email.
6. The same treatment for the other hourly jobs.
7. **Prove it at 5,000 leagues, with no ceiling built in.** Scott, 2027-01-02: a couple of
   thousand is realistic and "I need to make sure that those work". The work must spread out
   as leagues are added, so the limit is the size of the plans paid for and never the code.
   Test at 1,000, 2,500, 5,000 and then 10,000 to find what gives first, on the local stack
   with a realistic delay on every request: all due at the same 6am, runs overlapping, runs
   killed halfway. Target at 5,000: all dealt within 15 minutes, each exactly once. At about
   2.5 seconds a deal that is around 15 to 20 leagues at once, more with room to spare.
8. **The people, not only the leagues.** 5,000 ten-team leagues is 50,000 people.
   - During games every open screen asks for live scores once a minute, and the `liveStats`
     route reads the whole league from the database to answer. The stats company is asked once
     whatever the number of leagues; our own database is not. Make that answer cheap and
     shared, then test it with thousands of screens open.
   - Everybody opens the app after the 6am deal, and hundreds may make or join leagues in the
     last hours before the first one. Test both.
9. **Say what it costs.** A table for Kyle: at 100, 1,000 and 5,000 leagues, which Netlify,
   Supabase and Resend plan each needs, with prices checked that day. One roster email to
   50,000 people is 50,000 emails. Add a warning in the admin console when a limit is close,
   early enough to act on.

Keep the claim in `runLifecycle`, `samePeriodStill` and `wrongPhase`. No new npm package. If
it needs a Netlify background function or a paid plan, that is Kyle's: say so early.

> Read docs/PLAN-PUBLIC-LAUNCH.md and build piece 1, the clock. It has to deal, run schemes
> and score 5,000 leagues due at the same time without missing or doubling one, with no ceiling
> built in, and hold up with thousands of people watching live scores. Show me the numbers
> before and after, and what Kyle needs to pay for at each size.

## 1b. Signing in - ON HOLD

**Scott, 2027-01-02: holding off on this.** Do not build it until he asks. Until then sign-in is
the emailed link, so its limits (top of this page) matter more.

Scott, 2027-01-02: "if we hit limits and new people are clicking sign in and the link never
shows, that's a problem. A big problem." Today the emailed link is the only way in. What follows is
the recommendation, for if he comes back to it.

- **Continue with Google**, first on the sign-in screen. No email is sent at all. Somebody who
  already has an account must land on that SAME account and leagues when the address matches:
  test it against a real magic-link account before shipping, do not assume it.
- **Keep email, with a 6-digit code** beside the link in the same message. The code is typed
  into the page they are already on.
- **Email has to stay.** Google refuses to sign people in inside the browsers built into apps
  such as Instagram and Facebook, which is where an ad gets tapped. There, show the email code
  first and say to open the page in Safari or Chrome for Google.
- **Sign-in email gets its own allowance**, which league email cannot touch.
- **Say when it fails.** If the email could not be sent, the screen says so and offers Google,
  rather than "check your inbox". The admin console counts sign-in emails asked for and failed.
- An invite, a public league seat and a Beat the Champ hand must all survive the trip to Google
  and back, as they do with the link.

Not chosen: passwords (forgotten ones need an email anyway, and it is one more thing to keep
safe), texts (charged per message), Apple (a paid yearly developer account; worth it later).

**For Kyle:** a Google sign-in client, switching it on in Supabase, the sign-in email wording,
and Supabase's own sign-in email limit. Google asks for a privacy page, which is piece 3.

> Read docs/PLAN-PUBLIC-LAUNCH.md and build piece 1b, signing in with Google and with an
> emailed 6-digit code. Show me the sign-in screen first, and list what Kyle has to set up.

## 2. Playoffs scoring

Scott, 2027-01-02: "What I would do for sure is add in at least a half PPR", and negative
points for interceptions and fumbles. **Confirmed the same day: half a point a catch, -2 an
interception, -2 a fumble.** Built as a fumble LOST, the usual fantasy rule; tell him so. Grab Bag - Playoffs only; Full Season,
Weekly and the parity test must not move.

Replayed on the real January 2026 playoffs, 1,000 leagues, the other teams' schemes chosen at
random:

| | Now | Half PPR, -2 | Full PPR, -2 |
|---|---|---|---|
| RB, WR, TE and FLEX starters under 1 point | 12.7% | 7.5% | 7.3% |
| Average QB | 18.2 | 15.4 | 15.4 |
| Average team | 47.9 | 50.8 | 56.8 |

The three categories default to 0 everywhere else. Catches and turnovers must not count as
yards or TDs in the tiebreakers. nflverse's weekly file has the columns (`receptions`,
`passing_interceptions`, and `rushing_`, `receiving_` and `sack_fumbles_lost`). It reaches the
feed reader, the live numbers, the stat lines (a migration), the scoring screens, the rules,
the player sheet, the write-ups and the sample league. Any playoffs league already made and
not dealt should get the new scoring too. Record it in `docs/OPEN-QUESTIONS.md`.

> Read docs/PLAN-PUBLIC-LAUNCH.md and build piece 2, the playoffs scoring: half a point per
> catch, -2 for an interception, -2 for a lost fumble. Grab Bag - Playoffs only.

## 3. Terms and privacy pages

The site has none today, and no age line. Not legal advice: a lawyer should read these before
the site takes money, runs paid contests or grows large.

- **Terms**: a free game for fun; not a gambling site; no entry fees, no prizes and no money
  moves through the site; any arrangement between players is their own business and the site
  is not responsible for it; 13 or older; chat rules, and that an account can be removed;
  scores can be corrected; provided as is.
- **Not affiliated with, endorsed by or sponsored by the NFL, its teams or the NFLPA**, on the
  Terms page and in small type at the foot of the homepage.
- **Privacy**: what is kept (email, name, league activity, page counts), why, the companies
  that handle it, and how to have an account deleted. Check each claim against the code.
- **A box to tick, unticked, on the first sign-in**: "I'm 13 or older and agree to the Terms
  and Privacy Policy", both linked, with the date and version stored. Never ask a birthday.
  People who already have accounts see it once.
- Links in the homepage footer and the initials menu. Scott approves the wording.

> Read docs/PLAN-PUBLIC-LAUNCH.md and build piece 3, the Terms and Privacy pages and the box
> people tick when they sign up. Show me the wording before you finish.

## 4. Automatic chat and name rules

Scott: in open leagues, no slurs **and no swearing**, and it has to run without him or Kyle
reading anything. Private leagues keep OQ-49's rule (slurs refused, swearing allowed).

Today: chat checks slurs only, a report does nothing until an admin looks, and **team names,
league names, people's names and bios are not checked at all**, in any game.

- **Public chat uses the stricter list** Beat the Champ's usernames use
  (`src/champ/username.js`), tuned so ordinary football talk gets through. No links, emails,
  phone numbers or payment handles: that is where scams between strangers start.
- **Reports act by themselves.** A message reported by 2 different people disappears. Someone
  with 3 messages removed that way cannot type in public chat for the rest of the league.
  They can still play. Starting numbers; Scott may change them.
- **Names are checked everywhere**: slurs refused in every league, swearing too in a public
  one. A name refused for a public league is replaced by asking for another.
- **No word list catches everything.** The one thing that needs no watching at all is public
  chat with only the ready-made trash talk and no typing. Make that a switch the admins can
  flip for all public leagues at once, so it is there if typing goes badly.

> Read docs/PLAN-PUBLIC-LAUNCH.md and build piece 4, the automatic chat and name rules. Public
> leagues: no swearing, no slurs, and reports that act by themselves.

## 5. Public leagues

Scott's rules, 2027-01-02:

- Fixed leagues. **No custom scoring and no custom format.** Tables of 6, 8, 10 and 12.
- **No commissioner.** Nobody can remove or rename another team, change a setting or delete
  the league. It runs itself.
- Somebody clicks join, makes their account, and is in.
- Private leagues keep every choice they have now.

| Table | Wild Card | Divisional | Conference | Championship |
|---|---|---|---|---|
| 12 | to 8 | to 4 | to 2 | champion |
| 10 | to 8 | to 4 | to 2 | champion |
| 8 | nobody out | to 4 | to 2 | champion |
| 6 | nobody out | to 4 | to 2 | champion |

**How it would work.** A Join a Public League button on the homepage shows the open table of
each size and its seats left. Joining takes a seat; when a table fills, a new one of that size
opens by itself. Nobody creates one.

**Still Scott's to decide** (suggestions first):

- **Tables that do not fill by the deal**: short tables are combined; then any with 5 or more
  plays with who it has; the rest move to the Divisional round.
- **How many sizes to open at once**: start with 10 alone and add the rest once it fills
  quickly. Four sizes split early players across four half-empty tables.
- **Leaving**: allowed until the deal, which frees the seat. After it, a team nobody is
  running plays the lineup it was dealt.
- **Tables per person**: one of each size.
- **Afterwards**: a public league closes and is not renewed.

**For the build.** A public league has no `role = 'commissioner'` member, and much of the code
assumes there is one: create, invite, hand-over, delete, renewal, the removal job, chat delete
and the league emails all need checking. `leagues.visibility = 'public'` already exists and
means "anybody may read it", which is a different thing; do not reuse it. Two people taking
the last seat at once must not both get it. The admin console needs public leagues counted and
filtered, never a list to work through. Playoffs first; Weekly and Full Season later.

> Read docs/PLAN-PUBLIC-LAUNCH.md and build piece 5, public leagues, for Grab Bag - Playoffs.
> Ask me the open questions in it first, and show me mockups before you build.
