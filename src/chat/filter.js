/* League chat - the word filter. OQ-49, Scott 2026-12-17.
 *
 * WHAT IT STOPS: slurs - racial and ethnic, antisemitic, anti-gay and anti-trans, and the
 * r-word. WHAT IT DOES NOT: swearing, and ordinary words used meanly. Scott: "sometimes
 * swearing and certain words can amplify the trash talk ... im more concerned about
 * racial slurs and that kind of stuff". He chose a word list over an AI reader, so this
 * does not understand a sentence - "I hate you" goes through because "hate" is not on the
 * list. Bullying in plain words is left to the Report button, Mute and the commissioner.
 *
 * WHOLE WORDS ONLY, so a slur hidden inside an innocent word (a town, a surname) is never
 * a reason to refuse a message. A word counts when it IS a listed word, or a listed word
 * plus a plain ending (s, es, z - and a few more where a root takes them). It also sees
 * through the usual dodges: l33t letters (n1gg3r), stretched letters (niiigger), and
 * letters spaced or dotted apart (f a g). A misspelling chosen to slip past it will - the
 * Report button is for those.
 *
 * Phrases that read like slurs but are not ("chink in the armor", the Negro Leagues, the
 * Redskins as a football history fact) are deliberately NOT on the list: in a football
 * chat they come up innocently far more often than as abuse.
 *
 * THE LIST IS STORED ENCODED so nobody reading the source has a wall of slurs in front of
 * them. It is not a secret - the browser bundle carries it - and anyone may decode it to
 * review it: `atob(ENCODED).split(",")`. Add or remove a word by re-encoding the list.
 *
 * Pure and shared: the server is the one that refuses (server/chat.js); the composer runs
 * the same check only to say so before a round trip.
 */

const ENCODED =
  "bmlnZ2VyLG5pZ2dhLG5pZ2dhaCxuaWdndWgsc2FuZG5pZ2dlcixzcGljLHNwaWNrLHdldGJhY2ssYmVhbmVyLGdvb2ssa2lrZSxreWtlLHJhZ2hlYWQs" +
  "dG93ZWxoZWFkLGppZ2Fib28samlnZ2Fib28scG9yY2htb25rZXksanVuZ2xlYnVubnksZGFya2llLGRhcmt5LHNhbWJvLHBpY2thbmlubnksd29wLGRh" +
  "Z28scGFraSx6aXBwZXJoZWFkLGluanVuLGh5bWllLHlpZCxmYWdnb3QsZmFnLGZhZ2d5LGR5a2UsdHJhbm55LHRyYW5uaWUsc2hlbWFsZSxyZXRhcmQ=";

/* Endings any listed word may take, and the few roots that take more. */
const ENDINGS = ["", "s", "es", "z"];
const MORE_ENDINGS = { retard: ["ed", "ation"] };

const decode = (s) => (typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("utf8"));
let words = null;
export function blocked() {
  if (!words) {
    words = decode(ENCODED).split(",").map((w) => w.trim()).filter(Boolean);
  }
  return words;
}

const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", $: "s", "!": "i", "|": "i", "+": "t" };
const squeeze = (w) => w.replace(/(.)\1+/g, "$1");

/* Lower-case, accents off, l33t letters back to letters. */
function normalize(text) {
  return String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[0134578@$!|+]/g, (c) => LEET[c] || c);
}

function isBlockedWord(word) {
  if (!word) return false;
  for (const root of blocked()) {
    const endings = ENDINGS.concat(MORE_ENDINGS[root] || []);
    if (endings.some((e) => word === root + e)) return true;
    /* Stretched letters: compare squeezed to squeezed, but ONLY when the word was
     * stretched - an ordinary word that squeezes onto a squeezed root is left alone. */
    if (squeeze(word) !== word && endings.some((e) => squeeze(word) === squeeze(root + e))) return true;
  }
  return false;
}

/**
 * Does this text contain a blocked word?
 * @returns {boolean}
 */
export function hasBlockedWord(text) {
  const tokens = normalize(text).split(/[^a-z]+/).filter(Boolean);
  if (tokens.some(isBlockedWord)) return true;
  /* Letters spaced or dotted apart: join every run of single letters and test the run. */
  let run = "";
  for (const t of tokens.concat([""])) {
    if (t.length === 1) { run += t; continue; }
    if (run.length > 2 && isBlockedWord(run)) return true;
    run = "";
  }
  return false;
}

/* What the sender is told. Says nothing about what IS allowed (Scott, 2026-12-17:
 * "dont say swearing is fine ... i dont really want that promoted"). */
export const BLOCKED_MESSAGE = "Not sent. Slurs and hate speech aren't allowed here.";

export const CHAT_MAX = 500;

/**
 * Check a typed message before it is saved.
 * @returns {{body: string} | {error: string}}
 */
export function cleanChatText(text) {
  const body = String(text ?? "").replace(/\s+$/g, "").replace(/^\s+/g, "");
  if (!body) return { error: "Write something first." };
  if (body.length > CHAT_MAX) return { error: "That is over " + CHAT_MAX + " characters." };
  if (hasBlockedWord(body)) return { error: BLOCKED_MESSAGE, blocked: true };
  return { body };
}
