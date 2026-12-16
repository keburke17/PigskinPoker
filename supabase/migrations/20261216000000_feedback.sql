-- ============================================================================
--  feedback - what players send from the Feedback button.
--
--  Scott, 2026-12-15, for opening the Weekly to public testers: a button in the
--  bottom-right corner of every screen, two topics (Game issue / General), up to 500
--  characters. The league, week, screen and phone-or-computer go with it so a short
--  note is enough to find the problem. It lands in the admin console's Feedback tab.
--
--  SERVER ONLY, like `league_alerts` and `admin_actions`: RLS on with no policy, every
--  browser grant revoked, and listed in SECRETS in scripts/verify-grants.mjs in this same
--  change, because hosted Supabase grants ALL to `anon` on every new table
--  (20260818020000_revoke_default_grants.sql). Written by server/feedback.js
--  (sendFeedback), read by the same file for the site admins.
-- ============================================================================

create table feedback (
  id          uuid primary key default gen_random_uuid(),
  -- Kept when the account goes, so a note is not lost with its sender.
  user_id     uuid references auth.users(id) on delete set null,
  -- Null on the homepage, or if the league is deleted later.
  league_id   uuid references leagues(id) on delete set null,
  topic       text not null check (topic in ('game', 'general')),
  body        text not null check (char_length(body) between 1 and 500),
  -- Where they were: "My Team", "Week 15", "phone". Short labels, written by the app.
  screen      text check (screen is null or char_length(screen) <= 40),
  week_label  text check (week_label is null or char_length(week_label) <= 40),
  device      text check (device is null or device in ('phone', 'computer')),
  created_at  timestamptz not null default now(),
  done_at     timestamptz,
  done_by     text
);

create index feedback_new on feedback (created_at desc) where done_at is null;
create index feedback_user on feedback (user_id, created_at desc);

comment on table feedback is
  'Notes sent from the Feedback button, read in the admin console. Server-only.';

alter table feedback enable row level security;
revoke all privileges on feedback from anon, authenticated;
grant all privileges on feedback to service_role;
