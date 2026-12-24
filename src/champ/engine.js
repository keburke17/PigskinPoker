/* BEAT THE CHAMP (Scott, 2026-12-22) - the quick card game on the homepage, its rules.
 *
 * You and the Champ each get eight real player-games, 1999 to 2025, points hidden. Steal
 * one of theirs, redraw one of yours, block one so the Champ cannot steal him,
 * set five starters, and outscore the Champ. A tie goes to the Champ.
 *
 * Pure, like src/engine/: state in, new state or `{ error }` out, randomness injected.
 * No React and no storage - so when the daily leaderboard is built the SERVER can deal
 * and score with this same file, and there is no second copy of the rules to drift.
 * It shares nothing with the league game: no scoring settings, no leagues, no players
 * table.
 *
 * games.js is 6,439 real regular-season games from nflverse. Every row was checked
 * against the source, and the 119 hand-written stories against the play-by-play.
 */

export const POSITIONS = ["QB", "RB", "WR", "TE"];
export const SLOTS = [...POSITIONS, "FLEX"];
export const STARTERS = SLOTS.length;
export const STEP = { STEAL: 0, REDRAW: 1, BLOCK: 2, LINEUP: 3, DONE: 4 };

/* THE DIFFICULTY DIALS. Tuned by playing tens of thousands of deals: picking at random
 * wins about 1 in 64, knowing the players about 1 in 12. Every hand can be won, and always
 * WITH a redraw: there is no skipping it. */
/* After the right steal, redrawing your lowest player leaves a hand the right block and
 * lineup win for at least this share of the cards he could become. Bigger is easier. */
const GOOD_DRAWS = 0.25;
const DRAWS_TRIED = 12;
/* After the best steal, the redraw looks at up to this many cards for one that leaves the
 * hand winnable - so a redraw is never what loses it (Scott, 2026-12-24). */
const REDRAW_TRIES = 40;
/* What the Champ's best five are worth when dealt. */
const CHAMP_WORTH = [108, 138];
/* The most of all the ways to play a hand - every steal and every block, before the
 * redraw - that may win it. This is the dial that matters most. Bigger is easier. */
const WAYS_TO_WIN = 0.03;
/* A deal that falls to simply trusting big names on high-scoring teams is thrown back
 * this often. 0 turns it off. */
const TRAPS = 1;
/* A deal whose best steal is also the one the names point to is thrown back this often,
 * so knowing the players helps without being enough. Higher is harder. */
const OBVIOUS = 0.7;
/* The share of deals kept, by the position of the player who should be blocked - so
 * "always block your QB" is not a way to win. Lower comes up less. */
const BALANCE = { QB: 0.15, RB: 0.6, WR: 1, TE: 1 };
/* Who the Champ steals. NOSE: 0 takes anybody alike, higher goes for big games more.
 * EVEN: how far a card is judged against a normal game at his position, so QBs, who
 * score the most, are not always the pick. 0 is points alone, 1 is all the way. */
const NOSE = 2;
const EVEN = 0.8;
const TYPICAL = { QB: 20.7, RB: 15.6, WR: 12, TE: 8.8 };
/* A game with a story is this many times likelier to be the one dealt for its player. */
const STORY_WEIGHT = 3;
/* The players of the last few deals sit out the next one. */
const RECENT_DEALS = 3;
/* A game this big, for its position, is a "Monster game". */
const MONSTER = { QB: 38, RB: 38, WR: 34, TE: 27 };

const TEAM = {
  ARI: "Cardinals", ATL: "Falcons", BAL: "Ravens", BUF: "Bills", CAR: "Panthers", CHI: "Bears",
  CIN: "Bengals", CLE: "Browns", DAL: "Cowboys", DEN: "Broncos", DET: "Lions", GB: "Packers",
  HOU: "Texans", IND: "Colts", JAX: "Jaguars", KC: "Chiefs", LA: "Rams", LAC: "Chargers",
  LV: "Raiders", MIA: "Dolphins", MIN: "Vikings", NE: "Patriots", NO: "Saints", NYG: "Giants",
  NYJ: "Jets", PHI: "Eagles", PIT: "Steelers", SEA: "Seahawks", SF: "49ers", TB: "Buccaneers",
  TEN: "Titans", WAS: "Washington",
};
export const teamName = (code) => TEAM[code] ?? code;

