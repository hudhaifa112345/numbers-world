import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GIFTS, NUMBERS_LIST, placeOf, rangeKey, rangeLabel, say } from '../src/lib/bands.ts';

// every price in the owner's Excel of 30 Nov, in thousands, and the 75 he added on 1 Dec
const EXCEL = [75, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 750, 850, 900, 950, 1050, 1250, 1500, 1750, 1850, 2000, 2500, 13000];

test('the list reads exactly as the owner wants it', () => {
  assert.deepEqual(NUMBERS_LIST.map((r) => rangeLabel(r) + (r.tag ? ` ${r.tag}` : '')), [
    '75 ألف', 'من 150 إلى 200 ألف', '250 ألف', '300 ألف', '350 ألف', '400 ألف', '450 ألف', '500 ألف', '550 ألف', 'من 600 إلى 750 ألف',
    '850 ألف', 'من 900 ألف إلى مليون و250 ألف', 'مليون ونص', 'من مليون و750 ألف إلى مليونين', 'مليونين ونص VIP', '13 مليون VVIP']);
});

test('every price in the Excel has a line, lines rise and never overlap, every line is used', () => {
  for (const p of EXCEL) assert.ok(NUMBERS_LIST.includes(placeOf(p * 1000, NUMBERS_LIST)), `${p}`);
  NUMBERS_LIST.forEach((r, i) => assert.ok(r.from <= r.to && (i === 0 || r.from > NUMBERS_LIST[i - 1].to), rangeKey(r)));
  assert.equal(new Set(EXCEL.map((p) => placeOf(p * 1000, NUMBERS_LIST))).size, NUMBERS_LIST.length);
  assert.equal(new Set(NUMBERS_LIST.map(rangeKey)).size, NUMBERS_LIST.length);
});

test('a price outside the list gets its own place', () => {
  assert.deepEqual(placeOf(800_000, NUMBERS_LIST), { from: 800_000, to: 800_000 });
  assert.equal(rangeKey(placeOf(800_000, NUMBERS_LIST)), 'price-800');
  assert.equal(rangeKey(placeOf(275_500, NUMBERS_LIST)), 'price-275500iqd');
  assert.equal(rangeKey(NUMBERS_LIST[0]), 'price-75');
  assert.equal(rangeKey(NUMBERS_LIST[1]), 'price-150-200');
});

test('prices in plain words', () => {
  assert.deepEqual([150_000, 1_000_000, 1_250_000, 1_500_000, 2_000_000, 2_500_000, 3_000_000, 13_000_000].map(say),
    ['150 ألف', 'مليون', 'مليون و250 ألف', 'مليون ونص', 'مليونين', 'مليونين ونص', '3 ملايين', '13 مليون']);
});

test('gifts: half a year with 2.5 million (VIP), exactly half of what comes with 13 million (VVIP)', () => {
  assert.deepEqual(GIFTS.VIP!.map((g) => `${g.what} ${g.detail}`), ['إنترنت مفتوح لمدة نصف سنة', 'رصيد 720,000 د.ع لكل الشبكات', '1,200 رسالة لكل الشبكات']);
  assert.deepEqual(GIFTS.VVIP!.map((g) => `${g.what} ${g.detail}`), ['إنترنت مفتوح طوال السنة', 'رصيد 1,440,000 د.ع لكل الشبكات', '2,400 رسالة لكل الشبكات']);
});
