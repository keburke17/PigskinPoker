/* The season write-ups: one short, funny paragraph per team once the champion is crowned
 * (Scott, 2026-12-14: "maybe a funny write up for each teams finish as well talking about
 * the season if there is any information to relay in that").
 *
 * Fill-in-the-blank lines, the same way the weekly recap is written (src/recap/lines.js),
 * picked from what really happened: where a team finished, how it went out, its playoff
 * scores, its week wins, steals and best player. No AI.
 *
 * WORKED OUT ON THE SCREEN, NOT STORED. The weekly recap is written once at finalize because
 * it promises never to repeat a line all season and has to remember which it used. These are
 * twelve paragraphs said once, and the final places can still move until Thursday 3am after
 * the last round (OQ-45), so they are drawn from the scores every time. The pick is seeded on
 * the season and the team, so the same team reads the same words on every phone, and no two
 * teams in a league get the same line.
 *
 * Nothing in the game reads these.
 */

import { playoffPicture, placeWord } from "../engine/playoffStandings.js";
import { playoffLadder, playoffRoundSize, seasonOrder } from "../engine/standings.js";

const one = (n) => Math.round(Number(n || 0) * 10) / 10;

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/* Headlines and sentences, by how the season ended. {season} is where the team finished the
 * REGULAR season and {place} its final place - every line says which it means, so nobody
 * reads "came in 4th" and wonders 4th of what. {total} is a team's consolation points.
 * A line naming a fact the team does not have is skipped. Never "seed". */
const HEADLINES = {
  champion: [
    "Champions. Say it slowly.",
    "Put it on the mantel.",
    "Last team standing.",
    "The trophy has a new home.",
  ],
  championTop: [
    "Wire to wire.",
    "Best in the regular season. Best in the playoffs. Insufferable.",
  ],
  championLow: [
    "Nobody saw this coming.",
    "Cinderella, but with fantasy points.",
    "The underdog ate.",
  ],
  runnerUp: [
    "Silver. Shiny, but silver.",
    "One win from the trophy.",
    "Second place: the first loser, as the saying goes.",
  ],
  runnerUpClose: [
    "So close you could taste the cardboard.",
    "A field goal from glory.",
  ],
  runnerUpBlowout: [
    "Made the final. The final did not go well.",
    "Got there. Then got run over.",
  ],
  final: [
    "Made the last round. Didn't make the last laugh.",
    "Title week regulars, title week casualties.",
  ],
  out: [
    "Bittersweet, heavy on the bitter.",
    "Knocked out, not knocked down.",
    "The bracket giveth, the bracket taketh away.",
    "One bad Sunday. That's all it took.",
    "In the dance, out of the dance.",
    "The playoffs were fun while they lasted.",
    "Gone, but not quietly.",
    "Bounced.",
    "The bracket was not kind.",
    "Packed up early, stayed for the snacks.",
    "Here for a good time, not a long time.",
    "Turns out the playoffs are hard.",
  ],
  outTop: [
    "First place, first exit.",
    "The top dog got walked.",
    "All that regular season for this.",
  ],
  outClose: [
    "So close. So, so close.",
    "Close enough to smell it.",
    "Lost by a kicker's extra point. Basically.",
    "A photo finish, and the wrong side of the photo.",
  ],
  missedTop: [
    "Too late, too good.",
    "Peaked the moment it stopped counting.",
    "The best team nobody had to play.",
  ],
  missed: [
    "Wait till next year.",
    "A season to forget. Here's a reminder.",
    "Building for the future. Allegedly.",
    "Character-building stuff.",
    "The cut line sends its regards.",
  ],
  last: [
    "Nowhere to go but up.",
    "Somebody had to finish last.",
    "The basement. Cozy, at least.",
  ],
};

