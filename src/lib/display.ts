// How a number is written on the site: the company owner's own dot system (his Excel of 1 Dec 2026: 139 numbers
// written with dots, the others follow the example of their family).
//   07870004443 → 0787.000.444.3   07870400600 → 078.70.400.600   07880000027 → 078800000.27
// `RULES` is the whole system: one line per family, the first line that fits wins, and beside it the owner's
// own numbers it was taken from. tests/display.test.ts checks all 139. A number that fits no line (a new kind,
// added later from the dashboard) gets the general cut at the bottom. Pure and dependency-free: the pages, the
// dashboard and the browser scripts share it.
//
// A line is written like the number itself, without its first 0 (10 digits):
//   0–9      that digit                A B C    same letter = same digit, different letters = different digits
//   *        any digit                 a b c    same letter = same digit, different letters may be equal
//   #        any digit except 0        YYYY     a birth year, 1950–2029
//   .        where the dot goes        {80}     nothing but 8s and 0s, up to the last digit
//   [1]      one digit that differs (4444454)   [2]   two digits woven together (3003300)

const SEP = '.';

const RULES: string[] = [
  // ── counting up: digit by digit ──
  '788.0.0.1.2.3.4.5',  // 788.0.0.1.2.3.4.5

  // ── a long unbroken block, then only what changes ──
  '78*00000.**',        // 78800000.27 · 78900000.12 · 78700000.94
  '78.#000.#00*',       // 78.9000.9003 · 78.9000.2003 · 78.7000.9002
  '78.8001.8001',       // 78.8001.8001
  '{80}.*',             // 788888000.3 · 788008800.3 · 788000888.1 · 788000080.1 · 788080000.1

  // ── numbers that open 7888 (and 788777) ──
  '78.8800.BB00',       // 78.8800.1100
  '788888.BBB.*',       //   no example: as in 78.7777.888.3
  '788888.****',        // 788888.1997 · 788888.2001
  '78888*.YYYY',        // 788880.1992 · 788887.1989
  '78888.BBBB.*',       //   no example: as in 78.6666.777.9
  '78888.BBB.**',       //   no example: as in 78.700.500.55
  '7888.AB.AB.AB',      // 7888.01.01.01 · 7888.89.89.89
  '7888.AA.BBBB',       // 7888.99.1111
  '7888.AAAA.BB',       //   no example: the line above, turned round
  '788777.YYYY',        // 788777.2000
  '788777.#000',        // 788777.1000
  '78B.AAA.BBAA',       // 788.777.8877

  // ── eight together: one digit that differs, and the 4th digit of 078X belongs to it ──
  '78.[1]',             // 78.91911111 · 78.92222292 · 78.93333393

  // ── pairs ──
  '78.AB.AB.AB.**',     // 78.74.74.74.00 · 78.86.86.86.00
  '78.**.AB.AB.AB',     // 78.16.61.61.61 · 78.81.18.18.18 · 78.78.87.87.87 · 78.90.09.09.09
  '78.AB.AB.cccc',      // 78.83.83.0000 · 78.93.93.0000 · 78.84.84.8888
  '78.ABAB.YYYY',       // 78.7070.2010
  '78.*0.A0.A000',      // 78.80.30.3000
  '78.#0.#0.#0.#0',     // 78.80.10.20.30 · 78.80.10.10.80

  // ── hundreds ──
  '78.#0.#00.#00',      // 78.70.400.600 · 78.80.100.800 · 78.80.200.100
  '78*.AABB.ABB',       // 787.4400.400
  '78.**.A00.A00',      // 78.77.600.600 · 78.79.700.700
  '78.AB.ABB.ABB',      // 78.82.822.822
  '78.#00.#00.**',      // 78.700.500.55 · 78.800.800.90
  '78.#00.#*000',       // 78.600.13000
  '78.AAA.#0000',       // 78.777.10000

  // ── 78 · three or four of a kind · … ──
  '78.AAA.BBBB.*',      // 78.666.2222.6
  '78.AAA.BBB.AA',      //   no example: as in 78.666.2222.6
  '78.YYYY.****',       // 78.1983.4444
  '78.AAAA.YYYY',       // 78.4444.2002
  '78.AAAA.BBB.*',      // 78.6666.777.9 · 78.7777.888.3
  '78.AAAA.BC.BC',      // 78.7777.40.40
  '78.AAAA.BB.CC',      // 78.7777.00.11
  '78.BAAA.BCCC',       // 78.7333.7111 · 78.7333.7555
  '78.7700.AB00',       // 78.7700.1700 · 78.7700.8700 (but a pair there is 78.77.00.11.00, below)

  // ── seven together: one digit that differs ──
  '78*.[1]',            // 788.4444454 · 789.3033333 · 788.7776777 · 788.4434444 · 788.5055555

  // ── 078X · three or four of a kind · … ──
  '78*.AAA.BBBB',       // 787.222.6666 · 786.999.2222 · 789.111.6666
  '78*.AAA.BBB.*',      // 787.000.444.3 · 788.000.111.0 · 788.000.222.0
  '78*.AAA.BB.AA',      // 787.666.00.66 · 787.999.00.99 · 788.000.33.00
  '{70}.*',             // 787000070.9 · 787070000.4
  '78*.AAAA.BBB',       // 789.0000.222
  '78*.#00.BBBB',       // 787.600.7777
  '78**.AAA.BBB',       // 7872.000.777 · 7888.000.555
  '78.#000.#0.#0',      // 78.8000.10.80
  '78.#000.YYYY',       // 78.7000.1988
  '78.A000.BA00',       // 78.7000.3700
  '78*.AAA.YYYY',       // 787.222.1999 · 787.333.2000 · 789.111.2000
  '78*.AAA.#000',       // 789.222.1000
  '78*.#00.YYYY',       // 788.100.2002 · 788.200.2003
  '78*.#00.#000',       // 787.800.5000 · 787.900.8000 · 788.500.8000
  '787.AAA.B.CCC',      // 787.333.0.222
  '78*.AAABCCC',        // 788.1110333 · 789.0002111
  '78.#000.#***',       //   no example: as in 78.7000.3700

  // ── seven together: two digits woven together ──
  '78*.[2]',            // 787.3003300 · 788.0110110 · 788.0000505 · 788.0220000 · 789.0000101 · 788.6000060

  // ── the rest ──
  '787.abcabc.*',       // 787.800800.7
  '78AA0.#0000',        // 78770.50000
  '78##0000.**',        // 78770000.90
  '78.**.aa.bb.cc',     // 78.70.55.66.77 · 78.77.44.55.66 · 78.77.00.11.00
  '78.AAA.**.AAA',      //   no example: 78.777.26.777
  '78.AAABAAA.*',       //   no example: 78.7779777.2, as in 787.800800.7
  '78.AAAA.****',       //   no example: as in 78.4444.2002
];

