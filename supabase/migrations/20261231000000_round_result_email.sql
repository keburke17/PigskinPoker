-- Grab Bag - Playoffs: the email that says how your round finished - through, out and in
-- which place, or champion (Scott, 2026-12-30, OQ-55). One more kind of message in the
-- send log. It has no switch of its own: it goes with the roster email, and stopping one
-- stops both. Until this is applied the email is not queued and everything else works.
alter table notifications drop constraint notifications_kind_check;
alter table notifications
  add constraint notifications_kind_check
  check (kind in ('week_dealt', 'scheme_reminder', 'schemes_processed', 'round_result'));
