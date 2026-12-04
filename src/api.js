/*
 * NexPoD Solar Calculator — backend adapter (Build Spec: Backend → API).
 * With no baseUrl the calculator runs fully in the browser: bill upload is hidden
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
      // → {connection, bills[], totals, warnings[]}
      uploadBills: function (files) {
        var fd = new FormData();
        Array.prototype.slice.call(files, 0, 6).forEach(function (f) { fd.append('bills', f); });
        return call('/api/bills/upload', { method: 'POST', body: fd });
      },
      fetchBills: function (serviceNo) { return json('/api/bills/fetch', { serviceNo: serviceNo }); },
      plan: function (inputs) { return json('/api/plan', inputs); },
      // body: {name, phone, serviceNo?, planId?, inputs, result}
      lead: function (body) { return json('/api/leads', body); }
    };
  }
  root.NexpodApi = { create: create };
})(typeof self !== 'undefined' ? self : this);
