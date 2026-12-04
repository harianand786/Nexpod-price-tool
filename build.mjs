// Inline src/ into one self-contained HTML file: dist/nexpod-solar-calculator.html
// CSS, scripts, the logo and the favicon are all embedded, so the file works on its own.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const src = f => readFileSync(new URL('./src/' + f, import.meta.url), 'utf8');
const dataUri = (f, type) => `data:${type};base64,` + readFileSync(new URL('./src/' + f, import.meta.url)).toString('base64');

let html = src('index.html')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${src('styles.css')}</style>`);
// Scripts are inlined, GSAP included (picker animations; small, and the page still works without it).
// "</script" inside a script would end the tag early, so it is written as "<\/script".
for (const f of ['vendor/gsap/gsap.min.js', 'vendor/gsap/ScrollToPlugin.min.js', 'config.js', 'engine.js', 'api.js', 'app.js'])
  html = html.replace(`<script src="${f}"></script>`, () => `<script>\n${src(f).replace(/<\/script/gi, '<\\/script')}</script>`);
if (html.includes('<script src="')) throw new Error('build: a script was not inlined');

const logo = dataUri('assets/nexpod-logo.png', 'image/png');
const logoDark = dataUri('assets/nexpod-logo-dark.png', 'image/png');
const icon = dataUri('assets/favicon.svg', 'image/svg+xml');
html = html.replaceAll('src="assets/nexpod-logo.png"', () => `src="${logo}"`)
  .replaceAll('src="assets/nexpod-logo-dark.png"', () => `src="${logoDark}"`)
  .replaceAll('href="assets/favicon.svg"', () => `href="${icon}"`);
// Vehicle and appliance photos named in config.js (under assets/ev/ and assets/appliances/) are embedded too
const types = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };
html = html.replace(/(['"])(assets\/(?:ev|appliances)\/[\w.-]+\.(png|jpe?g|webp|svg))\1/gi, (m, q, f, ext) => q + dataUri(f, types[ext.toLowerCase()]) + q);
if (/['"]assets\//.test(html)) throw new Error('build: an assets/ reference was not inlined');

mkdirSync(new URL('./dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('./dist/nexpod-solar-calculator.html', import.meta.url), html);
console.log('dist/nexpod-solar-calculator.html', (html.length / 1024).toFixed(1) + ' KB');
