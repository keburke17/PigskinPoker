-- ============================================================================
--  stat_clicks - which parts of League -> Advanced Stats people look at.
--
--  Scott, 2026-12-21: "just want to know if people are viewing the advanced stats ...
--  how many people are viewing what". The admin console's Usage tab shows, for each
--  part, how many people clicked it and how many clicks. Nothing finer: no player
--  names, no search text.
--
--  WHAT A ROW IS. One click: opening Advanced Stats, one of its tabs or League sections,
--  the Players list or a player's page. The parts are src/storage/statClicks.js.
--
--  `league_id` HAS NO FOREIGN KEY, on purpose, as in screen_time: a foreign key to
--  `leagues` would put this table on the list the league safety net
--  (20261218000000_league_snapshots.sql) must copy and restore.
--
--  SERVER ONLY: RLS on with no policy, every browser grant revoked, and in SECRETS in
--  scripts/verify-grants.mjs in this same change. Written and read by server/usage.js.
--
--  ADDITIVE. Without it the app's clicks fail quietly and the Usage card says it is not
--  counting yet. Kyle: `npm run db:push`.
-- ============================================================================

create table stat_clicks (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  league_id   uuid,
  part        text not null check (part in ('open', 'mine', 'leaders', 'records', 'rostered', 'schemes', 'pairs', 'teams', 'players', 'player')),
  created_at  timestamptz not null default now()
);

create index stat_clicks_at on stat_clicks (created_at);
create index stat_clicks_user on stat_clicks (user_id, created_at desc);

comment on table stat_clicks is
  'Clicks on League -> Advanced Stats, by part, for the admin console Usage tab. Server-only.';

alter table stat_clicks enable row level security;
revoke all privileges on stat_clicks from anon, authenticated;
grant all privileges on stat_clicks to service_role;
