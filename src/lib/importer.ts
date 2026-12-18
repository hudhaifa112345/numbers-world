// Reading the owner's number files (Excel / CSV), whatever their shape.
// Pure and dependency-free: the CLI import (phase 3) and the dashboard import (phase 5, browser + server) share it.
// Rules (contract + plan section 5):
//   • numbers in any form: 07…, 7…, +964…, 00964…, Arabic-Indic digits, spaces, dashes, Excel numbers
//   • normalise to 07XXXXXXXXX, drop duplicates, Asiacell only (077), list every rejected row with a reason
//   • prices may be empty → null. A price is never guessed: anything unclear is left empty and reported.

export type RejectReason = 'empty' | 'not_a_number' | 'wrong_length' | 'not_mobile' | 'not_asiacell';
export const REASON_AR: Record<RejectReason, string> = {
  empty: 'خانة فارغة',
  not_a_number: 'مو رقم هاتف',
  wrong_length: 'عدد المراتب غلط',
  not_mobile: 'مو رقم موبايل عراقي',
  not_asiacell: 'مو آسياسيل (لازم يبدي بـ 077)',
};

export const ASIACELL_PREFIXES = ['077'];

const ARABIC_DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};
/** ٠٧٨٨ → 0788 (Arabic-Indic and Persian digits) */
export const asciiDigits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => ARABIC_DIGITS[d]);

const cellText = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? (Number.isInteger(v) ? String(v) : String(v)) : '';
  return asciiDigits(String(v)).trim();
};

export type MsisdnResult = { ok: true; msisdn: string } | { ok: false; reason: RejectReason };

/** any written form → 07XXXXXXXXX, or why not */
export function normalizeMsisdn(value: unknown): MsisdnResult {
  let t = cellText(value);
  if (!t) return { ok: false, reason: 'empty' };
  // Excel sometimes hands a long number as 7.88123E+9
  if (/^\d(\.\d+)?e\+?\d+$/i.test(t)) t = String(Math.round(Number(t)));
  // allowed: digits, spaces, dashes, dots, brackets, a leading + ; anything else (letters) is not a phone number
  if (!/^\+?[\d\s\-.()]+$/.test(t)) return { ok: false, reason: 'not_a_number' };
  let d = t.replace(/\D/g, '');
  if (d.startsWith('00964')) d = d.slice(5);
  else if (d.startsWith('964')) d = d.slice(3);
  if (d.length === 10 && d.startsWith('7')) d = '0' + d;
  if (d.length !== 11) return { ok: false, reason: d.length ? 'wrong_length' : 'not_a_number' };
  if (!d.startsWith('07')) return { ok: false, reason: 'not_mobile' };
  if (!ASIACELL_PREFIXES.includes(d.slice(0, 3))) return { ok: false, reason: 'not_asiacell' };
  return { ok: true, msisdn: d };
}

export type PriceResult =
  | { kind: 'none' }                       // empty cell
  | { kind: 'on_request' }                 // «عند الطلب»
  | { kind: 'price'; value: number }
  | { kind: 'unclear'; text: string };     // left empty and reported, never guessed

/** no number is sold for less than this: a smaller bare value is missing its unit (1500 = 1,500,000), so never take it as dinars */
export const MIN_PRICE = 50_000;

/** a price cell holding only a whole number, no unit word: 150, "1,250" */
function bareNumber(value: unknown): number | null {
  const t = cellText(value).replace(/[٬،]/g, ',');
  return /^(\d+|\d{1,3}(,\d{3})+)$/.test(t) ? Number(t.replace(/,/g, '')) : null;
}

/** the owner's own way (Excel of 30 Nov): the whole column in thousands, 150 = 150,000 and 1500 = 1,500,000.
    Sure only when several cells are under 1,000 (impossible as dinars) and none is 100,000 or more. */
export function inThousands(cells: unknown[]): boolean {
  const bare = cells.map(bareNumber).filter((n): n is number => n != null && n > 0);
  return bare.filter((n) => n < 1000).length >= 3 && bare.every((n) => n < 100_000);
}

/** "1,500,000" / "1.500.000 د.ع" / "1.5 مليون" / "750 ألف" / Excel number → whole dinars.
    `thousands`: the column is in thousands (inThousands), so a bare number is multiplied; "13مليون" still says its own unit. */
export function parsePrice(value: unknown, thousands = false): PriceResult {
  if (value == null || value === '') return { kind: 'none' };
  const bare = thousands ? bareNumber(value) : null;
  if (bare != null) {
    return bare * 1000 >= MIN_PRICE ? { kind: 'price', value: bare * 1000 } : { kind: 'unclear', text: cellText(value) };
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= MIN_PRICE ? { kind: 'price', value } : { kind: 'unclear', text: String(value) };
  }
  const raw = cellText(value);
  if (!raw || /^[-–—.]+$/.test(raw)) return { kind: 'none' };
  if (/طلب|request/i.test(raw)) return { kind: 'on_request' };
  let t = raw.replace(/د\.?\s?ع\.?|دينار|IQD/gi, '').replace(/[٬،]/g, ',').trim();
  let mult = 1;
  if (/مليون|million|\bm\b/i.test(t)) { mult = 1_000_000; t = t.replace(/مليون|million|\bm\b/gi, ''); }
  else if (/ألف|الف|آلاف|الاف|thousand|\bk\b/i.test(t)) { mult = 1000; t = t.replace(/ألف|الف|آلاف|الاف|thousand|\bk\b/gi, ''); }
  t = t.replace(/\s/g, '');
  if (!/^\d[\d,.]*$/.test(t)) return { kind: 'unclear', text: raw };
  let n: number;
  if (/^\d{1,3}([,.]\d{3})+$/.test(t)) n = Number(t.replace(/[,.]/g, '')); // thousands separators
  else if (/^\d+([.,]\d+)?$/.test(t)) n = Number(t.replace(',', '.'));      // 1.5 (with مليون) or plain
  else return { kind: 'unclear', text: raw };
  n = Math.round(n * mult);
  // too small to be a real price (e.g. "250" may mean 250 ألف, "1500" 1.5 مليون): ask, never guess
  if (!Number.isFinite(n) || n < MIN_PRICE) return { kind: 'unclear', text: raw };
  return { kind: 'price', value: n };
}

