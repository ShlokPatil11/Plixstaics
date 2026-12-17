import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise browser orchestration with deterministic video, audio and canvas adapters.
// Actual media decoding and visual quality still require a browser and real video.
async function browserHarness({ analysisFails = false, audioFails = false, creativeNotes = '', referenceGroups = [], multiplePeople = false, faceMatchFails = false, analysisOverride = null, idb = undefined, upload = true, researchOverride = null } = {}) {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const source = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
  const calls = []; const drawnText = []; const logoDraws = []; const elements = new Map(); let blobId = 0;
  class Element {
    constructor(tag = 'div') { this.tag = tag; this.children = []; this.style = {}; this.value = ''; this.hidden = false; this.listeners = new Map(); this.classList = { add() {}, remove() {}, toggle() {} }; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this[key] = value; }
    addEventListener(name, callback) { if (!this.listeners.has(name)) this.listeners.set(name, new Set()); this.listeners.get(name).add(callback); }
    removeEventListener(name, callback) { this.listeners.get(name)?.delete(callback); }
    dispatch(name) { for (const callback of [...(this.listeners.get(name) || [])]) callback({}); }
    showModal() { this.open = true; }
    close() { this.open = false; }
    remove() {}
    click() { this.onclick?.(); }
    load() { queueMicrotask(() => this.dispatch('loadeddata')); }
    get currentTime() { return this.time || 0; }
    set currentTime(value) { this.time = value; queueMicrotask(() => this.dispatch('seeked')); }
    getContext() { return { font: '', drawImage(image, ...args) { if (args.length === 8) logoDraws.push(image.src); }, fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }), measureText: text => ({ width: text.length * 24 }), fillText: text => drawnText.push(text) }; }
    toDataURL(type) { return 'data:' + type + ';base64,AAAA'; }
    toBlob(callback) { callback(new Blob(['poster'], { type: 'image/png' })); }
  }
  for (const match of html.matchAll(/id="([\w-]+)"/g)) elements.set('#' + match[1], new Element());
  elements.get('#format').value = 'square'; elements.get('#quality').value = 'medium';
  Object.assign(elements.get('#video'), { duration: 12, videoWidth: 720, videoHeight: 1280, readyState: 4, seeking: false });
  const analysis = { product: 'PLIX Apple', person: 'Person in green holding the bottle', summary: 'An apple-inspired daily routine.', background: 'Apple green', reason: '', referenceIndices: [2, 7], referenceCrops: [{ frameIndex: 2, role: 'person', x: 0.2, y: 0.1, width: 0.6, height: 0.4 }, { frameIndex: 7, role: 'product', x: 0.1, y: 0.5, width: 0.8, height: 0.4 }], taglines: ['Fresh starts here.', 'Make it your ritual.', 'Your apple moment.', 'A brighter everyday.', 'A little time for you.'] };
  const candidates = [{ id: 'person_1', label: 'Person in green', description: 'Long dark hair, green shirt', frameIndex: 2, x: 0.2, y: 0.1, width: 0.6, height: 0.4 }, { id: 'person_2', label: 'Person in blue', description: 'Short hair, blue shirt', frameIndex: 6, x: 0.1, y: 0.2, width: 0.5, height: 0.4 }];
  analysis.people = [candidates[0]];
  const document = { querySelector: selector => elements.get(selector), querySelectorAll: () => [...elements.values()], createElement: tag => new Element(tag), body: new Element('body') };
  const fetch = async (path, options) => {
    calls.push({ path, options });
    if (path === '/api/status') return Response.json({ configured: true });
    if (path === '/api/transcribe') { if (audioFails) return Response.json({ error: 'Audio decoding failed.' }, { status: 502 }); return Response.json({ transcript: 'This is the video narration.' }); }
    if (path === '/api/analyze') {
      if (analysisFails) return Response.json({ error: 'No clear product is visible.' }, { status: 422 });
      if (analysisOverride) return Response.json(analysisOverride);
      const body = JSON.parse(options.body);
      if (multiplePeople && !body.faceLock) return Response.json({ faceSelectionRequired: true, people: candidates });
      if (body.faceLock && faceMatchFails) return Response.json({ error: 'The selected person could not be matched. No other person substituted.' }, { status: 422 });
      const tagline = body.creativeNotes?.match(/tagline\s*"([^"]+)"/i)?.[1];
      const referenceUses = body.creativeReferences.map((ref, index) => ({ index, role: ref.name === 'logo.png' ? 'logo' : 'theme', guidance: '' }));
      return Response.json({ ...analysis, referenceUses, ...(tagline ? { requestedTagline: tagline, taglines: Array(5).fill(tagline) } : {}) });
    }
    if (path === '/api/research') return researchOverride ? researchOverride(JSON.parse(options.body)) : Response.json({ found: true, productName: 'Apple Cider Vinegar Effervescent', summary: 'Apple cider vinegar in an effervescent tablet.', artDirection: 'Use a crisp red palette and a sparkling drink beside the tube.', callouts: ['Apple Cider Vinegar', 'Effervescent Tablets'], sources: ['https://www.plixlife.com/product/apple-cider-vinegar'] });
    return Response.json({ image: 'AAAA' });
  };
  class FakeImage { constructor() { this.naturalWidth = 720; this.naturalHeight = 1280; } async decode() {} }
  class FakeAudioContext { async decodeAudioData() { return { length: 100, numberOfChannels: 1, getChannelData: () => new Float32Array(100).fill(0.2) }; } }
  runInNewContext(source, { indexedDB: idb, document, window: { addEventListener() {} }, fetch, Image: FakeImage, OfflineAudioContext: FakeAudioContext, URL: { createObjectURL: () => 'blob:poster-' + ++blobId, revokeObjectURL() {} }, Blob, AbortSignal, setTimeout, clearTimeout, queueMicrotask });
  await new Promise(resolve => setTimeout(resolve, idb ? 60 : 0)); // restore + connection check
  elements.get('#creative-notes').value = creativeNotes;
  for (const names of referenceGroups) await elements.get('#creative-references').onchange({ target: { files: names.map(name => ({ type: 'image/png', size: 100, name })) } });
  const file = { type: 'video/mp4', size: 1024, name: 'campaign.mp4', arrayBuffer: async () => new ArrayBuffer(10) };
  if (upload) await elements.get('#video-file').onchange({ target: { files: [file] } });
  return { elements, calls, drawnText, logoDraws, analysis };
}
// Minimal in-memory IndexedDB (open / get / put / delete) so the real save and restore code paths run.
function fakeIndexedDB() {
  const data = new Map();
  const later = work => setImmediate(work);
  return {
    data,
    open() {
      const request = {};
      later(() => {
        request.result = { close() {}, createObjectStore() {}, transaction() {
          const tx = {};
          const done = () => later(() => tx.oncomplete?.());
          tx.objectStore = () => ({
            get(key) { const req = {}; later(() => { req.result = data.get(key); tx.oncomplete?.(); }); return req; },
            put(value, key) { data.set(key, value); done(); return {}; },
            delete(key) { data.delete(key); done(); return {}; },
          });
          return tx;
        } };
        request.onupgradeneeded?.(); request.onsuccess?.();
      });
      return request;
    },
  };
}
test('a finished session is stored and restored after a reload (studio switch) without calling OpenAI', async () => {
  const idb = fakeIndexedDB();
  const first = await browserHarness({ idb });
  assert.equal(first.elements.get('#result-count').textContent, '2 / 2 ready');
  await new Promise(resolve => setTimeout(resolve, 1200)); // debounced autosave
  const saved = idb.data.get('plix-session');
  assert.ok(saved, 'session was stored'); assert.equal(saved.results.filter(Boolean).length, 2); assert.equal(saved.analysis.product, 'PLIX Apple');
  const second = await browserHarness({ idb, upload: false });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(second.elements.get('#result-count').textContent, '2 / 2 ready');
  assert.equal(second.elements.get('#product').value, 'PLIX Apple'); assert.equal(second.elements.get('#analysis-summary').hidden, false);
  assert.equal(second.calls.filter(c => ['/api/analyze', '/api/generate', '/api/transcribe'].includes(c.path)).length, 0, 'restoring must not spend credits');
  await second.elements.get('#video-file').onchange({ target: { files: [{ type: 'video/mp4', size: 1024, name: 'new.mp4', arrayBuffer: async () => new ArrayBuffer(10) }] } });
});
test('official PLIX research supplies facts and art direction only to the detailed poster', async () => {
  const { elements, calls } = await browserHarness();
  const lookup = JSON.parse(calls.find(c => c.path === '/api/research').options.body); assert.equal(lookup.product, 'PLIX Apple');
  assert.equal(elements.get('#callouts').value, 'Apple Cider Vinegar\nEffervescent Tablets');
  assert.match(elements.get('#research-note').textContent, /Sources: https:\/\/www\.plixlife\.com/);
  const [standard, detailed] = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body));
  assert.equal(standard.callouts, undefined); assert.equal(standard.productResearch, undefined);
  assert.deepEqual(detailed.callouts, ['Apple Cider Vinegar', 'Effervescent Tablets']);
  assert.match(detailed.productResearch.artDirection, /crisp red palette/);
  assert.ok(calls.findIndex(c => c.path === '/api/analyze') < calls.findIndex(c => c.path === '/api/research'));
});
test('an unverifiable or failed lookup leaves the details blank and never blocks the posters', async () => {
  for (const researchOverride of [() => Response.json({ found: false, callouts: [], sources: [] }), () => Response.json({ error: 'Lookup failed.' }, { status: 502 })]) {
    const { elements, calls } = await browserHarness({ researchOverride });
    assert.equal(elements.get('#callouts').value, ''); assert.match(elements.get('#research-note').textContent, /Could not verify|unavailable/);
    const generations = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body));
    assert.equal(generations.length, 2);
    const detailed = generations.find(c => c.variation === 1);
    assert.deepEqual(detailed.callouts, []); assert.equal(detailed.productResearch, null);
  }
});
test('changing the product refreshes the detailed visual brief and discards the previous automatic details', async () => {
  const resultFor = ({ product }) => product === 'PLIX Apple'
    ? Response.json({ found: true, productName: 'Apple Cider Vinegar Effervescent', artDirection: 'Sparkling glass', callouts: ['Effervescent Tablets'], sources: [] })
    : Response.json({ found: true, productName: 'Rosemary Hair Growth Advanced Serum', artDirection: 'Botanical shadows', callouts: ['Rosemary Oil'], sources: [] });
  const { elements, calls } = await browserHarness({ researchOverride: resultFor });
  elements.get('#product').value = 'PLIX Rosemary Serum';
  await elements.get('#brief').onsubmit({ preventDefault() {} });
  await elements.get('#confirm-replace').onclick();
  const lookups = calls.filter(c => c.path === '/api/research').map(c => JSON.parse(c.options.body));
  assert.deepEqual(lookups.map(c => c.product), ['PLIX Apple', 'PLIX Rosemary Serum']);
  assert.equal(lookups[1].summary, '');
  const detailed = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body)).at(-1);
  assert.deepEqual(detailed.callouts, ['Rosemary Oil']);
  assert.deepEqual(detailed.taglines, ['Rosemary Hair Growth Advanced Serum']);
  assert.equal(detailed.productResearch.artDirection, 'Botanical shadows');
});
test('one video upload automatically transcribes, analyzes, selects references and produces two posters', async () => {
  const { elements, calls, drawnText, analysis } = await browserHarness();
  assert.equal(calls.filter(c => c.path === '/api/transcribe').length, 1);
  const analysisCall = calls.find(c => c.path === '/api/analyze'); const input = JSON.parse(analysisCall.options.body);
  assert.equal(input.frames.length, 10); assert.equal(input.transcript, 'This is the video narration.');
  const generations = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body));
  assert.equal(generations.length, 2); assert.deepEqual(generations.map(c => c.variation).sort(), [0, 1]);
  generations.forEach(c => assert.equal(c.product, analysis.product));
  const standard = generations.find(c => c.variation === 0); const detailed = generations.find(c => c.variation === 1);
  assert.deepEqual(standard.taglines, analysis.taglines); assert.deepEqual(detailed.taglines, ['Apple Cider Vinegar Effervescent']);
  assert.equal(standard.frames.length, 2); assert.deepEqual(standard.referenceRoles, ['person', 'product']);
  assert.equal(detailed.frames.length, 1); assert.deepEqual(detailed.referenceRoles, ['product']); assert.equal(detailed.faceLock, null);
  assert.equal(drawnText.length, 0, 'Complete generated posters must be exported without drawing text overlays');
  assert.equal(elements.get('#result-count').textContent, '2 / 2 ready'); assert.equal(elements.get('#analysis-summary').hidden, false);
});
test('an unclear video stops before any image charges', async () => {
  const { elements, calls } = await browserHarness({ analysisFails: true });
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 0);
  assert.match(elements.get('#message').textContent, /No clear product/);
  assert.equal(elements.get('#generate').disabled, false);
});
test('unavailable audio is disclosed while visual analysis completes automatically', async () => {
  const { elements, calls } = await browserHarness({ audioFails: true });
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 2);
  assert.match(elements.get('#analysis-note').textContent, /Audio unavailable/);
  assert.equal(JSON.parse(calls.find(c => c.path === '/api/analyze').options.body).transcript, '');
});
test('multiple uploads guide every variation and the detected logo is composited', async () => {
  const notes = 'Use tagline "Your daily glow" and a tropical beach theme.';
  const { elements, calls, logoDraws } = await browserHarness({ creativeNotes: notes, referenceGroups: [['beach.png', 'palette.png'], ['logo.png']] });
  const input = JSON.parse(calls.find(c => c.path === '/api/analyze').options.body);
  assert.equal(input.creativeNotes, notes);
  assert.deepEqual(input.creativeReferences.map(ref => ref.name), ['beach.png', 'palette.png', 'logo.png']);
  const generations = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body));
  assert.equal(generations.length, 2);
  generations.forEach(brief => {
    assert.equal(brief.creativeNotes, notes); assert.deepEqual(brief.creativeReferences, input.creativeReferences);
    assert.deepEqual(brief.referenceUses.map(use => use.role), ['theme', 'theme', 'logo']);
    assert.deepEqual(brief.taglines, Array(5).fill('Your daily glow')); assert.deepEqual(brief.referenceRoles, brief.variation === 1 ? ['product'] : ['person', 'product']);
  });
  assert.equal(elements.get('#reference-count').textContent, '3 / 5 attached');
  assert.equal(elements.get('#reference-list').children[2].children[1].children[0].textContent, 'Logo');
  assert.equal(logoDraws.filter(src => src === input.creativeReferences[2].image).length, 2);
});
test('changing chat after a batch re-analyzes only after confirmation and reuses the transcript', async () => {
  const { elements, calls } = await browserHarness();
  elements.get('#creative-notes').value = 'Use tagline "A new beginning" in a sunset theme.';
  await elements.get('#brief').onsubmit({ preventDefault() {} });
  assert.equal(elements.get('#replace-dialog').open, true);
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 2);
  await elements.get('#confirm-replace').onclick();
  assert.equal(calls.filter(c => c.path === '/api/transcribe').length, 1);
  assert.equal(calls.filter(c => c.path === '/api/analyze').length, 2);
  const secondBatch = calls.filter(c => c.path === '/api/generate').slice(2).map(c => JSON.parse(c.options.body));
  assert.equal(secondBatch.length, 2); secondBatch.forEach(brief => assert.deepEqual(brief.taglines, Array(5).fill('A new beginning')));
});
test('removing a reference affects the next batch only', async () => {
  const { elements, calls } = await browserHarness({ referenceGroups: [['beach.png', 'logo.png']] });
  elements.get('#reference-list').children[1].children[2].onclick();
  assert.equal(elements.get('#reference-list').children.length, 1);
  assert.equal(calls.filter(c => c.path === '/api/analyze').length, 1);
  await elements.get('#brief').onsubmit({ preventDefault() {} }); await elements.get('#confirm-replace').onclick();
  const latest = calls.filter(c => c.path === '/api/generate').slice(2).map(c => JSON.parse(c.options.body));
  assert.equal(latest.length, 2);
  latest.forEach(brief => assert.deepEqual(brief.creativeReferences.map(ref => ref.name), ['beach.png']));
});
test('multiple people pause generation with no default face and lock the chosen second person across all five posters', async () => {
  const { elements, calls } = await browserHarness({ multiplePeople: true });
  assert.equal(elements.get('#face-picker').hidden, false); assert.equal(elements.get('#confirm-face').disabled, true); assert.equal(elements.get('#generate').disabled, true);
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 0);
  await elements.get('#brief').onsubmit({ preventDefault() {} }); assert.equal(calls.filter(c => c.path === '/api/analyze').length, 1);
  elements.get('#face-options').children[1].onclick(); assert.equal(elements.get('#confirm-face').disabled, false);
  await elements.get('#confirm-face').onclick();
  const lockedAnalysis = JSON.parse(calls.filter(c => c.path === '/api/analyze')[1].options.body); assert.equal(lockedAnalysis.faceLock.id, 'person_2');
  const posters = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body)); assert.equal(posters.length, 2);
  posters.filter(brief => brief.variation === 0).forEach(brief => { assert.equal(brief.faceLock.id, 'person_2'); assert.equal(brief.frames[0], lockedAnalysis.faceLock.image); assert.equal(brief.referenceRoles[0], 'person'); });
  posters.filter(brief => brief.variation === 1).forEach(brief => { assert.equal(brief.faceLock, null); assert.deepEqual(brief.referenceRoles, ['product']); });
  assert.equal(calls.filter(c => c.path === '/api/transcribe').length, 1);
});
test('an unmatched locked person produces no posters and never falls back to another face', async () => {
  const { elements, calls } = await browserHarness({ multiplePeople: true, faceMatchFails: true });
  elements.get('#face-options').children[1].onclick(); await elements.get('#confirm-face').onclick();
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 0); assert.match(elements.get('#message').textContent, /No other person substituted/);
});
test('switching the locked person after a batch needs confirmation and applies to the entire new batch', async () => {
  const { elements, calls } = await browserHarness({ multiplePeople: true });
  elements.get('#face-options').children[1].onclick(); await elements.get('#confirm-face').onclick();
  elements.get('#face-options').children[0].onclick(); await elements.get('#confirm-face').onclick();
  assert.equal(elements.get('#replace-dialog').open, true); assert.equal(calls.filter(c => c.path === '/api/generate').length, 2);
  await elements.get('#confirm-replace').onclick();
  const nextBatch = calls.filter(c => c.path === '/api/generate').slice(2).map(c => JSON.parse(c.options.body));
  assert.equal(nextBatch.length, 2); nextBatch.filter(brief => brief.variation === 0).forEach(brief => assert.equal(brief.faceLock.id, 'person_1'));
});
test('missing crop lists show a retry message instead of a JavaScript iterable error', async () => {
  const { elements, calls } = await browserHarness({ analysisOverride: { product: 'PLIX Apple', background: 'Green', taglines: ['a', 'b', 'c', 'd', 'e'], referenceIndices: [0], people: [] } });
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 0);
  assert.match(elements.get('#message').textContent, /usable subject references/); assert.doesNotMatch(elements.get('#message').textContent, /iterable|\.filter/);
  assert.equal(elements.get('#generate').disabled, false);
});
test('an incomplete face-selection response does not access crop lists or block retry', async () => {
  const { elements, calls } = await browserHarness({ analysisOverride: { faceSelectionRequired: true } });
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 0);
  assert.match(elements.get('#message').textContent, /detected faces/); assert.equal(elements.get('#generate').disabled, false);
});
test('multiple candidates without a selection flag still open the chooser instead of reading missing crops', async () => {
  const first = { id: 'person_1', label: 'Person in green', description: 'Green shirt', frameIndex: 0, x: 0.1, y: 0.1, width: 0.4, height: 0.4 };
  const { elements, calls } = await browserHarness({ analysisOverride: { people: [first, { ...first, id: 'person_2', label: 'Person in blue' }] } });
  assert.equal(elements.get('#face-picker').hidden, false); assert.equal(elements.get('#face-options').children.length, 2);
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 0); assert.match(elements.get('#message').textContent, /Select and lock a face/);
});
