/* Nexpod — "view my saved plan" replay page. Renders a previously computed
 * report from its public share code (GET /api/leads/shared/:code) without
 * recomputing anything or needing engine.js/config.js: every figure below
 * already lives in the saved `result` JSON exactly as the customer saw it. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const num = n => Math.round(n).toLocaleString('en-IN');
  const SET = window.NEXPOD_SETTINGS || {};
  const API = window.NexpodApi.create(SET.apiBaseUrl);

  function fail(message) {
    $('report').innerHTML = `<p class="card">${esc(message)}</p>`;
  }

  // Mirrors the live calculator's on-screen final-step markup (screen5() in
  // app.js) so a shared link looks like the page the customer already saw —
  // not the separate print-only layout, which is hidden outside @media print.
  function report(data) {
    const r = data.result, m = r.money, sol = r.solar, inv = r.inverter, u = r.usage, roof = r.roof;
    const when = new Date(data.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const pb = m.paybackYears;
    const billNow = u.nowCostYear / 6, billAfter = m.billAfter2m, top = Math.max(billNow, billAfter, 1);

    let h = `<p class="fine">Saved plan from ${when}</p>`;
    h += `<div class="hero" style="margin-top:8px"><div><p style="margin:0 0 6px;font-weight:600">Recommended system</p><div class="big">${sol.kwp.toFixed(1)} kWp</div></div><div class="spec"><b>${sol.panels} × ${sol.panelW} W ${esc(sol.panelType)} panels</b><br>${esc(inv.brand)} ${inv.kw} kW ${esc(inv.phase)}-phase on-grid inverter<br>Makes about ${num(sol.generationYear)} units a year · no battery</div></div>`;
    h += `<div class="metrics"><div><strong>${inr(m.savingYear)}</strong><small>saved every year</small></div><div><strong>${pb === null ? '—' : pb.toFixed(1) + ' years'}</strong><small>to pay back the system</small></div><div><strong>${inr(m.netCost)}</strong><small>you pay after subsidy</small></div></div>`;

    h += `<div class="card"><h3>What it costs</h3><div class="line-item" style="margin-top:8px"><span>System price, all-inclusive</span><b class="nowrap">${inr(m.price)}</b></div>`
      + (m.subsidy > 0 ? `<div class="line-item"><span>PM Surya Ghar subsidy <span class="fine">(subject to approval)</span></span><b class="nowrap">− ${inr(m.subsidy)}</b></div>` : '')
      + `<div class="cost-total"><b>You pay</b><strong>${inr(m.netCost)}</strong></div></div>`;

    h += `<div class="card"><h3>Your bill every 2 months</h3><div class="bars"><span>Now</span><div class="track"><i style="width:${billNow / top * 100}%"></i></div><b>${inr(billNow)}</b><span>With Nexpod solar</span><div class="track"><i class="after" style="width:${billAfter / top * 100}%"></i></div><b>${inr(billAfter)}</b></div></div>`;

    h += `<div class="card"><div class="card-head"><h3>Will it fit?</h3><b class="nowrap">${num(roof.sqft)} sq ft needed</b></div></div>`;

    h += `<p class="fine" style="margin-top:14px">Final price confirmed after a free site visit. Rates version ${esc(r.configVersion)}.</p>`;
    return h;
  }

  const code = new URLSearchParams(location.search).get('code');
  if (!code) { fail('This link is missing a plan code.'); return; }
  if (!API.enabled) { fail('This page needs a connection to Nexpod — please open the link again.'); return; }

  API.sharedPlan(code).then(data => {
    $('report').innerHTML = report(data);
    $('callcard').style.display = '';
    $('callform').onsubmit = e => {
      e.preventDefault();
      const name = $('cname').value.trim(), phone = $('cphone').value.replace(/\D/g, '');
      const status = $('callstatus');
      if (!name) { status.textContent = 'Please enter your name.'; return; }
      if (!/^[6-9]\d{9}$/.test(phone)) { status.textContent = 'Enter a 10-digit Indian mobile number.'; return; }
      status.textContent = 'Sending…';
      API.lead({ name, phone, mode: data.result.usage && data.result.usage.source, inputs: data.inputs, result: data.result }).then(() => {
        status.textContent = 'Thank you. Our team will call you shortly.';
        e.target.querySelector('.go').disabled = true;
      }).catch(err => { status.textContent = err.message + ' Please try again.'; });
    };
  }).catch(err => {
    fail(err.code === 404 ? 'This plan link isn’t valid or has expired.' : err.message);
  });
})();
