/* Pigskin Poker - a person's profile, and how their name is shown (Scott, 2026-12-15).
 *
 * Team names change every week, so a team on its own does not say who holds it. Every
 * person gives a first and last name once, the first time they sign in, and the table
 * shows "First L." under each team name. Only that short form is ever shown to other
 * players: the whole last name and the email stay between the person and the admins.
 *
 * Pure, and shared by the server (which validates every save - server/operations.js,
 * saveProfile) and the screens (which preview the short name while it is typed). The
 * database has the same limits as CHECK constraints (20261215000000_player_profiles.sql),
 * so a save that slipped past this file would still be refused there.
 *
 * In src/storage/ because it is the shape of what is persisted, like statLine.js.
 */

import { NFL_TEAM_ABBR } from "../engine/nflTeams.js";

export const NAME_MAX = 30;
export const BIO_MAX = 140;

/** The 32 abbreviations a favourite team may be. */
export const FAVORITE_TEAMS = Object.entries(NFL_TEAM_ABBR)
  .map(([name, abbr]) => ({ name, abbr }))
  .sort((a, b) => a.name.localeCompare(b.name));
const TEAM_ABBRS = new Set(FAVORITE_TEAMS.map((t) => t.abbr));

/** The games whose colours a person picks (Last Digit keeps its own look). */
const COLOR_GAMES = ["season", "weekly"];

const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** "Mike" + "Dawson" -> "Mike D.". Blank first name -> null (nothing to show). */
export function shortName(first, last) {
  const f = squash(first);
  if (!f) return null;
  const l = squash(last);
  return l ? f + " " + l[0].toUpperCase() + "." : f;
}

/** Has this person told the table who they are yet? */
export function hasName(profile) {
  return !!(profile && squash(profile.firstName) && squash(profile.lastName));
}

/** Database row -> the shape the screens use. Null row -> an empty profile. */
export function profileFromRow(row) {
  return {
    firstName: row?.first_name ?? "",
    lastName: row?.last_name ?? "",
    favoriteTeam: row?.favorite_team ?? null,
    bio: row?.bio ?? "",
    colorSchemes: row?.color_schemes && typeof row.color_schemes === "object" ? row.color_schemes : {},
    createdAt: row?.created_at ?? null,
    /* "Email me when new leagues open" - kept in notification_prefs, merged in here. */
    newsEmails: row?.news_emails === true,
  };
}

/**
 * Check a save. Only the fields present are checked and returned, so a colour pick can
 * be saved without resending the name.
 *
 * @returns {{row: object}|{error: string}} `row` uses the database's column names.
 */
export function cleanProfile(input = {}) {
  const row = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);

  for (const [key, col, label] of [["firstName", "first_name", "First name"], ["lastName", "last_name", "Last name"]]) {
    if (!has(key)) continue;
    const v = squash(input[key]);
    if (!v) return { error: label + " can't be blank." };
    if (v.length > NAME_MAX) return { error: label + " can be at most " + NAME_MAX + " letters." };
    if (/[<>{}\\]/.test(v)) return { error: label + " has a character we can't show." };
    row[col] = v;
  }
  if (has("favoriteTeam")) {
    const v = input.favoriteTeam == null || input.favoriteTeam === "" ? null : String(input.favoriteTeam).toUpperCase();
    if (v != null && !TEAM_ABBRS.has(v)) return { error: "That is not an NFL team." };
    row.favorite_team = v;
  }
  if (has("bio")) {
    const v = squash(input.bio);
    if (v.length > BIO_MAX) return { error: "Keep it to " + BIO_MAX + " letters." };
    row.bio = v || null;
  }
  if (has("colorSchemes")) {
    const given = input.colorSchemes;
    if (!given || typeof given !== "object" || Array.isArray(given)) return { error: "Colors were not understood." };
    const out = {};
    for (const game of COLOR_GAMES) {
      const id = given[game];
      if (id == null) continue;
      if (typeof id !== "string" || !/^[a-z0-9-]{1,30}$/.test(id)) return { error: "Colors were not understood." };
      out[game] = id;
    }
    row.color_schemes = out;
  }
  return { row };
}
