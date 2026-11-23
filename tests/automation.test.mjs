import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise browser orchestration with deterministic video, audio and canvas adapters.
// Actual media decoding and visual quality still require a browser and real video.
async function browserHarness({ analysisFails = false, audioFails = false, creativeNotes = '', referenceGroups = [], multiplePeople = false, faceMatchFails = false, analysisOverride = null, promotions = [], failedCutouts = 0, promotionChecks } = {}) {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const source = (await readFile(new URL('../web/promotion.js', import.meta.url), 'utf8')) + '\n' + (await readFile(new URL('../web/app.js', import.meta.url), 'utf8'));
  const calls = []; const drawnText = []; const logoDraws = []; const artworkDraws = []; const erased = []; const elements = new Map(); let blobId = 0;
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
    setPointerCapture() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
    load() { queueMicrotask(() => this.dispatch('loadeddata')); }
    get currentTime() { return this.time || 0; }
    set currentTime(value) { this.time = value; queueMicrotask(() => this.dispatch('seeked')); }
    getContext() { const target = this; return { font: '', drawImage(image, ...args) {
      if (args.length === 8) logoDraws.push(image.src);
      if (target.width === 1080 && image.tag === 'canvas' && args.length === 4) artworkDraws.push({ source: image, placement: args });
    }, strokeRect() {}, getImageData(_x, _y, width, height) {
      const data = new Uint8ClampedArray(width * height * 4);
      const shouldFail = failedCutouts-- > 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const inArtwork = !shouldFail && x >= width * 0.1 && x < width * 0.9 && y >= height * 0.2 && y < height * 0.7;
          const i = (y * width + x) * 4;
          data.set(inArtwork ? [255, 230, 25, 255] : [13, 28, 149, 255], i);
        }
      }
      return { data, width, height };
    }, putImageData(pixels) { this.lastPixels = pixels; }, clearRect(...bounds) { erased.push(bounds); }, fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }), measureText: text => ({ width: text.length * 24 }), strokeText() {}, fillText: text => drawnText.push(text) }; }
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
    if (path === '/api/promotion/check') return Response.json({ checks: promotionChecks || JSON.parse(options.body).cutouts.map(() => ({ reselect: false, erase: [] })) });
    if (path === '/api/transcribe') { if (audioFails) return Response.json({ error: 'Audio decoding failed.' }, { status: 502 }); return Response.json({ transcript: 'This is the video narration.' }); }
    if (path === '/api/analyze') {
      if (analysisFails) return Response.json({ error: 'No clear product is visible.' }, { status: 422 });
      if (analysisOverride) return Response.json(analysisOverride);
      const body = JSON.parse(options.body);
      if (multiplePeople && !body.faceLock) return Response.json({ faceSelectionRequired: true, people: candidates });
      if (body.faceLock && faceMatchFails) return Response.json({ error: 'The selected person could not be matched. No other person substituted.' }, { status: 422 });
      const tagline = body.creativeNotes?.match(/tagline\s*"([^"]+)"/i)?.[1];
      const referenceUses = body.creativeReferences.map((ref, index) => ({ index, role: ref.name === 'logo.png' ? 'logo' : 'theme', guidance: '' }));
      return Response.json({ ...analysis, referenceUses, promotions, ...(tagline ? { requestedTagline: tagline, taglines: Array(5).fill(tagline) } : {}) });
    }
    return Response.json({ image: 'AAAA' });
  };
  class FakeImage { constructor() { this.naturalWidth = 720; this.naturalHeight = 1280; } async decode() {} }
  class FakeAudioContext { async decodeAudioData() { return { length: 100, numberOfChannels: 1, getChannelData: () => new Float32Array(100).fill(0.2) }; } }
  runInNewContext(source, { document, window: { addEventListener() {} }, fetch, Image: FakeImage, OfflineAudioContext: FakeAudioContext, URL: { createObjectURL: () => 'blob:poster-' + ++blobId, revokeObjectURL() {} }, Blob, AbortSignal, setTimeout, clearTimeout, queueMicrotask });
  await new Promise(resolve => setImmediate(resolve));
  elements.get('#creative-notes').value = creativeNotes;
  for (const names of referenceGroups) await elements.get('#creative-references').onchange({ target: { files: names.map(name => ({ type: 'image/png', size: 100, name })) } });
  const file = { type: 'video/mp4', size: 1024, name: 'campaign.mp4', arrayBuffer: async () => new ArrayBuffer(10) };
  await elements.get('#video-file').onchange({ target: { files: [file] } });
  return { elements, calls, drawnText, logoDraws, artworkDraws, erased, analysis };
}
test('one video upload automatically transcribes, analyzes, selects references and produces five posters', async () => {
  const { elements, calls, drawnText, analysis } = await browserHarness();
  assert.equal(calls.filter(c => c.path === '/api/transcribe').length, 1);
  const analysisCall = calls.find(c => c.path === '/api/analyze'); const input = JSON.parse(analysisCall.options.body);
  assert.equal(input.frames.length, 10); assert.equal(input.transcript, 'This is the video narration.');
  assert.equal(input.endFrames.length, 5);
  assert.ok(input.endFrames[0].time >= 9 && input.endFrames.at(-1).time > 11.9);
  const generations = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body));
  assert.equal(generations.length, 5); assert.deepEqual(generations.map(c => c.variation).sort(), [0, 1, 2, 3, 4]);
  generations.forEach(c => { assert.equal(c.product, analysis.product); assert.equal(c.frames.length, 2); assert.deepEqual(c.referenceRoles, ['person', 'product']); assert.deepEqual(c.taglines, analysis.taglines); assert.equal(c.hasPromotion, false); });
  assert.equal(drawnText.length, 0, 'Complete generated posters must be exported without drawing text overlays');
  assert.equal(elements.get('#result-count').textContent, '5 / 5 ready'); assert.equal(elements.get('#analysis-summary').hidden, false);
});
test('a rejected automatic cutout tries another crop before opening the picker', async () => {
  const promotions = [{ text: 'BLACK FRIDAY', endFrameIndex: 2, x: 0.125, y: 0.25, width: 0.75, height: 0.125 }];
  const { calls, elements } = await browserHarness({ promotions, failedCutouts: 1 });
  assert.equal(calls.filter(call => call.path === '/api/generate').length, 5);
  assert.equal(elements.get('#promotion-picker').open, undefined);
});
test('manual selection recovers a rejected cutout and continues the batch without re-analysis', async () => {
  const promotions = [{ text: 'BLACK FRIDAY', endFrameIndex: 2, x: 0.125, y: 0.25, width: 0.75, height: 0.125 }];
  const { calls, elements } = await browserHarness({ promotions, failedCutouts: 4 });
  assert.equal(elements.get('#promotion-picker').open, true);
  assert.match(elements.get('#promotion-picker-title').textContent, /BLACK FRIDAY/);
  assert.equal(calls.filter(call => call.path === '/api/generate').length, 0);
  elements.get('#promotion-frame-select').onchange({ target: { value: '4' } });
  const canvas = elements.get('#promotion-frame');
  canvas.onpointerdown({ pointerId: 1, clientX: 8, clientY: 12 });
  canvas.onpointermove({ clientX: 93, clientY: 37 });
  canvas.onpointerup();
  assert.equal(elements.get('#apply-promotion-crop').disabled, false);
  await elements.get('#apply-promotion-crop').onclick();
  assert.equal(elements.get('#promotion-picker').open, false);
  assert.equal(calls.filter(call => call.path === '/api/analyze').length, 1);
  assert.equal(calls.filter(call => call.path === '/api/generate').length, 5);
});
test('the original promotion placement is reused, with extra copy removed and a tagline below', async () => {
  const promotions = [
    { text: 'BLACK FRIDAY SALE', endFrameIndex: 2, x: 0.125, y: 0.25, width: 0.75, height: 0.125 },
    { text: 'BUY 2 GET 2 FREE', endFrameIndex: 4, x: 0.25, y: 0.5, width: 0.5, height: 0.0625 },
  ];
  const promotionChecks = [{ reselect: false, erase: [] }, { reselect: false, erase: [{ x: 0.1, y: 0.58, width: 0.6, height: 0.38 }] }];
  const { calls, elements, artworkDraws, drawnText, erased, analysis } = await browserHarness({ promotions, promotionChecks });
  const generations = calls.filter(call => call.path === '/api/generate').map(call => JSON.parse(call.options.body));
  assert.equal(generations.length, 5);
  assert.ok(generations.every(brief => brief.hasPromotion && !Object.hasOwn(brief, 'promotionArtwork')));
  assert.equal(elements.get('#detected-promotion').textContent, 'BLACK FRIDAY SALE · BUY 2 GET 2 FREE');
  assert.equal(elements.get('#promotion-summary').hidden, false);
  assert.equal(artworkDraws.length, 10);
  assert.equal(new Set(artworkDraws.map(draw => draw.source)).size, 2);
  assert.deepEqual(generations.map(brief => brief.promotionSide).sort(), ['left', 'left', 'left', 'right', 'right']);
  assert.ok(artworkDraws.every(({ placement: [x, y, width, height] }) => (x === 49 || x > 540) && width >= 300 && y >= 80 && y + height < 620));
  assert.ok(artworkDraws[0].placement[2] > artworkDraws[1].placement[2], 'the original headline and offer size relationship is preserved');
  assert.equal(calls.filter(call => call.path === '/api/promotion/check').length, 1);
  assert.equal(erased.length, 1);
  for (const tagline of analysis.taglines) assert.ok(drawnText.join(' ').includes(tagline));
});
test('removing an end-card matte keeps black letter fills, bright outlines and transparent counters', async () => {
  const source = await readFile(new URL('../web/promotion.js', import.meta.url), 'utf8');
  const isolate = runInNewContext(source + '\nisolatePromotionLettering');
  const width = 80, height = 56;
  const data = new Uint8ClampedArray(width * height * 4);
  const colorAt = (x, y) => {
    if (x >= 17 && x <= 52 && y >= 14 && y <= 36) {
      if (x < 19 || x > 50 || y < 16 || y > 34) return [255, 226, 20, 255];
      if (x < 30 || x > 39 || y < 22 || y > 28) return [0, 2, 5, 255];
    }
    if (x > 75 && y > 39) return [202, 125, 100, 255];
    return x % 12 < 2 ? [18, 50, 188, 255] : [13, 28, 149, 255];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(colorAt(x, y), (y * width + x) * 4);
  }
  const bounds = isolate({ data, width, height });
  assert.deepEqual({ ...bounds }, { left: 17, top: 14, width: 36, height: 23 });
  const pixel = (x, y) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));
  assert.deepEqual(pixel(17, 20), [255, 226, 20, 255]);
  assert.deepEqual(pixel(24, 20), [0, 2, 5, 255]);
  assert.equal(pixel(36, 24)[3], 0, 'the grid through the counter is removed');
  assert.equal(pixel(77, 47)[3], 0, 'objects touching the edge are removed');
  const neon = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inLetter = x >= 17 && x <= 52 && y >= 14 && y <= 36;
      const outline = inLetter && (x < 19 || x > 50 || y < 16 || y > 34);
      neon.set(outline ? [255, 226, 20, 255] : inLetter ? [7, 17, 126, 255] : [13, 28, 149, 255], (y * width + x) * 4);
    }
  }
  assert.ok(isolate({ data: neon, width, height }));
  const fill = (25 * width + 30) * 4;
  assert.deepEqual(Array.from(neon.slice(fill, fill + 4)), [7, 17, 126, 255], 'the original blue fill survives inside the neon outline');
  assert.equal(neon[3], 0);
  const oversize = new Uint8ClampedArray(80 * 140 * 4);
  for (let y = 0; y < 140; y++) {
    for (let x = 0; x < 80; x++) {
      const ink = x > 15 && x < 55 && ((y > 12 && y < 32) || (y > 108 && y < 125));
      oversize.set(ink ? [255, 226, 20, 255] : [13, 28, 149, 255], (y * 80 + x) * 4);
    }
  }
  assert.equal(isolate({ data: oversize, width: 80, height: 140 }), null, 'a crop spanning widely separated blocks is rejected');
});
test('an erase box through the middle of a savings line removes the whole line below the original offer', async () => {
  const source = await readFile(new URL('../web/promotion.js', import.meta.url), 'utf8');
  const eraseBounds = runInNewContext(source + '\npromotionEraseBounds');
  const width = 100, height = 80;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offer = y >= 7 && y <= 34 && x >= 4 && x < 96;
      const savings = y >= 45 && y <= 64 && x >= 9 && x < 88;
      if (offer || savings) data[(y * width + x) * 4 + 3] = 255;
    }
  }
  const bounds = eraseBounds({ data, width, height }, [{ x: 0.14, y: 0.65, width: 0.71, height: 0.1 }]);
  assert.deepEqual(Array.from(bounds, box => ({ ...box })), [{ x: 0, y: 44, width: 100, height: 22 }]);
});
test('an unclear video stops before any image charges', async () => {
  const { elements, calls } = await browserHarness({ analysisFails: true });
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 0);
  assert.match(elements.get('#message').textContent, /No clear product/);
  assert.equal(elements.get('#generate').disabled, false);
});
test('unavailable audio is disclosed while visual analysis completes automatically', async () => {
  const { elements, calls } = await browserHarness({ audioFails: true });
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 5);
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
  assert.equal(generations.length, 5);
  generations.forEach(brief => {
    assert.equal(brief.creativeNotes, notes); assert.deepEqual(brief.creativeReferences, input.creativeReferences);
    assert.deepEqual(brief.referenceUses.map(use => use.role), ['theme', 'theme', 'logo']);
    assert.deepEqual(brief.taglines, Array(5).fill('Your daily glow')); assert.deepEqual(brief.referenceRoles, ['person', 'product']);
  });
  assert.equal(elements.get('#reference-count').textContent, '3 / 5 attached');
  assert.equal(elements.get('#reference-list').children[2].children[1].children[0].textContent, 'Logo');
  assert.equal(logoDraws.filter(src => src === input.creativeReferences[2].image).length, 5);
});
test('changing chat after a batch re-analyzes only after confirmation and reuses the transcript', async () => {
  const { elements, calls } = await browserHarness();
  elements.get('#creative-notes').value = 'Use tagline "A new beginning" in a sunset theme.';
  await elements.get('#brief').onsubmit({ preventDefault() {} });
  assert.equal(elements.get('#replace-dialog').open, true);
  assert.equal(calls.filter(c => c.path === '/api/generate').length, 5);
  await elements.get('#confirm-replace').onclick();
  assert.equal(calls.filter(c => c.path === '/api/transcribe').length, 1);
  assert.equal(calls.filter(c => c.path === '/api/analyze').length, 2);
  const secondBatch = calls.filter(c => c.path === '/api/generate').slice(5).map(c => JSON.parse(c.options.body));
  assert.equal(secondBatch.length, 5); secondBatch.forEach(brief => assert.deepEqual(brief.taglines, Array(5).fill('A new beginning')));
});
test('removing a reference affects the next batch only', async () => {
  const { elements, calls } = await browserHarness({ referenceGroups: [['beach.png', 'logo.png']] });
  elements.get('#reference-list').children[1].children[2].onclick();
  assert.equal(elements.get('#reference-list').children.length, 1);
  assert.equal(calls.filter(c => c.path === '/api/analyze').length, 1);
  await elements.get('#brief').onsubmit({ preventDefault() {} }); await elements.get('#confirm-replace').onclick();
  const latest = calls.filter(c => c.path === '/api/generate').slice(5).map(c => JSON.parse(c.options.body));
  assert.equal(latest.length, 5);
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
  const posters = calls.filter(c => c.path === '/api/generate').map(c => JSON.parse(c.options.body)); assert.equal(posters.length, 5);
  posters.forEach(brief => { assert.equal(brief.faceLock.id, 'person_2'); assert.equal(brief.frames[0], lockedAnalysis.faceLock.image); assert.equal(brief.referenceRoles[0], 'person'); });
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
  assert.equal(elements.get('#replace-dialog').open, true); assert.equal(calls.filter(c => c.path === '/api/generate').length, 5);
  await elements.get('#confirm-replace').onclick();
  const nextBatch = calls.filter(c => c.path === '/api/generate').slice(5).map(c => JSON.parse(c.options.body));
  assert.equal(nextBatch.length, 5); nextBatch.forEach(brief => assert.equal(brief.faceLock.id, 'person_1'));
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
