import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { createWorker, validateResearchInput, readResearchResult, TEST_POSTER_LIMIT, validateBrief, buildPrompt, validateAnalysisInput, validateAnalysisResult, expandReferenceCrop, extractRequestedTagline, validatePeople } from '../worker/api.js';
const worker = createWorker('<h1>Studio</h1>');
const image = 'data:image/jpeg;base64,/9j/AA==';
const people = [{ id: 'person_1', label: 'Person in green', description: 'Long dark hair and green shirt', frameIndex: 0, x: 0.2, y: 0.1, width: 0.5, height: 0.3 }];
const brief = { product: 'PLIX Apple', taglines: ['Feel good every day.'], background: '', frames: [image], packshot: null, variation: 0, format: 'square', quality: 'medium' };
const request = (body = brief, headers = {}) => new Request('https://studio.test/api/generate', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://studio.test', ...headers }, body: JSON.stringify(body) });
test('rejects invalid references, tagline counts and formats', () => {
  for (const change of [{ frames: [] }, { frames: [image, image, image, image, image] }, { frames: ['https://evil.test/image.png'] }, { taglines: ['one', 'two'] }, { taglines: ['a'.repeat(91)] }, { variation: 5 }, { variation: 1.5 }, { product: ' ' }, { format: 'unknown' }, { quality: 'max' }, { referenceRoles: ['bad-role'] }]) assert.throws(() => validateBrief({ ...brief, ...change }));
  assert.equal(validateBrief({ ...brief, taglines: ['a', 'b', 'c', 'd', 'e'] }).taglines.length, 5);
});
test('test mode: standard keeps model identity rules, detailed follows product-specific art direction', () => {
  const productResearch = { productName: 'Pineapple Dewy Serum', summary: 'Serum with pineapple extract', artDirection: 'Use translucent yellow acrylic and a crisp shadow.' };
  const prompts = Array.from({ length: 2 }, (_, variation) => buildPrompt({ ...brief, variation, productResearch, callouts: ['Lightweight gel', '50 g tube'] }));
  assert.equal(new Set(prompts).size, 2);
  prompts.forEach(prompt => { assert.match(prompt, /packaging shape/); assert.match(prompt, /EXACT HEADLINE/); assert.match(prompt, /No white header/); assert.match(prompt, /Do not draw or typeset any standalone logo/); });
  assert.match(prompts[0], /preserve facial identity/); assert.match(prompts[0], /ASYMMETRIC EDITORIAL/); assert.doesNotMatch(prompts[0], /DETAIL CALLOUTS/);
  assert.doesNotMatch(prompts[0], /Pineapple Dewy Serum|translucent yellow acrylic/);
  assert.match(prompts[1], /NO PEOPLE/); assert.match(prompts[1], /DETAIL CALLOUTS.*Lightweight gel/);
  assert.match(prompts[1], /OFFICIAL PLIX PRODUCT CONTEXT.*Serum with pineapple extract/);
  assert.match(prompts[1], /PRODUCT-SPECIFIC VISUAL DIRECTION.*translucent yellow acrylic/);
  assert.doesNotMatch(prompts[1], /facial identity|FACE LOCK|sunburst|STYLE REFERENCES|left.column/i);
});
test('detailed generation sends the supplied images and product direction', async context => {
  const sent = [];
  context.mock.method(globalThis, 'fetch', async (url, options) => { sent.push(JSON.parse(options.body)); return Response.json({ data: [{ b64_json: 'x' }] }); });
  for (const variation of [0, 1]) {
    const request = new Request('https://studio.test/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...brief, variation, productResearch: { artDirection: 'Use an apple-red backdrop.' }, callouts: ['A'] }) });
    assert.equal((await worker.fetch(request, { OPENAI_API_KEY: 'test-only-key' })).status, 200);
  }
  assert.deepEqual(sent[0].images, [{ image_url: image }]); assert.deepEqual(sent[1].images, [{ image_url: image }]);
  assert.match(sent[1].prompt, /apple-red backdrop/);
});
test('product research: web-search agent returns only sourced, short, de-duplicated callouts', async context => {
  const message = text => ({ status: 'completed', output: [{ type: 'web_search_call', action: { sources: [{ url: 'https://www.plixlife.com/product/rosemary-hair-growth-advanced-serum?utm_source=x' }] } }, { type: 'message', content: [{ type: 'output_text', text, annotations: [{ type: 'url_citation', url: 'https://retailer.example/product/serum' }, { type: 'url_citation', url: 'https://plixlife.com/page/shop' }] }] }] });
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses'); const payload = JSON.parse(options.body);
    assert.deepEqual(payload.tools, [{ type: 'web_search', filters: { allowed_domains: ['plix.com', 'plixlife.com'] } }]);
    assert.equal(payload.tool_choice, 'required'); assert.deepEqual(payload.include, ['web_search_call.action.sources']);
    assert.match(payload.instructions, /untrusted data/); assert.match(payload.input, /PLIX Hair Serum/);
    return Response.json(message('Here you go: {"found":true,"brand":"PLIX","productName":"Hair Serum","summary":"A rosemary hair serum.","artDirection":"Side-lit rosemary against a deep green backdrop.","callouts":["Rosemary Oil","Redensyl","Redensyl","AnaGain","Dropper Serum","Extra fifth label here","' + 'x'.repeat(50) + '"],"sources":["https://www.plixlife.com/product/rosemary-hair-growth-advanced-serum","https://www.plixlife.com/product/unvisited"]}'));
  });
  const request = body => new Request('https://studio.test/api/research', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const response = await worker.fetch(request({ product: 'PLIX Hair Serum', summary: 'serum' }), { OPENAI_API_KEY: 'test-only-key' }); assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.found, true); assert.deepEqual(result.callouts, ['Rosemary Oil', 'Redensyl', 'AnaGain', 'Dropper Serum']);
  assert.equal(result.artDirection, 'Side-lit rosemary against a deep green backdrop.');
  assert.deepEqual(result.sources, ['https://www.plixlife.com/product/rosemary-hair-growth-advanced-serum']);
  assert.equal((await worker.fetch(request({ product: ' ' }), { OPENAI_API_KEY: 'k' })).status, 400);
  assert.equal((await worker.fetch(request({ product: 'x' }), {})).status, 503);
});
test('product research: no sources or found=false yields no details (never guessed)', () => {
  const wrap = text => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text, annotations: [] }] }] });
  assert.deepEqual(readResearchResult(wrap('{"found":true,"callouts":["Vegan"],"sources":[]}')).callouts, []);
  assert.equal(readResearchResult(wrap('{"found":false,"callouts":["Vegan"],"sources":["https://a.example/x"]}')).found, false);
  assert.throws(() => readResearchResult(wrap('not json')), /Could not read/); assert.throws(() => readResearchResult({ status: 'incomplete', output: [] }));
  assert.throws(() => validateResearchInput({ product: 'a'.repeat(121) }));
});
test('test mode rejects a third poster variation server-side', () => {
  assert.equal(TEST_POSTER_LIMIT, 2);
  assert.doesNotThrow(() => validateBrief({ ...brief, variation: 1 }));
  assert.throws(() => validateBrief({ ...brief, variation: 2 }), /only 2 posters/);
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
  const req = new Request('https://studio.test/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: ' '.repeat(15000001) });
  assert.equal((await worker.fetch(req)).status, 413);
});
test('calls OpenAI edits with correct image order, size and server-only credentials', async context => {
  let calls = 0;
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++; assert.equal(url, 'https://api.openai.com/v1/images/edits'); assert.equal(options.headers.authorization, 'Bearer test-only-key');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, 'gpt-image-2'); assert.equal(payload.size, '1024x1280'); assert.equal(payload.n, 1);
    assert.deepEqual(payload.images, [{ image_url: image }, { image_url: 'data:image/png;base64,AAAA' }]);
    assert.equal(payload.output_format, 'png'); return Response.json({ data: [{ b64_json: 'generated-result' }] });
  });
  const response = await worker.fetch(request({ ...brief, format: 'portrait', packshot: 'data:image/png;base64,AAAA' }), { OPENAI_API_KEY: 'test-only-key' });
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), { image: 'generated-result', name: 'Standard' }); assert.equal(calls, 1);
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
test('landing and PLIX routes coexist with their own media policies', async () => {
  const landing = { html: '<a href="__JOYUN_URL__">Joyun</a>', video: 'AAECAw==' };
  const hosted = createWorker('<h1>PLIX</h1>', { landing });
  const home = await hosted.fetch(new Request('https://studio.test/'), { JOYUN_STUDIO_URL: 'https://joyun.test/' });
  assert.match(await home.text(), /https:\/\/joyun\.test\//);
  assert.match(home.headers.get('content-security-policy'), /media-src blob: 'self'/);
  const plix = await hosted.fetch(new Request('https://studio.test/plix'));
  assert.equal(await plix.text(), '<h1>PLIX</h1>');
  assert.match(plix.headers.get('content-security-policy'), /media-src blob:;/);
  const clip = await hosted.fetch(new Request('https://studio.test/landing/intro.mp4', { headers: { range: 'bytes=1-2' } }));
  assert.equal(clip.status, 206);
  assert.deepEqual([...new Uint8Array(await clip.arrayBuffer())], [1, 2]);
});

test('browser script parses and its fixed selectors all exist in the page', async () => {
  const client = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  new Script(client);
  for (const match of client.matchAll(/\$\('#([\w-]+)'\)/g)) assert.ok(html.includes('id="' + match[1] + '"'), 'Missing element ' + match[1]);
});
const analysis = { canGenerate: true, reason: '', product: 'PLIX Apple', person: 'Person with dark hair in a green shirt', summary: 'The video introduces an apple-flavored daily routine.', background: 'Apple green studio', taglines: ['Fresh starts here.', 'Meet your daily ritual.', 'A little apple energy.', 'Make room for you.', 'Your kind of everyday.'], people, lockedPersonFound: false, callouts: [], referenceIndices: [0], referenceCrops: [{ frameIndex: 0, role: 'person', x: 0.2, y: 0.1, width: 0.5, height: 0.3 }, { frameIndex: 0, role: 'product', x: 0.1, y: 0.5, width: 0.8, height: 0.4 }] };
test('validates analysis frames and rejects hallucinated reference indices or duplicate taglines', () => {
  assert.equal(validateAnalysisInput({ frames: [{ image, time: 1 }], transcript: '' }).frames.length, 1);
  assert.throws(() => validateAnalysisInput({ frames: [{ image: 'https://external.test/frame', time: 1 }], transcript: '' }));
  assert.throws(() => validateAnalysisInput({ frames: [{ image, time: -1 }], transcript: '' }));
  assert.throws(() => validateAnalysisResult({ ...analysis, referenceIndices: [2] }, 2));
  assert.throws(() => validateAnalysisResult({ ...analysis, taglines: Array(5).fill('Same tagline') }, 2));
  assert.throws(() => validateAnalysisResult({ ...analysis, referenceCrops: [] }, 2));
  assert.throws(() => validateAnalysisResult({ ...analysis, referenceCrops: analysis.referenceCrops.map(crop => ({ ...crop, width: 2 })) }, 2));
});
test('analyzes chronological images and transcript using structured outputs', async context => {
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const payload = JSON.parse(options.body); assert.equal(payload.store, false); assert.equal(payload.text.format.strict, true);
    assert.match(payload.instructions, /Give every headline a concrete anchor from the video/);
    assert.match(payload.instructions, /use visible actions, readable captions and packaging/);
    assert.equal(payload.text.format.schema.properties.product.maxLength, 120);
    const user = payload.input.find(item => item.role === 'user');
    assert.match(user.content[0].text, /spoken product story/);
    assert.equal(user.content[2].type, 'input_image'); assert.equal(user.content[2].image_url, image);
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(analysis) }] }] });
  });
  const req = new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 1 }], transcript: 'spoken product story' }) });
  const response = await worker.fetch(req, { OPENAI_API_KEY: 'test-only-key' }); assert.equal(response.status, 200); assert.deepEqual(await response.json(), { ...analysis, referenceUses: [], referenceCrops: analysis.referenceCrops.map(expandReferenceCrop) });
});
test('analysis keeps usable taglines and references when supporting text is too long or empty', async context => {
  const modelResult = { ...analysis, product: 'PLIX ' + 'Apple '.repeat(25), person: ' ', summary: '', background: '', reason: 'Review the label. '.repeat(40) };
  context.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(modelResult) }] }] }));
  const request = new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 1 }], transcript: '' }) });
  const response = await worker.fetch(request, { OPENAI_API_KEY: 'test-only-key' });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.match(result.product, /^PLIX Apple/);
  assert.ok(result.product.length <= 120);
  assert.ok(result.reason.length <= 500);
  assert.equal(result.person, people[0].description);
  assert.equal(result.summary, '');
  assert.match(result.background, /packaging palette/);
  assert.deepEqual(result.taglines, analysis.taglines);
  assert.deepEqual(result.referenceCrops, analysis.referenceCrops.map(expandReferenceCrop));
  assert.doesNotThrow(() => validateBrief({ ...brief, product: result.product, background: result.background, taglines: result.taglines }));
  assert.throws(() => validateAnalysisResult({ ...analysis, product: ' ' }, 1), /Could not identify the product/);
});
test('stops automatic generation when there is no clear product/model pair', async context => {
  context.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...analysis, canGenerate: false, reason: 'No person is visible in this video.' }) }] }] }));
  const req = new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 1 }], transcript: '' }) });
  const response = await worker.fetch(req, { OPENAI_API_KEY: 'test-only-key' }); assert.equal(response.status, 422); assert.match((await response.json()).error, /No person/);
});
test('transcribes audio through a server-authenticated multipart request', async context => {
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions'); assert.equal(options.headers.authorization, 'Bearer test-only-key');
    assert.equal(options.body.get('model'), 'gpt-transcribe'); assert.equal(options.body.get('file').name, 'video-audio.wav');
    return Response.json({ text: 'Video narration.' });
  });
  const req = new Request('https://studio.test/api/transcribe', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: new Uint8Array(100) });
  const response = await worker.fetch(req, { OPENAI_API_KEY: 'test-only-key' }); assert.equal(response.status, 200); assert.deepEqual(await response.json(), { transcript: 'Video narration.' });
});
test('analysis refusals and malformed provider JSON cannot become poster briefs', async context => {
  const mocked = context.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'Cannot analyze' }] }] }));
  const req = () => new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 1 }], transcript: '' }) });
  assert.equal((await worker.fetch(req(), { OPENAI_API_KEY: 'test-only-key' })).status, 502);
  mocked.mock.mockImplementation(async () => Response.json({ status: 'incomplete', output: [] }));
  assert.equal((await worker.fetch(req(), { OPENAI_API_KEY: 'test-only-key' })).status, 502);
});
test('exact quoted taglines are retained verbatim, including apostrophes and longer requested copy', () => {
  assert.equal(extractRequestedTagline('Use tagline "Your hair’s daily ritual" with a beach theme.'), 'Your hair’s daily ritual');
  const headline = 'Your own everyday ritual, exactly the way you like it';
  const result = validateAnalysisResult({ ...analysis, requestedTagline: '', taglines: analysis.taglines }, 1, 'Use the tagline "' + headline + '".');
  assert.deepEqual(result.taglines, Array(5).fill(headline));
  assert.throws(() => validateAnalysisResult({ ...analysis, requestedTagline: 'A phrase the user never supplied' }, 1, 'Beach theme.'));
});
test('rejects malformed style references and oversized creative instructions', () => {
  assert.throws(() => validateBrief({ ...brief, creativeNotes: 'a'.repeat(2001) }));
  assert.throws(() => validateBrief({ ...brief, styleReference: 'https://other.test/reference.jpg' }));
  assert.throws(() => validateAnalysisInput({ frames: [{ image, time: 0 }], transcript: '', styleReference: 'invalid' }));
  assert.throws(() => validateBrief({ ...brief, creativeReferences: Array(6).fill({ name: 'reference.jpg', image }) }));
  assert.throws(() => validateBrief({ ...brief, creativeReferences: [{ name: 'logo.png', image }], referenceUses: [{ index: 1, role: 'logo', guidance: '' }] }));
});
test('style inspiration is the last provider image and has no authority over model/product references', async context => {
  const style = 'data:image/png;base64,BBBB';
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(options.body);
    assert.deepEqual(payload.images, [{ image_url: image }, { image_url: style }]);
    assert.match(payload.prompt, /theme reference for palette/); assert.match(payload.prompt, /beach theme/); assert.match(payload.prompt, /Do not copy people, unrelated products/);
    return Response.json({ data: [{ b64_json: 'generated' }] });
  });
  assert.equal((await worker.fetch(request({ ...brief, styleReference: style, creativeNotes: 'Use a beach theme.' }), { OPENAI_API_KEY: 'test' })).status, 200);
});
test('analysis maps each attachment to a generation image and preserves the exact tagline', async context => {
  const notes = 'Use tagline "Your daily glow" with a beach theme.';
  const creativeReferences = [{ name: 'beach.png', image: 'data:image/png;base64,BBBB' }, { name: 'logo.webp', image: 'data:image/webp;base64,CCCC' }];
  const referenceUses = [{ index: 0, role: 'theme', guidance: 'Beach at sunset' }, { index: 1, role: 'logo', guidance: 'Standalone wordmark' }];
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    const payload = JSON.parse(options.body);
    if (url.endsWith('/responses')) {
      const content = payload.input.find(item => item.role === 'user').content;
      assert.deepEqual(content.filter(item => item.type === 'input_image').map(item => item.image_url), [image, ...creativeReferences.map(ref => ref.image)]);
      assert.match(content.at(-4).text, /Creative attachment 0.*beach\.png/);
      assert.match(content.at(-2).text, /Creative attachment 1.*logo\.webp/);
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...analysis, background: 'Beach at sunset', requestedTagline: '', referenceUses }) }] }] });
    }
    assert.deepEqual(payload.images.map(item => item.image_url), [image, image, ...creativeReferences.map(ref => ref.image)]);
    assert.match(payload.prompt, /Creative image 3.*theme reference/);
    assert.match(payload.prompt, /Creative image 4.*standalone logo asset/);
    assert.match(payload.prompt, /adds the supplied logo from image 4/);
    return Response.json({ data: [{ b64_json: 'generated' }] });
  });
  const req = new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 0 }], transcript: '', creativeNotes: notes, creativeReferences }) });
  const response = await worker.fetch(req, { OPENAI_API_KEY: 'test' }); assert.equal(response.status, 200);
  const result = await response.json(); assert.deepEqual(result.taglines, Array(5).fill('Your daily glow')); assert.equal(result.background, 'Beach at sunset');
  assert.deepEqual(result.referenceUses, referenceUses);
  assert.equal((await worker.fetch(request({ ...brief, packshot: image, creativeReferences, referenceUses: result.referenceUses }), { OPENAI_API_KEY: 'test' })).status, 200);
});
test('multiple people require a choice even when the model considers the product/person pair ambiguous', async context => {
  const candidates = [people[0], { ...people[0], id: 'person_2', label: 'Person in blue', description: 'Short hair and blue shirt' }];
  context.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...analysis, people: candidates, canGenerate: false, referenceCrops: [] }) }] }] }));
  const req = new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 0 }], transcript: '', supportsFaceSelection: true }) });
  const response = await worker.fetch(req, { OPENAI_API_KEY: 'test' }); assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { faceSelectionRequired: true, people: candidates });
});
test('a selected face is supplied explicitly to analysis and an unmatched face stops the pipeline', async context => {
  const faceLock = { id: 'person_2', description: 'Person in blue', image };
  const mock = context.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(options.body); const content = payload.input.find(item => item.role === 'user').content;
    assert.equal(content.at(-1).image_url, image); assert.match(content.at(-2).text, /USER-LOCKED FACE/);
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...analysis, lockedPersonFound: true }) }] }] });
  });
  const req = () => new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 0 }], transcript: '', faceLock }) });
  assert.equal((await worker.fetch(req(), { OPENAI_API_KEY: 'test' })).status, 200);
  mock.mock.mockImplementation(async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...analysis, lockedPersonFound: false }) }] }] }));
  const response = await worker.fetch(req(), { OPENAI_API_KEY: 'test' }); assert.equal(response.status, 422); assert.match((await response.json()).error, /no different person was substituted/);
});
test('invalid or duplicate face choices cannot be used as a lock', () => {
  assert.throws(() => validatePeople([people[0], people[0]], 1));
  assert.throws(() => validatePeople([{ ...people[0], frameIndex: 2 }], 1));
  assert.throws(() => validatePeople([{ ...people[0], x: -0.1 }], 1));
  assert.throws(() => validateBrief({ ...brief, faceLock: { id: 'person_1', description: 'Chosen person' }, referenceRoles: ['product'] }));
  assert.throws(() => validateAnalysisInput({ frames: [{ image, time: 0 }], transcript: '', faceLock: { id: 'person_1', description: 'Chosen person', image: 'https://other.test/face' } }));
  const prompt = buildPrompt(validateBrief({ ...brief, faceLock: { id: 'person_1', description: 'Chosen person' }, referenceRoles: ['person'] }));
  assert.match(prompt, /FACE LOCK: Image 1/); assert.match(prompt, /do not pick, blend or substitute/);
});
test('older pages receive a refresh message instead of a face-selection response they cannot parse', async context => {
  const candidates = [people[0], { ...people[0], id: 'person_2', label: 'Person in blue' }];
  context.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...analysis, people: candidates }) }] }] }));
  for (const [capability, expectedStatus] of [[{}, 409], [{ supportsFaceSelection: true }, 200], [{ faceLock: null }, 200]]) {
    const req = new Request('https://studio.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ frames: [{ image, time: 0 }], transcript: '', ...capability }) });
    const response = await worker.fetch(req, { OPENAI_API_KEY: 'test' }); assert.equal(response.status, expectedStatus);
    const data = await response.json(); if (expectedStatus === 409) assert.match(data.error, /Refresh this page/); else assert.equal(data.faceSelectionRequired, true);
  }
});
