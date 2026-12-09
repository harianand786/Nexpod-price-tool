// Acceptance tests from the Build Spec ("Acceptance tests"). Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/engine.js');
const cfg = require('../src/config.js');

const near = (actual, expected, tol, label) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: expected ${expected} ± ${tol}, got ${actual}`);

test('§1 tariff', () => {
  near(E.bill(220, cfg), 94, 0.001, 'bill(220)');
  near(E.bill(500, cfg), 1570, 0.001, 'bill(500)');
  near(E.bill(510, cfg), 2124, 0.001, 'bill(510)');
  near(E.bill(745.29, cfg), 4253, 0.5, 'bill(745.29)');
  near(E.bill(967.67, cfg), 6531, 0.5, 'bill(967.67)');
  near(E.bill(1178.84, cfg), 8936, 0.5, 'bill(1178.84)');
});

test('§2 units from amount', () => {
  assert.throws(() => E.unitsFromAmount(1800, cfg), e => e.code === 'AMOUNT_IN_GAP');
  assert.throws(() => E.unitsFromAmount(2040, cfg), e => e.code === 'AMOUNT_IN_GAP');
  near(E.unitsFromAmount(1570, cfg), 500, 0.01, 'units(1570)');
  near(E.unitsFromAmount(2500, cfg), 554.8, 0.05, 'units(2500)');
  assert.deepEqual(E.amountGap(cfg), { from: 1570, to: 2040 });
});

const noBills = [
  // amount, unitsYr, panels, kWp, invKw, phase, net, after2m, saving, payback
  [2500, 3329, 4, 2.4, 5, 'single', 76800, 183, 13901, 5.5],
  [4000, 4311, 5, 3.0, 5, 'single', 102000, 229, 22626, 4.5],
  [6000, 5503, 7, 4.2, 6.2, 'single', 174000, 321, 34077, 5.1],
  [10000, 7626, 9, 5.4, 8, 'three', 216000, 412, 57527, 3.8],
  [15000, 10223, 12, 7.2, 10, 'three', 288000, 550, 86703, 3.3],
  [25000, 15418, 16, 9.6, 10, 'three', 384000, 1109, 143345, 2.7]
];

for (const [amount, unitsYr, panels, kwp, invKw, phase, net, after2m, saving, payback] of noBills) {
  test(`no-bills path ₹${amount}`, () => {
    const r = E.plan({ usage: E.usageFromAmount(amount, cfg), phase: 'three' }, cfg);
    near(r.usage.nowUnitsYear, unitsYr, 1, 'units/yr');
    assert.equal(r.solar.panels, panels);
    assert.equal(r.solar.kwp, kwp);
    assert.equal(r.inverter.kw, invKw);
    assert.equal(r.inverter.phase, phase);
    near(r.money.netCost, net, 1, 'net cost');
    near(r.money.billAfter2m, after2m, 1, 'bill after / 2 mo');
    near(r.money.savingYear, saving, 1, 'saving');
    near(r.money.paybackYears, payback, 0.1, 'payback');
    assert.equal(r.solar.capped, amount === 25000);
    if (amount === 25000) assert.ok(r.flags.some(f => f.code === 'CAPPED_10KW'));
  });
}

const dhaliyurBills = [745.29, 967.67, 1178.84, 820, 900, 862.48].map((units, i) => ({
  units, maxDemandKw: [6.1, 6.46, 6.96, 6.2, 6.4, 6.3][i]
}));
const dhaliyurUsage = () => E.usageFromBills(dhaliyurBills, { sanctionedLoadKw: 6, phase: 'three', tariff: 'LA1A', solarRts: 'NO' }, cfg);

test('pilot end-to-end — Dhaliyur with long-range SUV at 100 km', () => {
  const usage = dhaliyurUsage();
  near(usage.unitsYear, 5474.28, 0.001, 'units now');
  const r = E.plan({ usage, evs: [{ type: 'car', bucket: '4W-L', km: 100 }], phase: 'three', roof: { lengthM: 10, widthM: 6 } }, cfg);
  near(r.usage.evUnitsYear, 6915, 1, 'EV kWh/yr');
  assert.equal(r.extras.evKw[0], 4.7);
  near(r.usage.totalUnitsYear, 12389, 1, 'total');
  near(r.solar.kwpNeeded, 8.49, 0.005, 'kWp needed');
  assert.equal(r.solar.panels, 15);
  assert.equal(r.solar.kwp, 9.0);
  assert.equal(r.solar.panelType, 'Non-DCR');
  assert.deepEqual([r.inverter.kw, r.inverter.phase], [10, 'three']);
  assert.ok(!r.flags.some(f => f.code === 'THREE_PHASE_NEEDED'));
  near(r.money.price, 360000, 1, 'price');
  assert.equal(r.money.subsidy, 0);
  near(r.money.baselineYear, 115013, 1, 'baseline');
  near(r.money.billAfter2m, 687, 1, 'bill after / 2 mo');
  near(r.money.savingYear, 110892, 1, 'saving');
  near(r.money.paybackYears, 3.2, 0.1, 'payback');
  assert.equal(r.roof.sqft, 597);
  assert.deepEqual([r.roof.rows, r.roof.cols, r.roof.orientation], [3, 5, 'landscape']);
  near(r.roof.xM, 12.47, 0.005, 'roof x');
  near(r.roof.yM, 4.44, 0.005, 'roof y');
  const s = r.flags.find(f => f.code === 'SANCTIONED_LOAD_UP');
  assert.ok(s, 'sanctioned load flag');
  assert.equal(s.kw, 15);
  // The spec's sample response says a 12.47 × 4.44 m rectangle "fits" 10 × 6 m. It does not; the geometry rule wins.
  assert.equal(r.roof.fits, false);
});

test('EV bought in the last 12 months: only the months not yet in the bills are added', () => {
  const usage = dhaliyurUsage(), ev = { type: 'car', bucket: '4W-L', km: 100 };
  const fresh = E.plan({ usage, evs: [ev], phase: 'three' }, cfg);
  const bought = E.plan({ usage, evs: [{ ...ev, inBillsMonths: 4 }], phase: 'three' }, cfg);
  near(bought.usage.evUnitsYear, fresh.usage.evUnitsYear * 8 / 12, 0.01, 'EV kWh/yr, 8 months added');
  near(bought.extras.ev[0].fullKwhYear, 6915, 1, 'full EV kWh/yr kept for display');
  assert.equal(bought.extras.ev[0].inBillsMonths, 4);
  assert.ok(bought.solar.kwpNeeded < fresh.solar.kwpNeeded, 'smaller plant');
  const all = E.plan({ usage, evs: [{ ...ev, inBillsMonths: 99 }], phase: 'three' }, cfg);
  assert.equal(all.usage.evUnitsYear, 0, 'a full year already in the bills adds nothing');
});

test('pilot — same customer, no EV', () => {
  const r = E.plan({ usage: dhaliyurUsage(), phase: 'three' }, cfg);
  assert.equal(r.solar.panels, 7);
  assert.equal(r.solar.kwp, 4.2);
  assert.equal(r.inverter.kw, 6.2);
  near(r.money.netCost, 174000, 1, 'net');
  near(r.money.billAfter2m, 321, 1, 'bill after');
  near(r.money.paybackYears, 5.2, 0.1, 'payback');
});

test('edge — 4.8 kWp needs a 7 kW three-phase inverter', () => {
  const inv = E.inverterFor(8, 600, cfg);
  assert.deepEqual([inv.kw, inv.phase], [7, 'three']);
  // 8 panels: 4.8 kWp needs 4.2–4.8 kWp → 6,132–7,008 units/yr
  const r = E.plan({ usage: { unitsYear: 6800, costYear: 0 }, phase: 'single' }, cfg);
  assert.equal(r.solar.kwp, 4.8);
  assert.ok(r.flags.some(f => f.code === 'THREE_PHASE_NEEDED'));
});

test('edge — 5 bills scale by 6/5 and warn', () => {
  const u = E.usageFromBills([500, 600, 700, 800, 900].map(units => ({ units })), {}, cfg);
  near(u.unitsYear, 3500 * 6 / 5, 0.001, 'scaled');
  assert.ok(u.warnings.some(w => w.code === 'FEWER_THAN_6_BILLS'));
});

test('bill sub total — sums units and amounts, prices a missing amount, keeps the highest max demand', () => {
  const t = E.billTotals([
    { units: 500, amount: 2000, maxDemandKw: 3.2 },
    { units: 600, amount: null, maxDemandKw: 4.1 },
    { units: 700, amount: 3100, maxDemandKw: null },
    { units: NaN, amount: 999 }, null
  ], cfg);
  assert.equal(t.count, 3);
  assert.equal(t.units, 1800);
  near(t.amount, 2000 + E.bill(600, cfg) + 3100, 0.001, 'amount');
  assert.equal(t.estimatedAmounts, 1);
  assert.equal(t.maxDemandKw, 4.1);
  assert.equal(t.avgUnits, 600);
  near(t.avgAmount, t.amount / 3, 0.001, 'average amount');
  assert.deepEqual(E.billTotals([], cfg), { count: 0, units: 0, amount: 0, estimatedAmounts: 0, maxDemandKw: null, avgUnits: 0, avgAmount: 0 });
});

test('bill sub total matches the yearly usage (sub total × 6 ÷ bills)', () => {
  const t = E.billTotals(dhaliyurBills, cfg), u = dhaliyurUsage();
  near(u.unitsYear, t.units * 6 / t.count, 0.001, 'units a year');
  near(u.costYear, t.amount * 6 / t.count, 0.001, 'cost a year');
  assert.equal(u.maxDemandKw, t.maxDemandKw);
});

test('edge — reading gap and existing solar', () => {
  const u = E.usageFromBills([
    { units: 500, initialReading: 0, finalReading: 500 },
    { units: 500, initialReading: 520, finalReading: 1020 }
  ], { solarRts: 'YES' }, cfg);
  assert.ok(u.warnings.some(w => w.code === 'READING_GAP'));
  assert.ok(u.warnings.some(w => w.code === 'EXISTING_SOLAR'));
});

test('edge — non-LA1A is stopped', () => {
  assert.throws(() => E.usageFromBills([{ units: 100 }], { tariff: 'LA2' }, cfg), e => e.code === 'NOT_LA1A');
});

test('edge — km of 0 or above 500 is rejected', () => {
  assert.throws(() => E.evEnergy({ type: 'car', bucket: 0, km: 0 }, cfg), e => e.code === 'EV_KM');
  assert.throws(() => E.evEnergy({ type: 'car', bucket: 0, km: 501 }, cfg), e => e.code === 'EV_KM');
});

test('reference extras — §4 distance table and §5 watts', () => {
  const kw = (type, bucket, distance) => E.extraKw(E.evEnergy({ type, bucket, distance }, cfg), cfg);
  assert.deepEqual([0, 1, 2].map(d => kw('car', 0, d)), [1.5, 2.0, 3.3]);
  assert.deepEqual([0, 1, 2].map(d => kw('car', 1, d)), [1.8, 2.4, 4.0]);
  assert.deepEqual([0, 1, 2].map(d => kw('car', 2, d)), [2.1, 2.8, 4.7]);
  assert.deepEqual(cfg.appliances.ac.map(a => E.extraW(a.kwh, cfg)), [490, 680, 900]);
  assert.deepEqual(cfg.appliances.induction.slice(1).map(a => E.extraW(a.kwh, cfg)), [190, 480, 670]);
  assert.equal(E.extraW(cfg.appliances.geyserKwh, cfg), 330);
});

test('700 W panels cap at 14 and use the kWp + 2 rule', () => {
  const r = E.plan({ usage: { unitsYear: 30000, costYear: 0 }, panelW: 700, phase: 'three' }, cfg);
  assert.equal(r.solar.panels, 14);
  assert.equal(r.solar.kwp, 9.8);
  assert.equal(r.inverter.kw, 10);
  assert.deepEqual(E.inverterFor(4, 700, cfg), { brand: 'Deye', kw: 5, phase: 'single' });
});

test('report extras — lifetime, return and impact (₹4,000 bill)', () => {
  const r = E.plan({ usage: E.usageFromAmount(4000, cfg), phase: 'single' }, cfg);
  // 3.0 kWp × 1431 = 4293 units/yr; 25 years at 0.5%/yr ageing → factor (1 − 0.995^25) / 0.005 ≈ 23.555
  near(r.lifetime.factor, 23.555, 0.001, 'lifetime factor');
  near(r.lifetime.generation, 101122, 5, 'lifetime units');
  near(r.lifetime.saving, 22626 * 23.555, 60, 'lifetime saving');
  near(r.money.roiPercent, 22.18, 0.05, 'return %');
  near(r.lifetime.co2Tonnes, 72.8, 0.1, 'CO2 tonnes');
  assert.equal(r.lifetime.trees, 134);
  assert.equal(r.lifetime.years, 25);
});
