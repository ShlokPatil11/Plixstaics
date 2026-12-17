const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const JOYUN_BRAND_SYSTEM = window.JOYUN_BRAND_SYSTEM;

const state = {
  configured: false,
  videoFile: null,
  videoUrl: '',
  frames: [],
  styleRefs: [],
  analysis: null,
  faces: [],
  faceLock: null,
  pickedFaceId: null,
  generated: [],
  videoGenerating: false,
  editTarget: null,
  editAttachments: [],
  editMessages: [],
  editBusy: false,
  working: 0,
  activeStep: 1
};

const el = {
  apiStatus: $('#apiStatus'),
  dropzone: $('#dropzone'),
  videoInput: $('#videoInput'),
  videoCard: $('#videoCard'),
  video: $('#video'),
  videoName: $('#videoName'),
  videoDetails: $('#videoDetails'),
  sourceHint: $('#sourceHint'),
  analyzeButton: $('#analyzeButton'),
  analysisLoader: $('#analysisLoader'),
  analysisResults: $('#analysisResults'),
  analysisProgress: $('#analysisProgress'),
  progressBar: $('#progressBar'),
  frameStrip: $('#frameStrip'),
  dnaGrid: $('#dnaGrid'),
  facePicker: $('#facePicker'),
  faceOptions: $('#faceOptions'),
  faceStatus: $('#faceStatus'),
  generateButton: $('#generateButton'),
  ratios: $('#videoRatios'),
  generationStatus: $('#generationStatus'),
  creativeGrid: $('#creativeGrid'),
  copilotTarget: $('#copilotTarget'),
  copilotPrompt: $('#copilotPrompt'),
  copilotFiles: $('#copilotFiles'),
  copilotAttachments: $('#copilotAttachments'),
  copilotThread: $('#copilotThread'),
  copilotSend: $('#copilotSend'),
  exportBar: $('#exportBar'),
  connectionCallout: $('#connectionCallout'),
  toast: $('#toast')
};

function toast(message) {
  el.toast.textContent = message;
  el.toast.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.toast.classList.remove('show'), 2800);
}

function switchStep(number) {
  state.activeStep = number;
  $$('.panel').forEach((panel, index) => panel.classList.toggle('active', index === number - 1));
  $$('.step').forEach((step, index) => step.classList.toggle('active', index <= number - 1));
  window.scrollTo({ top: Math.max(0, $('.workspace-shell').offsetTop - 92), behavior: 'smooth' });
}

async function loadAsDataUrl(url) {
  const response = await fetch(url);
  const blob = await response.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// ── Session persistence ─────────────────────────────────────────────────────
// The studio switch (or a reload) used to wipe everything, because all state lived in page memory.
// The last session is kept in this browser (IndexedDB, per studio address) and restored on return.
// The uploaded video file itself is not stored: frames, analysis, face choice and posters are.
const SESSION_KEY = 'joyun-session';
const sessionStore = (() => {
  const open = () => new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const request = indexedDB.open('studio-session', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = (mode, work) => open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const request = work(tx.objectStore('kv'));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  }));
  return {
    get: key => run('readonly', store => store.get(key)).catch(() => undefined),
    set: (key, value) => run('readwrite', store => store.put(value, key)).catch(error => console.warn('Could not save session', error)),
    del: key => run('readwrite', store => store.delete(key)).catch(() => { })
  };
})();

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSession, 700);
}

function saveSession() {
  if (!state.frames.length || !state.analysis) { return; }
  return sessionStore.set(SESSION_KEY, {
    version: 1,
    savedAt: Date.now(),
    frames: state.frames,
    analysis: state.analysis,
    faces: state.faces,
    ratios: selectedPosterRatios(el.ratios),
    faceLockId: state.faceLock?.id || null,
    generated: state.generated.map(item => ({ concept: item.concept, image: item.image || '', ready: Boolean(item.ready), savedFile: item.savedFile || '' }))
  });
}

function clearSession() {
  clearTimeout(saveTimer);
  return sessionStore.del(SESSION_KEY);
}

async function restoreSession() {
  if (state.videoFile || state.analysis) return;
  const saved = await sessionStore.get(SESSION_KEY);
  if (!saved || saved.version !== 1 || !saved.analysis || !Array.isArray(saved.frames) || !saved.frames.length) return;
  state.frames = saved.frames;
  state.analysis = saved.analysis;
  state.faces = Array.isArray(saved.faces) ? saved.faces : [];
  state.faceLock = null;
  state.pickedFaceId = null;
  if (saved.ratios) restorePosterRatios(el.ratios, saved.ratios);
  if (saved.faceLockId) selectFace(saved.faceLockId, false);
  renderAnalysis();
  const items = Array.isArray(saved.generated) ? saved.generated : [];
  if (items.length) {
    el.creativeGrid.innerHTML = '';
    state.generated = [];
    state.editTarget = null;
    items.forEach((item, index) => {
      const card = createCreativeCard(item.concept, index);
      el.creativeGrid.append(card);
      const preview = card.querySelector('.creative-preview');
      preview.classList.remove('loading');
      if (item.image && item.ready) {
        Object.assign(state.generated[index], { image: item.image, ready: true, savedFile: item.savedFile });
        preview.querySelector('img').src = item.image;
        card.querySelector('[data-action="download"]').disabled = false;
        refreshCanvasPreview(index);
      } else {
        preview.classList.add('failed');
      }
    });
    const done = state.generated.filter(item => item.ready).length;
    el.generationStatus.querySelector('span').textContent = `${done} / ${items.length}`;
    el.generationStatus.querySelector('i').style.width = `${done * 100 / items.length}%`;
    el.generationStatus.querySelector('p').textContent = done === items.length ? 'Creative set complete (restored)' : 'Some posters did not finish. Use ↻ to regenerate them.';
    if (done) el.exportBar.classList.remove('hidden');
    switchStep(3);
  } else {
    switchStep(2);
  }
  toast('Restored your previous session. The video file itself is not stored.');
}

const studioStatus = fetch('/api/status').then(response => response.json());

