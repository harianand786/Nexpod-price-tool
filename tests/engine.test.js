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
  [2500, 3329, 5, 3.0, 5, 'single', 134000, 234, 13598, 9.9],
  [4000, 4311, 6, 3.6, 5, 'single', 165800, 280, 22318, 7.4],
  [6000, 5503, 7, 4.2, 5, 'single', 197600, 327, 34038, 5.8],
  [10000, 7626, 10, 6.0, 8, 'three', 355000, 467, 57197, 6.2],
  [15000, 10223, 13, 7.8, 10, 'three', 428800, 607, 86356, 5.0],
  [25000, 15418, 16, 9.6, 10, 'three', 502600, 906, 144565, 3.5]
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
  near(r.solar.kwpNeeded, 9.334, 0.005, 'kWp needed');
  assert.equal(r.solar.panels, 16);
  assert.equal(r.solar.kwp, 9.6);
  assert.equal(r.solar.panelType, 'Non-DCR');
  assert.deepEqual([r.inverter.kw, r.inverter.phase], [10, 'three']);
  assert.ok(!r.flags.some(f => f.code === 'THREE_PHASE_NEEDED'));
  near(r.money.price, 502600, 1, 'price');
  assert.equal(r.money.subsidy, 0);
  near(r.money.baselineYear, 115013, 1, 'baseline');
  near(r.money.billAfter2m, 748, 1, 'bill after / 2 mo');
  near(r.money.savingYear, 110528, 1, 'saving');
  near(r.money.paybackYears, 4.5, 0.1, 'payback');
  assert.equal(r.roof.sqft, 613);
  assert.deepEqual([r.roof.rows, r.roof.cols, r.roof.orientation], [2, 8, 'portrait']);
  near(r.roof.xM, 10.212, 0.005, 'roof x');
  near(r.roof.yM, 5.576, 0.005, 'roof y');
  const s = r.flags.find(f => f.code === 'SANCTIONED_LOAD_UP');
  assert.ok(s, 'sanctioned load flag');
  assert.equal(s.kw, 15);
  // The calculated rectangle is wider than the supplied roof.
  assert.equal(r.roof.fits, false);
});

test('pricing spec Dhaliyur mid-size car acceptance', () => {
  const r = E.plan({ usage: dhaliyurUsage(), evs: [{ type: 'car', bucket: '4W-M', km: 100 }], phase: 'three' }, cfg);
  assert.equal(r.solar.panels, 16);
  assert.equal(r.solar.kwp, 9.6);
  assert.equal(r.money.netCost, 502600);
  near(r.money.baselineYear, 102132, 1, 'baseline');
  near(r.money.billAfter2m, 748, 1, 'bill after');
  near(r.money.savingYear, 97646, 1, 'saving');
  near(r.money.moneyBackYears, 4.82, 0.01, 'money back');
  near(r.money.gain10Year, 637648, 2, 'ten year gain');
  assert.equal(r.money.microInverterAddOn, 30700);
});

test('EV already in bills is removed from home use and added once', () => {
  const usage = E.usageFromBills(Array(6).fill(0).map(() => ({ units: 1500 })), {}, cfg), ev = { type: 'car', bucket: '4W-L', km: 100 };
  const fresh = E.plan({ usage, evs: [ev], phase: 'three' }, cfg);
  const bought = E.plan({ usage, evs: [{ ...ev, inBillsMonths: 4 }], phase: 'three' }, cfg);
  near(bought.usage.evUnitsYear, fresh.usage.evUnitsYear, 0.01, 'full EV energy');
  near(bought.usage.nowUnitsYear, usage.unitsYear - fresh.usage.evUnitsYear * 4 / 12, 0.01, 'home units exclude EV charging already billed');
  near(bought.extras.ev[0].fullKwhYear, 6915, 1, 'full EV kWh/yr kept for display');
  assert.equal(bought.extras.ev[0].inBillsMonths, 4);
  assert.ok(bought.solar.kwpNeeded < fresh.solar.kwpNeeded, 'smaller plant');
  const all = E.plan({ usage, evs: [{ ...ev, inBillsMonths: 99 }], phase: 'three' }, cfg);
  near(all.usage.evUnitsYear, fresh.usage.evUnitsYear, 0.01, 'the EV remains one yearly load');
});

