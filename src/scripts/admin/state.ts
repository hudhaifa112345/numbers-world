// The dashboard's copy of the data + the words it uses. Loaded once from /api/admin/data, updated in place after
// each save (the server's answer is the truth), so the screens never wait on a full reload.
import type { AdminData, DbNumber } from './api';
import { get } from './api';
import { iqd } from './ui';
import { fmt } from '../../lib/display';
export { fmt };

export const store: { data: AdminData } = { data: { numbers: [], settings: null, email: null } };

export async function load() {
  store.data = await get<AdminData & { ok: true }>('data');
}

export const STATUS_WORD: Record<DbNumber['status'], string> = { available: 'متاح', reserved: 'محجوز', sold: 'مباع', hidden: 'مخفي' };
export const STATUS_HINT: Record<DbNumber['status'], string> = {
  available: 'يظهر بالموقع وزر الطلب شغّال',
  reserved: 'يظهر بالموقع «محجوز»، بلا زر طلب',
  sold: 'يظهر بالموقع «مباع» بالأخير، بلا زر طلب',
  hidden: 'ما يظهر بالموقع أبداً',
};
export const PATTERN_WORD: Record<DbNumber['pattern'], string> = { vip: 'VIP', repeated: 'مكرر', sequence: 'متسلسل', regular: 'عادي' };

export const patternOf = (n: DbNumber) => n.pattern_override ?? n.pattern;
export function priceText(n: DbNumber): { text: string; none: boolean } {
  if (n.price_on_request) return { text: 'السعر عند الطلب', none: true };
  if (n.price != null) return { text: iqd(n.price), none: false };
  return { text: 'بلا سعر بعد', none: true };
}

export const byId = (id: string) => store.data.numbers.find((n) => n.id === id);
export const byMsisdn = (m: string) => store.data.numbers.find((n) => n.msisdn === m);
export function replaceNumber(n: DbNumber) {
  const i = store.data.numbers.findIndex((x) => x.id === n.id);
  if (i >= 0) store.data.numbers[i] = n; else store.data.numbers.push(n);
}

/** digits only, Arabic-Indic digits accepted: "٠٧٨٨ 444" → "0788444" */
export const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/\D/g, '');
/** what someone types → 07XXXXXXXXX if it is a full Asiacell number */
export function asMsisdn(s: string): string | null {
  let d = digits(s);
  if (d.startsWith('00964')) d = d.slice(5); else if (d.startsWith('964')) d = d.slice(3);
  if (d.length === 10 && d.startsWith('7')) d = '0' + d;
  return /^077\d{8}$/.test(d) ? d : null;
}
/** "9647701234567" → "07701234567" */
export const waLocal = (wa: string) => (wa.startsWith('964') ? '0' + wa.slice(3) : wa);
