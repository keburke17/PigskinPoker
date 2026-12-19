-- ============================================================================
--  screen_time - roughly how long people spend on each screen.
--
--  For the admin console's Usage tab (2026-12-19): who spends time on My Team between
--  the deal and the scheme deadline, and after schemes before kickoff, and who is in
--  the app Thursday to Monday watching scores - and who reads the Chat tab without
--  ever posting, which chat_messages alone cannot say.
--
--  WHAT A ROW IS. A stretch of time, up to 15 minutes, that one person had one screen
--  open, in front, and had touched in the last few minutes (src/hooks/useScreenTime.js).
--  The app sends them in small batches. A row says nothing about what they did there.
--
--  NO WINDOW IS STORED. Which part of the week a minute fell in (deal to deadline,
--  deadline to kickoff, game days) is worked out when the report is read, from the
--  league's own `periods` (dealt_at, kickoffs, finalized_at) - server/usage.js. So a
--  change to how the windows are drawn re-draws every week already recorded.
--
--  `league_id` HAS NO FOREIGN KEY, on purpose: usage outlives a deleted league, and a
--  foreign key to `leagues` would put this table on the list the league safety net
--  (20261218000000_league_snapshots.sql) must copy and restore. It is null on the
--  homepage.
--
--  SERVER ONLY, like `feedback`: RLS on with no policy, every browser grant revoked, and
--  in SECRETS in scripts/verify-grants.mjs in this same change. Written by
--  server/usage.js (logScreenTime), read by the same file for the site admins.
--
--  ADDITIVE. Without it the app's writes fail quietly and the Usage tab shows chat only.
--  Kyle: `npm run db:push`.
-- ============================================================================

create table screen_time (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  league_id   uuid,
  -- A league tab key from src/routing/index.js TABS, or 'homepage'.
  screen      text not null check (screen in ('homepage', 'home', 'myteam', 'hub', 'results', 'rules', 'comm', 'schedule', 'chat')),
  started_at  timestamptz not null,
  seconds     integer not null check (seconds between 1 and 900),
  created_at  timestamptz not null default now()
);

create index screen_time_at on screen_time (started_at);
create index screen_time_user on screen_time (user_id, created_at desc);

comment on table screen_time is
  'Minutes per screen, for the admin console Usage tab. Server-only.';

alter table screen_time enable row level security;
revoke all privileges on screen_time from anon, authenticated;
grant all privileges on screen_time to service_role;
