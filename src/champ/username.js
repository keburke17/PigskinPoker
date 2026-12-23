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

import { blocked, hasBlockedWord } from "../chat/filter.js";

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
/* For usernameDoubt, below: joke names and double meanings; then real words the lists
 * above would trip on, looking inside them and one letter off. */
const DOUBTFUL =
  "bWlrZWh1bnQsbWlrZWhhd2ssbWlrZW94bG9uZyxtaWtlb3htYXVsLGJlbmRvdmVyLGh1Z2hqYXNzLGh1Z2Vhc3MscGh1Y2t5b3UsZGl4aWVub3" +
  "JtLHBoaWxtY2NyYWNrLHNleW1vdXJidXQsamFja21lb2ZmLGhleXdvb2RqYSxtb2VsZXN0ZXIsYW1hbmRhaHVnLGl2YW5hdGlua2xlLGRpeG9u" +
  "YnV0LGhhaXJ5YmFsbCxoYXJyeWJhbCxkZWV6bnV0LHN1Y2ssc3V4LHN1Y2MsYnV0dCxib290eSxudWRlLG5ha2VkLGZhcnQscG9vcCx0dXJkLH" +
  "dlZWQsY29jYWluZSxjb2tlaGVhZCxjcmFja2hlYWQsZXBzdGVpbixjb3NieSxkaWRkeSxqaXptLHNtZWdtYSxvcmd5LGZldGlzaCxzdHJpcHBl" +
  "cixob29rZXIscGltcCxtdXJkZXIsdGVycm9yaXN0LGlzaXMsamloYWQsYmlubGFkZW4sc3RhbGluLHNhdGFuLGx5bmNoaW5nLHNsYXZlLHBsYW" +
  "50YXRpb24sYXJ5YW4sd2hpdGVwb3dlciwxNDg4LDY5LDY2Niw0MjAsa3lzLGRpZSxhenosZnZjayxmeGNrLGZhd2ssZWZmeW91LGVmZm9mZixz" +
  "Y3Jld3lvdSxiaXRlbWUsZGFkZHksdGhpY2Msb25seWZhbnMsc2ltcCxpbmNlbCxnb29uZXIsZ29vbmluZyxlZGdpbmcsYnJlZWQsYmRzbSxraW" +
  "5rLG1vaXN0LHdpZW5lcix3ZWluZXIsc2NobG9uZyxqb2huc29uNjksY29vY2gsY29vY2hpZSxjbGl0LG5pcHBsZSxrbm9ja2VyLGp1Z3MsbWls" +
  "a2VyLHRob25nLHBhbnRpZXMsdXBza2lydCxzcGFuayxnYW5nYmFuZyx0aHJlZXNvbWUsY3JlYW1waWUsZGVlcHRocm9hdCxidWtrYWtlLHJpbW" +
  "pvYixxdWVlZix0YWludCxnb29jaCxmZ3QscGhhZyxrbGFuLGpldyxnYXksaG9sb2NhdXN0LGZvY2tlcixzaGVldGhlYWQsc2hhdCxiZXlvdGNo" +
  "LGJpeW90Y2gsYmVvdGNoLGN1Y2ssc2ltcGluZyxwb3JuaHViLG51ZGVzLG1pbGZzLHJhcGV5LGhpdG1hbixwZWRvZmlsZSx3dGYsbG1mYW8=";
