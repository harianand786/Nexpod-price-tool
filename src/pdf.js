/* Download the Solar plan sheet as a one-page A4 PDF, with no library.
 *
 *  1. The sheet's HTML and the page's CSS go inside an SVG <foreignObject>, which the browser draws onto a
 *     canvas at 3× (a sharp picture of the page). The Inter font is fetched and embedded, because an SVG
 *     image may not load anything from outside; if that fails, the PDF uses Arial.
 *  2. The canvas becomes a JPEG, and a minimal PDF (catalog, page, image, one draw command) wraps it.
 *
 * The PDF is a picture of the page: it prints and shares like the printed report, but its text can't be
 * selected. If a browser refuses to draw the SVG (some keep the canvas locked), download() rejects and the
 * caller falls back to the print dialog.
 */
window.NexpodPdf = (() => {
  const A4 = { wPt: 595.28, hPt: 841.89, wPx: 794, hPx: 1123 }; // 210 × 297 mm at 72 and 96 dpi
  const SCALE = 3;

  // The page's own CSS (inline in the built file). Cross-origin sheets (Google Fonts) are skipped here.
  function pageCss() {
    let css = '';
    for (const sheet of document.styleSheets) {
      try { for (const rule of sheet.cssRules) css += rule.cssText + '\n'; } catch { /* cross-origin */ }
    }
    return css;
  }

  // Inter, Latin subsets only (₹ is in latin-ext), as data: URLs. Cached after the first download.
  let fontCss = null;
  async function interCss() {
    if (fontCss !== null) return fontCss;
    fontCss = '';
    const link = [...document.querySelectorAll('link[rel=stylesheet]')].find(l => /fonts\.googleapis\.com/.test(l.href));
    if (!link) return fontCss;
    try {
      const text = await (await fetch(link.href)).text();
      const blocks = text.split(/(?=\/\*\s*[\w-]+\s*\*\/)/).filter(b => /^\/\*\s*(latin|latin-ext)\s*\*\//.test(b));
      const out = [];
      for (const block of blocks) {
        let face = block.replace(/^\/\*[^*]*\*\//, '');
        for (const [, url] of face.matchAll(/url\((https:[^)]+)\)/g)) {
          const buf = await (await fetch(url)).arrayBuffer();
          face = face.replace(url, `data:font/woff2;base64,${b64(new Uint8Array(buf))}`);
        }
        out.push(face);
      }
      fontCss = out.join('\n');
    } catch { fontCss = ''; } // offline: Arial
    return fontCss;
  }
  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  // Draw the sheet onto a canvas through an SVG image.
  async function toCanvas(html, wrapClass) {
    const holder = document.createElement('div');
    holder.className = wrapClass;
    holder.innerHTML = html;
    // SVG foreignObject cannot reliably load relative/external image URLs.
    // Embed the report logo before serializing so it appears in downloaded PDFs.
    for (const image of holder.querySelectorAll('img')) {
      const source = image.getAttribute('src') || '';
      if (source.startsWith('data:')) continue;
      const response = await fetch(new URL(source, document.baseURI));
      if (!response.ok) throw new Error('The report logo could not be loaded.');
      const blob = await response.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('The report logo could not be embedded.'));
        reader.readAsDataURL(blob);
      });
      image.setAttribute('src', dataUrl);
    }
    const xhtml = new XMLSerializer().serializeToString(holder); // well-formed: <img/>, escaped text
    const css = (await interCss()) + '\n' + pageCss();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${A4.wPx}" height="${A4.hPx}"><foreignObject x="0" y="0" width="100%" height="100%">`
      + `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${A4.wPx}px;height:${A4.hPx}px;background:#fff"><style>${css.replace(/<\/style/gi, '<\\/style')}</style>${xhtml}</div></foreignObject></svg>`;
    // A data: URL, not a blob: one. Chrome locks (taints) the canvas for a foreignObject SVG loaded from a blob.
    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    {
      const img = new Image();
      img.decoding = 'sync';
      await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('The sheet could not be drawn.')); img.src = url; });
      await new Promise(r => setTimeout(r, 60)); // let embedded fonts and images settle
      const canvas = document.createElement('canvas');
      canvas.width = A4.wPx * SCALE; canvas.height = A4.hPx * SCALE;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    }
  }

  // A one-page PDF around a JPEG (DCTDecode needs no re-encoding).
  function pdfFromJpeg(jpeg, wPx, hPx, title) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let size = 0;
    const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
    const obj = (n, body) => { offsets[n] = size; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
    const esc = t => String(t).replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '');
    const draw = `q ${A4.wPt} 0 0 ${A4.hPt} 0 0 cm /Im0 Do Q`;
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.wPt} ${A4.hPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
    obj(4, () => { put(`<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`); put(jpeg); put('\nendstream'); });
    obj(5, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(6, () => put(`<< /Title (${esc(title)}) /Producer (Nexpod solar calculator) >>`));
    const xref = size;
    put(`xref\n0 7\n0000000000 65535 f \n${offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`);
    put(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  // html: the sheet (report(r)); wrapClass: classes that style it like the screen sheet. Returns the PDF as a Blob
  // (Share PDF hands it to the phone's share sheet; Download PDF saves it).
  async function build(html, title, wrapClass) {
    const canvas = await toCanvas(html, wrapClass);
    const blob = await new Promise((ok, fail) => canvas.toBlob(b => b ? ok(b) : fail(new Error('The sheet could not be saved.')), 'image/jpeg', 0.92));
    return pdfFromJpeg(new Uint8Array(await blob.arrayBuffer()), canvas.width, canvas.height, title);
  }
  function save(pdf, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(pdf); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function download(html, filename, title, wrapClass) { save(await build(html, title, wrapClass), filename); }

  return { build, save, download, pdfFromJpeg };
})();
