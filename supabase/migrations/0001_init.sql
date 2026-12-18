-- عالم الأرقام المميزة: data model (copied from the base project, 18 Dec 2026)
-- Security items 2, 8, 27, 28: RLS on every table from the moment it is created; visitors read only
-- what the public site shows; every write needs the admin role (set in auth app_metadata, which only the
-- service role / SQL can change, never the user). Admin edits are logged by a trigger (item 7).
-- VIP-ready: stable uuid ids, `status` is text with a check list we can extend (e.g. 'auction'),
-- auctions / wanted alerts / sales become new tables pointing at numbers.id later. Not built now.

-- ───────────── helpers ─────────────
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ───────────── numbers ─────────────
create table public.numbers (
  id               uuid primary key default gen_random_uuid(),
  msisdn           text not null unique check (msisdn ~ '^07[0-9]{9}$'),
  network          text not null default 'asiacell' check (network in ('zain', 'asiacell', 'korek')),
  price            bigint check (price is null or price between 1000 and 100000000000),
  price_on_request boolean not null default false,
  pattern          text not null default 'regular' check (pattern in ('vip', 'repeated', 'sequence', 'regular')),
  pattern_override text check (pattern_override in ('vip', 'repeated', 'sequence', 'regular')),
  tier_override    text check (tier_override in ('gold', 'platinum', 'diamond')),
  status           text not null default 'available' check (status in ('available', 'reserved', 'sold', 'hidden')),
  is_featured      boolean not null default false,
  featured_order   integer,
  view_count       integer not null default 0 check (view_count >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
comment on column public.numbers.price is 'IQD, whole number. NULL = no price yet (never guessed).';
comment on column public.numbers.status is 'available / reserved / sold / hidden. Extend the check list for VIP features (e.g. auction).';
create index numbers_status_idx on public.numbers (status);
create index numbers_featured_idx on public.numbers (featured_order) where is_featured;
create index numbers_created_idx on public.numbers (created_at desc);
create trigger numbers_touch before update on public.numbers for each row execute function private.touch_updated_at();
alter table public.numbers enable row level security;

-- ───────────── offers: one main number + free gift number(s) ─────────────
create table public.offers (
  id             uuid primary key default gen_random_uuid(),
  main_number_id uuid not null references public.numbers (id) on delete cascade,
  title          text check (char_length(title) <= 120),
  note           text check (char_length(note) <= 500),
  is_active      boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
-- a number carries at most one live offer
create unique index offers_one_active_per_number on public.offers (main_number_id) where is_active;
create trigger offers_touch before update on public.offers for each row execute function private.touch_updated_at();
alter table public.offers enable row level security;

create table public.offer_items (
  id              uuid primary key default gen_random_uuid(),
  offer_id        uuid not null references public.offers (id) on delete cascade,
  bonus_number_id uuid references public.numbers (id) on delete cascade,   -- gift from our own list
  bonus_msisdn    text check (bonus_msisdn ~ '^07[0-9]{9}$'),              -- gift outside the list
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  check ((bonus_number_id is null) <> (bonus_msisdn is null))
);
create index offer_items_offer_idx on public.offer_items (offer_id);
-- a gift number from the list belongs to one offer only (it is held with that offer)
create unique index offer_items_one_offer_per_gift on public.offer_items (bonus_number_id) where bonus_number_id is not null;
alter table public.offer_items enable row level security;

-- ───────────── settings (one row) ─────────────
create table public.settings (
  id              boolean primary key default true check (id),
  whatsapp        text not null default '9640000000000' /* TODO: the company's WhatsApp */ check (whatsapp ~ '^964[0-9]{10}$'),
  tier_thresholds jsonb,          -- empty until real prices arrive; then {"gold":…, "platinum":…, "diamond":…} or the 12 levels
  new_days        integer not null default 14 check (new_days between 1 and 90),  -- «وصل حديثاً» window
  about_text      text check (char_length(about_text) <= 5000),
  contact_links   jsonb,
  updated_at      timestamptz not null default now()
);
create trigger settings_touch before update on public.settings for each row execute function private.touch_updated_at();
alter table public.settings enable row level security;
insert into public.settings (id) values (true);

-- ───────────── admin audit log (who changed what, old → new, when) ─────────────
create table public.admin_audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  actor_email text,
  action      text not null check (action in ('insert', 'update', 'delete')),
  table_name  text not null,
  row_id      uuid,
  msisdn      text,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index admin_audit_log_created_idx on public.admin_audit_log (created_at desc);
alter table public.admin_audit_log enable row level security;

create or replace function private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  rec jsonb := to_jsonb(coalesce(new, old));
begin
  -- skip pure view-counter bumps so the log stays readable
  if tg_op = 'UPDATE' and tg_table_name = 'numbers'
     and (to_jsonb(new) - 'view_count' - 'updated_at') = (to_jsonb(old) - 'view_count' - 'updated_at') then
    return new;
  end if;
  insert into public.admin_audit_log (actor_id, actor_email, action, table_name, row_id, msisdn, old_data, new_data)
  values (
    auth.uid(),
    auth.jwt() ->> 'email',
    lower(tg_op),
    tg_table_name,
    case when tg_table_name = 'settings' then null else (rec ->> 'id')::uuid end,
    rec ->> 'msisdn',
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;
revoke all on function private.audit() from public, anon, authenticated;

create trigger numbers_audit after insert or update or delete on public.numbers for each row execute function private.audit();
create trigger offers_audit after insert or update or delete on public.offers for each row execute function private.audit();
create trigger offer_items_audit after insert or update or delete on public.offer_items for each row execute function private.audit();
create trigger settings_audit after update on public.settings for each row execute function private.audit();

-- ───────────── views per number per day (most viewed) ─────────────
create table public.number_views_daily (
  number_id uuid not null references public.numbers (id) on delete cascade,
  day       date not null default current_date,
  views     integer not null default 0 check (views >= 0),
  primary key (number_id, day)
);
alter table public.number_views_daily enable row level security;

-- ───────────── privileges: least privilege first, RLS second ─────────────
revoke all on all tables in schema public from anon, authenticated;
grant select on public.numbers, public.offers, public.offer_items, public.settings to anon, authenticated;
grant insert, update, delete on public.numbers, public.offers, public.offer_items to authenticated;
grant update on public.settings to authenticated;
grant select on public.admin_audit_log, public.number_views_daily to authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- ───────────── RLS policies ─────────────
-- admin = app_metadata.role 'admin' (only SQL / service role can set app_metadata; users cannot)

-- numbers: everyone sees every number except hidden ones (sold stay visible with their badge)
create policy numbers_public_read on public.numbers for select to anon, authenticated
  using (status <> 'hidden' or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy numbers_admin_insert on public.numbers for insert to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy numbers_admin_update on public.numbers for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy numbers_admin_delete on public.numbers for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- offers: visible only while active AND the main number is still available (hides itself when sold/reserved)
create policy offers_public_read on public.offers for select to anon, authenticated
  using (
    (is_active and exists (select 1 from public.numbers n where n.id = main_number_id and n.status = 'available'))
    or ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );
create policy offers_admin_insert on public.offers for insert to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy offers_admin_update on public.offers for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy offers_admin_delete on public.offers for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- offer items: visible when their offer is visible (the offers policy above applies inside the subquery)
create policy offer_items_public_read on public.offer_items for select to anon, authenticated
  using (exists (select 1 from public.offers o where o.id = offer_id));
create policy offer_items_admin_insert on public.offer_items for insert to authenticated
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy offer_items_admin_update on public.offer_items for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy offer_items_admin_delete on public.offer_items for delete to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- settings: public read (WhatsApp number, tier thresholds), admin update
create policy settings_public_read on public.settings for select to anon, authenticated using (true);
create policy settings_admin_update on public.settings for update to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- audit log + view counts: admin read only; writes come from triggers / server functions, never from visitors
create policy audit_admin_read on public.admin_audit_log for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
create policy views_admin_read on public.number_views_daily for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
