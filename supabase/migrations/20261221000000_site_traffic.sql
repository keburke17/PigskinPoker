-- Site traffic and the leagues-open list (Scott, 2026-12-20), in three parts:
-- preview_opens, page_views, and the "email me when new leagues open" switch.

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

-- ============================================================================
--  page_views - the site's traffic, signed out as well as in.
--
--  Scott, 2026-12-20: "show me the amount of traffic the site is getting, how many
--  times leagues are clicked on ... I want to see if the homepage is getting traffic
--  as well, not just the stuff from within the game." `screen_time` only sees people
--  who are signed in; this sees everybody who loads a page.
--
--  One row each time the app shows a page: which kind (`home`, `league`, `join`,
--  `admin`, `other`), the league when it is one (NO foreign key, like screen_time, so a
--  deleted league's visits are still counted and the table stays off the safety net's
--  list), the same random device id as preview_opens, whether they were signed in, and
--  where they came from on their first page - an ad's ?utm_source= or the referring
--  site's name, nothing else from the URL.
--
--  Written WITHOUT a sign-in by server/traffic.js (logPageView), capped per device an
--  hour. SERVER ONLY, in SECRETS in scripts/verify-grants.mjs.
-- ============================================================================

create table page_views (
  id          uuid primary key default gen_random_uuid(),
  page        text not null check (page in ('home', 'league', 'join', 'admin', 'other')),
  league_id   uuid,
  visitor     text check (visitor is null or char_length(visitor) between 8 and 40),
  signed_in   boolean not null default false,
  user_id     uuid references auth.users(id) on delete set null,
  source      text check (source is null or char_length(source) <= 60),
  created_at  timestamptz not null default now()
);

create index page_views_created on page_views (created_at desc);
create index page_views_visitor on page_views (visitor, created_at desc);

comment on table page_views is
  'Each page the app shows, signed in or out, for the admin console''s Traffic tab. Server-only.';

alter table page_views enable row level security;
revoke all privileges on page_views from anon, authenticated;
grant all privileges on page_views to service_role;

-- ============================================================================
--  "Email me when new leagues open" (Scott, 2026-12-20).
--
--  A tick box on the first screen after sign-in and in My Account, and a "Notify me
--  when it opens" button on a closed game. OFF unless the person ticks it - nobody is
--  put on the list by signing up. It lives with the other email switches so the
--  existing unsubscribe link can turn it off (kind `site_news`), and "stop all email"
--  turns it off too.
--
--  `site_news_at`   when they last ticked it. The June 1 email goes only to people who
--                   ticked it BEFORE that June 1 - someone who signs up in July can see
--                   for themselves that leagues are open.
--  `news_sent_year` the year they were last sent the "leagues are open" email, set
--                   BEFORE it is sent, so a retried hour never mails anybody twice.
--
--  A missing row still means the three league emails are on (server/notify.js), and
--  the new column's default keeps a missing row meaning "not on the list".
-- ============================================================================

alter table notification_prefs
  add column site_news      boolean not null default false,
  add column site_news_at   timestamptz,
  add column news_sent_year integer;

comment on column notification_prefs.site_news is
  'Ticked "email me when new leagues open". Off by default; the June 1 email (server/news.js) reads it.';
