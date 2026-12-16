# Week to Week - the look, round 2 (hand-off)

## BUILT - 2026-12-16, later the same day

Scott answered every open question below in a second chat, from new boards at the bottom
of the canvas (`CrestBanner`, `GameColors`, `DubsTag`, `HomeFinal`, `HomeCalm`):

- **Logo: Crest "A1"** - the DUBS band is cut to the shield's curve instead of a straight
  bar whose corners poked out past the outline. `CrestLogo` in `src/components/games.jsx`.
- **No DUBS tag in the header** - "let the logo carry the DUBS for now".
- **Game colours, set D**: Full Season tangerine `#ff7a1a`, Weekly blue `#6b95ff`, Last
  Digit scarlet `#e8283c` - on badges and eyebrow lines only.
- **The "calmer" homepage**: every PLAY button is turf green, whatever the game. Asked
  whether game-coloured buttons were "too colorful", he chose one job per colour: green
  means tap this, the game's colour means which game.
- **Black & Green is the in-game default** for both Grab Bag games too, not only the
  homepage: un-parked from `PARKED_COLOR_SCHEMES`, its green brightened to `#3ee07a`.
  Anyone who already picked keeps their pick. Last Digit's in-game look is unchanged.
- **Grab Bag** is the name again.

Not built, as before: the "Pick my scheme" banner. The rest of this file is the hand-off
as it was written, kept for the reasoning.

Written 2026-12-16 at the end of a long design session with Scott, so a NEW chat can build
this without re-deriving it. Everything here is decided unless it is listed under "Still to
ask Scott". Work on branch `scott/week-to-week` (pushed, no pull request yet - it also
carries the site rename, `7fe0f48`).

Mockups: the design canvas "Week to Week homepage mockups",
<https://claude.ai/artifact/2Q4929ouTScnQMGFTozLGG>. The boards that matter now are at the
very bottom, under "Change of plans - the Crest in black and turf green":
`CrestRound` (logos A-D) and `HomeCrest` (the homepage, Crest A).

---

## What is already built on the branch (commit `c6b2ec2`)

Built earlier the same day, before Scott changed his mind on the logo and colours. All
tests passed (1342, none skipped) and it was checked in the running app.

| Piece | Where | Keep? |
|---|---|---|
| Captain's Shield logo, drawn from the scheme's CSS variables so it follows each player's colours | `ShieldLogo` / `TitleBall` in `src/components/games.jsx` | **Replace** with Crest A (below) - same approach |
| Classic Dark as the default colour scheme for Full Season and Weekly | `DEFAULT_COLOR_SCHEME` in `src/components/colorSchemes.jsx`, `tests/colorSchemes.test.js` | **Ask** - see "Still to ask" |
| Homepage always wears Classic Dark | `src/App.jsx`, the landing `pp-root` gets `sn-theme sn-c-classic-dark` | **Replace** with black and turf green |
| Homepage header: logo, WEEK TO WEEK, a small DUBS tag, initials on the right; "Your Leagues" renamed "My Leagues"; phone sizes | `src/components/LandingScreen.jsx`, `.pp-home-header` etc. in `src/styles/global.css` | Keep |
| Score and place on each My Leagues row | `myLeagueScores` route (`server/operations.js`, `server/homeScores.js`, `netlify/functions/api.mjs`, `src/storage/supabase.js`), `scoreStats` in `LandingScreen.jsx`, `tests/homeScores.test.js`, one test in `tests/server.test.js` | Keep |

Score and place, as Scott asked: **Full Season** - this week's score and overall standings
place; **Weekly** - this week's score and the place it puts you this week; **Last Digit** -
points and place. Every number comes from the engine call the league's own screen makes
(Scoreboard, Standings, Last Digit board), read only.

---

## Decided 2026-12-16

### 1. The logo is Crest A

A shield with a turf-green OUTLINE, one big W in the middle, and a turf-green banner across
the bottom reading DUBS. Board `CrestRound`, card A; first drawn as logo 3 on board
`Logos` ("The Crest").

Its colours on the homepage (black and turf green):

| Part | Colour |
|---|---|
| Shield fill | `#111316` (mockup 3-A used `#1a1e24`) |
| Outline and banner | turf green `#3ee07a` |
| W | `#f3f3f1` |
| DUBS on the banner | the shield's dark |

SVG, from the mockup (`LogoV.dc.html`, logo "3"), viewBox `0 0 42 48`:

