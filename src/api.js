/*
 * NexPoD Solar Calculator — backend adapter (Build Spec: Backend → API).
 * With no baseUrl the calculator runs fully in the browser: bill upload can't read bills
 * and lead requests are not sent. Set window.NEXPOD_SETTINGS.apiBaseUrl to connect.
 */
(function (root) {
  'use strict';
  function create(baseUrl) {
    var base = (baseUrl || '').replace(/\/$/, '');
    function call(path, opts) {
      return fetch(base + path, opts).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (body) {
          if (!res.ok) {
            var e = new Error(body.message || 'The service could not complete this request (' + res.status + ').');
            e.code = body.code || res.status;
            throw e;
          }
          return body;
        });
      });
    }
    function json(path, data) {
      return call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    }
    return {
      enabled: !!base,
      // multipart/form-data, one "bills" part per file → {connection, bills[], files[], warnings[]} (README: Bill upload API)
      uploadBills: function (files) {
        var fd = new FormData();
        Array.prototype.slice.call(files, 0, 12).forEach(function (f) { fd.append('bills', f, f.name); });
        return call('/api/bills/upload', { method: 'POST', body: fd });
      },
      fetchBills: function (serviceNo) { return json('/api/bills/fetch', { serviceNo: serviceNo }); },
      plan: function (inputs) { return json('/api/plan', inputs); },
      // -> the live reference-data (spec §1-§8), shaped to match config.js's own
      // field names — see mergeLiveConfig below and the backend's GET /api/catalog.
      catalog: function () { return call('/api/catalog'); },
      // body: {name, phone, serviceNo?, mode?, inputs, result} -> {leadId, shareCode}
      lead: function (body) { return json('/api/leads', body); },
      // -> {inputs, result, configVersion, createdAt} for the public "view my saved plan" link
      sharedPlan: function (code) { return call('/api/leads/shared/' + encodeURIComponent(code)); }
    };
  }

  // Overwrites every number config.js would otherwise supply for a calculation
  // (tariff, sizing yield, EV/appliance energy, panel geometry, inverter
  // lookup, pricing) with the backend's live, admin-CMS-edited values, so the
  // calculator never computes against a stale local copy once a backend is
  // configured. Only in-place-mutates `cfg` (everything else keeps reading
  // the same `C` object) and leaves alone what the CMS has no concept of:
  // EV/appliance model photos, names and credits, the 700W-panel inverter
  // catalogue, roof-layout constants, and districts/report assumptions the
  // backend doesn't send (district list grows as pvgisYieldByDistrict grows,
  // but each entry only has `yield` — labels etc. aren't involved).
  function mergeLiveConfig(cfg, live) {
    if (!live) return cfg;
    cfg.version = live.version;
    cfg.tariff = live.tariff;
    cfg.sizingYield = live.sizingYield;
    Object.keys(live.districts || {}).forEach(function (d) {
      cfg.districts[d] = Object.assign({}, cfg.districts[d], live.districts[d]);
    });
    var byId = function (list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; };
    ['bike', 'car'].forEach(function (type) {
      var liveById = byId(live.ev && live.ev[type]);
      (cfg.ev[type] || []).forEach(function (row) {
        var l = liveById[row.id];
        if (l) { row.whKm = l.whKm; row.chargerKw = l.chargerKw; }
      });
    });
    if (live.distance) { cfg.distance.bike = live.distance.bike; cfg.distance.car = live.distance.car; }
    if (live.appliances) {
      var acById = byId(live.appliances.ac), indById = byId(live.appliances.induction);
      (cfg.appliances.ac || []).forEach(function (row) { if (acById[row.id]) row.kwh = acById[row.id].kwh; });
      (cfg.appliances.induction || []).forEach(function (row) { if (indById[row.id]) row.kwh = indById[row.id].kwh; });
      if (live.appliances.geyserKwh !== undefined) cfg.appliances.geyserKwh = live.appliances.geyserKwh;
    }
    if (live.panels) Object.keys(live.panels).forEach(function (w) { cfg.panels[w] = live.panels[w]; });
    if (live.inverterLookup600) cfg.inverterLookup600 = live.inverterLookup600;
    if (live.pricing) Object.assign(cfg.pricing, live.pricing);
    return cfg;
  }

  root.NexpodApi = { create: create, mergeLiveConfig: mergeLiveConfig };
})(typeof self !== 'undefined' ? self : this);
