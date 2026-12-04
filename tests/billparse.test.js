// Bill reading from PDF text. Layouts are made up to match the labels TNEB bills print
// (Service No, Consumption, Bill Amount, Max Dmd, Sanctioned Load, Phase, Solar RTS).
// Replace or add to these with text from real bills as they come in.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../backend/billparse.js');

const parse = text => P.parseRows(P.rowsFromText(text));

test('single bill — "Label : value" lines', () => {
  const r = parse(`
TAMIL NADU POWER DISTRIBUTION CORPORATION LIMITED
Service No : 03-129-005-953          Tariff : LA1A
Name : D SARAVANAKUMAR
Sanctioned Load : 6 KW               Phase : 3
Assessment Date : 12-10-2026
Previous Reading : 10234             Current Reading : 11102
Consumption : 868 Units
Max Dmd (KW) : 4.62
Bill Amount : Rs. 6,036.00
Solar RTS : NO`);
  assert.equal(r.serviceNo, '03-129-005-953');
  assert.equal(r.name, 'D SARAVANAKUMAR');
  assert.equal(r.sanctionedLoadKw, 6);
  assert.equal(r.phase, 'three');
  assert.equal(r.solarRts, false);
  assert.deepEqual(r.bills, [{ date: '2026-10-12', units: 868, amount: 6036, maxDemandKw: 4.62 }]);
});

test('single bill — values in the cell under each label', () => {
  const r = parse(`
Service Connection No        Consumer Name
03 129 005 953               R KAMALA
Bill Date      Consumption      Bill Amount      Max Dmd
05/08/2026     742              4,253.00         4.6
Connected Load: 4000 W   Single Phase   Solar RTS: YES`);
  assert.equal(r.serviceNo, '03-129-005-953');
  assert.equal(r.name, 'R KAMALA');
  assert.equal(r.sanctionedLoadKw, 4);
  assert.equal(r.phase, 'single');
  assert.equal(r.solarRts, true);
  assert.deepEqual(r.bills, [{ date: '2026-08-05', units: 742, amount: 4253, maxDemandKw: 4.6 }]);
});

test('history table — six bills, newest first, come back oldest first', () => {
  const r = parse(`
Service No: 03-129-005-953
Asmt Date     Reading     Consumption     Bill Amount     Max Dmd
12-10-2026    11102       868             6,036           4.62
12-08-2026    10234       990             7,315           5.10
12-06-2026    9244        835             5,690           4.80
12-04-2026    8409        968             7,083           5.05
12-02-2026    7441        742             4,253           4.60
12-12-2025    6699        610             3,031           4.20
Total                     5013            33,408`);
  assert.equal(r.bills.length, 6);
  const merged = P.merge([r]);
  assert.deepEqual(merged.bills.map(b => b.units), [610, 742, 968, 835, 990, 868]);
  assert.deepEqual(merged.bills.map(b => b.amount), [3031, 4253, 7083, 5690, 7315, 6036]);
  assert.equal(merged.bills[0].date, '2025-12-12');
  assert.equal(merged.bills[5].maxDemandKw, 4.62);
});

test('history table with month names and no max demand column', () => {
  const r = parse(`
Bill Date       Units      Amount
15-Jan-2026     520        2,380
15-Mar-2026     480        1,996`);
  assert.deepEqual(r.bills, [
    { date: '2026-01-15', units: 520, amount: 2380, maxDemandKw: null },
    { date: '2026-03-15', units: 480, amount: 1996, maxDemandKw: null }
  ]);
});

test('several PDFs merge, keep the latest 6 and drop repeats', () => {
  const one = (d, u, a) => parse(`Service No : 03-129-005-953\nBill Date : ${d}\nConsumption : ${u}\nBill Amount : ${a}`);
  const files = [
    one('10-02-2026', 700, 4000), one('10-04-2026', 720, 4100), one('10-06-2026', 760, 4400),
    one('10-08-2026', 800, 4900), one('10-10-2026', 820, 5100), one('10-12-2025', 650, 3500),
    one('10-12-2026', 840, 5300), one('10-12-2026', 840, 5300)
  ];
  const m = P.merge(files);
  assert.equal(m.serviceNo, '03-129-005-953');
  assert.deepEqual(m.bills.map(b => b.units), [700, 720, 760, 800, 820, 840]);
});

test('nothing to read — a scanned bill gives no figures', () => {
  const r = P.parseRows(P.rowsFromItems([]));
  assert.equal(r.textLength, 0);
  assert.deepEqual(r.bills, []);
});

test('pdf.js items are grouped into rows and cells by position', () => {
  const items = [
    { str: 'Consumption', x: 100, y: 500, w: 60 }, { str: 'Bill', x: 220, y: 500, w: 18 }, { str: 'Amount', x: 241, y: 500, w: 36 },
    { str: '868', x: 110, y: 486, w: 18 }, { str: '6,036', x: 230, y: 486.8, w: 28 }
  ];
  const rows = P.rowsFromItems(items);
  assert.deepEqual(rows.map(r => r.cells.map(c => c.text)), [['Consumption', 'Bill Amount'], ['868', '6,036']]);
  assert.deepEqual(P.parseRows(rows).bills, [{ date: null, units: 868, amount: 6036, maxDemandKw: null }]);
});

test('dates and numbers', () => {
  assert.equal(P.toDate('5/8/26'), '2026-08-05');
  assert.equal(P.toDate('31-13-2026'), null);
  assert.equal(P.toNum('Rs. 1,23,456.50'), 123456.5);
});
