-- ============================================================================
--  admin_actions - every step button a site admin pressed, in which league.
--
--  docs/PLAN-AUTOMATIC-LEAGUES.md step 4, part 2 (OQ-41 section 6). Scott and Kyle can
--  press Deal, Process Schemes, Pull Stats, Refresh Pool and Finalize in any league from
--  the admin console, and put back a week the clock skipped. The league's own activity
--  log says "by a Pigskin Poker admin" - its managers read it, so it never names the
--  admin. THIS is where the name goes: one row per press, worked or not.
--
--  SERVER ONLY, like `league_alerts` and `notifications`: RLS on with no policy, every
--  browser grant revoked, and listed in SECRETS in scripts/verify-grants.mjs in this same
--  change, because hosted Supabase grants ALL to `anon` on every new table
--  (20260818020000_revoke_default_grants.sql).
--
--  Written by server/operations.js (adminStep), read by server/adminConsole.js. A press
--  whose row fails to save still runs: the step is the point, the record is a record.
-- ============================================================================

create table admin_actions (
  id          uuid primary key default gen_random_uuid(),
  league_id   uuid not null references leagues(id) on delete cascade,
  -- An email, not an account id: site_admins is keyed on email, and the record should
  -- still read sensibly if the account is ever deleted.
  admin_email text not null,
  -- deal | processSchemes | pullStats | refreshPool | finalize | repairWeek:<n>
  action      text not null,
  ok          boolean not null,
  -- What it did ("Deal - Week 12 -> Week 12"), or why it was refused.
  message     text not null,
  created_at  timestamptz not null default now()
);

create index admin_actions_league on admin_actions (league_id, created_at desc);

comment on table admin_actions is
  'Every admin-console step button pressed, by which site admin, in which league, and whether it worked. Server-only.';

alter table admin_actions enable row level security;
revoke all privileges on admin_actions from anon, authenticated;
grant all privileges on admin_actions to service_role;
