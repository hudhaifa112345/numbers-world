// Build step: read the published numbers and settings from Supabase and write src/data/numbers.json,
// which the static pages are built from. Uses only the PUBLIC (publishable) key: RLS decides what is visible
// (hidden numbers never come back).
// Runs before every `npm run build`. If Supabase cannot be reached the build stops (no stale deploy by accident);
// `npm run build:offline` builds from the last saved snapshot instead.
import { existsSync, writeFileSync } from 'node:fs';
import { highlight } from '../src/lib/pattern.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const URL = process.env.PUBLIC_SUPABASE_URL;
const KEY = process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!URL || !KEY) {
  console.error('pull-data: PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_PUBLISHABLE_KEY missing (.env). Use `npm run build:offline` to build from the saved snapshot.');
  process.exit(1);
}

async function get<T>(path: string, from = 0, to = 999): Promise<T[]> {
  const res = await fetch(`${URL}/rest/v1/${path}`, {
    headers: { apikey: KEY!, Accept: 'application/json', Range: `${from}-${to}`, 'Range-Unit': 'items' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`pull-data: ${path.split('?')[0]} → HTTP ${res.status}`);
  return res.json() as Promise<T[]>;
}
async function getAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await get<T>(path, from, from + 999);
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

interface DbNumber {
  id: string; msisdn: string; network: string; price: number | null; price_on_request: boolean;
  pattern: string; pattern_override: string | null; status: string;
  is_featured: boolean; featured_order: number | null; created_at: string;
}
interface DbSettings { whatsapp: string; new_days: number }

const [numbers, settingsRows] = await Promise.all([
  getAll<DbNumber>('numbers?select=id,msisdn,network,price,price_on_request,pattern,pattern_override,status,is_featured,featured_order,created_at&order=created_at.asc,msisdn.asc'),
  get<DbSettings>('settings?select=whatsapp,new_days'),
]);
if (!numbers.length) throw new Error('pull-data: Supabase returned no numbers. Refusing to build an empty site.');
const settings = settingsRows[0] ?? { whatsapp: '9647711667730', new_days: 14 };

// «وصل حديثاً»: added within the last `new_days` days, but never the first big import (that is the starting catalogue)
const firstDay = Math.min(...numbers.map((n) => Date.parse(n.created_at)));
const since = Date.now() - settings.new_days * 86400000;
const isNew = (n: DbNumber) => { const t = Date.parse(n.created_at); return t >= since && t > firstDay + 86400000; };

const known = new Set(['available', 'reserved', 'sold']);
const out = {
  generated: new Date().toISOString(),
  source: 'supabase',
  settings: { whatsapp: settings.whatsapp },
  numbers: numbers
    .filter((n) => known.has(n.status))
    .map((n) => ({
      id: n.id,
      msisdn: n.msisdn,
      network: n.network,
      price: n.price,
      priceOnRequest: n.price_on_request,
      pattern: n.pattern_override ?? n.pattern,
      hl: highlight(n.msisdn),
      status: n.status,
      isNew: isNew(n),
      featured: n.is_featured,
      featuredOrder: n.featured_order,
    })),
};
writeFileSync('src/data/numbers.json', JSON.stringify(out));
const c = out.numbers.reduce<Record<string, number>>((a, n) => ((a[n.status] = (a[n.status] ?? 0) + 1), a), {});
console.log(`pull-data: ${out.numbers.length} numbers (${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}), priced ${out.numbers.filter((n) => n.price != null).length}`);
