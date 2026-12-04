/*
 * Nexpod Solar Calculator — read TNEB bill figures from PDF text.
 * Optional helper for the backend (POST /api/bills/upload): the calculator page no longer reads bills itself.
 * Pure functions, no DOM and no pdf.js: the backend turns a PDF into positioned text items (pdf.js in Node, or similar),
 * this file turns those into bill figures. Runs unchanged in the browser and in Node (tests).
 *
 * Handles the three layouts bills and bill-history printouts use:
 *   1. "Label : value" on one line          Consumption : 868 Units
 *   2. value in the cell under its label     Consumption | Bill Amount   (next row) 868 | 6,036
 *   3. a history table, one row per bill     Date | Consumption | Bill Amount | Max Dmd ...
 * Everything it finds is shown to the customer to check before it is used.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexpodBillParse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var DATE_RE = /\b(\d{1,2})[-\/. ](\d{1,2}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\/. ,]+(\d{4}|\d{2})\b/i;
  var SERVICE_RE = /\b(\d{2})\s*-?\s*(\d{3})\s*-?\s*(\d{3})\s*-?\s*(\d{3})\b/;

  // Label patterns, most specific first.
  var L = {
    units: [/\bconsumption\b/i, /\bunits?\s*consumed\b/i, /\bnet\s*units\b/i, /\bunits?\b/i],
    amount: [/\bbill\s*amount\b/i, /\bnet\s*amount\b/i, /\bamount\s*payable\b/i, /\btotal\s*amount\b/i, /\bamount\s*due\b/i, /\bcc\s*charges\b/i, /\bamount\b/i],
    demand: [/\bmax(?:imum)?\.?\s*(?:dmd|demand)\b/i, /\bmax\.?\s*d\b/i, /\bm\.?d\.?\s*\(?\s*kw/i],
    service: [/\b(?:service|consumer|s\.?\s*c\.?)\s*(?:connection\s*)?(?:no|number|num)\b\.?/i],
    name: [/\b(?:consumer\s*)?name\b/i],
    sanctioned: [/\b(?:sanctioned|sanc\.?|connected|contracted)\s*load\b/i],
    date: [/\b(?:assessment|asmt|bill(?:ing)?|reading|rdg)\.?\s*date\b/i, /\bdate\b/i]
  };

  function toNum(s) {
    var m = String(s).replace(/₹|rs\.?|inr/ig, '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }
  function toDate(s) {
    var m = String(s).match(DATE_RE);
    if (!m) return null;
    var d = +m[1], mo = /\d/.test(m[2]) ? +m[2] : MONTHS[m[2].slice(0, 3).toLowerCase()], y = +m[3];
    if (y < 100) y += 2000;
    if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 2000 && y <= 2100)) return null;
    return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  }
  var isNumCell = function (t) { return /^\s*(?:₹|rs\.?)?\s*-?\d[\d,]*(?:\.\d+)?\s*(?:kwh|units?|kw)?\s*$/i.test(t); };
  var hasDigits = function (t) { return /\d/.test(t); };

  /* ---------- text layout ---------- */

  // pdf.js items ({str, x, y, w}; y grows upwards) → rows of cells, top to bottom, left to right.
  function rowsFromItems(items) {
    var list = items.filter(function (i) { return i.str && i.str.trim(); })
      .map(function (i) { return { str: i.str, x: i.x, y: i.y, w: i.w || i.str.length * 5 }; })
      .sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var rows = [];
    list.forEach(function (it) {
      var row = rows.length && Math.abs(rows[rows.length - 1].y - it.y) <= 3 ? rows[rows.length - 1] : null;
      if (!row) { row = { y: it.y, items: [] }; rows.push(row); }
      row.items.push(it);
    });
    return rows.map(function (row) {
      var its = row.items.sort(function (a, b) { return a.x - b.x; }), cells = [];
      its.forEach(function (it) {
        var last = cells[cells.length - 1];
        var gap = last ? it.x - last.x2 : Infinity;
        var size = Math.max(4, it.w / Math.max(1, it.str.length));
        if (last && gap < size * 1.6) { last.text += (gap > size * 0.25 && !/\s$/.test(last.text) ? ' ' : '') + it.str; last.x2 = it.x + it.w; }
        else cells.push({ x: it.x, x2: it.x + it.w, text: it.str });
      });
      cells.forEach(function (c) { c.text = c.text.replace(/\s+/g, ' ').trim(); });
      return { cells: cells, text: cells.map(function (c) { return c.text; }).join('  ') };
    });
  }

  // Plain text (columns separated by 2+ spaces) → the same row/cell shape. Used by tests and as a fallback.
  function rowsFromText(text) {
    return String(text).split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (line) {
      var cells = [], re = /\S+(?: \S+)*/g, m;
      while ((m = re.exec(line))) cells.push({ x: m.index * 6, x2: (m.index + m[0].length) * 6, text: m[0] });
      return { cells: cells, text: cells.map(function (c) { return c.text; }).join('  ') };
    });
  }

  /* ---------- finding values ---------- */

  function matchLabel(text, pats) {
    for (var i = 0; i < pats.length; i++) { var m = text.match(pats[i]); if (m) return { m: m, rank: i }; }
    return null;
  }
  // Cell that sits under (or overlaps) the x-range of `c` in `row`, if any.
  function cellUnder(row, c, tol) {
    var best = null, bestScore = -Infinity;
    row.cells.forEach(function (d) {
      var overlap = Math.min(c.x2 + tol, d.x2) - Math.max(c.x - tol, d.x);
      if (overlap > 0 && overlap > bestScore) { best = d; bestScore = overlap; }
    });
    return best;
  }

  // Find the value for a label: after it in the same cell, in the next cells of the row, or in the cell below.
  function lookup(rows, pats, pick) {
    var found = null;
    rows.forEach(function (row, ri) {
      row.cells.forEach(function (c, ci) {
        var lm = matchLabel(c.text, pats);
        if (!lm || (found && found.rank <= lm.rank)) return;
        var after = c.text.slice(lm.m.index + lm.m[0].length).replace(/^[\s:.\-–=)(]*(?:\((?:kw|kwh|rs|₹|units)\)\s*)?[:\-–=]?\s*/i, '');
        var v = after ? pick(after) : null;
        for (var k = ci + 1; v === null && k < Math.min(row.cells.length, ci + 3); k++) v = pick(row.cells[k].text);
        for (var j = ri + 1; v === null && j < Math.min(rows.length, ri + 3); j++) { var d = cellUnder(rows[j], c, 12); if (d) v = pick(d.text); }
        if (v !== null) found = { value: v, rank: lm.rank };
      });
    });
    return found ? found.value : null;
  }

  var pickNum = function (min, max) {
    return function (t) {
      if (!hasDigits(t) || DATE_RE.test(t) || SERVICE_RE.test(t)) return null;
      var n = toNum(t);
      return n !== null && n >= min && n <= max ? n : null;
    };
  };
  var pickUnits = pickNum(0, 50000), pickAmount = pickNum(0, 1000000), pickDemand = pickNum(0, 100);
  var pickService = function (t) { var m = t.match(SERVICE_RE); return m ? m.slice(1, 5).join('-') : null; };
  var pickDate = function (t) { return toDate(t); };
  var pickName = function (t) {
    var m = t.match(/^[A-Za-z][A-Za-z .'\-]{1,59}/);
    if (!m) return null;
    var n = m[0].replace(/\s+(?:address|addr|door|no|tariff|phase|load|service)\b.*$/i, '').trim();
    return n.length >= 2 && !/^(?:consumer|service|bill|date|amount)$/i.test(n) ? n : null;
  };
  var pickLoad = function (t) {
    var m = t.match(/(\d+(?:\.\d+)?)\s*(kw|w|hp)?\b/i);
    if (!m) return null;
    var v = parseFloat(m[1]), u = (m[2] || 'kw').toLowerCase();
    if (u === 'w' || (u === 'kw' && v > 100)) v = v / 1000;
    if (u === 'hp') v = v * 0.746;
    return v > 0 && v <= 100 ? Math.round(v * 100) / 100 : null;
  };

  /* ---------- history table ---------- */

  function isLabelCell(t, pats) { return !!matchLabel(t, pats) && !/\d{2,}/.test(t) && t.length <= 30; }

  function readTable(rows) {
    for (var h = 0; h < rows.length; h++) {
      var cells = rows[h].cells, col = {};
      cells.forEach(function (c) {
        if (!col.units && isLabelCell(c.text, L.units)) col.units = c;
        else if (!col.amount && isLabelCell(c.text, L.amount)) col.amount = c;
        else if (!col.demand && isLabelCell(c.text, L.demand)) col.demand = c;
        else if (!col.date && isLabelCell(c.text, L.date)) col.date = c;
      });
      if (!col.units || !(col.amount || col.demand || col.date)) continue;
      var bills = [], misses = 0;
      for (var r = h + 1; r < rows.length && misses < 3; r++) {
        var row = rows[r];
        if (/^\s*(?:grand\s*)?(?:total|sum|average|avg)\b/i.test(row.text)) continue; // summary rows aren't bills
        var uc = cellUnder(row, col.units, 14), units = uc ? pickUnits(uc.text) : null;
        if (units === null || !isNumCell(uc.text)) { misses++; continue; }
        misses = 0;
        var ac = col.amount && cellUnder(row, col.amount, 14), dc = col.demand && cellUnder(row, col.demand, 14);
        var dateCell = col.date && cellUnder(row, col.date, 14);
        var date = dateCell ? toDate(dateCell.text) : null;
        if (!date) for (var k = 0; k < row.cells.length && !date; k++) date = toDate(row.cells[k].text);
        bills.push({
          date: date, units: units,
          amount: ac && ac !== uc && isNumCell(ac.text) ? pickAmount(ac.text) : null,
          maxDemandKw: dc && dc !== uc && dc !== ac && isNumCell(dc.text) ? pickDemand(dc.text) : null
        });
      }
      if (bills.length) return bills;
    }
    return [];
  }

  /* ---------- one document ---------- */

  function parseRows(rows) {
    var all = rows.map(function (r) { return r.text; }).join('\n');
    var out = {
      serviceNo: lookup(rows, L.service, pickService),
      name: lookup(rows, L.name, pickName),
      sanctionedLoadKw: lookup(rows, L.sanctioned, pickLoad),
      phase: null, solarRts: null, bills: [], textLength: all.replace(/\s/g, '').length
    };
    if (!out.serviceNo) { var sm = all.match(/\b\d{2}-\d{3}-\d{3}-\d{3}\b/); if (sm) out.serviceNo = sm[0]; }
    var ph = all.match(/\b(?:phase|ph)\.?\s*[:\-]?\s*(1|3|i{1,3}|single|three)\b/i) || all.match(/\b(1|3|single|three)\s*[- ]?\s*(?:phase|ph)\b/i);
    if (ph) out.phase = /^(3|iii|three)$/i.test(ph[1]) ? 'three' : 'single';
    var rts = all.match(/solar\s*rts\s*[:\-]?\s*(yes|no|y|n)\b/i);
    if (rts) out.solarRts = /^y/i.test(rts[1]);

    var table = readTable(rows);
    if (table.length) out.bills = table;
    else {
      var units = lookup(rows, L.units, pickUnits);
      if (units !== null) {
        var date = lookup(rows, L.date, pickDate);
        if (!date) { var dm = all.match(DATE_RE); date = dm ? toDate(dm[0]) : null; }
        out.bills = [{ date: date, units: units, amount: lookup(rows, L.amount, pickAmount), maxDemandKw: lookup(rows, L.demand, pickDemand) }];
      }
    }
    return out;
  }

  // Several documents (one per uploaded PDF) → one connection and up to 6 bills, oldest first.
  function merge(results, max) {
    max = max || 6;
    var out = { serviceNo: null, name: null, sanctionedLoadKw: null, phase: null, solarRts: null, bills: [] }, seen = {};
    results.forEach(function (r, fi) {
      ['serviceNo', 'name', 'sanctionedLoadKw', 'phase', 'solarRts'].forEach(function (k) { if (r[k] !== null && r[k] !== undefined) out[k] = r[k]; });
      r.bills.forEach(function (b, bi) {
        var key = (b.date || 'f' + fi + 'b' + bi) + '|' + b.units;
        if (!seen[key]) { seen[key] = 1; out.bills.push(Object.assign({ order: fi * 1000 + bi }, b)); }
      });
    });
    var dated = out.bills.every(function (b) { return b.date; });
    out.bills.sort(function (a, b) { return dated ? (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) : a.order - b.order; });
    out.bills = out.bills.slice(-max).map(function (b) { return { date: b.date, units: b.units, amount: b.amount, maxDemandKw: b.maxDemandKw }; });
    return out;
  }

  return { rowsFromItems: rowsFromItems, rowsFromText: rowsFromText, parseRows: parseRows, merge: merge, toDate: toDate, toNum: toNum };
});
