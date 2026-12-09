// Inline src/ into one self-contained HTML file: dist/nexpod-solar-calculator.html
// CSS, scripts, the logo and the favicon are all embedded, so the file works on its own.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const src = f => readFileSync(new URL('./src/' + f, import.meta.url), 'utf8');
const dataUri = (f, type) => `data:${type};base64,` + readFileSync(new URL('./src/' + f, import.meta.url)).toString('base64');

let html = src('index.html')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${src('styles.css')}</style>`);
// Scripts are inlined, GSAP included (picker animations; small, and the page still works without it).
// "</script" inside a script would end the tag early, so it is written as "<\/script".
for (const f of ['vendor/gsap/gsap.min.js', 'config.js', 'engine.js', 'api.js', 'pdf.js', 'app.js'])
  html = html.replace(`<script src="${f}"></script>`, () => `<script>\n${src(f).replace(/<\/script/gi, '<\\/script')}</script>`);
if (html.includes('<script src="')) throw new Error('build: a script was not inlined');

const logo = dataUri('assets/nexpod-logo.png', 'image/png');
const logoDark = dataUri('assets/nexpod-logo-dark.png', 'image/png');
const icon = dataUri('assets/favicon.svg', 'image/svg+xml');
const carSilhouettes = dataUri('assets/ev/car-silhouettes.png', 'image/png');
const bikeSilhouettes = dataUri('assets/ev/bike-silhouettes.png', 'image/png');
html = html.replaceAll('src="assets/nexpod-logo.png"', () => `src="${logo}"`)
  .replaceAll('src="assets/nexpod-logo-dark.png"', () => `src="${logoDark}"`)
  .replaceAll('href="assets/favicon.svg"', () => `href="${icon}"`)
  .replaceAll('assets/ev/car-silhouettes.png', () => carSilhouettes)
  .replaceAll('assets/ev/bike-silhouettes.png', () => bikeSilhouettes);
if (/['"]assets\//.test(html)) throw new Error('build: an assets/ reference was not inlined');

mkdirSync(new URL('./dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('./dist/nexpod-solar-calculator.html', import.meta.url), html);
console.log('dist/nexpod-solar-calculator.html', (html.length / 1024).toFixed(1) + ' KB');

// The calculator's share links open plan.html beside it. Bundle that replay
// page too so the published dist folder works without separate source files.
let shared = src('plan.html')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${src('styles.css')}</style>`);
for (const f of ['api.js', 'plan.js'])
  shared = shared.replace(`<script src="${f}"></script>`, () => `<script>\n${src(f).replace(/<\/script/gi, '<\\/script')}</script>`);
shared = shared.replaceAll('href="assets/favicon.svg"', () => `href="${icon}"`)
  .replaceAll('assets/ev/car-silhouettes.png', () => carSilhouettes)
  .replaceAll('assets/ev/bike-silhouettes.png', () => bikeSilhouettes);
if (shared.includes('<script src="') || /['"]assets\//.test(shared)) throw new Error('build: shared plan page has an unresolved asset');
writeFileSync(new URL('./dist/plan.html', import.meta.url), shared);
console.log('dist/plan.html', (shared.length / 1024).toFixed(1) + ' KB');