/** games.js as cards, grouped so every PLAYER is equally likely, however many games he has. */
export function buildPool({ stadiums, games }) {
  const cards = games.map((r, id) => ({
    id, name: r[0], pos: r[1], season: r[2], week: r[3], team: r[4], opp: r[5], home: !!r[6],
    us: r[7], them: r[8],
    stats: { passYds: r[9][0], passTd: r[9][1], rushYds: r[9][2], rushTd: r[9][3], recYds: r[9][4], recTd: r[9][5] },
    pts: r[10],
    /* What somebody who knows football would guess: his season, and his team's score. */
    guess: r[11] * (0.45 + 0.024 * r[7]),
    biggest: !!r[12], date: r[13], stadium: stadiums[r[14]], facts: r[15], story: r[16],
  }));
  const players = Object.fromEntries(POSITIONS.map((p) => {
    const byName = new Map();
    for (const c of cards) {
      if (c.pos !== p) continue;
      if (!byName.has(c.name)) byName.set(c.name, []);
      for (let i = 0; i < (c.story ? STORY_WEIGHT : 1); i++) byName.get(c.name).push(c);
    }
    return [p, [...byName.values()]];
  }));
  return { cards, players };
}

/* ---------------------------------------------------------------- the arithmetic -- */

const higher = (a, b) => (b.pts > a.pts ? b : a);
const lower = (a, b) => (b.pts < a.pts ? b : a);
const likelier = (a, b) => (b.guess > a.guess ? b : a);

/** Rounded to a tenth, so what is compared is what is shown. */
export const sum = (cards) => Math.round(cards.reduce((t, c) => t + c.pts, 0) * 10) / 10;

/** The best five a squad can start: one at each position, then the best RB, WR or TE left. */
export function bestFive(squad, by = higher) {
  const five = POSITIONS.map((p) => squad.filter((c) => c.pos === p).reduce(by));
  five.push(squad.filter((c) => c.pos !== "QB" && !five.includes(c)).reduce(by));
  return five;
}
const worth = (squad) => sum(bestFive(squad));

const trade = (mine, champ, give, take) => [
  mine.map((c) => (c === give ? take : c)),
  champ.map((c) => (c === take ? give : c)),
];

/* A run of numbers from 0 to 1 that is always the same for the same two squads and the
 * same block - whatever ORDER the cards sit in, since the deal moves one into the FLEX. */