test('July EV charging appears inside the equal September and November manual bill bars', () => {
  const usage = E.usageFromAmount(25000, cfg);
  usage.billMonths = ['2026-01', '2026-03', '2026-05', '2026-07', '2026-09', '2026-11'];
  const ev = { type: 'car', bucket: '4W-S', km: cfg.distance.car[0], chargingSince: '2026-07', inBillsMonths: 5 };
  const r = E.plan({ usage, evs: [ev], appliances: { ac: [1, 0, 0], geyser: 2 }, phase: 'single' }, cfg);
  assert.deepEqual(r.usage.evBillUnits.slice(0, 4), [0, 0, 0, 0]);
  near(r.usage.evBillUnits[4] + r.usage.evBillUnits[5], r.usage.evUnitsYear / 3, 0.01, 'September and November charging');
  near(r.usage.homeBillUnits[0], usage.units2m, 0.01, 'January bar stays at the entered bill units');
  near(r.usage.homeBillUnits[3], usage.units2m, 0.01, 'July bar stays at the entered bill units');
  near(r.usage.homeBillUnits[4] + r.usage.evBillUnits[4], usage.units2m, 0.01, 'September estimate includes EV charging');
  near(r.usage.homeBillUnits[5] + r.usage.evBillUnits[5], usage.units2m, 0.01, 'November bar has no extra height');
  near(r.usage.totalUnitsYear, usage.unitsYear + r.usage.evUnitsYear * 2 / 3 + cfg.appliances.ac[0].kwh + 2 * cfg.appliances.geyserKwh, 0.01, 'full-year EV charging is counted once');
});

test('a dated July bill stays EV-free when charging starts in July', () => {
  const dates = ['2026-01-20', '2026-03-20', '2026-05-20', '2026-07-20', '2026-09-20', '2026-11-20'];
  const usage = E.usageFromBills(dates.map(date => ({ units: 1500, date })), {}, cfg);
  const r = E.plan({ usage, evs: [{ type: 'car', bucket: '4W-S', km: 45, chargingSince: '2026-07' }], phase: 'single' }, cfg);
  assert.deepEqual(r.usage.evBillUnits.slice(0, 4), [0, 0, 0, 0]);
  assert.ok(r.usage.evBillUnits[4] > 0 && r.usage.evBillUnits[5] > 0);
});

test('EV start month splits billed charging from home usage for the report', () => {
  const dates = ['2026-01-01', '2026-03-01', '2026-05-01', '2026-07-01', '2026-09-01', '2026-11-01', '2027-01-01'];
  const usage = E.usageFromBills(Array.from({ length: 6 }, (_, i) => ({ units: 1500, date: dates[i + 1], periodFrom: dates[i], periodTo: dates[i + 1] })), {}, cfg);
  const r = E.plan({ usage, evs: [{ type: 'car', bucket: '4W-M', km: 100, chargingSince: '2026-09', inBillsMonths: 4 }], phase: 'three' }, cfg);
  assert.deepEqual(r.usage.evBillUnits.slice(0, 4), [0, 0, 0, 0]);
  const septemberShare = (Date.parse('2026-11-01T00:00:00Z') - Date.parse('2026-09-15T00:00:00Z')) / (Date.parse('2026-11-01T00:00:00Z') - Date.parse('2026-09-01T00:00:00Z'));
  near(r.usage.evBillUnits[4], r.usage.evUnitsYear / 6 * septemberShare, 0.01, 'September bill is partially charged even when it has a bill date');
  near(r.usage.evBillUnits[5], r.usage.evUnitsYear / 6, 0.01, 'November bill is fully charged');
  r.usage.homeBillUnits.forEach((home, i) => near(home + r.usage.evBillUnits[i], usage.billUnits[i], 0.01, 'bar split preserves bill units'));
});

test('EV in bills warning catches an implausibly small home remainder', () => {
  const usage = E.usageFromBills([600, 600, 700, 600, 600, 600].map(units => ({ units })), {}, cfg);
  const r = E.plan({ usage, evs: [{ type: 'car', bucket: '4W-M', km: 100, billShares: [0, 0, 1, 0, 0, 0] }], phase: 'three' }, cfg);
  assert.ok(r.flags.some(f => f.code === 'EV_IN_BILLS_CHECK'));
  assert.equal(r.usage.homeBillUnits[2], 0);
});