```
shield  M21 2l17 6v14c0 12-8 20-17 24C12 42 4 34 4 22V8z   fill=shield, stroke=green, width 2.4
W       M10 14l4 13 7-10 7 10 4-13                         stroke=W colour, width 3.2, round joins/caps
banner  rect x7 y31 w28 h9 rx2                             fill=green
DUBS    text x21 y38, middle, weight 800, size 8           fill=shield colour
```

**Scott was told it is close to ESPN's fantasy icon and chose it anyway.** ESPN's App Store
icon is a bright yellow-green shield OUTLINE with one big letter inside, on royal blue.
He saw the alternatives (B solid, C W2W, D two-tone) side by side with that warning and
picked A. Do not re-argue it; it is his call. (Also mentioned: black and green together is
DraftKings' palette.)

**Inside a league the logo follows the player's colours** - Scott chose that for the
shield earlier the same day ("follow the colors"), and nothing he said since changes it.
Draw the Crest the way `ShieldLogo` is drawn now: from `--surface` (fill), `--gold`
(outline and banner) and `--text` (the W), so every scheme gets its own Crest with no CSS
of its own. Last Digit keeps its goalpost.

The banner already says DUBS. The header's small DUBS tag may now be redundant - show
Scott both before deciding (it was his ask: "subtle. but there").

### 2. The homepage is black and turf green

Mockup board `HomeCrest`. Colours used there:

| | |
|---|---|
| page | `#0a0b0d` |
| header bar | `#050607` |
| cards | `#111316` |
| banner card | `#13241a` |
| lines | `#303234` |
| text / dim text | `#f3f3f1` / `#9fa3a7` |
| accent (buttons, links, outline) | `#3ee07a`, with `#0a0c0e` text on it |

The parked in-game scheme "Black & Green" (`.sn-c-black-green`, `PARKED_COLOR_SCHEMES`)
is close: `#0a0b0d` / `#111316` / `#2fbf71`. The homepage could wear that class with its
green nudged to `#3ee07a`, or get a block of its own - but see "Still to ask" before
touching the parked scheme.

### 3. Each game gets its own colour - new shades, a better red for Last Digit

Scott: "lets make the league modes a different shades of color now. maybe a better red for
last digit. a different color for weekly and season."

Today (`src/styles/global.css` around line 1309, `accent` in `GAMES`,
`src/components/games.jsx`):

| Game | Class | Colour now | Note |
|---|---|---|---|
| Full Season | `.pp-accent-gold` | `var(--gold)` | **Follows the theme** - on a Classic Dark homepage it came out WHITE. Give it a fixed colour. |
| Weekly | `.pp-accent-teal` | `#3fb4a8` | |
| Last Digit | `.pp-accent-red` | `#c8362f` | Scott wants a better red |

These colour each game's card on the homepage and the badge on each of your league rows.
They must sit well on black and turf green and must not clash with the turf green accent
(so not green for either poker game). **Mock 3-4 sets first** (one board: the three game
cards and three league rows on the new homepage, each set side by side) and let Scott
pick. Keep them generic - no set should read as an NFL team's colours (his standing rule
for colour schemes).

### 4. The poker games are called Grab Bag again

"Fresh Twelve" is dropped. `GAME_FAMILY` in `src/components/homeStatus.js` goes back to
`"Grab Bag"`, so players see "Grab Bag - Full Season" and "Grab Bag - Weekly". Update
`tests/homepage.test.js`, and CLAUDE.md's "What this is" paragraph, which currently says
Fresh Twelve. Last Digit is unchanged.

---

## Still to ask Scott

1. **Are black and turf green only for the homepage, or also the default colours inside
   the game** (replacing Classic Dark, which is on the branch as the default now)? The
   in-game version is the parked "Black & Green" scheme, which he set aside to possibly
   sell one day - making it the default would mean releasing it. Ask; do not assume.
2. **The DUBS tag in the header** - keep it next to a Crest that already says DUBS, or drop
   it? Show both.
3. **The game colours** - from the mockup round in item 3.
4. Not discussed: the big "Pick my scheme" banner from the mockups was never built. Only
   if he brings it up.

---

## How Scott likes to work (see the memory notes too)

- Mockups first, on the canvas above (same link, new boards at the bottom), lettered
  options, then a one-screen recap, then wait for his "go" before code.
- Talk football, not code. Do the git work for him: commit, push, open the pull request
  when he asks. `gh` is not installed on this machine - push and hand him
  <https://github.com/keburke17/PigskinPoker/compare/scott/week-to-week?expand=1>.
- `npm test` must show 0 skipped (Docker running) before calling it done; check the change
  in the running app (`npm run dev`, sign in as `team1@pigskin.test`, link from
  `npm run link`).
- Nothing reaches the live site until the pull request is merged; Netlify rebuilds a
  minute or two after.
