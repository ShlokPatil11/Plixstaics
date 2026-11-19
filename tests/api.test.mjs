import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { createWorker, validateBrief, buildPrompt } from '../worker/api.js';
const worker = createWorker('<h1>Studio</h1>');
const image = 'data:image/jpeg;base64,/9j/AA==';
const brief = { product: 'PLIX Apple', taglines: ['Feel good every day.'], background: '', frames: [image], packshot: null, variation: 0, format: 'square', quality: 'medium' };
const request = (body = brief, headers = {}) => new Request('https://studio.test/api/generate', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://studio.test', ...headers }, body: JSON.stringify(body) });
test('rejects invalid references, tagline counts and formats', () => {
  for (const change of [{ frames: [] }, { frames: [image, image, image, image] }, { frames: ['https://evil.test/image.png'] }, { taglines: ['one', 'two'] }, { taglines: ['a'.repeat(91)] }, { variation: 5 }, { variation: 1.5 }, { product: ' ' }, { format: 'unknown' }, { quality: 'max' }]) assert.throws(() => validateBrief({ ...brief, ...change }));
  assert.equal(validateBrief({ ...brief, taglines: ['a', 'b', 'c', 'd', 'e'] }).taglines.length, 5);
});
test('five distinct art directions preserve identity and packaging instructions', () => {
  const prompts = Array.from({ length: 5 }, (_, variation) => buildPrompt({ ...brief, variation }));
  assert.equal(new Set(prompts).size, 5);
  prompts.forEach(prompt => { assert.match(prompt, /preserve facial identity/); assert.match(prompt, /packaging shape/); assert.match(prompt, /top 28 percent/); });
});
test('status never exposes the API key', async () => {
  const response = await worker.fetch(new Request('https://studio.test/api/status'), { OPENAI_API_KEY: 'secret' });
  assert.deepEqual(await response.json(), { configured: true });
  const missing = await worker.fetch(new Request('https://studio.test/api/status'));
  assert.deepEqual(await missing.json(), { configured: false });
});
test('missing configuration returns an actionable error', async () => {
  const response = await worker.fetch(request()); assert.equal(response.status, 503); assert.match((await response.json()).error, /OPENAI_API_KEY/);
});
test('rejects cross-origin requests and non-JSON bodies', async () => {
  assert.equal((await worker.fetch(request(brief, { origin: 'https://other.test' }))).status, 403);
  assert.equal((await worker.fetch(request(brief, { 'content-type': 'text/plain' }))).status, 415);
  assert.equal((await worker.fetch(new Request('https://studio.test/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }))).status, 400);
});
test('limits request bodies before calling the provider', async () => {
  const req = new Request('https://studio.test/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: ' '.repeat(9500001) });
  assert.equal((await worker.fetch(req)).status, 413);
});
test('calls OpenAI edits with correct image order, size and server-only credentials', async context => {
  let calls = 0;
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++; assert.equal(url, 'https://api.openai.com/v1/images/edits'); assert.equal(options.headers.authorization, 'Bearer test-only-key');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'gpt-image-2.5-sunburst'); assert.equal(payload.size, '1024x1280'); assert.equal(payload.n, 1);
    assert.deepEqual(payload.images, [{ image_url: image }, { image_url: 'data:image/png;base64,AAAA' }]);
    assert.equal(payload.output_format, 'png'); return Response.json({ data: [{ b64_json: 'generated-result' }] });
  });
  const response = await worker.fetch(request({ ...brief, format: 'portrait', packshot: 'data:image/png;base64,AAAA' }), { OPENAI_API_KEY: 'test-only-key' });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { image: 'generated-result', name: 'Fresh focus' }); assert.equal(calls, 1);
});
test('provider errors are sanitized and rate limits remain retryable', async context => {
  context.mock.method(globalThis, 'fetch', async () => Response.json({ error: { message: 'account-specific-secret' } }, { status: 429 }));
  const response = await worker.fetch(request(), { OPENAI_API_KEY: 'test-only-key' });
  assert.equal(response.status, 429); const data = await response.text(); assert.match(data, /billing limit/); assert.doesNotMatch(data, /account-specific-secret/);
});
test('empty provider result and timeout produce useful errors', async context => {
  const mocked = context.mock.method(globalThis, 'fetch', async () => Response.json({ data: [] }));
  assert.equal((await worker.fetch(request(), { OPENAI_API_KEY: 'test-only-key' })).status, 502);
  mocked.mock.mockImplementation(async () => { throw new DOMException('timed out', 'TimeoutError'); });
  assert.equal((await worker.fetch(request(), { OPENAI_API_KEY: 'test-only-key' })).status, 504);
});
test('HTML route, HEAD and unknown routes', async () => {
  const page = await worker.fetch(new Request('https://studio.test/')); assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /object-src 'none'/);
  assert.equal(await (await worker.fetch(new Request('https://studio.test/', { method: 'HEAD' }))).text(), '');
  assert.equal((await worker.fetch(new Request('https://studio.test/unknown'))).status, 404);
});
test('browser script parses and its fixed selectors all exist in the page', async () => {
  const client = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  new Script(client);
  for (const match of client.matchAll(/\$\('#([\w-]+)'\)/g)) assert.ok(html.includes('id="' + match[1] + '"'), 'Missing element ' + match[1]);
});
