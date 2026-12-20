-- ============================================================================
--  preview_opens - each time someone opens a game's "How it plays" preview.
--
--  Scott, 2026-12-20, before advertising the site: every game card on the homepage
--  has a small link that opens a few drawn screens and the rules, for visitors who
--  arrive while Full Season and Last Digit are closed to new leagues. The admin
--  console's Overview tab counts the opens.
--
--  Written WITHOUT a sign-in (server/previews.js, logPreviewOpen) - the visitors it
--  counts have no account yet - so it holds nothing about anyone: the game, a random
--  id the browser keeps to tell one device from another, and whether they were signed
--  in. `user_id` only when they were.
--
--  SERVER ONLY, like `feedback`: RLS on with no policy, every browser grant revoked,
--  and listed in SECRETS in scripts/verify-grants.mjs in this same change, because
--  hosted Supabase grants ALL to `anon` on every new table.
-- ============================================================================

create table preview_opens (
  id          uuid primary key default gen_random_uuid(),
  game        text not null check (game in ('season', 'table', 'lastdigit')),
  visitor     text check (visitor is null or char_length(visitor) between 8 and 40),
  signed_in   boolean not null default false,
  user_id     uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index preview_opens_visitor on preview_opens (visitor, created_at desc);

comment on table preview_opens is
  'Opens of the homepage game previews, counted in the admin console. Server-only.';

alter table preview_opens enable row level security;
revoke all privileges on preview_opens from anon, authenticated;
grant all privileges on preview_opens to service_role;