const SAFE_INSIDE =
  "dGl0YW5zLHRpdGFuLGNsYXNzaWMsY2xhc3MsZ2xhc3MsZ3Jhc3MsYnJhc3MsY29tcGFzcyxiYXNzLHBhc3MsbWFzcyxhc3Npc3QsYXNzYXNzaW" +
  "4sYXNzYXNzaW5zLGFzc2V0LGhhcmFzcyxlbWJhc3N5LGNhc3NpZHksYXNzZW1ibHksc2hlbGwsaGVsbG8sbWl0Y2hlbGwsbWljaGVsbCxzZWFz" +
  "aGVsbCxzaG9lLGhvZXMscGhvZW5peCxob3JzZXNob2UsY29ja3RhaWwsaGFuY29jayxwZWFjb2NrLHdvb2Rjb2NrLGdhbWVjb2NrLGdhbWVjb2" +
  "NrcyxiYWJjb2NrLGdyYXBlLGRyYXBlLHRyYXBlemUscGFyYXBldCxkb2N1bWVudCxjdWN1bWJlcixjdW1iZXJsYW5kLGN1bXVsdXMsYWNjdW11" +
  "bGF0ZSxjaXJjdW1zdGFuY2UsZGlja2Vyc29uLGRpY2tlbnMsZXNzZXgsc3Vzc2V4LG1pZGRsZXNleCxhbmFseXN0LGFuYWx5c2lzLGFuYWx5dG" +
  "ljcyxjYW5hbCxiYW5hbCxzY3JhcCxzY3JhcHB5LHJhY2Nvb24sY29jb29uLHR5Y29vbix0aGVyYXBpc3QsdGhlcmFwaXN0cyxob29zaWVyLGhv" +
  "b3NpZXJzLHB1bXBraW4sc3BpY3ksc3BpY2UsZGVzcGljYWJsZSxjb25zcGljdW91cyxhdXNwaWNpb3VzLGZhZ2FuLHppcHBlcixzd29vcCxzd2" +
  "9vcGVyLGRhZ29uLHBha2lzdGFuLHBha2lzdGFuaSx2YW5keWtlLGhvbW9waG9uZSxob21lc3RlYWQscHJpY2tseSxwcmlja2VyLHRhdHRlcixi" +
  "dXR0b24sYnV0dG9ucyxidXR0ZXIsYnV0dGVyZmx5LGJ1dHRlcm51dCxidXR0bGVyLGJ1dGxlcixyZWJ1dHRhbCxzb2xkaWVyLGRpZXNlbCxkaW" +
  "V0LGRpZWQsZGllcyxhdWRpZW5jZSxpbmRpZSx3ZWVkcyxzdHVkaWVkLHN0dWRpZXMsdHdlZWQsc2Vhd2VlZCxzdWNjZWVkLHN1Y2Nlc3Msc3Vj" +
  "Y2Vzc2Z1bCxzdWNjZXNzb3IsaG9ybmV0cyxtdXN0YXJkLGN1c3RhcmQsbGVvdGFyZCxiYXN0aW9uLHBpc3NhcnJvLHNleHRhbnQsc2V4dGV0LG" +
  "Fyc2VuYWwscGFyc2Usc3BhcnNlLGNvYXJzZSxob2Fyc2UsbnVyc2UsdGl0YW5pYyx0aXRsZSx0aXRsZXMsZW50aXRsZWQsY29tcGV0aXRvcixw" +
  "ZXRpdGlvbixjb25zdGl0dXRpb24sc3RpdGNoLHN0aXRjaGVzLGFwcGV0aXRlLGJhbGxzeSxmaXJlYmFsbHMsZmFzdGJhbGxzLGZvb3RiYWxscy" +
  "xiYXNlYmFsbHMsbWVhdGJhbGxzLHNub3diYWxscyxza2l0dGxlLHNraXR0bGVzLGRyYXBlZCxzY3JhcGVkLHNjcmFwZXIsZHJhcGVyLGRyYXBl" +
  "cnksZ3JhcGVzLGhlbGxjYXQsamV3ZWwsamV3ZWxzLGpld2VsbCxmbGFzaCxzaGF0dGVyLHNoYXR0ZXJlZCxnYXlsZSxiZW5nYXksc2F0YW50YQ" +
  "==";
