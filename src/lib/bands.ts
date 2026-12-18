// The price list, exactly as the owner wants it (30 Nov): the rows of the home page and the sections of
// «الأرقام المميزة» (/numbers). To change it, change NUMBERS_LIST here; nothing else.
// Amounts are in thousands of dinars. A price that fits no line (a new 800,000) gets its own place, so no number is
// lost and none is shown under a price that is not its own.
export type Tag = 'VIP' | 'VVIP';
export interface Range { from: number; to: number; tag?: Tag }
const line = (from: number, to = from, tag?: Tag): Range => ({ from: from * 1000, to: to * 1000, tag });

export const NUMBERS_LIST: Range[] = [
  line(75), line(150, 200), line(250), line(300), line(350), line(400), line(450), line(500), line(550),
  line(600, 750), line(850), line(900, 1250), line(1500), line(1750, 2000), line(2500, 2500, 'VIP'), line(13000, 13000, 'VVIP'),
];

/** what comes free with a number, by the mark of its line: 2.5 million (VIP) half a year, 13 million (VVIP) a year */
export interface Gift { what: string; detail: string }
export const GIFTS: Partial<Record<Tag, Gift[]>> = {
  VIP: [
    { what: 'إنترنت مفتوح', detail: 'لمدة نصف سنة' },
    { what: 'رصيد 720,000 د.ع', detail: 'لكل الشبكات' },
    { what: '1,200 رسالة', detail: 'لكل الشبكات' },
  ],
  VVIP: [
    { what: 'إنترنت مفتوح', detail: 'طوال السنة' },
    { what: 'رصيد 1,440,000 د.ع', detail: 'لكل الشبكات' },
    { what: '2,400 رسالة', detail: 'لكل الشبكات' },
  ],
};

/** the line a price belongs to, or a line of its own */
export const placeOf = (price: number, list: Range[]): Range =>
  list.find((r) => price >= r.from && price <= r.to) ?? { from: price, to: price };

const part = (v: number) => (v % 1000 ? `${v}iqd` : `${v / 1000}`);
/** the page address of a line: /numbers/price-150-250 · price-850 · price-13000 */
export const rangeKey = ({ from, to }: Range) => `price-${part(from)}${to > from ? `-${part(to)}` : ''}`;

/** a price the way people say it: "250 ألف", "مليون ونص", "مليون و250 ألف", "مليونين ونص", "13 مليون" */
export function say(v: number): string {
  const m = Math.floor(v / 1_000_000), rest = v % 1_000_000;
  const thousands = `${+(rest / 1000).toFixed(3)} ألف`;
  if (!m) return thousands;
  const millions = m === 1 ? 'مليون' : m === 2 ? 'مليونين' : `${m} ${m <= 10 ? 'ملايين' : 'مليون'}`;
  return !rest ? millions : rest === 500_000 ? `${millions} ونص` : `${millions} و${thousands}`;
}

/** "850 ألف" · "من 150 إلى 250 ألف" · "من 850 ألف إلى مليون و250 ألف" */
export function rangeLabel({ from, to }: Range): string {
  if (from >= to) return say(to);
  return to < 1_000_000 ? `من ${+(from / 1000).toFixed(3)} إلى ${say(to)}` : `من ${say(from)} إلى ${say(to)}`;
}
