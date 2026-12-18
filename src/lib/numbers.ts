// Built from Supabase by scripts/pull-data.ts before every build (src/data/numbers.json is the saved snapshot).
import { PHONE_INTL, PHONE_LOCAL } from './company';
import data from '../data/numbers.json';
import { fmt, groups, shape } from './display';
import { ON_REQUEST } from './price';
import { GIFTS, NUMBERS_LIST, placeOf, rangeKey, rangeLabel, type Gift, type Range, type Tag } from './bands';
export { fmt, groups, shape };

export type Status = 'available' | 'reserved' | 'sold';
export type Pattern = 'vip' | 'repeated' | 'sequence' | 'regular';
export interface Num {
  id: string; msisdn: string; network: string; price: number | null; priceOnRequest: boolean;
  pattern: Pattern; hl: [number, number] | null; status: Status; isNew: boolean; featured: boolean;
  featuredOrder?: number | null;
}

export const all = data.numbers as Num[];
/** the card that client-side lists copy as a template; a stand-in while the site has no numbers yet */
export const TEMPLATE_NUM: Num = all[0] ?? { id: 'template', msisdn: '07700000000', network: 'asiacell', price: null, priceOnRequest: true,
  pattern: 'regular', hl: null, status: 'available', isNew: false, featured: false, featuredOrder: null };

/** order number from the settings row in Supabase (dashboard-editable in phase 5); fallback = the agreed number */
export const WHATSAPP: string = (data as { settings?: { whatsapp?: string } }).settings?.whatsapp || PHONE_INTL;

/** ONE count of numbers for the whole site, rounded down to the hundred: "+900" (owner: never several different counts) */
export const COUNT_ROUND = Math.floor((data.numbers as unknown[]).length / 100) * 100;
export const COUNT_LABEL = `+${COUNT_ROUND}`;
export const PHONE_DISPLAY = PHONE_LOCAL;


export const STATUS: Record<Status, { word: string; detail: string; cls: string }> = {
  available: { word: 'متاح', detail: 'جاهز للطلب الآن', cls: 'is-ok' },
  reserved: { word: 'محجوز', detail: 'بانتظار تأكيد الحجز', cls: 'is-hold' },
  sold: { word: 'مباع', detail: 'انتقل لصاحبه', cls: 'is-sold' },
};

export const PATTERN: Record<Pattern, string> = { vip: 'VIP', repeated: 'مكرر', sequence: 'متسلسل', regular: 'مميز' };

// ───────── prices: never invented ─────────
// The owner's own prices (his Excel of 30 Nov, then the dashboard). A number without a price, or marked so,
// shows «السعر عند الطلب».
export { ON_REQUEST };
/** the price shown, or null = «السعر عند الطلب» */
export const priceOf = (n: Num): number | null => (n.priceOnRequest ? null : n.price);
/** for sorting only: «السعر عند الطلب» counts as 0 */
export const sortPrice = (n: Num) => priceOf(n) ?? 0;
export const iqd = (v: number) => `${v.toLocaleString('en-US')} د.ع`;
export const priceLabel = (n: Num) => { const p = priceOf(n); return p == null ? ON_REQUEST : iqd(p); };

