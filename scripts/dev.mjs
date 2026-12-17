import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { parseEnv } from 'node:util';
import { renderPage } from './render-page.mjs';
import { renderLanding } from './render-landing.mjs';
import { createWorker } from '../worker/api.js';
import { createAnimationRoutes } from './lemonpeel.mjs';
import { createLemonPeelGeneration } from './lemonpeel-generation.mjs';

const sharedEnvPath = new URL('../joyun_static/.env', import.meta.url);
const hosted = process.argv.includes('--hosted') || process.env.RENDER === 'true';
const sharedEnv = !hosted && existsSync(sharedEnvPath) ? parseEnv(readFileSync(sharedEnvPath, 'utf8')) : {};
// Joyun's PORT belongs to its own server. PLIX has a separate listener.
delete sharedEnv.PORT;
const env = { ...sharedEnv, ...process.env };
const port = Number(env.PORT || (hosted ? 10000 : 3000));
const landing = await renderLanding();
const publicUrl = hosted ? new URL(env.PUBLIC_ORIGIN || env.RENDER_EXTERNAL_URL) : null;
if (publicUrl && (publicUrl.protocol !== 'https:' || publicUrl.href !== publicUrl.origin + '/')) {
  throw new Error('PUBLIC_ORIGIN must be an HTTPS origin with no path or credentials.');
}
const origin = publicUrl?.origin || 'http://127.0.0.1:' + port;
const authenticate = hosted ? (await import('./google-auth.mjs')).createGoogleAuth(env, origin) : null;
const handleJoyun = hosted ? (await import('../joyun_static/server.js')).default : null;
if (hosted) {
  env.JOYUN_STUDIO_URL = '/joyun/';
  landing.html = landing.html.replace('</nav>', '<a href="/auth/logout">Sign out</a></nav>');
}
const canvas = !hosted && env.LEMONPEEL_CANVAS_ID;
const generation = hosted && env.LEMONPEEL_API_KEY?.trim()
  ? createLemonPeelGeneration({
    apiKey: env.LEMONPEEL_API_KEY.trim(), modelId: env.LEMONPEEL_MODEL_ID?.trim() || '1073', origin,
  })
  : null;
const handleAnimation = createAnimationRoutes(canvas, origin, generation);
const server = createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, origin);
    if (hosted) {
      if (url.origin !== origin || !incoming.url.startsWith('/') || url.pathname.includes('//')) {
        outgoing.writeHead(400).end('Invalid request target.');
        return;
      }
      if (url.pathname === '/health' && ['GET', 'HEAD'].includes(incoming.method)) {
        outgoing.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('ok');
        return;
      }
      if (generation?.serveInput(incoming, outgoing, url)) return;
      const user = await authenticate(incoming, outgoing, url);
      if (!user) return;
      if (generation && await handleAnimation(incoming, outgoing, user.sub)) return;
      if (url.pathname === '/joyun') {
        outgoing.writeHead(308, { location: '/joyun/' + url.search }).end();
        return;
      }
      if (url.pathname.startsWith('/joyun/')) {
        incoming.url = url.pathname.slice('/joyun'.length) + url.search;
        if (generation && await handleAnimation(incoming, outgoing, user.sub)) return;
        await handleJoyun(incoming, outgoing, user.sub);
        return;
      }
    }
    if (!hosted && await handleAnimation(incoming, outgoing)) return;
    const html = await renderPage();
    const animationEnabled = Boolean(canvas || generation);
    const page = animationEnabled ? html.replace('<script>', '<script src="/api/animations/client.js"></script><script>') : html;
    const worker = createWorker(page, { landing, localAnimation: animationEnabled });
    const init = { method: incoming.method, headers: incoming.headers };
    if (!['GET', 'HEAD'].includes(incoming.method)) { init.body = Readable.toWeb(incoming); init.duplex = 'half'; }
    const response = await worker.fetch(new Request(url, init), env);
    if (hosted) {
      response.headers.set('cache-control', 'private, no-store');
      response.headers.set('referrer-policy', 'no-referrer');
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing); else outgoing.end();
  } catch (error) {
    console.error('Studio request failed:', error.name);
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(500).end('Studio server error.');
  }
});
server.requestTimeout = 300000;
server.listen(port, hosted ? '0.0.0.0' : '127.0.0.1', () => console.log('AI Studio: ' + origin));
