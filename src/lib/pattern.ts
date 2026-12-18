// Kind of a number, detected from its digits (the owner only prices; the kind comes by itself).
// Pure and dependency-free: the import script, the build and (phase 5) the dashboard all use this one function.
// Rules start from plan section 5 and were tuned on the real 700-number Excel (phase 3).
// One kind per number, highest wins: VIP → مكرر → متسلسل → عادي. The owner can override it from the dashboard.

export type Pattern = 'vip' | 'repeated' | 'sequence' | 'regular';

export const PATTERN_WORD: Record<Pattern, string> = { vip: 'VIP', repeated: 'مكرر', sequence: 'متسلسل', regular: 'عادي' };

/** longest run of the same digit */
export function maxRun(s: string): number {
  let best = s ? 1 : 0, cur = 1;
  for (let i = 1; i < s.length; i++) { cur = s[i] === s[i - 1] ? cur + 1 : 1; if (cur > best) best = cur; }
  return best;
}

/** longest run counting up or down by one (1234, 6543) */
export function maxSeq(s: string): number {
  let best = s ? 1 : 0, up = 1, down = 1;
  for (let i = 1; i < s.length; i++) {
    const d = s.charCodeAt(i) - s.charCodeAt(i - 1);
    up = d === 1 ? up + 1 : 1;
    down = d === -1 ? down + 1 : 1;
    best = Math.max(best, up, down);
  }
  return best;
}

/** how many times the last digit repeats at the very end (…4444 → 4) */
export function tailRun(s: string): number {
  let n = s ? 1 : 0;
  for (let i = s.length - 2; i >= 0 && s[i] === s[s.length - 1]; i--) n++;
  return n;
}

/** a block repeating: 121212, 123123 */
export const repeatBlock = (s: string) => /(\d\d)\1\1/.test(s) || /(\d{3})\1/.test(s);

/** the last six digits read the same both ways and are not all one digit (123321) */
export const mirror = (s: string) => {
  const t = s.slice(-6);
  return t.length === 6 && t === [...t].reverse().join('') && new Set(t).size > 1;
};

/** facts the rules look at, exported so tests and the report can show why a number got its kind */
export function features(msisdn: string) {
  const sub7 = msisdn.slice(4); // the 7 digits after 078X
  const sub8 = msisdn.slice(3); // the 8 digits after 078
  return {
    run: maxRun(sub8),
    seq: maxSeq(sub8),
    tail: tailRun(sub7),
    distinct: new Set(sub7).size,
    triples: (sub8.match(/(\d)\1\1/g) ?? []).length,
    pairs: (sub8.match(/(\d)\1/g) ?? []).length,
    zeroPairs: (sub7.match(/[1-9]00/g) ?? []).length,
    block: repeatBlock(sub8),
    mirror: mirror(sub7),
  };
}

/** VIP / مكرر / متسلسل / عادي for a normalised number `07XXXXXXXXX` */
export function detectPattern(msisdn: string): Pattern {
  if (!/^07\d{9}$/.test(msisdn)) return 'regular';
  const f = features(msisdn);
  // VIP: the rare ones: 6+ same digits in a row, 6+ counting, a mirror, or only two different digits in the last 7
  if (f.run >= 6 || f.seq >= 6 || f.mirror || f.distinct <= 2) return 'vip';
  // مكرر: a digit 4+ times in a row (anywhere or at the end), two triples, three pairs, two x00 blocks, a repeating block
  if (f.tail >= 4 || f.run >= 4 || f.triples >= 2 || f.pairs >= 3 || f.zeroPairs >= 2 || f.block) return 'repeated';
  // متسلسل: 4+ digits counting up or down
  if (f.seq >= 4) return 'sequence';
  return 'regular';
}

/** which digits light up (indexes in the 11-digit string): the longest run of one digit or of counting, 3+ long */
export function highlight(msisdn: string): [number, number] | null {
  const s = msisdn;
  let best: [number, number] = [0, 0];
  for (let i = 3; i < s.length; i++) {
    for (const step of [0, 1, -1]) {
      let j = i;
      while (j + 1 < s.length && s.charCodeAt(j + 1) - s.charCodeAt(j) === step) j++;
      if (j - i > best[1] - best[0]) best = [i, j];
    }
  }
  return best[1] - best[0] >= 2 ? best : null;
}