const OPENERS = {
  champion: [
    "Finished {season} in the regular season, then won the title game {score} to {other}.",
    "{season} in the regular season, champion when it counted - {score} to {other} in the final.",
  ],
  championTop: [
    "Finished 1st in the regular season and didn't let go, winning the title game {score} to {other}.",
    "Top of the standings, then top of the playoffs - {score} to {other} in the final.",
  ],
  championLow: [
    "Snuck in at {season} in the regular season and won the whole thing - {score} to {other} in the final.",
    "Only {season} in the regular season. Didn't matter: {score} to {other} in the final.",
  ],
  runnerUp: [
    "Finished {season} in the regular season and made it to the title game, then lost it {score} to {other}.",
    "Finished {season} in the regular season, reached the final, and came up {byPts} short.",
  ],
  runnerUpClose: [
    "Finished {season} in the regular season and lost the title game by {byPts}, {score} to {other}.",
    "Reached the final from {season} in the regular season and lost it by {byPts}. That one will sting all offseason.",
  ],
  runnerUpBlowout: [
    "Finished {season} in the regular season, reached the final, and lost it {score} to {other}.",
    "Reached the title game from {season} in the regular season, then lost it by {byPts}.",
  ],
  final: [
    "Reached the final round and scored {score}. It wasn't enough.",
  ],
  out: [
    "Lost in Round {round}, {byPts} short of moving on, then scored {total} the rest of the way to finish {place}.",
    "Missed moving on in Round {round} by {byPts}, then played out the string for {place} place.",
    "Round {round} ended the title run. Then {total} points in the consolation group, good for {place} place.",
    "Went out in Round {round} by {byPts}. Picked itself up for {total} more and {place} place.",
  ],
  outTop: [
    "Finished 1st in the regular season and still went out in Round {round}, {byPts} short. Then {total} points for {place} place.",
    "Best record in the league, then a Round {round} exit by {byPts}. Finished {place} with {total} more points.",
  ],
  outClose: [
    "Missed moving on in Round {round} by {byPts}. Then {total} points in the consolation group and {place} place.",
    "Went out in Round {round} by just {byPts}, then scored {total} the rest of the way to finish {place}.",
  ],
  missedTop: [
    "Finished {season} in the regular season, missed the playoffs, then had the best consolation week {topWord}. Final place: {place}.",
    "Missed the playoffs, then put up the best consolation score {topWord}. Nobody had to worry. Final place: {place}.",
  ],
  missed: [
    "Finished {season} in the regular season, missed the playoffs, and played for pride: {total} points and {place} place.",
    "Missed the cut at {season} in the regular season and finished {place} overall with {total} consolation points.",
    "Watched the playoffs from the consolation group: {total} points and {place} place.",
  ],
  last: [
    "Finished {place} of {count}, with {total} consolation points. Everybody starts at zero next season.",
    "{place} of {count}, {total} consolation points. Next season doesn't know about any of this.",
  ],
};

/* One fact from the regular season to close on, the first that fits. Where a fact has
 * several lines, no two teams in the league get the same one. */
const CLOSERS = [
  { when: (c) => c.champion && c.wins === 0, text: ["Didn't win a single regular-season week. Didn't need to."] },
  { when: (c) => !c.champion && c.soleLead && c.wins >= 3, text: ["Led the league with {wins} week wins in the regular season. The playoffs didn't care."] },
  { when: (c) => !c.champion && c.leadsWins && c.wins >= 3, text: [
    "Tied for the league lead with {wins} week wins. The playoffs didn't care.",
    "{wins} week wins, tied for the most in the league. Didn't count for much in December.",
    "Shared the lead in week wins ({wins}). The bracket wasn't impressed.",
    "{wins} week wins, level with the best of them. The trophy went elsewhere.",
  ] },
  { when: (c) => c.steals >= 5, text: [
    "{steals} steals on the season. Lock your doors.",
    "{steals} steals on the season. The league would like its players back.",
    "{steals} steals on the season. Nobody's roster was safe.",
    "{steals} steals on the season. Sticky fingers.",
    "{steals} steals on the season. Wanted in several group chats.",
    "{steals} steals on the season. Never met a roster it didn't like.",
  ] },
  { when: (c) => c.bestPts >= 30, text: [
    "Best single game: {best}, {bestPts} points in {bestWeek}. Frame it.",
    "{best} put up {bestPts} points in {bestWeek}. Still the high point.",
    "The highlight: {best}, {bestPts} points in {bestWeek}.",
    "{best}'s {bestPts} points in {bestWeek} is the one they'll talk about.",
  ] },
  { when: (c) => c.wins >= 1, text: ["{wins} week win{ws} in the regular season."] },
  { when: (c) => c.steals >= 1, text: ["{steals} steal{s} on the season."] },
  { when: () => true, text: ["No week wins, no steals. A quiet year."] },
];

function fill(text, f) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (f[k] != null ? String(f[k]) : m));
}

/* The first line from `list` this league has not used yet, starting at a seeded place. */
function pick(list, seed, used, f) {
  const usable = list.filter((t) => !/\{(\w+)\}/.test(fill(t, f)));
  const pool = usable.length ? usable : list;
  const start = seed % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const t = pool[(start + i) % pool.length];
    if (!used.has(t)) {
      used.add(t);
      return fill(t, f);
    }
  }
  return fill(pool[start], f);
}

/**
 * Every team's season write-up, or null before the champion is crowned.
 *
 * @returns {null|Object<string, { headline, text, place, kind, weekWins, steals, best }>}
 */
