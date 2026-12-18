// «استيراد من إكسل» (security item 17). The file is checked and read HERE, in the browser:
//   .xlsx or .csv only · under 5MB · at most 5000 rows · 20 columns.
// Only the cell values (text / numbers) go to the server, which checks every row again with the same rules as
// the command-line import, shows a preview (new / price changed / refused with the reason), and saves only
// after the owner presses the button. A price is never guessed: unclear prices are left empty and listed.
import { post } from '../api';
import { h, icon, busy, toast, confirmSheet, iqd } from '../ui';
import { fmt, load } from '../state';
import { saved } from '../live';
import { pickSheet } from '../../../lib/importer';

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_COLS = 20;
type Cell = string | number | boolean | null;

/** tiny CSV reader: commas or semicolons, quoted cells (same as scripts/import.ts) */
function parseCsv(text: string): string[][] {
  const first = text.split('\n')[0];
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
    if (rows.length > MAX_ROWS + 1) break;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const clean = (v: unknown): Cell => {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  if (v instanceof Date) return null;
  return String(v).slice(0, 80);
};

async function readFile(file: File): Promise<Cell[][]> {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext !== 'xlsx' && ext !== 'csv') throw new Error('الملف لازم يكون إكسل (.xlsx) أو CSV.');
  if (file.size > MAX_BYTES) throw new Error('الملف أكبر من 5 ميغا.');
  if (file.size === 0) throw new Error('الملف فارغ.');
  let rows: unknown[][];
  if (ext === 'csv') {
    rows = parseCsv((await file.text()).replace(/^﻿/, ''));
  } else {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (head[0] !== 0x50 || head[1] !== 0x4b) throw new Error('هذا مو ملف إكسل حقيقي (.xlsx). احفظه من إكسل من جديد.');
    const { default: readXlsx } = await import('read-excel-file/browser');
    const out = (await readXlsx(file)) as unknown;
    // v9 returns every sheet: take the one that holds the numbers (the first may be a summary)
    if (Array.isArray(out) && out.length && !Array.isArray(out[0])) rows = pickSheet(out as { data: unknown[][] }[]);
    else rows = out as unknown[][];
  }
  if (rows.length > MAX_ROWS) throw new Error(`الملف بيه أكثر من ${MAX_ROWS} سطر. قسّمه لملفين.`);
  return rows.map((r) => (Array.isArray(r) ? r.slice(0, MAX_COLS).map(clean) : []))
    .filter((r) => r.some((c) => c !== null && c !== ''));
}

interface NumPreview {
  priceColumn: boolean; thousands: boolean; total: number;
  counts: { added: number; updated: number; same: number; rejected: number; duplicates: number; unclear: number };
  added: { row: number; msisdn: string; price: number | null; priceOnRequest: boolean }[];
  updated: { row: number; msisdn: string; price: number | null; priceOnRequest: boolean; oldPrice: number | null; oldPor: boolean }[];
  rejected: { row: number; value: string; reason: string }[];
  duplicates: { row: number; msisdn: string; firstRow: number }[];
  unclear: { row: number; msisdn: string; text: string }[];
}
const priceCell = (p: number | null, por: boolean) => (por ? 'عند الطلب' : p != null ? iqd(p) : '—');

function table(head: string[], rows: (string | number)[][]) {
  return h('div', { class: 'scroll-x' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, ...head.map((x) => h('th', { text: x })))),
    h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c) => h('td', { text: String(c) })))))));
}
const box = (title: string, count: number, content: Node, open = false) =>
  count ? h('details', { class: 'box', open }, h('summary', { text: `${title} (${count.toLocaleString('en-US')})` }), h('div', {}, content)) : null;
/** replaceChildren that skips empty parts (null would otherwise print as the word "null") */
const fill = (el: HTMLElement, ...kids: (Node | null)[]) => el.replaceChildren(...kids.filter((k): k is Node => k != null));

