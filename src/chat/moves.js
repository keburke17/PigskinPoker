/* League chat - the trash-talk moves. OQ-49, Scott 2026-12-17.
 *
 * Scott wanted a Facebook-style "poke" that is a ridiculous football thing to do to an
 * opponent. He was shown fifty, picked these sixteen by number (1, 8, 15, 18, 22, 23, 31,
 * 33, 34, 37, 38, 39, 43, 44, 46, 47), and asked for each to read like a flag: a HEADLINE,
 * who hit whom, then the line. Four REVENGE moves unlock when a player stolen from you
 * scores under 5 - he took all four.
 *
 * The words are his. Change one only when he asks: they were proofread as a set, and two
 * of them were reworded at his request (#33 "Icing the manager", #47 "your roster").
 *
 * Pure and shared: the picker draws from it, and the server refuses any id not in it, so
 * nobody can send a move that is not on this list. That is also why a move can never
 * carry anything a word filter would have to catch - nobody types it.
 */

export const TRASH_PER_DAY = 3;
/* A revenge move unlocks when the stolen player finishes under this (Scott, 2026-12-17). */
export const REVENGE_UNDER = 5;
/* A player passing this many points is a BIG DAY moment in the feed (Scott, 2026-12-17). */
export const BIG_DAY_POINTS = 20;

export const PLAYBOOK = Object.freeze([
  { id: "flag", head: "FLAG ON THE PLAY", line: "Unsportsmanlike conduct. Fifteen yards and a long look in the mirror." },
  { id: "review", head: "UNDER REVIEW", line: "After further review, the ruling stands: that was awful." },
  { id: "questionable", head: "QUESTIONABLE", line: "Listed as questionable. Your decisions, specifically." },
  { id: "spike", head: "SPIKED", line: "Right in front of you. Then picked it up and spiked it again." },
  { id: "victory", head: "VICTORY FORMATION", line: "Take a knee. This one's over." },
  { id: "scoreboard", head: "CHECK THE SCOREBOARD", line: "Just pointing. No words needed." },
  { id: "fumble", head: "FUMBLE", line: "Scoop and score. Thanks for the help." },
  { id: "timeout", head: "TIMEOUT", line: "Icing the manager. Sit with that for a minute." },
  { id: "doink", head: "DOINK", line: "Off the upright. Story of your season." },
  { id: "paperbag", head: "PAPER BAG SPOTTED", line: "For your head. The fans already have theirs." },
  { id: "boos", head: "BOOS FROM THE UPPER DECK", line: "Section 540 has notes." },
  { id: "exits", head: "HEADING FOR THE EXITS", line: "Third quarter. Beating traffic. Nobody's staying for this." },
  { id: "flexed", head: "FLEXED OUT OF PRIME TIME", line: "Nobody wanted to watch that." },
  { id: "trophy", head: "PARTICIPATION TROPHY", line: "For showing up. Barely." },
  { id: "toiletbowl", head: "TOILET BOWL BOUND", line: "The engraving's done. At least we spelled your name right." },
  { id: "sympathy", head: "WITH DEEPEST SYMPATHY", line: "Thinking of you and your roster during this difficult time." },
]);

/* `line(player, points)` - the player's name and points are filled in by the game, never
 * typed (Scott: "nobody will type those numbers in themselves"). */
export const REVENGE = Object.freeze([
  { id: "remorse", head: "BUYER'S REMORSE", line: (p, pts) => "You stole " + p + ". He gave you " + pts + ". Worth it?" },
  { id: "sender", head: "RETURN TO SENDER", line: (p, pts) => "Stole " + p + ", got " + pts + " points. No refunds." },
  { id: "goods", head: "STOLEN GOODS", line: (p, pts, day) => p + ", taken " + (day || "Thursday") + ". Resale value: " + pts + " points." },
  { id: "redhanded", head: "CAUGHT RED-HANDED", line: (p, pts) => "Broke in, grabbed " + p + ", got " + pts + ". Worst heist ever." },
]);

export const playbookMove = (id) => PLAYBOOK.find((m) => m.id === id) || null;
export const revengeMove = (id) => REVENGE.find((m) => m.id === id) || null;
export const isMoveId = (id) => !!(playbookMove(id) || revengeMove(id));

/** A points number as the line prints it: 3.8, 0, 4. */
export function pointsText(n) {
  const v = Math.round(Number(n) * 10) / 10;
  return Number.isFinite(v) ? String(v) : "0";
}

/**
 * The headline and line of a sent move, as every screen draws it.
 * `extra` is a revenge move's facts ({ player, points }), stored with the message.
 * @returns {{head: string, line: string, revenge: boolean} | null}
 */
export function moveText(moveId, extra) {
  const p = playbookMove(moveId);
  if (p) return { head: p.head, line: p.line, revenge: false };
  const r = revengeMove(moveId);
  if (!r) return null;
  const player = (extra && extra.player) || "your guy";
  return { head: r.head, line: r.line(player, pointsText(extra && extra.points), extra && extra.day), revenge: true };
}
