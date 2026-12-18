-- Read-only database user for the daily backup (security items 10 + 30). Run ONCE by Huthaifa in the Supabase
-- SQL editor. Nobody invents or types a password: the database makes a random one (48 hex characters, safe inside
-- a URL) and the last result row shows the ready connection link ONCE. Huthaifa copies it straight into the GitHub
-- secret SUPABASE_DB_URL; it is not stored anywhere else (Claude never sees it).
--
-- What this user can do: READ the tables in schema public, nothing else. It cannot write, delete, sign in to the
-- dashboard, or see the private schema (where the counter token lives). If the GitHub secret ever leaks, the
-- worst case is a read of data that is mostly public anyway. To rotate: run
--   alter role backup_reader with password '<new random>';  and update the GitHub secret.
-- A table added later needs: grant select on public.<t> to backup_reader; + the same policy as below.

select set_config('app.pw', encode(extensions.gen_random_bytes(24), 'hex'), false);

do $$
declare t text;
begin
  execute format('create role backup_reader with login password %L nosuperuser nocreatedb nocreaterole noinherit',
                 current_setting('app.pw'));
  execute 'grant usage on schema public to backup_reader';
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('grant select on public.%I to backup_reader', t);
    -- RLS stays on for this user (pg_dump --enable-row-security); this policy lets it read every row, read-only
    execute format('create policy backup_reader_read on public.%I for select to backup_reader using (true)', t);
  end loop;
  execute 'grant select on all sequences in schema public to backup_reader';
end $$;

select 'postgresql://backup_reader.TODO_PROJECT_REF:' || current_setting('app.pw')
       || '@aws-1-eu-central-1.pooler.supabase.com:5432/postgres' as copy_this_link;
