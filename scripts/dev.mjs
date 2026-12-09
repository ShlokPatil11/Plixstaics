import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { renderPage } from './render-page.mjs';
import { renderLanding } from './render-landing.mjs';
import { createWorker } from '../worker/api.js';
import { createAnimationRoutes } from './lemonpeel.mjs';
const landing = await renderLanding();
const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000);
const canvas = process.env.LEMONPEEL_CANVAS_ID;
const handleAnimation = createAnimationRoutes(canvas, origin);
const server = createServer(async (incoming, outgoing) => {
  try {
    if (await handleAnimation(incoming, outgoing)) return;
    const html = await renderPage();
    const page = canvas ? html.replace('<script>', '<script src="/api/animations/client.js"></script><script>') : html;
    const worker = createWorker(page, { landing, localAnimation: Boolean(canvas) });
    const init = { method: incoming.method, headers: incoming.headers };
    if (!['GET', 'HEAD'].includes(incoming.method)) { init.body = Readable.toWeb(incoming); init.duplex = 'half'; }
    const response = await worker.fetch(new Request(new URL(incoming.url, origin), init), process.env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing); else outgoing.end();
  } catch { outgoing.writeHead(500); outgoing.end('Local server error.'); }
});
server.requestTimeout = 300000;
server.listen(Number(process.env.PORT || 3000), '127.0.0.1', () => console.log('AI Studio: http://127.0.0.1:' + (process.env.PORT || 3000)));
