-- ============================================================================
--  The safety net: a saved copy of a league before anything takes it, or a team in
--  it, away - and a way for a site admin to put it back (Scott, 2026-12-18: "if for
--  whatever reason a league just vanishes, i need a safety net").
--
--  OQ-48 made the site delete leagues by itself for the first time (a league not renewed
--  is removed two weeks after the Super Bowl), and renewing deletes last season. Until now
--  `npm run db:backup` was the only copy of anything, and it is not on a schedule.
--
--  1. league_snapshots - one row per saved copy: the league's id and name (no foreign
--     key - the copy has to outlive the league), why it was taken, and every row of the
--     league as jsonb, table by table. SERVER-ONLY.
--
--  2. pp_snapshot_league(league, reason, note) - takes the copy. Called by the server
--     before: the hourly removal, a commissioner's Delete League, a renewal, a team being
--     removed or leaving, and a restore (so a restore can itself be undone).
--
--  3. pp_restore_league(snapshot) - puts the league back exactly as it was in the copy,
--     in ONE transaction: if the league is still there it is copied first and then
--     replaced. A member whose account no longer exists is left out; trophies written
--     for the league's teams are linked back to it.
--
--     Columns are matched by name against the table as it is TODAY, so a copy taken
--     before a later migration added a column still restores - the new column takes its
--     default.
--
--  Every table holding a league's rows is listed in BOTH functions. A copy also records
--  any table it did not list (data->'unlisted'), and tests/server.test.js fails when
--  that is not empty - so a new league table cannot be forgotten quietly.
--
--  ADDITIVE. Without it nothing is copied and the admin's Saved Copies tab is empty;
--  removal, deletion and renewal still work. Kyle: `npm run db:push` (league_snapshots
--  is in SECRETS in scripts/verify-grants.mjs).
-- ============================================================================

create table league_snapshots (
  id           uuid primary key default gen_random_uuid(),
  league_id    uuid not null,
  league_name  text not null,
  mode         text,
  -- removed | deleted | renewed | team_removed | team_left | restore
  reason       text not null,
  note         text,
  -- For a removal: the removal moment it was taken for. A league put back from that copy
  -- is not removed again at the same moment - only at the next one.
  about_at     timestamptz,
  taken_at     timestamptz not null default now(),
  restored_at  timestamptz,
  data         jsonb not null
);

create index league_snapshots_league on league_snapshots (league_id, taken_at desc);
create index league_snapshots_taken on league_snapshots (taken_at desc);

alter table league_snapshots enable row level security;
revoke all on league_snapshots from anon, authenticated;
grant all on league_snapshots to service_role;

-- --------------------------------------------------------------- snapshot --

create or replace function pp_snapshot_league(p_league uuid, p_reason text, p_note text default null, p_about timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  lg       leagues%rowtype;
  seasons_ids uuid[];
  period_ids  uuid[];
  listed   text[] := array[
    'leagues', 'teams', 'players', 'seasons', 'team_totals', 'periods', 'roster_slots',
    'stat_lines', 'schemes', 'period_results', 'events', 'weekly_recaps', 'league_members',
    'invites', 'notifications', 'player_week_lines', 'player_injuries', 'player_news',
    'league_alerts', 'admin_actions', 'stat_corrections'];
  -- Tables that point at a league but are deliberately NOT part of its copy: they keep
  -- their rows when the league goes (ON DELETE SET NULL).
  kept     text[] := array['feedback', 'season_finishes', 'league_snapshots'];
  unlisted jsonb;
  out_id   uuid;
begin
  select * into lg from leagues where id = p_league;
  if not found then return null; end if;
  select coalesce(array_agg(id), '{}') into seasons_ids from seasons where league_id = p_league;
  select coalesce(array_agg(id), '{}') into period_ids from periods where season_id = any(seasons_ids);

  -- Every public table with a foreign key to one of the league's own tables.
  select coalesce(jsonb_agg(distinct c.conrelid::regclass::text), '[]'::jsonb) into unlisted
  from pg_constraint c
  where c.contype = 'f'
    and c.connamespace = 'public'::regnamespace
    and c.confrelid in ('leagues'::regclass, 'seasons'::regclass, 'teams'::regclass, 'periods'::regclass, 'players'::regclass)
    and not (c.conrelid::regclass::text = any(listed || kept));

  insert into league_snapshots (league_id, league_name, mode, reason, note, about_at, data)
  values (p_league, lg.name, lg.mode, p_reason, p_note, p_about, jsonb_build_object(
    'leagues',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from leagues t where t.id = p_league),
    'teams',             (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from teams t where t.league_id = p_league),
    'players',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from players t where t.league_id = p_league),
    'seasons',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from seasons t where t.league_id = p_league),
    'team_totals',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from team_totals t where t.season_id = any(seasons_ids)),
    'periods',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from periods t where t.season_id = any(seasons_ids)),
    'roster_slots',      (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from roster_slots t where t.period_id = any(period_ids)),
    'stat_lines',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from stat_lines t where t.period_id = any(period_ids)),
    'schemes',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from schemes t where t.period_id = any(period_ids)),
    'period_results',    (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from period_results t where t.period_id = any(period_ids)),
    'events',            (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from events t where t.season_id = any(seasons_ids)),
    'weekly_recaps',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from weekly_recaps t where t.league_id = p_league),
    'league_members',    (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from league_members t where t.league_id = p_league),
    'invites',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from invites t where t.league_id = p_league),
    'notifications',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from notifications t where t.league_id = p_league),
    'player_week_lines', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from player_week_lines t where t.league_id = p_league),
    'player_injuries',   (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from player_injuries t where t.league_id = p_league),
    'player_news',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from player_news t where t.league_id = p_league),
    'league_alerts',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from league_alerts t where t.league_id = p_league),
    'admin_actions',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from admin_actions t where t.league_id = p_league),
    'stat_corrections',  (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from stat_corrections t where t.league_id = p_league),
    'unlisted',          unlisted
  ))
  returning id into out_id;
  return out_id;
