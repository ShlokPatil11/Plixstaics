import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { createWorker } from '../worker/api.js';
const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const server = createServer(async (incoming, outgoing) => {
  try {
    const [template, css, client] = await Promise.all(['web/index.html', 'web/style.css', 'web/app.js'].map(read));
    const worker = createWorker(template.replace('/* STYLES */', css).replace('/* CLIENT */', client));
    const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000);
    const init = { method: incoming.method, headers: incoming.headers };
    if (!['GET', 'HEAD'].includes(incoming.method)) { init.body = Readable.toWeb(incoming); init.duplex = 'half'; }
    const response = await worker.fetch(new Request(new URL(incoming.url, origin), init), process.env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing); else outgoing.end();
  } catch { outgoing.writeHead(500); outgoing.end('Local server error.'); }
});
server.requestTimeout = 300000;
server.listen(Number(process.env.PORT || 3000), '127.0.0.1', () => console.log('PLIX Creative Studio: http://127.0.0.1:' + (process.env.PORT || 3000)));
