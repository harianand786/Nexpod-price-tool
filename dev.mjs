// Local dev server for src/ with auto-reload on save. No dependencies.
// Usage: npm run dev   (PORT=4000 npm run dev to change the port)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./src/', import.meta.url));
const port = Number(process.env.PORT) || 5173;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
};
const reloadSnippet = `<script>new EventSource('/__reload').onmessage=()=>location.reload()</script>`;
const clients = new Set();

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);

  if (path === '/__reload') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': connected\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  let file = normalize(join(root, path));
  if (!file.startsWith(root.replace(/[\\/]$/, '') + sep) && file + sep !== root) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    let body = await readFile(file);
    const type = types[extname(file).toLowerCase()] || 'application/octet-stream';
    if (type.startsWith('text/html')) body = body.toString('utf8').replace('</body>', reloadSnippet + '</body>');
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found: ' + path);
  }
}).listen(port, () => {
  console.log(`NexPoD Solar Calculator → http://localhost:${port}/`);
  console.log('Watching src/ — the page reloads when you save. Ctrl+C to stop.');
});

let timer;
watch(root, { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => { for (const c of clients) c.write('data: reload\n\n'); }, 80);
});
