import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { parseEnv } from 'node:util';
import { renderPage } from './render-page.mjs';
import { renderLanding } from './render-landing.mjs';
import { createWorker } from '../worker/api.js';
import { createAnimationRoutes } from './lemonpeel.mjs';

const sharedEnvPath = new URL('../joyun_static/.env', import.meta.url);
const sharedEnv = existsSync(sharedEnvPath) ? parseEnv(readFileSync(sharedEnvPath, 'utf8')) : {};
// Joyun's PORT belongs to its own server. PLIX has a separate listener.
delete sharedEnv.PORT;
const env = { ...sharedEnv, ...process.env };
const port = Number(env.PORT || 3000);
const landing = await renderLanding();
const origin = 'http://127.0.0.1:' + port;
const canvas = env.LEMONPEEL_CANVAS_ID;
const handleAnimation = createAnimationRoutes(canvas, origin);
const server = createServer(async (incoming, outgoing) => {
  try {
    if (await handleAnimation(incoming, outgoing)) return;
    const html = await renderPage();
    const page = canvas ? html.replace('<script>', '<script src="/api/animations/client.js"></script><script>') : html;
    const worker = createWorker(page, { landing, localAnimation: Boolean(canvas) });
    const init = { method: incoming.method, headers: incoming.headers };
    if (!['GET', 'HEAD'].includes(incoming.method)) { init.body = Readable.toWeb(incoming); init.duplex = 'half'; }
    const response = await worker.fetch(new Request(new URL(incoming.url, origin), init), env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing); else outgoing.end();
  } catch { outgoing.writeHead(500); outgoing.end('Local server error.'); }
});
server.requestTimeout = 300000;
server.listen(port, '127.0.0.1', () => console.log('AI Studio: ' + origin));