test('Padmini existing EV charging is counted once', () => {
  const units = [1068, 796, 1743, 1466, 556.89, 573.85];
  const usage = E.usageFromBills(units.map(u => ({ units: u })), {}, cfg);
  const r = E.plan({ usage, evs: [{ type: 'car', bucket: '4W-M', km: 100, billShares: [0, 0, 1, 1, 0, 0] }], appliances: { ac: [0, 2, 0] }, phase: 'single' }, cfg);
  near(r.usage.nowUnitsYear, 4270.6, 1, 'home units after EV subtraction');
  near(r.usage.totalUnitsYear, 12066, 1, 'total after adding EV once');
  assert.equal(r.solar.panels, 16);
  assert.ok(!r.flags.some(f => f.code === 'EV_IN_BILLS_CHECK'));
});

test('pilot — same customer, no EV', () => {
  const r = E.plan({ usage: dhaliyurUsage(), phase: 'three' }, cfg);
  assert.equal(r.solar.panels, 7);
  assert.equal(r.solar.kwp, 4.2);
  assert.equal(r.inverter.kw, 5);
  near(r.money.netCost, 197600, 1, 'net');
  near(r.money.billAfter2m, 327, 1, 'bill after');
  near(r.money.paybackYears, 5.8, 0.1, 'payback');
});

test('edge — 4.8 kWp needs a 6 kW three-phase inverter', () => {
  const inv = E.inverterFor(8, 600, cfg);
  assert.deepEqual([inv.kw, inv.phase], [6, 'three']);
  // 8 panels: 4.8 kWp needs 4.2–4.8 kWp → 6,132–7,008 units/yr
  const r = E.plan({ usage: { unitsYear: 4.8 * 1460 / 1.1, costYear: 0 }, phase: 'single' }, cfg);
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

test('700 W panels cap at 14 and use the same inverter bands', () => {
  const r = E.plan({ usage: { unitsYear: 30000, costYear: 0 }, panelW: 700, phase: 'three' }, cfg);
  assert.equal(r.solar.panels, 14);
  assert.equal(r.solar.kwp, 9.8);
  assert.equal(r.inverter.kw, 10);
  assert.deepEqual(E.inverterFor(4, 700, cfg), { brand: 'Deye', kw: 5, phase: 'single' });
});

test('pricing, state subsidy switch, and money back use the latest reference values', () => {
  const r = E.plan({ usage: E.usageFromAmount(2500, cfg), phase: 'single' }, cfg);
  assert.equal(r.money.price, 234000);
  assert.equal(r.money.subsidy, 100000);
  assert.equal(r.money.netCost, 134000);
  near(r.money.moneyBackYears, 8.7, 0.5, 'money back');
  const withoutState = structuredClone(cfg);
  withoutState.pricing.stateSubsidyOn = false;
  const other = E.plan({ usage: E.usageFromAmount(2500, withoutState), phase: 'single' }, withoutState);
  assert.equal(other.money.subsidy, 78000);
});

test('six bills retain their tariff cliffs and bank surplus forward', () => {
  const units = [200, 1200, 700, 700, 700, 700];
  const usage = E.usageFromBills(units.map(u => ({ units: u })), {}, cfg);
  const r = E.plan({ usage, phase: 'single' }, cfg);
  assert.equal(r.solar.kwp, 3.6);
  assert.equal(r.money.billAfterYear, r.money.networkChargeYear);
  assert.equal(r.money.baselineYear, units.reduce((sum, u) => sum + E.bill(u, cfg), 0));
});

test('report extras — lifetime, return and impact (₹4,000 bill)', () => {
  const r = E.plan({ usage: E.usageFromAmount(4000, cfg), phase: 'single' }, cfg);
  // 3.6 kWp × 1460 units/yr; 25 years at 0.5%/yr ageing.
  near(r.lifetime.factor, 23.555, 0.001, 'lifetime factor');
  near(r.lifetime.generation, 3.6 * 1460 * r.lifetime.factor, 5, 'lifetime units');
  near(r.lifetime.saving, r.money.savingYear * r.lifetime.factor, 60, 'lifetime saving');
  near(r.money.roiPercent, r.money.savingYear / r.money.netCost * 100, 0.05, 'return %');
  near(r.lifetime.co2Tonnes, r.lifetime.generation * cfg.impact.co2KgPerKwh / 1000, 0.1, 'CO2 tonnes');
  assert.ok(r.lifetime.trees > 0);
  assert.equal(r.lifetime.years, 25);
});
