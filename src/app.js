/* Nexpod Solar Calculator — UI. All sums come from engine.js; this file only collects inputs and renders. */
(async () => {
  const C = window.NEXPOD_CONFIG, E = window.NexpodEngine, SET = window.NEXPOD_SETTINGS || {};
  const API = window.NexpodApi.create(SET.apiBaseUrl);
  const initialUrl = new URL(location.href);
  const incomingCode = initialUrl.searchParams.get('code');
  initialUrl.searchParams.delete('code');
  const calculatorUrl = initialUrl.href;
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
  const STEPS = [{ id: 0, name: 'Electricity usage' }, { id: 5, name: 'Solar estimate' }]; // EVs & appliances sit on the first page, so no step of their own
  const KEY = 'nexpod-solar-v1';
  const SHARE_CALC_REVISION = 5;
  const GAP = E.amountGap(C), MAXAMT = Math.floor(E.maxBillAmount(C));
  const maxPanels = () => Math.floor(C.systemCapKw / (C.defaultPanelW / 1000) + 1e-9);

  const evSet = () => ({ bike: { on: false, size: 0, model: -1, distance: 0, km: C.distance.bike[0] }, car: { on: false, size: 0, model: -1, distance: 0, km: C.distance.car[0] } });
  const fresh = () => ({
    v: 1, step: 0, furthest: 0, usageShown: false, futureShown: false, mode: 'bills', amount: 4000, units: 500, name: '', service: '', phone: '', priceAlertOptIn: false,
    bills: Array.from({ length: 6 }, () => ({ units: '', amount: '', demand: '' })),
    conn: { sanctioned: '', phase: '', rts: false },
    ev: evSet(),
    evPlan: '', evSince: '',
    ac: [0, 0, 0], induction: 0, geyser: 0, heatType: 0
  });
  // Name, service number and phone are personal data: kept for this browser tab only (sessionStorage, cleared when the
  // tab closes), so a page refresh doesn't lose them. Everything else is remembered on the device between visits.
  const ME = KEY + '-me';
  const loadMe = () => { try { const m = JSON.parse(sessionStorage.getItem(ME)) || {}; return { name: String(m.name || ''), service: String(m.service || ''), phone: String(m.phone || ''), priceAlertOptIn: m.priceAlertOptIn === true }; } catch { return { name: '', service: '', phone: '', priceAlertOptIn: false }; } };
  const load = () => {
    try {
      const x = JSON.parse(localStorage.getItem(KEY));
      if (!x || x.v !== 1) return null;
      if (x.sample) { const f = fresh(); x.bills = f.bills; x.conn = f.conn; } // sample bills were removed: don't bring them back as "read"
      delete x.sample; delete x.pdfNote;
      const state = Object.assign(fresh(), x, loadMe());
      if (state.step === 1) { state.step = 0; state.usageShown = true; }
      if (state.step === 4) state.step = 5;
      if (state.furthest === 4) state.furthest = 5;
      if (state.step === 3) state.step = 2;
      if (state.furthest === 3) state.furthest = 2;
      if (state.step === 2) { state.ev = fresh().ev; state.step = 0; state.usageShown = true; state.futureShown = true; } // EVs & appliances now sit on the first page
      if (!state.evPlan && (state.ev.car.on || state.ev.bike.on)) state.evPlan = 'planning'; // saved before the EV question
      delete state.billCycle;
      state.geyser = state.geyser === true ? 1 : Math.max(0, Math.min(5, +state.geyser || 0)); // was yes/no, now how many
      delete state.appStep; delete state.indType; delete state.acType;
      delete state.phase; delete state.phaseTouched; delete state.district; delete state.roof;
      state.phone = loadMe().phone;
      return state;
    } catch { return null; }
  };
  const save = () => {
    if (sharedPlanData) return;
    try { localStorage.setItem(KEY, JSON.stringify(Object.assign({}, s, { name: '', service: '', phone: '', priceAlertOptIn: false }))); } catch { /* storage unavailable */ }
    try { if (s.name || s.service || s.phone || s.priceAlertOptIn) sessionStorage.setItem(ME, JSON.stringify({ name: s.name, service: s.service, phone: s.phone, priceAlertOptIn: s.priceAlertOptIn })); else sessionStorage.removeItem(ME); } catch { /* storage unavailable */ }
  };
  let s = load() || Object.assign(fresh(), loadMe());
  let sharedPlanData = null;
  let sharedReadOnly = false;

  /* ---------- engine bridge ---------- */
  const numOrNull = v => (v === '' || v === null || v === undefined || !isFinite(+v) ? null : +v);
  function usage() {
    if (s.mode === 'amount') {
      if (s.amount === 0) throw Object.assign(new Error('A ₹0 bill can mean anything up to 200 units, so it can’t size a system. Choose “I have my bills” and enter your units.'), { code: 'AMOUNT_ZERO' });
      return E.usageFromAmount(s.amount, C);
    }
    if (s.mode === 'units') return E.usageFromUnits(s.units, C);
    const bills = s.bills.filter(b => b.units !== '').map(b => ({ units: +b.units, amount: numOrNull(b.amount), maxDemandKw: numOrNull(b.demand), date: b.date || null, periodFrom: b.periodFrom || null, periodTo: b.periodTo || null }));
    return E.usageFromBills(bills, { sanctionedLoadKw: numOrNull(s.conn.sanctioned), phase: s.conn.phase || null, solarRts: s.conn.rts }, C);
  }
  /* EV question: bought in the last 12 months / planning in the next 12 / no plans */
  const hasEv = () => s.evPlan === 'bought' || s.evPlan === 'planning';
  // Picker keys are 'car' / 'bike'
  const evT = k => k;
  const evOf = k => s.ev[k];
  const monthIdx = d => d.getFullYear() * 12 + d.getMonth();
  // The last 12 months, newest first, as { v: 'YYYY-MM', label: 'Dec 2026' }
  const evMonths = () => Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return { v: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) }; });
  // Whole months of home charging already inside the last year's bills (0 if it started this month)
  const evMonthsInBills = () => { const m = /^(\d{4})-(\d{2})$/.exec(s.evSince || ''); return m ? Math.max(0, Math.min(12, monthIdx(new Date()) - (+m[1] * 12 + +m[2] - 1))) : 0; };
  const manualBillMonths = () => {
    const now = new Date();
    let month = now.getMonth();
    if ((month + 1) % 2 === 0) month--; // Jan, Mar, May, Jul, Sep, Nov cycle
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), month - (5 - i) * 2, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
  };
  function inputs() {
    if (sharedPlanData) return sharedPlanData.inputs;
    const currentUsage = usage();
    if (s.mode !== 'bills') currentUsage.billMonths = manualBillMonths();
    return {
      usage: currentUsage,
      evs: hasEv() ? [
        ...['bike', 'car'].filter(t => s.ev[t].on).map(t => ({ key: t, type: t, bucket: s.ev[t].size, km: s.ev[t].km, inBillsMonths: s.evPlan === 'bought' ? evMonthsInBills() : 0, chargingSince: s.evPlan === 'bought' ? s.evSince : null }))
      ] : [],
      appliances: { ac: s.ac, induction: s.induction, geyser: s.geyser },
      phase: s.mode === 'bills' && s.conn.phase ? s.conn.phase : 'single', panelW: C.defaultPanelW, district: C.defaultDistrict,
      roof: null
    };
  }
  function compute() { try { return { r: sharedPlanData ? sharedPlanData.result : E.plan(inputs(), C) }; } catch (e) { return { err: e }; } }

  /* ---------- validation per step ---------- */
  function validate(step) {
    if (step === 0) {
      if (s.mode === 'amount' || s.mode === 'units') {
        if (!s.name.trim()) {
          const name = $('cname'), error = $('cname-error');
          if (name) { name.setAttribute('aria-invalid', 'true'); name.focus(); }
          if (error) error.hidden = false;
          throw new Error('Enter your name to see your usage.');
        }
        if (!/^[6-9]\d{9}$/.test(s.phone)) throw new Error('Enter a valid 10-digit Indian mobile number.');
        if (s.mode === 'amount') { if (!isFinite(s.amount) || s.amount === null) throw new Error('Enter your usual 2-month bill in rupees.'); }
        else if (!(s.units >= 0 && s.units <= 50000)) throw new Error('Enter your units per bill, between 0 and 50,000.');
        usage();
      } else {
        if (lookup.busy) throw new Error('Your bills are still being read. Wait a moment.');
        const filled = s.bills.filter(b => b.units !== '');
        if (!filled.length) throw new Error('Find your bills, or choose “I know my bill amount”.');
        if (s.priceAlertOptIn && !/^[6-9]\d{9}$/.test(s.phone || lookup.mobile)) throw new Error('Enter your mobile number so we can notify you if your solar plan gets cheaper.');
        const svc = billServices();
        if (svc.length > 1) throw new Error('We received bills for more than one connection. Please try again.');
        for (const b of filled) {
          if (!(+b.units >= 0 && +b.units <= 50000)) throw new Error('Units per bill must be between 0 and 50,000.');
          if (b.amount !== '' && !(+b.amount >= 0)) throw new Error('Bill amounts can’t be negative.');
          if (b.demand !== '' && !(+b.demand >= 0 && +b.demand <= 100)) throw new Error('Max demand must be between 0 and 100 kW.');
        }
      }
    }
    if (step === 2) {
      if (!s.evPlan) throw new Error('Tell us if you have an electric vehicle, or plan to get one.');
      if (s.evPlan === 'bought' && !evMonths().some(m => m.v === s.evSince)) throw new Error('Choose the month you started charging your EV at home.');
      if (hasEv() && !s.ev.car.on && !s.ev.bike.on) throw new Error('Choose your car or scooter, or pick “No EV plans yet”.');
    }
    if (step === 2 && hasEv()) for (const k of ['bike', 'car']) if (evOf(k).on && !(evOf(k).km >= C.ev.minKm && evOf(k).km <= C.ev.maxKm)) throw new Error(`Daily driving must be between ${C.ev.minKm} and ${C.ev.maxKm} km.`);
  }

  /* ---------- pieces ---------- */
  const head = (title, lede) => `<h1>${title}</h1><p class="lede">${lede}</p>`;
  const priceAlertChoice = () => `<label class="check price-alert-choice"><input type="checkbox" id="pricealert" ${s.priceAlertOptIn ? 'checked' : ''}> <span>I agree to receive a message from Nexpod if the estimated price of a plan like mine drops or a new subsidy lowers my cost.</span></label>`;
  const pressed = (a, b) => `aria-pressed="${a === b}"`;
  function controls() {
    const st = s.step;
    // One button in every mode: usage, EVs and appliances are all on the page
    const next = 'Build my solar plan';
    return `<p class="err" id="err" role="alert"></p><div class="actions">${st ? '<button type="button" class="btn plain" data-act="back">Back</button>' : ''}<button type="button" class="btn go" data-act="next">${next}</button></div>`;
  }
  const effectLine = r => r ? `Your yearly bill before solar: <b class="nowrap">${inr(inputs().usage.costYear)}</b> today → <b class="nowrap">${inr(r.money.baselineYear)}</b> with these.` : '';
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
    let h = head('Get your free energy in 3 min', 'Your electricity bill shows how much power you use. We turn it into a solar system, its price after subsidy, and what you’ll save.');
    h += `<div class="seg"><button type="button" class="choice" data-mode="bills" ${pressed(s.mode, 'bills')}><b>Find my bills</b><small>Use your service number and registered mobile</small></button><button type="button" class="choice" data-mode="amount" ${pressed(s.mode, 'amount')}><b>I know my bill amount</b><small>Quick estimate from what you usually pay</small></button><button type="button" class="choice" data-mode="units" ${pressed(s.mode, 'units')}><b>I know my units</b><small>Quick estimate from the units on your bill</small></button></div>`;
    if (s.mode === 'amount' || s.mode === 'units') {
      h += `<div class="card"><h3>Your details</h3><p class="fine">Add your name and mobile number so we can keep your estimate with your contact details when you choose to save it or request a visit. These details stay in this browser tab until then.</p><div class="two"><label class="f" for="cname">Your name<input type="text" id="cname" maxlength="60" autocomplete="name" placeholder="e.g. D. Saravanakumar" value="${esc(s.name)}" aria-describedby="cname-error" required><small class="field-error" id="cname-error" hidden>Enter your name to continue.</small></label><label class="f" for="contactphone">Mobile number<input type="tel" id="contactphone" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="10-digit mobile number" value="${esc(s.phone)}" required></label></div>${priceAlertChoice()}</div>`;
      if (s.mode === 'amount') {
        const ai = amountInfo();
        h += `<div class="card"><h3>What do you usually pay every 2 months?</h3><label class="f" for="amount">Your 2-month electricity bill</label><div class="money-in"><span>₹</span><input type="number" id="amount" min="0" max="${MAXAMT}" step="1" inputmode="numeric" value="${isFinite(s.amount) && s.amount !== null ? s.amount : ''}" aria-describedby="amountinfo"></div><input type="range" id="amountr" min="500" max="30000" step="100" value="${Math.min(30000, Math.max(500, s.amount || 500))}" aria-label="Bill amount slider"><div class="row fine"><span>₹500</span><span>₹30,000</span></div><p id="amountinfo" class="${ai.ok ? '' : 'err'}" style="margin-top:10px">${ai.html}</p><p class="fine">Converted with the TNEB domestic (LA1A) tariff in force from 10 May 2026. Bills between ${inr(GAP.from)} and ${inr(GAP.to)} can’t occur on this tariff.</p><p class="fine" style="margin:10px 0 0">Have your bills? <button type="button" class="linkbtn inline" data-mode="bills">Find them automatically</button> for a more accurate plan.</p></div>`;
      } else {
        const ui = unitsInfo();
        h += `<div class="card"><h3>How many units does your bill show?</h3><label class="f" for="units">Units every 2 months</label><div class="money-in"><span>#</span><input type="number" id="units" min="0" max="50000" step="1" inputmode="numeric" value="${isFinite(s.units) && s.units !== null ? s.units : ''}" aria-describedby="unitsinfo"></div><input type="range" id="unitsr" min="0" max="2000" step="10" value="${Math.min(2000, Math.max(0, s.units || 0))}" aria-label="Units slider"><div class="row fine"><span>0</span><span>2,000</span></div><p id="unitsinfo" class="${ui.ok ? '' : 'err'}" style="margin-top:10px">${ui.html}</p><p class="fine">"Consumption" or "Units Consumed" on your bill, for the 2-month period.</p><p class="fine" style="margin:10px 0 0">Have your bills? <button type="button" class="linkbtn inline" data-mode="bills">Find them automatically</button> for a more accurate plan.</p></div>`;
      }
    } else {
      h += fetchCard() + readCard();
    }
    const { r } = compute();
    // No usage summary section any more: only the bill notes (e.g. fewer than 6 bills), then EVs & appliances
    if (r) h += usage().warnings.map(w => `<div class="notice warn">${warnText(w)}</div>`).join('');
    h += futureSection(r);
    return h + controls();
  }

  // Small icons
  const UI = {
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>'
  };

  /* ---------- silhouette picker: size → model name → usage ----------
     The drawings represent sizes and appliance types; model names are text choices.
     Picks never show solar sizes: the sums stay in engine.js. */
  const shadow = '<ellipse cx="80" cy="74" rx="62" ry="3.5" class="sh"/>';
  const evRoad = '<path class="ev-road" d="M14 72h132"/>';
  const evWheel = (x, r = 9) => `<circle class="ev-tire" cx="${x}" cy="58" r="${r}"/><circle class="ev-rim" cx="${x}" cy="58" r="${(r * 0.46).toFixed(1)}"/>`;
  const DRAW = {
    car: [
      evRoad + '<path class="ev-shell" d="M25 55V44c0-4 2-7 6-9l13-4 14-13c4-4 8-6 15-6h21c8 0 12 3 16 10l13 16 8 3c4 2 6 5 6 9v5H25Z"/><path class="ev-glass" d="m52 31 13-12c2-2 5-3 8-3h10v17H52Zm35-15h7c4 0 6 1 9 5l10 13H87Z"/><path class="ev-detail" d="M84 35v18m-5-12h5m-51 5h9m86-1h4M27 55h17m73 0h18"/>' + evWheel(51) + evWheel(112),
      evRoad + '<path class="ev-shell" d="M8 55V47c0-4 3-7 8-8l29-3 16-12c4-3 9-5 16-5h27c8 0 12 2 17 7l13 11 11 3c5 2 8 5 8 10v5H8Z"/><path class="ev-glass" d="m52 35 15-10c3-2 6-3 11-3h8v14H52Zm38-13h14c5 0 8 2 12 5l10 10H90Z"/><path class="ev-detail" d="M87 38v16m-5-11h5M17 48h12m111-2h8M10 55h23m91 0h26"/>' + evWheel(42, 10) + evWheel(123, 10),
      evRoad + '<path class="ev-shell" d="M8 55V43c0-5 4-8 9-9l24-2 16-17c3-4 8-6 15-6h39c8 0 12 3 18 9l15 16c5 2 9 6 9 11v10H8Z"/><path class="ev-glass" d="m49 31 14-15c2-2 5-3 9-3h15v19H49Zm42-18h20c4 0 7 1 10 5l13 14H91Z"/><path class="ev-detail" d="M88 34v20m-5-14h5M16 45h12m115-2h6M10 55h21m99 0h20"/>' + evWheel(39, 10) + evWheel(125, 10)
    ],
    bike: [
      evRoad + '<path class="ev-shell" d="M26 54h18l8-18c3-6 8-10 15-10h25c7 0 11 4 12 11l2 17h19l-4 5H26Z"/><path class="ev-seat" d="M53 23h34c5 0 8 2 9 5H50c0-3 1-5 3-5Z"/><path class="ev-detail" d="m108 19 14 36m-18-34h20M62 37h21m-27 9h18"/>' + evWheel(42, 9) + evWheel(120, 9),
      evRoad + '<path class="ev-shell" d="M22 54h17l10-21c4-8 10-12 19-12h26c8 0 13 6 14 14l2 19h16l-4 5H22Z"/><path class="ev-seat" d="M50 19h39c6 0 9 3 10 6H47c0-3 1-5 3-6Z"/><path class="ev-detail" d="m109 15 15 40m-18-39h22M61 33h29m-38 13h26"/>' + evWheel(39, 10) + evWheel(122, 10),
      evRoad + '<path class="ev-shell" d="m48 44 16-13h33l18 14-11 10H55Z"/><path class="ev-seat" d="M53 25h32c5 0 8 2 10 6H50Z"/><path class="ev-detail" d="m65 40-24 17h39l22-17 23 17m-15-31 14-11m-10 7h17M74 42h21"/>' + evWheel(36, 10) + evWheel(128, 10)
    ],
    ac: '<path class="ap-shadow" d="M32 65h96v3H32z"/><path class="ap-shell" d="M28 16h104a9 9 0 0 1 9 9v25a8 8 0 0 1-8 8H27a8 8 0 0 1-8-8V25a9 9 0 0 1 9-9Z"/><path class="ap-face" d="M29 22h102a4 4 0 0 1 4 4v18H25V26a4 4 0 0 1 4-4Z"/><path class="ap-line" d="M30 30h92M30 45h100"/><path class="ap-deep" d="M32 49h96l-7 7H39z"/><path class="ap-line" d="M42 53h76"/><circle class="ap-led" cx="126" cy="30" r="2.4"/><path class="ap-air" d="M53 63c-3 3 3 5 0 8m27-8c-3 3 3 5 0 8m27-8c-3 3 3 5 0 8"/>',
    ind: '<path class="ap-shadow" d="M23 68h114v3H23z"/><path class="ap-deep" d="M31 16h98a7 7 0 0 1 7 6l10 35a7 7 0 0 1-7 9H21a7 7 0 0 1-7-9l10-35a7 7 0 0 1 7-6Z"/><path class="ap-shell" d="M31 22h98l8 33H23z"/><path class="ap-line" d="M29 54h102"/><ellipse class="ap-ring" cx="54" cy="39" rx="13" ry="8"/><ellipse class="ap-ring inner" cx="54" cy="39" rx="7.5" ry="4.5"/><ellipse class="ap-ring" cx="104" cy="39" rx="13" ry="8"/><ellipse class="ap-ring inner" cx="104" cy="39" rx="7.5" ry="4.5"/><circle class="ap-led" cx="74" cy="60" r="1.5"/><circle class="ap-led" cx="83" cy="60" r="1.5"/><path class="ap-line" d="M96 60h17"/>',
    heat: '<path class="ap-shadow" d="M54 73h52v3H54z"/><path class="ap-shell" d="M55 8a11 11 0 0 1 11-7h28a11 11 0 0 1 11 7v54a13 13 0 0 1-13 13H68a13 13 0 0 1-13-13Z"/><path class="ap-face" d="M61 10h38v41H61z"/><path class="ap-line" d="M64 13h32M62 56h36"/><path class="ap-deep" d="M68 57h24v8H68z"/><circle class="ap-led" cx="80" cy="61" r="2.2"/><path class="ap-line" d="M67 18v26"/><path class="ap-pipe" d="M69 74v5m22-5v5"/>'
  };
  const drawing = (d, scale = 1) => `<span class="pk-draw" style="--shape-scale:${scale}"><svg viewBox="0 0 160 80" aria-hidden="true">${d}</svg></span>`;
  // The reference sprite is ordered long-range, mid-size, compact from left to right.
  const carSprite = size => `<span class="ev-car-sprite${size === 0 ? ' ev-car-compact' : ''}" style="--sprite-x:${[-255, -138, -10][size]}px" aria-hidden="true"></span>`;
  // The scooter reference is ordered long-range, family, entry from left to right.
  const bikeSprite = size => `<span class="ev-bike-sprite${size === 0 ? ' ev-bike-entry' : size === 1 ? ' ev-bike-family' : ' ev-bike-long'}" style="--sprite-x:${[-182, -91, 11][size]}px;--sprite-y:${[-13, -8, -2][size]}px" aria-hidden="true"></span>`;
  const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
  const tons = o => o.label.replace('ton', 'Ton');

  // Which size's model names are open, and whether a confirmed pick is being changed. Per picker, not saved.
  const ui = {};
  const uiOf = k => ui[k] || (ui[k] = { cat: null, edit: false });
  let anim = null; // what to animate after the next render

  const catCard = (key, i, c) => `<button type="button" class="pk-cat" data-pk="${key}" data-cat="${i}" aria-pressed="${c.on}" aria-expanded="${uiOf(key).cat === i}"><span class="pk-ph">${evT(key) === 'car' ? carSprite(i) : evT(key) === 'bike' ? bikeSprite(i) : drawing(c.draw, c.scale || 1)}</span><span class="pk-txt"><b>${esc(c.title)}</b><small>${esc(c.sub)}</small>${c.cap ? `<span class="pk-cap">${esc(c.cap)}</span>` : ''}</span>${c.badge ? `<span class="pk-badge">${c.badge}</span>` : ''}</button>`;
  const clearButton = (key, label, ci = null) => `<button type="button" class="pk-x" data-pk-clear="${key}"${ci === null ? '' : ` data-cat="${ci}"`} aria-label="Remove ${esc(label)}" title="Remove ${esc(label)}">×</button>`;
  const sizeChoice = (key, i, c) => `<div class="pk-choice${c.on ? ' selected' : ''}">${catCard(key, i, c)}${c.on ? clearButton(key, c.title, i) : ''}</div>`;
  // side: extra content in a right-hand column of the same card (the km a day for EVs)
  const chosen = (key, m, d, kicker, body, side) => `<div class="pk-chosen${side ? ' has-side' : ''}" id="ch-${key}">${clearButton(key, m.name)}<span class="pk-ph">${evT(key) === 'car' ? carSprite(evOf(key).size) : evT(key) === 'bike' ? bikeSprite(evOf(key).size) : drawing(d)}</span><div class="pk-chosen-body"><p class="pk-kicker">${UI.check}<span>${esc(kicker)}</span></p><h4>${esc(m.name)}</h4>${body || ''}<div class="pk-acts"><button type="button" class="btn plain" data-pk-change="${key}">Change</button></div></div>${side ? `<div class="pk-side">${side}</div>` : ''}</div>`;
  const keepBtn = (key, name) => uiOf(key).edit ? `<p class="pk-keep"><button type="button" class="linkbtn" data-pk-keep="${key}">Keep ${esc(name)}</button></p>` : '';


  /* Step 2: vehicles */
  // No model list any more: the chosen EV is named by its size ("Compact car")
  const evModel = t => ({ name: C.ev[evT(t)][evOf(t).size].label });
  const batteryText = b => b && b.battery ? `${b.battery} battery` : '';
  function kmBlock(t) {
    const e = evOf(t), T = evT(t), max = T === 'car' ? 200 : 120;
    return `<div class="pk-usage"><label class="f" for="km-${t}">How many kilometres do you travel per day?</label><div class="km-row"><span class="km-in"><input type="number" id="km-${t}" data-km="${t}" min="${C.ev.minKm}" max="${C.ev.maxKm}" step="1" inputmode="numeric" value="${isFinite(e.km) ? e.km : ''}" placeholder="e.g. ${C.distance[T][0]}"><span>km</span></span>`
      + `<input type="range" class="km-r" id="kmr-${t}" data-kmr="${t}" min="1" max="${max}" step="1" value="${Math.min(max, Math.max(1, e.km || 1))}" aria-label="Kilometres per day"></div>`
      + `<div class="chips" id="chips-${t}">${C.distance.labels.map((l, i) => `<button type="button" class="chip" data-kmset="${t}" data-v="${C.distance[T][i]}" aria-pressed="${e.km === C.distance[T][i]}">${esc(cap(l.toLowerCase()))} · ${C.distance[T][i]} km</button>`).join('')}</div></div>`;
  }
  function vehicleBlock(t) {
    const T = evT(t), e = evOf(t), list = C.ev[T], u = uiOf(t), d = i => DRAW[T][i] || DRAW[T][0];
    let h = `<div class="app-part ev-card${T === 'bike' ? ' ev-bike-card' : ''}"><div class="card-head"><h3>${T === 'car' ? 'Electric car' : 'Electric scooter or bike'}</h3><span class="fine">${e.on ? 'Added to your plan' : 'Optional'}</span></div>`;
    const b0 = list[e.size] || list[0];
    if (e.on && !u.edit) return h + chosen(t, evModel(t), d(e.size), batteryText(b0), b0.models ? `<p class="fine pk-eg">${esc(b0.models)}</p>` : '', kmBlock(t)) + '</div>'; // km a day sits on the right of the same card
    h += `<p class="pk-q">${u.edit ? 'Pick a size' : T === 'car' ? 'Which size of car?' : 'Which kind of scooter or bike?'}</p>`;
    // One tap on a size picks it: the card itself names example models and the battery range
    h += `<div class="pk-cats ev-cats">${list.map((b, i) => sizeChoice(t, i, { title: b.short, sub: b.models || b.blurb, cap: batteryText(b), draw: d(i), on: e.on && e.size === i })).join('')}</div>`;
    return h + (e.on ? keepBtn(t, evModel(t).name) : '') + '</div>';
  }
  function evPlanBlock() {
    const opt = (v, title, body) => `<button type="button" class="choice" data-evplan="${v}" ${pressed(s.evPlan, v)}><b>${title}</b><small>${body}</small></button>`;
    let h = '<div class="seg ev-plan" role="group" aria-labelledby="future-ev">'
      + opt('bought', 'Bought one in the last 12 months', s.mode === 'bills' ? 'We’ll find its charging in your bills, so it’s counted once and your plant isn’t oversized.' : 'We’ll account for charging in your usual bill so it’s counted once.')
      + opt('planning', 'Planning to buy in the next 12 months', 'We’ll size your plant to charge it from the sun from day one.')
      + opt('none', 'No EV plans yet', 'We’ll size for your home today and leave room to add panels later.') + '</div>';
    if (s.evPlan === 'bought') {
      const n = evMonthsInBills();
      h += `<div class="card ev-since"><div class="ev-since-q"><label class="f" for="evsince">Which month did you start charging it at home?</label>`
        + `<p class="fine" id="evsince-note">${s.evSince ? evSinceNote(n) : 'We estimate how much charging falls in each bill period from the month you choose.'}</p></div>`
        + `<select id="evsince"><option value=""${s.evSince ? '' : ' selected'} disabled>Choose a month</option>${evMonths().map(m => `<option value="${m.v}"${m.v === s.evSince ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>`;
    }
    return h;
  }
  const evSinceNote = () => s.mode === 'bills'
    ? 'We estimate the start at mid-month and split that bill by its dates.'
    : 'For this quick estimate, we count charging from the next bill after that month.';
  function futureSection(r) {
    let h = '<section id="future" class="future-section" aria-labelledby="future-title"><h2 id="future-title">Plan for what’s next</h2><p class="lede">Thinking about an EV or new appliances? Add them below so your solar estimate covers what’s coming.</p>';
    h += '<section class="future-group" aria-labelledby="future-ev"><h2 id="future-ev">Do you have an electric vehicle, or plan to get one?</h2>';
    h += evPlanBlock();
    if (hasEv()) h += '<h3 class="ev-q">Car or scooter, and about how many km a day?</h3><div class="card pk-card ev-group">' + vehicleBlock('car') + vehicleBlock('bike') + '</div>'; // one card, car then scooter
    if (hasEv() && r && r.usage.evUnitsYear > 0) {
      const billedEv = (r.usage.evBillUnits || []).reduce((sum, units) => sum + units, 0);
      h += `<div class="ev-usage-summary"><div><small>Home use${s.mode === 'bills' ? ' from your bills' : ''}</small><strong>${num(r.usage.nowUnitsYear)} <span>units/year</span></strong></div><div><small>EV charging for a full year</small><strong>${num(r.usage.evUnitsYear)} <span>units/year</span></strong></div>${s.evPlan === 'bought' && billedEv > 0 ? `<p>${s.mode === 'bills' ? `${num(billedEv)} EV units are already in your bills.` : `We estimate ${num(billedEv)} EV units in the bills after charging began.`} We count them with the EV, so they are not added to home use twice.</p>` : ''}</div>`;
      if (r.flags.some(f => f.code === 'EV_IN_BILLS_CHECK')) h += '<p class="ev-usage-warning" role="alert"><b>Please check your EV details.</b> Its estimated home charging is high compared with your bills. Confirm your daily distance and whether you charge it at home before requesting a quote.</p>';
    }
    h += '</section>';
    h += '<section class="future-group" aria-labelledby="future-appliances"><h2 id="future-appliances">Adding new appliances?</h2><p class="fine">Pick any AC, induction stove, or geyser you plan to add. Your current appliances are already covered by your bill.</p><p class="fine future-help">Planning another appliance? Tell us during your free site visit, and we’ll size your final system for it.</p>';
    h += '<div class="card pk-card app-card">' + acBlock() + indBlock() + heatBlock() + '</div></section>';
    h += `<p class="fine" id="effect">${r ? effectLine(r) : ''}</p>`;
    return h + '</section>';
  }

  /* Appliances in the same scroll as EVs */
  const pickOf = (list, i) => list[i] || list[0];
  function acBlock() {
    const a = C.appliances, rows = a.ac.map((o, i) => ({ o, i })).filter(x => s.ac[x.i] > 0);
    let h = `<div class="app-part ac-card"><div class="card-head"><h3>Air conditioners</h3><span class="fine">Only new ones you’ll add</span></div>`;
    h += `<p class="pk-q">What size of AC? Pick by the room it cools.</p>`;
    h += `<div class="pk-cats">${a.ac.map((o, i) => sizeChoice('ac', i, { title: tons(o), sub: o.room, cap: s.ac[i] > 0 ? `${s.ac[i]} added` : '', draw: DRAW.ac, scale: [0.78, 0.92, 1.06][i], on: s.ac[i] > 0 })).join('')}</div>`;
    // the ACs chosen so far, below the sizes: count with −/+, × removes that size
    if (rows.length) h += `<div class="pk-list ac-list">${rows.map(({ o, i }) => `<div class="pk-row" id="row-ac-${i}"><span class="pk-ph">${drawing(DRAW.ac, [0.78, 0.92, 1.06][i])}</span><div class="pk-row-txt"><p class="pk-kicker">${UI.check}<span>${tons(o)}</span></p><b>${tons(o)} AC</b><small>${esc(o.room)}</small></div><div class="pk-row-n"><span class="fine">How many?</span><div class="stepper"><button type="button" data-ac="${i}" data-d="-1" aria-label="One fewer ${o.label} AC">−</button><output aria-live="polite">${s.ac[i]}</output><button type="button" data-ac="${i}" data-d="1" aria-label="One more ${o.label} AC">+</button></div></div>${clearButton('ac', `${tons(o)} AC`, i)}</div>`).join('')}</div>`;
    h += `<p class="fine" style="margin:14px 0 0">We plan for a 4-star AC used about 8 hours a day, 8 months a year.</p>`;
    return h + '</div>';
  }
  const yesNo = (key, on, labelId) => `<div class="chips yes-no" role="group" aria-labelledby="${labelId}"><button type="button" class="chip" data-yn="${key}" data-v="1" aria-pressed="${on}">Yes</button><button type="button" class="chip" data-yn="${key}" data-v="0" aria-pressed="${!on}">No</button></div>`;
  function indBlock() {
    const a = C.appliances;
    let h = `<div class="app-part ind-card"><div class="card-head"><h3>Induction stove</h3><span class="fine">Cooking with electricity instead of gas</span></div>`;
    h += `<div class="ind-pick"><div class="pk-appliance-shape" aria-hidden="true">${drawing(DRAW.ind)}</div><div class="ind-pick-body"><p class="pk-q" id="ind-q">Adding an induction stove?</p>${yesNo('ind', s.induction > 0, 'ind-q')}`;
    // Yes opens how much of the cooking moves over ("Some dishes" until they choose)
    if (s.induction) h += `<p class="pk-q pk-q2" id="ind-much">How much of your cooking moves to induction?</p><div class="chips" role="group" aria-labelledby="ind-much">${a.induction.map((o, i) => i ? `<button type="button" class="chip" data-ind="${i}" aria-pressed="${s.induction === i}">${esc(o.label)}</button>` : '').join('')}</div>`;
    h += '</div></div>';
    if (s.induction) {
      const cyl = a.induction[s.induction].kwh / a.kwhPerLpgCylinder;
      h += `<p class="fine ind-savings">Saves about ${cyl.toFixed(1)} LPG cylinders a year, roughly ${inr(cyl * a.lpgCylinderPrice)}. That’s on top of your electricity savings.</p>`;
    }
    return h + '</div>';
  }
  function heatBlock() {
    // Yes / no, then how many (the engine sizes every geyser the same)
    let h = `<div class="app-part heat-card"><div class="card-head"><h3>Water heater</h3><span class="fine">An electric geyser for the bathroom</span></div>`;
    h += `<div class="ind-pick"><div class="pk-appliance-shape" aria-hidden="true">${drawing(DRAW.heat)}</div><div class="ind-pick-body"><p class="pk-q" id="geyser-q">Adding an electric geyser?</p>${yesNo('geyser', s.geyser > 0, 'geyser-q')}`;
    if (s.geyser) h += `<div class="pk-count"><span class="pk-q" id="geyser-n">How many geysers?</span><div class="stepper" role="group" aria-labelledby="geyser-n"><button type="button" data-geyser-n="-1" aria-label="One fewer geyser">−</button><output aria-live="polite">${s.geyser}</output><button type="button" data-geyser-n="1" aria-label="One more geyser">+</button></div></div>`;
    h += '</div></div>';
    if (s.geyser) h += '<p class="fine ind-savings">We plan for hot water most days, about 8 months of the year, for each geyser.</p>';
    return h + '</div>';
  }
  /* Animate the names and silhouettes after a pick */
  const calm = () => !window.gsap || matchMedia('(prefers-reduced-motion: reduce)').matches;
  function animate() {
    const a = anim; anim = null;
    if (!a || calm()) return;
    const g = window.gsap, all = sel => document.querySelectorAll('#screen ' + sel), ease = 'power3.out';
    if (a.kind === 'screen') g.from(all('.pk-cats > *, .pk-chosen, .pk-row'), { y: 22, opacity: 0, duration: .55, stagger: .05, ease, clearProps: 'transform,opacity' });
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
    if (evT(key) === 'car' || evT(key) === 'bike') {
      const e = evOf(key); e.on = true; e.size = ci; e.model = mi;
      if (!(e.km >= C.ev.minKm && e.km <= C.ev.maxKm)) e.km = C.distance[evT(key)][0];
      anim = { kind: 'chosen', key };
    } else if (key === 'heat') { s.heatType = mi; s.geyser = s.geyser || 1; anim = { kind: 'chosen', key }; }
    Object.assign(uiOf(key), { cat: null, edit: false });
    render();
  }
  const syncKm = t => {
    const e = evOf(t), r = $('kmr-' + t), n = $('km-' + t);
    if (r && isFinite(e.km)) r.value = Math.min(+r.max, Math.max(1, e.km));
    if (n && document.activeElement !== n) n.value = isFinite(e.km) ? e.km : '';
    document.querySelectorAll(`#chips-${t} .chip`).forEach(c => c.setAttribute('aria-pressed', String(+c.dataset.v === e.km)));
  };

  function screen5(r) {
    let h = head('Your solar plan', 'Based on the usage and additions you shared. We’ll confirm the system and price after a site visit. Download it as a PDF from the button below.');
    if (r.flags.some(f => f.code === 'EV_IN_BILLS_CHECK')) h += '<p class="ev-usage-warning" role="alert"><b>EV estimate needs checking.</b> The charging estimated from your distance is high compared with your bills. Please confirm your distance and home charging before requesting a quote.</p>';
    // The same sheet as the printed report (report(), .p1-* CSS), scaled to the column by fitSheet()
    h += `<div class="plan-sheet" id="sheet">${report(r)}</div>`;
    const phone = SET.contactPhone ? `<p>Or call <b class="nowrap">${esc(SET.contactPhone)}</b></p>` : '';
    if (!sharedReadOnly && !s.name.trim()) h += `<div class="card on"><h3>Whose plan is this? <span class="opt-l">(optional)</span></h3><p class="fine">Add a name and it’s printed on your savings report.</p><label class="f" for="cname">Your name<input type="text" id="cname" maxlength="60" autocomplete="name" placeholder="e.g. D. Saravanakumar"></label></div>`;
    h += `<div class="cta"><div><h2>Ready to see it on your roof?</h2><p>Book a free site visit. We confirm the system and price, then handle the paperwork.</p>${phone}</div><button type="button" class="btn go" data-act="visit">Contact us to get a free site visit</button></div>`;
    // Back, then Download and Share right beside it. A shared (read-only) plan has nothing to go back to.
    h += `<div class="actions" style="margin-top:0">${sharedReadOnly ? '' : '<button type="button" class="btn plain" data-act="back" aria-label="Back to your usage, EVs and appliances">← Back</button>'}<button type="button" class="btn go near" data-act="pdf">Download Plan</button><button type="button" class="btn plain near" data-act="share">${UI.share}<span>Share Plan</span></button></div>`
      + `<p class="fine share-status" id="sharestatus" role="status">${API.enabled ? `Share the link to this final plan. Warning: it expires in ${SHARE_DAYS} days.` : ''}</p>`;
    h += `<details><summary>How we worked this out</summary><ul>
      <li>Usage: ${s.mode === 'bills' ? 'the units on your bills, scaled to a year' : s.mode === 'units' ? 'the units you entered, scaled to a year' : 'your bill amount turned into units with the TNEB LA1A tariff (net of subsidy, from 10 May 2026)'}, plus the EV and appliances you added.</li>
      <li>Size: yearly units with a ${num(C.pricing.sizingLoadBufferPct * 100)}% sizing margin, rounded to whole ${C.defaultPanelW} W panels.</li>
      <li>Savings: ${num(C.sizingYield)} units per kW a year. We price each bill separately, include solar credit carried between bills, and add the network charge.</li>
      <li>Price and subsidy: your plan uses the current reference prices and eligible DCR subsidy. We confirm the final amount after a site visit.</li>
      <li>Simple payback divides your net cost by today's annual saving. The money-back estimate includes the reference EB rate increase.</li>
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
      case 'THREE_PHASE_NEEDED': return s.mode === 'bills' && s.conn.phase === 'single'
        ? ['warn', 'You’ll need to upgrade to three-phase', 'This system’s inverter is three-phase and your bill shows a single-phase connection. We’ll cover the upgrade at your site visit.']
        : ['warn', 'Check whether your connection is three-phase', 'This system needs a three-phase connection. We’ll confirm your existing phase at the site visit.'];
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

  /* ---------- single-page printed solar savings report ----------
     Header, savings banner, then seven numbered sections in three compact cards.
     Every figure comes from the engine result `r`. */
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
    ac: '<svg viewBox="0 0 64 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="10" y="2" width="44" height="15" rx="3"/><path d="M15 12h34"/><path d="M22 21c-1 2-1 4 1 7M32 21v7M42 21c1 2 1 4-1 7"/></g><circle cx="48" cy="7" r="1.4" fill="currentColor"/></svg>',
    both: '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M4 6h16M8 1 3 6l5 5M16 1l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>'
  };
  const flagOf = (r, code) => r.flags.find(f => f.code === code);
  function moneyChart(cost, save, pb, years) {
    const W = 640, H = 180, l = 6, rr = 6, t = 26, b = 44;
    const totalAt = yr => save * (C.pricing.tariffEscalationRate ? (Math.pow(1 + C.pricing.tariffEscalationRate, yr) - 1) / C.pricing.tariffEscalationRate : yr) - cost;
    const end = totalAt(years), lo = -cost, hi = Math.max(end, 0);
    const y = v => t + (hi - v) / (hi - lo || 1) * (H - t - b), x = yr => l + yr / years * (W - l - rr);
    const zero = y(0), crossX = x(Math.min(pb, years));
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="rb-chart" role="img" aria-label="Money back in year ${pb.toFixed(1)}">`;
    svg += `<path d="M${x(0)} ${zero}L${x(0)} ${y(lo)}L${crossX} ${zero}Z" class="neg"/>`;
    if (pb < years) svg += `<path d="M${crossX} ${zero}L${x(years)} ${y(end)}L${x(years)} ${zero}Z" class="pos"/>`;
    for (let yr = 0; yr <= years; yr++) svg += `<line x1="${x(yr)}" x2="${x(yr)}" y1="${zero - 3}" y2="${zero + 3}" class="axis"/>`;
    svg += `<line x1="${x(0)}" x2="${x(years)}" y1="${zero}" y2="${zero}" class="axis"/>`;
    svg += `<polyline points="${Array.from({ length: years + 1 }, (_, yr) => `${x(yr)},${y(totalAt(yr))}`).join(' ')}" class="ln" fill="none"/>`;
    svg += `<text x="${x(0)}" y="${y(lo) + 18}" class="k neg-t">−${lakh(cost)} you pay</text>`;
    if (pb <= years) svg += `<circle cx="${crossX}" cy="${zero}" r="6" class="dot"/><text x="${crossX > W * .68 ? crossX - 10 : crossX + 10}" y="${zero + 18}" text-anchor="${crossX > W * .68 ? 'end' : 'start'}" class="k">Money back: year ${pb.toFixed(1)}</text>`;
    if (end > 0) svg += `<text x="${x(years) - 2}" y="${y(end) - 9}" text-anchor="end" class="k">+${lakh(end)} by year ${years}</text>`;
    svg += `<text x="${x(0)}" y="${H - 4}">Install</text><text x="${x(5)}" y="${H - 4}" text-anchor="middle">Year 5</text><text x="${x(years)}" y="${H - 4}" text-anchor="end">Year ${years}</text></svg>`;
    return svg;
  }

  function report(r) {
    const m = r.money, sol = r.solar, inv = r.inverter, u = r.usage;
    const reportLogo = document.querySelector('.brand img').getAttribute('src');
    const sunH = sol.kwp ? sol.generationYear / sol.kwp / 365 : 0;
    const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const billCount = s.mode === 'bills' ? s.bills.filter(b => b.units !== '').length : 0;
    const billNow = inputs().usage.costYear / 6, homeBillNow = u.nowCostYear / 6, billBase = m.baselineYear / 6, billAfter = m.billAfter2m;
    const extra = u.evUnitsYear + u.appUnitsYear, pb = m.moneyBackYears ?? m.paybackYears ?? null;
    const sec = (n, title) => `<h3 class="p1-label"><i>${n}</i>${title}</h3>`;
    const billRows = s.mode === 'bills' ? s.bills.filter(b => b.units !== '').map((b, i) => ({ units: +b.units, home: u.homeBillUnits?.[i] ?? +b.units, ev: u.evBillUnits?.[i] ?? 0, label: b.date || b.periodTo ? new Date((b.date || b.periodTo) + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short' }) : `Bill ${i + 1}` })).filter(b => Number.isFinite(b.units) && b.units >= 0) : [];
    // Amount and units entries repeat one typical bill across six estimated months in the selected billing cycle.
    const sampleRows = billRows.length ? billRows : Array.from({ length: 6 }, (_, i) => ({ units: (u.homeBillUnits?.[i] ?? u.nowUnitsYear / 6) + (u.evBillUnits?.[i] ?? 0), home: u.homeBillUnits?.[i] ?? u.nowUnitsYear / 6, ev: u.evBillUnits?.[i] ?? 0, label: inputs().usage.billMonths?.[i] ? new Date(inputs().usage.billMonths[i] + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' }) : '' }));
    const maxBill = Math.max(1, ...sampleRows.map(b => b.units));
    const evAlreadyInBills = sampleRows.reduce((sum, b) => sum + b.ev, 0);
    const bars = `<div class="p1-chart-title">Units per 2-month bill${billRows.length ? '' : ' (estimated)'}${evAlreadyInBills > 0 ? ' · dark green = EV charging' : ''}</div><div class="p1-usage-bars${billRows.length ? '' : ' estimated'}">${sampleRows.slice(-6).map(b => `<div><i style="height:${Math.min(11, Math.max(2, Math.round(b.units / Math.max(3000, maxBill) * 11)))}mm"><span class="p1-ev-slice" style="height:${Math.min(100, b.ev / Math.max(b.units, 1) * 100)}%"></span></i><span>${esc(b.label)}</span></div>`).join('')}</div>`;
    const additions = r.extras.ev.map(e => {
      const bucket = C.ev[e.type].find(b => b.id === e.bucket) || C.ev[e.type][0];
      const title = bucket.label;
      const battery = bucket.battery ? `, ${bucket.battery[0].toLowerCase() + bucket.battery.slice(1)} battery` : '';
      const since = inputs().evs.find(inputEv => inputEv.type === e.type)?.chargingSince;
      const sinceLabel = since && /^\d{4}-\d{2}$/.test(since) ? ` / charging since ${new Date(since + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}` : '';
      return `<div class="p1-add"><span class="p1-add-icon">${IC[e.type]}</span><div><b>${esc(title)}${esc(battery)}</b><span>${num(e.km)} km/day / ${bucket.chargerKw} kW charger${sinceLabel}</span></div><strong>+${num(e.kwhYear)}</strong></div>`;
    });
    if (u.appUnitsYear) {
      const picks = [];
      C.appliances.ac.forEach((o, i) => { if (s.ac[i] > 0) picks.push(`${s.ac[i]} × ${tons(o)} AC`); });
      if (s.induction) picks.push(`induction stove (${C.appliances.induction[s.induction].label.toLowerCase()})`);
      if (s.geyser) picks.push(s.geyser === 1 ? 'water heater' : `${s.geyser} water heaters`);
      const what = picks.length ? cap(picks.join(', ')) : 'Air conditioning, cooking or water heating';
      additions.push(`<div class="p1-add"><span class="p1-add-icon">${s.ac.some(n => n > 0) || !picks.length ? IC.ac : IC.plug}</span><div><b>New appliances</b><span>${esc(what)}</span></div><strong>+${num(u.appUnitsYear)}</strong></div>`);
    }
    if (!additions.length) additions.push('<p class="p1-no-add">No new electric loads added.</p>');
    const evHeading = u.evUnitsYear ? (s.evPlan === 'bought' ? 'Your electric vehicle' : 'Your new electric vehicle') : 'Your new electric needs';
    const evKind = r.extras.ev.length === 1 ? (r.extras.ev[0].type === 'car' ? 'car' : 'scooter') : 'EVs';
    const evBillDetails = sampleRows.filter(b => b.ev > 0).map(b => `${num(b.ev)} in ${esc(b.label)}`);
    const evSummary = evAlreadyInBills > 0 ? `<p class="p1-ev-summary">${billRows.length ? `Your bills show ${num(billRows.reduce((sum, b) => sum + b.units, 0))} units. About <b>${num(evAlreadyInBills)}</b> were your ${evKind} charging${evBillDetails.length <= 2 ? ` (${evBillDetails.join(' and ')}; dark green below)` : ' (dark green below)'}. We take those out here and count the ${evKind} in box 2.` : `About <b>${num(evAlreadyInBills)} units</b> in your estimated bills were ${evKind} charging (dark green below). We take those out here and count the ${evKind} in box 2.`}</p>` : '';
    const segs = [['Home', u.nowUnitsYear, 'home']];
    r.extras.ev.forEach(e => segs.push([e.type === 'car' ? 'Car' : 'Bike', e.kwhYear, e.type]));
    if (u.appUnitsYear) segs.push(['Appliances', u.appUnitsYear, 'app']);
    const total = Math.max(1, u.totalUnitsYear);
    const stack = `<div class="p1-total"><div class="p1-stack-wrap"><div class="p1-stack">${segs.map(([name, units, type]) => `<span class="${type}" style="flex:${Math.max(units / total, .004).toFixed(4)} 1 0">${name} ${num(units)}</span>`).join('')}</div></div><strong>Total <b>${num(u.totalUnitsYear)}</b> units per year</strong></div>`;
    const flow = `<div class="p1-flow"><div>${IC.panels}<b>${sol.kwp.toFixed(1)} kW</b><span>Solar panels</span></div>${IC.arrow}<div>${IC.inverter}<b>${inv.kw} kW</b><span>Inverter</span></div>${IC.arrow}<div>${IC.home}<b>Your home</b><span>runs on solar</span></div>${IC.both}<div>${IC.grid}<b>EB grid</b><span>takes the extra</span></div></div>`;
    const roomLookup = C.inverterLookup600 && sol.panelW === 600 ? C.inverterLookup600.find(x => x[1] === inv.kw && x[2] === inv.phase) : null;
    const room = roomLookup ? Math.min(roomLookup[0], maxPanels()) - sol.panels : 0;
    const caveats = [];
    const loadUp = flagOf(r, 'SANCTIONED_LOAD_UP');
    if (loadUp) caveats.push(`EB load to be raised from ${loadUp.currentKw} kW to ${loadUp.kw} kW.`);
    if (flagOf(r, 'THREE_PHASE_NEEDED')) caveats.push('Three-phase connection to be checked at site visit.');
    if (flagOf(r, 'CAPPED_10KW')) caveats.push('System capped at 10 kW; a small EB bill may remain.');
    if (flagOf(r, 'ROOF_MAY_NOT_FIT')) caveats.push('Roof fit to be confirmed on site.');
    const ceiling = Math.max(billNow, billBase, billAfter, 1);
    const billBar = (label, value, type) => `<div class="p1-bill-row ${type}"><span>${label}</span><div><i class="${type}" style="width:${Math.max(1.5, value / ceiling * 100)}%"></i></div><strong>${inr(value)}</strong></div>`;
    const withLoadsLabel = u.evUnitsYear && !u.appUnitsYear ? 'With EVs, no solar' : 'With new loads, no solar';
    const years = 10;
    const after = m.gain10Year ?? (m.savingYear * 10 - m.netCost);
    const footSource = billCount ? `your last ${billCount} EB ${billCount === 1 ? 'bill' : 'bills'}` : s.mode === 'bills' ? 'your saved EB usage' : s.mode === 'units' ? `your usual ${num(s.units)} units every 2 months` : `your usual EB bill of ${inr(s.amount)}`;
    const meta = `<div class="p1-meta">${s.name.trim() ? `<b>${esc(s.name.trim())}</b>` : '<b>Your solar plan</b>'}<span>${s.mode === 'bills' && s.service ? `Service no. ${esc(svcFmt(s.service))} / ` : ''}${today}</span></div>`;
    const reportContact = SET.contactPhone ? `<a class="p1-contact" href="tel:+${esc(SET.contactPhone.replace(/\D/g, ''))}" aria-label="Call Nexpod at ${esc(SET.contactPhone)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.5 2.8a2 2 0 0 1-.6 1.9L7 10a16 16 0 0 0 7 7l1.6-2a2 2 0 0 1 1.9-.6l2.8.5a2 2 0 0 1 1.7 2z"/></svg><span><b>Questions? Call us</b><small>${esc(SET.contactPhone)}</small></span></a>` : '';
    const maintenance = C.report && C.report.freeMaintenanceYears;
    const supplierPair = (C.inverterCost || []).find(x => x.kw === inv.kw && x.phase === inv.phase);
    const microAddOn = m.microInverterAddOn ?? (supplierPair && supplierPair.deyeCost != null && supplierPair.hoymilesCost != null ? Math.round((supplierPair.hoymilesCost - supplierPair.deyeCost) * (1 + C.pricing.microGstRate) * (1 + C.pricing.microMarkupRate) / 100) * 100 : null);
    const microBrand = C.report && C.report.microInverterBrand;
    const subsidyBox = m.subsidy > 0 ? `<div class="p1-subsidy"><div class="p1-subsidy-title">GOVERNMENT SUBSIDY</div><div class="p1-subsidy-row"><span>Subsidy after approval</span><strong>−${inr(m.subsidy)}</strong></div><p>We help you apply. The subsidy is released after installation and verification, subject to scheme eligibility and bank or loan rules.</p></div>` : '';
    return `<div class="p1-page">
      <header class="p1-head"><img src="${reportLogo}" alt="Nexpod"><div class="p1-head-right">${meta}${reportContact}</div></header>
      <div class="p1-banner"><div><span>Your saving every year</span><strong>${inr(m.savingYear)}</strong></div><div class="right"><strong>${pb === null ? 'N/A' : pb.toFixed(1) + ' years'}</strong><span>to get full money back</span></div></div>
      <div class="p1-benefits"><div><b>Planned for today and tomorrow</b><span>Sized from your usage, with room for your future needs.</span></div><div><b>We do everything, start to finish</b><span>Fitting, EB approval, net meter and subsidy help.</span></div><div><b>We stay with you after installation</b><span>Support a call away, and solar output on your phone.</span></div><div><b>Top brands, no shortcuts</b><span>${esc(inv.brand)} inverter, ${esc(sol.panelType)} panels and certified cables.</span></div></div>
      <section class="p1-card p1-usage"><div>${sec(1, 'Your electricity use now')}<div class="p1-main">${num(u.nowUnitsYear)}<small>units per year, home only</small></div><p>${inr(homeBillNow)} per 2 months for home use / ${inr(u.nowCostYear)} per year</p>${evSummary}${bars}</div><div>${sec(2, evHeading)}<div class="p1-main">+${num(u.evUnitsYear || extra)}<small>units per year</small></div><p>${u.evUnitsYear ? 'Estimated full-year EV charging' : 'Added to your current annual usage'}${u.evUnitsYear && u.appUnitsYear ? ` · New appliances: +${num(u.appUnitsYear)} units/year` : ''}</p><div class="p1-additions">${additions.join('')}</div></div></section>
      <section class="p1-card p1-plan"><div class="p1-total-block">${sec(3, 'Total units you need')}${stack}</div><div class="p1-plan-cols"><div>${sec(4, 'Your solar plant')}<div class="p1-main">${sol.kwp.toFixed(1)} kW</div><p class="p1-tags"><span>${sol.panels} x ${sol.panelW} W ${sol.panelType} panels</span><span>${inv.kw} kW ${inv.phase}-phase ${esc(inv.brand)} inverter</span></p><p class="p1-mini">${num(r.roof.sqft)} sq ft roof space</p>${flow}<div class="p1-stats"><span><b>${sunH.toFixed(1)} hours</b> good sun/day</span><span><b>${num(sol.generationYear / 365)} units</b> made/day</span><span><b>${num(sol.generationYear)} units</b> made/year</span></div>${caveats.length ? `<p class="p1-mini p1-caution">${esc(caveats.join(' '))}</p>` : ''}${room > 0 ? `<p class="p1-room">Space for ${room} more ${room === 1 ? 'panel' : 'panels'}</p>` : ''}</div><div>${sec(5, 'Your price')}<div class="p1-price"><strong>${inr(m.price)}</strong><span>you pay</span></div>${m.subsidy > 0 ? `<p class="p1-after">${inr(m.netCost)} after subsidy</p>` : ''}<p>Full turnkey price. Panels, inverter, structure, wiring and fitting included.${maintenance ? ` ${maintenance} ${maintenance === 1 ? 'year' : 'years'} free maintenance.` : ''}</p>${microAddOn ? `<p class="p1-micro">+ ${inr(microAddOn)} for ${esc(microBrand || 'micro')} micro inverter</p>` : ''}${subsidyBox}</div></div></section>
      <section class="p1-card p1-outcome"><div>${sec(6, 'Your EB bill every 2 months')}<div class="p1-billbars">${billBar('Now', billNow, 'now')}${extra ? billBar(withLoadsLabel, billBase, 'base') : ''}${billBar('With Nexpod solar', billAfter, 'solar')}</div><div class="p1-bill-note"><div><b>${inr(m.residualBillYear / 6)}</b><span>${m.residualBillYear < 1 ? 'for units, because solar makes all your units' : 'for units solar cannot cover'}</span></div><div><b>${inr(m.networkChargeYear / 6)}</b><span>grid charge to TNPDCL: \u20b9${C.pricing.networkRateUpTo10Kw.toFixed(2)} for each unit your solar plant makes.</span></div></div></div><div class="p1-pay"><div>${sec(7, 'Your money back')}<h2>${pb === null ? 'Savings every year' : `Full money back in <em>${pb.toFixed(1)} years</em>.`}${after > 0 ? ` After that, <em>${lakh(after)}</em> extra saving in 10 years.` : ''}</h2><p>Assumes EB rates rise by ${(C.pricing.tariffEscalationRate * 100).toFixed(1)}% each year.</p></div>${moneyChart(m.netCost, m.savingYear, pb === null ? years + 1 : pb, years)}</div></section>
      <footer class="p1-foot">Based on ${esc(footSource)}, ${sunH.toFixed(1)} hours of sun per day and EB rates going up ${(C.pricing.tariffEscalationRate * 100).toFixed(1)}% per year. Final price after site visit.${flagOf(r, 'EV_IN_BILLS_CHECK') ? ' EV home-charging estimate needs confirmation before quoting.' : ''}</footer>
    </div>`;
  }

  /* ---------- plan sheet on screen: zoom the 210 mm page to the column ---------- */
  let sheetRO = null;
  function fitSheet() {
    const wrap = $('sheet'), page = wrap && wrap.querySelector('.p1-page');
    if (sheetRO) { sheetRO.disconnect(); sheetRO = null; }
    if (!page) return;
    const A4 = 210 * 96 / 25.4; // px
    const fit = () => { page.style.zoom = Math.min(1.5, (wrap.clientWidth - 2) / A4).toFixed(3); }; // whole page visible, like a PDF preview
    fit(); sheetRO = new ResizeObserver(fit); sheetRO.observe(wrap);
  }

  /* ---------- Download the A4 report; share the final-page link separately ---------- */
  const pdfName = () => { const who = s.name.trim(); return 'Nexpod-Solar-Plan' + (who ? '-' + who.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') : '') + '.pdf'; };
  // Built once per sheet so repeat downloads reuse the file.
  let pdfCache = { html: '', blob: null };
  async function planPdf(r) {
    const html = report(r);
    if (pdfCache.html !== html) pdfCache = { html, blob: await window.NexpodPdf.build(html, 'Nexpod Solar Plan' + (s.name.trim() ? ' - ' + s.name.trim() : ''), 'plan-sheet pdf-render') };
    return pdfCache.blob;
  }
  async function busy(btn, text, fn) {
    if (btn.disabled) return;
    const html = btn.innerHTML; btn.disabled = true; btn.textContent = text;
    try { await fn(); } finally { btn.disabled = false; btn.innerHTML = html; }
  }
  function downloadPdf(btn) {
    const { r } = compute(); if (!r) return;
    return busy(btn, 'Preparing PDF…', async () => {
      try { window.NexpodPdf.save(await planPdf(r), pdfName()); }
      catch { window.print(); } // a browser that won't draw the sheet: its print dialog can still save a PDF
    });
  }

  // The plan's link (?code=…), valid SHARE_DAYS days. Waits for the share code the plan screen asked for; '' without a backend.
  async function planLink(r) {
    if (!API.enabled) return '';
    if (sharedPlanData && Date.now() - shareState.at >= SHARE_DAYS * 864e5) return '';
    if (!sharedPlanData) ensureShare(r);
    for (let i = 0; i < 80 && shareState.status === 'loading'; i++) await new Promise(ok => setTimeout(ok, 100));
    return shareState.status === 'ready' && shareState.code ? shareUrl(shareState.code) : '';
  }
  const linkUntil = () => new Date((shareState.at || Date.now()) + SHARE_DAYS * 864e5).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  // Share only the saved final-page URL. Desktop browsers copy it to the clipboard.
  function shareLink(btn) {
    const { r } = compute(); if (!r) return;
    const say = t => { const el = $('sharestatus'); if (el) el.textContent = t; };
    return busy(btn, 'Preparing link…', async () => {
      const link = await planLink(r);
      if (!link) { say(shareState.error || 'Could not create the plan link. Please try again.'); return; }
      const until = linkUntil();
      try {
        if (navigator.share) {
          await navigator.share({ title: 'Nexpod Solar Plan', text: `View my solar plan. This link expires in ${SHARE_DAYS} days (on ${until}).`, url: link });
          say(`Plan link shared. It expires on ${until}.`);
          return;
        }
      } catch (e) {
        if (e && e.name === 'AbortError') return; // the share sheet was closed
      }
      let copied = false;
      try { await navigator.clipboard.writeText(link); copied = true; } catch { /* clipboard unavailable */ }
      if (!copied) {
        const field = document.createElement('textarea');
        field.value = link; field.style.position = 'fixed'; field.style.left = '-9999px';
        document.body.appendChild(field); field.select();
        try { copied = document.execCommand('copy'); } catch { /* copying unavailable */ } finally { field.remove(); }
      }
      say(copied ? `Plan link copied. It expires on ${until}.` : `Copy this plan's URL from the address bar. It expires on ${until}.`);
    });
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
      $('slip').innerHTML = `<div class="empty"><p class="lab">Your estimate</p><h2>Let’s start with your bill</h2><p style="color:var(--slip-muted);margin-top:10px">${s.mode === 'bills' ? 'Find your bills to see a system size.' : s.mode === 'units' ? 'Enter your units to see a system size.' : 'Enter a bill amount to see a system size.'}</p></div>`;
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
    if (s.step === 5 && r) { $('report').innerHTML = report(r); const sh = $('sheet'); if (sh) { sh.innerHTML = report(r); fitSheet(); } } // keep the report and the on-screen sheet in step (e.g. name typed on the plan)
    save();
  }

  /* ---------- render ---------- */
  function render(scroll) {
    const cur = s.step === 5 ? 5 : 0;
    $('rail').innerHTML = STEPS.map(({ id, name }) => `<li><button type="button" data-step="${id}" class="${id < cur ? 'done' : ''}" ${id === cur ? 'aria-current="step"' : ''} ${sharedReadOnly && id !== 5 || id > s.furthest && id !== cur ? 'disabled' : ''}><span>${name}</span></button></li>`).join('');
    const { r } = compute();
    let html;
    if (s.step > 0 && !r) s.step = 0;
    if (s.step === 5 && r && !sharedPlanData) ensureShare(r);
    if (s.step === 2) s.step = 0; // EVs & appliances live on the first page now
    if (s.step === 0) html = screen0();
    else html = screen5(r);
    $('screen').innerHTML = html;
    syncBrowserUrl();
    slip(); save();
    const showReport = s.step === 5 && !!r;
    $('report').innerHTML = showReport ? report(r) : '';
    document.body.classList.toggle('has-report', showReport);
    // No estimate card on any step now: the Solar plan sheet carries every figure (CSS hides #slip without body.plan-step)
    if (s.step === 5 && r) fitSheet();
    animate();
    if (scroll) $('screen').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }
  const showErr = msg => { const e = $('err'); if (e) e.textContent = msg; };

  function go(to) {
    if (to !== 5) leaveSharedPlan();
    if (to === 2) return showFuture();
    s.step = to; s.furthest = Math.max(s.furthest, to);
    render(true);
  }
  // EVs & appliances: shown below the usage on the first page, then scrolled to
  function showFuture() {
    const opening = !s.futureShown;
    s.step = 0; s.usageShown = true; s.futureShown = true; s.furthest = Math.max(s.furthest, 2);
    if (opening) anim = { kind: 'screen' };
    render();
    $('future')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !$('screen').contains(b) && !$('rail').contains(b)) return;
    try {
      if (b.dataset.mode) { if (s.mode !== b.dataset.mode) s.usageShown = s.futureShown = false; s.mode = b.dataset.mode; render(); return; }
      if (b.dataset.step !== undefined) { const to = +b.dataset.step; if (sharedReadOnly && to !== 5) return; if (to > s.step) { validate(s.step); if (to === 5 && s.step === 0) validate(2); } if (to <= s.furthest) go(to); return; }
      // picture pickers
      if (b.dataset.pk === 'ac') { const i = +b.dataset.cat; if (!s.ac[i]) anim = { kind: 'row', key: 'ac-' + i }; s.ac[i] = Math.min(10, s.ac[i] + 1); render(); return; } // each tap adds one more of that size
      if (b.dataset.pk && (evT(b.dataset.pk) === 'car' || evT(b.dataset.pk) === 'bike')) { const k = b.dataset.pk, i = +b.dataset.cat; pressThen(b, () => pickModel(k, i, -1)); return; } // a size card picks the EV straight away
      if (b.dataset.pk) { const u = uiOf(b.dataset.pk), i = +b.dataset.cat; u.cat = u.cat === i ? null : i; if (u.cat !== null) anim = { kind: 'gallery', key: b.dataset.pk }; render(); return; }
      if (b.dataset.pkPick) { pressThen(b, () => pickModel(b.dataset.pkPick, +b.dataset.cat, +b.dataset.model)); return; }
      if (b.dataset.pkChange) { const k = b.dataset.pkChange; Object.assign(uiOf(k), { edit: true, cat: evT(k) === 'car' || evT(k) === 'bike' ? null : 0 }); anim = { kind: 'gallery', key: k }; render(); return; }
      if (b.dataset.pkKeep) { uiOf(b.dataset.pkKeep).edit = false; anim = { kind: 'chosen', key: b.dataset.pkKeep }; render(); return; }
      if (b.dataset.pkClear) {
        const k = b.dataset.pkClear, u = uiOf(k), ci = b.dataset.cat === undefined ? null : +b.dataset.cat;
        if (k === 'ac') { if (ci !== null) s.ac[ci] = 0; }
        else if (evT(k) === 'car' || evT(k) === 'bike') {
          if (ci === null || evOf(k).on && evOf(k).size === ci && u.edit) evOf(k).on = false;
        } else if (k === 'heat') s.geyser = 0;
        Object.assign(u, { cat: null, edit: false }); render(); return;
      }
      if (b.dataset.kmset) { const t = b.dataset.kmset; evOf(t).km = +b.dataset.v; syncKm(t); showErr(''); live(); return; }
      if (b.dataset.ind) { s.induction = +b.dataset.ind; render(); return; } // No takes induction off; a level just changes it
      if (b.dataset.yn) { const yes = b.dataset.v === '1'; if (b.dataset.yn === 'ind') s.induction = yes ? s.induction || 1 : 0; else s.geyser = yes ? s.geyser || 1 : 0; render(); return; }
      if (b.dataset.geyserN) { s.geyser = Math.max(1, Math.min(5, s.geyser + +b.dataset.geyserN)); render(); return; }
      if (b.dataset.ac !== undefined) { const i = +b.dataset.ac; s.ac[i] = Math.max(0, Math.min(10, s.ac[i] + +b.dataset.d)); render(); return; }
      if (b.dataset.evplan) { s.evPlan = b.dataset.evplan; showErr(''); render(); return; }
      const a = b.dataset.act;
      if (a === 'next') {
        validate(s.step);
        validate(2);
        go(5);
      }
      else if (a === 'back') { leaveSharedPlan(); showFuture(); }
      else if (a === 'clearbills') { clearBills(); s.usageShown = s.futureShown = false; showErr(''); render(); }
      else if (a === 'fetchbills') { showErr(''); fetchBills(); }
      else if (a === 'visit') openLead();
      else if (a === 'pdf') downloadPdf(b);
      else if (a === 'share') shareLink(b);
    } catch (err) { showErr(err.message); }
  });

  document.addEventListener('input', e => {
    const x = e.target;
    if (x.id === 'fetchservice') { lookup.service = x.value.replace(/\D/g, '').slice(0, 12); x.value = lookup.service; return; }
    if (x.id === 'fetchmobile') { lookup.mobile = x.value.replace(/\D/g, '').slice(0, 10); x.value = lookup.mobile; if (s.priceAlertOptIn) { s.phone = lookup.mobile; save(); } return; }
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
      s.name = x.value.replace(/\s+/g, ' ').replace(/^\s/, '');
      x.setAttribute('aria-invalid', String(!s.name.trim()));
      const error = $('cname-error'); if (error) error.hidden = !!s.name.trim();
      showErr('');
    } else if (x.id === 'contactphone') {
      s.phone = x.value.replace(/\D/g, '').slice(0, 10);
      if (x.value !== s.phone) x.value = s.phone;
      x.setAttribute('aria-invalid', String(s.phone.length > 0 && !/^[6-9]\d{9}$/.test(s.phone)));
      showErr('');
    } else if (x.dataset.km || x.dataset.kmr) {
      const t = x.dataset.km || x.dataset.kmr, ok = (evOf(t).km = x.value === '' ? NaN : +x.value) >= C.ev.minKm && evOf(t).km <= C.ev.maxKm;
      showErr(ok ? '' : `Daily driving must be between ${C.ev.minKm} and ${C.ev.maxKm} km.`);
      syncKm(t);
    }
    else return;
    live();
  });

  document.addEventListener('change', e => {
    const x = e.target;
    if (x.id === 'fetchconsent') lookup.consent = x.checked;
    if (x.id === 'pricealert') {
      const oldCode = !x.checked && s.priceAlertOptIn && shareState.status === 'ready' ? shareState.code : '';
      let oldPhone = s.phone;
      if (oldCode) try { oldPhone = JSON.parse(shareState.key).priceAlertContact?.phone || oldPhone; } catch { /* use current phone */ }
      s.priceAlertOptIn = x.checked;
      if (x.checked && s.mode === 'bills' && lookup.mobile) s.phone = lookup.mobile;
      save();
      if (oldCode && API.enabled) API.withdrawPriceAlert(oldCode, oldPhone).then(() => {
        if (shareState.code === oldCode) {
          Object.assign(shareState, { key: '', code: '', status: 'idle', error: '', at: 0 });
          try { sessionStorage.removeItem(SHARE_KEY); } catch { /* storage unavailable */ }
          syncBrowserUrl();
        }
      }).catch(() => {
        if (!s.priceAlertOptIn) { s.priceAlertOptIn = true; save(); render(); }
        showErr('Could not turn off price updates. Please try again or contact us.');
      });
    }
    if (x.id === 'evsince') { s.evSince = x.value; const note = $('evsince-note'); if (note) note.textContent = evSinceNote(evMonthsInBills()); showErr(''); live(); }
  });

  // Sharing saves contact details only when the customer opts in to price updates.
  const SHARE_KEY = KEY + '-share';
  // The backend and the page both reject shared plan links after 15 days.
  const SHARE_DAYS = 15;
  const shareState = { key: '', code: '', status: 'idle', error: '', at: 0 };
  try {
    const saved = JSON.parse(sessionStorage.getItem(SHARE_KEY));
    if (saved && typeof saved.key === 'string' && typeof saved.code === 'string' && !(saved.at && Date.now() - saved.at > SHARE_DAYS * 864e5))
      Object.assign(shareState, { key: saved.key, code: saved.code, status: 'ready', at: saved.at || Date.now() });
  } catch { /* storage unavailable */ }
  let up = { services: [], warnings: [] };
  let lookup = { busy: false, error: '', message: '', service: '', mobile: '', consent: false };
  let billWho = { name: '', service: '' };   // the name and service number the bills last gave us
  const month = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '';
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // 11 digits from the backend → NN-NNN-NNN-NNN, as printed on TNEB bills; anything else is shown as sent.
  const svcFmt = v => { const d = String(v).replace(/\D/g, ''); return (d.length === 10 || d.length === 11) ? [d.slice(0, 2), d.slice(2, 5), d.slice(5, 8), d.slice(8)].join('-') : String(v).trim(); };
  // Service numbers the backend found. More than one means bills from different connections were mixed.
  const billServices = () => up.services;

  function fetchCard() {
    return `<div class="card fetch-card"><h3>Get your bills automatically</h3><p class="fine">Enter your TNPDCL service number and registered mobile number. We will find up to six bills covering about a year.</p>`
      + `<div class="two fetch-fields"><label class="f" for="fetchservice">Service number<input id="fetchservice" type="text" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="Number on your TNPDCL bill" value="${esc(lookup.service || s.service)}" ${lookup.busy ? 'disabled' : ''}></label>`
      + `<label class="f" for="fetchmobile">Registered mobile number<input id="fetchmobile" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="10-digit mobile number" value="${esc(lookup.mobile || s.phone)}" ${lookup.busy ? 'disabled' : ''}></label></div>`
      + `<label class="check fetch-consent"><input type="checkbox" id="fetchconsent" ${lookup.consent ? 'checked' : ''} ${lookup.busy ? 'disabled' : ''}><span>I authorize Nexpod to retrieve my TNPDCL invoices for this estimate.</span></label>${priceAlertChoice()}`
      + `<div class="fetch-actions"><button type="button" class="btn go" data-act="fetchbills" ${lookup.busy ? 'disabled' : ''}>${lookup.busy ? 'Finding bills…' : 'Find my bills'}</button></div>`
      + `<p role="status" class="fetch-status ${lookup.error ? 'err' : 'fine'}">${esc(lookup.error || lookup.message)}</p><p class="fine fetch-help">If bills cannot be found, choose “I know my bill amount” or “I know my units” above.</p></div>`;
  }

  function clearBills() {
    up = { services: [], warnings: [] };
    lookup = { busy: false, error: '', message: '', service: '', mobile: '', consent: false };
    applyBills({ bills: [], conn: {}, name: '', service: '' });
  }

  // The backend's invoice response becomes plain figures for the calculator.
  function fromServer(res) {
    res = res || {};
    const c = res.connection || {}, numv = v => (v === null || v === undefined || v === '' || !isFinite(+v) ? null : +v);
    const pick = (o, ...k) => { for (const x of k) if (o[x] !== undefined && o[x] !== null && o[x] !== '') return o[x]; return null; };
    const iso = v => { const m = String(v || '').match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : ''; };
    const ph = String(pick(c, 'phase') || '').toLowerCase();
    const bills = (Array.isArray(res.bills) ? res.bills : []).map(b => ({
      date: iso(pick(b, 'date', 'billDate', 'assessmentDate')),
      periodFrom: iso(pick(b, 'periodFrom')),
      periodTo: iso(pick(b, 'periodTo')),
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
    s.bills = Array.from({ length: 6 }, (_, i) => { const b = r.bills[i]; return b ? { units: String(+b.units.toFixed(2)), amount: b.amount === null ? '' : String(b.amount), demand: b.maxDemandKw === null ? '' : String(b.maxDemandKw), date: b.date || '', periodFrom: b.periodFrom || '', periodTo: b.periodTo || '' } : { units: '', amount: '', demand: '' }; });
    s.conn = { sanctioned: r.conn.sanctionedLoadKw > 0 && r.conn.sanctionedLoadKw <= 100 ? String(r.conn.sanctionedLoadKw) : '', phase: r.conn.phase || '', rts: !!r.conn.solarRts };
    // The bill's name and service number win. If the bills have none, keep what the customer typed but drop an old bill's.
    s.name = r.name || (s.name === billWho.name ? '' : s.name);
    s.service = r.service || (s.service === billWho.service ? '' : s.service);
    billWho = { name: r.name || '', service: r.service || '' };
  }

  function fetchBills() {
    if (lookup.busy) return;
    const serviceNo = (lookup.service || s.service).replace(/\D/g, '');
    if (!/^\d{10,12}$/.test(serviceNo)) { lookup.error = 'Enter the service number printed on your TNPDCL bill.'; render(); return; }
    if (!/^\d{10}$/.test(lookup.mobile)) { lookup.error = 'Enter the 10-digit mobile number registered with TNPDCL.'; render(); return; }
    if (!lookup.consent) { lookup.error = 'Please authorize us to retrieve your invoices.'; render(); return; }
    if (!API.enabled) { lookup.error = 'Bill retrieval is not connected yet. Enter your usual amount instead.'; render(); return; }
    lookup.busy = true; lookup.error = ''; lookup.message = ''; render();
    API.fetchBills(serviceNo, lookup.mobile).then(res => {
      const found = fromServer(res);
      if (!found.bills.length) throw new Error('No readable invoices were found. Enter your usual amount or units.');
      up = { services: found.services, warnings: found.warnings };
      applyBills(found);
      s.usageShown = true;
      // Keep the verified number for this tab and the saved plan. Price-update
      // consent remains a separate, optional choice.
      s.phone = lookup.mobile;
      lookup.mobile = '';
      lookup.message = `Found ${plural(found.bills.length, 'bill', 'bills')}. Please check the readings below.`;
    }).catch(e => {
      lookup.error = e instanceof TypeError ? 'Could not reach our server. Try again or enter your usual amount.' : e.message;
    }).finally(() => {
      lookup.busy = false; render();
      if (s.usageShown && !lookup.error) $('bills-read')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
  }

  // Sub total under the bills table (engine billTotals, the same sums the plan scales to a year):
  // units and amounts added up (* = an amount worked out from the tariff).
  function billFoot(rows) {
    const t = E.billTotals(rows.map(x => ({ units: +x.b.units, amount: numOrNull(x.b.amount), maxDemandKw: numOrNull(x.b.demand) })), C);
    if (!t.count) return '';
    return `<tfoot><tr class="bill-sub"><th scope="row">Sub total <span class="rd-tag">${plural(t.count, 'bill', 'bills')}</span></th><td class="n">${num(t.units)}</td><td class="n">${inr(t.amount)}${t.estimatedAmounts ? '*' : ''}</td><td></td></tr></tfoot>`;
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
    let h = `<div class="card" id="bills-read"><div class="card-head"><h3>What we read from your bills</h3><button type="button" class="linkbtn" data-act="clearbills">Remove all</button></div>`;
    h += `<dl class="rd-who">${item('Name', s.name)}${item(svc.length > 1 ? 'Service numbers' : 'Service number', svc.length > 1 ? svc.join(', ') : s.service, true)}${item('Sanctioned load', s.conn.sanctioned && `${s.conn.sanctioned} kW`)}${item('Phase', s.conn.phase && (s.conn.phase === 'three' ? '3 phase' : 'Single phase'))}${item('Solar RTS', s.conn.rts ? 'Yes' : 'No')}</dl>`;
    if (svc.length > 1) h += '<div class="notice warn">These bills appear to belong to more than one connection. Please try the lookup again.</div>';
    up.warnings.forEach(w => { h += `<div class="notice warn">${esc(w)}</div>`; });
    h += `<div class="scroll"><table class="bills"><thead><tr><th>Bill</th><th class="n">Units</th><th class="n">Amount</th><th class="n">Max demand</th></tr></thead><tbody>${rows.map((x, k) => `<tr><td>${x.b.date ? month(x.b.date) : `Bill ${k + 1}`}${rows.length > 1 && k === 0 ? ' <span class="rd-tag">oldest</span>' : rows.length > 1 && k === rows.length - 1 ? ' <span class="rd-tag">latest</span>' : ''}</td><td class="n">${num(+x.b.units)}</td><td class="n">${amt(x.b)}</td><td class="n">${x.b.demand !== '' ? `${(+x.b.demand).toFixed(2)} kW` : '—'}</td></tr>`).join('')}</tbody>${billFoot(rows)}</table></div>`;
    const notes = [];
    if (rows.some(x => x.b.amount === '')) notes.push('* Not found on the bill, so worked out from the TNEB tariff.');
    if (missing.length) notes.push(`We couldn’t find ${missing.join(', ')} on your bills. That’s fine: we check ${missing.length === 1 ? 'it' : 'them'} at the site visit.`);
    if (rows.length < 6) notes.push(`${plural(rows.length, 'bill', 'bills')} found. This estimate scales them to a year; six bills would be more accurate.`);
    notes.push('Check these figures against your bills. If one looks wrong, try the lookup again or enter your usual amount.');
    return h + notes.map(t => `<p class="fine rd-note">${t}</p>`).join('') + '</div>';
  }

  /* ---------- share link and site-visit dialog ---------- */
  const shareUrl = code => { const url = new URL(calculatorUrl); url.searchParams.set('code', code); return url.href; };
  function leaveSharedPlan() {
    if (!sharedPlanData) return;
    sharedPlanData = null;
    sharedReadOnly = false;
    Object.assign(shareState, { key: '', code: '', status: 'idle', error: '', at: 0 });
  }
  function syncBrowserUrl() {
    const target = s.step === 5 && shareState.status === 'ready' && shareState.code ? shareUrl(shareState.code) : calculatorUrl;
    if (location.href !== target) try { history.replaceState(null, '', target); } catch { /* file previews cannot change path */ }
  }
  function ensureShare(r) {
    if (!API.enabled) { shareState.status = 'unavailable'; return; }
    const inp = inputs(), alertContact = s.priceAlertOptIn ? { name: s.name.trim(), phone: s.phone || lookup.mobile } : null;
    const contact = { name: s.name.trim(), phone: s.phone };
    const key = JSON.stringify({ inputs: inp, configVersion: r.configVersion, calcRevision: SHARE_CALC_REVISION, contact, priceAlertConsent: s.priceAlertOptIn, priceAlertContact: alertContact });
    if (shareState.key === key && (shareState.status === 'loading' || shareState.status === 'ready' && Date.now() - shareState.at < SHARE_DAYS * 864e5)) return;
    Object.assign(shareState, { key, code: '', status: 'loading', error: '' });
    API.sharePlan({ inputs: inp, result: { ...r, calcRevision: SHARE_CALC_REVISION }, mode: s.mode, serviceNo: s.mode === 'bills' ? s.service.replace(/\D/g, '') : undefined, contact, priceAlertConsent: s.priceAlertOptIn, priceAlertContact: alertContact }).then(res => {
      if (shareState.key !== key) return;
      if (!res.shareCode) throw new Error('The server did not return a share link.');
      const at = Date.now();
      Object.assign(shareState, { code: res.shareCode, status: 'ready', at });
      try { sessionStorage.setItem(SHARE_KEY, JSON.stringify({ key, code: res.shareCode, at })); } catch { /* storage unavailable */ }
      syncBrowserUrl();
    }).catch(err => {
      if (shareState.key !== key) return;
      Object.assign(shareState, { status: 'error', error: err.message || 'Could not create a share link.' });
      syncBrowserUrl();
    });
  }
  function openLead() {
    $('leadtitle').textContent = 'Contact us for a free site visit';
    const go = $('leadform').querySelector('.go');
    go.textContent = 'Request my site visit';
    go.disabled = false;
    $('leadstatus').textContent = ''; $('leaderr').textContent = '';
    if (s.name && !$('lname').value) $('lname').value = s.name;
    if (s.phone && !$('lphone').value) $('lphone').value = s.phone;
    $('lead').showModal();
  }
  $('closelead').onclick = () => $('lead').close();
  $('leadform').onsubmit = e => {
    e.preventDefault();
    const name = $('lname').value.trim(), phone = $('lphone').value.replace(/\D/g, ''), service = s.mode === 'bills' ? s.service : '';
    const err = !name ? 'Please enter your name.' : !/^[6-9]\d{9}$/.test(phone) ? 'Enter a 10-digit Indian mobile number.' : !$('lconsent').checked ? 'Please tick the box so we can contact you.' : '';
    $('leaderr').textContent = err; if (err) return;
    if (s.mode !== 'bills') { s.phone = phone; save(); }
    const { r } = compute(); let inp = null; try { inp = inputs(); } catch { /* plan already shown */ }
    const status = $('leadstatus');
    if (API.enabled) {
      status.textContent = 'Sending…';
      API.lead({ name, phone, serviceNo: service || undefined, shareCode: shareState.status === 'ready' ? shareState.code : undefined, mode: s.mode, inputs: inp, result: r }).then(() => {
        status.textContent = 'Thank you. Our team will call you to fix a time for the visit.';
        e.target.querySelector('.go').disabled = true;
      }).catch(x => { status.textContent = x.message + ' Please try again.'; });
    } else if (SET.whatsappNumber) {
      const text = encodeURIComponent(`Hi Nexpod, I'd like a site visit.\nName: ${name}\nMobile: ${phone}${service ? '\nService no: ' + service : ''}\n\n${r ? `My plan: ${r.solar.kwp.toFixed(1)} kWp, ${r.solar.panels} panels, saves about ${inr(r.money.savingYear)} a year, ${inr(r.money.netCost)} after subsidy.` : ''}${shareState.status === 'ready' && shareState.code ? '\n' + shareUrl(shareState.code) : ''}`);
      status.innerHTML = `Send your request on WhatsApp: <a href="https://wa.me/${esc(SET.whatsappNumber.replace(/\D/g, ''))}?text=${text}" target="_blank" rel="noopener">open WhatsApp with your plan</a>.`;
    } else {
      status.textContent = 'Preview mode: this request was not sent. Set apiBaseUrl or whatsappNumber in index.html to receive site-visit requests.';
    }
  };

  // Round WhatsApp button, bottom right: a chat with Nexpod with a short message already typed
  if (SET.whatsappChatNumber) {
    $('wa').href = `https://wa.me/${String(SET.whatsappChatNumber).replace(/\D/g, '')}?text=${encodeURIComponent('Hi Nexpod, I’d like to know more about rooftop solar for my home.')}`;
    $('wa').hidden = false;
  }

  $('restart').onclick = () => { leaveSharedPlan(); clearBills(); s = fresh(); billWho = { name: '', service: '' }; Object.assign(shareState, { key: '', code: '', status: 'idle', error: '', at: 0 }); try { sessionStorage.removeItem(SHARE_KEY); } catch { /* storage unavailable */ } render(true); };

  // "Save as PDF" names the file after the page title: make it the customer's plan while printing the report.
  const pageTitle = document.title;
  addEventListener('beforeprint', () => { if (document.body.classList.contains('has-report')) document.title = 'Nexpod Solar Plan' + (s.name.trim() ? ' - ' + s.name.trim() : ''); });
  addEventListener('afterprint', () => { document.title = pageTitle; });
  async function start() {
    if (!incomingCode) { render(); return; }
    try {
      if (!API.enabled) throw new Error('This plan needs a connection to Nexpod.');
      const data = await API.sharedPlan(incomingCode);
      if (!data || !data.inputs || !data.result) throw new Error('This plan could not be loaded.');
      const made = Date.parse(data.createdAt), ends = data.expiresAt ? Date.parse(data.expiresAt) : made + SHARE_DAYS * 864e5;
      if (isFinite(ends) && Date.now() > ends) throw Object.assign(new Error(`This plan link has expired. Shared links work for ${SHARE_DAYS} days. Please make a new plan.`), { expired: true });
      sharedReadOnly = shareState.code !== incomingCode || s.step !== 5;
      if (!sharedReadOnly && data.result.calcRevision !== SHARE_CALC_REVISION) {
        Object.assign(shareState, { key: '', code: '', status: 'idle', error: '', at: 0 });
        try { sessionStorage.removeItem(SHARE_KEY); } catch { /* storage unavailable */ }
        render(); // Recalculate this tab's plan; published links retain their saved result.
        return;
      }
      if (sharedReadOnly) {
        s = fresh();
        s.step = 5;
        s.furthest = 5;
        const usage = data.inputs.usage || {};
        s.mode = ['bills', 'amount', 'units'].includes(usage.source) ? usage.source : 'units';
        s.units = usage.units2m || 0;
        s.amount = (usage.costYear || 0) / 6;
        // inBillsMonths > 0 means the EV was already bought (older links may hold a second EV, key 'car2'/'bike2': skipped)
        for (const ev of data.inputs.evs || []) if (s.ev[ev.type] && !String(ev.key || '').endsWith('2')) {
          const size = C.ev[ev.type].findIndex(bucket => bucket.id === ev.bucket);
          Object.assign(s.ev[ev.type], { on: true, size: Math.max(0, size), km: ev.km });
          s.evPlan = ev.inBillsMonths > 0 ? 'bought' : s.evPlan || 'planning';
        }
      }
      sharedPlanData = data;
      Object.assign(shareState, { code: incomingCode, status: 'ready', at: isFinite(made) ? made : Date.now() });
      render();
    } catch (err) {
      const local = s.step === 5 ? compute().r : null;
      if (err.code !== 'SHARE_EXPIRED' && shareState.code === incomingCode && local) {
        sharedPlanData = { inputs: inputs(), result: local };
        render();
        return;
      }
      $('screen').innerHTML = `<div class="card"><h2>Plan unavailable</h2><p>${esc(err.message || 'This link could not be opened.')}</p></div>`;
    }
  }
  start();
})();
