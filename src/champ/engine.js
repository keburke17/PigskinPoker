/* BEAT THE CHAMP (Scott, 2026-12-22) - the quick card game on the homepage, its rules.
 *
 * You and the Champ each get eight real player-games, 1999 to 2025, points hidden. Steal
 * one of theirs, redraw one of yours (or skip), block one so the Champ cannot steal him,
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
 * wins about 1 in 90, knowing the players about 1 in 18, all four right calls always. */
/* The right calls, with no redraw, beat the Champ by this much. Bigger is easier. */
const EDGE = [0.1, 5];
/* What the Champ's best five are worth when dealt. */
const CHAMP_WORTH = [100, 130];
/* A deal that falls to simply trusting big names on high-scoring teams is thrown back
 * this often. 0 turns it off. */
const TRAPS = 0.65;
/* The share of deals kept, by the position of the player who should be blocked - so
 * "always block your QB" is not a way to win. Lower comes up less. */
const BALANCE = { QB: 0.35, RB: 0.6, WR: 1, TE: 1 };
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

/* The Champ takes your best card that is not safe and hands back its worst at that
 * position, so both squads keep two of each. */
function raid(mine, champ, safe) {
  const lost = mine.filter((c) => !safe.includes(c)).reduce(higher);
  const back = champ.filter((c) => c.pos === lost.pos).reduce(lower);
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

/* One way of playing the hand out with no redraw: the biggest steal, then a block on the
 * best card left, judging cards by `value`. */
function playOut(mine, champ, value, by) {
  const s = biggestSteal(mine, champ, value);
  const [m, h] = trade(mine, champ, s.give, s.take);
  const block = m.filter((c) => c !== s.take).reduce(by);
  const after = raid(m, h, [s.take, block]);
  return { block, margin: sum(bestFive(after.mine, by)) - worth(after.champ) };
}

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
 * right calls win, and only just.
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
    const right = playOut(mine, champ, (c) => c.pts, higher);
    if (right.margin < EDGE[0] || right.margin > EDGE[1]) continue;
    if (rng() > BALANCE[right.block.pos]) continue;
    if (playOut(mine, champ, (c) => c.guess, likelier).margin > 0 && rng() < TRAPS) continue;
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

/** Swap one of yours for a random player at his position. A null index skips it. */
export function redraw(game, index, pool, rng = Math.random) {
  if (game.step !== STEP.REDRAW) return wrongStep;
  if (index == null) return { ...game, step: STEP.BLOCK };
  const drop = game.mine[index];
  if (!drop || drop === game.log.got) return { error: "Pick one of yours." };
  return redrawTo(game, index, draw(pool, drop.pos, new Set(game.seen), game.recent, rng));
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
    log: { ...game.log, drop, drawn },
  };
}

/** Protect one of yours. The Champ then steals your best who is not blocked or stolen. */
export function block(game, index) {
  if (game.step !== STEP.BLOCK) return wrongStep;
  const card = game.mine[index];
  if (!card || card === game.log.got) return { error: "Pick one of yours." };
  const { mine, champ, lost, back } = raid(game.mine, game.champ, [game.log.got, card]);
  return { ...game, mine, champ, step: STEP.LINEUP, log: { ...game.log, block: card, lost, back } };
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
export function replay(game, { give, take, drop = null, drawn = null, block: blockAt, lineup }) {
  let g = steal(game, give, take);
  if (!g.error) g = drop == null ? redraw(g, null) : redrawTo(g, drop, drawn);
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
  const { got, gave, best, drop, drawn, block: blocked, lost } = game.log;
  const calls = {
    /* Half a tenth of slack: these are sums of decimals. */
    steal: got.pts - gave.pts >= best.gain - 0.05,
    redraw: !drop || drawn.pts >= drop.pts,
    block: blocked.pts >= lost.pts,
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
