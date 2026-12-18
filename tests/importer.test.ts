import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inThousands, normalizeMsisdn, parsePrice, pickSheet, readNumbers } from '../src/lib/importer.ts';

const ok = (v: unknown) => { const r = normalizeMsisdn(v); return r.ok ? r.msisdn : r.reason; };

test('numbers in any written form become 07XXXXXXXXX', () => {
  assert.equal(ok('07781234567'), '07781234567');
  assert.equal(ok('7781234567'), '07781234567');
  assert.equal(ok(7781234567), '07781234567');            // Excel number
  assert.equal(ok('+964 778 123 4567'), '07781234567');
  assert.equal(ok('00964-778-123-4567'), '07781234567');
  assert.equal(ok('964 7781234567'), '07781234567');
  assert.equal(ok('٠٧٧٨١٢٣٤٥٦٧'), '07781234567');          // Arabic-Indic
  assert.equal(ok('۰۷۷۱ ۱۲۳ ۴۵۶۷'), '07711234567');        // Persian
  assert.equal(ok('(0778) 123-4567'), '07781234567');
  assert.equal(ok('7.781234567E+9'), '07781234567');      // Excel scientific
});

test('refused with a reason', () => {
  assert.equal(ok(''), 'empty');
  assert.equal(ok(null), 'empty');
  assert.equal(ok('abc'), 'not_a_number');
  assert.equal(ok('0778123456'), 'wrong_length');
  assert.equal(ok('077812345678'), 'wrong_length');
  assert.equal(ok('07801234567'), 'not_asiacell');            // Zain
  assert.equal(ok('07501234567'), 'not_asiacell');            // Korek
  assert.equal(ok('01712345678'), 'not_mobile');
});

test('prices are read, never guessed', () => {
  assert.deepEqual(parsePrice(1500000), { kind: 'price', value: 1500000 });
  assert.deepEqual(parsePrice('1,500,000'), { kind: 'price', value: 1500000 });
  assert.deepEqual(parsePrice('1.500.000 د.ع'), { kind: 'price', value: 1500000 });
  assert.deepEqual(parsePrice('١٬٥٠٠٬٠٠٠'), { kind: 'price', value: 1500000 });
  assert.deepEqual(parsePrice('1.5 مليون'), { kind: 'price', value: 1500000 });
  assert.deepEqual(parsePrice('750 ألف'), { kind: 'price', value: 750000 });
  assert.deepEqual(parsePrice('250 الف دينار'), { kind: 'price', value: 250000 });
  assert.deepEqual(parsePrice(''), { kind: 'none' });
  assert.deepEqual(parsePrice(null), { kind: 'none' });
  assert.deepEqual(parsePrice('عند الطلب'), { kind: 'on_request' });
  assert.equal(parsePrice('250').kind, 'unclear');        // 250 دينار? 250 ألف? → ask
  assert.equal(parsePrice('غالي').kind, 'unclear');
  assert.equal(parsePrice(12.5).kind, 'unclear');
});

test('a sheet with a header, prices, duplicates and bad rows', () => {
  const r = readNumbers([
    ['الرقم', 'السعر'],
    ['7781234567', '1,000,000'],
    ['07781234567', '2,000,000'],     // duplicate of row 2
    ['07801234567', '500,000'],       // Zain
    ['0778 999 0000', ''],            // no price
    ['07789990001', 'عند الطلب'],
    ['07789990002', '300'],           // unclear
    [null, null],                     // empty row: ignored
  ]);
  assert.equal(r.numberColumn, 0);
  assert.equal(r.priceColumn, 1);
  assert.deepEqual(r.ok.map((x) => [x.msisdn, x.price, x.priceOnRequest]), [
    ['07781234567', 1000000, false], ['07789990000', null, false], ['07789990001', null, true], ['07789990002', null, false],
  ]);
  assert.deepEqual(r.duplicates, [{ row: 3, msisdn: '07781234567', firstRow: 2 }]);
  assert.deepEqual(r.rejected, [{ row: 4, value: '07801234567', reason: 'not_asiacell' }]);
  assert.deepEqual(r.unclearPrices, [{ row: 7, msisdn: '07789990002', text: '300' }]);
});

test('no header, numbers in the second column, price column found by its values', () => {
  const r = readNumbers([[1, 7781234567, 250000], [2, 7781234568, 300000], [3, 7781234569, null]]);
  assert.equal(r.numberColumn, 1);
  assert.equal(r.priceColumn, 2);
  assert.equal(r.ok.length, 3);
  assert.equal(r.ok[2].price, null);
});

test('the client Excel shape: one column, no zero, no prices', () => {
  const r = readNumbers([[7744442002], [7716616161], [7744442002]]);
  assert.equal(r.priceColumn, null);
  assert.equal(r.ok.length, 2);
  assert.equal(r.duplicates.length, 1);
});

test("the owner's price Excel (30 Nov): prices in thousands, one written as مليون, numbers saved with dots", () => {
  const r = readNumbers([
    ['الرقم', 'السعر'],
    [7744442002, 500], [7770005553, 150], [77800000.28, 1750], [778888000.1, 2000],
    ['77.78.87.87.87', '2500'], [7747444444, '13مليون'], [7770400600, '1,250'], [7770400700, 250],
  ]);
  assert.equal(r.thousands, true);
  assert.deepEqual(r.unclearPrices, []);
  assert.deepEqual(r.ok.map((x) => [x.msisdn, x.price]), [
    ['07744442002', 500_000], ['07770005553', 150_000], ['07780000028', 1_750_000], ['07788880001', 2_000_000],
    ['07778878787', 2_500_000], ['07747444444', 13_000_000], ['07770400600', 1_250_000], ['07770400700', 250_000],
  ]);
});

test('thousands only when the whole column says so; a bare 1500 alone is asked about, never 1,500 dinars', () => {
  assert.equal(inThousands([150, 200, 1500]), false);            // only two under 1,000
  assert.equal(inThousands([150, 200, 250, 500_000]), false);    // mixed units
  assert.equal(inThousands([150000, 250000, 1500000]), false);
  assert.equal(parsePrice(1500).kind, 'unclear');
  assert.equal(parsePrice('1,250').kind, 'unclear');
  assert.equal(parsePrice(13, true).kind, 'unclear');            // 13 ألف? 13 مليون? → ask
  const mixed = readNumbers([['الرقم', 'السعر'], [7744442002, 150], [7744442003, 200], [7744442004, 250], [7744442005, 500000]]);
  assert.equal(mixed.thousands, false);
  assert.deepEqual(mixed.ok.map((x) => x.price), [null, null, null, 500000]);
});

test('a workbook with a summary sheet first: the sheet with the numbers is used', () => {
  const list = [['الرقم', 'السعر'], [7744442002, 500]];
  assert.equal(pickSheet([{ data: [['السعر', 'عدد الارقام'], [150, 33]] }, { data: list }]), list);
});
