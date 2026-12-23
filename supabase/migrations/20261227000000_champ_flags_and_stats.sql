-- ============================================================================
--  Beat the Champ: usernames to look at, and how the game is going (Scott, 2026-12-23).
--
--  "if something does squeak by that the game doesnt catch is there a way for it to
--  potentially be flagged" - and - "the amount of people that are playing the amount of
--  people that have won versus lost".
--
--  1. champ_names.flag - why a name the word list let through still looks doubtful
--     (usernameDoubt in src/champ/username.js). Null is a name nobody need look at: never
--     flagged, or an admin said it is fine. A flagged name IS on the board meanwhile.
--  2. champ_names_list - what the admin console reads: every name with its best win.
--  3. champ_usage - the numbers, added up here so that no page ever has to fetch the hands
--     one by one. It counts what champ_hands holds, which is 30 days.
--
--  Nothing here belongs to a league. SERVER ONLY.  Kyle: `npm run db:push`.
-- ============================================================================

alter table champ_names add column flag text;
create index champ_names_flagged on champ_names (updated_at) where flag is not null;
create index champ_names_newest on champ_names (updated_at desc);

create view champ_names_list with (security_invoker = true) as
  select n.name, n.name_key, n.flag, n.updated_at, a.score, a.scored_at
    from champ_names n left join champ_all_time a using (user_id);
revoke all privileges on champ_names_list from anon, authenticated;
grant select on champ_names_list to service_role;

-- A player is a device (the random id a browser keeps), or the account when there is none.
-- The site admins, and every device one of them has finished a hand on, are left out. It
-- runs as its owner only to turn site_admins' emails into accounts; nothing about anybody
-- comes back, only totals.
-- Each player's day is added up first and once, so everything after it reads a far
-- shorter list than the hands themselves.
create function champ_usage(p_today date) returns jsonb
language sql stable security definer set search_path = public as $$
  with admins as materialized (
    select u.id from auth.users u join site_admins a on a.email = lower(u.email)
  ),
  theirs as (
    select distinct visitor from champ_hands where user_id in (select id from admins) and visitor is not null
  ),
  person_day as materialized (
    select coalesce(h.visitor, h.user_id::text) as who,
           coalesce(h.day, (h.created_at at time zone 'America/New_York')::date) as day,
           count(*) filter (where h.finished_at is not null) as played,
           count(*) filter (where h.win) as won,
           count(*) filter (where h.sweep) as sweeps,
           count(*) filter (where h.finished_at is null) as unfinished,
           sum(h.score) as score, sum(h.champ_score) as champ_score
      from champ_hands h left join theirs t on t.visitor = h.visitor
     where t.visitor is null and (h.user_id is null or h.user_id not in (select id from admins))
     group by 1, 2
  ),
  spans(span, since) as (values ('today', p_today), ('week', p_today - 6), ('month', p_today - 29)),
  person as materialized (
    select s.span, d.who, sum(d.played) as played, sum(d.won) as won, sum(d.sweeps) as sweeps, sum(d.unfinished) as unfinished,
           sum(d.score) as score, sum(d.champ_score) as champ_score, count(*) filter (where d.played > 0) as days
      from spans s join person_day d on d.day >= s.since
     group by s.span, d.who
  ),
  sums as (
    select s.span, jsonb_build_object(
      'players',    count(p.who) filter (where p.played > 0),
      'winners',    count(p.who) filter (where p.won > 0),
      'back',       count(p.who) filter (where p.days > 1),
      'played',     coalesce(sum(p.played), 0),
      'won',        coalesce(sum(p.won), 0),
      'lost',       coalesce(sum(p.played - p.won), 0),
      'sweeps',     coalesce(sum(p.sweeps), 0),
      'unfinished', coalesce(sum(p.unfinished), 0),
      'score',      round(sum(p.score) / nullif(sum(p.played), 0), 1),
      'champScore', round(sum(p.champ_score) / nullif(sum(p.played), 0), 1)) as v
      from spans s left join person p on p.span = s.span
     group by s.span
  ),
  days as (
    select day, count(who) as players, sum(played) as played, sum(won) as won
      from person_day where played > 0 and day >= p_today - 13 group by day
  )
  select jsonb_build_object(
    'spans', (select jsonb_object_agg(span, v) from sums),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'players', players, 'played', played, 'won', won, 'lost', played - won)
                                        order by day desc), '[]') from days));
$$;
revoke all on function champ_usage(date) from public, anon, authenticated;
grant execute on function champ_usage(date) to service_role;
