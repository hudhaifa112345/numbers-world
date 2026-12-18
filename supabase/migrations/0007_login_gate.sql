-- Phase 7 (28 Nov 2026): exact limit on dashboard sign-in attempts (security item 11).
-- Testing found the Cloudflare rate-limit binding is approximate (it is per location and eventually consistent:
-- 40 fast tries got only 2 refusals). This gate is exact and sits beside it:
--   • at most 10 attempts per email and 30 per IP in any 15 minutes (sign-in + "forgot password" together).
-- The worker sends only SHA-256 hashes of the email and the IP (no address or email is stored), plus the same
-- secret token as the counters (private.app_secrets 'view_token'), so nobody can call it from the public URL.
-- Old rows are deleted on every call, so the table stays tiny.

create table if not exists private.login_attempts (
  id  bigint      generated always as identity primary key,
  key text        not null check (key ~ '^[ei]:[0-9a-f]{64}$'),
  at  timestamptz not null default now()
);
create index if not exists login_attempts_key_at on private.login_attempts (key, at);
alter table private.login_attempts enable row level security;   -- no policies: nobody reads it from outside
revoke all on private.login_attempts from public, anon, authenticated;

create or replace function public.login_gate(p_email_key text, p_ip_key text, p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or p_email_key !~ '^e:[0-9a-f]{64}$' or p_ip_key !~ '^i:[0-9a-f]{64}$' then
    return false;
  end if;
  if not exists (select 1 from private.app_secrets s where s.name = 'view_token' and s.value = p_token) then
    return false;
  end if;
  -- one at a time per email and per IP, so a parallel burst cannot slip past the count
  perform pg_advisory_xact_lock(hashtext(p_email_key));
  perform pg_advisory_xact_lock(hashtext(p_ip_key));
  delete from private.login_attempts where at < now() - interval '15 minutes';
  if (select count(*) from private.login_attempts where key = p_email_key) >= 10
     or (select count(*) from private.login_attempts where key = p_ip_key) >= 30 then
    return false;
  end if;
  insert into private.login_attempts (key) values (p_email_key), (p_ip_key);
  return true;
end $$;

revoke all on function public.login_gate(text, text, text) from public, authenticated;
grant execute on function public.login_gate(text, text, text) to anon;
comment on function public.login_gate(text, text, text) is 'Called only by the worker before a sign-in / reset email (token-checked). 10 tries per email, 30 per IP, per 15 minutes.';
