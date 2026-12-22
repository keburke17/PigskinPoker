-- ============================================================================
--  Beat the Champ: usernames, and the all-time top ten (Scott, 2026-12-22).
--
--  "an all time leaderboard with the top 10 players scores that stay always until someone
--  else beats out their score ... when people upload their score to the leaderboard, they
--  punch in a username" - because "Steve S." could be a great many people.
--
--  1. champ_names - one username per person, unique whatever its capitals, spaces, dashes
--     or underscores (`name_key`). Picking one is what puts somebody on the boards: until
--     then their wins are kept but shown to nobody. The rules are src/champ/username.js.
--  2. champ_all_time - each person's best WINNING hand ever. champ_bests cannot serve: it
--     keeps losses too, and a loss never makes a board.
--  3. Two views joining a score to its username, so a place is counted only among people
--     who are on the board.
--
--  NOTHING HERE BELONGS TO A LEAGUE, so none of it is the safety net's to copy.
--  SERVER ONLY, tables and views, and in SECRETS in scripts/verify-grants.mjs.
--  Goes with 20261224000000_beat_the_champ.sql.  Kyle: `npm run db:push`.
-- ============================================================================

create table champ_names (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 3 and 15),
  name_key    text not null unique,
  updated_at  timestamptz not null default now()
);

create table champ_all_time (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  score      numeric(5,1) not null,
  sweep      boolean not null default false,
  lineup     jsonb not null,
  scored_at  timestamptz not null
);
create index champ_all_time_board on champ_all_time (score desc, scored_at);

-- Wins posted before this existed.
insert into champ_all_time (user_id, score, sweep, lineup, scored_at)
  select distinct on (user_id) user_id, score, sweep, lineup, scored_at
    from champ_daily order by user_id, score desc, scored_at;

create view champ_daily_named with (security_invoker = true) as
  select d.day, d.user_id, n.name, d.score, d.sweep, d.lineup, d.scored_at
    from champ_daily d join champ_names n using (user_id);
create view champ_all_time_named with (security_invoker = true) as
  select a.user_id, n.name, a.score, a.sweep, a.lineup, a.scored_at
    from champ_all_time a join champ_names n using (user_id);

comment on table champ_names is 'Beat the Champ usernames, one a person. Having one puts you on the boards. Server-only.';
comment on table champ_all_time is 'Beat the Champ: each person''s best winning hand ever - the all-time top ten. Server-only.';

alter table champ_names enable row level security;
alter table champ_all_time enable row level security;
revoke all privileges on champ_names, champ_all_time, champ_daily_named, champ_all_time_named from anon, authenticated;
grant all privileges on champ_names, champ_all_time to service_role;
grant select on champ_daily_named, champ_all_time_named to service_role;
