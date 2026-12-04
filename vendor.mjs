// Copy browser libraries from node_modules into src/vendor/. Runs after `npm install`.
// The copied files are served with the page, so the hosted site needs no npm.
//   pdf.js  reads bill PDFs in the browser
//   GSAP    animates the vehicle and appliance pickers (free "standard" licence: https://gsap.com/standard-license)
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

function copy(pkg, dir, files, licence) { // licence: a file in the package, or text when the package ships none
  const from = new URL(`./node_modules/${pkg}/`, import.meta.url);
  const to = new URL(`./src/vendor/${dir}/`, import.meta.url);
  const { version } = JSON.parse(readFileSync(new URL('package.json', from), 'utf8'));
  mkdirSync(to, { recursive: true });
  for (const [src, dest] of files) copyFileSync(new URL(src, from), new URL(dest, to));
  if (licence.includes(' ')) writeFileSync(new URL('LICENSE', to), licence + '\n');
  else copyFileSync(new URL(licence, from), new URL('LICENSE', to));
  writeFileSync(new URL('VERSION', to), version + '\n');
  console.log(`${pkg} ${version} → src/vendor/${dir}/`);
}
copy('pdfjs-dist', 'pdfjs', [['build/pdf.min.mjs', 'pdf.min.mjs'], ['build/pdf.worker.min.mjs', 'pdf.worker.min.mjs']], 'LICENSE');
copy('gsap', 'gsap', [['dist/gsap.min.js', 'gsap.min.js'], ['dist/ScrollToPlugin.min.js', 'ScrollToPlugin.min.js']], 'GSAP by GreenSock (Webflow). Free to use under the GSAP standard "no charge" licence: https://gsap.com/standard-license');
