/* The trophy case and Past Champions (OQ-48, Scott 2026-12-17).
 *
 * `season_finishes` is server-only: it holds user ids, and the rule for people is "First
 * L." and never an email or a whole last name (Player profiles, 2026-12-15). So everything
 * reaches the browser through these three routes, each of which hands back names in that
 * form and nothing that identifies an account.
 *
 *   myTrophies      your own case, for My Account
 *   playerCard      another player's profile and case - anyone in a league with them
 *                   (Scott: "you should be able to see others trophy case and profiles")
 *   leagueHistory   a league's Past Champions, and its closed season's top 3
 */

import { verifyAccount, verifySession } from "./auth.js";
import { champBestOf } from "./champ.js";
import { shortName } from "../src/storage/profile.js";

const good = (body) => ({ status: 200, body: { ok: true, ...body } });
const fail = (status, error) => ({ status, body: { ok: false, error } });

/** One finish as the browser sees it: no ids, no user. */
export function trophyOut(r) {
  return {
    year: r.season_year,
    league: r.league_name,
    game: r.game,
    team: r.team_name,
    place: r.place,
    of: r.team_count,
    champion: !!r.champion,
    detail: r.detail ?? {},
  };
}

/** The numbers above a trophy case: titles, best finish, seasons, Weekly weeks won. */
export function trophyStats(trophies) {
  const list = trophies ?? [];
  return {
    titles: list.filter((t) => t.champion).length,
    best: list.length ? Math.min(...list.map((t) => t.place)) : null,
    seasons: list.length,
    weeksWon: list.filter((t) => t.game === "table").reduce((n, t) => n + (Number(t.detail?.weeksWon) || 0), 0),
  };
}

async function finishesOf(db, userId) {
  const { data, error } = await db
    .from("season_finishes").select("*").eq("user_id", userId)
    .order("season_year", { ascending: false }).order("created_at", { ascending: false });
  if (error) return { error };
  return { trophies: (data ?? []).map(trophyOut) };
}

export async function myTrophies(db, { accountToken }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in to see your trophy case.");
  const { trophies, error } = await finishesOf(db, user.id);
  if (error) return fail(500, error.message);
  return good({ trophies, stats: trophyStats(trophies), champ: await champBestOf(db, user.id) });
}

/**
 * Another player's card: their "First L.", favourite team, bio, when they started, and
 * their trophy case. The caller must be in the league the team is in; the team is named
 * by the id the league's screens use.
 */
export async function playerCard(db, { leagueId, token, teamId }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return fail(401, "Sign in to see this player.");
  const { data: team } = await db
    .from("teams").select("id, name").eq("league_id", leagueId).eq("legacy_id", String(teamId ?? "")).maybeSingle();
  if (!team) return fail(404, "Unknown team.");
  const { data: holders } = await db
    .from("league_members").select("user_id").eq("league_id", leagueId).eq("team_id", team.id);
  const userId = holders?.[0]?.user_id ?? null;
  if (!userId) return good({ team: team.name, player: null, trophies: [], stats: trophyStats([]) });
  const { data: p } = await db
    .from("profiles").select("first_name, last_name, favorite_team, bio, created_at").eq("user_id", userId).maybeSingle();
  const { trophies, error } = await finishesOf(db, userId);
  if (error) return fail(500, error.message);
  return good({
    team: team.name,
    player: {
      name: shortName(p?.first_name, p?.last_name),
      initials: ((p?.first_name ?? "").trim()[0] ?? "").toUpperCase() + ((p?.last_name ?? "").trim()[0] ?? "").toUpperCase(),
      favoriteTeam: p?.favorite_team ?? null,
      bio: p?.bio ?? null,
      since: p?.created_at ?? null,
    },
    trophies,
    stats: trophyStats(trophies),
    champ: await champBestOf(db, userId),
  });
}

/** A league's Past Champions, newest first, and the top 3 of its last closed season. */
export async function leagueHistory(db, { leagueId, token }) {
  const session = await verifySession(db, token, { leagueId });
  if (!session) return fail(401, "Sign in to see this league.");
  const { data, error } = await db
    .from("season_finishes").select("season_year, team_id, team_name, owner_name, place, champion")
    .eq("league_id", leagueId).order("season_year", { ascending: false }).order("place");
  if (error) return fail(500, error.message);
  /* One line per team: a team with two managers has two rows. */
  const seen = new Set();
  const rows = (data ?? []).filter((r) => {
    const k = r.season_year + ":" + (r.team_id ?? r.team_name);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const latest = rows.length ? rows[0].season_year : null;
  const line = (r) => ({ year: r.season_year, team: r.team_name, owner: r.owner_name ?? null, place: r.place });
  return good({
    champions: rows.filter((r) => r.champion).map(line),
    top: latest == null ? [] : rows.filter((r) => r.season_year === latest && r.place <= 3).map(line),
    year: latest,
  });
}
