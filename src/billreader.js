/*
 * Nexpod Solar Calculator — read bill PDFs in the browser (PDF → positioned text → billparse.js).
 * pdf.js is loaded only when a customer chooses a PDF. Nothing is uploaded: the file is read on their device.
 * Settings (window.NEXPOD_SETTINGS): pdfjsUrl, pdfjsWorkerUrl — default to the copy in vendor/pdfjs/.
 */
(function (root) {
  'use strict';
  var lib = null;
  var MAX_PAGES = 10;

  function load(libUrl, workerUrl) {
    if (!lib) {
      lib = import(libUrl).then(function (m) {
        var sameOrigin = false;
        try { sameOrigin = new URL(workerUrl).origin === root.location.origin; } catch (e) { /* treat as cross-origin */ }
        // Opened from disk (file://) there is no origin to start a worker from: let pdf.js use its built-in fallback.
        var web = /^https?:$/.test(root.location.protocol);
        if (sameOrigin || !web || typeof Worker === 'undefined') m.GlobalWorkerOptions.workerSrc = workerUrl;
        else {
          // Browsers refuse to start a worker straight from another origin (e.g. the CDN the one-file build uses),
          // so start it from a same-origin blob that imports the CDN script.
          var blob = new Blob(['import ' + JSON.stringify(workerUrl) + ';'], { type: 'text/javascript' });
          m.GlobalWorkerOptions.workerPort = new Worker(URL.createObjectURL(blob), { type: 'module' });
        }
        return m;
      });
      lib.catch(function () { lib = null; }); // allow a retry after a network error
    }
    return lib;
  }

  function friendly(err, name) {
    var n = err && err.name;
    if (n === 'PasswordException') return name + ' is password-protected. Open it, save a copy without a password, and try again.';
    if (n === 'InvalidPDFException' || n === 'FormatError') return name + ' isn’t a readable PDF.';
    if (err && err.code === 'LOAD') return 'The PDF reader couldn’t load. Check your connection and try again.';
    return name + ' couldn’t be read (' + (err && err.message || 'unknown error') + ').';
  }

  // → Promise<{ rows, text, pages }>, rows as billparse.rowsFromItems returns them.
  function read(file, opts) {
    var base = (root.document && root.document.baseURI) || '';
    var libUrl = new URL(opts.pdfjsUrl || 'vendor/pdfjs/pdf.min.mjs', base).href;
    var workerUrl = new URL(opts.pdfjsWorkerUrl || 'vendor/pdfjs/pdf.worker.min.mjs', base).href;
    var doc = null, task = null;
    return load(libUrl, workerUrl).catch(function (e) { var x = new Error(e.message); x.code = 'LOAD'; throw x; })
      .then(function (pdfjs) {
        return file.arrayBuffer().then(function (buf) {
          task = pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, enableXfa: false });
          return task.promise;
        });
      })
      .then(function (d) {
        doc = d;
        var items = [], n = Math.min(doc.numPages, MAX_PAGES), chain = Promise.resolve();
        for (var p = 1; p <= n; p++) (function (p) {
          chain = chain.then(function () { return doc.getPage(p); })
            .then(function (page) { return page.getTextContent(); })
            .then(function (tc) {
              // Stack pages top to bottom: page 2's rows come after page 1's.
              tc.items.forEach(function (i) { if (i.str) items.push({ str: i.str, x: i.transform[4], y: i.transform[5] - p * 100000, w: i.width }); });
            });
        })(p);
        return chain.then(function () {
          var rows = root.NexpodBillParse.rowsFromItems(items);
          return { rows: rows, text: rows.map(function (r) { return r.text; }).join('\n'), pages: doc.numPages };
        });
      })
      .then(function (out) { if (task) task.destroy(); return out; },
        function (err) { if (task) task.destroy(); var e = new Error(friendly(err, file.name || 'This file')); e.cause = err; throw e; });
  }

  root.NexpodBillReader = { read: read };
})(typeof self !== 'undefined' ? self : this);