end;
$$;

-- ---------------------------------------------------------------- restore --

-- Insert a copy's rows into one table, using only the columns the table has today.
create or replace function pp_restore_rows(p_table text, p_rows jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  cols text;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return;
  end if;
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = p_table
    and c.is_generated = 'NEVER'
    and (c.is_identity = 'NO' or c.identity_generation = 'BY DEFAULT')
    and (p_rows -> 0) ? c.column_name;
  if cols is null then return; end if;
  execute format(
    'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)',
    p_table, cols, cols, p_table
  ) using p_rows;
end;
$$;

create or replace function pp_restore_league(p_snapshot uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  snap    league_snapshots%rowtype;
  d       jsonb;
  t       text;
  rows_in jsonb;
  order_of text[] := array[
    'leagues', 'teams', 'players', 'seasons', 'team_totals', 'periods', 'roster_slots',
    'stat_lines', 'schemes', 'period_results', 'events', 'weekly_recaps', 'league_members',
    'invites', 'notifications', 'player_week_lines', 'player_injuries', 'player_news',
    'league_alerts', 'admin_actions', 'stat_corrections'];
begin
  select * into snap from league_snapshots where id = p_snapshot for update;
  if not found then raise exception 'saved copy % is not there', p_snapshot; end if;
  d := snap.data;

  -- Still there: copy it as it is now, so this restore can be undone too, then clear it.
  if exists (select 1 from leagues where id = snap.league_id) then
    perform pp_snapshot_league(snap.league_id, 'restore', 'As it was just before a saved copy was put back');
    delete from leagues where id = snap.league_id;
  end if;

  foreach t in array order_of loop
    rows_in := d -> t;
    -- People: only accounts that still exist. A deleted account cannot be a member.
    if t in ('league_members', 'notifications') then
      select coalesce(jsonb_agg(r), '[]') into rows_in
      from jsonb_array_elements(coalesce(rows_in, '[]')) r
      where exists (select 1 from auth.users u where u.id = (r ->> 'user_id')::uuid);
    elsif t = 'invites' then
      select coalesce(jsonb_agg(case
               when r ->> 'created_by' is not null
                and not exists (select 1 from auth.users u where u.id = (r ->> 'created_by')::uuid)
               then jsonb_set(r, '{created_by}', 'null') else r end), '[]') into rows_in
      from jsonb_array_elements(coalesce(rows_in, '[]')) r;
    end if;
    perform pp_restore_rows(t, rows_in);
  end loop;

  -- Trophies kept their rows when the league went; point them back at it.
  update season_finishes f set league_id = snap.league_id
  where f.league_id is null
    and f.team_id in (select (r ->> 'id')::uuid from jsonb_array_elements(coalesce(d -> 'teams', '[]')) r);

  update league_snapshots set restored_at = now() where id = p_snapshot;
  return snap.league_id;
end;
$$;

revoke all on function pp_snapshot_league(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function pp_restore_rows(text, jsonb) from public, anon, authenticated;
revoke all on function pp_restore_league(uuid) from public, anon, authenticated;
grant execute on function pp_snapshot_league(uuid, text, text, timestamptz) to service_role;
grant execute on function pp_restore_rows(text, jsonb) to service_role;
grant execute on function pp_restore_league(uuid) to service_role;