async function initialize() {
  try {
    const [status, ref1, ref2, ref3] = await Promise.all([
      studioStatus,
      loadAsDataUrl('/assets/style-reference-1.jpeg'),
      loadAsDataUrl('/assets/style-reference-2.jpeg'),
      loadAsDataUrl('/assets/style-reference-3.jpeg').catch(() => null)
    ]);
    state.configured = Boolean(status.configured);
    state.styleRefs = [ref1, ref2, ref3].filter(Boolean);
    el.apiStatus.classList.add(state.configured ? 'ready' : 'demo');
    el.apiStatus.innerHTML = `<i></i>${state.configured ? 'OpenAI connected' : 'OpenAI required'}`;
    el.apiStatus.title = state.configured ? `${status.analysisModel} · ${status.imageModel}${status.chatConfigured ? ` · Copilot: ${status.chatModel}` : ' · Groq copilot unavailable'}` : 'Set OPENAI_API_KEY and restart to enable recomposition';
    el.connectionCallout.classList.toggle('hidden', state.configured);
    if (state.videoFile) el.analyzeButton.disabled = !state.configured;
    const autoRun = new URLSearchParams(location.search).get('autorun') === '1';
    if (autoRun && status.hasSourceVideo && state.configured) {
      await setServerVideo(status.sourceVideoName);
      await runAnalysis();
      if (state.analysis) await runGeneration();
    }
  } catch {
    el.apiStatus.classList.add('demo');
    el.apiStatus.innerHTML = '<i></i>OpenAI required';
    el.connectionCallout.classList.remove('hidden');
  }
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return 'Video ready';
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainder} · Ready to sample`;
}

function setVideo(file) {
  if (state.videoGenerating || state.editBusy || state.generated.some(item => item.busy)) return;
  if (!file || !file.type.startsWith('video/')) {
    toast('Please choose an MP4, MOV or WebM video.');
    return;
  }
  if (state.videoUrl.startsWith('blob:')) URL.revokeObjectURL(state.videoUrl);
  state.videoFile = file;
  state.videoUrl = URL.createObjectURL(file);
  state.frames = [];
  state.analysis = null;
  resetFaces();
  clearSession();
  el.video.src = state.videoUrl;
  el.videoName.textContent = file.name;
  el.videoDetails.textContent = `${(file.size / 1024 / 1024).toFixed(1)} MB · Reading duration…`;
  el.video.onloadedmetadata = () => { el.videoDetails.textContent = formatDuration(el.video.duration); };
  el.dropzone.classList.add('hidden');
  el.videoCard.classList.remove('hidden');
  el.analyzeButton.disabled = !state.configured;
  el.sourceHint.textContent = state.configured ? 'Eight key frames will be analyzed' : 'Connect OpenAI to continue';
}

function setServerVideo(name) {
  if (state.videoUrl.startsWith('blob:')) URL.revokeObjectURL(state.videoUrl);
  state.videoFile = { name, type: 'video/mp4', runtime: true };
  state.videoUrl = '/api/source-video';
  state.frames = [];
  state.analysis = null;
  resetFaces();
  el.videoName.textContent = name || 'Runtime source video.mp4';
  el.videoDetails.textContent = 'Runtime source · Reading duration…';
  el.dropzone.classList.add('hidden');
  el.videoCard.classList.remove('hidden');
  el.analyzeButton.disabled = !state.configured;
  el.sourceHint.textContent = 'Eight key frames will be analyzed';
  return new Promise((resolve, reject) => {
    const ready = () => { cleanup(); el.videoDetails.textContent = formatDuration(el.video.duration); resolve(); };
    const fail = () => { cleanup(); reject(new Error('Could not load the mounted source video.')); };
    const cleanup = () => { el.video.removeEventListener('loadedmetadata', ready); el.video.removeEventListener('error', fail); };
    el.video.addEventListener('loadedmetadata', ready, { once: true });
    el.video.addEventListener('error', fail, { once: true });
    el.video.src = state.videoUrl;
    el.video.load();
  });
}

function clearVideo() {
  if (state.videoGenerating || state.editBusy || state.generated.some(item => item.busy)) return;
  if (state.videoUrl.startsWith('blob:')) URL.revokeObjectURL(state.videoUrl);
  state.videoFile = null;
  state.videoUrl = '';
  state.frames = [];
  resetFaces();
  el.video.removeAttribute('src');
  el.video.load();
  el.videoInput.value = '';
  el.dropzone.classList.remove('hidden');
  el.videoCard.classList.add('hidden');
  el.analyzeButton.disabled = true;
  el.sourceHint.textContent = 'Add a video to continue';
}

function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error('Could not decode this video frame.')); };
    const cleanup = () => {
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', fail);
    };
    video.addEventListener('seeked', done, { once: true });
    video.addEventListener('error', fail, { once: true });
    video.currentTime = Math.min(Math.max(time, 0), Math.max(video.duration - .04, 0));
  });
}

async function extractFrames() {
  const video = el.video;
  if (video.readyState < 1) await new Promise(resolve => video.addEventListener('loadedmetadata', resolve, { once: true }));
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  // High resolution extraction so packaging text, logos, and cap details are crisp
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));

  const d = Math.max(video.duration || 10, 2);

  // Strategic sampling:
  // 1. DENSE sampling in first 4 seconds where DTC videos hook and feature the physical product pack shot & dispense
  // 2. Mid-video frames for model face, texture demonstration, and skin finish
  // 3. Final frame for brand end-card with official logo, tagline, and website
  const sampleTimes = [
    Math.min(0.8, d * 0.05),
    Math.min(1.5, d * 0.08),
    Math.min(2.3, d * 0.11),
    Math.min(3.2, d * 0.14),
    d * 0.22,
    d * 0.42,
    d * 0.62,
    d * 0.82,
    Math.max(d - 0.8, d * 0.96)
  ];

  const frames = [];
  for (let i = 0; i < sampleTimes.length; i++) {
    el.analysisProgress.textContent = `Analyzing high-res frame ${i + 1} of ${sampleTimes.length}…`;
    el.progressBar.style.width = `${10 + (i / sampleTimes.length) * 55}%`;
    await seekVideo(video, sampleTimes[i]);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    frames.push(canvas.toDataURL('image/jpeg', 0.92));
  }
  video.currentTime = 0;
  return frames;
}

const demoAnalysis = {
  brand: 'Joyun',
  product: 'Joyun skincare treatment',
  packaging: 'Keep the exact container silhouette, pink Joyun wordmark, label hierarchy, cap and product color visible in source frames.',
  labelText: { brandWordmark: 'joyun', productName: '', ingredientLine: '', benefitLine: '', netContent: '' },
  textureDetails: 'Preserve the exact formula texture, translucency, viscosity and visible particles from the clearest source frame.',
  bestProductFrameIndex: 0,
  model: 'Preserve the same featured model, styling, skin tone, hair, wardrobe and product-holding gesture from the source video.',
  palette: ['#D072F7', '#FDF179', '#4E2769', '#B3DFFF', '#BFE0B1', '#FFB6D4', '#D5BDF9', '#C1E5D8'],
  gradient: ['#C289F8', '#F1B0CA'],
  productTextColors: { primary: '#4E2769', accent: '#D072F7', outline: '#FFFFFF' },
  fontDirection: 'Bricolage Grotesque headline; Montserrat Medium subhead; Montserrat Regular body copy. Clean, unoutlined brandbook hierarchy.',
  brandSystem: JOYUN_BRAND_SYSTEM,
  sourceOverlaysToRemove: ['all burned-in subtitles', 'social video UI', 'watermarks and progress bars'],
  cleanAssetPlan: { model: 'same featured model', products: 'front-facing clean pack shots', props: 'only reusable non-text props' },
  observedClaims: ['Product-led skincare routine', 'Playful, youthful beauty positioning'],
  visualMotifs: ['glossy flower sticker', 'soft sparkle', 'rounded offer pill'],
  concepts: [
    { id: 'lineup', name: 'Aesthetic hero', headline: 'The full routine, looking iconic', support: 'A clean studio scene built from source products', price: '', cta: 'SHOP NOW', composition: 'aesthetic editorial: model and exact products on a soft iridescent gradient' },
    { id: 'detailed', name: 'Detailed story', headline: 'Every detail, glowing', support: 'Texture you can see', price: '', cta: 'SHOP NOW', callouts: [], composition: 'detailed layered product story with texture swirl, droplets, glass and botanical props' }
  ]
};

async function postJson(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Request failed.');
  return payload;
}

async function runAnalysis() {
  if (state.videoGenerating || state.editBusy || state.generated.some(item => item.busy)) return;
  if (!state.videoFile) return;
  if (!state.configured) {
    toast('Connect OpenAI first—screenshot fallback has been disabled.');
    el.connectionCallout.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  switchStep(2);
  el.analysisLoader.classList.remove('hidden');
  el.analysisResults.classList.add('hidden');
  el.progressBar.style.width = '5%';
  state.working++;
  try {
    state.frames = await extractFrames(8);
    el.analysisProgress.textContent = state.configured ? 'Identifying product, packaging and talent…' : 'Building demo creative directions…';
    el.progressBar.style.width = '70%';
    state.analysis = await postJson('/api/analyze', { frames: state.frames, styleRefs: state.styleRefs });
    el.progressBar.style.width = '100%';
    await new Promise(resolve => setTimeout(resolve, 350));
    resetFaces();
    await prepareFaces();
    renderAnalysis();
    scheduleSave();
  } catch (error) {
    console.error(error);
    state.analysis = null;
    switchStep(1);
    toast(error.message);
  } finally {
    state.working--;
  }
}

function resetFaces() {
  state.faces = [];
  state.faceLock = null;
  state.pickedFaceId = null;
  if (el.facePicker) { el.facePicker.classList.add('hidden'); el.faceOptions.replaceChildren(); }
  updateVideoGenerateButton();
}

// Crop each detected face (with padding so hair and chin are kept) from its sampled frame.
async function cropFace(person) {
  const image = await loadImage(state.frames[person.frameIndex]);
  const padX = Math.max(person.width * 0.2, 0.04);
  const padY = Math.max(person.height * 0.2, 0.05);
  const x = Math.max(0, person.x - padX);
  const y = Math.max(0, person.y - padY);
  const width = Math.min(1, person.x + person.width + padX) - x;
  const height = Math.min(1, person.y + person.height + padY) - y;
  const sx = Math.round(x * image.naturalWidth);
  const sy = Math.round(y * image.naturalHeight);
  const sw = Math.max(2, Math.min(image.naturalWidth - sx, Math.round(width * image.naturalWidth)));
  const sh = Math.max(2, Math.min(image.naturalHeight - sy, Math.round(height * image.naturalHeight)));
  const scale = Math.min(1, 900 / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(sw * scale));
  canvas.height = Math.max(2, Math.round(sh * scale));
  canvas.getContext('2d').drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}

async function prepareFaces() {
  const people = Array.isArray(state.analysis?.people) ? state.analysis.people : [];
  const faces = [];
  for (const person of people) {
    try { faces.push({ ...person, image: await cropFace(person) }); }
    catch (error) { console.error('Could not crop face', person.id, error); }
  }
  state.faces = faces;
  // One person: lock automatically. Several: the user must choose (no default).
  if (faces.length === 1) selectFace(faces[0].id, false);
}

function selectFace(id, render = true) {
  const face = state.faces.find(candidate => candidate.id === id);
  if (!face) return;
  state.pickedFaceId = face.id;
  state.faceLock = { id: face.id, description: face.description, image: face.image };
  if (render) renderFacePicker();
  scheduleSave();
}

function renderFacePicker() {
  const several = state.faces.length > 1;
  el.facePicker.classList.toggle('hidden', !several);
  updateVideoGenerateButton();
  if (!several) return;
  el.faceOptions.replaceChildren();
  state.faces.forEach(face => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'face-option';
    button.setAttribute('aria-pressed', String(state.pickedFaceId === face.id));
    button.setAttribute('aria-label', `Select ${face.label}`);
    const img = document.createElement('img');
    img.src = face.image;
    img.alt = face.label;
    const label = document.createElement('strong');
    label.textContent = face.label;
    const detail = document.createElement('span');
    detail.textContent = face.description;
    button.append(img, label, detail);
    button.addEventListener('click', () => selectFace(face.id));
    el.faceOptions.append(button);
  });
  el.faceStatus.textContent = state.faceLock
    ? 'Face locked. The posters that show a person will use this reference.'
    : 'No person selected. Choose a face to continue.';
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
}

function renderAnalysis() {
  el.analysisLoader.classList.add('hidden');
  el.analysisResults.classList.remove('hidden');
  renderFacePicker();
  el.frameStrip.innerHTML = state.frames.map((frame, i) => `<img src="${frame}" alt="Sampled video frame ${i + 1}">`).join('');
  const a = state.analysis;
  const claims = (a.observedClaims || []).join(' · ') || 'No claims detected—keep copy product-led.';
  const cleanup = (a.sourceOverlaysToRemove || []).join(' · ') || 'All source captions, subtitles and social-video UI.';
  el.dnaGrid.innerHTML = `
    <article class="dna-card"><span>BRAND + PRODUCT</span><h3>${escapeHtml(a.brand)} · ${escapeHtml(a.product)}</h3><p>${escapeHtml(a.packaging)}</p></article>
    <article class="dna-card"><span>TALENT CONTINUITY</span><h3>Keep the same model</h3><p>${escapeHtml(a.model)}</p></article>
    <article class="dna-card"><span>CLAIM GUARDRAILS</span><h3>Observed only</h3><p>${escapeHtml(claims)}</p></article>
    <article class="dna-card"><span>SOURCE CLEANUP</span><h3>Captions removed</h3><p>${escapeHtml(cleanup)}</p></article>
    <article class="dna-card"><span>VISUAL SYSTEM</span><h3>${escapeHtml(a.fontDirection)}</h3><div class="swatches">${(a.palette || []).map(color => `<i style="background:${escapeHtml(color)}" title="${escapeHtml(color)}"></i>`).join('')}</div></article>
    <article class="dna-card"><span>CAMPAIGN PLAN</span><h3>Four posters per ratio</h3><p>Aesthetic hero · Detailed story · Application · Before & after</p></article>`;
}

const placements = [
  { copy: 'copy-left', align: 'left', x: .06, y: .055, width: .52, height: .32, cta: '', badge: 'badge-right' },
  { copy: 'copy-center', align: 'center', x: .08, y: .045, width: .84, height: .30, cta: '', badge: 'badge-right' },
  { copy: 'copy-left', align: 'left', x: .06, y: .06, width: .50, height: .32, cta: 'right', badge: 'badge-right' },
  { copy: 'copy-right', align: 'right', x: .52, y: .06, width: .48, height: .32, cta: '', badge: 'badge-left' },
  { copy: 'copy-center', align: 'center', x: .08, y: .048, width: .84, height: .30, cta: 'center', badge: 'badge-right' }
];

// Joyun brandbook typography: Bricolage Grotesque for headlines, Montserrat
// Medium for support/subheads and Montserrat Regular for body copy.
const typeTreatments = [
  { className: 'type-joyun-hero', family: 'Bricolage Grotesque', weight: 700, leadSize: 44, focusSize: 104, uppercase: false },
  { className: 'type-joyun-soft', family: 'Bricolage Grotesque', weight: 800, leadSize: 58, focusSize: 190, uppercase: false },
  { className: 'type-joyun-caps', family: 'Bricolage Grotesque', weight: 700, leadSize: 40, focusSize: 98, uppercase: true },
  { className: 'type-joyun-wide', family: 'Bricolage Grotesque', weight: 700, leadSize: 38, focusSize: 94, uppercase: true },
  { className: 'type-joyun-poster', family: 'Bricolage Grotesque', weight: 700, leadSize: 40, focusSize: 100, uppercase: true }
];

// Canvas text only uses a web font once it is actually loaded; request every face we draw with first.
async function ensureBrandFonts() {
  if (!document.fonts?.load) return;
  await Promise.all([
    '700 48px "Bricolage Grotesque"', '800 48px "Bricolage Grotesque"', '500 24px Montserrat', '600 24px Montserrat'
  ].map(face => document.fonts.load(face).catch(() => {})));
  await document.fonts.ready?.catch?.(() => {});
}

// Average brightness of a band of the drawn poster decides light or dark headline colours.
function sampleTone(ctx, y, height) {
  const data = ctx.getImageData(0, y, 1080, height).data;
  let total = 0, count = 0;
  for (let i = 0; i < data.length; i += 64) { total += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255; count++; }
  return total / Math.max(1, count);
}

// The detailed poster's background follows the product's own packaging colours.
function getProductGradient(concept) {
  const pair = state.analysis?.productGradient;
  if (concept?.id !== 'detailed' || !Array.isArray(pair) || !validHex(pair[0]) || !validHex(pair[1])) return null;
  return { name: 'Product match', from: pair[0], to: pair[1], angle: 145 };
}

function getBrandGradient(index = 0, concept = null) {
  const productGradient = getProductGradient(concept);
  if (productGradient) return productGradient;
  const gradients = state.analysis?.brandSystem?.gradients || JOYUN_BRAND_SYSTEM.gradients;
  const map = [0, 1, 2, 4, 5];
  return gradients[map[index % map.length] % gradients.length] || gradients[0];
}

function validHex(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || '').trim());
}

function colorLuminance(hex) {
  const value = hex.slice(1);
  const channels = [0, 2, 4].map(offset => parseInt(value.slice(offset, offset + 2), 16) / 255);
  return channels.reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
}

// Keep the huge headline readable on any product-matched gradient.
function readableTextColors(colors, gradient) {
  if (!gradient?.from || gradient.name !== 'Product match') return colors;
  const average = (colorLuminance(gradient.from) + colorLuminance(gradient.to)) / 2;
  return average > .5 ? { primary: '#4E2769', accent: '#D072F7', outline: '#FFFFFF' } : { primary: '#FFFFFF', accent: '#FDF179', outline: '#4E2769' };
}

function getProductTextColors(index = 0) {
  const specified = state.analysis?.productTextColors || {};
  const palette = (state.analysis?.palette || []).filter(validHex);
  const darkPalette = [...palette].sort((a, b) => colorLuminance(a) - colorLuminance(b));
  const brightPalette = [...palette].sort((a, b) => colorLuminance(b) - colorLuminance(a));
  const primary = validHex(specified.primary) ? specified.primary : (darkPalette[0] || '#4E2769');
  const accent = validHex(specified.accent) ? specified.accent : (brightPalette.find(color => colorLuminance(color) > .55) || '#D072F7');
  const outline = validHex(specified.outline) ? specified.outline : '#FFFFFF';
  const variants = [
    { primary, accent, outline },
    { primary, accent, outline },
    { primary, accent: primary, outline },
    { primary, accent, outline },
    { primary, accent: outline, outline: primary }
  ];
  return variants[index % variants.length];
}

function getHeadlineParts(concept = {}) {
  const headline = String(concept.headline || '').trim();
  if (!headline) return { lead: '', focus: '' };
  const requested = String(concept.emphasis || '').trim();
  if (requested) {
    const start = headline.toLocaleLowerCase().lastIndexOf(requested.toLocaleLowerCase());
    if (start >= 0) {
      return {
        lead: `${headline.slice(0, start)} ${headline.slice(start + requested.length)}`.replace(/\s+/g, ' ').trim(),
        focus: headline.slice(start, start + requested.length)
      };
    }
  }
  const words = headline.split(/\s+/);
  const focusCount = words.length >= 4 ? 2 : 1;
  return { lead: words.slice(0, -focusCount).join(' '), focus: words.slice(-focusCount).join(' ') };
}

function headlineMarkup(concept) {
  const parts = getHeadlineParts(concept);
  return `${parts.lead ? `<span class="headline-lead">${escapeHtml(parts.lead)}</span>` : ''}<span class="headline-focus">${escapeHtml(parts.focus)}</span>`;
}

function fitCreativeCopy(article) {
  const preview = article.querySelector('.creative-preview');
  const copy = article.querySelector('.creative-copy');
  const lead = copy?.querySelector('.headline-lead');
  const focus = copy?.querySelector('.headline-focus');
  const support = copy?.querySelector('p');
  if (!preview?.clientWidth || !copy || !focus) return;

  const width = preview.clientWidth;
  const placement = placements[Number(article.dataset.treatment || 0)];
  const maxHeight = preview.clientHeight * placement.height;
  const big = article.dataset.concept === 'detailed';
  let leadSize = big ? Math.min(46, width * .07) : Math.min(34, width * .052);
  let focusSize = big ? Math.min(150, width * .2) : Math.min(72, width * .105);
  let supportSize = Math.min(16, width * .024);
  let scale = 1;

  for (let attempt = 0; attempt < 18; attempt += 1) {
    if (lead) lead.style.fontSize = `${Math.max(16, leadSize * scale)}px`;
    focus.style.fontSize = `${Math.max(34, focusSize * scale)}px`;
    if (support) support.style.fontSize = `${Math.max(11, supportSize * scale)}px`;
    const widest = Math.max(lead?.scrollWidth || 0, focus.scrollWidth, support?.scrollWidth || 0);
    if (copy.getBoundingClientRect().height <= maxHeight && widest <= copy.clientWidth + 1) break;
    scale *= .94;
  }
  copy.classList.toggle('copy-tight', scale < .82);
}

function scheduleCreativeCopyFit(article) {
  requestAnimationFrame(() => fitCreativeCopy(article));
  if (document.fonts?.ready) document.fonts.ready.then(() => fitCreativeCopy(article)).catch(() => {});
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(() => fitCreativeCopy(article));
    observer.observe(article.querySelector('.creative-preview'));
  }
}

function formatPrice(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (/not shown|not visible|none|n\/a|unknown|tbd|free/i.test(s) && !/\$|₹|\d/.test(s)) return '';
  return s;
}

function videoUsesCanvas(concept) {
  return ['detailed', 'application', 'before-after'].includes(concept.id);
}

function videoTreatment(concept) {
  return Math.max(0, ['lineup', 'detailed', 'application', 'before-after'].indexOf(concept.id));
}

function createCreativeCard(concept, index) {
  const article = document.createElement('article');
  const treatmentIndex = videoTreatment(concept);
  const treatment = typeTreatments[treatmentIndex];
  const textColors = readableTextColors(getProductTextColors(treatmentIndex), getBrandGradient(treatmentIndex, concept));
  const brandGradient = getBrandGradient(treatmentIndex, concept);
  const position = placements[treatmentIndex];
  article.dataset.concept = concept.id || '';
  article.className = `creative-card ${treatment.className}${videoUsesCanvas(concept) ? ' composed-preview' : ''}`;
  article.style.setProperty('--product-primary', textColors.primary);
  article.style.setProperty('--product-accent', textColors.accent);
  article.style.setProperty('--product-outline', textColors.outline);
  article.style.setProperty('--gradient-start', brandGradient.from);
  article.style.setProperty('--gradient-end', brandGradient.to);
  article.style.setProperty('--copy-x', `${position.x * 100}%`);
  article.style.setProperty('--copy-y', `${position.y * 100}%`);
  article.style.setProperty('--copy-width', `${position.width * 100}%`);
  article.style.setProperty('--copy-height', `${position.height * 100}%`);
  article.dataset.index = index;
  article.dataset.treatment = treatmentIndex;
  const placeholder = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${brandGradient.from}"/><stop offset="1" stop-color="${brandGradient.to}"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#g)"/><circle cx="760" cy="400" r="230" fill="#fff" opacity=".17"/><rect x="110" y="650" width="800" height="140" rx="70" fill="#fff" opacity=".13"/></svg>`)}`;
  state.generated[index] = { image: '', concept: { ...concept }, ready: false };
  const priceDisplay = formatPrice(concept.price);
  article.innerHTML = `
    <div class="creative-preview loading">
      <img src="${placeholder}" alt="${escapeHtml(concept.name)} visual">
      ${concept.id === 'before-after' ? '' : `<span class="recomposed-badge ${position.badge}">AI RECOMPOSED</span>`}
      <div class="creative-copy ${position.copy}"><h3>${headlineMarkup(concept)}</h3>${videoUsesCanvas(concept) ? '' : `<p>${escapeHtml(concept.support)}</p>`}</div>
      ${videoUsesCanvas(concept) ? '' : `<div class="cta-pill ${position.cta}">${priceDisplay ? `<span>${escapeHtml(priceDisplay)}</span>` : ''}<b>${escapeHtml(concept.cta || 'SHOP NOW')}</b></div>`}
    </div>
    <div class="creative-body">
      <header><strong>${escapeHtml(concept.name)} · ${escapeHtml(concept.ratio || '1:1')}</strong><div class="card-actions"><button type="button" class="ai-edit-button" data-action="edit" title="Edit with AI"><span>✦</span> Edit with AI</button><button type="button" data-action="retry" title="Regenerate">↻</button><button type="button" data-action="download" title="Download PNG" disabled>↓</button></div></header>
      <input aria-label="Headline" value="${escapeHtml(concept.headline)}" maxlength="48">
    </div>`;
  setPosterPreviewRatio(article.querySelector('.creative-preview'), concept.ratio || '1:1');
  const input = article.querySelector('input');
  input.addEventListener('input', () => {
    state.generated[index].concept.headline = input.value;
    scheduleSave();
    article.querySelector('.creative-copy h3').innerHTML = headlineMarkup(state.generated[index].concept);
    fitCreativeCopy(article);
    if (videoUsesCanvas(concept)) { clearTimeout(input.refreshTimer); input.refreshTimer = setTimeout(() => refreshCanvasPreview(index), 300); }
  });
  article.querySelector('[data-action="edit"]').addEventListener('click', () => selectEditTarget(index));
  article.querySelector('[data-action="retry"]').addEventListener('click', () => generateOne(index, article, true));
  article.querySelector('[data-action="download"]').addEventListener('click', () => downloadCreative(index));
  scheduleCreativeCopyFit(article);
  return article;
}

function refreshCopilot() {
  const item = Number.isInteger(state.editTarget) ? state.generated[state.editTarget] : null;
  el.copilotTarget.classList.toggle('empty', !item);
  el.copilotTarget.querySelector('b').textContent = item ? `@${item.concept.name}` : 'Tag an image';
  $$('.creative-card').forEach((card, index) => card.classList.toggle('edit-selected', index === state.editTarget));
  el.copilotAttachments.classList.toggle('hidden', !state.editAttachments.length);
  el.copilotAttachments.innerHTML = state.editAttachments.map((file, index) => `
    <div class="attachment-chip"><img src="${file.dataUrl}" alt=""><span>${escapeHtml(file.name)}</span><button type="button" data-remove-attachment="${index}" aria-label="Remove ${escapeHtml(file.name)}">×</button></div>`).join('');
  el.copilotAttachments.querySelectorAll('[data-remove-attachment]').forEach(button => button.addEventListener('click', () => {
    state.editAttachments.splice(Number(button.dataset.removeAttachment), 1);
    refreshCopilot();
  }));
  el.copilotSend.disabled = state.editBusy || !item?.ready || !el.copilotPrompt.value.trim();
}

function selectEditTarget(index) {
  if (!state.generated[index]?.ready) return toast('Wait for this creative to finish generating.');
  state.editTarget = index;
  refreshCopilot();
  $('#creativeCopilot').scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => el.copilotPrompt.focus(), 350);
}

function addCopilotMessage(role, html) {
  const message = document.createElement('div');
  message.className = `copilot-message ${role}`;
  message.innerHTML = role === 'assistant' ? `<span>✦</span><p>${html}</p>` : `<p>${html}</p>`;
  el.copilotThread.append(message);
  el.copilotThread.scrollTop = el.copilotThread.scrollHeight;
  return message;
}

async function fileToDataUrl(file) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function addReferenceFiles(files) {
  const available = Math.max(0, 3 - state.editAttachments.length);
  const selected = [...files].filter(file => file.type.startsWith('image/')).slice(0, available);
  if (!selected.length) return toast(available ? 'Choose a PNG, JPG or WebP image.' : 'You can add up to 3 references.');
  for (const file of selected) {
    if (file.size > 8 * 1024 * 1024) { toast(`${file.name} is larger than 8 MB.`); continue; }
    state.editAttachments.push({ name: file.name, dataUrl: await fileToDataUrl(file) });
  }
  el.copilotFiles.value = '';
  refreshCopilot();
}

async function applyCopilotEdit() {
  const index = state.editTarget;
  const item = state.generated[index];
  const instruction = el.copilotPrompt.value.trim();
  if (!item?.ready || !instruction || state.editBusy || state.videoGenerating || item.busy) return;
  state.editBusy = true;
  refreshCopilot();
  const card = $(`.creative-card[data-index="${index}"]`);
  const preview = card.querySelector('.creative-preview');
  addCopilotMessage('user', `<b>@${escapeHtml(item.concept.name)}</b> ${escapeHtml(instruction)}${state.editAttachments.length ? `<small>${state.editAttachments.length} reference${state.editAttachments.length > 1 ? 's' : ''} attached</small>` : ''}`);
  const pending = addCopilotMessage('assistant', `<span class="typing">Thinking with Groq<i></i><i></i><i></i></span>`);
  try {
    const chat = await postJson('/api/chat', {
      instruction, history: state.editMessages, referenceCount: state.editAttachments.length,
      concept: item.concept, analysis: state.analysis
    });
    state.editMessages.push({ role: 'user', content: instruction }, { role: 'assistant', content: chat.reply });
    if (state.editMessages.length > 12) state.editMessages = state.editMessages.slice(-12);
    if (chat.action !== 'edit') {
      pending.querySelector('p').textContent = chat.reply;
      el.copilotPrompt.value = '';
      return;
    }
    pending.querySelector('p').innerHTML = `<span class="typing">${escapeHtml(chat.reply)}<i></i><i></i><i></i></span>`;
    preview.classList.add('editing');
    const result = await postJson('/api/edit-image', {
      image: item.image, ratio: item.concept.ratio, instruction: chat.editInstruction || instruction,
      references: state.editAttachments.map(file => file.dataUrl), concept: item.concept, analysis: state.analysis
    });
    item.image = result.image;
    scheduleSave();
    card.querySelector('.creative-preview img').src = result.image;
    refreshCanvasPreview(index);
    pending.querySelector('p').innerHTML = `Done — I updated <b>${escapeHtml(item.concept.name)}</b>. The product-matched typography remains editable and unchanged.`;
    try {
      const composed = await composeCreative(index);
      await postJson('/api/save-creative', { image: composed, index: index + 1, slug: videoPosterSlug(item.concept) });
    } catch (saveError) { console.error('Could not save edited creative', saveError); }
    el.copilotPrompt.value = '';
    state.editAttachments = [];
    toast('Creative updated');
  } catch (error) {
    pending.querySelector('p').textContent = `I couldn't complete that request: ${error.message}`;
    toast(error.message);
  } finally {
    state.editBusy = false;
    preview.classList.remove('editing');
    refreshCopilot();
  }
}

