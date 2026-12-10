/*
 * NexPoD Solar Calculator — calculation engine.
 * Pure functions, no I/O, no DOM. Runs unchanged in the browser and in Node,
 * so the backend can serve the same `plan(inputs, config)` (Build Spec: Backend).
 * Section numbers (§) refer to the Build Spec's "Calculation engine".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexpodEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPS = 1e-9;

  function EngineError(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  // §1 Bill amount (₹) for one 2-month bill of `u` units. Slab set depends on total units.
  function bill(u, cfg) {
    var t = cfg.tariff, high = u > t.lowSlabMaxUnits, lo = 0, v = 0;
    for (var i = 0; i < t.slabs.length; i++) {
      var hi = t.slabs[i][0], rate = high ? t.slabs[i][2] : t.slabs[i][1];
      var inSlab = Math.max(0, Math.min(u, hi) - lo);
      if (inSlab > 0) v += inSlab * (rate || 0);
      lo = hi;
    }
    return v;
  }

  function maxBillAmount(cfg) {
    var s = cfg.tariff.slabs;
    return bill(s[s.length - 1][0], cfg);
  }

  // The amounts no bill can produce: (bill(500) on low slabs, bill(500) on high slabs].
  function amountGap(cfg) {
    var cliff = cfg.tariff.lowSlabMaxUnits, lowMax = bill(cliff, cfg), highMin = 0, lo = 0;
    cfg.tariff.slabs.forEach(function (s) {
      highMin += Math.max(0, Math.min(cliff, s[0]) - lo) * (s[2] || 0);
      lo = s[0];
    });
    return { from: lowMax, to: highMin };
  }

  // §2 Units per 2-month bill from an amount (₹), by bisection.
  function unitsFromAmount(amount, cfg) {
    if (typeof amount !== 'number' || !isFinite(amount) || amount < 0)
      throw EngineError('AMOUNT_INVALID', 'Enter your bill amount in rupees.');
    var gap = amountGap(cfg), cliff = cfg.tariff.lowSlabMaxUnits;
    if (amount > gap.from && amount <= gap.to)
      throw EngineError('AMOUNT_IN_GAP', 'Please check the amount — bills between ' + inr(gap.from) + ' and ' + inr(gap.to) + ' don’t occur.');
    var top = cfg.tariff.slabs[cfg.tariff.slabs.length - 1][0];
    if (amount > maxBillAmount(cfg))
      throw EngineError('AMOUNT_TOO_HIGH', 'That amount is above what a home connection can be billed.');
    if (amount === 0) return 0;
    var l = amount <= gap.from ? 0 : cliff, h = amount <= gap.from ? cliff : top;
    for (var i = 0; i < 80; i++) {
      var m = (l + h) / 2;
      if (bill(m, cfg) < amount) l = m; else h = m;
    }
    return (l + h) / 2;
  }

  // §3 Current yearly usage from the no-bills path.
  function usageFromAmount(amount2m, cfg) {
    var u = unitsFromAmount(amount2m, cfg);
    return { source: 'amount', units2m: u, unitsYear: u * 6, costYear: amount2m * 6, billCount: 0, warnings: [] };
  }

  // Current yearly usage from a typed units-per-bill figure. Unlike
  // usageFromAmount, this needs no tariff bisection (units is already the
  // engine's native input everywhere), so it also sidesteps amountGap's
  // "this bill amount can't occur" cliff entirely.
  function usageFromUnits(units2m, cfg) {
    if (typeof units2m !== 'number' || !isFinite(units2m) || units2m < 0)
      throw EngineError('UNITS_INVALID', 'Enter your bill units.');
    return { source: 'units', units2m: units2m, unitsYear: units2m * 6, costYear: 6 * bill(units2m, cfg), billCount: 0, warnings: [] };
  }

  // §3 + Bill validation. bills: [{units, amount?, maxDemandKw?, initialReading?, finalReading?}]
  // Sub total of the bills read (each bill covers 2 months). Shown under the bills table, and the same sums
  // usageFromBills scales to a year, so the two always agree.
  //   units, amount      sum over the bills; a bill with no amount is priced with the LA1A tariff
  //   estimatedAmounts   how many amounts were worked out that way (the table marks them with *)
  //   maxDemandKw        the highest max demand on any bill (null if none shows one); never added up
  //   avgUnits, avgAmount  per bill, i.e. per 2 months
  function billTotals(bills, cfg) {
    var valid = (bills || []).filter(function (b) { return b && isFinite(b.units) && b.units !== null && b.units >= 0; });
    var t = { count: valid.length, units: 0, amount: 0, estimatedAmounts: 0, maxDemandKw: null, avgUnits: 0, avgAmount: 0 };
    valid.forEach(function (b) {
      t.units += b.units;
      if (isFinite(b.amount) && b.amount !== null) t.amount += b.amount;
      else { t.amount += bill(b.units, cfg); t.estimatedAmounts++; }
      if (isFinite(b.maxDemandKw) && b.maxDemandKw !== null) t.maxDemandKw = Math.max(t.maxDemandKw || 0, b.maxDemandKw);
    });
    if (t.count) { t.avgUnits = t.units / t.count; t.avgAmount = t.amount / t.count; }
    return t;
  }

  function usageFromBills(bills, connection, cfg) {
    connection = connection || {};
    var valid = (bills || []).filter(function (b) { return b && isFinite(b.units) && b.units >= 0; });
    if (!valid.length) throw EngineError('NO_BILLS', 'Add at least one bill.');
    if (connection.tariff && String(connection.tariff).toUpperCase() !== 'LA1A')
      throw EngineError('NOT_LA1A', 'This calculator covers home (LA1A) connections only.');
    var t = billTotals(valid, cfg), warnings = [];
    var units = t.units, cost = t.amount, maxDemand = t.maxDemandKw;
    var scale = 6 / valid.length;
    if (valid.length < 6) warnings.push({ code: 'FEWER_THAN_6_BILLS', count: valid.length });
    for (var i = 1; i < valid.length; i++) {
      var p = valid[i - 1], c = valid[i];
      if (isFinite(p.finalReading) && isFinite(c.initialReading) && Math.abs(p.finalReading - c.initialReading) > 0.1) {
        warnings.push({ code: 'READING_GAP', index: i });
        break;
      }
    }
    if (connection.solarRts === true || String(connection.solarRts).toUpperCase() === 'YES') warnings.push({ code: 'EXISTING_SOLAR' });
    return {
      source: 'bills',
      units2m: units / valid.length,
      unitsYear: units * scale,
      costYear: cost * scale,
      maxDemandKw: maxDemand,
      sanctionedLoadKw: isFinite(connection.sanctionedLoadKw) ? connection.sanctionedLoadKw : null,
      phase: connection.phase || null,
      billCount: valid.length,
      warnings: warnings
    };
  }

  function evBucket(type, bucket, cfg) {
    var list = cfg.ev[type];
    if (!list) throw EngineError('EV_TYPE', 'Unknown vehicle type.');
    var b = typeof bucket === 'number' ? list[bucket] : list.filter(function (x) { return x.id === bucket; })[0];
    if (!b) throw EngineError('EV_BUCKET', 'Unknown vehicle size.');
    return b;
  }

  function evKm(ev, cfg) {
    if (ev.km !== undefined && ev.km !== null) return ev.km;
    var labels = cfg.distance.labels.map(function (l) { return l.toLowerCase(); });
    var idx = typeof ev.distance === 'number' ? ev.distance : labels.indexOf(String(ev.distance || 'local').toLowerCase());
    if (idx < 0) idx = 0;
    return cfg.distance[ev.type][idx];
  }

  // §4 EV energy, kWh/yr. ev: {type:'bike'|'car', bucket: index|id, km? , distance?}
  function evEnergy(ev, cfg) {
    var b = evBucket(ev.type, ev.bucket, cfg), km = evKm(ev, cfg);
    if (!isFinite(km) || km < cfg.ev.minKm || km > cfg.ev.maxKm)
      throw EngineError('EV_KM', 'Daily driving must be between ' + cfg.ev.minKm + ' and ' + cfg.ev.maxKm + ' km.');
    return km * cfg.ev.drivingBuffer * b.whKm / cfg.ev.chargingEfficiency * 365 / 1000;
  }

  // Customer-facing extra solar: EV in kW (1 decimal), appliances in W (nearest 10).
  function extraKw(kwhYear, cfg) { return Math.round(kwhYear / cfg.sizingYield * 10) / 10; }
  function extraW(kwhYear, cfg) { return Math.round(kwhYear / cfg.sizingYield * 100) * 10; }

  // §5 Appliance energy, kWh/yr. app: {ac:{'1T':n,...}|[n,n,n], induction:id|index, geyser:count (true = 1)}
  function applianceEnergy(app, cfg) {
    app = app || {};
    var a = cfg.appliances, ac = 0, induction = 0, geyser = 0;
    a.ac.forEach(function (opt, i) {
      var n = Array.isArray(app.ac) ? app.ac[i] : (app.ac || {})[opt.id];
      ac += (n || 0) * opt.kwh;
    });
    if (app.induction !== undefined && app.induction !== null) {
      var ind = typeof app.induction === 'number' ? a.induction[app.induction] : a.induction.filter(function (x) { return x.id === app.induction; })[0];
      induction = ind ? ind.kwh : 0;
    }
    if (app.geyser) geyser = a.geyserKwh * (app.geyser === true ? 1 : Math.max(0, +app.geyser || 0));
    return { ac: ac, induction: induction, geyser: geyser, total: ac + induction + geyser };
  }

  // §7 Inverter
  function inverterFor(n, panelW, cfg) {
    if (!n) return { brand: cfg.inverterBrand, kw: 0, phase: 'single' };
    if (panelW === 600) {
      var row = cfg.inverterLookup600.filter(function (r) { return n <= r[0]; })[0];
      return { brand: cfg.inverterBrand, kw: row[1], phase: row[2] };
    }
    var kwp = n * panelW / 1000, target = kwp + cfg.inverterHeadroomKw, cap = cfg.systemCapKw;
    var phase = kwp <= cfg.pricing.dcrMaxKw ? 'single' : 'three';
    var pick = function (list) { return list.filter(function (k) { return k >= target - EPS && k <= cap; })[0]; };
    var kw = pick(cfg.inverterCatalogue[phase]);
    if (kw === undefined && phase === 'single') { phase = 'three'; kw = pick(cfg.inverterCatalogue.three); }
    if (kw === undefined) { phase = 'three'; kw = cap; }
    return { brand: cfg.inverterBrand, kw: kw, phase: phase };
  }

  // §8 Price and subsidy
  function pricing(kwp, cfg) {
    var p = cfg.pricing, dcr = kwp <= p.dcrMaxKw + EPS;
    var price = kwp * (dcr ? p.dcrPricePerKw : p.nonDcrPricePerKw);
    var subsidy = dcr ? p.subsidyFirstKwRate * Math.min(kwp, p.subsidyFirstKwCap) + p.subsidyThirdKwRate * Math.min(Math.max(kwp - p.subsidyFirstKwCap, 0), 1) : 0;
    return { panelType: dcr ? 'DCR' : 'Non-DCR', price: price, subsidy: subsidy, netCost: price - subsidy };
  }

  // §10 Smallest rectangle holding n panels, honouring the reach rule.
  function roofLayout(n, panelW, cfg) {
    if (!n) return { sqft: 0, areaM2: 0, rows: 0, cols: 0, orientation: 'portrait', xM: 0, yM: 0, blockRows: 2 };
    var panel = cfg.panels[panelW], r = cfg.roof, best = null;
    ['portrait', 'landscape'].forEach(function (o) {
      var portrait = o === 'portrait', w = portrait ? panel.width : panel.length, h = portrait ? panel.length : panel.width;
      var perBlock = r.maxRowsPerBlock[o];
      for (var rows = 1; rows <= n; rows++) {
        var cols = Math.ceil(n / rows), blocks = Math.ceil(rows / perBlock);
        var x = cols * w + (cols - 1) * r.panelGapM + 2 * r.clearanceM;
        var y = rows * h + (rows - blocks) * r.panelGapM + (blocks - 1) * r.walkwayM + 2 * r.clearanceM;
        var area = x * y;
        if (!best || area < best.areaM2 - EPS)
          best = { areaM2: area, sqft: Math.ceil(area * r.sqftPerM2 - EPS), rows: rows, cols: cols, orientation: o, xM: x, yM: y, blockRows: perBlock };
      }
    });
    return best;
  }

  function roofFits(layout, roof) {
    if (!roof || !(roof.lengthM > 0) || !(roof.widthM > 0)) return null;
    var L = roof.lengthM, W = roof.widthM, x = layout.xM, y = layout.yM;
    return (x <= L + EPS && y <= W + EPS) || (y <= L + EPS && x <= W + EPS);
  }

  /*
   * plan(inputs, cfg) → result. Mirrors POST /api/plan.
   * inputs = {
   *   usage: {unitsYear, costYear, maxDemandKw?, sanctionedLoadKw?, source?, warnings?},
   *   evs: [{type, bucket, km?|distance?}], appliances: {...}, phase: 'single'|'three',
   *   panelW?: 600, district?: 'Coimbatore', roof?: {lengthM, widthM}
   * }
   */
  function plan(inputs, cfg) {
    var usage = inputs.usage || {}, panelW = inputs.panelW || cfg.defaultPanelW;
    var district = cfg.districts[inputs.district || cfg.defaultDistrict];
    if (!district) throw EngineError('DISTRICT', 'Solar yield for this district is not loaded yet.');
    if (!cfg.panels[panelW]) throw EngineError('PANEL', 'Unknown panel size.');
    if (!isFinite(usage.unitsYear) || usage.unitsYear < 0) throw EngineError('USAGE', 'Usage is missing.');

    var evs = inputs.evs || [];
    // ev.inBillsMonths: an EV bought in the last 12 months is already charging at home, so that many months of the
    // last year's bills include it. Only the remaining months are added, so its charging is counted once.
    var evDetail = evs.map(function (ev) {
      var full = evEnergy(ev, cfg), b = evBucket(ev.type, ev.bucket, cfg);
      var inBills = Math.max(0, Math.min(12, Math.floor(+ev.inBillsMonths || 0)));
      var kwh = full * (12 - inBills) / 12;
      return { key: ev.key || ev.type, type: ev.type, bucket: b.id, label: b.label, km: evKm(ev, cfg), kwhYear: kwh, fullKwhYear: full, inBillsMonths: inBills, extraKw: extraKw(kwh, cfg), chargerKw: b.chargerKw };
    });
    var evUnits = evDetail.reduce(function (a, e) { return a + e.kwhYear; }, 0);
    var app = applianceEnergy(inputs.appliances, cfg);

    // §6 Solar size
    var total = usage.unitsYear + evUnits + app.total;
    var panelKw = panelW / 1000, maxPanels = Math.floor(cfg.systemCapKw / panelKw + EPS);
    var kwpNeeded = total / cfg.sizingYield;
    var nNeeded = Math.ceil(kwpNeeded / panelKw - EPS);
    var capped = nNeeded > maxPanels, n = Math.min(nNeeded, maxPanels);
    var kwp = Math.round(n * panelW) / 1000;

    var inverter = inverterFor(n, panelW, cfg);
    var money = pricing(kwp, cfg);

    // §9 Bill after solar and saving
    var G = kwp * district.yield;
    var u2m = total / 6, r2m = Math.max(u2m - G / 6, 0);
    var networkRate = kwp <= cfg.systemCapKw + EPS ? cfg.pricing.networkRateUpTo10Kw : cfg.pricing.networkRateAbove10Kw;
    var network = G * networkRate;
    var residualYear = 6 * bill(r2m, cfg);
    var billAfterYear = residualYear + network;
    var baselineYear = 6 * bill(u2m, cfg);
    var todayModelYear = 6 * bill(usage.unitsYear / 6, cfg);
    var saving = baselineYear - billAfterYear;
    var payback = saving > 0 && money.netCost > 0 ? Math.round(money.netCost / saving * 10) / 10 : null;
    var roi = saving > 0 && money.netCost > 0 ? saving / money.netCost * 100 : null;

    // Lifetime and impact (report extras; config.lifetime / config.impact)
    var lifeCfg = cfg.lifetime || { years: 25, degradationPerYear: 0 }, Y = lifeCfg.years, d = lifeCfg.degradationPerYear || 0;
    var lifeFactor = d > 0 ? (1 - Math.pow(1 - d, Y)) / d : Y; // sum of (1 - d)^i for i = 0..Y-1
    var lifeGen = G * lifeFactor;
    var co2T = cfg.impact ? lifeGen * cfg.impact.co2KgPerKwh / 1000 : null;
    var trees = cfg.impact ? Math.round(co2T * 1000 / (cfg.impact.treeKgCo2PerYear * Y)) : null;

    // §10 Roof
    var layout = roofLayout(n, panelW, cfg), fits = roofFits(layout, inputs.roof);

    // Flags
    var flags = (usage.warnings || []).slice();
    if (inverter.phase === 'three' && inputs.phase === 'single') flags.push({ code: 'THREE_PHASE_NEEDED' });
    if (capped) flags.push({ code: 'CAPPED_10KW', kwpNeeded: kwpNeeded });
    var car = evDetail.filter(function (e) { return e.type === 'car'; })[0];
    if (car) {
      if (isFinite(usage.maxDemandKw) && usage.maxDemandKw !== null && isFinite(usage.sanctionedLoadKw) && usage.sanctionedLoadKw !== null) {
        var peak = usage.maxDemandKw + car.chargerKw;
        if (peak > usage.sanctionedLoadKw + EPS)
          flags.push({ code: 'SANCTIONED_LOAD_UP', kw: Math.ceil(peak - EPS), currentKw: usage.sanctionedLoadKw, peakKw: peak });
      } else {
        flags.push({ code: 'SANCTIONED_LOAD_CHECK', chargerKw: car.chargerKw });
      }
    }
    if (fits === false) flags.push({ code: 'ROOF_MAY_NOT_FIT' });

    return {
      configVersion: cfg.version,
      district: inputs.district || cfg.defaultDistrict,
      usage: { nowUnitsYear: usage.unitsYear, nowCostYear: usage.costYear, evUnitsYear: evUnits, appUnitsYear: app.total, totalUnitsYear: total },
      extras: {
        ev: evDetail,
        evKw: evDetail.map(function (e) { return e.extraKw; }),
        appliancesW: { ac: extraW(app.ac, cfg), induction: extraW(app.induction, cfg), geyser: extraW(app.geyser, cfg), total: extraW(app.total, cfg) }
      },
      solar: { kwpNeeded: kwpNeeded, panels: n, panelsNeeded: nNeeded, panelW: panelW, kwp: kwp, capped: capped, panelType: money.panelType, generationYear: G },
      inverter: inverter,
      money: {
        price: money.price, subsidy: money.subsidy, netCost: money.netCost,
        baselineYear: baselineYear, todayModelYear: todayModelYear,
        billAfterYear: billAfterYear, billAfter2m: billAfterYear / 6, residualBillYear: residualYear,
        networkChargeYear: network, savingYear: saving, paybackYears: payback, roiPercent: roi
      },
      lifetime: { years: Y, factor: lifeFactor, generation: lifeGen, saving: Math.max(saving, 0) * lifeFactor, co2Tonnes: co2T, trees: trees },
      roof: { sqft: layout.sqft, areaM2: layout.areaM2, rows: layout.rows, cols: layout.cols, orientation: layout.orientation, xM: layout.xM, yM: layout.yM, blockRows: layout.blockRows, fits: fits },
      flags: flags
    };
  }

  function inr(n) { return '₹' + Math.round(n).toLocaleString('en-IN'); }

  return {
    bill: bill, amountGap: amountGap, maxBillAmount: maxBillAmount, unitsFromAmount: unitsFromAmount,
    usageFromAmount: usageFromAmount, usageFromUnits: usageFromUnits, usageFromBills: usageFromBills, billTotals: billTotals,
    evEnergy: evEnergy, extraKw: extraKw, extraW: extraW, applianceEnergy: applianceEnergy,
    inverterFor: inverterFor, pricing: pricing, roofLayout: roofLayout, roofFits: roofFits, plan: plan
  };
});
