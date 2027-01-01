// Lokal testserver: node tests/dev-server.mjs [antal dagar demodata]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fakeApi } from './fake-sheet.mjs';
import { START, addDays, target } from '../docs/rules.js';

const demo = Number(process.argv[2] || 0);
const skew = demo ? Date.parse(addDays(START, demo) + 'T17:00:00Z') - Date.now() : 0; // låtsas att det är demodagen
const api = fakeApi(skew);
if (demo) {
  ['Anna', 'Bo'].forEach((name, i) => api.post({ key: api.keys[i], action: 'rename', name }));
  for (let i = 0; i < demo; i++) for (const p of ['1', '2']) {
    const d = addDays(START, i), r = Math.abs(Math.sin(i * 7 + p * 3));
    if (r < .12) continue;
    const count = r < .25 ? 30 : r > .8 ? target(d) + 40 : target(d);
    api.sheets.Reggningar.cells.push([randomUUID(), p, d, String(count), `${d}T${String(6 + Math.floor(r * 15)).padStart(2, '0')}:10:00Z`, '']);
  }
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
createServer(async (q, r) => {
  const path = new URL(q.url, 'http://x').pathname;
  if (path === '/api') { let b = ''; for await (const c of q) b += c; await new Promise(f => setTimeout(f, 400)); return r.end(api.raw(b)); }
  if (path === '/config.js') { r.setHeader('content-type', types['.js']); return r.end("export const API_URL='/api';"); }
  try {
    const f = normalize(path === '/' ? '/index.html' : path);
    const body = await readFile(new URL('../docs' + f.replaceAll('\\', '/'), import.meta.url));
    if (demo && f.endsWith('app.js')) {
      r.setHeader('content-type', types['.js']);
      return r.end(`const Real=Date;globalThis.Date=class extends Real{constructor(...a){super(...(a.length?a:[Real.now()+${skew}]))}static now(){return Real.now()+${skew}}};\n` + body);
    }
    r.setHeader('content-type', types[extname(f)] || 'text/plain'); r.end(body);
  } catch { r.statusCode = 404; r.end(); }
}).listen(process.env.PORT || 5178, '127.0.0.1', () => api.keys.forEach(k => console.log('http://localhost:' + (process.env.PORT || 5178) + '/#' + k)));