function updateVideoGenerateButton() {
  const count = selectedPosterRatios(el.ratios).length * STATIC_POSTER_VARIANTS.length;
  el.generateButton.textContent = count ? `Generate ${count} posters` : 'Select an aspect ratio';
  el.generateButton.disabled = state.videoGenerating || !count || (state.faces.length > 1 && !state.faceLock);
}

function videoPosterSlug(concept) {
  const brand = (state.analysis?.brand || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `${brand}-${concept.id}-${(concept.ratio || '1:1').replace(':', 'x')}`;
}

async function runGeneration() {
  const ratios = selectedPosterRatios(el.ratios);
  if (!ratios.length || state.videoGenerating || state.editBusy || state.generated.some(item => item.busy)) return;
  if (state.faces.length > 1 && !state.faceLock) {
    toast('Choose which person should appear, then generate.');
    el.facePicker.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (!state.configured) {
    toast('OpenAI is required for element recomposition.');
    switchStep(1);
    return;
  }
  switchStep(3);
  const [lineup, detailed] = demoAnalysis.concepts.map(fallback =>
    state.analysis?.concepts?.find(concept => concept.id === fallback.id) || fallback);
  const concepts = [
    lineup, detailed,
    { ...lineup, id: 'application', name: STATIC_POSTER_VARIANTS[2].name },
    { ...lineup, id: 'before-after', name: STATIC_POSTER_VARIANTS[3].name }
  ];
  state.generated = [];
  state.editTarget = null;
  state.editAttachments = [];
  state.editMessages = [];
  el.creativeGrid.innerHTML = '';
  el.exportBar.classList.add('hidden');
  for (const ratio of ratios) {
    for (const concept of concepts) el.creativeGrid.append(createCreativeCard({ ...concept, ratio }, state.generated.length));
  }
  await generateAll();
}

// Canvas-composed variants use the same typography in preview and export.
async function refreshCanvasPreview(index) {
  const item = state.generated[index];
  if (!item?.ready || !videoUsesCanvas(item.concept)) return;
  const preview = el.creativeGrid.children[index]?.querySelector('.creative-preview img');
  if (!preview) return;
  const { headline } = item.concept;
  const { image } = item;
  try {
    const composed = await composeCreative(index);
    if (headline === item.concept.headline && image === item.image) preview.src = composed;
  } catch (error) { console.error('Could not compose preview', error); }
}

function updateVideoProgress() {
  const total = state.generated.length;
  const ready = state.generated.filter(item => item.ready).length;
  el.generationStatus.querySelector('span').textContent = `${ready} / ${total}`;
  el.generationStatus.querySelector('i').style.width = `${ready * 100 / total}%`;
  el.generationStatus.querySelector('p').textContent = ready === total ? 'Creative set complete'
    : state.videoGenerating ? 'Generating posters…' : 'Review failed posters to retry.';
}

async function generateAll() {
  if (state.videoGenerating || state.editBusy || state.generated.some(item => item.busy) || !state.generated.length) return;
  const cards = [...el.creativeGrid.children];
  const regenerate = $('#regenerateAll');
  state.videoGenerating = true;
  state.working++;
  el.ratios.disabled = true;
  regenerate.disabled = true;
  updateVideoGenerateButton();
  updateVideoProgress();
  try {
    for (const [index, card] of cards.entries()) await generateOne(index, card, false);
  } finally {
    state.working--;
    state.videoGenerating = false;
    el.ratios.disabled = false;
    regenerate.disabled = false;
    updateVideoGenerateButton();
    updateVideoProgress();
  }
  el.exportBar.classList.remove('hidden');
}

// Tight crop of the real product from the best video frame; it is the main packaging reference for the product-only poster.
async function cropProduct() {
  const crop = state.analysis?.productCrop;
  const frame = state.frames[Math.max(0, Math.min(state.frames.length - 1, Number(state.analysis?.bestProductFrameIndex) || 0))];
  if (!crop || !frame) return null;
  const image = await loadImage(frame);
  const padX = Math.max(crop.width * 0.12, 0.02), padY = Math.max(crop.height * 0.08, 0.02);
  const x = Math.max(0, crop.x - padX), y = Math.max(0, crop.y - padY);
  const width = Math.min(1, crop.x + crop.width + padX) - x, height = Math.min(1, crop.y + crop.height + padY) - y;
  const sx = Math.round(x * image.naturalWidth), sy = Math.round(y * image.naturalHeight);
  const sw = Math.max(2, Math.min(image.naturalWidth - sx, Math.round(width * image.naturalWidth)));
  const sh = Math.max(2, Math.min(image.naturalHeight - sy, Math.round(height * image.naturalHeight)));
  const scale = Math.min(1, 1100 / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(sw * scale)); canvas.height = Math.max(2, Math.round(sh * scale));
  canvas.getContext('2d').drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.92);
}

async function generateOne(index, card, manual) {
  const item = state.generated[index];
  if (!item || item.busy || (manual && (state.videoGenerating || state.editBusy))) return;
  item.busy = true;
  if (manual) state.working++;
  const preview = card.querySelector('.creative-preview');
  const previousMotion = card.querySelector('.poster-motion');
  preview.classList.add('loading');
  preview.classList.remove('failed');
  preview.removeAttribute('title');
  try {
    // Send ALL frames so the model has the best chance of finding the product
    const selectedFrames = state.frames.filter(Boolean);
    const productCrop = videoUsesCanvas(item.concept) ? await cropProduct().catch(() => null) : null;
    const result = await postJson('/api/generate', {
      productCrop,
      ratio: item.concept.ratio,
      sourceFrames: selectedFrames,
      styleRefs: state.styleRefs,
      concept: state.generated[index].concept,
      analysis: state.analysis,
      faceLock: state.faceLock && state.generated[index].concept.id !== 'detailed' ? state.faceLock : null
    });
    if (previousMotion) {
      previousMotion.dataset.cancelled = 'true';
      previousMotion.remove();
    }
    item.image = result.image;
    item.ready = true;
    card.querySelector('.creative-preview img').src = result.image;
    card.querySelector('[data-action="download"]').disabled = false;
    refreshCanvasPreview(index);
    try {
      const composed = await composeCreative(index);
      if (window.PosterMotion) card.append(window.PosterMotion(composed, videoPosterSlug(item.concept)));
      const saved = await postJson('/api/save-creative', {
        image: composed,
        index: index + 1,
        slug: videoPosterSlug(item.concept)
      });
      state.generated[index].savedFile = saved.filename;
    } catch (saveError) {
      console.error('Could not save composed creative', saveError);
    }
  } catch (error) {
    console.error(error);
    preview.classList.add('failed');
    preview.title = error.message;
    card.querySelector('[data-action="download"]').disabled = !item.ready;
    toast(`Creative ${index + 1}: ${error.message}`);
  } finally {
    item.busy = false;
    if (manual) state.working--;
    preview.classList.remove('loading');
    updateVideoProgress();
    scheduleSave();
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

function drawCover(ctx, image, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, align = 'left') {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
    else line = test;
  }
  if (line) lines.push(line);
  lines.slice(0, 4).forEach((value, i) => ctx.fillText(value, x, y + i * lineHeight));
  return lines.slice(0, 4).length * lineHeight;
}

async function composeCreative(index) {
  const item = state.generated[index];
  if (!item?.ready || !item.image) {
    throw new Error('Generate this recomposed creative before exporting.');
  }
  const concept = item.concept;
  const ratio = concept.ratio || '1:1';
  if (['application', 'before-after'].includes(concept.id)) {
    return composeStaticPoster(item.image, {
      ratio, variant: concept.id, product: state.analysis?.product, fullBleed: true,
      copy: { ...concept, offerPrice: formatPrice(concept.price) }
    });
  }
  const treatmentIndex = videoTreatment(concept);
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = POSTER_HEIGHTS[ratio];
  const ctx = canvas.getContext('2d');
  await ensureBrandFonts();
  const brandGradient = getBrandGradient(treatmentIndex, concept);

  // Base background gradient
  const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, brandGradient.from);
  gradient.addColorStop(1, brandGradient.to);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Render generated visual
  try { drawCover(ctx, await loadImage(item.image), canvas.width, canvas.height); } catch { }

  if (concept.id === 'detailed') {
    // Same typography as the Static generator's product poster.
    drawPosterText(ctx, { headline: concept.headline, emphasis: concept.emphasis, support: concept.support, offerPrice: formatPrice(concept.price), cta: concept.cta || '' }, state.analysis?.brand || 'Joyun');
    return canvas.toDataURL('image/png');
  }

  const position = placements[treatmentIndex];
  let anchorX, y, zoneWidth;
  if (position.align === 'right') {
    anchorX = 1015;
    y = 60;
    zoneWidth = 520;
  } else if (position.align === 'center') {
    anchorX = 540;
    y = 52;
    zoneWidth = 900;
  } else {
    anchorX = 65;
    y = 60;
    zoneWidth = 560;
  }

  ctx.textAlign = position.align;
  ctx.textBaseline = 'top';

  // Poster typography: a smaller setup phrase and an oversized hero hook.
  const treatment = typeTreatments[treatmentIndex];
  let textColors = readableTextColors(getProductTextColors(treatmentIndex), brandGradient);
  if (concept.id === 'detailed') {
    // Pick headline colours from the generated image itself, so they stay readable whatever the model painted.
    textColors = sampleTone(ctx, 0, 340) > .55
      ? { primary: '#4E2769', accent: '#D072F7', outline: '#FFFFFF' }
      : { primary: '#FFFFFF', accent: '#FDF179', outline: '#4E2769' };
  }
  const parts = getHeadlineParts(concept);
  const transformCopy = value => treatment.uppercase ? value.toLocaleUpperCase() : value;
  const fitFont = (text, startSize, minSize, maxWidth) => {
    let size = startSize;
    do {
      ctx.font = `${treatment.weight} ${size}px "${treatment.family}", Arial, sans-serif`;
      if (ctx.measureText(text).width <= maxWidth) return size;
      size -= 2;
    } while (size > minSize);
    return minSize;
  };
  ctx.lineJoin = 'round';
  let copyCursor = y;
  if (parts.lead) {
    const lead = transformCopy(parts.lead);
    const leadSize = fitFont(lead, treatment.leadSize, 24, zoneWidth);
    ctx.font = `${treatment.weight} ${leadSize}px "${treatment.family}", Arial, sans-serif`;
    ctx.fillStyle = textColors.primary;
    ctx.fillText(lead, anchorX, copyCursor);
    copyCursor += leadSize * 1.02;
  }
  const focus = transformCopy(parts.focus);
  const focusSize = fitFont(focus, treatment.focusSize, 38, zoneWidth);
  ctx.font = `${treatment.weight} ${focusSize}px "${treatment.family}", Arial, sans-serif`;
  ctx.fillStyle = textColors.accent;
  ctx.fillText(focus, anchorX, copyCursor);
  copyCursor += focusSize * .98;
  const copyHeight = copyCursor - y;

  // Support line (compact, high-contrast). The detailed poster carries the headline only.
  if (concept.support && concept.id !== 'detailed') {
    let supportSize = 23;
    do {
      ctx.font = `500 ${supportSize}px Montserrat, Arial, sans-serif`;
      if (ctx.measureText(concept.support).width <= zoneWidth - 36) break;
      supportSize--;
    } while (supportSize > 16);
    const supportWidth = ctx.measureText(concept.support).width;
    const supportY = y + copyHeight + 10;
    const supportX = position.align === 'right' ? anchorX - supportWidth - 36 : position.align === 'center' ? anchorX - (supportWidth + 36) / 2 : anchorX;
    ctx.fillStyle = textColors.accent;
    ctx.beginPath();
    ctx.roundRect(supportX, supportY, supportWidth + 36, supportSize + 18, (supportSize + 18) / 2);
    ctx.fill();
    ctx.strokeStyle = textColors.primary;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = textColors.primary;
    ctx.textAlign = 'left';
    ctx.fillText(concept.support, supportX + 18, supportY + 8);
  }

  // Feature callouts are no longer used on the detailed poster; kept for any concept that supplies them.
  const callouts = concept.id === 'detailed' ? [] : (concept.callouts || []).filter(Boolean).slice(0, 3);
  if (callouts.length) {
    const colRight = 1015, colWidth = 300;
    let cy = Math.round(canvas.height * 470 / 1080);
    ctx.textAlign = 'right';
    callouts.forEach(text => {
      let size = 30;
      do { ctx.font = `500 ${size}px Montserrat, Arial, sans-serif`; if (ctx.measureText(text).width <= colWidth) break; size--; } while (size > 18);
      ctx.fillStyle = textColors.primary;
      ctx.fillText(text, colRight, cy);
      ctx.fillStyle = textColors.accent;
      ctx.fillRect(colRight - colWidth, cy + size + 12, colWidth, 3);
      cy += size + 46;
    });
    ctx.textAlign = 'left';
  }

  // CTA pill (not on the detailed poster: headline only)
  if (concept.id !== 'detailed') {
      const priceDisplay = formatPrice(concept.price);
    const cta = concept.cta || 'SHOP NOW';
    ctx.font = '600 24px Montserrat, Arial, sans-serif';
    const ctaWidth = ctx.measureText(cta).width + 60;
    const priceWidth = priceDisplay ? ctx.measureText(priceDisplay).width + 50 : 0;
    const total = ctaWidth + priceWidth;
    const pillX = position.cta.includes('right') ? 1010 - total : position.cta.includes('center') ? (1080 - total) / 2 : 65;
    const pillY = canvas.height - 120;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, total, 64, 32);
    ctx.fill();

    if (priceDisplay) {
      ctx.fillStyle = textColors.primary;
      ctx.fillText(priceDisplay, pillX + 24, pillY + 18);
    }

    ctx.fillStyle = textColors.primary;
    ctx.beginPath();
    ctx.roundRect(pillX + priceWidth, pillY, ctaWidth, 64, 32);
    ctx.fill();
    ctx.fillStyle = textColors.outline;
    ctx.fillText(cta, pillX + priceWidth + 30, pillY + 18);

  }

  return canvas.toDataURL('image/png');
}

