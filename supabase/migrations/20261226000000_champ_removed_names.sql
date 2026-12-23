-- ============================================================================
--  Beat the Champ: usernames an admin removed (Scott, 2026-12-22).
--
--  The word list will miss one some day, and the all-time list never clears itself. The
--  admin console's Usernames tab takes a name off every board and writes it here, so
--  nobody - its owner included - can pick it again until an admin allows it. Only the
--  name goes: its owner's scores are kept, and show again under the next name they pick.
--
--  Belongs to no league. SERVER ONLY, and in SECRETS in scripts/verify-grants.mjs.
--  Kyle: `npm run db:push`.
-- ============================================================================

create table champ_removed_names (
  name_key    text primary key,
  name        text not null,
  removed_by  text,
  removed_at  timestamptz not null default now()
);

comment on table champ_removed_names is 'Beat the Champ usernames an admin removed; nobody may pick one. Server-only.';

alter table champ_removed_names enable row level security;
revoke all privileges on champ_removed_names from anon, authenticated;
grant all privileges on champ_removed_names to service_role;