/** WhatsApp chat with the company, message filled in */
export const waText = (text: string) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`;
/** the order message: the number and its price (or «السعر عند الطلب») */
export function orderMessage(n: Num) {
  return `السلام عليكم، أريد أطلب الرقم ${fmt(n.msisdn)} (${priceLabel(n)}) من موقع عالم الأرقام المميزة.`;
}

/** available first, then reserved, then sold (sold stay visible, after the rest) */
const rank: Record<Status, number> = { available: 0, reserved: 1, sold: 2 };
export const sortForList = (list: Num[]) => [...list].sort((a, b) => rank[a.status] - rank[b.status]);

/** numbers whose last 7 digits contain a birth year 1950–2026 */
export const birthYear = (m: string) => /(19[5-9]\d|20[0-2]\d)/.exec(m.slice(4))?.[1] ?? null;

export const counts = {
  total: all.length,
  available: all.filter((n) => n.status === 'available').length,
  vip: all.filter((n) => n.pattern === 'vip').length,
  repeated: all.filter((n) => n.pattern === 'repeated').length,
  years: all.filter((n) => birthYear(n.msisdn)).length,
};

/** how striking a number looks: few distinct digits, long runs, mirrors, repeated blocks */
export function strength(m: string) {
  const sub = m.slice(3);
  let run = 1, best = 1;
  for (let i = 1; i < sub.length; i++) { run = sub[i] === sub[i - 1] ? run + 1 : 1; best = Math.max(best, run); }
  const distinct = new Set(m.slice(4)).size;
  const mirror = m.slice(-6) === [...m.slice(-6)].reverse().join('');
  const block = /(\d{2,3})\1{1,}/.test(m.slice(4));
  return (8 - distinct) * 12 + best * 7 + (mirror ? 14 : 0) + (block ? 8 : 0);
}

/** the most striking available numbers first */
export const strongest = (n = 3, list: Num[] = all) =>
  [...list].filter((x) => x.status === 'available').sort((a, b) => strength(b.msisdn) - strength(a.msisdn)).slice(0, n);

/** a short plain description of what makes the number special */
export function describe(n: Num) {
  const s = n.msisdn.slice(4);
  const tail = /(\d)\1{2,}$/.exec(s);
  if (tail) return `ينتهي بـ ${tail[0]}`;
  const block = /(\d{2,3})\1+/.exec(s);
  if (block && block[0].length >= 4) return `تكرار ${block[1]}`;
  const run = [...s.matchAll(/(\d)\1{2,}/g)].sort((a, b) => b[0].length - a[0].length)[0];
  if (run) return `يحتوي ${run[0]}`;
  const y = birthYear(n.msisdn);
  if (y) return `يحتوي سنة ${y}`;
  return 'سهل الحفظ';
}

/** numbers that look alike next to each other: families by shape, the most striking families first, sold at
    the end; inside a family by the special digits, so 444.8888 sits next to 444.9999 */
export function arrange(list: Num[]): Num[] {
  const fam = new Map<string, Num[]>();
  for (const n of list) {
    const k = shape(n.msisdn);
    (fam.get(k) ?? fam.set(k, []).get(k)!).push(n);
  }
  const tail = (n: Num) => groups(n.msisdn).slice(1).join('');
  const flat = [...fam.values()].map((f) => {
    f.sort((a, b) => sortPrice(b) - sortPrice(a) || tail(a).localeCompare(tail(b)) || a.msisdn.localeCompare(b.msisdn));
    return { f, s: Math.max(...f.map((n) => strength(n.msisdn))) };
  }).sort((a, b) => b.s - a.s || b.f.length - a.f.length).flatMap((x) => x.f);
  return [...flat.filter((n) => n.status !== 'sold'), ...flat.filter((n) => n.status === 'sold')];
}

/** «أرقام مختارة»: the owner's picks from the dashboard, in his order (sold ones drop out) */
export const picked = all
  .filter((n) => n.featured && n.status !== 'sold')
  .sort((a, b) => (a.featuredOrder ?? 1e9) - (b.featuredOrder ?? 1e9) || a.msisdn.localeCompare(b.msisdn));

/** «وصل حديثاً»: added in the last `new_days` days (settings), newest first; empty until new numbers are added */
export const fresh = all.filter((n) => n.isNew && n.status !== 'sold').reverse();

// ───────── the price list: the only way the numbers are split (see bands.ts) ─────────
/** label «850 ألف» · title «850 ألف دينار» · name: label + VIP / VVIP, for plain text · all: what follows
    «عرض كل الأرقام» · single: one price, not a range */
export interface Band { key: string; label: string; title: string; name: string; all: string; single: boolean; tag?: Tag; list: Num[] }

/** cheapest first; numbers of the same price together, and inside one price the similar-looking ones side by side */
function byPrice(list: Num[]): Num[] {
  const prices = [...new Set(list.map(sortPrice))].sort((a, b) => a - b);
  const out = prices.flatMap((p) => arrange(list.filter((n) => sortPrice(n) === p)));
  return [...out.filter((n) => n.status !== 'sold'), ...out.filter((n) => n.status === 'sold')];
}

/** the lines of the price list that have numbers, cheapest first, «السعر عند الطلب» last: the rows of the home page
    (without «السعر عند الطلب»), the sections of /numbers and the list pages */
export const BANDS: Band[] = (() => {
  const found = new Map<string, { r: Range | null; list: Num[] }>();
  // every line of the price list is a section even while it has no numbers (Huthaifa, 18 Dec: prices first)
  for (const r of NUMBERS_LIST) found.set(rangeKey(r), { r, list: [] });
  for (const n of byPrice(all)) {
    const p = priceOf(n), r = p == null ? null : placeOf(p, NUMBERS_LIST), key = r ? rangeKey(r) : 'ask';
    (found.get(key) ?? found.set(key, { r, list: [] }).get(key)!).list.push(n);
  }
  return [...found].sort((x, y) => (x[1].r?.from ?? Infinity) - (y[1].r?.from ?? Infinity)).map(([key, { r, list }]) => {
    if (!r) return { key, label: ON_REQUEST, title: ON_REQUEST, name: ON_REQUEST, all: 'بالسعر عند الطلب', single: false, list };
    const label = rangeLabel(r), single = r.from === r.to;
    return { key, label, title: `${label} دينار`, name: r.tag ? `${label} (${r.tag})` : label, all: single ? `بسعر ${label}` : label, single, tag: r.tag, list };
  });
})();
const bandByKey = new Map(BANDS.map((b) => [b.key, b]));
/** the section a number belongs to */
export const bandOf = (n: Num): Band | undefined => {
  const p = priceOf(n);
  return bandByKey.get(p == null ? 'ask' : rangeKey(placeOf(p, NUMBERS_LIST)));
};

/** what comes free with this number (nothing once it is sold) */
export const giftsOf = (n: Num): Gift[] => {
  const tag = bandOf(n)?.tag;
  return (n.status !== 'sold' && tag && GIFTS[tag]) || [];
};

/** a few examples of a range, cheapest first, spread over its prices (150, 200, 250 …) so they show the range as it
    really is; at each price the most striking available number, each a different shape when possible */
export function samples(b: Band, k = 4): Num[] {
  const free = b.list.filter((n) => n.status === 'available');
  const prices = [...new Set(free.map(sortPrice))]; // b.list is already cheapest first
  const seen = new Set<string>(), out: Num[] = [];
  const take = (p: number) => {
    const left = arrange(free.filter((n) => sortPrice(n) === p && !out.includes(n)));
    const n = left.find((x) => !seen.has(shape(x.msisdn))) ?? left[0];
    if (n) { out.push(n); seen.add(shape(n.msisdn)); }
  };
  const points = Math.min(k, prices.length);
  for (let i = 0; i < points; i++) take(prices[points === 1 ? 0 : Math.round((i * (prices.length - 1)) / (points - 1))]);
  // fewer prices than examples: go round again, cheapest first
  for (let i = 0; out.length < Math.min(k, free.length); i++) take(prices[i % prices.length]);
  return out.sort((x, y) => sortPrice(x) - sortPrice(y));
}