const SAFE_NEAR =
  "cHVudCxwdW50cyxwdW50ZXIsYnVudCxodW50LGh1bnRzLGh1bnRlcixydW50LGF1bnQsY291bnQsY291bnR5LGNvdW50cyxkdWNrLGR1Y2tzLG" +
  "x1Y2ssbHVja3ksYnVjayxidWNrcyxwdWNrLHB1Y2tzLHR1Y2ssdHVja2VyLG11Y2ssdHJ1Y2ssY2h1Y2ssbGljayxwaWNrLHBpY2tzLHRpY2ss" +
  "d2ljayxuaWNrLHJpY2ssc2ljayxraWNrLGtpY2tzLGtpY2tlcixmbGljayxjbGljayxicmljayxzdGljayx0cmljayxjaGljayxzaG90LHNob3" +
  "RzLHNodXQsc2hpcCxzaGlwcyxzaGlydCxzaGlmdCxzaGluLHNob290LHNwaXQsc3BsaXQsc2xpdCxzbG90LHNsb3RzLHNsdWcsc2x1bSxzbGFt" +
  "LHNsYXAsc2xhdGUsd2l0Y2gscGl0Y2gscGl0Y2hlcixkaXRjaCxiYXRjaCxiZW5jaCxiaXJjaCxidXRjaCxzdGl0Y2gsc25pdGNoLGhpdGNoLH" +
  "JpY2gsd2hpY2gsYmVhY2gsd2hvbGUsd2hlcmUsc2hvcmUsY2hvcmUsd29yZSx3aGFsZSxwdXNoeSxidXNoeSxmdXNzeSxtdXNzeSxodXNzeSxn" +
  "dXN0eSxtYXN0YXJkLG5haWwsYW52aWwsYm9ybixjb3JuLGhvcm4sdG9ybix3b3JuLHBvcnQscG9yayxwb255LGdhemksbmFzaSxuYXZpLGJpdH" +
  "R5LGJhdGNoLGZvY3VzLGZvbGssZnVuayxmb3JrLGZsdW5rLGJ1bmssanVuayxwdW5rLGR1bmssZmluZ2VyLHRpZ2VyLGJpZ2dlcixkaWdnZXIs" +
  "cmlnZ2VyLHRyaWdnZXIsd2FnZ2VyLHJpbmdlcixzaW5nZXIsd2luZ2VyLGJlYXZlcix0eXJhbm55LGdyYW5ueSxuYW5ueSxjcmFubnkscmFuZ2" +
  "VyLGRhbmdlcixtYW5nZXIsbmluZXIsbmljZXIsbmlnZXIscml2ZXIsZml2ZXIsZGl2ZXIsbmlnZWwsbWlrZSxtaWtlcyxuaWtlLGJpa2UsaGlr" +
  "ZSxsaWtlLHBpa2UsZGljZSxkaWtlLGtpbmc=";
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

/* ---------------------------------------------------------------------------
 * LET THROUGH, BUT LOOK AT IT (Scott, 2026-12-23): "maybe ... I let this one go through
 * but it's still questionable in my opinion so maybe leave it up to the admin". The name
 * goes on the board and onto the admin console's To Check list with one of these reasons.
 * It leans toward flagging too much: a wrong flag costs an admin one tap.
 * ------------------------------------------------------------------------- */
export const DOUBTS = {
  joke: "Could be a joke name, or taken two ways",
  inside: "Has the letters of a blocked word inside it",
  sounds: "Reads or sounds like a blocked word",
};

/* How it would sound: "phuk", "fvck" and "phuq" all come out the same. */
const sound = (s) => squeeze(s.replace(/ph/g, "f").replace(/ck|[kq]/g, "c").replace(/v/g, "u").replace(/y/g, "i").replace(/z/g, "s"));

/* Are these one typed letter apart: one changed, one added, or two swapped? */
function oneOff(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1)
    || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** Why an allowed username still deserves a look, or null. Only for one checkUsername took. */
export function usernameDoubt(name) {
  lists ??= { hidden: list(HIDDEN), whole: new Set(list(WHOLE)) };
  lists.doubt ??= { joke: list(DOUBTFUL), inside: list(SAFE_INSIDE).sort((a, b) => b.length - a.length), near: new Set(list(SAFE_NEAR)) };
  const { joke, inside, near } = lists.doubt;
  const slurs = blocked();
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[ _-]+/).filter(Boolean);
  /* Real words are taken out before looking inside: "Titans4Life" leaves "4life". */
  const strip = (s) => inside.reduce((left, w) => left.split(w).join(" "), s);
  const reads = [plain, leet("i"), leet("l")];
  const forms = [...new Set(reads.flatMap((read) => [strip(words.map((w) => strip(read(w))).join("")), strip(read(name))]))];

  if (forms.some((s) => joke.some((w) => s.includes(w)))) return DOUBTS.joke;
  if (forms.some((s) => hides(s) || [...lists.whole, ...slurs].some((w) => w.length > 2 && s.includes(w)))) return DOUBTS.inside;

  const bad = [...lists.hidden, ...slurs].filter((w) => w.length > 3);
  /* "cice" and "dice" are how two short slurs sound, and also "kicker" and dice. */
  const heard = [...new Set(bad.map(sound))].filter((w) => w.length > 2 && w !== "cice" && w !== "dice");
  const strong = new Set(["fuc", "cunt", "bitch", "shit"]);
  for (const s of forms) if (heard.some((w) => (w.length > 3 || strong.has(w)) && sound(s).includes(w))) return DOUBTS.sounds;
  for (const w of words.flatMap((p) => reads.map((read) => read(p).replace(/[^a-z]/g, "")))) {
    if (w.length > 3 && !near.has(w) && bad.some((b) => oneOff(w, b))) return DOUBTS.sounds;
  }
  return null;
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
