/* Nexpod Solar Calculator — UI. All sums come from engine.js; this file only collects inputs and renders. */
(async () => {
  const C = window.NEXPOD_CONFIG, E = window.NexpodEngine, SET = window.NEXPOD_SETTINGS || {};
  const API = window.NexpodApi.create(SET.apiBaseUrl);
  // Every number a calculation uses (tariff, EV/appliance energy, panel/inverter
  // sizing, pricing) comes from the backend's live, admin-CMS-edited reference
  // data — C starts as config.js's static copy, then this overwrites it in place
  // before anything below reads C. If there's no backend (or it's unreachable),
  // this silently keeps config.js's values, same as before a backend existed.
  if (API.enabled) { try { window.NexpodApi.mergeLiveConfig(C, await API.catalog()); } catch (e) { /* offline/misconfigured: keep local config.js */ } }
  const $ = id => document.getElementById(id);
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const num = n => Math.round(n).toLocaleString('en-IN');
  const kw1 = n => (Math.round(n * 10) / 10).toFixed(1);
  const STEPS = ['Your connection', 'Your usage', 'Future EV', 'New appliances', 'Your home', 'Solar plan'];
  const OPTIONAL = [2, 3];
  const KEY = 'nexpod-solar-v1';
  const GAP = E.amountGap(C), MAXAMT = Math.floor(E.maxBillAmount(C));
  const maxPanels = () => Math.floor(C.systemCapKw / (C.defaultPanelW / 1000) + 1e-9);

  const fresh = () => ({
    v: 1, step: 0, furthest: 0, mode: 'amount', amount: 4000, units: 500, name: '', service: '',
    bills: Array.from({ length: 6 }, () => ({ units: '', amount: '', demand: '' })),
    conn: { sanctioned: '', phase: '', rts: false },
    ev: { bike: { on: false, size: 1, model: -1, distance: 0, km: C.distance.bike[0] }, car: { on: false, size: 1, model: -1, distance: 0, km: C.distance.car[0] } },
    ac: [0, 0, 0], induction: 0, geyser: false, acType: [0, 0, 0], indType: 0, heatType: 0, appStep: 0, phase: 'single', district: C.defaultDistrict,
    roof: { unit: 'ft', length: '', width: '' }
  });
  // Name and service number are personal data: kept for this browser tab only (sessionStorage, cleared when the
  // tab closes), so a page refresh doesn't lose them. Everything else is remembered on the device between visits.
  const ME = KEY + '-me';
  const loadMe = () => { try { const m = JSON.parse(sessionStorage.getItem(ME)) || {}; return { name: String(m.name || ''), service: String(m.service || '') }; } catch { return { name: '', service: '' }; } };
  const load = () => {
    try {
      const x = JSON.parse(localStorage.getItem(KEY));
      if (!x || x.v !== 1) return null;
      if (x.sample) { const f = fresh(); x.bills = f.bills; x.conn = f.conn; } // sample bills were removed: don't bring them back as "read"
      delete x.sample; delete x.pdfNote;
      return Object.assign(fresh(), x, loadMe());
    } catch { return null; }
  };
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(Object.assign({}, s, { name: '', service: '' }))); } catch { /* storage unavailable */ }
    try { if (s.name || s.service) sessionStorage.setItem(ME, JSON.stringify({ name: s.name, service: s.service })); else sessionStorage.removeItem(ME); } catch { /* storage unavailable */ }
  };
  let s = load() || Object.assign(fresh(), loadMe());

  /* ---------- engine bridge ---------- */
  const numOrNull = v => (v === '' || v === null || v === undefined || !isFinite(+v) ? null : +v);
  function usage() {
    if (s.mode === 'amount') {
      if (s.amount === 0) throw Object.assign(new Error('A ₹0 bill can mean anything up to 200 units, so it can’t size a system. Choose “I have my bills” and enter your units.'), { code: 'AMOUNT_ZERO' });
      return E.usageFromAmount(s.amount, C);
    }
    if (s.mode === 'units') return E.usageFromUnits(s.units, C);
    const bills = s.bills.filter(b => b.units !== '').map(b => ({ units: +b.units, amount: numOrNull(b.amount), maxDemandKw: numOrNull(b.demand) }));
    return E.usageFromBills(bills, { sanctionedLoadKw: numOrNull(s.conn.sanctioned), phase: s.conn.phase || null, solarRts: s.conn.rts }, C);
  }
  function inputs() {
    const f = s.roof.unit === 'ft' ? 0.3048 : 1;
    return {
      usage: usage(),
      evs: ['bike', 'car'].filter(t => s.ev[t].on).map(t => ({ type: t, bucket: s.ev[t].size, km: s.ev[t].km })),
      appliances: { ac: s.ac, induction: s.induction, geyser: s.geyser },
      phase: s.phase, panelW: C.defaultPanelW, district: s.district,
      roof: s.roof.length && s.roof.width ? { lengthM: s.roof.length * f, widthM: s.roof.width * f } : null
    };
  }
  function compute() { try { return { r: E.plan(inputs(), C) }; } catch (e) { return { err: e }; } }

  /* ---------- validation per step ---------- */
  function validate(step) {
    if (step === 0) {
      if (s.mode === 'amount' || s.mode === 'units') {
        // Typed only in these modes; with bills, the service number comes from the backend as printed on the bill.
        if (s.service && !/^\d{2}-\d{3}-\d{3}-\d{2,3}$/.test(s.service)) throw new Error('Service numbers look like 01-234-567-89 or 01-234-567-890. Check it, or leave it blank.');
        if (s.mode === 'amount') { if (!isFinite(s.amount) || s.amount === null) throw new Error('Enter your usual 2-month bill in rupees.'); }
        else if (!(s.units >= 0 && s.units <= 50000)) throw new Error('Enter your units per bill, between 0 and 50,000.');
        usage();
      } else {
        if (up.busy) throw new Error('Your bills are still uploading. Wait a moment.');
        if (needsUpload()) throw new Error('Press Upload to read the bills you chose.');
        const filled = s.bills.filter(b => b.units !== '');
        if (!filled.length) throw new Error('Browse for your bills and press Upload, or choose “I know my bill amount”.');
        const svc = billServices();
        if (svc.length > 1) throw new Error(`These bills are from ${svc.length} service numbers (${svc.join(', ')}). Remove the ones that aren’t for this home and upload again.`);
        for (const b of filled) {
          if (!(+b.units >= 0 && +b.units <= 50000)) throw new Error('Units per bill must be between 0 and 50,000.');
          if (b.amount !== '' && !(+b.amount >= 0)) throw new Error('Bill amounts can’t be negative.');
          if (b.demand !== '' && !(+b.demand >= 0 && +b.demand <= 100)) throw new Error('Max demand must be between 0 and 100 kW.');
        }
      }
    }
    if (step === 2) for (const t of ['bike', 'car']) if (s.ev[t].on && !(s.ev[t].km >= C.ev.minKm && s.ev[t].km <= C.ev.maxKm)) throw new Error(`Daily driving must be between ${C.ev.minKm} and ${C.ev.maxKm} km.`);
    if (step === 4) {
      const { length: L, width: W } = s.roof;
      if (Boolean(L) !== Boolean(W)) throw new Error('Enter both roof length and width, or leave both blank.');
      if (L && (!(L >= 0.1 && L <= 1000) || !(W >= 0.1 && W <= 1000))) throw new Error('Roof sides must be between 0.1 and 1,000.');
    }
  }

  /* ---------- pieces ---------- */
  const head = (kicker, title, lede) => `<p class="kicker">${kicker}</p><h1>${title}</h1><p class="lede">${lede}</p>`;
  const pressed = (a, b) => `aria-pressed="${a === b}"`;
  function controls() {
    const st = s.step;
    const next = st === 0 ? 'See my usage' : st === 4 ? 'Build my solar plan' : st === 3 && s.appStep < 2 ? `Next: ${APPS[s.appStep + 1].name.toLowerCase()}` : 'Continue';
    const skip = st === 2 ? 'No EV planned' : st === 3 ? ['No new AC', 'No induction stove', 'No water heater'][s.appStep] : '';
    return `<p class="err" id="err" role="alert"></p><div class="actions">${st ? '<button type="button" class="btn plain" data-act="back">Back</button>' : ''}${skip ? `<button type="button" class="linkbtn" data-act="skip">${skip}</button>` : ''}<button type="button" class="btn go" data-act="next">${next}</button></div>`;
  }
  const effectLine = r => r ? `Your yearly bill before solar: <b class="nowrap">${inr(r.money.todayModelYear)}</b> today → <b class="nowrap">${inr(r.money.baselineYear)}</b> with these.` : '';
  function amountInfo() {
    try {
      if (s.amount === 0) usage();
      const u = E.unitsFromAmount(s.amount, C);
      return { ok: true, html: `≈ <b>${num(u)} units</b> per bill · <b>${num(u * 6)}</b> units a year` };
    } catch (e) { return { ok: false, html: esc(e.message) }; }
  }
  function unitsInfo() {
    try {
      const us = E.usageFromUnits(s.units, C);
      return { ok: true, html: `≈ <b>${inr(us.costYear / 6)}</b> per bill · <b>${num(us.unitsYear)}</b> units a year` };
    } catch (e) { return { ok: false, html: esc(e.message) }; }
  }

  /* ---------- screens ---------- */
  function screen0() {
    let h = head('Step 1 of 6', 'Size solar for your home in about 3 minutes', 'Your electricity bill shows how much power you use. We turn it into a solar system, its price after subsidy, and what you’ll save.');
    h += `<div class="seg"><button type="button" class="choice" data-mode="bills" ${pressed(s.mode, 'bills')}><b>I have my bills</b><small>Most accurate: upload your last 6 bills</small></button><button type="button" class="choice" data-mode="amount" ${pressed(s.mode, 'amount')}><b>I know my bill amount</b><small>Quick estimate from what you usually pay</small></button><button type="button" class="choice" data-mode="units" ${pressed(s.mode, 'units')}><b>I know my units</b><small>Quick estimate from the units on your bill</small></button></div>`;
    if (s.mode === 'amount' || s.mode === 'units') {
      // With bills, name and service number come from the uploaded bills; without them the customer can type them.
      h += `<div class="card"><h3>Your details <span class="opt-l">(optional)</span></h3><p class="fine">They go on your solar plan. If you upload your bills instead, we take them from the bill. We only keep them on this page, not on your device.</p><div class="two"><label class="f" for="cname">Your name <span class="opt-l">(optional)</span><input type="text" id="cname" maxlength="60" autocomplete="name" placeholder="e.g. D. Saravanakumar" value="${esc(s.name)}"></label><label class="f" for="service">TNEB service number <span class="opt-l">(optional)</span><input type="text" id="service" inputmode="numeric" maxlength="14" placeholder="NN-NNN-NNN-NNN" value="${esc(s.service)}" autocomplete="off"></label></div><p class="fine" style="margin-top:8px">Your service number is printed near the top of your bill.</p></div>`;
      if (s.mode === 'amount') {
        const ai = amountInfo();
        h += `<div class="card"><h3>What do you usually pay every 2 months?</h3><label class="f" for="amount">Your 2-month electricity bill</label><div class="money-in"><span>₹</span><input type="number" id="amount" min="0" max="${MAXAMT}" step="1" inputmode="numeric" value="${isFinite(s.amount) && s.amount !== null ? s.amount : ''}" aria-describedby="amountinfo"></div><input type="range" id="amountr" min="500" max="30000" step="100" value="${Math.min(30000, Math.max(500, s.amount || 500))}" aria-label="Bill amount slider"><div class="row fine"><span>₹500</span><span>₹30,000</span></div><p id="amountinfo" class="${ai.ok ? '' : 'err'}" style="margin-top:10px">${ai.html}</p><p class="fine">Converted with the TNEB domestic (LA1A) tariff in force from 10 May 2026. Bills between ${inr(GAP.from)} and ${inr(GAP.to)} can’t occur on this tariff.</p><p class="fine" style="margin:10px 0 0">Have your bills? <button type="button" class="linkbtn inline" data-mode="bills">Upload them instead</button> for a more accurate plan.</p></div>`;
      } else {
        const ui = unitsInfo();
        h += `<div class="card"><h3>How many units does your bill show?</h3><label class="f" for="units">Units every 2 months</label><div class="money-in"><span>#</span><input type="number" id="units" min="0" max="50000" step="1" inputmode="numeric" value="${isFinite(s.units) && s.units !== null ? s.units : ''}" aria-describedby="unitsinfo"></div><input type="range" id="unitsr" min="0" max="2000" step="10" value="${Math.min(2000, Math.max(0, s.units || 0))}" aria-label="Units slider"><div class="row fine"><span>0</span><span>2,000</span></div><p id="unitsinfo" class="${ui.ok ? '' : 'err'}" style="margin-top:10px">${ui.html}</p><p class="fine">"Consumption" or "Units Consumed" on your bill, for the 2-month period.</p><p class="fine" style="margin:10px 0 0">Have your bills? <button type="button" class="linkbtn inline" data-mode="bills">Upload them instead</button> for a more accurate plan.</p></div>`;
      }
    } else {
      h += billCard() + readCard();
    }
    return h + controls();
  }

  // Small icons for the step 2 cards
  const UI = {
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
    rupee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 8h12M6 13h3a5 5 0 0 0 0-10M9 13l7 8"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>',
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'
  };

  function screen1(r) {
    const u = r.usage, bills = s.mode === 'bills';
    let h = head('Step 2 of 6', 'A year of your electricity', 'This is where your plan starts. Next you can add an EV or appliances you’re planning, so the system is ready for them.');
    const stat = (ic, big, lab, sub) => `<div class="u-stat"><span class="u-ic" aria-hidden="true">${ic}</span><strong>${big}</strong><small>${lab}</small><span class="fine">${sub}</span></div>`;
    h += `<div class="u-stats">${stat(UI.bolt, num(u.nowUnitsYear), 'units a year', `about ${num(u.nowUnitsYear / 365)} units a day`)}`
      + `${stat(UI.rupee, inr(u.nowCostYear), 'paid a year', `about ${inr(u.nowCostYear / 12)} a month`)}`
      + `${stat(UI.tag, '₹' + (u.nowUnitsYear ? (u.nowCostYear / u.nowUnitsYear).toFixed(2) : '0.00'), 'average per unit', 'across all slabs and charges')}</div>`;
    const us = usage();
    us.warnings.forEach(w => { h += `<div class="notice warn">${warnText(w)}</div>`; });

    if (bills) {
      const rows = s.bills.map((b, i) => ({ b, i, u: +b.units })).filter(x => x.b.units !== '');
      const top = Math.max(...rows.map(x => x.u), 1), avg = rows.reduce((t, x) => t + x.u, 0) / rows.length;
      const label = x => x.b.date ? new Date(x.b.date + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short' }) : `Bill ${x.i + 1}`;
      const amt = x => x.b.amount !== '' ? inr(+x.b.amount) : inr(E.bill(x.u, C)) + '*';
      h += `<div class="card"><div class="card-head"><h3>Your bills</h3><span class="fine">Units every 2 months${rows.length > 1 ? ` · <i class="u-avgkey"></i>average ${num(avg)}` : ''}</span></div>`
        + `<div class="u-plot"><div class="u-area">${rows.length > 1 ? `<i class="u-avg" style="bottom:${(avg / top * 100).toFixed(1)}%"></i>` : ''}`
        + rows.map(x => `<div class="u-col${x.u === top && rows.length > 1 ? ' hi' : ''}"><i style="height:${Math.max(3, x.u / top * 100).toFixed(1)}%"><b>${num(x.u)}</b></i></div>`).join('') + `</div></div>`
        + `<div class="u-labels">${rows.map(x => `<span>${esc(label(x))}<em>${amt(x)}</em></span>`).join('')}</div>`
        + `${rows.some(x => x.b.amount === '') ? '<p class="fine" style="margin:12px 0 0">* Worked out from the tariff.</p>' : ''}`
        + `${us.sanctionedLoadKw || us.maxDemandKw ? `<div class="u-conn"><span>Sanctioned load <b>${us.sanctionedLoadKw ? us.sanctionedLoadKw + ' kW' : '—'}</b></span><span>Highest max demand <b>${us.maxDemandKw ? us.maxDemandKw.toFixed(2) + ' kW' : '—'}</b></span></div>` : ''}</div>`;
    } else if (s.mode === 'units') {
      h += `<div class="card u-typical"><div><small class="u-lab">Your typical 2-month units</small><strong>${num(s.units)} units</strong><span class="fine">≈ ${inr(u.nowCostYear / 6)} every 2 months</span></div>`
        + `<div class="u-cta"><p class="fine">Real bills catch seasonal swings and your max demand, so your plan gets sharper with them.</p><button type="button" class="btn plain" data-act="usebills">Use my bills instead</button></div></div>`;
    } else {
      h += `<div class="card u-typical"><div><small class="u-lab">Your typical 2-month bill</small><strong>${inr(s.amount)}</strong><span class="fine">≈ ${num(u.nowUnitsYear / 6)} units every 2 months</span></div>`
        + `<div class="u-cta"><p class="fine">Real bills catch seasonal swings and your max demand, so your plan gets sharper with them.</p><button type="button" class="btn plain" data-act="usebills">Use my bills instead</button></div></div>`;
    }
    if (r.solar && r.solar.kwp) h += `<div class="u-solar"><div><small>Solar for what you’ve told us so far</small><strong>${r.solar.kwp.toFixed(1)} kW</strong><span>${r.solar.panels} panels · saves about ${inr(r.money.savingYear)} a year</span></div><p>Planning an EV or new appliances? Add them next and we’ll size your system for them too.</p></div>`;
    return h + controls();
  }

  /* ---------- picture picker: size → gallery of models → confirm, then usage ----------
     One component for vehicles (step 3) and appliances (step 4). Models, photos and photo credits live in config.js;
     a model without a photo shows a drawing until one is added (see README, "Pictures"). Picks never show solar sizes:
     the sums stay in engine.js. */
  const shadow = '<ellipse cx="80" cy="74" rx="62" ry="3.5" class="sh"/>';
  const wheel = (x, y, rr) => `<circle cx="${x}" cy="${y}" r="${rr}" class="w"/><circle cx="${x}" cy="${y}" r="${(rr * 0.4).toFixed(1)}" class="hub"/>`;
  const bolt = (x, y) => `<path class="bolt" d="M${x} ${y}l-4 7h4l-2 6 6-8h-4l2-5z"/>`;
  const DRAW = {
    car: [
      shadow + '<path d="M30 62V47q0-7 7-8l13-1 12-14q2-2 6-2h36q6 0 9 5l9 13q4 2 4 8v14z"/><path class="gl" d="M66 27h18v10H57zM88 27h15q4 0 6 3l5 7H88z"/>' + bolt(80, 42) + wheel(50, 62, 10) + wheel(106, 62, 10),
      shadow + '<path class="ln thin" d="M64 14h46"/><path d="M22 62V44q0-6 7-7l15-1 12-16q2-2 6-2h52q6 0 9 4l9 14q6 2 6 9v17z"/><path class="gl" d="M60 23h24v11H51zM88 23h24q4 0 6 3l6 8H88z"/>' + bolt(82, 40) + wheel(44, 62, 12) + wheel(116, 62, 12),
      shadow + '<path d="M16 62V45q0-6 7-7l17-1 16-15q4-3 10-3h40q10 0 18 7l14 11q8 2 8 9v16z"/><path class="gl" d="M62 24h24v11H49zM90 24h15q8 0 14 5l7 6H90z"/>' + bolt(84, 41) + wheel(40, 62, 12.5) + wheel(122, 62, 12.5)
    ],
    bike: [
      shadow + '<path d="M34 52q0-14 16-15h26q8 0 9 8v7zM62 50h40v6H62zM98 56l6-32q1-4 5-4h4l3 6-6 30z"/><path class="dk" d="M44 35q0-5 6-5h26q6 0 6 5z"/><path class="ln" d="M106 20l-3-8M97 12h12"/><circle cx="113" cy="25" r="2.5" class="lt"/>' + wheel(46, 62, 10) + wheel(114, 62, 10),
      shadow + '<path d="M30 52q0-16 18-17h30q9 0 10 9v8zM28 22h17v11H28zM64 50h38v6H64zM98 56l6-32q1-4 5-4h4l3 6-6 30z"/><path class="dk" d="M42 33q0-5 6-5h30q6 0 6 5z"/><path class="ln" d="M106 20l-3-8M97 12h12"/><circle cx="113" cy="25" r="2.5" class="lt"/>' + wheel(46, 62, 11) + wheel(114, 62, 11),
      shadow + '<path d="M56 48l10-14h34l14 8-10 10H62zM78 26h20q6 0 10 6l4 4H80z"/><path class="dk" d="M48 34q2-4 8-4h22v5H50z"/><path class="ln" d="M112 40l8 22M60 50 40 62M108 26l-4-6M100 20h10"/><circle cx="114" cy="30" r="2.5" class="lt"/>' + wheel(40, 62, 13) + wheel(120, 62, 13)
    ],
    ac: '<rect x="20" y="16" width="120" height="38" rx="10"/><rect x="32" y="42" width="96" height="5" rx="2.5" class="dk"/><circle cx="126" cy="27" r="2.5" class="lt"/><path class="ln thin" d="M52 62q5 6 0 12M80 62q5 6 0 12M108 62q5 6 0 12"/>',
    ind: '<ellipse cx="80" cy="70" rx="62" ry="3.5" class="sh"/><rect x="20" y="22" width="120" height="44" rx="8" class="dk"/><circle cx="56" cy="44" r="13" class="ring"/><circle cx="104" cy="44" r="13" class="ring"/><circle cx="56" cy="44" r="5" class="ring"/><circle cx="104" cy="44" r="5" class="ring"/>',
    heat: '<rect x="54" y="4" width="52" height="66" rx="18"/><rect x="68" y="46" width="24" height="7" rx="3.5" class="dk"/><circle cx="80" cy="24" r="6" class="lt"/><path class="ln" d="M70 70v8M90 70v8"/>'
  };
  const drawing = d => `<span class="pk-draw"><svg viewBox="0 0 160 80" aria-hidden="true">${d}</svg></span>`;
  const photo = (m, d) => m && m.image ? `<img src="${esc(m.image)}" alt="" loading="lazy" decoding="async">` : drawing(d);
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const tons = o => o.label.replace('ton', 'Ton');

  // Which size's gallery is open, and whether a confirmed pick is being changed. Per picker, not saved.
  const ui = {};
  const uiOf = k => ui[k] || (ui[k] = { cat: null, edit: false });
  let anim = null; // what to animate after the next render

  const catCard = (key, i, c) => `<button type="button" class="pk-cat" data-pk="${key}" data-cat="${i}" aria-pressed="${c.on}" aria-expanded="${uiOf(key).cat === i}"><span class="pk-ph">${photo(c.rep, c.draw)}${c.tag ? `<em class="pk-tag">${esc(c.tag)}</em>` : ''}</span><span class="pk-txt"><b>${esc(c.title)}</b><small>${esc(c.sub)}</small></span>${c.badge ? `<span class="pk-badge">${c.badge}</span>` : ''}</button>`;
  function gallery(key, ci, models, d, sel, title) {
    return `<div class="pk-gal" id="gal-${key}"><div class="pk-gal-head"><h4>${title}</h4><div class="pk-nav" id="nav-${key}"><button type="button" class="pk-arrow" data-pk-scroll="${key}" data-d="-1" aria-label="Show previous">${UI.prev}</button><button type="button" class="pk-arrow" data-pk-scroll="${key}" data-d="1" aria-label="Show more">${UI.next}</button></div></div>`
      + `<div class="pk-track" id="trk-${key}" data-key="${key}">${models.map((m, j) => {
        const id = m.other ? -1 : j;
        return `<button type="button" class="pk-model${m.other ? ' other' : ''}" data-pk-pick="${key}" data-cat="${ci}" data-model="${id}" aria-pressed="${sel === id}"><span class="pk-ph">${photo(m, d)}<span class="pk-tick" aria-hidden="true">${UI.check}</span></span><b>${esc(m.name)}</b>${m.note ? `<small>${esc(m.note)}</small>` : ''}</button>`;
      }).join('')}</div></div>`;
  }
  const chosen = (key, m, d, kicker, body) => `<div class="pk-chosen" id="ch-${key}"><span class="pk-ph">${photo(m, d)}</span><div class="pk-chosen-body"><p class="pk-kicker">${UI.check}<span>${esc(kicker)}</span></p><h4>${esc(m.name)}</h4>${body || ''}<div class="pk-acts"><button type="button" class="btn plain" data-pk-change="${key}">Change</button><button type="button" class="linkbtn" data-pk-clear="${key}">Remove</button></div></div></div>`;
  const keepBtn = (key, name) => uiOf(key).edit ? `<p class="pk-keep"><button type="button" class="linkbtn" data-pk-keep="${key}">Keep ${esc(name)}</button></p>` : '';

  // Photo credits for the pictures a step shows (required by their CC BY / BY-SA licences)
  function credits(models) {
    const seen = new Set(), list = models.filter(m => m.image && m.credit && !seen.has(m.image) && seen.add(m.image));
    if (!list.length) return '';
    return `<details class="credits"><summary>Photo credits</summary><ul>${list.map(m => `<li>${esc(m.name)}: ${esc(m.credit.by)}, ${esc(m.credit.licence)}, <a href="${esc(m.credit.url)}" target="_blank" rel="noopener">Wikimedia Commons</a></li>`).join('')}</ul><p>Photos cropped and resized from the originals. They show the model, not a Nexpod product.</p></details>`;
  }

  /* Step 3: vehicles */
  const evModel = t => {
    const e = s.ev[t], b = C.ev[t][e.size];
    return e.model >= 0 && b.catalogue[e.model] || { name: `Another ${b.label.toLowerCase()}` };
  };
  function kmBlock(t) {
    const e = s.ev[t], max = t === 'car' ? 200 : 120;
    return `<div class="pk-usage"><label class="f" for="km-${t}">How many kilometres do you travel per day?</label><div class="km-row"><span class="km-in"><input type="number" id="km-${t}" data-km="${t}" min="${C.ev.minKm}" max="${C.ev.maxKm}" step="1" inputmode="numeric" value="${isFinite(e.km) ? e.km : ''}" placeholder="e.g. ${C.distance[t][0]}"><span>km</span></span>`
      + `<input type="range" class="km-r" id="kmr-${t}" data-kmr="${t}" min="1" max="${max}" step="1" value="${Math.min(max, Math.max(1, e.km || 1))}" aria-label="Kilometres per day"></div>`
      + `<div class="chips" id="chips-${t}">${C.distance.labels.map((l, i) => `<button type="button" class="chip" data-kmset="${t}" data-v="${C.distance[t][i]}" aria-pressed="${e.km === C.distance[t][i]}">${esc(cap(l.toLowerCase()))} · ${C.distance[t][i]} km</button>`).join('')}</div></div>`;
  }
  function vehicleBlock(t) {
    const e = s.ev[t], list = C.ev[t], u = uiOf(t), d = i => DRAW[t][i] || DRAW[t][0];
    let h = `<div class="card pk-card"><div class="card-head"><h3>${t === 'car' ? 'Electric car' : 'Electric scooter or bike'}</h3><span class="fine">${e.on ? 'Added to your plan' : 'Optional'}</span></div>`;
    if (e.on && !u.edit) return h + chosen(t, evModel(t), d(e.size), list[e.size].label, '') + kmBlock(t) + '</div>';
    h += `<p class="pk-q">${u.edit ? 'Pick a size, then your model' : t === 'car' ? 'Which size of car?' : 'Which kind of scooter or bike?'}</p>`;
    h += `<div class="pk-cats">${list.map((b, i) => catCard(t, i, { title: b.short, sub: b.blurb, rep: b.catalogue.find(m => m.image), draw: d(i), on: u.cat === i || e.on && e.size === i, badge: e.on && e.size === i ? UI.check : '' })).join('')}</div>`;
    if (u.cat !== null) {
      const b = list[u.cat];
      h += gallery(t, u.cat, b.catalogue.concat({ name: `Mine isn’t listed`, note: `Another ${b.label.toLowerCase()}`, other: true }), d(u.cat), e.on && e.size === u.cat ? (e.model >= 0 ? e.model : -1) : null, `${esc(b.label)}: tap yours`);
    }
    return h + (e.on ? keepBtn(t, evModel(t).name) : '') + '</div>';
  }
  function screen2(r) {
    let h = head('Step 3 of 6 · optional', 'Planning an electric vehicle?', 'Tap the size that’s closest, pick your model, then tell us how far you go each day. Your solar will be ready to charge it.');
    h += vehicleBlock('car') + vehicleBlock('bike');
    h += `<p class="fine" id="effect">${r ? effectLine(r) : ''}</p>`;
    return h + credits(C.ev.car.concat(C.ev.bike).flatMap(b => b.catalogue)) + controls();
  }

  /* Step 4: appliances, one at a time */
  const APPS = [
    { key: 'ac', name: 'Air conditioner', d: DRAW.ac, rep: () => C.appliances.acTypes[0], status: () => { const n = s.ac.reduce((a, b) => a + b, 0); return n ? `${n} new` : 'Not added'; } },
    { key: 'ind', name: 'Induction stove', d: DRAW.ind, rep: () => C.appliances.inductionTypes[0], status: () => s.induction ? C.appliances.induction[s.induction].label : 'Not added' },
    { key: 'heat', name: 'Water heater', d: DRAW.heat, rep: () => C.appliances.heaterTypes[0], status: () => s.geyser ? 'Added' : 'Not added' }
  ];
  const pickOf = (list, i) => list[i] || list[0];
  function acBlock() {
    const a = C.appliances, u = uiOf('ac'), rows = a.ac.map((o, i) => ({ o, i })).filter(x => s.ac[x.i] > 0);
    let h = `<div class="card pk-card"><div class="card-head"><h3>Air conditioners</h3><span class="fine">Only new ones you’ll add</span></div>`;
    if (rows.length) h += `<div class="pk-list">${rows.map(({ o, i }) => { const m = pickOf(a.acTypes, s.acType[i]); return `<div class="pk-row" id="row-ac-${i}"><span class="pk-ph">${photo(m, DRAW.ac)}</span><div class="pk-row-txt"><p class="pk-kicker">${UI.check}<span>${tons(o)}</span></p><b>${esc(m.name)}</b><small>${esc(o.room)}</small></div><div class="pk-row-n"><span class="fine">How many?</span><div class="stepper"><button type="button" data-ac="${i}" data-d="-1" aria-label="One fewer ${o.label} AC">−</button><output aria-live="polite">${s.ac[i]}</output><button type="button" data-ac="${i}" data-d="1" aria-label="One more ${o.label} AC">+</button></div></div></div>`; }).join('')}</div>`;
    h += `<p class="pk-q">${rows.length ? 'Adding a different size too?' : 'What size of AC? Pick by the room it cools.'}</p>`;
    h += `<div class="pk-cats">${a.ac.map((o, i) => catCard('ac', i, { title: tons(o), sub: o.room, rep: pickOf(a.acTypes, s.acType[i]), draw: DRAW.ac, tag: tons(o), on: u.cat === i || s.ac[i] > 0, badge: s.ac[i] ? '×' + s.ac[i] : '' })).join('')}</div>`;
    if (u.cat !== null) h += gallery('ac', u.cat, a.acTypes, DRAW.ac, s.ac[u.cat] ? s.acType[u.cat] : null, `${tons(a.ac[u.cat])} AC: which kind?`);
    h += `<p class="fine" style="margin:14px 0 0">We plan for a 4-star AC used about 8 hours a day, 8 months a year.</p>`;
    return h + '</div>';
  }
  function indBlock() {
    const a = C.appliances, u = uiOf('ind'), m = pickOf(a.inductionTypes, s.indType);
    let h = `<div class="card pk-card"><div class="card-head"><h3>Induction stove</h3><span class="fine">Cooking with electricity instead of gas</span></div>`;
    if (s.induction && !u.edit) {
      const cyl = a.induction[s.induction].kwh / a.kwhPerLpgCylinder;
      const body = `<div class="pk-usage in"><p class="f">How much of your cooking moves to induction?</p><div class="chips">${a.induction.map((o, i) => i ? `<button type="button" class="chip" data-ind="${i}" aria-pressed="${s.induction === i}">${esc(o.label)}</button>` : '').join('')}</div><p class="fine" style="margin:10px 0 0">Saves about ${cyl.toFixed(1)} LPG cylinders a year, roughly ${inr(cyl * a.lpgCylinderPrice)}. That’s on top of your electricity savings.</p></div>`;
      return h + chosen('ind', m, DRAW.ind, 'Induction cooking', body) + '</div>';
    }
    h += `<p class="pk-q">Which one are you getting?</p>` + gallery('ind', 0, a.inductionTypes, DRAW.ind, s.induction ? s.indType : null, 'Tap yours');
    return h + (s.induction ? keepBtn('ind', m.name) : '') + '</div>';
  }
  function heatBlock() {
    const a = C.appliances, u = uiOf('heat'), m = pickOf(a.heaterTypes, s.heatType);
    let h = `<div class="card pk-card"><div class="card-head"><h3>Water heater</h3><span class="fine">An electric geyser for the bathroom</span></div>`;
    if (s.geyser && !u.edit) return h + chosen('heat', m, DRAW.heat, 'Hot water', '<p class="fine" style="margin:4px 0 0">We plan for hot water most days, about 8 months of the year.</p>') + '</div>';
    h += `<p class="pk-q">Which one are you getting?</p>` + gallery('heat', 0, a.heaterTypes, DRAW.heat, s.geyser ? s.heatType : null, 'Tap yours');
    return h + (s.geyser ? keepBtn('heat', m.name) : '') + '</div>';
  }
  function screen3(r) {
    const a = C.appliances, st = s.appStep;
    let h = head('Step 4 of 6 · optional', 'New appliances you’d like on solar', 'Only count what you’ll add in the next year. What you already own is in your bills.');
    h += `<div class="pk-steps" role="tablist">${APPS.map((x, i) => `<button type="button" role="tab" class="pk-step" data-appstep="${i}" aria-selected="${i === st}"><span class="pk-ph">${photo(x.rep(), x.d)}</span><span><small>${i + 1} of 3</small><b>${x.name}</b><em class="${x.status() === 'Not added' ? '' : 'on'}">${esc(x.status())}</em></span></button>`).join('')}</div>`;
    h += [acBlock, indBlock, heatBlock][st]();
    h += `<p class="fine" id="effect">${r ? effectLine(r) : ''}</p>`;
    return h + credits([a.acTypes, a.inductionTypes, a.heaterTypes][st]) + controls();
  }

  /* After each render: arrows only when a gallery overflows, then the GSAP entrance for what just changed */
  const calm = () => !window.gsap || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (window.gsap && window.ScrollToPlugin) window.gsap.registerPlugin(window.ScrollToPlugin);
  function animate() {
    document.querySelectorAll('.pk-track').forEach(tr => { const nav = $('nav-' + tr.dataset.key); if (nav) nav.hidden = tr.scrollWidth <= tr.clientWidth + 4; });
    const a = anim; anim = null;
    if (!a || calm()) return;
    const g = window.gsap, all = sel => document.querySelectorAll('#screen ' + sel), ease = 'power3.out';
    if (a.kind === 'screen') g.from(all('.pk-step, .pk-cats > *, .pk-chosen, .pk-row, .pk-gal'), { y: 22, opacity: 0, duration: .55, stagger: .05, ease, clearProps: 'transform,opacity' });
    if (a.kind === 'gallery') {
      const gal = $('gal-' + a.key); if (!gal) return;
      g.from(gal, { height: 0, opacity: 0, duration: .45, ease, clearProps: 'height,opacity' });
      g.from(gal.querySelectorAll('.pk-model'), { x: 70, opacity: 0, duration: .6, stagger: .07, delay: .08, ease, clearProps: 'transform,opacity' });
      setTimeout(() => gal.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 120);
    }
    if (a.kind === 'chosen') {
      const c = $('ch-' + a.key); if (!c) return;
      g.from(c, { y: 26, opacity: 0, scale: .97, duration: .55, ease: 'back.out(1.5)', clearProps: 'transform,opacity' });
      g.from(c.querySelectorAll('.pk-ph > *'), { scale: 1.15, duration: .9, ease: 'power2.out', clearProps: 'transform' });
      g.from(all('.pk-usage'), { y: 16, opacity: 0, duration: .5, delay: .2, ease, clearProps: 'transform,opacity' });
    }
    if (a.kind === 'row') { const row = $('row-' + a.key); if (row) g.from(row, { x: -24, opacity: 0, duration: .5, ease, clearProps: 'transform,opacity' }); }
  }
  // A tap on a model gives a quick press before the confirm view replaces the gallery
  function pressThen(el, fn) {
    if (calm()) return fn();
    window.gsap.timeline({ onComplete: fn }).to(el, { scale: .95, duration: .09, ease: 'power2.out' }).to(el, { scale: 1, duration: .14, ease: 'power2.out' });
  }
  function pickModel(key, ci, mi) {
    if (key === 'car' || key === 'bike') {
      const e = s.ev[key]; e.on = true; e.size = ci; e.model = mi;
      if (!(e.km >= C.ev.minKm && e.km <= C.ev.maxKm)) e.km = C.distance[key][0];
      anim = { kind: 'chosen', key };
    } else if (key === 'ac') { s.acType[ci] = mi; s.ac[ci] = Math.max(1, s.ac[ci]); anim = { kind: 'row', key: 'ac-' + ci }; }
    else if (key === 'ind') { s.indType = mi; if (!s.induction) s.induction = 2; anim = { kind: 'chosen', key }; }
    else if (key === 'heat') { s.heatType = mi; s.geyser = true; anim = { kind: 'chosen', key }; }
    Object.assign(uiOf(key), { cat: null, edit: false });
    render();
  }
  function scrollGallery(key, d) {
    const tr = $('trk-' + key); if (!tr) return;
    const x = Math.max(0, Math.min(tr.scrollWidth - tr.clientWidth, tr.scrollLeft + d * tr.clientWidth * 0.8));
    if (!calm() && window.ScrollToPlugin) window.gsap.to(tr, { scrollTo: { x }, duration: .6, ease: 'power2.inOut' });
    else tr.scrollTo({ left: x, behavior: 'smooth' });
  }
  const syncKm = t => {
    const e = s.ev[t], r = $('kmr-' + t), n = $('km-' + t);
    if (r && isFinite(e.km)) r.value = Math.min(+r.max, Math.max(1, e.km));
    if (n && document.activeElement !== n) n.value = isFinite(e.km) ? e.km : '';
    document.querySelectorAll(`#chips-${t} .chip`).forEach(c => c.setAttribute('aria-pressed', String(+c.dataset.v === e.km)));
  };

  function screen4() {
    const fromBill = s.mode === 'bills' && s.conn.phase;
    let h = head('Step 5 of 6', 'A few details about your home', 'These help us flag a connection upgrade or a roof that’s too small before anyone visits.');
    h += `<div class="card"><h3>Electricity connection</h3><p class="fine">Systems above 5 kW, and the 4.8 kW size, need three-phase. We’ll flag it if you need an upgrade.${fromBill ? ` Your bill says ${s.conn.phase === 'three' ? '3 phase' : 'single phase'}.` : ''}</p><div class="seg">${['single', 'three'].map(p => `<button type="button" class="choice" data-phase="${p}" ${pressed(s.phase, p)}><b>${p === 'single' ? 'Single-phase' : 'Three-phase'}</b><small>${p === 'single' ? 'Common in smaller homes' : 'Needed for larger systems'}</small></button>`).join('')}</div></div>`;
    h += `<div class="card"><div class="card-head"><h3>Usable roof space</h3><span class="fine">Optional</span></div><p class="fine">The clear, unshaded part of your terrace. We only use it to check the panels fit.</p><div class="three"><label class="f" for="roofUnit">Measured in<select id="roofUnit"><option value="ft" ${s.roof.unit === 'ft' ? 'selected' : ''}>Feet</option><option value="m" ${s.roof.unit === 'm' ? 'selected' : ''}>Metres</option></select></label><label class="f" for="length">Length (${s.roof.unit})<input type="number" id="length" min="0.1" max="1000" step="any" inputmode="decimal" value="${esc(s.roof.length)}" placeholder="e.g. ${s.roof.unit === 'ft' ? '30' : '9'}"></label><label class="f" for="width">Width (${s.roof.unit})<input type="number" id="width" min="0.1" max="1000" step="any" inputmode="decimal" value="${esc(s.roof.width)}" placeholder="e.g. ${s.roof.unit === 'ft' ? '20' : '6'}"></label></div></div>`;
    const ds = Object.keys(C.districts);
    h += `<div class="card"><label class="f" for="district" style="margin:0">Sunlight data for<select id="district">${ds.map(d => `<option ${s.district === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label><p class="fine" style="margin-top:8px">${ds.length === 1 ? `Savings use measured sunlight for ${esc(ds[0])} (${num(C.districts[ds[0]].yield)} units per kW a year). More districts are being added.` : 'Pick the district closest to your home.'}</p></div>`;
    return h + controls();
  }

  function screen5(r) {
    const m = r.money, sol = r.solar, inv = r.inverter, u = r.usage, roof = r.roof;
    let h = head('Step 6 of 6 · your Nexpod solar plan', 'Your home, solar powered', 'One plan sized for the home you have and the life you’re planning. An estimate until our engineer checks your roof.');
    h += u.evUnitsYear || u.appUnitsYear ? `<div class="sum"><span>Today <b>${num(u.nowUnitsYear)}</b></span>${u.evUnitsYear ? `<span>+ EV <b>${num(u.evUnitsYear)}</b></span>` : ''}${u.appUnitsYear ? `<span>+ appliances <b>${num(u.appUnitsYear)}</b></span>` : ''}<span>= <b>${num(u.totalUnitsYear)}</b> units a year to cover</span></div>` : `<div class="sum"><span><b>${num(u.totalUnitsYear)}</b> units a year to cover, no new loads added</span></div>`;
    h += `<div class="hero" style="margin-top:16px"><div><p style="margin:0 0 6px;font-weight:600">Recommended system</p><div class="big">${sol.kwp.toFixed(1)} kWp</div></div><div class="spec"><b>${sol.panels} × ${sol.panelW} W ${sol.panelType} panels</b><br>${inv.brand} ${inv.kw} kW ${inv.phase}-phase on-grid inverter<br>Makes about ${num(sol.generationYear)} units a year · no battery</div></div>`;
    h += `<div class="metrics"><div><strong>${inr(m.savingYear)}</strong><small>saved every year</small></div><div><strong>${m.paybackYears === null ? '—' : m.paybackYears.toFixed(1) + ' years'}</strong><small>to pay back the system</small></div><div><strong>${inr(m.netCost)}</strong><small>you pay after subsidy</small></div></div>`;
    h += `<div class="card"><h3>What it costs</h3><div class="line-item" style="margin-top:8px"><span>System price, all-inclusive<br><span class="fine">${sol.kwp.toFixed(1)} kW × ${inr(sol.panelType === 'DCR' ? C.pricing.dcrPricePerKw : C.pricing.nonDcrPricePerKw)} per kW</span></span><b class="nowrap">${inr(m.price)}</b></div><div class="line-item"><span>PM Surya Ghar subsidy<br><span class="fine">${sol.panelType === 'DCR' ? 'For DCR panels up to 3 kW, subject to approval' : 'Not available for Non-DCR systems above 5 kW'}</span></span><b class="nowrap">− ${inr(m.subsidy)}</b></div><div class="cost-total"><b>You pay</b><strong>${inr(m.netCost)}</strong></div><p class="fine" style="margin-top:10px">Any connection upgrade and site-specific work is quoted after the survey.</p></div>`;
    const before = u.nowCostYear / 6, base = m.baselineYear / 6, after = m.billAfter2m, top = Math.max(before, base, after, 1);
    h += `<div class="card"><h3>Your bill every 2 months</h3><div class="bars"><span>Today</span><div class="track"><i style="width:${before / top * 100}%"></i></div><b>${inr(before)}</b>${u.evUnitsYear || u.appUnitsYear ? `<span>With new loads, no solar</span><div class="track"><i style="width:${base / top * 100}%"></i></div><b>${inr(base)}</b>` : ''}<span>After solar</span><div class="track"><i class="after" style="width:${after / top * 100}%"></i></div><b>${inr(after)}</b></div><p class="fine">A year: ${inr(m.baselineYear)} without solar → ${inr(m.billAfterYear)} with it. ${m.residualBillYear < 1 ? `What’s left is the network charge of ₹${C.pricing.networkRateUpTo10Kw.toFixed(2)} per unit your panels make.` : `That includes ${inr(m.networkChargeYear)} a year in network charges and ${inr(m.residualBillYear)} of usage solar can’t cover.`} Assumes surplus units carry forward between bills.</p></div>`;
    if (m.paybackYears !== null) h += `<div class="card"><h3>Paid back in about ${m.paybackYears.toFixed(1)} years</h3><p class="fine">Total saved by the end of each year, against what you pay.</p><div class="fig" id="payfig"><svg id="paysvg" role="img" aria-label="Cumulative savings by year compared with your cost of ${inr(m.netCost)}"></svg><div class="tip" id="paytip"></div></div><p class="fine" style="margin-top:8px">Uses today’s tariff and the same saving every year: no tariff rises, panel ageing or maintenance.</p></div>`;
    h += `<div class="card"><div class="card-head"><h3>Will it fit?</h3><b class="nowrap">${num(roof.sqft)} sq ft needed</b></div><p class="fine" style="margin-top:6px">${roof.rows} ${roof.rows === 1 ? 'row' : 'rows'} × ${roof.cols} ${roof.cols === 1 ? 'column' : 'columns'}, ${roof.orientation} · ${roof.xM.toFixed(2)} × ${roof.yM.toFixed(2)} m with clearance and walkways. ${roof.fits === null ? 'Add your roof size on step 5 to check the fit.' : roof.fits ? 'Fits the roof size you entered.' : 'Larger than the roof size you entered.'}</p>${roofPlan(roof, sol.panels)}<p class="fine" style="margin-top:10px">Illustration, not an installation drawing. Dashed spaces are unused.</p></div>`;
    if (r.flags.length) h += `<h3 style="margin-top:22px">Worth knowing</h3><div class="flags">${r.flags.map(flagHtml).join('')}</div>`;
    const phone = SET.contactPhone ? `<p>Or call <b class="nowrap">${esc(SET.contactPhone)}</b></p>` : '';
    if (!s.name.trim()) h += `<div class="card on"><h3>Whose plan is this? <span class="opt-l">(optional)</span></h3><p class="fine">Add a name and it’s printed on your savings report.</p><div class="two"><label class="f" for="cname">Your name<input type="text" id="cname" maxlength="60" autocomplete="name" placeholder="e.g. D. Saravanakumar"></label><label class="f" for="service">TNEB service number <span class="opt-l">(optional)</span><input type="text" id="service" inputmode="numeric" maxlength="14" placeholder="NN-NNN-NNN-NNN" value="${esc(s.service)}" autocomplete="off"></label></div></div>`;
    h += `<div class="cta"><div><h2>Ready to see it on your roof?</h2><p>Book a free site visit. We confirm the system and price, then handle the paperwork.</p>${phone}</div><button type="button" class="btn go" data-act="visit">Get a site visit</button></div>`;
    h += `<div class="actions" style="margin-top:0"><button type="button" class="btn plain" data-act="back">Edit details</button><button type="button" class="btn plain" data-act="copy">Copy plan</button><button type="button" class="btn plain" data-act="print">Print or save PDF</button><span class="fine" id="copystatus" role="status"></span></div>`;
    h += `<details><summary>How we worked this out</summary><ul>
      <li>Usage: ${s.mode === 'bills' ? 'the units on your bills, scaled to a year' : s.mode === 'units' ? 'the units you entered, scaled to a year' : 'your bill amount turned into units with the TNEB LA1A tariff (net of subsidy, from 10 May 2026)'}, plus the EV and appliances you added.</li>
      <li>Size: units a year ÷ ${num(C.sizingYield)} units per kW, rounded up to whole ${C.defaultPanelW} W panels, capped at ${maxPanels()} panels to stay within the ${C.systemCapKw} kW limit for the lowest network charge.</li>
      <li>Savings: ${num(C.districts[r.district].yield)} units per kW a year (${esc(r.district)}, PVGIS). Bill after solar = tariff on the units solar doesn’t cover + ₹${C.pricing.networkRateUpTo10Kw.toFixed(2)} network charge per unit generated.</li>
      <li>Price: ${inr(C.pricing.dcrPricePerKw)} per kW for DCR systems up to ${C.pricing.dcrMaxKw} kW, ${inr(C.pricing.nonDcrPricePerKw)} per kW above. Subsidy: ${inr(C.pricing.subsidyFirstKwRate)} per kW for the first 2 kW and ${inr(C.pricing.subsidyThirdKwRate)} for the third, DCR only.</li>
      <li>Payback = what you pay ÷ yearly saving. It leaves out financing, panel ageing, maintenance and future tariff changes.</li>
      <li>Rates version ${esc(r.configVersion)}. Tariffs, subsidy and network charges change; your quote confirms the rates on the day.</li></ul></details>`;
    return h;
  }

  function roofPlan(roof, n) {
    if (!roof.rows) return '';
    const portrait = roof.orientation === 'portrait', p = C.panels[C.defaultPanelW];
    const ratio = portrait ? `${p.width}/${p.length}` : `${p.length}/${p.width}`;
    const cell = portrait ? 46 : 92, blocks = [];
    let placed = 0;
    for (let r0 = 0; r0 < roof.rows; r0 += roof.blockRows) {
      const rows = Math.min(roof.blockRows, roof.rows - r0), cells = [];
      for (let i = 0; i < rows * roof.cols; i++) { const used = placed < n; placed++; cells.push(`<i class="${used ? '' : 'x'}" style="aspect-ratio:${ratio}"></i>`); }
      blocks.push(`<div class="blk" style="grid-template-columns:repeat(${roof.cols},minmax(0,1fr));max-width:${roof.cols * cell}px">${cells.join('')}</div>`);
    }
    return `<div class="roofplan" role="img" aria-label="${n} panels in ${roof.rows} rows and ${roof.cols} columns">${blocks.join('')}</div>`;
  }

  const ICON = {
    warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20L12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v5M12 18v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 11v6M12 7.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };
  function flagParts(f) {
    switch (f.code) {
      case 'THREE_PHASE_NEEDED': return ['warn', 'You’ll need to upgrade to three-phase', 'This system’s inverter is three-phase and your connection is single-phase. We’ll cover the upgrade at your site visit.'];
      case 'SANCTIONED_LOAD_UP': return ['warn', `Your sanctioned load needs to go up to about ${f.kw} kW`, `It’s ${f.currentKw} kW today. Your highest demand plus the home charger comes to ${f.peakKw.toFixed(2)} kW.`];
      case 'SANCTIONED_LOAD_CHECK': return ['info', 'Check your sanctioned load for the home charger', `A ${f.chargerKw} kW charger adds to your peak demand. ${s.mode === 'bills' ? 'Your bills didn’t show both your sanctioned load and max demand, so we’ll check them at the site visit.' : 'We’ll check it against your bill at the site visit.'}`];
      case 'CAPPED_10KW': return ['warn', `We capped your system at ${C.systemCapKw} kW, so part of your bill remains`, `Covering everything would take about ${kw1(f.kwpNeeded)} kWp. ${maxPanels()} panels keep you within the ${C.systemCapKw} kW limit for the lowest network charge.`];
      case 'ROOF_MAY_NOT_FIT': return ['warn', 'It may not fit the roof size you entered', 'The layout needs more space than you entered, in either direction. A site survey can look at other arrangements.'];
      default: return ['info', '', warnText(f)];
    }
  }
  function flagHtml(f) { const [k, t, d] = flagParts(f); return `<div class="flag ${k === 'info' ? 'info' : ''}">${ICON[k]}<div>${t ? `<b>${t}</b>` : ''}${d}</div></div>`; }
  function warnText(w) {
    if (w.code === 'FEWER_THAN_6_BILLS') return `<b>Based on ${w.count} ${w.count === 1 ? 'bill' : 'bills'}.</b> We scaled ${w.count === 1 ? 'it' : 'them'} to a full year. Add all 6 for a more accurate size.`;
    if (w.code === 'READING_GAP') return '<b>There’s a gap in the meter readings.</b> One bill doesn’t start where the last one ended. Check the bills are in order.';
    if (w.code === 'EXISTING_SOLAR') return '<b>This connection already has solar.</b> Your bills include what it makes, so we’ll confirm the new system with you at the site visit.';
    return esc(w.code);
  }

  /* ---------- printed solar savings report (only visible when printing / saving as PDF) ----------
     Laid out like Nexpod's own customer plan (Dhaliyur pilot): header, saving banner, then 7 numbered sections.
     Every figure comes from the engine result `r`; warnings appear as short notes inside the section they belong to. */
  const lakh = n => Math.abs(n) >= 1e5 ? '₹' + (n / 1e5).toFixed(1).replace(/\.0$/, '') + ' lakh' : inr(n);
  const IC = {
    car: '<svg viewBox="0 0 64 32" aria-hidden="true"><path d="M6 22v-6l6-2 7-7h22l9 7 8 2v6z" fill="currentColor"/><circle cx="18" cy="23" r="5" fill="#fff"/><circle cx="18" cy="23" r="3" fill="currentColor"/><circle cx="48" cy="23" r="5" fill="#fff"/><circle cx="48" cy="23" r="3" fill="currentColor"/><path d="M22 9h8v5h-12zM33 9h7l6 5H33z" fill="#fff" opacity=".85"/><path d="m33 15-3 5h3l-2 4 5-6h-3l2-3z" fill="#fff"/></svg>',
    bike: '<svg viewBox="0 0 64 32" aria-hidden="true"><circle cx="14" cy="23" r="6" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="23" r="6" fill="none" stroke="currentColor" stroke-width="3"/><path d="M14 23h14l6-10h10l6 10M40 13l-3-6h-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M24 17h12l-2 6H22z" fill="currentColor"/></svg>',
    panels: '<svg viewBox="0 0 48 40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="34" cy="7" r="3.5"/><path d="M34 0v1.5M34 12.5V14M27 7h1.5M39.5 7H41M29 2l1 1M38 11l1 1M39 2l-1 1"/><path d="M5 34 10 17h28l5 17z"/><path d="M8 26h32M18 17l-2 17M30 17l2 17"/></g></svg>',
    inverter: '<svg viewBox="0 0 48 40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><rect x="10" y="5" width="28" height="30" rx="3"/><path d="M16 22c2-6 4-6 6 0s4 6 6 0"/><path d="M15 12h6"/></g></svg>',
    home: '<svg viewBox="0 0 48 40" aria-hidden="true"><path d="M6 20 24 5l18 15v15H6z" fill="currentColor"/><path d="m25 13-5 9h4l-2 7 7-10h-4l2-6z" fill="#fff"/></svg>',
    grid: '<svg viewBox="0 0 48 40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M24 3 15 37M24 3l9 34M13 12h22M11 20h26M19 26l10 6M29 26l-10 6"/></g></svg>',
    arrow: '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M0 6h20M15 1l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
    plug: '<svg viewBox="0 0 64 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M27 3v7M37 3v7M22 10h20v6a10 10 0 0 1-20 0zM32 26v4"/></g></svg>',
    both: '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M4 6h16M8 1 3 6l5 5M16 1l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
  };
  const flagOf = (r, code) => r.flags.find(f => f.code === code);
  const note = (t, warn) => `<p class="rb-note${warn ? ' warn' : ''}">${t}</p>`;
  const dur = h => Math.round(h * 60) < 60 ? `${Math.max(1, Math.round(h * 60))} minutes` : `${(Math.round(h * 2) / 2).toString().replace('.5', '½')} ${h >= 1.25 ? 'hours' : 'hour'}`;

  function billBars() {
    if (s.mode !== 'bills') return '';
    const rows = s.bills.map((b, i) => ({ u: +b.units, label: b.date ? new Date(b.date + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short' }) : `Bill ${i + 1}`, ok: b.units !== '' })).filter(x => x.ok && x.u >= 0);
    if (rows.length < 2) return '';
    const top = Math.max(...rows.map(x => x.u), 1);
    return `<div class="rb-bills-wrap"><p class="rb-cap">Units on each bill</p><div class="rb-bills">${rows.map(x => `<div><b>${num(x.u)}</b><i style="height:${Math.max(4, x.u / top * 64)}px"></i><span>${esc(x.label)}</span></div>`).join('')}</div></div>`;
  }

  // One row per vehicle or appliance group: icon | what it is | units it adds
  function additions(r, S) {
    const u = r.usage, evs = r.extras.ev, app = u.appUnitsYear;
    if (!evs.length && !app) return '';
    const car = evs.find(e => e.type === 'car'), many = evs.length + (app ? 1 : 0) > 1;
    const title = evs.length && !app ? (evs.length > 1 ? 'Your new electric vehicles' : car ? 'Your new electric car' : 'Your new electric scooter') : evs.length ? 'What you’re adding' : 'Your new appliances';
    let h = `<section class="rb-card">${S(title)}<div class="rb-big">+${num(u.evUnitsYear + app)}<small>units per year</small></div><div class="rb-items">`;
    evs.forEach(e => {
      const list = C.ev[e.type], b = list.find(x => x.id === e.bucket) || list[0];
      const daily = e.km * C.ev.drivingBuffer * b.whKm / 1000 / C.ev.chargingEfficiency;
      const size = b.typicalBatteryKwh ? `, about ${b.typicalBatteryKwh} kWh battery` : '', pick = s.ev[e.type].model >= 0 && b.catalogue[s.ev[e.type].model];
      h += `<div class="rb-item">${IC[e.type]}<div><b>${esc(pick ? pick.name : b.label + size)}</b><span>${pick ? esc(b.label + size) : esc(b.models.split(' · ').slice(0, 3).join(', ')) + ' or similar'}</span>`
        + `<p class="rb-facts"><span>${num(e.km)} km a day</span><span><span class="rb-pill">${b.chargerKw} kW home charger</span></span><span>about ${dur(daily / b.chargerKw)} to charge a day’s driving</span></p></div>`
        + (many ? `<p class="rb-add">+${num(e.kwhYear)}<small>units a year</small></p>` : '') + `</div>`;
    });
    if (app) {
      const a = C.appliances, parts = [];
      s.ac.forEach((n, i) => { if (n) parts.push(`${n} × ${a.ac[i].label} ${pickOf(a.acTypes, s.acType[i]).name.replace(/ AC$/, '')} AC`); });
      if (s.induction) parts.push(`${pickOf(a.inductionTypes, s.indType).name.toLowerCase()} (${a.induction[s.induction].label.toLowerCase()})`);
      if (s.geyser) parts.push(`electric ${pickOf(a.heaterTypes, s.heatType).name.toLowerCase()}`);
      h += `<div class="rb-item">${IC.plug}<div><b>New appliances</b><span>${parts.join(', ')}</span></div>${many ? `<p class="rb-add">+${num(app)}<small>units a year</small></p>` : ''}</div>`;
    }
    h += '</div>';
    const up = flagOf(r, 'SANCTIONED_LOAD_UP'), chk = flagOf(r, 'SANCTIONED_LOAD_CHECK');
    if (up) h += note(`Your EB sanctioned load needs to go up from ${up.currentKw} kW to ${up.kw} kW. We apply for this with TNPDCL.`, true);
    else if (chk) h += note('We’ll check your sanctioned load for the home charger at the site visit.');
    return h + '</section>';
  }

  function moneyChart(cost, save, pb, years) {
    const W = 640, H = 180, l = 6, rr = 6, t = 26, b = 44;
    const end = save * years - cost, lo = -cost, hi = Math.max(end, 0);
    const y = v => t + (hi - v) / (hi - lo || 1) * (H - t - b), x = yr => l + yr / years * (W - l - rr);
    const zero = y(0), crossX = x(Math.min(pb, years));
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="rb-chart" role="img" aria-label="Money back in year ${pb.toFixed(1)}">`;
    svg += `<path d="M${x(0)} ${zero}L${x(0)} ${y(lo)}L${crossX} ${zero}Z" class="neg"/>`;
    if (pb < years) svg += `<path d="M${crossX} ${zero}L${x(years)} ${y(end)}L${x(years)} ${zero}Z" class="pos"/>`;
    for (let yr = 0; yr <= years; yr++) svg += `<line x1="${x(yr)}" x2="${x(yr)}" y1="${zero - 3}" y2="${zero + 3}" class="axis"/>`;
    svg += `<line x1="${x(0)}" x2="${x(years)}" y1="${zero}" y2="${zero}" class="axis"/>`;
    svg += `<line x1="${x(0)}" y1="${y(lo)}" x2="${x(years)}" y2="${y(end)}" class="ln"/>`;
    svg += `<text x="${x(0)}" y="${y(lo) + 18}" class="k neg-t">−${lakh(cost)} you pay</text>`;
    if (pb <= years) svg += `<circle cx="${crossX}" cy="${zero}" r="6" class="dot"/><text x="${crossX + 10}" y="${zero + 18}" class="k">Money back: year ${pb.toFixed(1)}</text>`;
    if (end > 0) svg += `<text x="${x(years) - 2}" y="${y(end) - 9}" text-anchor="end" class="k">+${lakh(end)} by year ${years}</text>`;
    svg += `<text x="${x(0)}" y="${H - 4}">Install</text><text x="${x(5)}" y="${H - 4}" text-anchor="middle">Year 5</text><text x="${x(years)}" y="${H - 4}" text-anchor="end">Year ${years}</text></svg>`;
    return svg;
  }

  function report(r) {
    const m = r.money, sol = r.solar, inv = r.inverter, u = r.usage, roof = r.roof;
    const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const sunH = C.districts[r.district].yield / 365;
    const pb = m.paybackYears;
    const billNow = u.nowCostYear / 6, billBase = m.baselineYear / 6, billAfter = m.billAfter2m;
    const extra = u.evUnitsYear + u.appUnitsYear;
    const hasCar = r.extras.ev.some(e => e.type === 'car');
    const billCount = s.mode === 'bills' ? s.bills.filter(b => b.units !== '').length : 0;
    let n = 0;
    const S = title => `<h3 class="rb-h"><i>${++n}</i>${title}</h3>`;   // sections are numbered in the order they appear

    // Header: logo only on the left; the customer's name, service number and date on the right
    const theirs = (s.name.trim() ? `<b>${esc(s.name.trim())}</b>` : '') + `<span>${s.service ? `Service no. ${esc(s.service)} · ` : ''}${today}</span>`;
    let h = `<div class="rp-page"><header class="rp-head"><div class="rp-brand"><img src="assets/nexpod-logo-dark.png" alt="Nexpod" width="420" height="139"></div><div class="rp-meta">${theirs}</div></header>`;

    h += `<section class="rb-banner"><div><span>Your saving every year</span><strong>${inr(m.savingYear)}</strong></div>${pb !== null ? `<div class="r"><strong>${pb.toFixed(1)} years</strong><span>to get full money back</span></div>` : ''}</section>`;

    // Your electricity use now (with the bills beside it, when we have them)
    const bars = billBars();
    const warnBills = r.flags.filter(f => ['FEWER_THAN_6_BILLS', 'READING_GAP', 'EXISTING_SOLAR'].includes(f.code)).map(f => note(warnText(f), true)).join('');
    h += `<section class="rb-card${bars ? ' rb-split' : ''}"><div>${S('Your electricity use now')}<div class="rb-big">${num(u.nowUnitsYear)}<small>units per year</small></div>`
      + `<div class="rb-kv"><p><span>EB bill every 2 months</span><b>${inr(billNow)}</b></p><p><span>EB bill per year</span><b>${inr(u.nowCostYear)}</b></p></div>`
      + `${s.mode === 'bills' ? '' : s.mode === 'units' ? `<p class="rb-sub">From your usual ${num(s.units)} units every 2 months.</p>` : `<p class="rb-sub">From your usual EB bill of ${inr(s.amount)}.</p>`}</div>${bars}${warnBills}</section>`;

    // What they're adding, and the total
    const add = additions(r, S);
    if (add) {
      h += add;
      const segs = [['Home', u.nowUnitsYear, 'home']];
      r.extras.ev.forEach(e => segs.push([e.type === 'car' ? 'Car' : 'Two-wheeler', e.kwhYear, e.type]));
      if (u.appUnitsYear) segs.push(['Appliances', u.appUnitsYear, 'app']);
      const tot = Math.max(u.totalUnitsYear, 1);
      h += `<section class="rb-card">${S('Total units you need')}<div class="rb-row"><div class="rb-big">${num(u.totalUnitsYear)}<small>units per year</small></div></div>`
        + `<div class="rb-stack">${segs.map(([, v, c]) => `<i class="${c}" style="flex:${Math.max(v / tot, .004)}"></i>`).join('')}</div>`
        + `<p class="rb-key">${segs.map(([nm, v, c]) => `<span><i class="${c}"></i>${nm} <b>${num(v)}</b></span>`).join('')}</p></section>`;
    }

    // Your solar plant
    const plantNotes = [];
    if (flagOf(r, 'THREE_PHASE_NEEDED')) plantNotes.push(note('Needs a three-phase connection. We arrange the upgrade at your site visit.', true));
    const cap = flagOf(r, 'CAPPED_10KW');
    if (cap) plantNotes.push(note(`Capped at ${C.systemCapKw} kW for the lowest grid charge. Covering every unit would take about ${kw1(cap.kwpNeeded)} kW, so a small bill remains.`, true));
    if (flagOf(r, 'ROOF_MAY_NOT_FIT')) plantNotes.push(note('The layout may not fit the roof size you gave. Our engineer will check other arrangements.', true));
    h += `<section class="rb-card">${S('Your solar plant')}<div class="rb-row"><div class="rb-big">${sol.kwp.toFixed(1)} kW</div>`
      + `<p class="rb-tags"><span class="rb-pill">${sol.panels} × ${sol.panelW} W ${sol.panelType} panels</span><span class="rb-pill">${inv.kw} kW ${inv.phase}-phase ${inv.brand} inverter</span></p></div>`
      + `<div class="rb-flow"><div>${IC.panels}<b>${sol.kwp.toFixed(1)} kW</b><span>Solar panels</span></div>${IC.arrow}<div>${IC.inverter}<b>${inv.kw} kW</b><span>Inverter</span></div>${IC.arrow}<div>${IC.home}<b>Your home</b><span>runs on solar</span></div>${IC.both}<div>${IC.grid}<b>EB grid</b><span>takes the extra</span></div></div>`
      + `<div class="rb-stats"><p><b>${sunH.toFixed(1)} hours</b><span>good sun per day</span></p><p><b>${num(sol.generationYear / 365)} units</b><span>made per day</span></p><p><b>${num(sol.generationYear)} units</b><span>made per year</span></p><p><b>${num(roof.sqft)} sq ft</b><span>roof space</span></p></div>${plantNotes.join('')}</section>`;

    // Your price
    const lookup = C.inverterLookup600 && sol.panelW === 600 ? C.inverterLookup600.find(x => x[1] === inv.kw && x[2] === inv.phase) : null;
    const room = lookup ? Math.min(lookup[0], maxPanels()) - sol.panels : 0;
    h += `<section class="rb-card">${S('Your price')}<div class="rb-lines">`
      + (m.subsidy > 0 ? `<p><span>Full turnkey price</span><b>${inr(m.price)}</b></p><p><span>PM Surya Ghar subsidy <em>(subject to approval)</em></span><b>− ${inr(m.subsidy)}</b></p><p class="pay"><span>You pay</span><b>${inr(m.netCost)}</b></p>`
        : `<p class="pay"><span>Full turnkey price</span><b>${inr(m.netCost)}</b></p>`) + `</div>`
      + `<p class="rb-sub">Panels, inverter, mounting structure, wiring and fitting, all included.${m.subsidy > 0 ? '' : ` No PM Surya Ghar subsidy: it is only for DCR systems up to ${C.pricing.dcrMaxKw} kW.`}</p>`
      + (room > 0 ? `<p class="rb-tags"><span class="rb-pill soft">Space for ${room} more ${room === 1 ? 'panel' : 'panels'} on this inverter</span></p>` : '') + `</section>`;

    // Your EB bill every 2 months
    const top = Math.max(billNow, billBase, billAfter, 1);
    const bar = (label, v, cls) => `<span class="${cls === 'sol' ? 'b' : ''}">${label}</span><div class="rb-track"><i class="${cls}" style="width:${Math.max(1.5, v / top * 100)}%"></i></div><b class="${cls === 'sol' ? 'g' : ''}">${inr(v)}</b>`;
    const units2m = m.residualBillYear / 6, grid2m = m.networkChargeYear / 6;
    h += `<section class="rb-card">${S('Your EB bill every 2 months')}<div class="rb-billbars">${bar('Now', billNow, 'now')}${extra ? bar(hasCar && !u.appUnitsYear ? 'With car, no solar' : 'With new loads, no solar', billBase, 'base') : ''}${bar('With Nexpod solar', billAfter, 'sol')}</div>`
      + `<div class="rb-explain"><p><b>${inr(units2m)}</b><span>${units2m < 1 ? 'for units, because solar makes all your units' : 'for the units solar can’t cover'}</span></p><p><b>${inr(grid2m)}</b><span>grid charge to TNPDCL: ₹${C.pricing.networkRateUpTo10Kw.toFixed(2)} for each unit your solar plant makes</span></p></div></section>`;

    // Your money back
    if (pb !== null) {
      const years = Math.max(10, Math.ceil(pb) + 1), after = m.savingYear * years - m.netCost;
      h += `<section class="rb-card">${S('Your money back')}<p class="rb-head2">Full money back in <em>${pb.toFixed(1)} years</em>.${after > 0 ? ` After that, <em>${lakh(after)}</em> extra saving in ${years} years.` : ''}</p>`
        + `<p class="rb-sub">At today’s EB rates. If rates go up, your money comes back sooner.</p>${moneyChart(m.netCost, m.savingYear, pb, years)}</section>`;
    }

    h += `<p class="rb-foot">Based on ${billCount ? `your last ${billCount} EB ${billCount === 1 ? 'bill' : 'bills'}` : `your usual EB bill of ${inr(s.amount)}`}, ${sunH.toFixed(1)} hours of good sun per day (${esc(r.district)}) and today’s EB rates. Final price after site visit. Rates version ${esc(r.configVersion)}.</p>` + `</div>`;
    return h;
  }

  /* ---------- payback chart ---------- */
  let payRO = null;
  function drawPayback(r) {
    const svg = $('paysvg'); if (!svg) return;
    const save1 = r.money.savingYear, cost = r.money.netCost, pb = r.money.paybackYears;
    const N = Math.min(15, Math.max(6, Math.ceil(pb) + 3));
    const draw = () => {
      const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
      const m = { l: 8, r: 8, t: 28, b: 26 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
      const max = Math.max(N * save1, cost) * 1.06, y = v => m.t + ih - v / max * ih;
      const slot = iw / N, bw = Math.max(6, slot - 2 * Math.max(2, slot * 0.18)), step = W < 520 ? 2 : 1;
      let out = '';
      for (let k = 1; k <= N; k++) {
        const v = k * save1, x = m.l + (k - 1) * slot + (slot - bw) / 2, top = y(v), h = m.t + ih - top, rr = Math.min(4, bw / 2, h);
        out += `<path class="${v >= cost - 0.5 ? 'pb1' : 'pb0'}" data-k="${k}" d="M${x},${m.t + ih}V${top + rr}Q${x},${top} ${x + rr},${top}H${x + bw - rr}Q${x + bw},${top} ${x + bw},${top + rr}V${m.t + ih}Z"/>`;
        if (k % step === 0 || k === 1) out += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${W < 520 ? k : 'Yr ' + k}</text>`;
      }
      const cy = y(cost);
      out += `<line x1="${m.l}" x2="${W - m.r}" y1="${cy}" y2="${cy}" stroke="currentColor" stroke-width="2" stroke-dasharray="6 5"/>`;
      out += `<text class="k" x="${m.l}" y="${cy - 8}">You pay ${inr(cost)}</text>`;
      out += `<text class="k" x="${W - m.r}" y="${Math.max(16, y(N * save1) - 8)}" text-anchor="end">${inr(N * save1)} saved by year ${N}</text>`;
      out += `<line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}" stroke="var(--line)"/>`;
      // wide invisible hit targets
      for (let k = 1; k <= N; k++) out += `<rect data-k="${k}" x="${m.l + (k - 1) * slot}" y="${m.t}" width="${slot}" height="${ih}" fill="transparent"/>`;
      svg.innerHTML = out;
    };
    if (payRO) payRO.disconnect();
    payRO = new ResizeObserver(draw); payRO.observe(svg);
    const tip = $('paytip');
    svg.onpointermove = e => {
      const k = +(e.target.dataset && e.target.dataset.k); if (!k) { tip.style.opacity = 0; return; }
      const box = svg.getBoundingClientRect(), v = k * save1;
      tip.textContent = `Year ${k}: ${inr(v)} saved${v >= cost ? ' · paid back' : ''}`;
      tip.style.left = Math.min(box.width - 80, Math.max(80, e.clientX - box.left)) + 'px';
      tip.style.top = (e.clientY - box.top) + 'px'; tip.style.opacity = 1;
    };
    svg.onpointerleave = () => { tip.style.opacity = 0; };
  }

  /* ---------- quote slip + phone bar ---------- */
  // The estimate card. Only the Solar plan screen (step 6) shows it, in the right-hand column (CSS: body.plan-step).
  function slipCard(r) {
    const cap = maxPanels(), lit = r.solar.panels;
    return `<div class="in"><p class="lab">Your estimate</p><div class="big">${r.solar.kwp.toFixed(1)}<small>kWp</small></div><p class="lab" style="margin-top:4px">${r.solar.panels} × ${r.solar.panelW} W panels · ${r.inverter.brand} ${r.inverter.kw} kW inverter</p><div class="roofmeter" aria-hidden="true">${Array.from({ length: cap }, (_, i) => `<i class="${i < lit ? 'lit' : ''}"></i>`).join('')}</div><p class="lab" style="margin-bottom:10px">${lit} of ${cap} panels · ${C.systemCapKw} kW home limit</p><div class="row"><span>Home today</span><b>${num(r.usage.nowUnitsYear)} units/yr</b></div><div class="row"><span>EV + appliances</span><b>+${num(r.usage.evUnitsYear + r.usage.appUnitsYear)} units/yr</b></div><div class="row" style="border:0"><span>To cover</span><b>${num(r.usage.totalUnitsYear)} units/yr</b></div></div><div class="foot"><span>Estimated saving a year</span><strong>${inr(r.money.savingYear)}</strong><div class="row"><span>You pay after subsidy</span><b>${inr(r.money.netCost)}</b></div></div>`;
  }
  function slip() {
    const { r, err } = compute();
    if (err || !r) {
      $('slip').innerHTML = `<div class="empty"><p class="lab">Your estimate</p><h2>Let’s start with your bill</h2><p style="color:var(--slip-muted);margin-top:10px">${s.mode === 'bills' ? 'Upload your bills to see a system size.' : s.mode === 'units' ? 'Enter your units to see a system size.' : 'Enter a bill amount to see a system size.'}</p></div>`;
      $('mbar').innerHTML = `<span>Enter your bill to see your system</span>`;
      return null;
    }
    $('slip').innerHTML = slipCard(r);
    $('mbar').innerHTML = `<div><strong>${r.solar.kwp.toFixed(1)} kWp</strong> <span>${r.solar.panels} panels</span></div><div style="text-align:right"><span>Saves a year</span><br><b>${inr(r.money.savingYear)}</b></div>`;
    return r;
  }
  function live() {
    const r = slip();
    const ef = $('effect'); if (ef) ef.innerHTML = effectLine(r);
    if (s.step === 5 && r) $('report').innerHTML = report(r); // keep the printable report in step (e.g. name typed on the plan)
    save();
  }

  /* ---------- render ---------- */
  function render(scroll) {
    $('rail').innerHTML = STEPS.map((n, i) => `<li><button type="button" data-step="${i}" class="${i < s.step ? 'done' : ''}" ${i === s.step ? 'aria-current="step"' : ''} ${i > s.furthest ? 'disabled' : ''}><span>${n}${OPTIONAL.includes(i) ? ' <span class="opt">· optional</span>' : ''}</span></button></li>`).join('');
    const { r } = compute();
    let html;
    if (s.step > 0 && !r) s.step = 0;
    if (s.step === 0) html = screen0();
    else if (s.step === 1) html = screen1(r);
    else if (s.step === 2) html = screen2(r);
    else if (s.step === 3) html = screen3(r);
    else if (s.step === 4) html = screen4();
    else html = screen5(r);
    $('screen').innerHTML = html;
    slip(); save();
    const showReport = s.step === 5 && !!r;
    $('report').innerHTML = showReport ? report(r) : '';
    document.body.classList.toggle('has-report', showReport);
    document.body.classList.toggle('plan-step', s.step === 5); // the estimate card shows on step 6 only, in the right-hand column
    if (s.step === 5 && r && r.money.paybackYears !== null) drawPayback(r);
    animate();
    if (scroll) $('screen').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  function appStep(d) { s.appStep += d; anim = { kind: 'screen' }; render(true); }
  const showErr = msg => { const e = $('err'); if (e) e.textContent = msg; };

  function go(to) {
    s.step = to; s.furthest = Math.max(s.furthest, to);
    if (to === 3) s.appStep = 0;
    if (to === 2 || to === 3) anim = { kind: 'screen' };
    if (to === 4 && s.mode === 'bills' && s.conn.phase && s.furthest <= 4 && !s.phaseTouched) s.phase = s.conn.phase;
    render(true);
  }

  function summary(r) {
    const m = r.money, sol = r.solar, i = r.inverter;
    const lines = [
      'Nexpod solar plan (estimate, subject to site survey)',
      ...(s.name ? [`For: ${s.name}${s.service ? ' · Service no. ' + s.service : ''}`] : []),
      `System: ${sol.kwp.toFixed(1)} kWp, ${sol.panels} × ${sol.panelW} W ${sol.panelType} panels, ${i.brand} ${i.kw} kW ${i.phase}-phase inverter`,
      `Units to cover: ${num(r.usage.totalUnitsYear)} a year (today ${num(r.usage.nowUnitsYear)})`,
      `Cost: ${inr(m.price)} − subsidy ${inr(m.subsidy)} = ${inr(m.netCost)}`,
      `Bill every 2 months: ${inr(m.baselineYear / 6)} without solar → ${inr(m.billAfter2m)} with solar`,
      `Saving: ${inr(m.savingYear)} a year · payback ${m.paybackYears === null ? '—' : m.paybackYears.toFixed(1) + ' years'}`,
      `Roof: ${r.roof.sqft} sq ft, ${r.roof.rows} × ${r.roof.cols} ${r.roof.orientation}`
    ];
    r.flags.forEach(f => { const [, t, d] = flagParts(f); lines.push('Note: ' + (t || d.replace(/<[^>]+>/g, ''))); });
    lines.push(`Rates version ${r.configVersion}`);
    return lines.join('\n');
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !$('screen').contains(b) && !$('rail').contains(b)) return;
    try {
      if (b.dataset.mode) { s.mode = b.dataset.mode; render(); return; }
      if (b.dataset.step !== undefined) { const to = +b.dataset.step; if (to > s.step) validate(s.step); if (to <= s.furthest) go(to); return; }
      // picture pickers
      if (b.dataset.pk) { const u = uiOf(b.dataset.pk), i = +b.dataset.cat; u.cat = u.cat === i ? null : i; if (u.cat !== null) anim = { kind: 'gallery', key: b.dataset.pk }; render(); return; }
      if (b.dataset.pkPick) { pressThen(b, () => pickModel(b.dataset.pkPick, +b.dataset.cat, +b.dataset.model)); return; }
      if (b.dataset.pkScroll) { scrollGallery(b.dataset.pkScroll, +b.dataset.d); return; }
      if (b.dataset.pkChange) { const k = b.dataset.pkChange; Object.assign(uiOf(k), { edit: true, cat: k === 'car' || k === 'bike' ? s.ev[k].size : 0 }); anim = { kind: 'gallery', key: k }; render(); return; }
      if (b.dataset.pkKeep) { uiOf(b.dataset.pkKeep).edit = false; anim = { kind: 'chosen', key: b.dataset.pkKeep }; render(); return; }
      if (b.dataset.pkClear) {
        const k = b.dataset.pkClear;
        if (k === 'car' || k === 'bike') s.ev[k].on = false; else if (k === 'ind') s.induction = 0; else if (k === 'heat') s.geyser = false;
        Object.assign(uiOf(k), { cat: null, edit: false }); render(); return;
      }
      if (b.dataset.kmset) { const t = b.dataset.kmset; s.ev[t].km = +b.dataset.v; syncKm(t); showErr(''); live(); return; }
      if (b.dataset.rmfile) { removeFile(+b.dataset.rmfile); return; }
      if (b.dataset.ind) { s.induction = +b.dataset.ind; render(); return; }
      if (b.dataset.appstep !== undefined) { s.appStep = +b.dataset.appstep; anim = { kind: 'screen' }; render(); return; }
      if (b.dataset.ac !== undefined) { const i = +b.dataset.ac; s.ac[i] = Math.max(0, Math.min(10, s.ac[i] + +b.dataset.d)); render(); return; }
      if (b.dataset.phase) { s.phase = b.dataset.phase; s.phaseTouched = true; render(); return; }
      const a = b.dataset.act;
      if (a === 'next') { validate(s.step); if (s.step === 3 && s.appStep < 2) appStep(1); else go(s.step + 1); }
      else if (a === 'skip') {
        if (s.step === 2) { s.ev.bike.on = s.ev.car.on = false; go(3); }
        else { if (s.appStep === 0) s.ac = [0, 0, 0]; else if (s.appStep === 1) s.induction = 0; else s.geyser = false; if (s.appStep < 2) appStep(1); else go(4); }
      }
      else if (a === 'back') { if (s.step === 3 && s.appStep > 0) appStep(-1); else { s.step--; if (s.step === 3) s.appStep = 2; render(true); } }
      else if (a === 'usebills') { s.mode = 'bills'; s.step = 0; render(true); }
      else if (a === 'clearbills') { clearBills(); showErr(''); render(); }
      else if (a === 'upload') { showErr(''); uploadBills(); }
      else if (a === 'visit') openLead('visit');
      else if (a === 'print') { if (leadSubmitted || !API.enabled) window.print(); else openLead('print'); }
      else if (a === 'copy') {
        const { r } = compute();
        navigator.clipboard.writeText(summary(r)).then(() => { $('copystatus').textContent = 'Plan copied.'; }, () => { $('copystatus').textContent = 'Copy isn’t available in this browser.'; });
      }
    } catch (err) { showErr(err.message); }
  });

  document.addEventListener('input', e => {
    const x = e.target;
    if (x.id === 'amount' || x.id === 'amountr') {
      s.amount = x.value === '' ? NaN : +x.value;
      if (x.id === 'amountr') $('amount').value = x.value; else if (isFinite(s.amount)) $('amountr').value = Math.min(30000, Math.max(500, s.amount));
      const ai = amountInfo(), el = $('amountinfo'); el.innerHTML = ai.html; el.className = ai.ok ? '' : 'err';
      $('amount').setAttribute('aria-invalid', String(!ai.ok)); showErr('');
    } else if (x.id === 'units' || x.id === 'unitsr') {
      s.units = x.value === '' ? NaN : +x.value;
      if (x.id === 'unitsr') $('units').value = x.value; else if (isFinite(s.units)) $('unitsr').value = Math.min(2000, Math.max(0, s.units));
      const ui = unitsInfo(), el = $('unitsinfo'); el.innerHTML = ui.html; el.className = ui.ok ? '' : 'err';
      $('units').setAttribute('aria-invalid', String(!ui.ok)); showErr('');
    } else if (x.id === 'cname') {
      s.name = x.value.replace(/\s+/g, ' ').replace(/^\s/, ''); showErr('');
    } else if (x.id === 'service') {
      const d = x.value.replace(/\D/g, '').slice(0, 11);
      s.service = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8, 11)].filter(Boolean).join('-');
      if (x.value !== s.service) x.value = s.service;
    } else if (x.dataset.km || x.dataset.kmr) {
      const t = x.dataset.km || x.dataset.kmr, ok = (s.ev[t].km = x.value === '' ? NaN : +x.value) >= C.ev.minKm && s.ev[t].km <= C.ev.maxKm;
      showErr(ok ? '' : `Daily driving must be between ${C.ev.minKm} and ${C.ev.maxKm} km.`);
      syncKm(t);
    }
    else if (x.id === 'length' || x.id === 'width') s.roof[x.id] = x.value === '' ? '' : +x.value;
    else return;
    live();
  });

  document.addEventListener('change', e => {
    const x = e.target;
    if (x.id === 'district') { s.district = x.value; live(); }
    else if (x.id === 'roofUnit') { const f = x.value === 'm' ? 0.3048 : 1 / 0.3048; ['length', 'width'].forEach(k => { if (s.roof[k]) s.roof[k] = +(s.roof[k] * f).toFixed(2); }); s.roof.unit = x.value; render(); }
    else if (x.id === 'billfiles') { addFiles(x.files); x.value = ''; }
  });
  // Drag bills onto the drop zone: they join the list, ready to upload
  ['dragenter', 'dragover'].forEach(t => document.addEventListener(t, e => { const d = e.target.closest && e.target.closest('#drop'); if (d) { e.preventDefault(); d.classList.add('over'); } }));
  ['dragleave', 'drop'].forEach(t => document.addEventListener(t, e => { const d = e.target.closest && e.target.closest('#drop'); if (d) { e.preventDefault(); d.classList.remove('over'); if (t === 'drop' && !up.busy) addFiles(e.dataTransfer.files); } }));

  /* ---------- bill upload ----------
     The customer browses for their bills (several at once, or a few at a time), then presses Upload. All the files go
     to the backend in one request (POST {apiBaseUrl}/api/bills/upload, see README "Bill upload API"), which reads them
     and sends back the figures. Nothing is read in the browser, and nothing on step 1 is typed in. */
  const MAX_FILES = 12, MAX_MB = 10;
  const BILL_EXT = /\.(pdf|jpe?g|png)$/i, BILL_MIME = /^(application\/pdf|image\/(jpeg|png))$/i;
  // Name+phone are required before the plan can be downloaded or a site visit requested — both
  // share this one gate, so once either succeeds the other skips straight through.
  let leadSubmitted = false, leadShareCode = null, afterLeadAction = null;
  let billFiles = [], fileSeq = 0;   // this visit's files: { id, file, status: 'ready' | 'done' | 'bad', note }
  let up = { busy: false, changed: false, error: '', services: [], warnings: [] };
  let billWho = { name: '', service: '' };   // the name and service number the bills last gave us
  const month = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '';
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // 11 digits from the backend → NN-NNN-NNN-NNN, as printed on TNEB bills; anything else is shown as sent.
  const svcFmt = v => { const d = String(v).replace(/\D/g, ''); return (d.length === 10 || d.length === 11) ? [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8)].join('-') : String(v).trim(); };
  const mb = n => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  const FOLDER_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  const UP_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>';
  const DOC_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>';

  // Service numbers the backend found. More than one means bills from different connections were mixed.
  const billServices = () => up.services;
  const needsUpload = () => billFiles.length > 0 && up.changed;

  function billCard() {
    const n = billFiles.length, ready = needsUpload();
    const upLabel = up.busy ? 'Uploading…' : ready ? `Upload ${plural(n, 'bill', 'bills')}` : n ? 'Uploaded' : 'Upload';
    let h = `<div class="card"><div class="drop" id="drop"><div class="drop-txt"><b>Upload your EB bills</b><span>Browse for your last 6 bills, PDFs or photos. You can pick several at once, or a few at a time. Then press Upload and we read the units, amount and max demand from each bill, and your name and service number too.</span></div>`
      + `<div class="drop-btns"><label class="btn plain file${up.busy ? ' off' : ''}" for="billfiles">${FOLDER_IC}Browse</label><input type="file" id="billfiles" class="vh" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" multiple ${up.busy ? 'disabled' : ''}>`
      + `<button type="button" class="btn go" data-act="upload" ${ready && !up.busy ? '' : 'disabled'}>${UP_IC}${upLabel}</button></div></div>`;
    h += `<div id="pdfstatus" role="status">${up.error ? `<div class="notice warn">${esc(up.error)}</div>` : ''}</div>`;
    if (n) h += `<ul class="pf-list">${billFiles.map(f => `<li class="${f.status === 'bad' ? 'bad' : f.status === 'done' ? 'done' : ''}"><span class="pf-ic">${DOC_IC}</span><span class="pf-txt"><b>${esc(f.file.name)}</b><small>${esc(f.note)}</small></span><button type="button" class="pf-x" data-rmfile="${f.id}" aria-label="Remove ${esc(f.file.name)}" ${up.busy ? 'disabled' : ''}>×</button></li>`).join('')}</ul>`
      + `<p class="fine pf-foot">${plural(n, 'file', 'files')} · ${mb(billFiles.reduce((t, f) => t + f.file.size, 0))}${ready ? ' · press <b>Upload</b> to read them' : ''}</p>`;
    h += `<p class="fine pf-foot">Your bills are sent to Nexpod only to read these figures.</p>`;
    return h + '</div>';
  }

  function addFiles(list) {
    const all = Array.from(list || []), skipped = [];
    for (const f of all) {
      if (!BILL_EXT.test(f.name) && !BILL_MIME.test(f.type)) { skipped.push(`${f.name} isn’t a PDF, JPG or PNG.`); continue; }
      if (f.size > MAX_MB * 1048576) { skipped.push(`${f.name} is over ${MAX_MB} MB.`); continue; }
      if (billFiles.some(x => x.file.name === f.name && x.file.size === f.size)) continue; // already in the list
      if (billFiles.length >= MAX_FILES) { skipped.push(`Up to ${MAX_FILES} files in all, so the rest were left out.`); break; }
      billFiles.push({ id: ++fileSeq, file: f, status: 'ready', note: `Ready to upload · ${mb(f.size)}` });
      up.changed = true;
    }
    up.error = skipped.join(' ');
    showErr(''); render();
  }
  function removeFile(id) {
    billFiles = billFiles.filter(f => f.id !== id);
    if (!billFiles.length) clearBills(); else up.changed = true;
    showErr(''); render();
  }
  function clearBills() {
    billFiles = []; up = { busy: false, changed: false, error: '', services: [], warnings: [] };
    applyBills({ bills: [], conn: {}, name: '', service: '' });
  }

  // The backend's answer → plain figures. Lenient about field names; see README "Bill upload API" for the contract.
  function fromServer(res) {
    res = res || {};
    const c = res.connection || {}, numv = v => (v === null || v === undefined || v === '' || !isFinite(+v) ? null : +v);
    const pick = (o, ...k) => { for (const x of k) if (o[x] !== undefined && o[x] !== null && o[x] !== '') return o[x]; return null; };
    const iso = v => { const m = String(v || '').match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : ''; };
    const ph = String(pick(c, 'phase') || '').toLowerCase();
    const bills = (Array.isArray(res.bills) ? res.bills : []).map(b => ({
      date: iso(pick(b, 'date', 'billDate', 'assessmentDate')),
      units: numv(pick(b, 'units', 'consumption', 'unitsConsumed')),
      amount: numv(pick(b, 'amount', 'billAmount')),
      maxDemandKw: numv(pick(b, 'maxDemandKw', 'maxDemand')),
      serviceNo: pick(b, 'serviceNo', 'serviceNumber')
    })).filter(b => b.units !== null && b.units >= 0 && b.units <= 50000);
    if (bills.length && bills.every(b => b.date)) bills.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    const files = Array.isArray(res.files) ? res.files : [];
    const service = pick(c, 'serviceNo', 'serviceNumber');
    const services = [...new Set([service, ...bills.map(b => b.serviceNo), ...files.map(f => f && pick(f, 'serviceNo', 'serviceNumber'))].filter(Boolean).map(svcFmt))];
    return {
      bills: bills.slice(-6), files, services,
      name: String(pick(c, 'name', 'consumerName') || '').trim().slice(0, 60),
      service: service ? svcFmt(service) : '',
      conn: {
        sanctionedLoadKw: numv(pick(c, 'sanctionedLoadKw', 'sanctionedLoad')),
        phase: /^(3|three|iii)/.test(ph) ? 'three' : /^(1|single|i)\b/.test(ph) ? 'single' : '',
        solarRts: pick(c, 'solarRts') === true || /^y/i.test(String(pick(c, 'solarRts') || ''))
      },
      warnings: (Array.isArray(res.warnings) ? res.warnings : []).map(w => typeof w === 'string' ? w : w && w.message).filter(Boolean)
    };
  }

  // Figures from the backend → the bills, connection, name and service number used for the plan.
  function applyBills(r) {
    s.bills = Array.from({ length: 6 }, (_, i) => { const b = r.bills[i]; return b ? { units: String(+b.units.toFixed(2)), amount: b.amount === null ? '' : String(b.amount), demand: b.maxDemandKw === null ? '' : String(b.maxDemandKw), date: b.date || '' } : { units: '', amount: '', demand: '' }; });
    s.conn = { sanctioned: r.conn.sanctionedLoadKw > 0 && r.conn.sanctionedLoadKw <= 100 ? String(r.conn.sanctionedLoadKw) : '', phase: r.conn.phase || '', rts: !!r.conn.solarRts };
    // The bill's name and service number win. If the bills have none, keep what the customer typed but drop an old bill's.
    s.name = r.name || (s.name === billWho.name ? '' : s.name);
    s.service = r.service || (s.service === billWho.service ? '' : s.service);
    billWho = { name: r.name || '', service: r.service || '' };
  }

  function uploadBills() {
    if (!needsUpload() || up.busy) return;
    if (!API.enabled) { up.error = 'Bill upload isn’t connected yet. For now, choose “I know my bill amount”.'; render(); return; }
    up.busy = true; up.error = ''; render();
    const sent = billFiles.slice();
    API.uploadBills(sent.map(f => f.file)).then(res => {
      const r = fromServer(res);
      // Per-file results, when the backend sends them (matched by file name, else by position)
      sent.forEach((f, i) => {
        const x = r.files.find(y => y && y.name === f.file.name) || r.files[i];
        const err = x && (x.error || x.message);
        if (x && (err || x.ok === false)) { f.status = 'bad'; f.note = String(err || 'We couldn’t read this file.'); return; }
        const n = x && isFinite(x.bills) ? +x.bills : x && Array.isArray(x.bills) ? x.bills.length : null;
        const svc = x && (x.serviceNo || x.serviceNumber);
        f.status = 'done'; f.note = `${n === null ? 'Read' : plural(n, 'bill', 'bills')}${svc ? ` · Service no. ${svcFmt(svc)}` : ''}`;
      });
      applyBills(r);
      up.services = r.services; up.warnings = r.warnings; up.changed = false;
      if (!r.bills.length) up.error = 'We couldn’t find Consumption or Bill Amount in these files. Try a clearer copy, or choose “I know my bill amount”.';
    }).catch(e => {
      up.error = e instanceof TypeError ? 'We couldn’t reach our server. Check your connection and press Upload again.' : `${e.message} Press Upload to try again.`;
    }).finally(() => { up.busy = false; render(); });
  }

  // Read-only summary of what the backend read. To change a figure, the customer removes or replaces a file.
  function readCard() {
    const rows = s.bills.map((b, i) => ({ b, i })).filter(x => x.b.units !== '');
    if (!rows.length) return '';
    const svc = billServices(), none = '<span class="rd-none">Not on the bill</span>';
    const item = (k, v, nw) => `<div${nw ? ' class="rd-svc"' : ''}><dt>${k}</dt><dd>${v ? `<b>${nw ? String(v).split(", ").map(x => `<span class="nw">${esc(x)}</span>`).join(", ") : esc(v)}</b>` : none}</dd></div>`;
    const amt = b => b.amount !== '' ? inr(+b.amount) : `${inr(E.bill(+b.units, C))}*`;
    const missing = [];
    if (rows.every(x => x.b.demand === '')) missing.push('max demand');
    if (!s.conn.sanctioned) missing.push('sanctioned load');
    if (!s.conn.phase) missing.push('phase');
    let h = `<div class="card"><div class="card-head"><h3>What we read from your bills</h3><button type="button" class="linkbtn" data-act="clearbills">Remove all</button></div>`;
    if (needsUpload()) h += '<div class="notice">You’ve changed the files. Press <b>Upload</b> to read them again.</div>';
    h += `<dl class="rd-who">${item('Name', s.name)}${item(svc.length > 1 ? 'Service numbers' : 'Service number', svc.length > 1 ? svc.join(', ') : s.service, true)}${item('Sanctioned load', s.conn.sanctioned && `${s.conn.sanctioned} kW`)}${item('Phase', s.conn.phase && (s.conn.phase === 'three' ? '3 phase' : 'Single phase'))}${item('Solar RTS', s.conn.rts ? 'Yes' : 'No')}</dl>`;
    if (svc.length > 1) h += `<div class="notice warn"><b>These bills are from ${svc.length} different service numbers.</b> Remove the ones that aren’t for this home and upload again, so we size solar for one connection.</div>`;
    up.warnings.forEach(w => { h += `<div class="notice warn">${esc(w)}</div>`; });
    h += `<div class="scroll"><table class="bills"><thead><tr><th>Bill</th><th class="n">Units</th><th class="n">Amount</th><th class="n">Max demand</th></tr></thead><tbody>${rows.map((x, k) => `<tr><td>${x.b.date ? month(x.b.date) : `Bill ${k + 1}`}${rows.length > 1 && k === 0 ? ' <span class="rd-tag">oldest</span>' : rows.length > 1 && k === rows.length - 1 ? ' <span class="rd-tag">latest</span>' : ''}</td><td class="n">${num(+x.b.units)}</td><td class="n">${amt(x.b)}</td><td class="n">${x.b.demand !== '' ? `${(+x.b.demand).toFixed(2)} kW` : '—'}</td></tr>`).join('')}</tbody></table></div>`;
    const notes = [];
    if (rows.some(x => x.b.amount === '')) notes.push('* Not found on the bill, so worked out from the TNEB tariff.');
    if (missing.length) notes.push(`We couldn’t find ${missing.join(', ')} on your bills. That’s fine: we check ${missing.length === 1 ? 'it' : 'them'} at the site visit.`);
    if (rows.length < 6) notes.push(`${plural(rows.length, 'bill', 'bills')} so far. Add the rest of your last 6 for a more accurate size.`);
    notes.push('Check these against your bills. If one looks wrong, remove that file, add a clearer copy and upload again.');
    return h + notes.map(t => `<p class="fine rd-note">${t}</p>`).join('') + '</div>';
  }

  /* ---------- lead dialog ---------- */
  // Share link + WhatsApp-forward, shown once the lead is in: the customer's
  // own copy of the link to send back to us (or for us to send them).
  function shareBlock(shareCode) {
    if (!shareCode) return '';
    const url = location.origin + location.pathname.replace(/[^/]*$/, '') + 'plan.html?code=' + encodeURIComponent(shareCode);
    const wa = SET.whatsappNumber ? `<a href="https://wa.me/${esc(SET.whatsappNumber.replace(/\D/g, ''))}?text=${encodeURIComponent('Here is my Nexpod solar plan: ' + url)}" target="_blank" rel="noopener">Send on WhatsApp</a>` : '';
    return `<p class="fine" style="margin-top:8px">Your saved plan: <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a>${wa ? ' · ' + wa : ''}</p>`;
  }
  function openLead(action) {
    afterLeadAction = action || 'visit';
    $('leadtitle').textContent = afterLeadAction === 'print' ? 'Your name and number, before downloading' : 'Get a site visit';
    const go = $('leadform').querySelector('.go');
    go.textContent = afterLeadAction === 'print' ? 'Continue to download' : 'Request my site visit';
    go.disabled = false;
    $('leadstatus').textContent = ''; $('leaderr').textContent = '';
    if (s.name && !$('lname').value) $('lname').value = s.name;
    if (s.service && !$('lservice').value) $('lservice').value = s.service;
    $('lead').showModal();
  }
  $('closelead').onclick = () => $('lead').close();
  $('lservice').addEventListener('input', e => { const d = e.target.value.replace(/\D/g, '').slice(0, 11); e.target.value = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8, 11)].filter(Boolean).join('-'); });
  $('leadform').onsubmit = e => {
    e.preventDefault();
    const name = $('lname').value.trim(), phone = $('lphone').value.replace(/\D/g, ''), service = $('lservice').value.trim();
    const err = !name ? 'Please enter your name.' : !/^[6-9]\d{9}$/.test(phone) ? 'Enter a 10-digit Indian mobile number.' : service && !/^\d{2}-\d{3}-\d{3}-\d{2,3}$/.test(service) ? 'Service numbers look like 01-234-567-89 or 01-234-567-890.' : !$('lconsent').checked ? 'Please tick the box so we can contact you.' : '';
    $('leaderr').textContent = err; if (err) return;
    const { r } = compute(); let inp = null; try { inp = inputs(); } catch { /* plan already shown */ }
    const status = $('leadstatus');
    if (API.enabled) {
      status.textContent = 'Sending…';
      API.lead({ name, phone, serviceNo: service || undefined, mode: s.mode, inputs: inp, result: r }).then(res => {
        leadSubmitted = true; leadShareCode = res && res.shareCode;
        const doneText = afterLeadAction === 'print' ? 'Thank you. Downloading your plan now.' : 'Thank you. Our team will call you to fix a time for the visit.';
        status.innerHTML = doneText + shareBlock(leadShareCode);
        e.target.querySelector('.go').disabled = true;
        // Don't close the dialog here — it's the only place the share link is shown,
        // and closing it before the customer can read/copy it hides the link entirely.
        if (afterLeadAction === 'print') window.print();
      }).catch(x => { status.textContent = x.message + ' Please try again.'; });
    } else if (SET.whatsappNumber) {
      const text = encodeURIComponent(`Hi Nexpod, I'd like a site visit.\nName: ${name}\nMobile: ${phone}${service ? '\nService no: ' + service : ''}\n\n${summary(r)}`);
      status.innerHTML = `Send your request on WhatsApp: <a href="https://wa.me/${esc(SET.whatsappNumber.replace(/\D/g, ''))}?text=${text}" target="_blank" rel="noopener">open WhatsApp with your plan</a>.`;
    } else {
      status.textContent = 'Preview mode: this request was not sent. Set apiBaseUrl or whatsappNumber in index.html to receive site-visit requests.';
    }
  };

  $('restart').onclick = () => { clearBills(); s = fresh(); billWho = { name: '', service: '' }; render(true); };

  // "Save as PDF" names the file after the page title: make it the customer's plan while printing the report.
  const pageTitle = document.title;
  addEventListener('beforeprint', () => { if (document.body.classList.contains('has-report')) document.title = 'Nexpod Solar Plan' + (s.name.trim() ? ' - ' + s.name.trim() : ''); });
  addEventListener('afterprint', () => { document.title = pageTitle; });
  render();
})();
