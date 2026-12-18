-- Phase 6 (security item 25): second lock on the token table. anon/authenticated already have no access to the
-- private schema at all (no USAGE, no SELECT); RLS with no policies now also blocks any role that is not the
-- table owner. record_view / record_visit / the dashboard check run SECURITY DEFINER as the owner (postgres),
-- and an owner is not subject to RLS unless FORCE is set, so the counters keep working.
alter table private.app_secrets enable row level security;