export function importView(root: HTMLElement) {
  let rows: Cell[][] | null = null;
  let fileName = '';
  const fileInput = h('input', { type: 'file', accept: '.xlsx,.csv', class: 'sr', 'aria-label': 'اختار ملف' });
  const drop = h('label', { class: 'drop' }, icon('file'), h('b', { text: 'اختار ملف إكسل أو CSV' }), h('small', { text: 'ملف إكسل أو CSV · أقل من 5 ميغا · لحد 5000 سطر' }), fileInput);
  const out = h('div', { style: 'display:grid;gap:14px' });
  const help = h('p', { class: 'small muted', style: 'margin:0', text: 'عمود بيه الأرقام (بأي شكل)، وإذا تريد عمود ثاني بيه السعر. الرقم الموجود يتحدث سعره بس إذا الملف بيه سعر، وحالته ما تتغيّر. الرقم الجديد ينضاف «متاح».' });

  async function check() {
    if (!rows) return;
    out.replaceChildren(h('div', { class: 'loading', style: 'min-height:120px' }, h('div', { class: 'spinner' })));
    try {
      const r = await post<{ preview: NumPreview }>('import/preview', { rows });
      render(r.preview);
    } catch (e) {
      out.replaceChildren();
      toast(e instanceof Error ? e.message : 'صار خلل.', 'err');
    }
  }

  function render(p: NumPreview) {
    const apply = h('button', { class: 'btn btn--gold btn--block', type: 'button' });
    const nothing = p.counts.added + p.counts.updated === 0;
    apply.textContent = nothing ? 'ماكو شي جديد بالملف' : `احفظ: ${p.counts.added} جديد و ${p.counts.updated} يتحدث`;
    apply.disabled = nothing;
    apply.addEventListener('click', async () => {
      const text = `ينضاف ${p.counts.added} رقم جديد، ويتحدث سعر ${p.counts.updated} رقم. المرفوض ما ينضاف.`;
      if (!(await confirmSheet('تأكيد الاستيراد', text, 'نعم، احفظ', false))) return;
      await busy(apply, async () => {
        const r = await post<{ result: { added: number; updated?: number } }>('import/apply', { rows });
        await load();
        rows = null; fileInput.value = ''; out.replaceChildren();
        drop.querySelector('b')!.textContent = 'اختار ملف إكسل أو CSV';
        saved(`انضاف ${r.result.added} وتحدّث ${r.result.updated ?? 0}`);
      });
    });

    fill(out,
      h('div', { class: 'sum' },
        h('div', { class: 'is-ok' }, h('b', { class: 'num', text: p.counts.added }), h('span', { text: 'رقم جديد' })),
        h('div', { class: 'is-hold' }, h('b', { class: 'num', text: p.counts.updated }), h('span', { text: 'يتحدث سعره' })),
        h('div', {}, h('b', { class: 'num', text: p.counts.same }), h('span', { text: 'ما تغيّر' })),
        h('div', { class: 'is-bad' }, h('b', { class: 'num', text: p.counts.rejected }), h('span', { text: 'مرفوض' })),
      ),
      p.thousands ? h('p', { class: 'small muted', style: 'margin:0', text: 'الأسعار بالملف مكتوبة بالألف، فحسبناها هيج: 150 = 150,000 د.ع، و1500 = 1,500,000 د.ع. راجع الأسعار تحت قبل لا تحفظ.' }) : null,
      !p.priceColumn ? h('p', { class: 'small muted', style: 'margin:0', text: 'ما لكينا عمود أسعار بالملف، فالأسعار الحالية تبقى مثل ما هي.' }) : null,
      box('أرقام جديدة', p.counts.added, table(['سطر', 'الرقم', 'السعر'], p.added.map((x) => [x.row, fmt(x.msisdn), priceCell(x.price, x.priceOnRequest)])), p.counts.added <= 30),
      box('يتحدث سعرها', p.counts.updated, table(['سطر', 'الرقم', 'كان', 'يصير'], p.updated.map((x) => [x.row, fmt(x.msisdn), priceCell(x.oldPrice, x.oldPor), priceCell(x.price ?? x.oldPrice, x.price != null ? false : x.priceOnRequest || x.oldPor)]))),
      box('مرفوضة (ما تنضاف)', p.counts.rejected, table(['سطر', 'المكتوب', 'السبب'], p.rejected.map((x) => [x.row, x.value || '—', x.reason])), true),
      box('سعر مو واضح (يبقى فارغ)', p.counts.unclear, table(['سطر', 'الرقم', 'المكتوب'], p.unclear.map((x) => [x.row, fmt(x.msisdn), x.text])), true),
      box('مكررة بالملف (انحسبت مرة وحدة)', p.counts.duplicates, table(['سطر', 'الرقم', 'نفس سطر'], p.duplicates.map((x) => [x.row, fmt(x.msisdn), x.firstRow]))),
      apply,
    );
  }

  async function take(file: File | undefined) {
    if (!file) return;
    try {
      rows = await readFile(file);
      fileName = file.name;
      drop.querySelector('b')!.textContent = fileName;
      if (!rows.length) { toast('ماكو بيانات بالملف.', 'err'); rows = null; return; }
      await check();
    } catch (e) {
      rows = null; fileInput.value = '';
      toast(e instanceof Error ? e.message : 'ما كدرنا نقرا الملف.', 'err');
    }
  }
  fileInput.addEventListener('change', () => take(fileInput.files?.[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); take(e.dataTransfer?.files?.[0]); });

  root.append(h('div', { class: 'card' }, h('h3', { text: 'شنو بالملف؟' }), help), drop, out);
}
