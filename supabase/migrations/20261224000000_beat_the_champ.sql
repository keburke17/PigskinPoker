-- ============================================================================
--  Beat the Champ: the daily leaderboard and everybody's best score (Scott, 2026-12-22).
--
--  "I would want the highest scores to land on the leaderboard. Maybe like a top 100 ...
--  the scores will reset each day ... maybe also showing the day prior 1-2-3 scores. But
--  maybe each profile that people creates holds their highest score they've ever had in
--  the game in their trophy case."
--
--  THE SERVER DEALS AND SCORES. A hand is dealt by server/champ.js and written down
--  here; the browser sends back which cards were tapped, and the server plays the hand
--  again and works out the score. No route takes a score from a browser.
--
--  1. champ_hands - one row per hand dealt, played signed in or out. Working space, not
--     history: the hourly job deletes a hand 30 days after its deal. Nothing below
--     depends on a hand surviving.
--  2. champ_daily - one row per person per day: that day's best WINNING hand. The
--     leaderboard. A day is a calendar day in New York.
--  3. champ_bests - one row per person: the best score they ever had, win or lose.
--
--  `mine`, `champ`, `recent` and `drawn` are places in src/champ/games.js, true only for
--  that row's `version` of it. `lineup` carries names and points, so a board and a trophy
--  case still read right after the list of games changes.
--
--  NOTHING HERE BELONGS TO A LEAGUE, so none of it is the safety net's to copy.
--
--  SERVER ONLY, all three: RLS on with no policy, every browser grant revoked, and in
--  SECRETS in scripts/verify-grants.mjs in this same change. The board reaches a browser
--  through a route that shows "First L." and nothing else about anybody.
--
--  ADDITIVE. Without it the game plays exactly as before and shows no leaderboard.
--  Kyle: `npm run db:push`.
-- ============================================================================

create table champ_hands (
  -- Unguessable, so it is also the proof that a hand played signed out is yours.
  id           uuid primary key default gen_random_uuid(),
  version      int  not null,
  mine         int[] not null check (cardinality(mine) = 8),
  champ        int[] not null check (cardinality(champ) = 8),
  -- The last few deals' cards, this one first, so the next hand can leave them out.
  recent       jsonb not null default '[]'::jsonb,
  -- The steal and the redraw, written when the redraw is drawn: one draw a hand.
  give         smallint,
  take         smallint,
  drop_at      smallint,
  drawn        int,
  -- The random id a browser keeps (src/storage/previews.js), for the hourly cap.
  visitor      text check (visitor is null or char_length(visitor) between 8 and 40),
  user_id      uuid references auth.users(id) on delete cascade,
  score        numeric(5,1),
  champ_score  numeric(5,1),
  win          boolean,
  sweep        boolean,
  lineup       jsonb,
  day          date,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index champ_hands_visitor on champ_hands (visitor, created_at desc);
create index champ_hands_created on champ_hands (created_at);

create table champ_daily (
  day        date not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  score      numeric(5,1) not null,
  sweep      boolean not null default false,
  lineup     jsonb not null,
  scored_at  timestamptz not null,
  primary key (day, user_id)
);
create index champ_daily_board on champ_daily (day, score desc, scored_at);

create table champ_bests (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  score      numeric(5,1) not null,
  win        boolean not null,
  lineup     jsonb not null,
  scored_at  timestamptz not null
);

comment on table champ_hands is 'Beat the Champ hands, dealt and scored by the server. Kept 30 days. Server-only.';
comment on table champ_daily is 'Beat the Champ: each person''s best winning hand of a day - the leaderboard. Server-only.';
comment on table champ_bests is 'Beat the Champ: each person''s best score ever, for the trophy case. Server-only.';

alter table champ_hands enable row level security;
alter table champ_daily enable row level security;
alter table champ_bests enable row level security;
revoke all privileges on champ_hands, champ_daily, champ_bests from anon, authenticated;
grant all privileges on champ_hands, champ_daily, champ_bests to service_role;

-- The Traffic tab counts the game as a page of its own, not as "other".
alter table page_views drop constraint page_views_page_check;
alter table page_views add constraint page_views_page_check
  check (page in ('home', 'league', 'join', 'admin', 'champ', 'other'));