const YEAR = /^(19[5-9]\d|20[0-2]\d)$/;

/** digits that are all one digit but one: 4444454 → main 4, odd 5 */
function oddOne(g: string): { main: string; odd: string } | null {
  const [x, y, more] = new Set(g);
  if (y === undefined || more !== undefined) return null;
  const n = [...g].filter((d) => d === x).length;
  return n === 1 ? { main: y, odd: x } : n === g.length - 1 ? { main: x, odd: y } : null;
}

/** the 10 digits cut by this rule, or null when it does not fit */
function fit(rule: string, s: string): string[] | null {
  if (rule[0] === '{') {
    const block = s.slice(2, 9), [p, q] = [rule[1], rule[2]];
    const ok = block[0] === p && block.includes(q) && [...block].every((d) => d === p || d === q) && s[9] !== p && s[9] !== q;
    return ok && s.startsWith('78') ? [s.slice(0, 9), s[9]] : null;
  }
  if (rule === '78.[1]' || rule === '78*.[1]') {
    const odd = oddOne(s.slice(3));
    if (!odd || !s.startsWith('78')) return null;
    if (rule === '78*.[1]') return [s.slice(0, 3), s.slice(3)];
    return s[2] === odd.odd || s[2] === odd.main ? [s.slice(0, 2), s.slice(2)] : null;
  }
  if (rule === '78*.[2]') return s.startsWith('78') && new Set(s.slice(3)).size === 2 ? [s.slice(0, 3), s.slice(3)] : null;

  const seen = new Map<string, string>();
  let year = '', i = 0;
  for (const ch of rule) {
    if (ch === SEP) continue;
    const d = s[i++];
    if (ch === '*') continue;
    if (ch === '#') { if (d === '0') return null; continue; }
    if (ch === 'Y') { year += d; continue; }
    if (ch >= '0' && ch <= '9') { if (d !== ch) return null; continue; }
    const was = seen.get(ch);
    if (was !== undefined) { if (was !== d) return null; continue; }
    if (ch <= 'Z' && [...seen].some(([k, v]) => k <= 'Z' && v === d)) return null;
    seen.set(ch, d);
  }
  if (year && !YEAR.test(year)) return null;
  let at = 0;
  return rule.split(SEP).map((g) => s.slice(at, (at += g.length)));
}

// ───────── the general cut, only for a number that fits no line above ─────────
// Try every way of cutting the number (078 or 078X, then groups of 2–8 digits) and keep the cut that scores
// best: runs of one digit, a group repeating or mirroring the one before it, counting up/down, a long block
// that is all one digit but one. Plain groups cost a little, so they stay short and few.

