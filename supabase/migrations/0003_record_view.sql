-- Phase 4 (28 Nov 2026): view counter for «الأكثر مشاهدة» (contract item 14).
-- Visitors still cannot write any table. The worker's /api/view (origin check + per-IP limit) calls ONE narrow
-- function that adds 1 to today's count of one existing, visible number. The function also requires a token that
-- only the worker knows (Wrangler secret VIEW_TOKEN), so calling it straight from the public Supabase URL does
-- nothing. The token VALUE is never in git: it is set once with SQL, then the same value goes to Wrangler.
-- numbers.view_count is not bumped (that would touch updated_at on every view); the dashboard sums the days.

create table if not exists private.app_secrets (
  name  text primary key,
  value text not null check (char_length(value) >= 32)
);
revoke all on private.app_secrets from public, anon, authenticated;

create or replace function public.record_view(p_msisdn text, p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_token is null or p_msisdn is null or p_msisdn !~ '^07[0-9]{9}$' then
    return;
  end if;
  if not exists (select 1 from private.app_secrets s where s.name = 'view_token' and s.value = p_token) then
    return;
  end if;
  select n.id into v_id from public.numbers n where n.msisdn = p_msisdn and n.status <> 'hidden';
  if v_id is null then
    return;
  end if;
  insert into public.number_views_daily as d (number_id, day, views)
  values (v_id, (now() at time zone 'Asia/Baghdad')::date, 1)
  on conflict (number_id, day) do update
    set views = d.views + 1
    where d.views < 1000000;   -- a ceiling so a runaway loop can't overflow
end $$;

revoke all on function public.record_view(text, text) from public;
grant execute on function public.record_view(text, text) to anon, authenticated;
comment on function public.record_view(text, text) is 'Called only by the worker /api/view (token-checked). +1 view for today, Baghdad date.';
