/* Player profiles (Scott, 2026-12-15) - the server's half.
 *
 * A person's profile is about the PERSON, not any league, so these take an account
 * token like createLeague and myLeagues do, never a league session. The browser reads
 * its own profile row directly (RLS: read_own_profile); every write comes through here,
 * where src/storage/profile.js checks it.
 *
 * What other players see is decided in the database, not here: pp_league_owner_names
 * (20261215000000_player_profiles.sql) hands a league's MEMBERS "First L." per team and
 * nothing else.
 */

import { verifyAccount } from "./auth.js";
import { cleanProfile } from "../src/storage/profile.js";

const fail = (status, error, extra = {}) => ({ status, body: { ok: false, error, ...extra } });
const good = (body) => ({ status: 200, body: { ok: true, ...body } });

const PROFILE_COLS = "user_id, first_name, last_name, favorite_team, bio, color_schemes, created_at";

/**
 * Save some or all of the signed-in person's profile. Fields left out are unchanged;
 * colours are MERGED per game, so picking Weekly's colours never forgets Full Season's.
 */
export async function saveProfile(db, { accountToken, profile = {}, now = Date.now() }) {
  const user = await verifyAccount(db, accountToken);
  if (!user) return fail(401, "Sign in first.");

  const checked = cleanProfile(profile);
  if (checked.error) return fail(400, checked.error);
  const row = { ...checked.row };

  const { data: existing, error: readError } = await db
    .from("profiles").select(PROFILE_COLS).eq("user_id", user.id).maybeSingle();
  if (readError) return fail(500, readError.message);

  if (row.color_schemes) row.color_schemes = { ...(existing?.color_schemes ?? {}), ...row.color_schemes };

  const { data, error } = await db
    .from("profiles")
    .upsert({ user_id: user.id, ...row, updated_at: new Date(now).toISOString() }, { onConflict: "user_id" })
    .select(PROFILE_COLS)
    .single();
  if (error) return fail(500, error.message);
  return good({ profile: data });
}

/**
 * "Last seen", for the admin console's People tab. Stamped when a person opens a league
 * (whoami), at most once an hour so a busy Sunday is not a write per click. Never fails
 * the caller: it is a statistic, not part of signing in.
 */
export async function touchLastSeen(db, userId, now = Date.now()) {
  if (!userId) return;
  const hourAgo = new Date(now - 60 * 60 * 1000).toISOString();
  try {
    await db.from("profiles")
      .update({ last_seen_at: new Date(now).toISOString() })
      .eq("user_id", userId)
      .or("last_seen_at.is.null,last_seen_at.lt." + hourAgo);
  } catch {
    /* A database without the column yet, or a blip: nothing to tell anybody. */
  }
}