const allSame = (g: string) => /^(\d)\1+$/.test(g);
const isSeq = (g: string) => {
  if (g.length < 3) return false;
  const d = g.charCodeAt(1) - g.charCodeAt(0);
  if (d !== 1 && d !== -1) return false;
  for (let i = 2; i < g.length; i++) if (g.charCodeAt(i) - g.charCodeAt(i - 1) !== d) return false;
  return true;
};
const rev = (g: string) => [...g].reverse().join('');
/** digits → letters in order of appearance: 600 → "ABB" */
const letters = (g: string) => {
  const map = new Map<string, string>();
  return [...g].map((d) => {
    if (!map.has(d)) map.set(d, String.fromCharCode(65 + map.size));
    return map.get(d)!;
  }).join('');
};
/** a long block, all one digit except one place that is not the first: 4444434, 8888881 */
const nearRun = (g: string) => {
  if (g.length < 6) return false;
  const c = g[0];
  let off = 0, at = 0;
  for (let i = 0; i < g.length; i++) if (g[i] !== c) { off++; at = i; }
  return off === 1 && at >= 2;
};

function groupScore(g: string, prev: string | null): number {
  const L = g.length;
  if (L === 1) return -7; // a lone digit between two blocks: 666.1.999
  let s: number;
  if (allSame(g)) s = L === 2 ? 2 : 3 + L * L * 1.5;
  else if (nearRun(g)) s = L * L * 1.2;
  else if (isSeq(g)) s = L * L * 1.2;
  else if (L === 3 && g === rev(g)) s = 3; // 919
  else if (L === 4 && g === rev(g)) s = 8; // 2002
  else if (L >= 6 && L % 2 === 0 && g === rev(g)) s = L * 1.5; // 773377
  else s = L <= 4 ? -3 : L === 5 && g === rev(g) ? -4 : -30; // a plain group: allowed only short
  if (prev) {
    if (g === prev && !allSame(g)) s += L * L * 2.5;
    else if (L >= 2 && g === rev(prev) && !allSame(g)) s += L * L * 1.5;
    else if (L >= 3 && L === prev.length && !allSame(g) && letters(g) === letters(prev)) s += L * L * 2; // 600.800
  }
  return s - 1; // every extra cut costs a little
}

function bestCut(rest: string): { groups: string[]; score: number } {
  let best = { groups: [rest], score: -Infinity };
  const walk = (i: number, acc: string[], score: number) => {
    if (i === rest.length) {
      if (score > best.score) best = { groups: [...acc], score };
      return;
    }
    for (let L = i === 0 ? 2 : 1; L <= 8 && i + L <= rest.length; L++) {
      if (L === 1 && i + 1 === rest.length) break; // never end on a lone digit
      const g = rest.slice(i, i + L);
      acc.push(g);
      walk(i + L, acc, score + groupScore(g, acc.length > 1 ? acc[acc.length - 2] : null));
      acc.pop();
    }
  };
  walk(0, [], 0);
  return best;
}

function generalCut(m: string): string[] {
  const a = bestCut(m.slice(3)); // 078 | 8 digits
  const b = bestCut(m.slice(4)); // 078X | 7 digits (the usual way, so it wins ties)
  return a.score > b.score + 2 ? [m.slice(0, 3), ...a.groups] : [m.slice(0, 4), ...b.groups];
}

// ─────────

const isPhone = (m: string) => /^07\d{9}$/.test(m);

/** the line of RULES that writes this number (null = the general cut) */
// NEW SITE (Asiacell, 077): the owner's rules above were written for Zain's 078. An 077 number is cut exactly as the
// same number with 078 would be, then its own third digit is put back, so no digit is ever changed.
const asRuleNumber = (m: string) => (m.startsWith('077') ? '078' + m.slice(3) : m);
export const ruleOf = (m: string): string | null => (isPhone(m) && RULES.find((r) => fit(r, asRuleNumber(m).slice(1)))) || null;

const cache = new Map<string, string[]>();

/** the number as groups, e.g. ["0787", "444", "8888"] */
export function groups(m: string): string[] {
  const hit = cache.get(m);
  if (hit) return hit;
  let out: string[];
  const rule = ruleOf(m);
  const r = asRuleNumber(m);
  if (rule) {
    const [head, ...rest] = fit(rule, r.slice(1))!;
    out = [`0${head}`, ...rest];
  } else out = isPhone(m) ? generalCut(r) : [m];
  if (r !== m) out[0] = m.slice(0, 3) + out[0].slice(3); // put the real 077 back
  cache.set(m, out);
  return out;
}

/** 07874448888 → "0787.444.8888" */
export const fmt = (m: string) => groups(m).join(SEP);

/** the shape of the special part, digits replaced by letters in order of appearance: 444.8888 → "AAA.BBBB".
    Numbers with the same shape look alike, so lists put them side by side. A number that opens with a long
    block (078800000.27, 0788887.1989) is grouped by that block: it is what those numbers share. */
export function shape(m: string): string {
  const [head, ...rest] = groups(m);
  return head.length > 5 ? head : rest.map(letters).join(SEP);
}
