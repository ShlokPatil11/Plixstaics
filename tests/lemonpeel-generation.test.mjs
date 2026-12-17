import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createAnimationRoutes } from '../scripts/lemonpeel.mjs';
import { createLemonPeelGeneration } from '../scripts/lemonpeel-generation.mjs';

const origin = 'https://studio.example';
const model = {
  type: 'video',
  inputs: { images: { mode: 'start_frame', min: 1, max: 1 } },
  settings: [
    { key: 'duration', default: '8', options: [{ value: '5', label: '5 sec' }] },
    { key: 'resolution', default: '768P' },
    { key: 'enable_safety_checker', default: true },
  ],
};

function inputRequest(generation, url, method = 'GET') {
  const response = {
    writeHead(status, headers) { this.status = status; this.headers = headers; return this; },
    end(body) { this.body = body; },
  };
  assert.equal(generation.serveInput({ method }, response, new URL(url)), true);
  return response;
}

test('estimates before starting, retries with the same reference, and limits access to the input link', async () => {
  const writes = [];
  const poster = Buffer.from('poster');
  const generation = createLemonPeelGeneration({
    apiKey: 'fixture-key', modelId: '1073', origin,
    fetchApi: async (url, request) => {
      assert.equal(request.headers.authorization, 'Bearer fixture-key');
      assert.equal(request.redirect, 'error');
      const path = new URL(url).pathname;
      if (path.endsWith('/models/1073')) return Response.json(model);
      if (path.endsWith('/estimate')) {
        const { settings } = JSON.parse(request.body);
        assert.deepEqual(settings, { duration: '5', resolution: '768P', enable_safety_checker: true });
        return Response.json({ credits: 40, settings });
      }
      if (path.endsWith('/runs')) {
        const body = JSON.parse(request.body);
        writes.push(body);
        const link = new URL(body.start_frame);
        assert.equal(link.origin, origin);
        assert.match(link.pathname, /^\/animation-input\/[\w-]{43}\.png$/);
        assert.deepEqual(inputRequest(generation, link).body, poster);
        assert.equal(inputRequest(generation, link, 'HEAD').body, undefined);
        assert.equal(inputRequest(generation, link, 'POST').status, 404);
        assert.equal(inputRequest(generation, origin + '/animation-input/invalid.png').status, 404);
        if (writes.length === 1) throw new Error('Timeout after submission');
        return Response.json({ id: 'run-1', status: 'queued' }, { status: 200 });
      }
      assert.equal(path, '/api/v1/model-runs/run-1');
      return Response.json({ status: 'completed', outputs: [{ type: 'video', url: 'https://cdn.lemonpeel.ai/video.mp4' }] });
    },
  });

  const quote = await generation.quote();
  assert.equal(quote.credits, 40);
  assert.deepEqual(writes, []);
  const job = { ...quote, id: 'local-job', poster };
  assert.equal(await generation.start(job, 'Animate the background'), 'run-1');
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[0].client_reference, 'studio-local-job');
  assert.equal((await generation.status('run-1')).status, 'completed');
  generation.release(job);
  assert.equal(inputRequest(generation, writes[0].start_frame).status, 404);
});

test('surfaces Model API enablement failures without returning provider text', async () => {
  const generation = createLemonPeelGeneration({
    apiKey: 'fixture-key', modelId: '1073', origin,
    fetchApi: async () => Response.json({
      error: { code: 'feature_not_enabled', message: 'Internal provider text' },
    }, { status: 403 }),
  });
  await assert.rejects(generation.quote(), { message: 'Enable Model API in your LemonPeel organization.' });
});

test('a different signed-in user cannot read, start, or download a hosted animation job', async () => {
  const generation = {
    quote: async () => ({ credits: 40 }),
    release() {},
    start() { assert.fail('No paid run should be started.'); },
  };
  const handle = createAnimationRoutes(null, origin, generation);
  async function request(url, owner, { method = 'GET', contentType, body } = {}) {
    const incoming = Readable.from(body ? [body] : []);
    Object.assign(incoming, { url, method, headers: { 'content-type': contentType } });
    const response = {
      writeHead(status) { this.status = status; return this; },
      end(value) { this.data = JSON.parse(value); },
    };
    assert.equal(await handle(incoming, response, owner), true);
    return response;
  }

  const initial = await request('/api/animations', 'alice', {
    method: 'POST', contentType: 'image/png', body: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  assert.equal(initial.status, 202);
  const jobUrl = '/api/animations/' + initial.data.id;
  assert.equal((await request(jobUrl, 'alice')).status, 200);
  assert.equal((await request(jobUrl, 'bob')).status, 404);
  assert.equal((await request(jobUrl, 'bob', { method: 'POST', contentType: 'application/json' })).status, 404);
  assert.equal((await request(jobUrl + '/video', 'bob')).status, 404);
  assert.equal((await request(jobUrl + '/gif', 'bob')).status, 404);
});
