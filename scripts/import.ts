// Import the owner's files into Supabase (phase 3; the dashboard gets the same import in phase 5).
//   node scripts/import.ts numbers "<file.xlsx|.csv>"   → numbers (+ prices if the file has them)
// It never talks to the database itself and needs no secret key: it checks the file, prints a report in Arabic,
// and writes one SQL file to imports/ (git-ignored). That SQL is applied with the Supabase tools (or SQL editor).
// Re-running is safe: existing numbers keep their status; a price is only replaced when the file has one.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import readXlsxFile from 'read-excel-file/node';
import { pickSheet, readNumbers, REASON_AR } from '../src/lib/importer.ts';
import { detectPattern, PATTERN_WORD, type Pattern } from '../src/lib/pattern.ts';

const [, , kind, file] = process.argv;
if (kind !== 'numbers' || !file) {
  console.error('Usage: node scripts/import.ts numbers <file.xlsx|file.csv>');
  process.exit(1);
}

const MAX_ROWS = 20000;

/** tiny CSV reader: commas or semicolons, quoted cells */
function parseCsv(text: string): string[][] {
  const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function readSheet(path: string): Promise<unknown[][]> {
  const ext = extname(path).toLowerCase();
  if (ext === '.csv' || ext === '.txt') return parseCsv(readFileSync(path, 'utf8').replace(/^﻿/, ''));
  if (ext !== '.xlsx') throw new Error('الملف لازم يكون .xlsx أو .csv');
  const sheets = (await readXlsxFile(path)) as unknown as { sheet: string; data: unknown[][] }[] | unknown[][];
  // read-excel-file v9 returns every sheet; take the one that holds the numbers (the first may be a summary)
  if (Array.isArray(sheets) && sheets.length && !Array.isArray(sheets[0])) return pickSheet(sheets as { data: unknown[][] }[]);
  return sheets as unknown[][];
}

const sheet = await readSheet(file);
if (sheet.length > MAX_ROWS) { console.error(`الملف بيه ${sheet.length} سطر، الحد ${MAX_ROWS}.`); process.exit(1); }

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
mkdirSync('imports', { recursive: true });
const out = (name: string) => join('imports', `${stamp}-${kind}-${name}`);
const fmtPrice = (p: number | null) => (p == null ? '—' : p.toLocaleString('en-US'));

if (kind === 'numbers') {
  const r = readNumbers(sheet);
  const rows = r.ok.map((x) => ({ msisdn: x.msisdn, price: x.price, por: x.priceOnRequest, pattern: detectPattern(x.msisdn) }));
  const byKind = new Map<Pattern, string[]>();
  for (const x of rows) (byKind.get(x.pattern) ?? byKind.set(x.pattern, []).get(x.pattern)!).push(x.msisdn);
  const priced = rows.filter((x) => x.price != null);

  const lines = [
    `# تقرير استيراد الأرقام — ${basename(file)}`,
    '',
    `- انقرى: ${r.ok.length} رقم سليم (زين)`,
    `- عمود الأرقام: ${r.numberColumn + 1} · عمود السعر: ${r.priceColumn == null ? 'ماكو (الأسعار تبقى فارغة)' : r.priceColumn + 1}`,
    ...(r.thousands ? ['- **الأسعار بالملف مكتوبة بالألف:** 150 = 150,000 د.ع، و1500 = 1,500,000 د.ع'] : []),
    `- بيها سعر: ${priced.length} · «عند الطلب»: ${rows.filter((x) => x.por).length} · بلا سعر: ${rows.length - priced.length - rows.filter((x) => x.por).length}`,
    `- مكرر بالملف (انحذف): ${r.duplicates.length} · ما انقبل: ${r.rejected.length} · سعر مو واضح (انترك فارغ): ${r.unclearPrices.length}`,
    '',
    '## النوع (تلقائي)',
    ...(['vip', 'repeated', 'sequence', 'regular'] as Pattern[]).map((p) => `- **${PATTERN_WORD[p]}**: ${byKind.get(p)?.length ?? 0} — أمثلة: ${(byKind.get(p) ?? []).slice(0, 5).join('، ') || '—'}`),
  ];
  if (r.rejected.length) lines.push('', '## ما انقبل', ...r.rejected.map((x) => `- سطر ${x.row}: \`${x.value}\` — ${REASON_AR[x.reason]}`));
  if (r.duplicates.length) lines.push('', '## مكرر بالملف', ...r.duplicates.map((x) => `- سطر ${x.row}: ${x.msisdn} (نفس سطر ${x.firstRow})`));
  if (r.unclearPrices.length) lines.push('', '## سعر مو واضح (انترك فارغ، نسأل عنه)', ...r.unclearPrices.map((x) => `- سطر ${x.row}: ${x.msisdn} — «${x.text}»`));
  if (priced.length) {
    const ps = priced.map((x) => x.price!).sort((a, b) => a - b);
    const q = (f: number) => ps[Math.min(ps.length - 1, Math.floor(f * ps.length))];
    lines.push('', '## توزيع الأسعار', `- أقل: ${fmtPrice(ps[0])} · ربع: ${fmtPrice(q(0.25))} · نص: ${fmtPrice(q(0.5))} · ثلاث أرباع: ${fmtPrice(q(0.75))} · أعلى: ${fmtPrice(ps.at(-1)!)}`);
  }
  writeFileSync(out('report.md'), lines.join('\n') + '\n');

  // only digits, booleans and fixed words go into the SQL (all validated above), wrapped as one JSON literal
  const json = JSON.stringify(rows);
  if (json.includes('$j$')) throw new Error('unexpected input');
  const sql = `-- ${basename(file)}: ${rows.length} numbers (generated by scripts/import.ts)
with src as (
  select * from jsonb_to_recordset($j$${json}$j$::jsonb) as x(msisdn text, price bigint, por boolean, pattern text)
), up as (
  insert into public.numbers (msisdn, price, price_on_request, pattern)
  select msisdn, price, por, pattern from src
  on conflict (msisdn) do update set
    price = coalesce(excluded.price, public.numbers.price),
    price_on_request = case when excluded.price is not null then false
                            when excluded.price_on_request then true
                            else public.numbers.price_on_request end,
    pattern = excluded.pattern
  returning (xmax = 0) as added
)
select count(*) filter (where added) as added, count(*) filter (where not added) as updated from up;
`;
  writeFileSync(out('apply.sql'), sql);
  console.log(lines.join('\n'));
  console.log(`\n→ ${out('apply.sql')}\n→ ${out('report.md')}`);
}