export interface NumberRow { row: number; msisdn: string; price: number | null; priceOnRequest: boolean }
export interface Rejected { row: number; value: string; reason: RejectReason }
export interface Duplicate { row: number; msisdn: string; firstRow: number }
export interface PriceIssue { row: number; msisdn: string; text: string }
export interface NumbersReport {
  numberColumn: number; priceColumn: number | null;
  /** the price column was written in thousands (150 = 150,000) */
  thousands: boolean;
  ok: NumberRow[]; rejected: Rejected[]; duplicates: Duplicate[]; unclearPrices: PriceIssue[];
}

const PHONE_HEAD = /رقم|الخط|هاتف|موبايل|number|msisdn|phone|mobile/i;
const PRICE_HEAD = /سعر|السعر|ثمن|price|cost/i;

/** guess which column holds the numbers: the one where most cells are valid phone numbers */
function findNumberColumn(rows: unknown[][]): number {
  const width = Math.max(0, ...rows.map((r) => r.length));
  let best = 0, bestScore = -1;
  for (let c = 0; c < width; c++) {
    const score = rows.reduce<number>((a, r) => a + (normalizeMsisdn(r[c]).ok ? 1 : 0), 0);
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

function findPriceColumn(rows: unknown[][], header: unknown[] | null, numberCol: number): number | null {
  if (header) {
    const i = header.findIndex((h, c) => c !== numberCol && PRICE_HEAD.test(cellText(h)));
    if (i >= 0) return i;
  }
  // no header: a column (not the numbers) where most filled cells read as prices
  const width = Math.max(0, ...rows.map((r) => r.length));
  let best: number | null = null, bestScore = 0;
  for (let c = 0; c < width; c++) {
    if (c === numberCol) continue;
    const filled = rows.filter((r) => cellText(r[c]) !== '');
    const k = inThousands(filled.map((r) => r[c]));
    const score = filled.filter((r) => parsePrice(r[c], k).kind === 'price').length;
    if (filled.length && score / filled.length >= 0.6 && score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

const looksLikeHeader = (r: unknown[]) => r.some((v) => PHONE_HEAD.test(cellText(v)) || PRICE_HEAD.test(cellText(v)))
  && !r.some((v) => normalizeMsisdn(v).ok);

/** a workbook with several sheets (a summary first, the list second): the sheet holding the most phone numbers */
export function pickSheet(sheets: { data: unknown[][] }[]): unknown[][] {
  let best = sheets[0]?.data ?? [], bestScore = 0;
  for (const { data } of sheets) {
    const score = data.reduce((a, r) => a + (Array.isArray(r) && r.some((v) => normalizeMsisdn(v).ok) ? 1 : 0), 0);
    if (score > bestScore) { best = data; bestScore = score; }
  }
  return best;
}

/** one sheet (array of rows) → clean numbers + everything that was refused, with reasons. Row numbers are 1-based like Excel. */
export function readNumbers(sheet: unknown[][]): NumbersReport {
  const rows = sheet.filter((r) => Array.isArray(r));
  const headerIdx = rows.slice(0, 5).findIndex(looksLikeHeader);
  const header = headerIdx >= 0 ? rows[headerIdx] : null;
  const body = rows.map((r, i) => ({ r, row: i + 1 })).filter((x, i) => i !== headerIdx);
  const headCol = header ? header.findIndex((h) => PHONE_HEAD.test(cellText(h)) && !PRICE_HEAD.test(cellText(h))) : -1;
  const numCol = headCol >= 0 ? headCol : findNumberColumn(body.map((x) => x.r));
  const priceColumn = findPriceColumn(body.map((x) => x.r), header, numCol);

  const thousands = priceColumn != null && inThousands(body.map((x) => x.r[priceColumn]));
  const report: NumbersReport = { numberColumn: numCol, priceColumn, thousands, ok: [], rejected: [], duplicates: [], unclearPrices: [] };
  const seen = new Map<string, number>();
  for (const { r, row } of body) {
    if (r.every((v) => cellText(v) === '')) continue; // fully empty row: ignore silently
    const m = normalizeMsisdn(r[numCol]);
    if (!m.ok) { report.rejected.push({ row, value: cellText(r[numCol]), reason: m.reason }); continue; }
    const first = seen.get(m.msisdn);
    if (first) { report.duplicates.push({ row, msisdn: m.msisdn, firstRow: first }); continue; }
    seen.set(m.msisdn, row);
    let price: number | null = null, priceOnRequest = false;
    if (priceColumn != null) {
      const p = parsePrice(r[priceColumn], thousands);
      if (p.kind === 'price') price = p.value;
      else if (p.kind === 'on_request') priceOnRequest = true;
      else if (p.kind === 'unclear') report.unclearPrices.push({ row, msisdn: m.msisdn, text: p.text });
    }
    report.ok.push({ row, msisdn: m.msisdn, price, priceOnRequest });
  }
  return report;
}