async function downloadCreative(index) {
  try {
    const item = state.generated[index];
    const link = document.createElement('a');
    link.download = `${videoPosterSlug(item.concept)}.png`;
    link.href = await composeCreative(index);
    link.click();
    toast(`Exported 1080 × ${POSTER_HEIGHTS[item.concept.ratio || '1:1']} PNG`);
  } catch (error) {
    toast(error.message);
  }
}

function resetProject() {
  if (state.videoGenerating || state.editBusy || state.generated.some(item => item.busy)) return;
  clearVideo();
  restorePosterRatios(el.ratios, ['1:1']);
  updateVideoGenerateButton();
  state.analysis = null;
  resetFaces();
  clearSession();
  state.generated = [];
  state.editTarget = null;
  state.editAttachments = [];
  state.editMessages = [];
  el.creativeGrid.innerHTML = '';
  el.analysisLoader.classList.remove('hidden');
  el.analysisResults.classList.add('hidden');
  switchStep(1);
}

el.videoInput.addEventListener('change', event => setVideo(event.target.files[0]));
['dragenter', 'dragover'].forEach(type => el.dropzone.addEventListener(type, event => { event.preventDefault(); el.dropzone.classList.add('dragging'); }));
['dragleave', 'drop'].forEach(type => el.dropzone.addEventListener(type, event => { event.preventDefault(); el.dropzone.classList.remove('dragging'); }));
el.dropzone.addEventListener('drop', event => setVideo(event.dataTransfer.files[0]));
$('#replaceVideo').addEventListener('click', clearVideo);
el.analyzeButton.addEventListener('click', runAnalysis);
el.generateButton.addEventListener('click', runGeneration);
el.ratios.addEventListener('change', () => {
  updateVideoGenerateButton();
  scheduleSave();
});
updateVideoGenerateButton();
$('#backToSource').addEventListener('click', () => switchStep(1));
$('#backToAnalysis').addEventListener('click', () => switchStep(2));
$('#newProject').addEventListener('click', () => {
  if ($('#modeGenTab').getAttribute('aria-selected') !== 'true') resetProject();
});
document.querySelectorAll('[data-studio-dialog]').forEach(button => {
  button.addEventListener('click', () => document.getElementById(button.dataset.studioDialog).showModal());
});
$('#regenerateAll').addEventListener('click', generateAll);
el.copilotPrompt.addEventListener('input', refreshCopilot);
el.copilotPrompt.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) applyCopilotEdit();
});
el.copilotFiles.addEventListener('change', event => addReferenceFiles(event.target.files));
el.copilotSend.addEventListener('click', applyCopilotEdit);
el.copilotTarget.querySelector('button').addEventListener('click', () => { state.editTarget = null; refreshCopilot(); });
$('#copilotCollapse').addEventListener('click', event => {
  const collapsed = $('#creativeCopilot').classList.toggle('collapsed');
  event.currentTarget.textContent = collapsed ? '+' : '−';
  event.currentTarget.setAttribute('aria-expanded', String(!collapsed));
});
$('#copySetup').addEventListener('click', async () => {
  const command = '$env:OPENAI_API_KEY = "your-new-key"; npm start';
  await navigator.clipboard.writeText(command).catch(() => { });
  toast('Setup command copied');
});
$$('.step').forEach((step, index) => step.addEventListener('click', () => {
  const target = index + 1;
  if (target === 1 || (target === 2 && state.analysis) || (target === 3 && state.generated.length)) switchStep(target);
}));

initialize().then(restoreSession);

// Generation and analysis only live in this page. Warn before a reload or the studio switch discards a running (paid) job.
window.addEventListener('beforeunload', event => {
  if (state.working > 0) { event.preventDefault(); event.returnValue = ''; }
});
