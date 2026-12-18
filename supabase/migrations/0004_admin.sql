-- Phase 5 (28 Nov 2026): what the dashboard needs.
-- Every admin function here is SECURITY INVOKER: it runs as the signed-in admin, so the RLS policies from 0001
-- still decide (a non-admin token changes nothing) and the audit trigger records who did it (security items 2, 7, 28).
-- Each one also refuses early with a clear error when the caller is not the admin.
-- Inputs are validated again here (the worker validates first with zod): fixed shapes, fixed words, size caps.

-- ───────────── site visits per day (cookie-free, contract item 14) ─────────────
-- One row per Baghdad day. The browser sends one ping per tab session (sessionStorage), no id, no IP, no cookie.
create table if not exists public.site_visits_daily (
  day    date primary key,
  visits integer not null default 0 check (visits >= 0)
);
alter table public.site_visits_daily enable row level security;
revoke all on public.site_visits_daily from anon, authenticated;
grant select on public.site_visits_daily to authenticated;
create policy visits_admin_read on public.site_visits_daily for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- same pattern as record_view: only the worker knows the token (Wrangler secret VIEW_TOKEN)
create or replace function public.record_visit(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or not exists (select 1 from private.app_secrets s where s.name = 'view_token' and s.value = p_token) then
    return;
  end if;
  insert into public.site_visits_daily as d (day, visits)
  values ((now() at time zone 'Asia/Baghdad')::date, 1)
  on conflict (day) do update set visits = d.visits + 1 where d.visits < 10000000;
end $$;
revoke all on function public.record_visit(text) from public;
grant execute on function public.record_visit(text) to anon, authenticated;
comment on function public.record_visit(text) is 'Called only by the worker /api/visit (token-checked). +1 visit for today, Baghdad date.';

-- ───────────── helper used by every admin function ─────────────
create or replace function public.admin_guard()
returns void
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'not_admin' using errcode = '42501';
  end if;
end $$;

-- ───────────── «أرقام مختارة»: the owner's picks in his order ─────────────
create or replace function public.admin_set_featured(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.admin_guard();
  p_ids := coalesce(p_ids, '{}');
  if cardinality(p_ids) > 60 then raise exception 'too_many' using errcode = 'P0001'; end if;
  update public.numbers set is_featured = false, featured_order = null
    where is_featured and not (id = any (p_ids));
  update public.numbers n set is_featured = true, featured_order = x.ord
    from unnest(p_ids) with ordinality as x(id, ord)
    where n.id = x.id and (not n.is_featured or n.featured_order is distinct from x.ord::int);
end $$;

-- ───────────── offers: one main number + one gift number (owner's rule) ─────────────
-- p_id null = new offer. The gift may be one of our numbers or any Zain number outside the list.
create or replace function public.admin_save_offer(p_id uuid, p_main text, p_gift text, p_title text, p_active boolean)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_main uuid;
  v_gift uuid;
  v_id uuid := p_id;
begin
  perform public.admin_guard();
  if p_main !~ '^077[0-9]{8}$' or p_gift !~ '^077[0-9]{8}$' then raise exception 'bad_number' using errcode = 'P0001'; end if;
  if p_main = p_gift then raise exception 'gift_same' using errcode = 'P0001'; end if;
  if p_title is not null and char_length(p_title) > 120 then raise exception 'bad_title' using errcode = 'P0001'; end if;
  select id into v_main from public.numbers where msisdn = p_main;
  if v_main is null then raise exception 'main_missing' using errcode = 'P0001'; end if;
  select id into v_gift from public.numbers where msisdn = p_gift;
  -- the main number must not already carry another live offer
  if coalesce(p_active, true) and exists (
    select 1 from public.offers o where o.main_number_id = v_main and o.is_active and o.id is distinct from v_id
  ) then raise exception 'main_taken' using errcode = 'P0001'; end if;
  -- a gift from our list belongs to one offer only, and cannot be the main number of another offer
  if v_gift is not null and exists (
    select 1 from public.offer_items i where i.bonus_number_id = v_gift and i.offer_id is distinct from v_id
  ) then raise exception 'gift_taken' using errcode = 'P0001'; end if;
  if v_gift is not null and exists (
    select 1 from public.offers o where o.main_number_id = v_gift and o.is_active and o.id is distinct from v_id
  ) then raise exception 'gift_is_main' using errcode = 'P0001'; end if;

  if v_id is null then
    insert into public.offers (main_number_id, title, is_active, sort_order)
    values (v_main, nullif(btrim(p_title), ''), coalesce(p_active, true),
            coalesce((select max(sort_order) + 1 from public.offers), 1))
    returning id into v_id;
  else
    update public.offers set main_number_id = v_main, title = nullif(btrim(p_title), ''), is_active = coalesce(p_active, true)
      where id = v_id;
    if not found then raise exception 'offer_missing' using errcode = 'P0001'; end if;
    delete from public.offer_items where offer_id = v_id;
  end if;
  insert into public.offer_items (offer_id, bonus_number_id, bonus_msisdn, sort_order)
  values (v_id, v_gift, case when v_gift is null then p_gift end, 1);
  return v_id;
end $$;

-- ───────────── bulk import of numbers (same rules as scripts/import.ts) ─────────────
-- rows: [{"msisdn":"0788…","price":1500000|null,"por":false,"pattern":"vip"}]
-- Existing numbers keep their status; a price is only replaced when the file has one (never wiped, never guessed).
create or replace function public.admin_import_numbers(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_added int;
  v_updated int;
begin
  perform public.admin_guard();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then
    raise exception 'bad_rows' using errcode = 'P0001';
  end if;
  with src as (
    select * from jsonb_to_recordset(p_rows) as x(msisdn text, price bigint, por boolean, pattern text)
  ), up as (
    insert into public.numbers (msisdn, price, price_on_request, pattern)
    select msisdn, price, coalesce(por, false), pattern from src
    on conflict (msisdn) do update set
      price = coalesce(excluded.price, public.numbers.price),
      price_on_request = case when excluded.price is not null then false
                              when excluded.price_on_request then true
                              else public.numbers.price_on_request end,
      pattern = excluded.pattern
    where public.numbers.price is distinct from coalesce(excluded.price, public.numbers.price)
       or public.numbers.price_on_request is distinct from (case when excluded.price is not null then false
                              when excluded.price_on_request then true else public.numbers.price_on_request end)
       or public.numbers.pattern is distinct from excluded.pattern
    returning (xmax = 0) as added
  )
  select count(*) filter (where added), count(*) filter (where not added) into v_added, v_updated from up;
  return jsonb_build_object('added', v_added, 'updated', v_updated);
end $$;

-- ───────────── bulk import of offers: main number, then its gift number ─────────────
-- rows: [{"main":"0788…","gift":"0789…"}]. An offer for a main number replaces that number's old offer.
-- Mains missing from our list are returned (not added).
create or replace function public.admin_import_offers(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_added int;
  v_missing jsonb;
begin
  perform public.admin_guard();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'bad_rows' using errcode = 'P0001';
  end if;
  -- keep only well-formed rows, with their order (no temp table: the admin role needs no extra rights)
  select coalesce(jsonb_agg(jsonb_build_object('main', x.main, 'gift', x.gift, 'ord', x.ord) order by x.ord), '[]')
    into p_rows
    from jsonb_to_recordset(p_rows) with ordinality as x(main text, gift text, ord bigint)
    where x.main ~ '^077[0-9]{8}$' and x.gift ~ '^077[0-9]{8}$' and x.main <> x.gift;
  select coalesce(jsonb_agg(i.main), '[]') into v_missing
    from jsonb_to_recordset(p_rows) as i(main text, gift text, ord int)
    where not exists (select 1 from public.numbers n where n.msisdn = i.main);
  delete from public.offers o using public.numbers n, jsonb_to_recordset(p_rows) as i(main text, gift text, ord int)
    where o.main_number_id = n.id and n.msisdn = i.main;
  -- a gift from our list leaves any older offer it was attached to
  delete from public.offer_items oi using public.numbers g, jsonb_to_recordset(p_rows) as i(main text, gift text, ord int)
    where oi.bonus_number_id = g.id and g.msisdn = i.gift;
  insert into public.offers (main_number_id, sort_order)
    select n.id, i.ord from jsonb_to_recordset(p_rows) as i(main text, gift text, ord int)
    join public.numbers n on n.msisdn = i.main;
  get diagnostics v_added = row_count;
  insert into public.offer_items (offer_id, bonus_number_id, bonus_msisdn, sort_order)
    select o.id, gn.id, case when gn.id is null then i.gift end, 1
    from jsonb_to_recordset(p_rows) as i(main text, gift text, ord int)
    join public.numbers n on n.msisdn = i.main
    join public.offers o on o.main_number_id = n.id and o.is_active
    left join public.numbers gn on gn.msisdn = i.gift;
  -- an older offer whose only gift just moved to a new offer has nothing left to give: remove it
  delete from public.offers o where not exists (select 1 from public.offer_items it where it.offer_id = o.id);
  return jsonb_build_object('added', v_added, 'missing', v_missing);
end $$;

-- ───────────── stats for the dashboard: visits, views, most viewed ─────────────
create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Baghdad')::date;
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'today', v_today,
    'visits', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'n', d.visits) order by d.day)
                        from public.site_visits_daily d where d.day > v_today - 30), '[]'),
    'views', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'n', x.n) order by x.day)
                       from (select v.day, sum(v.views)::int as n from public.number_views_daily v
                             where v.day > v_today - 30 group by v.day) x), '[]'),
    'top', coalesce((select jsonb_agg(jsonb_build_object('msisdn', t.msisdn, 'status', t.status, 'month', t.month, 'week', t.week) order by t.month desc, t.msisdn)
                     from (select n.msisdn, n.status,
                                  sum(v.views)::int as month,
                                  coalesce(sum(v.views) filter (where v.day > v_today - 7), 0)::int as week
                           from public.number_views_daily v join public.numbers n on n.id = v.number_id
                           where v.day > v_today - 30
                           group by n.msisdn, n.status
                           order by month desc, n.msisdn
                           limit 20) t), '[]')
  );
end $$;

-- ───────────── who may call what ─────────────
revoke all on function public.admin_guard() from public, anon;
revoke all on function public.admin_set_featured(uuid[]) from public, anon;
revoke all on function public.admin_save_offer(uuid, text, text, text, boolean) from public, anon;
revoke all on function public.admin_import_numbers(jsonb) from public, anon;
revoke all on function public.admin_import_offers(jsonb) from public, anon;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_guard() to authenticated;
grant execute on function public.admin_set_featured(uuid[]) to authenticated;
grant execute on function public.admin_save_offer(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.admin_import_numbers(jsonb) to authenticated;
grant execute on function public.admin_import_offers(jsonb) to authenticated;
grant execute on function public.admin_stats() to authenticated;