export function seasonWriteUps(state) {
  const pic = playoffPicture(state);
  if (!pic || !pic.completed) return null;
  const seed = String((state._meta && state._meta.seasonId) || state.leagueName || "");
  const ladder = playoffLadder(state);
  const lastRound = pic.rounds;
  const used = new Set();
  const closerUsed = new Set();
  const out = {};
  const order = seasonOrder(state);
  const mostWins = Math.max(0, ...(state.teams || []).map((t) => (t.cumulative && t.cumulative.weekWins) || 0));
  const finalRows = (state.weeklyResults || [])
    .filter((r) => r.period && r.period.type === "playoff" && r.period.number === lastRound)
    .sort((a, b) => a.rank - b.rank);

  pic.places.forEach((x) => {
    const team = (state.teams || []).find((t) => t.id === x.teamId) || {};
    const cum = team.cumulative || {};
    const steals = (state.activityLog || []).filter(
      (e) => e.type === "steal" && typeof e.text === "string" && e.text.indexOf(x.name + " stole ") === 0
    ).length;
    const best = cum.bestPlayer || null;
    let situation = x.kind === "missed" ? "missed" : x.kind === "out" ? "out" : x.place === 1 ? "champion" : x.place === 2 ? "runnerUp" : "final";
    let topWeeks = 0;
    Object.keys(x.rounds).forEach((n) => {
      const size = playoffRoundSize(state, Number(n));
      const r = (state.weeklyResults || []).find((e) => e.teamId === x.teamId && e.period.type === "playoff" && e.period.number === Number(n));
      if (r && r.rank === size + 1) topWeeks += 1;
    });
    if (situation === "missed" && topWeeks > 0) situation = "missedTop";
    if (x.place === pic.places.length && situation === "missed") situation = "last";

    const f = {
      name: x.name,
      season: placeWord(order.indexOf(x.teamId) + 1),
      place: placeWord(x.place),
      total: one(x.total),
      round: x.outRound,
      wins: cum.weekWins || 0,
      ws: (cum.weekWins || 0) === 1 ? "" : "s",
      steals,
      s: steals === 1 ? "" : "s",
      best: best ? best.name : null,
      bestPts: best ? one(best.points) : null,
      bestWeek: best && best.periodLabel ? best.periodLabel : "one week",
      topWeeks: topWeeks || null,
      topWord: topWeeks === 1 ? "once" : topWeeks === 2 ? "twice" : topWeeks ? topWeeks + " times" : null,
      count: pic.places.length,
    };
    if (situation === "champion" || situation === "runnerUp" || situation === "final") {
      const mine = finalRows.find((r) => r.teamId === x.teamId);
      const other = situation === "champion" ? finalRows[1] : finalRows[0];
      f.score = mine ? one(mine.rawScore) : null;
      f.other = other ? one(other.rawScore) : null;
      f.by = mine && other ? one(Math.abs(other.rawScore - mine.rawScore)) : null;
    } else if (situation === "out") {
      const rows = (state.weeklyResults || []).filter((r) => r.period.type === "playoff" && r.period.number === x.outRound);
      const moved = ladder[x.outRound] || 1;
      const lastIn = rows.find((r) => r.rank === moved);
      const mine = rows.find((r) => r.teamId === x.teamId);
      f.by = lastIn && mine ? one(lastIn.rawScore - mine.rawScore) : null;
    }

    f.byPts = f.by == null ? null : f.by === 1 ? "1 point" : f.by + " points";

    /* The words follow HOW it happened: a champion from the top of the standings or from
     * the bottom half of the bracket, a final lost by a whisker or by a mile, a team that
     * went out by a few points. The margins are the only judgement calls here. */
    const seasonPlace = order.indexOf(x.teamId) + 1;
    const bracketSize = playoffRoundSize(state, 1);
    let flavour = situation;
    if (situation === "champion") {
      if (seasonPlace === 1) flavour = "championTop";
      else if (seasonPlace > Math.ceil(bracketSize / 2)) flavour = "championLow";
    } else if (situation === "runnerUp" && f.by != null) {
      if (f.by <= 5) flavour = "runnerUpClose";
      else if (f.by >= 25) flavour = "runnerUpBlowout";
    } else if (situation === "out" && seasonPlace === 1) {
      flavour = "outTop";
    } else if (situation === "out" && f.by != null && f.by <= 3) {
      flavour = "outClose";
    }

    const h = hash(seed + ":" + x.teamId);
    const headline = pick(HEADLINES[flavour], h, used, f);
    const raw = pick(OPENERS[flavour], h >>> 3, used, f);
    const opener = raw.charAt(0).toUpperCase() + raw.slice(1);
    const facts = {
      champion: situation === "champion",
      wins: cum.weekWins || 0,
      leadsWins: (cum.weekWins || 0) >= mostWins,
      soleLead: (cum.weekWins || 0) >= mostWins && (state.teams || []).filter((t) => ((t.cumulative && t.cumulative.weekWins) || 0) === mostWins).length === 1,
      steals,
      bestPts: best ? Number(best.points) || 0 : 0,
    };
    const closer = CLOSERS.find((c) => c.when(facts));
    const closing = pick(closer.text, h >>> 5, closerUsed, f);
    out[x.teamId] = {
      headline,
      text: opener + " " + closing,
      place: x.place,
      kind: x.kind,
      situation,
      weekWins: cum.weekWins || 0,
      steals,
      best,
    };
  });
  return out;
}
