-- ============================================================================
--  Player profiles (Scott, 2026-12-15).
--
--  Team names change every week, so nobody could tell who was who. Every person now
--  gives a first and last name the first time they sign in, and the table shows it
--  under each team name as first name and last initial - "Mike D.". Sign-in itself is
--  unchanged: still the emailed link, no password.
--
--  Three things:
--
--  1. profiles gains the person's own fields. The table has existed since Phase 3b
--     (20260818040000), one row per person, deliberately almost empty; these fill it.
--       first_name, last_name  - asked once, on the first screen after sign-in
--       favorite_team          - optional, an NFL team abbreviation
--       bio                    - optional, one line
--       color_schemes          - Your Colors, per game ({"season": "midnight", ...}),
--                                so a pick follows the account to every device rather
--                                than staying in one browser (Scott, 2026-12-15)
--       last_seen_at           - stamped when the person opens a league, at most once
--                                an hour, for the admin console's People tab
--     Still readable only by its owner (read_own_profile) and written only by the
--     server, which validates every field (saveProfile in server/operations.js).
--
--  2. pp_league_owner_names(league) - who holds each team, as "First L.", for MEMBERS
--     of that league only. Everyone else - a signed-out visitor to a public league
--     included - gets no rows, and sees team names alone as before. SECURITY DEFINER
--     because it reads other people's profiles, which RLS rightly hides; it returns
--     one short display string per team and nothing else - never an email, never a
--     whole last name.
--
--  3. Nothing else. No new table, so no new grants to verify.
--
--  ADDITIVE. WITHOUT IT the app loads and plays as before; the name screen cannot save,
--  so it lets people carry on without one, and no names show under teams.
-- ============================================================================

alter table profiles
  add column first_name    text check (first_name is null or char_length(first_name) between 1 and 30),
  add column last_name     text check (last_name is null or char_length(last_name) between 1 and 30),
  add column favorite_team text check (favorite_team is null or favorite_team ~ '^[A-Z]{2,3}$'),
  add column bio           text check (bio is null or char_length(bio) <= 140),
  add column color_schemes jsonb not null default '{}'::jsonb,
  add column updated_at    timestamptz,
  add column last_seen_at  timestamptz;

create or replace function public.pp_league_owner_names(l uuid)
returns table (team_legacy_id text, owner_name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.legacy_id,
         btrim(p.first_name)
           || case when coalesce(btrim(p.last_name), '') <> ''
                   then ' ' || upper(left(btrim(p.last_name), 1)) || '.'
                   else '' end
  from league_members m
  join profiles p on p.user_id = m.user_id
  join teams t on t.id = m.team_id
  where m.league_id = l
    and coalesce(btrim(p.first_name), '') <> ''
    and exists (select 1 from league_members me where me.league_id = l and me.user_id = auth.uid())
  order by m.created_at;
$$;

-- A new function is executable by PUBLIC by default, which includes anon. Members only.
revoke all on function public.pp_league_owner_names(uuid) from public, anon;
grant execute on function public.pp_league_owner_names(uuid) to authenticated, service_role;
