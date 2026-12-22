/* The username somebody goes on Beat the Champ's boards under (Scott, 2026-12-22): "It
 * can't have swear words or slurs though." Pure and shared: the server refuses
 * (server/champ.js), the form only says so sooner.
 *
 * STRICTER THAN CHAT ON PURPOSE. src/chat/filter.js lets swearing through and looks at
 * whole words only; a username is one public word, so this also looks INSIDE it. Two
 * lists: words refused anywhere in the name, and shorter ones refused only as a word of
 * their own, because they sit inside real names (Hancock, Bass, Dickerson, Fagan).
 * Like any word list it can be slipped past, and it will turn away an innocent name now
 * and then ("SmashIt") - they pick another.
 *
 * The lists are encoded for the reason chat's is: `atob(X).split(",")` to review one.
 */

import { hasBlockedWord } from "../chat/filter.js";

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 15;

const HIDDEN =
  "ZnVjayxmdWssZnVjayxwaHVjayxmY2ssc2hpdCxiaXRjaCxidGNoLGJpYXRjaCxjdW50LG5pZ2csbmlnZXIsZmFnZ290LGZhZ2dpdCx3aG9yZS" +
  "xzbHV0LHB1c3N5LHB1c3NpZXMsYXNzaG9sZSxhc3NoMGxlLGRpY2toZWFkLGRpY2toZWQsY29ja3N1Y2ssbW90aGVyZixwZW5pcyx2YWdpbmEs" +
  "aml6eixiYXN0YXJkLGRpbGRvLGJsb3dqb2IsaGFuZGpvYixoaXRsZXIsbmF6aSxra2sscG9ybixoZW50YWksYnVsbHNoLHBlZG9waCxwYWVkb3" +
  "BoLHJldGFyZCxnb2RkYW0sY2hpbmFtYW4samVya29mZix3ZXRiYWNrLHJhZ2hlYWQsdG93ZWxoZWFkLHRyYW5ueSxiZWFuZXI=";
const WHOLE =
  "YXNzLGFzc2VzLGFyc2UsYmFkYXNzLGR1bWJhc3MsamFja2FzcyxmYXRhc3Msc21hcnRhc3MsZGljayxkaWNrcyxkaWssY29jayxjb2NrcyxjdW" +
  "0sY3VtcyxjdW1taW5nLHRpdCx0aXRzLHRpdHR5LHRpdHRpZXMsYm9vYixib29icyxwaXNzLHBpc3NlZCxjcmFwLGNyYXBweSxkYW1uLGRhbW1p" +
  "dCxkYW1uaXQsaGVsbCx3dGYsc3RmdSxtaWxmLHNleCxzZXh5LGFuYWwsYW51cyxyYXBlLHJhcGVkLHJhcGVyLHR3YXQsdHdhdHMsd2Fuayx3YW" +
  "5rZXIsaG9lLGhvZXMsaG8sdGhvdCxwcmljayxkb3VjaGUsZG91Y2hlYmFnLGJhbGxzLGJhbGxzYWNrLG51dHNhY2ssc2Nyb3R1bSxzZW1lbixo" +
  "b3JueSxreXMsY29vbixjb29ucyxjaGluayxjaGlua3MsbmVncm8sbmVncm9lcyxneXAsaG9tbyxob21vcyxxdWVlcixsZXNibyxzaHQsZnVjLG" +
  "Z1cSxmdSx0YXJkLGJzLHBlZG8scGVkb3MsaW5jZXN0LG1vbGVzdCxtb2xlc3RlcixyYXBpc3QscmFwaXN0cw==";
/* Names that would read as the game or the people who run it. */
const RESERVED = new Set(["admin", "administrator", "moderator", "mod", "official", "support", "staff", "champ", "thechamp", "weektoweek", "week2week", "you", "newplayer"]);

const list = (s) => atob(s).split(",");
let lists = null;

const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" };
const plain = (s) => s.toLowerCase();
const leet = (one) => (s) => plain(s).replace(/[0-9]/g, (c) => (c === "1" ? one : LEET[c] ?? c));
const squeeze = (s) => s.replace(/(.)\1+/g, "$1");
const ease = (s) => s.replace(/(.)\1{2,}/g, "$1$1");

/* Is a refused word anywhere inside this unbroken run of letters? */
function hides(run) {
  const at = squeeze(run);
  return lists.hidden.some((w) => run.includes(w) || ease(run).includes(w) || (squeeze(w) === w && at.includes(w)));
}
const isWord = (w) => lists.whole.has(w) || lists.whole.has(ease(w)) || (w !== squeeze(w) && lists.whole.has(squeeze(w)) && /(.)\1\1/.test(w)) || hasBlockedWord(w);

export function usernameIsRude(name) {
  lists ??= { hidden: list(HIDDEN), whole: new Set(list(WHOLE)) };
  const parts = name.split(/[ _-]+/).filter(Boolean);
  /* "f_u_c_k": short pieces in a row are read as one word as well. */
  const runs = [];
  let run = "";
  for (const p of [...parts, "long"]) {
    if (p.length <= 2) run += p;
    else { if (run) runs.push(run); run = ""; }
  }
  /* "BigAssBob99" is Big, Ass, Bob. */
  const words = parts.flatMap((p) => p.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").split(" "));
  return [plain, leet("i"), leet("l")].some((read) =>
    [...parts, ...runs].some((p) => hides(read(p)) || isWord(read(p)))
    || words.some((w) => isWord(read(w)) || w.split(/[0-9]+/).some((x) => x && isWord(plain(x)))));
}

/** What makes two usernames the same one: "Steve_99" and "steve 99" are. */
export const usernameKey = (name) => name.toLowerCase().replace(/[ _-]/g, "");

/** @returns {{ name: string, key: string } | { error: string }} */
export function checkUsername(typed) {
  const name = String(typed ?? "").trim().replace(/ +/g, " ");
  if (name.length < USERNAME_MIN || name.length > USERNAME_MAX) return { error: "Use " + USERNAME_MIN + " to " + USERNAME_MAX + " characters." };
  if (!/^[A-Za-z0-9 _-]+$/.test(name)) return { error: "Use letters, numbers, spaces, dashes and underscores only." };
  const key = usernameKey(name);
  if (key.length < USERNAME_MIN || !/[a-z]/.test(key)) return { error: "Use at least " + USERNAME_MIN + " letters or numbers, one of them a letter." };
  if (RESERVED.has(key)) return { error: "That one is not available. Try another." };
  if (usernameIsRude(name)) return { error: "That one has a word we do not allow. Try another." };
  return { name, key };
}
