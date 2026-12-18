-- Policies rewritten with (select auth.jwt()) so Postgres evaluates the JWT once per query (advisor 0003).
drop policy numbers_public_read on public.numbers;
drop policy numbers_admin_insert on public.numbers;
drop policy numbers_admin_update on public.numbers;
drop policy numbers_admin_delete on public.numbers;
drop policy offers_public_read on public.offers;
drop policy offers_admin_insert on public.offers;
drop policy offers_admin_update on public.offers;
drop policy offers_admin_delete on public.offers;
drop policy offer_items_public_read on public.offer_items;
drop policy offer_items_admin_insert on public.offer_items;
drop policy offer_items_admin_update on public.offer_items;
drop policy offer_items_admin_delete on public.offer_items;
drop policy settings_public_read on public.settings;
drop policy settings_admin_update on public.settings;
drop policy audit_admin_read on public.admin_audit_log;
drop policy views_admin_read on public.number_views_daily;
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
