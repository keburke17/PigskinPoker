/* Pigskin Poker - the NFL injury report, as a manager reads it. OQ-29.
 *
 * Scott, 2026-10-17: "I just want to be able to look at my roster and see what players are
 * currently injured and who may or may not play ... but I need that to be updated
 * throughout the week." He chose, from four rounds of mockups, a pill beside the name
 * (QUES / DOUBT / OUT) and a notepad that opens the week's practice report, with a key
 * saying what DNP, LP and FP mean.
 *
 * DISPLAY ONLY FOR SCORING, THE LINEUP LOCK AND FINALIZE - AND, UNTIL 2026-12-20, THE DEAL.
 * In October he asked twice for it to stay out of the deal ("This has nothing to do with
 * the deal, correct?"). On 2026-12-20 (OQ-53) he asked for the opposite: one pill per
 * player, and an OUT or DOUBT pill keeps him out of the deal. `injuryTag` and
 * `heldOutByInjury` at the bottom of this file are the one place that is answered, and
 * the deal, steals and redraws reach it only through `isPlayerAvailable`
 * (src/engine/availability.js). A player's `status` is still untouched by the report.
 *
 * Shared by the server (which uses the date arithmetic to decide which day a reading
 * belongs to) and the browser (which uses the same arithmetic to draw the three boxes),
 * so the two cannot disagree about what "Thursday's report" means.
 */

/* The NFL publishes the report in Eastern time, and every date below is an Eastern date. */
export const INJURY_TZ = "America/New_York";

/* The report's own words -> the short forms the screen uses. Anything else is not a
 * practice reading at all (the file has a handful of blanks) and records nothing. */
export const PRACTICE_CODES = {
  "Did Not Participate In Practice": "DNP",
  "Limited Participation in Practice": "LP",
  "Full Participation in Practice": "FP",
};

/* Spelled out once, for the key at the bottom of every notepad. Scott asked for it by
 * name: "make sure that people would know what DNP, LP, and FP mean". */
export const PRACTICE_KEY = [
  { code: "DNP", label: "Did not participate" },
  { code: "LP", label: "Limited participant" },
  { code: "FP", label: "Full participant" },
];

export const GAME_STATUSES = ["Questionable", "Doubtful", "Out"];

/* What the pill says. Short, because it sits on the name line beside the team chip. */
export const GAME_STATUS_PILL = { Questionable: "QUES", Doubtful: "DOUBT", Out: "OUT" };

/** The report's practice wording as DNP / LP / FP, or null. Case-insensitive, because the
 * file is not consistent about "In" and "in". */
export function practiceCode(text) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return null;
  for (const [words, code] of Object.entries(PRACTICE_CODES)) {
    if (words.toLowerCase() === t) return code;
  }
  return null;
}

/** 'Questionable' | 'Doubtful' | 'Out' | null, from the report's game-status column. */
export function gameStatusOf(text) {
  const t = String(text || "").trim().toLowerCase();
  return GAME_STATUSES.find((s) => s.toLowerCase() === t) || null;
}

/* ------------------------------------------------------------- dates -- */

let formatter = null;
function easternParts(ms) {
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: INJURY_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
  }
  const out = {};
  for (const p of formatter.formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

const pad = (n) => String(n).padStart(2, "0");
const isoDate = (y, m, d) => y + "-" + pad(m) + "-" + pad(d);

/** The Eastern calendar date of an instant, as YYYY-MM-DD. Null for anything unreadable. */
export function easternDate(iso) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const p = easternParts(ms);
  return isoDate(p.year, p.month, p.day);
}

