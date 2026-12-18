// Restore check for the daily backup (security item 30).
// Rebuilds the database from scratch in a throw-away Postgres 17 (PGlite, runs inside Node, nothing installed):
//   1. small stand-ins for what Supabase provides (roles anon/authenticated/service_role, auth.jwt(), auth.uid())
//   2. our schema from git: supabase/migrations/*.sql in order
//   3. the backup's data (pg_dump --data-only --column-inserts of schema public)
//   4. every table's row count must equal the count taken from the live database at backup time
// Exit code 0 = the backup restores fully; anything else = the backup is NOT trustworthy (the workflow fails).
//
// Usage: node scripts/restore-check.mjs <data.sql> <counts.json>
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const [dumpPath, countsPath] = process.argv.slice(2);
if (!dumpPath || !countsPath) {
  console.error('usage: node scripts/restore-check.mjs <data.sql> <counts.json>');
  process.exit(2);
}

const SUPABASE_STANDINS = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
  end $$;
  create schema if not exists auth;
  create schema if not exists extensions;
  create or replace function auth.jwt() returns jsonb language sql stable as
    $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
  create or replace function auth.uid() returns uuid language sql stable as
    $f$ select nullif(auth.jwt() ->> 'sub', '')::uuid $f$;
`;

/** pg_dump output is written for psql: drop psql-only lines (\\restrict, \\unrestrict, \\connect …) */
const forExec = (sql) => sql.split('\n').filter((l) => !l.startsWith('\\')).join('\n');

const db = new PGlite();
try {
  await db.exec(SUPABASE_STANDINS);

  const dir = 'supabase/migrations';
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) await db.exec(readFileSync(join(dir, f), 'utf8'));
  console.log(`schema: ${files.length} migrations applied`);

  // migrations seed a default settings row: empty every table first, the backup brings its own rows
  await db.exec(`do $$ declare t text; begin
    for t in select tablename from pg_tables where schemaname = 'public' loop
      execute format('truncate table public.%I cascade', t);
    end loop; end $$;`);
  // the audit trigger must not fire while old rows are put back (they already carry who/when)
  await db.exec('set session_replication_role = replica;');
  await db.exec(forExec(readFileSync(dumpPath, 'utf8')));
  await db.exec('set session_replication_role = origin;');

  const expected = JSON.parse(readFileSync(countsPath, 'utf8'));
  const tables = Object.keys(expected);
  if (!tables.length) throw new Error('counts file is empty');
  let bad = 0;
  for (const t of tables) {
    if (!/^[a-z_]+$/.test(t)) throw new Error(`odd table name in counts: ${t}`);
    const { rows } = await db.query(`select count(*)::int as n from public.${t}`);
    const got = rows[0].n, want = Number(expected[t]);
    const ok = got === want;
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${t}: restored ${got}, live ${want}`);
  }
  if (bad) throw new Error(`${bad} table(s) did not restore fully`);
  console.log('restore check passed: the backup rebuilds the whole database');
} catch (e) {
  console.error('restore check FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
