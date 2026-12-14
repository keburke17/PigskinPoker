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

/* Headlines and sentences, by how the season ended. {name} {season} {score} {other} {by}
 * {total} {round} {wins} {steals} {best} {bestPts} are filled in; a line naming a fact the
 * team does not have is skipped. */
const HEADLINES = {
  champion: [
    "The trophy never left the building.",
    "Champions. Say it slowly.",
    "Put the ring on it.",
    "Last team standing, first name on the trophy.",
  ],
  runnerUp: [
    "So close you could taste the cardboard.",
    "Silver. Shiny, but silver.",
    "One week from glory, one week too short.",
  ],
  final: [
    "Made the last round. Didn't make the last laugh.",
    "Title week regulars, title week casualties.",
  ],
  out: [
    "Bittersweet, heavy on the bitter.",
    "Knocked out, not knocked down.",
    "The bracket giveth, the bracket taketh away.",
    "Close enough to smell it.",
    "Gone, but not quietly.",
    "One bad Sunday. That's all it took.",
    "In the dance, out of the dance.",
    "The playoffs were fun while they lasted.",
  ],
  missedTop: [
    "Too late, too good.",
    "Peaked the moment it stopped counting.",
    "The best team nobody had to play.",
    "Hot in December, home in January.",
  ],
  missed: [
    "Wait till next year.",
    "A season to forget. Here's a reminder.",
    "Building for the future. Allegedly.",
    "Character-building stuff.",
    "Played every week. Counted for none of them.",
    "The cut line sends its regards.",
  ],
  last: [
    "Nowhere to go but up.",
    "Somebody had to finish last.",
  ],
};

const OPENERS = {
  champion: [
    "Finished {season} in the regular season, then won the title game {score} to {other}.",
    "Came in {season}, left as champion - {score} to {other} when it mattered.",
  ],
  runnerUp: [
    "Got in {season} and made it all the way to the title game, then lost it {score} to {other}.",
    "Finished {season}, fought through to the final, and came up {by} points short.",
  ],
  final: [
    "Reached the final round and scored {score}. It wasn't enough.",
  ],
  out: [
    "Went out in Round {round}, {by} points from moving on, then put up {total} points to finish {place}.",
    "Missed moving on in Round {round} by {by} points. Played out the string for {place} with {total} points.",
    "Round {round} ended the title run. The consolation run that followed: {total} points and {place} place.",
    "Got in {season}, went out in Round {round}, and scored {total} the rest of the way for {place}.",
    "A Round {round} exit, {by} points short. Then {total} points and a {place}-place finish.",
    "The title run stopped in Round {round}. {total} points after that was good for {place}.",
    "Knocked out in Round {round}. Picked itself up for {total} points and {place} place.",
  ],
  missedTop: [
    "Missed the playoffs, then had the top consolation score {topWord}. Finished {place} with {total} points.",
    "Didn't make the cut, then topped the consolation group {topWord}, with nobody worried. {place} with {total}.",
    "Finished {season}, just outside, then led the consolation group {topWord}. {total} points, {place} place.",
  ],
  missed: [
    "Finished {season} in the regular season and {place} overall, with {total} consolation points.",
    "Missed the cut in {season} and played for pride: {total} points, {place} place.",
    "Watched the playoffs from the consolation group: {total} points, {place} place.",
    "Outside the cut at {season}. {total} points across the playoff weeks for {place}.",
  ],
  last: [
    "Last place, {total} consolation points. On the bright side, a fresh deal next September.",
    "Finished {place}. The only way from here is up.",
  ],
};

const CLOSERS = [
  { need: "steals", min: 8, text: "Stole {steals} players along the way. A career in crime remains an option." },
  { need: "steals", min: 1, text: "{steals} steal{s} on the season." },
  { need: "wins", min: 4, text: "{wins} week wins in the regular season, which is not nothing." },
  { need: "wins", min: 1, text: "{wins} week win{ws} in the regular season." },
  { need: "best", min: 30, text: "Best single game: {best}, {bestPts} points." },
  { need: "none", min: 0, text: "No week wins. No regrets. Some regrets." },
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
  const out = {};
  const order = seasonOrder(state);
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
      topWeeks: topWeeks || null,
      topWord: topWeeks === 1 ? "once" : topWeeks === 2 ? "twice" : topWeeks ? topWeeks + " times" : null,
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

    const h = hash(seed + ":" + x.teamId);
    const headline = pick(HEADLINES[situation], h, used, f);
    const opener = pick(OPENERS[situation], h >>> 3, used, f);
    const closer = CLOSERS.find((c) =>
      c.need === "steals" ? steals >= c.min : c.need === "wins" ? (cum.weekWins || 0) >= c.min : c.need === "best" ? !!best && best.points >= c.min : true
    );
    out[x.teamId] = {
      headline,
      text: opener + " " + fill(closer.text, f),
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