/** A YYYY-MM-DD date moved by whole days. Calendar arithmetic, so no clock is involved. */
export function addDays(date, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 0 = Sunday .. 6 = Saturday, for a YYYY-MM-DD date. */
export function weekdayOf(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Wed" for a YYYY-MM-DD date. */
export function dayLabel(date) {
  const w = weekdayOf(date);
  return w == null ? "" : DAY_NAMES[w];
}

/* Teams put out the day's report in the late afternoon, Eastern. */
export const REPORT_HOUR = 16;

/**
 * Which day's report a copy of the file published at `publishedAt` holds.
 *
 * WHY THIS IS NEEDED AT ALL. nflverse's injury file keeps one row per player per week and
 * overwrites it with each new report - there is no date column. So a Wednesday reading
 * and a Thursday reading only exist side by side if we save each one, and to save one we
 * have to say which day it is from.
 *
 * WHY THE PUBLISH TIME AND NOT OURS. Our pull runs every few hours; the file changes about
 * once a day. Dating a reading by when WE looked would file Wednesday's report under
 * Thursday every time the pull happened to run on Thursday morning. The file's own
 * Last-Modified time says when nflverse published it, which is the thing that actually
 * moves.
 *
 * THE RULE: a copy published before 4pm Eastern holds YESTERDAY'S report, one published
 * at or after 4pm holds TODAY'S. Teams release the day's report in the late afternoon, and
 * on 2026-10-17 the file was last published at 7:33am Eastern on a Saturday, carrying
 * Friday's final report - which is exactly the case this gets right.
 *
 * @returns {string|null} YYYY-MM-DD, Eastern
 */
export function reportDateOf(publishedAt) {
  const ms = Date.parse(publishedAt);
  if (!Number.isFinite(ms)) return null;
  const p = easternParts(ms);
  const today = isoDate(p.year, p.month, p.day);
  return p.hour >= REPORT_HOUR ? today : addDays(today, -1);
}

/**
 * The three practice-report days before a game, ending with the final report - the one
 * that carries the Q / D / O.
 *
 * Sunday, Monday and Saturday games put out their final report two days before (Friday,
 * Saturday, Thursday). A game on any other day - Thursday nights, Thanksgiving, a Friday
 * - has a short week and puts it out the day before. So a Sunday game reads
 * Wed / Thu / Fri, a Monday game Thu / Fri / Sat, and a Thursday game Mon / Tue / Wed.
 *
 * Null when the kickoff is not known, and every caller treats that as "do not filter"
 * rather than "no days" - a week whose schedule has not been read must not throw a
 * player's report away.
 *
 * @returns {string[]|null} three YYYY-MM-DD dates, oldest first
 */
export function practiceDays(kickoffIso) {
  const game = easternDate(kickoffIso);
  if (!game) return null;
  const w = weekdayOf(game);
  const final = addDays(game, w === 0 || w === 1 || w === 6 ? -2 : -1);
  return [addDays(final, -2), addDays(final, -1), final];
}

/* ------------------------------------------------------- the browser -- */

function injuriesFor(state, playerId) {
  const all = state && state._meta && state._meta.injuries;
  return (all && playerId != null && all[playerId]) || null;
}

function anyInjuriesForWeek(state, week) {
  const all = state && state._meta && state._meta.injuries;
  if (!all) return false;
  for (const weeks of Object.values(all)) if (weeks && weeks[week]) return true;
  return false;
}

/**
 * What the injury report says about this player this week, ready to draw - or null when
 * he is not on it.
 *
 * LAST WEEK'S FINAL REPORT STANDS IN UNTIL THIS WEEK'S FIRST ONE ARRIVES. Rosters are
 * dealt on Tuesday and the NFL's first report of the new week is Wednesday afternoon, so
 * for a day or two "this week's report" does not exist yet. Showing nothing would tell a
 * manager his Out-last-Sunday receiver is fine; showing last week's verdict, and saying
 * that is what it is, tells him what is actually known. The moment ANY player has a row
 * for the new week, the old week's rows stop being shown, so a player who is off the new
 * report is shown as off it.
 *
 * @param {object} state  hydrated league state
 * @param {object} player a pool player
 * @returns {null | {
 *   status: 'Questionable'|'Doubtful'|'Out'|null,
 *   pill: string|null,
 *   injury: string|null,
 *   days: Array<{ date: string, label: string, code: 'DNP'|'LP'|'FP'|null }>,
 *   reportDate: string|null,
 *   isFinal: boolean,       the newest reading is the final report before his game
 *   lastWeek: boolean,      this is last week's report, standing in
 *   nflWeek: number,
 *   updatedAt: string|null,
 * }}
 */
export function playerInjury(state, player) {
  if (!player || player.position === "Coach") return null;
  const weeks = injuriesFor(state, player.id);
  if (!weeks) return null;
  const current = Number(state && state._meta ? state._meta.nflWeek : NaN);
  if (!Number.isFinite(current)) return null;

  let week = current;
  let row = weeks[current] || null;
  let lastWeek = false;
  if (!row && !anyInjuriesForWeek(state, current) && weeks[current - 1]) {
    week = current - 1;
    row = weeks[current - 1];
    lastWeek = true;
  }
  if (!row) return null;

  const practice = row.practice || {};
  /* The boxes follow HIS game: a Thursday-night player's boxes read Mon / Tue / Wed. The
   * current week's kickoffs are the only ones the browser holds, so last week's stand-in
   * shows the days it has instead, newest three. */
  const kickoff = !lastWeek ? gameKickoff(state, player) : null;
  const window = kickoff ? practiceDays(kickoff) : null;
  const dates = window || Object.keys(practice).sort().slice(-3);
  const days = dates.map((date) => ({ date, label: dayLabel(date), code: practice[date] || null }));

  const status = row.status || null;
  const isFinal = !!(status || (window && row.reportDate && row.reportDate >= window[2]));
  return {
    status,
    pill: status ? GAME_STATUS_PILL[status] : null,
    injury: row.injury || null,
    days,
    reportDate: row.reportDate || null,
    isFinal,
    lastWeek,
    nflWeek: week,
    updatedAt: row.updatedAt || null,
  };
}

/* Kept local rather than imported from lineupLock.js so this file stays a leaf that the
 * server can load without the rest of the engine's lock rules. Both shapes of a kickoff
 * entry are read, for the reason lineupLock.js gives. */
function gameKickoff(state, player) {
  const k = state && state._meta && state._meta.kickoffs;
  const entry = k && player.team ? k[player.team] : null;
  if (!entry) return null;
  return typeof entry === "string" ? entry : entry.at || null;
}

/* ------------------------------------------------------- injury news -- */

/**
 * The unofficial injury NEWS about this player - balldontlie's ALL-STAR list (Kyle,
 * 2026-12-07, for Scott) - or null when there is none.
 *
 * KEPT APART FROM `playerInjury` ON PURPOSE. That one is the NFL's official report: the
 * practice days and the recap's "Questionable" read it. This is a news service's early
 * read, days ahead of the designation in the comparison run and sometimes wrong, so it is
 * shown as a separate, labelled line in the notepad. SINCE OQ-53 (2026-12-20) it may also
 * set the PILL when it is newer than the official report - `injuryTag` below is the only
 * place it does - and the deal follows the pill.
 *
 * @returns {null | { status: string|null, comment: string|null, reportedAt: string|null, updatedAt: string|null }}
 */
export function playerNews(state, player) {
  if (!player || player.position === "Coach") return null;
  const all = state && state._meta && state._meta.injuryNews;
  const row = (all && player.id != null && all[player.id]) || null;
  if (!row || (!row.status && !row.comment)) return null;
  return {
    status: row.status || null,
    comment: row.comment || null,
    reportedAt: row.reportedAt || null,
    updatedAt: row.updatedAt || null,
  };
}

/* ----------------------------------- one pill, and the deal follows it -- */

/* OQ-53, Scott 2026-12-20, in his words: "i do not want to deal into the game doubtful or
 * out players. but players that were out and may be questionable the following week have
 * a chance to play ... i want the pills to be present and seen." Asked how ESPN, Yahoo and
 * Sleeper do it, he chose their way:
 *
 *   ONE PILL PER PLAYER - HIS LATEST TAG, FROM WHICHEVER SOURCE SPOKE MOST RECENTLY. It is
 *   carried forward until something newer replaces it, and is never labelled "last week".
 *   The sources are the NFL's official report (Wednesday to Saturday) and the injury news
 *   (any day). AND THE DEAL FOLLOWS THE PILL: an OUT or DOUBT pill when rosters are dealt
 *   means he is not dealt, stolen or redrawn; QUES or no pill means he is.
 *
 * WHY THE NEWS MAY SET THE PILL NOW. On 2026-12-07 it was kept off the pill because it is
 * a news service's read and sometimes wrong. But the official report hands out game tags
 * only Friday or Saturday, so without the news the pill is a week stale on Tuesday, when
 * rosters are dealt, and on Thursday, when schemes run. Scott took that trade knowing it,
 * and ASKED THAT KYLE BE TOLD IT MAY NEED REVERTING - see OQ-53 in docs/OPEN-QUESTIONS.md.
 *
 * THE OFFICIAL HALF, carried forward:
 *   - this week's tag, once the NFL has given one;
 *   - on this week's report with no tag yet (Wednesday, Thursday) - last week's tag still
 *     stands, so the pill does not vanish midweek;
 *   - on this week's FINAL report with no tag - cleared, he is expected to play;
 *   - off this week's report once it has started - cleared;
 *   - this week's report not started (Tuesday) - last week's tag.
 * Only last week's is looked at, never older: a player who has played healthy since is
 * on no report at all, and an old tag must not come back to life.
 *
 * THE NEWS HALF: the provider's status read as a pill - Out, IR, PUP, suspended -> OUT;
 * Doubtful -> DOUBT; Questionable, day-to-day, probable -> QUES. Anything else, or no
 * date, does not set the pill. It wins only when it is NEWER than the official half, and
 * an item more than 14 days before the week's first kickoff is ignored as stale.
 *
 * Every Coach has no pill - a coach card is a team, not a man. A state with no report
 * and no news (the artifact's, every parity fixture) has no pills, so parity is untouched.
 *
 * The deal puts the injured back in at a position that would otherwise be too thin to
 * deal at all - dealRosters in src/engine/deal.js. */

const DAY_MS = 24 * 60 * 60 * 1000;
const NEWS_STALE_DAYS = 14;

/** The news provider's wording as one of the three tags, or null. */
export function newsTagOf(text) {
  const t = String(text || "").toLowerCase();
  if (!t) return null;
  if (/doubtful/.test(t)) return "Doubtful";
  if (/questionable|day[- ]to[- ]day|probable/.test(t)) return "Questionable";
  if (/\bout\b|reserve|\bir\b|pup|suspend|non-football/.test(t)) return "Out";
  return null;
}

/* When an official reading was made: the evening of its report date (the NFL publishes
 * late afternoon Eastern), else when we stored it. */
function officialAt(row) {
  if (row.reportDate) return Date.parse(row.reportDate + "T22:00:00Z");
  const t = Date.parse(row.updatedAt || "");
  return Number.isFinite(t) ? t : 0;
}

function officialTag(state, player) {
  const weeks = injuriesFor(state, player.id);
  if (!weeks) return null;
  const current = Number(state && state._meta ? state._meta.nflWeek : NaN);
  if (!Number.isFinite(current)) return null;
  const row = weeks[current] || null;
  const prior = weeks[current - 1] || null;
  const carried = prior && prior.status ? { status: prior.status, at: officialAt(prior), week: current - 1 } : null;
  if (row) {
    if (row.status) return { status: row.status, at: officialAt(row), week: current };
    const kickoff = gameKickoff(state, player);
    const window = kickoff ? practiceDays(kickoff) : null;
    const isFinal = !!(window && row.reportDate && row.reportDate >= window[2]);
    return isFinal ? { status: null, at: officialAt(row), week: current } : carried;
  }
  if (anyInjuriesForWeek(state, current)) return { status: null, at: 0, week: current };
  return carried;
}

function firstKickoffMs(state) {
  const k = state && state._meta && state._meta.kickoffs;
  if (!k) return null;
  let first = null;
  for (const v of Object.values(k)) {
    const t = Date.parse(typeof v === "string" ? v : v && v.at);
    if (Number.isFinite(t) && (first == null || t < first)) first = t;
  }
  return first;
}

function newsTag(state, player) {
  const all = state && state._meta && state._meta.injuryNews;
  const row = all && player.id != null ? all[player.id] : null;
  if (!row) return null;
  const status = newsTagOf(row.status);
  const at = Date.parse(row.reportedAt || "");
  if (!status || !Number.isFinite(at)) return null;
  const first = firstKickoffMs(state);
  if (first != null && at < first - NEWS_STALE_DAYS * DAY_MS) return null;
  return { status, at };
}

/**
 * The one pill a player wears now - see the note above.
 * @returns {null | { status: 'Out'|'Doubtful'|'Questionable', pill: 'OUT'|'DOUBT'|'QUES', source: 'official'|'news' }}
 */
export function injuryTag(state, player) {
  if (!player || player.position === "Coach") return null;
  const official = officialTag(state, player);
  const news = newsTag(state, player);
  let pick = null;
  if (news && (!official || news.at > official.at)) pick = { status: news.status, source: "news" };
  else if (official && official.status) pick = { status: official.status, source: "official" };
  if (!pick || !GAME_STATUS_PILL[pick.status]) return null;
  return { ...pick, pill: GAME_STATUS_PILL[pick.status] };
}

/** Is this player kept off rosters this week by his injury? An OUT or DOUBT pill. */
export function heldOutByInjury(state, player) {
  const tag = injuryTag(state, player);
  return !!tag && (tag.status === "Out" || tag.status === "Doubtful");
}