function rollsFor(mine, champ, blocked) {
  const mix = (id, by) => {
    const x = Math.imul(id + 1, by);
    return Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  };
  let h = mix(blocked.id, 0x7feb352d);
  for (const c of mine) h = (h + mix(c.id, 0x9e3779b1)) | 0;
  for (const c of champ) h = (h + mix(c.id, 0x85ebca77)) | 0;
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The Champ steals anybody you did not block or steal, a big game likelier than a small
 * one, and hands back one of its own at that position, picked at random - NEVER the player
 * you just gave it (Scott, 2026-12-22). It used to take your highest scorer every time,
 * which was usually a QB, and hand back its worst, which was usually the one you dropped.
 *
 * The luck comes from the cards and your moves, not from Math.random: the browser and the
 * server get the same answer with nothing to send or store, playing the same moves again
 * cannot change it, and a deal can be checked against what the Champ will really do. */
function raid(mine, champ, { got, gave, block: blocked }) {
  const roll = rollsFor(mine, champ, blocked);
  const byId = (a, b) => a.id - b.id;
  const open = mine.filter((c) => c !== got && c !== blocked).sort(byId);
  const pull = open.map((c) => (Math.max(c.pts, 1) / TYPICAL[c.pos] ** EVEN) ** NOSE);
  let at = roll() * pull.reduce((a, b) => a + b, 0);
  let n = 0;
  while (n < open.length - 1 && (at -= pull[n]) >= 0) n++;
  const lost = open[n];
  const spare = champ.filter((c) => c.pos === lost.pos && c !== gave).sort(byId);
  const back = spare[Math.floor(roll() * spare.length)];
  const [m, h] = trade(mine, champ, lost, back);
  return { mine: m, champ: h, lost, back };
}

function biggestSteal(mine, champ, value) {
  let best = null;
  for (const take of champ) {
    for (const give of mine) {
      if (give.pos !== take.pos) continue;
      const gain = value(take) - value(give);
      if (!best || gain > best.gain) best = { gain, give, take };
    }
  }
  return best;
}

/* What the squads come to with a block on the best card left, judged by `by`. */
function margin(mine, champ, got, gave, by = higher) {
  const block = mine.filter((c) => c !== got).reduce(by);
  const after = raid(mine, champ, { got, gave, block });
  return sum(bestFive(after.mine, by)) - worth(after.champ);
}

/* Could the right block and lineup still win with this card drawn? A tie for your best
 * would make two right blocks, and only one of them checked. */
function stillWins(mine, champ, { got, gave }, drop, drawn) {
  const next = mine.map((c) => (c === drop ? drawn : c));
  const [a, b] = next.filter((c) => c !== got).map((c) => c.pts).sort((x, y) => y - x);
  return a > b && margin(next, champ, got, gave) > 0.05;
}

/* Is there one best steal, and one lowest player after it to redraw? With two just as
 * good, one of them could be the right call and still lose. */
function oneRightWay(mine, champ) {
  const gains = champ.flatMap((take) => mine.filter((c) => c.pos === take.pos).map((give) => take.pts - give.pts)).sort((a, b) => b - a);
  const { give, take } = biggestSteal(mine, champ, (c) => c.pts);
  const left = mine.filter((c) => c !== give).map((c) => c.pts).sort((a, b) => a - b);
  return gains[0] - gains[1] > 0.06 && left[0] < left[1] && take.pts > give.pts;
}

/* Do more of the ways to play this hand win than WAYS_TO_WIN allows? Every steal and every
 * block, with no redraw and the best lineup afterward. */
function tooEasy(mine, champ) {
  let left = Math.floor(WAYS * WAYS_TO_WIN);
  for (const take of champ) {
    for (const give of mine) {
      if (give.pos !== take.pos) continue;
      const [m, h] = trade(mine, champ, give, take);
      for (const block of m) {
        if (block === take) continue;
        const after = raid(m, h, { got: take, gave: give, block });
        if (worth(after.mine) > worth(after.champ) && --left < 0) return true;
      }
    }
  }
  return false;
}
/* Sixteen steals (two of theirs for two of yours, at four positions) by seven blocks. */
const WAYS = 16 * 7;

/* ------------------------------------------------------------------------ the deal -- */

function draw(pool, pos, seen, recent, rng) {
  const pick = (a) => a[Math.floor(rng() * a.length)];
  let card;
  do card = pick(pick(pool.players[pos])); while (seen.has(card.name) || recent.some((s) => s.has(card.name)));
  seen.add(card.name);
  return card;
}

/**
 * A new hand. Dealt again and again until it is a fair fight: the Champ is good, four
 * right calls win - a redraw being one of them - and hardly anything else does.
 *
 * @param {object} pool    from buildPool
 * @param {object} p
 * @param {Set<string>[]} p.recent  the names in the last few deals, from game.recent
 */
export function deal(pool, { recent = [], rng = Math.random } = {}) {
  let mine, champ, seen;
  for (;;) {
    seen = new Set();
    mine = [...POSITIONS, ...POSITIONS].map((p) => draw(pool, p, seen, recent, rng));
    champ = [...POSITIONS, ...POSITIONS].map((p) => draw(pool, p, seen, recent, rng));
    const t = worth(champ);
    if (t < CHAMP_WORTH[0] || t > CHAMP_WORTH[1]) continue;
    if (!oneRightWay(mine, champ)) continue;
    const right = biggestSteal(mine, champ, (c) => c.pts);
    const [m, h] = trade(mine, champ, right.give, right.take);
    const rest = m.filter((c) => c !== right.take);
    if (rng() > BALANCE[rest.reduce(higher).pos]) continue;
    const likely = biggestSteal(mine, champ, (c) => c.guess);
    if (likely.give === right.give && likely.take === right.take && rng() < OBVIOUS) continue;
    if (margin(...trade(mine, champ, likely.give, likely.take), likely.take, likely.give, likelier) > 0 && rng() < TRAPS) continue;
    const low = rest.reduce(lower);
    let good = 0;
    for (let i = 0; i < DRAWS_TRIED; i++) {
      if (stillWins(m, h, { got: right.take, gave: right.give }, low, draw(pool, low.pos, new Set(seen), recent, rng))) good++;
    }
    if (good < DRAWS_TRIED * GOOD_DRAWS || tooEasy(mine, champ)) continue;
    break;
  }
  /* The first five slots are the starters: one spare RB, WR or TE opens in the FLEX. */
  const flex = mine.splice(5 + Math.floor(rng() * 3), 1)[0];
  mine.splice(4, 0, flex);
  return newGame(mine, champ, recent);
}

function newGame(mine, champ, recent) {
  const names = [...mine, ...champ].map((c) => c.name);
  return { mine, champ, step: STEP.STEAL, seen: names, recent: [new Set(names), ...recent].slice(0, RECENT_DEALS), log: {} };
}

/** A hand the server dealt, from its card ids. Null when an id is not in this pool. */
export function gameFromIds(pool, { mine, champ, recent = [] }) {
  const cards = (ids) => (Array.isArray(ids) ? ids.map((id) => pool.cards[id]) : []);
  const [m, c] = [cards(mine), cards(champ)];
  if (m.length !== 8 || c.length !== 8 || [...m, ...c].some((x) => !x)) return null;
  return newGame(m, c, recent);
}

/* ----------------------------------------------------------------------- the moves -- */

const wrongStep = { error: "That move is not up right now." };

/** Take the Champ's card at `take`, trading back yours at `give`, the same position. */
export function steal(game, give, take) {
  if (game.step !== STEP.STEAL) return wrongStep;
  const mine = game.mine[give];
  const theirs = game.champ[take];
  if (!mine || !theirs) return { error: "Pick two players." };
  if (mine.pos !== theirs.pos) return { error: "You trade back a player at the same position." };
  const best = biggestSteal(game.mine, game.champ, (c) => c.pts);
  const [m, h] = trade(game.mine, game.champ, mine, theirs);
  return { ...game, mine: m, champ: h, step: STEP.REDRAW, log: { got: theirs, gave: mine, best } };
}

const bestSteal = ({ got, gave, best }) => got.pts - gave.pts >= best.gain - 0.05;

/**
 * Swap one of yours for a random player at his position. There is no skipping it, so it
 * must not be what loses the hand (Scott, 2026-12-24): after the best steal, a card that
 * would leave no way to win is put back and another drawn.
 */
export function redraw(game, index, pool, rng = Math.random) {
  if (game.step !== STEP.REDRAW) return wrongStep;
  const drop = game.mine[index];
  if (!drop || drop === game.log.got) return { error: "Pick one of yours." };
  let drawn;
  for (let i = 0; i < REDRAW_TRIES; i++) {
    drawn = draw(pool, drop.pos, new Set(game.seen), game.recent, rng);
    if (!bestSteal(game.log) || stillWins(game.mine, game.champ, game.log, drop, drawn)) break;
  }
  return redrawTo(game, index, drawn);
}

/** The same redraw when the new card is already known - drawn by the server. */
export function redrawTo(game, index, drawn) {
  if (game.step !== STEP.REDRAW) return wrongStep;
  const drop = game.mine[index];
  if (!drop || drop === game.log.got || !drawn || drawn.pos !== drop.pos) return { error: "Pick one of yours." };
  return {
    ...game,
    mine: game.mine.map((c) => (c === drop ? drawn : c)),
    seen: [...game.seen, drawn.name],
    step: STEP.BLOCK,
    log: { ...game.log, drop, drawn, low: game.mine.filter((c) => c !== game.log.got).reduce(lower) },
  };
}

/** Protect one of yours. The Champ then steals somebody who is not blocked or stolen. */
export function block(game, index) {
  if (game.step !== STEP.BLOCK) return wrongStep;
  const card = game.mine[index];
  if (!card || card === game.log.got) return { error: "Pick one of yours." };
  const { mine, champ, lost, back } = raid(game.mine, game.champ, { got: game.log.got, gave: game.log.gave, block: card });
  const top = game.mine.filter((c) => c !== game.log.got).reduce(higher);
  return { ...game, mine, champ, step: STEP.LINEUP, log: { ...game.log, block: card, top, lost, back } };
}

const fits = (slot, pos) => slot >= STARTERS || (slot === 4 ? pos !== "QB" : SLOTS[slot] === pos);

/** Can the cards in these two places trade? Two bench cards have nothing to trade. */
export function canSwap(game, a, b) {
  if (a === b || (a >= STARTERS && b >= STARTERS)) return false;
  return fits(a, game.mine[b].pos) && fits(b, game.mine[a].pos);
}

export function swapLineup(game, a, b) {
  if (game.step !== STEP.LINEUP) return wrongStep;
  if (!canSwap(game, a, b)) return { error: "He cannot play there." };
  const mine = game.mine.slice();
  [mine[a], mine[b]] = [mine[b], mine[a]];
  return { ...game, mine };
}

/** Start these five, by card id, in slot order. */
export function setStarters(game, ids) {
  if (game.step !== STEP.LINEUP) return wrongStep;
  const five = (Array.isArray(ids) ? ids : []).map((id) => game.mine.find((c) => c.id === id));
  if (five.length !== STARTERS || new Set(five).size !== STARTERS || five.some((c, i) => !c || !fits(i, c.pos))) {
    return { error: "That is not a lineup you can start." };
  }
  return { ...game, mine: [...five, ...game.mine.filter((c) => !five.includes(c))] };
}

/**
 * Play a whole hand from the moves alone - how the SERVER scores one. The browser says
 * what was tapped and never what it was worth.
 * @param {object} moves  { give, take, drop, drawn, block, lineup } - places in the squad,
 *   except `drawn` (the card the server drew) and `lineup` (five card ids)
 */
export function replay(game, { give, take, drop, drawn, block: blockAt, lineup }) {
  let g = steal(game, give, take);
  if (!g.error) g = redrawTo(g, drop, drawn);
  if (!g.error) g = block(g, blockAt);
  if (!g.error) g = setStarters(g, lineup);
  return g.error ? g : lockIn(g);
}

/** Lock the lineup and score it. The Champ always starts its best five. */
export function lockIn(game) {
  if (game.step !== STEP.LINEUP) return wrongStep;
  const you = game.mine.slice(0, STARTERS);
  const champ = bestFive(game.champ);
  const mine = sum(you);
  const theirs = sum(champ);
  const { drop, drawn, low, block: blocked, top } = game.log;
  const calls = {
    /* Half a tenth of slack: these are sums of decimals. */
    steal: bestSteal(game.log),
    /* You came out ahead, or you sent back your lowest and the luck was bad. */
    redraw: drawn.pts >= drop.pts || drop.pts <= low.pts,
    /* The best you could have blocked - not whether the Champ happened to go for him. */
    block: blocked.pts >= top.pts,
    lineup: mine >= worth(game.mine),
  };
  return {
    ...game,
    step: STEP.DONE,
    result: {
      you, champ, mine, theirs,
      win: mine > theirs,
      tie: mine === theirs,
      calls,
      sweep: Object.values(calls).every(Boolean),
      onBench: Math.round((worth(game.mine) - mine) * 10) / 10,
      remember: gameToRemember([...game.mine, ...game.champ]),
    },
  };
}

/* ----------------------------------------------------------------------- the words -- */

/* The one worth talking about out of all sixteen: a game with a story if there is one,
 * otherwise the biggest for its position. */
function gameToRemember(cards) {
  const told = cards.filter((c) => c.story);
  return (told.length ? told : cards).reduce((a, b) => (b.pts / MONSTER[b.pos] > a.pts / MONSTER[a.pos] ? b : a));
}

export const isMonster = (card) => card.pts >= MONSTER[card.pos];

/** "won 31-24" */
export const finalWords = (c) => (c.us > c.them ? "won " : c.us < c.them ? "lost " : "tied ") + c.us + "-" + c.them;

/** "164 yds, 2 TD" */
export function totalLine({ stats: s }) {
  return (s.passYds + s.rushYds + s.recYds) + " yds, " + (s.passTd + s.rushTd + s.recTd) + " TD";
}

/** "312 passing yards and 4 TDs, 24 rushing yards" */
export function statLine({ stats: s }) {
  const out = [];
  const add = (yds, word, td) => out.push(yds + " " + word + " yards" + (td ? " and " + td + " TD" + (td > 1 ? "s" : "") : ""));
  if (s.passYds || s.passTd) add(s.passYds, "passing", s.passTd);
  if (s.rushTd || s.rushYds >= 20 || (!s.passYds && !s.recYds && s.rushYds)) add(s.rushYds, "rushing", s.rushTd);
  if (s.recYds || s.recTd) add(s.recYds, "receiving", s.recTd);
  return out.join(", ") || "No yards";
}

/** "Sunday, December 12, 1999" */
export function longDate(date) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}
