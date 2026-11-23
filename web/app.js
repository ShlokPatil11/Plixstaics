(() => {
  const $ = selector => document.querySelector(selector);
  const names = ['Botanical editorial', 'Color-block pop', 'After-hours studio', 'Soft color story', 'Product in focus'];
  const logoSource = '__PLIX_LOGO__';
  const logoCrop = [219, 164, 199, 64]; // Visible alpha bounds of the supplied PNG; keep its pixels unchanged.
  const logoCorners = ['bottom-left', 'top-right', 'top-left', 'bottom-right', 'bottom-left'];
  const promotionSides = ['left', 'right', 'left', 'right', 'left'];
  let logoPromise;
  function getBrandLogo() {
    if (!logoPromise) { const logo = new Image(); logo.src = logoSource; logoPromise = logo.decode().then(() => logo); }
    return logoPromise;
  }
  const maxCreativeReferences = 5;
  let referenceVersion = 0;
  const state = { frames: [], endFrames: [], promotionArtwork: [], selected: new Set(), packshot: null, creativeReferences: [], videoUrl: null, videoFile: null, analysis: null, analysisInputKey: null, transcript: null, audioNote: '', faces: [], faceLock: null, pickedFaceId: null, awaitingFaceSelection: false, results: Array(5).fill(null), errors: Array(5).fill(null), configured: false, busy: false, extracting: false, loadingPackshot: false, loadingReferences: false, brief: null };
  const inputs = () => document.querySelectorAll('#brief input, #brief textarea, #brief select, .frame, .face-option, #confirm-face, #capture, #remove-packshot, .remove-reference');
  function message(text, error = false) { $('#message').textContent = text; $('#message').className = error ? 'message error' : 'message'; }
  function lock() { const busy = state.busy || state.extracting || state.loadingPackshot || state.loadingReferences; inputs().forEach(el => { el.disabled = busy; }); $('#creative-references').disabled = busy || state.creativeReferences.length >= maxCreativeReferences; $('#generate').disabled = busy || !state.configured || state.awaitingFaceSelection; $('#confirm-face').disabled = busy || !state.pickedFaceId || state.pickedFaceId === state.faceLock?.id; }
  function creativeInput() { return { creativeNotes: $('#creative-notes').value.trim(), creativeReferences: state.creativeReferences }; }
  function creativeInputKey() { return JSON.stringify([$('#creative-notes').value.trim(), referenceVersion, state.faceLock?.id || null]); }
  function drawFrames() {
    $('#frames').replaceChildren();
    state.frames.forEach((frame, index) => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'frame'; button.setAttribute('aria-pressed', state.selected.has(index));
      button.setAttribute('aria-label', 'Select reference at ' + frame.time.toFixed(1) + ' seconds');
      const img = document.createElement('img'); img.src = frame.image; img.alt = 'Video frame at ' + frame.time.toFixed(1) + 's';
      const span = document.createElement('span'); span.textContent = frame.time.toFixed(1) + 's'; button.append(img, span);
      button.onclick = () => {
        if (state.selected.has(index)) state.selected.delete(index);
        else if (state.selected.size < 3) state.selected.add(index);
        else { message('Select up to three frames. Deselect one to replace it.', true); return; }
        drawFrames();
      };
      $('#frames').append(button);
    });
    $('#frame-count').textContent = state.selected.size + ' / 3 selected'; lock();
  }
  function snapshotCanvas(video, maxEdge) {
    const canvas = document.createElement('canvas'); const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  function snapshot(video, maxEdge = 1200, quality = 0.86) {
    return snapshotCanvas(video, maxEdge).toDataURL('image/jpeg', quality);
  }
  function videoEvent(video, name, start) {
    return new Promise((resolve, reject) => {
      const cleanup = () => { clearTimeout(timer); video.removeEventListener(name, success); video.removeEventListener('error', failure); };
      const success = () => { cleanup(); resolve(); };
      const failure = () => { cleanup(); reject(new Error('This video could not be decoded. Try an MP4 with H.264 video.')); };
      const timer = setTimeout(() => { cleanup(); reject(new Error('Video decoding timed out. Try a shorter MP4.')); }, 15000);
      video.addEventListener(name, success, { once: true }); video.addEventListener('error', failure, { once: true }); start();
    });
  }
  async function loadVideo(file) {
    if (!file || state.busy || state.extracting || state.loadingPackshot || state.loadingReferences) return;
    if (!file.type.startsWith('video/') || file.size > 200 * 1024 * 1024) { message('Choose a video under 200 MB.', true); return; }
    if (state.results.some(Boolean)) { state.pendingVideo = file; $('#replace-dialog').showModal(); return; }
    state.extracting = true; lock(); message('Finding reference frames…');
    state.videoFile = file; state.analysis = null; state.audioNote = ''; $('#analysis-summary').hidden = true;
    state.analysisInputKey = null; state.transcript = null; renderCreativeReferences();
    state.faces = []; state.faceLock = null; state.pickedFaceId = null; state.awaitingFaceSelection = false; $('#face-picker').hidden = true;
    state.subjectReferences = null; state.endFrames = []; state.promotionArtwork = []; state.promotionRecovery = null;
    state.errors.fill(null); renderCards(); $('#progress').hidden = true;
    $('#product').value = ''; $('#tagline').value = ''; $('#background').value = '';
    state.packshot = null; $('#packshot').value = ''; $('#packshot-info').hidden = true;
    const video = $('#video'); video.controls = false; state.frames = []; state.selected.clear(); drawFrames(); $('#reference-section').hidden = true;
    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl); state.videoUrl = URL.createObjectURL(file);
    try {
      await videoEvent(video, 'loadeddata', () => { video.src = state.videoUrl; video.load(); });
      if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 180) throw new Error('Choose a video up to 3 minutes long.');
      for (let i = 0; i < 10; i++) {
        const time = Math.max(0, Math.min(video.duration * (i + 0.5) / 10, video.duration - 0.001));
        if (Math.abs(video.currentTime - time) > 0.0001) await videoEvent(video, 'seeked', () => { video.currentTime = time; });
        state.frames.push({ image: snapshot(video), analysisImage: snapshot(video, 768, 0.72), time });
      }
      const endingWindow = Math.min(3, video.duration * 0.35);
      for (const fraction of [1, 0.65, 0.35, 0.14, 0.01]) {
        const time = video.duration - endingWindow * fraction;
        if (Math.abs(video.currentTime - time) > 0.0001) await videoEvent(video, 'seeked', () => { video.currentTime = time; });
        const preview = snapshot(video, 900, 0.8);
        const image = preview.length <= 450000 ? preview : snapshot(video, 540, 0.68);
        state.endFrames.push({ time, image, source: snapshotCanvas(video, 1440) });
      }
      video.currentTime = 0;
      state.selected.add(0); drawFrames();
      $('#video-name').textContent = file.name; $('#video-size').textContent = (file.size / 1024 / 1024).toFixed(1) + ' MB · ' + Math.round(video.duration) + ' sec';
      $('#reference-section').hidden = false; $('#upload-hint').textContent = 'Video ready. Choose another to replace it.';
      message(state.configured ? 'Video ready. Starting automatic analysis…' : 'Video ready. Connect OpenAI once to analyze and create all five posters automatically.');
    } catch (error) { state.frames = []; state.endFrames = []; state.selected.clear(); drawFrames(); message(error.message, true); }
    finally { state.extracting = false; video.controls = true; $('#video-file').value = ''; lock(); }
    if (state.frames.length && state.configured) await autoCreate();
  }
  $('#video-file').onchange = event => loadVideo(event.target.files[0]);
  const dropzone = $('#dropzone');
  ['dragenter', 'dragover'].forEach(name => dropzone.addEventListener(name, event => { event.preventDefault(); dropzone.classList.add('dragging'); }));
  ['dragleave', 'drop'].forEach(name => dropzone.addEventListener(name, event => { event.preventDefault(); dropzone.classList.remove('dragging'); }));
  dropzone.addEventListener('drop', event => loadVideo(event.dataTransfer.files[0]));
  $('#capture').onclick = () => {
    if (state.selected.size >= 3) { message('Deselect a frame before capturing another.', true); return; }
    const video = $('#video'); if (video.seeking || video.readyState < 2) { message('Wait for the video frame to load.', true); return; }
    state.frames.push({ image: snapshot(video), time: video.currentTime }); state.selected.add(state.frames.length - 1); drawFrames();
  };
  $('#packshot').onchange = async event => {
    const file = event.target.files[0]; if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) { message('Choose a JPG, PNG or WebP packshot under 15 MB.', true); event.target.value = ''; return; }
    const url = URL.createObjectURL(file); state.loadingPackshot = true; lock();
    try {
      const img = new Image(); img.src = url; await img.decode();
      const canvas = document.createElement('canvas'); const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      state.packshot = canvas.toDataURL('image/jpeg', 0.86); $('#packshot-preview').src = state.packshot; $('#packshot-info').hidden = false; $('#packshot-name').textContent = file.name;
      message('Packshot added as the packaging reference.');
    } catch { message('Could not read that image.', true); }
    finally { URL.revokeObjectURL(url); state.loadingPackshot = false; lock(); }
  };
  $('#remove-packshot').onclick = () => { state.packshot = null; $('#packshot').value = ''; $('#packshot-info').hidden = true; };
  function renderCreativeReferences() {
    const uses = state.analysis && state.analysisInputKey === creativeInputKey() ? state.analysis.referenceUses : [];
    const labels = { logo: 'Logo', theme: 'Theme', layout: 'Layout', product: 'Product detail', other: 'Visual inspiration' };
    const list = $('#reference-list');
    list.replaceChildren();
    state.creativeReferences.forEach((reference, index) => {
      const row = document.createElement('div'); row.className = 'packshot-info';
      const preview = document.createElement('img'); preview.src = reference.image; preview.alt = '';
      const name = document.createElement('span'); name.textContent = reference.name;
      const use = uses?.find(item => item.index === index);
      if (use) {
        const label = document.createElement('small'); label.className = 'reference-use';
        label.textContent = labels[use.role] + (use.guidance ? ' · ' + use.guidance : '');
        name.append(label);
      }
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-button remove-reference'; remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + reference.name);
      remove.onclick = () => {
        state.creativeReferences = state.creativeReferences.filter(item => item !== reference);
        referenceVersion++;
        renderCreativeReferences(); lock();
      };
      row.append(preview, name, remove); list.append(row);
    });
    $('#reference-count').textContent = state.creativeReferences.length + ' / ' + maxCreativeReferences + ' attached';
  }
  async function prepareCreativeReference(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) throw new Error('Choose a JPG, PNG or WebP up to 15 MB.');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      const width = img.naturalWidth || img.width; const height = img.naturalHeight || img.height;
      const canvas = document.createElement('canvas');
      for (const maxEdge of [1200, 800, 480, 320]) {
        const scale = Math.min(1, maxEdge / Math.max(width, height));
        canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        const image = canvas.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', 0.91);
        if (image.length > 6 && image.length <= 650000) return { name: file.name.slice(0, 255), image };
      }
      throw new Error('This reference could not be resized.');
    } finally { URL.revokeObjectURL(url); }
  }
  $('#creative-references').onchange = async event => {
    const files = Array.from(event.target.files);
    event.target.value = '';
    if (!files.length || state.loadingReferences) return;
    state.loadingReferences = true; lock();
    const errors = [];
    const references = [...state.creativeReferences];
    try {
      for (const file of files) {
        if (references.length >= maxCreativeReferences) { errors.push('You can attach up to five reference images.'); break; }
        try { references.push(await prepareCreativeReference(file)); }
        catch (error) { errors.push(file.name + ' — ' + (error.message || 'Could not read this image.')); }
      }
      const added = references.length - state.creativeReferences.length;
      state.creativeReferences = references;
      if (added) referenceVersion++;
      renderCreativeReferences();
      message([added ? added + (added === 1 ? ' reference added.' : ' references added.') : '', ...errors].filter(Boolean).join(' '), Boolean(errors.length));
    } finally { state.loadingReferences = false; lock(); }
  };
  $('#creative-notes').addEventListener('input', () => { renderCreativeReferences(); lock(); });
  function makeBrief() {
    if (!state.frames.length || !state.selected.size) throw new Error('Upload a video and select at least one reference frame.');
    const taglines = $('#tagline').value.split('\n').map(t => t.trim()).filter(Boolean);
    if (![1, 5].includes(taglines.length) || taglines.some(t => t.length > 90)) throw new Error('Enter one tagline for all five posters, or five lines with one tagline per poster (90 characters each).');
    if (!$('#product').value.trim()) throw new Error('Add your product name.');
    const selectedUnchanged = state.referenceSelection === JSON.stringify([...state.selected]);
    const fallbackFrames = [...state.selected].map(i => state.frames[i].image);
    const refs = selectedUnchanged && state.subjectReferences ? state.subjectReferences : state.faceLock ? { frames: [state.faceLock.image, ...fallbackFrames.slice(0, 3)], referenceRoles: ['person', ...fallbackFrames.slice(0, 3).map(() => 'scene')] } : { frames: fallbackFrames, referenceRoles: fallbackFrames.map(() => 'scene') };
    return { product: $('#product').value.trim(), taglines, background: $('#background').value.trim(), format: $('#format').value, quality: $('#quality').value, ...refs, packshot: state.packshot, ...creativeInput(), referenceUses: state.analysis?.referenceUses || [], promotionArtwork: state.promotionArtwork, promotionStyle: state.analysis?.promotionStyle || '', faceLock: state.faceLock ? { id: state.faceLock.id, description: state.faceLock.description } : null };
  }
  function cropPromotion(promotion, manual = false) {
    const { source } = state.endFrames[promotion.endFrameIndex];
    const crop = document.createElement('canvas');
    const padding = manual ? [[0, 0], [0.015, 0.009]] : [[0.025, 0.012], [0.07, 0.024], [0.1, 0.04], [0.012, 0.005]];
    const ctx = crop.getContext('2d', { willReadFrequently: true });
    for (const [padX, padY] of padding) {
      const x = Math.max(0, Math.floor((promotion.x - padX) * source.width));
      const y = Math.max(0, Math.floor((promotion.y - padY) * source.height));
      const right = Math.min(source.width, Math.ceil((promotion.x + promotion.width + padX) * source.width));
      const bottom = Math.min(source.height, Math.ceil((promotion.y + promotion.height + padY) * source.height));
      crop.width = right - x; crop.height = bottom - y;
      ctx.drawImage(source, x, y, crop.width, crop.height, 0, 0, crop.width, crop.height);
      const pixels = ctx.getImageData(0, 0, crop.width, crop.height);
      const bounds = isolatePromotionLettering(pixels);
      if (!bounds || bounds.width < promotion.width * source.width * 0.42 || bounds.height < promotion.height * source.height * 0.38) continue;
      crop.width = bounds.width; crop.height = bounds.height;
      ctx.putImageData(pixels, -bounds.left, -bounds.top);
      return crop;
    }
    return null;
  }
  const picker = $('#promotion-picker');
  const pickerCanvas = $('#promotion-frame');
  let selectedFrame = 0, selectedRegion = null, dragStart = null;
  function drawPromotionFrame() {
    const { source } = state.endFrames[selectedFrame];
    const scale = Math.min(1, 470 / Math.max(source.width, source.height));
    pickerCanvas.width = Math.round(source.width * scale);
    pickerCanvas.height = Math.round(source.height * scale);
    const ctx = pickerCanvas.getContext('2d');
    ctx.drawImage(source, 0, 0, pickerCanvas.width, pickerCanvas.height);
    if (!selectedRegion) return;
    const { x, y, width, height } = selectedRegion;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.strokeRect(x * pickerCanvas.width, y * pickerCanvas.height, width * pickerCanvas.width, height * pickerCanvas.height);
  }
  function openPromotionPicker(promotion) {
    const options = state.endFrames.map(({ time }, index) => {
      const option = document.createElement('option'); option.value = index;
      option.textContent = time.toFixed(2) + ' s'; return option;
    });
    const frameSelect = $('#promotion-frame-select');
    frameSelect.replaceChildren(...options); frameSelect.value = promotion.endFrameIndex;
    selectedFrame = promotion.endFrameIndex; selectedRegion = null; dragStart = null;
    $('#promotion-picker-title').textContent = 'Select “' + promotion.text + '”';
    $('#promotion-picker-message').textContent = '';
    $('#apply-promotion-crop').disabled = true;
    drawPromotionFrame(); if (!picker.open) picker.showModal();
  }
  $('#promotion-frame-select').onchange = event => {
    selectedFrame = Number(event.target.value); selectedRegion = null; dragStart = null;
    $('#apply-promotion-crop').disabled = true; drawPromotionFrame();
  };
  function pickerPoint(event) {
    const bounds = pickerCanvas.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) };
  }
  pickerCanvas.onpointerdown = event => {
    pickerCanvas.setPointerCapture(event.pointerId);
    dragStart = pickerPoint(event); selectedRegion = null;
    $('#apply-promotion-crop').disabled = true; drawPromotionFrame();
  };
  pickerCanvas.onpointermove = event => {
    if (!dragStart) return;
    const point = pickerPoint(event);
    selectedRegion = { x: Math.min(dragStart.x, point.x), y: Math.min(dragStart.y, point.y), width: Math.abs(dragStart.x - point.x), height: Math.abs(dragStart.y - point.y) };
    drawPromotionFrame();
  };
  pickerCanvas.onpointerup = pickerCanvas.onpointercancel = () => {
    dragStart = null;
    $('#apply-promotion-crop').disabled = !selectedRegion || selectedRegion.width < 0.02 || selectedRegion.height < 0.02;
  };
  $('#apply-promotion-crop').onclick = async () => {
    const recovery = state.promotionRecovery;
    if (!recovery || !selectedRegion) return;
    const promotion = recovery.analysis.promotions[recovery.index];
    const artwork = cropPromotion({ ...selectedRegion, endFrameIndex: selectedFrame }, true);
    if (!artwork) {
      $('#promotion-picker-message').textContent = 'Couldn’t isolate that selection. Include all the lettering and a little space on every side, or try another frame.';
      return;
    }
    recovery.artwork[recovery.index] = artwork;
    picker.close(); await autoCreate();
  };
  $('#close-promotion-picker').onclick = () => picker.close();
  async function checkPromotionCutouts(promotions, artwork) {
    const cutouts = artwork.map((cutout, index) => {
      const preview = document.createElement('canvas');
      const scale = Math.min(1, 720 / Math.max(cutout.width, cutout.height));
      preview.width = Math.round(cutout.width * scale); preview.height = Math.round(cutout.height * scale);
      const ctx = preview.getContext('2d');
      ctx.fillStyle = '#777777'; ctx.fillRect(0, 0, preview.width, preview.height);
      ctx.drawImage(cutout, 0, 0, preview.width, preview.height);
      return { text: promotions[index].text, image: preview.toDataURL('image/jpeg', 0.84) };
    });
    return (await api('/api/promotion/check', { cutouts })).checks;
  }
  function removeExtraPromotionCopy(cutout, erase) {
    if (!erase.length) return cutout;
    if (erase.some(box => box.width === 1 && box.height === 1)) return null;
    const ctx = cutout.getContext('2d');
    const bounds = promotionEraseBounds(ctx.getImageData(0, 0, cutout.width, cutout.height), erase);
    for (const { x, y, width, height } of bounds) {
      ctx.clearRect(x, y, width, height);
    }
    // Close the space left beneath the title and offer after the copy is removed.
    const { data } = ctx.getImageData(0, 0, cutout.width, cutout.height);
    let end = data.length - 1;
    while (end > 0 && data[end] < 20) end -= 4;
    if (end < 0) return null;
    const height = Math.floor(end / (cutout.width * 4)) + 1;
    if (height === cutout.height) return cutout;
    const trimmed = document.createElement('canvas'); trimmed.width = cutout.width; trimmed.height = height;
    trimmed.getContext('2d').drawImage(cutout, 0, 0);
    return trimmed;
  }
  async function cropFrame(crop, quality = 0.95) {
    if (!crop || !Number.isInteger(crop.frameIndex) || !state.frames[crop.frameIndex] || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(crop[key])) || crop.x < 0 || crop.y < 0 || crop.width <= 0 || crop.height <= 0 || crop.x >= 1 || crop.y >= 1) throw new Error('Video analysis returned an incomplete face or product reference. Please retry analysis.');
    const img = new Image(); img.src = state.frames[crop.frameIndex].image; await img.decode();
    const x = Math.round(crop.x * img.naturalWidth); const y = Math.round(crop.y * img.naturalHeight);
    const width = Math.max(2, Math.min(img.naturalWidth - x, Math.round(crop.width * img.naturalWidth)));
    const height = Math.max(2, Math.min(img.naturalHeight - y, Math.round(crop.height * img.naturalHeight)));
    const canvas = document.createElement('canvas'); const maxEdge = quality < 0.95 ? 720 : 1200; const scale = Math.min(1, maxEdge / Math.max(width, height)); canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    canvas.getContext('2d').drawImage(img, x, y, width, height, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }
  async function isolateReferences(analysis) {
    if (!Array.isArray(analysis?.referenceCrops) || !analysis.referenceCrops.length || !analysis.referenceCrops.some(crop => crop?.role === 'product') || (!state.faceLock && !analysis.referenceCrops.some(crop => crop?.role === 'person'))) throw new Error('Video analysis did not return usable subject references. Click Create 5 posters to retry analysis.');
    const frames = state.faceLock ? [state.faceLock.image] : []; const referenceRoles = state.faceLock ? ['person'] : [];
    for (const crop of analysis.referenceCrops.filter(crop => !state.faceLock || crop.role !== 'person').slice(0, state.faceLock ? 3 : 4)) {
      frames.push(await cropFrame(crop)); referenceRoles.push(crop.role);
    }
    return { frames, referenceRoles };
  }
  function renderFaces() {
    $('#face-picker').hidden = state.faces.length < 2;
    $('#face-options').replaceChildren();
    state.faces.forEach(person => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'face-option'; button.setAttribute('aria-pressed', state.pickedFaceId === person.id); button.setAttribute('aria-label', 'Select ' + person.label);
      const img = document.createElement('img'); img.src = person.image; img.alt = person.label;
      const label = document.createElement('strong'); label.textContent = person.label;
      const detail = document.createElement('span'); detail.textContent = person.description;
      button.append(img, label, detail); button.onclick = () => { state.pickedFaceId = person.id; renderFaces(); }; $('#face-options').append(button);
    });
    $('#face-lock-status').textContent = state.faceLock ? 'Face locked: ' + state.faceLock.label + '. This reference is used for all five posters.' : 'No person selected. Choose a face to continue.';
    $('#confirm-face').textContent = state.faceLock ? 'Use selected person for new batch' : 'Lock selected person & create posters'; lock();
  }
  async function useFace(person) {
    state.faceLock = person; state.pickedFaceId = person.id; state.awaitingFaceSelection = false; renderFaces(); await autoCreate();
  }
  $('#confirm-face').onclick = async () => {
    if (state.busy || !state.pickedFaceId) return;
    const person = state.faces.find(candidate => candidate.id === state.pickedFaceId); if (!person) return;
    if (state.results.some(Boolean)) { state.pendingFace = person; state.pendingVideo = null; state.pendingReanalyze = false; $('#replace-dialog').showModal(); return; }
    await useFace(person);
  };
  async function api(path, body, contentType = 'application/json') {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': contentType }, body: contentType === 'application/json' ? JSON.stringify(body) : body, signal: AbortSignal.timeout(150000) });
    let data; try { data = await response.json(); } catch { throw new Error('The server returned an invalid response. Please retry.'); }
    if (!response.ok) throw new Error(data.error || 'Video analysis failed.'); return data;
  }
  async function videoAudio(file) {
    // Decode and resample in browser memory. No real-time playback or recording is needed.
    let decoded;
    try {
      const context = new OfflineAudioContext(1, 1, 16000);
      decoded = await context.decodeAudioData(await file.arrayBuffer());
    } catch {
      if (file.size <= 24000000 && ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) return { body: file, type: file.type };
      throw new Error('Audio could not be decoded in this browser; analysis used visual frames only.');
    }
    const length = Math.min(decoded.length, 16000 * 180); const bytes = new ArrayBuffer(44 + length * 2); const view = new DataView(bytes);
    const text = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
    text(0, 'RIFF'); view.setUint32(4, 36 + length * 2, true); text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, length * 2, true);
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i)); let energy = 0;
    for (let i = 0; i < length; i++) { let sample = 0; for (const channel of channels) sample += channel[i] / channels.length; sample = Math.max(-1, Math.min(1, sample)); energy += sample * sample; view.setInt16(44 + i * 2, sample < 0 ? sample * 32768 : sample * 32767, true); }
    if (!length || energy / length < 0.0000001) return null;
    return { body: new Blob([bytes], { type: 'audio/wav' }), type: 'audio/wav' };
  }
  async function autoCreate() {
    if (state.busy || state.extracting || state.loadingPackshot || state.loadingReferences || !state.configured || !state.frames.length || (state.awaitingFaceSelection && !state.faceLock)) return;
    state.busy = true; lock(); $('#progress').hidden = false; $('#generate').textContent = 'Understanding your video…';
    let ready = false;
    try {
      const inputKey = creativeInputKey();
      if (!state.analysis || state.analysisInputKey !== inputKey) {
        $('#progress').textContent = 'Listening to the video and reading its product story…'; message('AI is choosing references and writing five taglines for you.');
        if (state.transcript === null) {
          state.transcript = ''; state.audioNote = '';
          try { const audio = await videoAudio(state.videoFile); if (audio) state.transcript = (await api('/api/transcribe', audio.body, audio.type)).transcript; else state.audioNote = 'No audible track detected; visual analysis used.'; }
          catch (error) { state.audioNote = 'Audio unavailable: ' + error.message + ' Visual analysis used.'; }
        }
        $('#progress').textContent = 'Identifying the product, checking the ending for offers and writing five taglines…';
        const frames = state.frames.slice(0, 10).map(frame => ({ image: frame.analysisImage || frame.image, time: frame.time }));
        const endFrames = state.endFrames.map(({ time, image }) => ({ time, image }));
        const recovery = state.promotionRecovery?.key === inputKey ? state.promotionRecovery : null;
        const analysis = recovery?.analysis || await api('/api/analyze', { frames, endFrames, transcript: state.transcript, ...creativeInput(), supportsFaceSelection: true, faceLock: state.faceLock ? { id: state.faceLock.id, description: state.faceLock.description, image: state.faceLock.image } : null });
        if (!analysis || typeof analysis !== 'object') throw new Error('Video analysis was incomplete. Please retry analysis.');
        if (analysis.faceSelectionRequired || (!state.faceLock && Array.isArray(analysis.people) && analysis.people.length > 1)) {
          if (!Array.isArray(analysis.people) || analysis.people.length < 2) throw new Error('Could not read the detected faces. Please retry analysis.');
          state.faces = await Promise.all(analysis.people.map(async person => ({ ...person, image: await cropFrame(person, 0.9) })));
          state.pickedFaceId = null; state.awaitingFaceSelection = true; renderFaces();
          $('#progress').textContent = 'Multiple people found. Choose who should appear in your posters.'; message('Select and lock a face to continue. No posters have been generated yet.'); return;
        }
        if (!Array.isArray(analysis.referenceIndices) || !Array.isArray(analysis.taglines) || typeof analysis.product !== 'string' || typeof analysis.background !== 'string') throw new Error('Video analysis was incomplete. Please retry analysis.');
        if (!state.faceLock && analysis.people?.length === 1) {
          const person = analysis.people[0]; state.faceLock = { ...person, image: await cropFrame(person, 0.9) }; state.pickedFaceId = person.id;
        }
        const references = await isolateReferences(analysis);
        const promotions = analysis.promotions || [];
        const artwork = promotions.map((promotion, index) => recovery?.artwork[index] || cropPromotion(promotion));
        let failed = artwork.indexOf(null);
        let cleanArtwork = artwork;
        if (artwork.length && failed === -1) {
          state.promotionRecovery = { key: creativeInputKey(), analysis, index: 0, artwork };
          $('#progress').textContent = 'Checking the sale title and offer.';
          const checks = await checkPromotionCutouts(promotions, artwork);
          failed = checks.findIndex(check => check.reselect);
          if (failed === -1) {
            cleanArtwork = artwork.map((cutout, index) => removeExtraPromotionCopy(cutout, checks[index].erase)).filter(Boolean);
            if (!cleanArtwork.length) failed = 0;
          }
        }
        if (failed !== -1) {
          state.promotionRecovery = { key: creativeInputKey(), analysis, index: failed, artwork };
          $('#progress').textContent = 'Select the sale lettering to continue.';
          openPromotionPicker(promotions[failed]);
          return;
        }
        state.promotionRecovery = null; state.promotionArtwork = cleanArtwork;
        state.analysis = analysis; state.subjectReferences = references;
        state.analysisInputKey = creativeInputKey(); state.awaitingFaceSelection = false; renderCreativeReferences();
        state.selected = new Set(analysis.referenceIndices); drawFrames(); state.referenceSelection = JSON.stringify([...state.selected]);
        $('#product').value = state.analysis.product; $('#tagline').value = state.analysis.taglines.join('\n'); $('#background').value = state.analysis.background;
        $('#detected-product').textContent = state.analysis.product; $('#detected-person').textContent = state.analysis.person;
        $('#detected-story').textContent = state.analysis.summary; $('#detected-story').hidden = !state.analysis.summary;
        $('#detected-promotion').textContent = promotions.map(promotion => promotion.text).join(' · ');
        $('#promotion-summary').hidden = !promotions.length;
        $('#analysis-note').textContent = [state.analysis.reason, state.audioNote].filter(Boolean).join(' '); $('#analysis-summary').hidden = false;
      }
      state.brief = makeBrief(); ready = true;
    } catch (error) { message(error.message, true); $('#progress').textContent = 'Analysis could not finish. Click Create 5 posters to retry.'; }
    finally { state.busy = false; lock(); $('#generate').textContent = 'Create 5 posters'; }
    if (ready) { state.results.fill(null); state.errors.fill(null); await run([0, 1, 2, 3, 4]); }
  }
  async function compose(image, brief, index) {
    const img = new Image(); img.src = 'data:image/png;base64,' + image; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = brief.format === 'portrait' ? 1350 : 1080;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const logoReference = brief.creativeReferences[brief.referenceUses.find(item => item.role === 'logo')?.index];
    let logo; let source;
    if (logoReference) {
      logo = new Image(); logo.src = logoReference.image; await logo.decode();
      source = [0, 0, logo.naturalWidth, logo.naturalHeight];
    } else {
      logo = await getBrandLogo(); source = logoCrop;
    }
    const scale = Math.min(canvas.width * 0.16 / source[2], canvas.height * 0.08 / source[3]);
    const width = source[2] * scale; const height = source[3] * scale; const margin = Math.round(canvas.width * 0.045);
    const corner = brief.promotionArtwork.length ? 'bottom-left' : logoCorners[index]; const x = corner.endsWith('right') ? canvas.width - margin - width : margin; const y = corner.startsWith('top') ? margin : canvas.height - margin - height;
    ctx.drawImage(logo, ...source, x, y, width, height);
    if (brief.promotionArtwork.length) {
      const gap = canvas.height * 0.015;
      const maxWidth = canvas.width * 0.43;
      const maxHeight = canvas.height * 0.435 - gap * brief.promotionArtwork.length;
      const widest = Math.max(...brief.promotionArtwork.map(artwork => artwork.width));
      const combinedHeight = brief.promotionArtwork.reduce((sum, artwork) => sum + artwork.height, 0);
      const groupScale = Math.min(maxWidth / widest, maxHeight / combinedHeight);
      let top = canvas.height * 0.075;
      for (const artwork of brief.promotionArtwork) {
        const letteringWidth = Math.round(artwork.width * groupScale);
        const letteringHeight = Math.round(artwork.height * groupScale);
        const left = promotionSides[index] === 'left' ? margin : canvas.width - margin - letteringWidth;
        ctx.drawImage(artwork, left, Math.round(top), letteringWidth, letteringHeight);
        top += letteringHeight + gap;
      }
      const right = promotionSides[index] === 'right';
      const tagline = brief.taglines[brief.taglines.length === 1 ? 0 : index];
      drawPromotionTagline(ctx, tagline, right ? canvas.width - margin : margin, top, maxWidth, right);
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png')); if (!blob) throw new Error('Could not export the poster. Retry this variation.');
    return URL.createObjectURL(blob);
  }
  function drawPromotionTagline(ctx, tagline, anchor, top, maxWidth, right) {
    const words = tagline.split(/\s+/);
    const fontSize = Math.round(maxWidth * 0.079);
    ctx.font = '700 ' + fontSize + 'px Arial, sans-serif';
    let lines = [tagline];
    if (ctx.measureText(tagline).width > maxWidth && words.length > 1) {
      let best = Infinity;
      for (let split = 1; split < words.length; split++) {
        const candidate = [words.slice(0, split).join(' '), words.slice(split).join(' ')];
        const width = Math.max(...candidate.map(line => ctx.measureText(line).width));
        if (width < best) { best = width; lines = candidate; }
      }
    }
    ctx.textAlign = right ? 'right' : 'left'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#14142b'; ctx.fillStyle = '#fff'; ctx.lineWidth = 4;
    lines.forEach((line, row) => {
      const y = top + row * fontSize * 1.05;
      ctx.strokeText(line, anchor, y, maxWidth);
      ctx.fillText(line, anchor, y, maxWidth);
    });
  }
  function download(index) { const link = document.createElement('a'); link.href = state.results[index]; link.download = 'plix-' + names[index].toLowerCase().replaceAll(' ', '-') + '.png'; document.body.append(link); link.click(); link.remove(); }
  function showPoster(index) { $('#large-poster').src = state.results[index]; $('#dialog-title').textContent = names[index]; $('#modal-download').onclick = () => download(index); $('#poster-dialog').showModal(); }
  function renderCards() {
    $('#results').replaceChildren();
    names.forEach((name, index) => {
      const card = document.createElement('article'); card.className = 'poster-card';
      const visual = document.createElement('div'); visual.className = 'poster-visual theme-' + index; visual.style.aspectRatio = state.brief?.format === 'portrait' ? '4 / 5' : '1';
      if (state.results[index]) {
        const button = document.createElement('button'); button.className = 'poster-open'; button.type = 'button'; button.setAttribute('aria-label', 'Preview ' + name);
        const img = document.createElement('img'); img.src = state.results[index]; img.alt = name + ' poster'; button.append(img); button.onclick = () => showPoster(index); visual.append(button);
      } else {
        const sample = document.createElement('div'); sample.className = 'sample';
        const brand = document.createElement('canvas'); brand.width = logoCrop[2]; brand.height = logoCrop[3]; brand.className = 'sample-logo'; brand.setAttribute('aria-label', 'PLIX'); getBrandLogo().then(logo => brand.getContext('2d').drawImage(logo, ...logoCrop, 0, 0, brand.width, brand.height)).catch(() => {});
        const title = document.createElement('span'); title.textContent = ['A fresh\nperspective.', 'A little\neveryday magic.', 'Good vibes.\nGreat color.', 'Your moment\nto glow.', 'Simply\nfeel good.'][index];
        const shape = document.createElement('div'); shape.className = 'sample-shape'; sample.append(brand, title, shape); visual.append(sample);
        const badge = document.createElement('span'); badge.className = 'sample-badge'; badge.textContent = state.errors[index] ? 'Needs retry' : state.busy ? (state.active?.has(index) ? 'Generating…' : 'Queued') : 'Layout preview'; visual.append(badge);
      }
      const footer = document.createElement('div'); footer.className = 'poster-footer'; const label = document.createElement('strong'); label.textContent = name; footer.append(label);
      if (state.results[index]) { const button = document.createElement('button'); button.type = 'button'; button.className = 'text-button'; button.textContent = 'Download'; button.onclick = () => download(index); footer.append(button); }
      if (state.errors[index]) {
        const error = document.createElement('p'); error.className = 'card-error'; error.textContent = state.errors[index];
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Retry variation'; retry.className = 'retry'; retry.disabled = state.busy; retry.onclick = () => run([index]); footer.append(error, retry);
      }
      card.append(visual, footer); $('#results').append(card);
    });
    const count = state.results.filter(Boolean).length; $('#result-count').textContent = count + ' / 5 ready'; $('#results-label').textContent = count ? 'Your campaign, five ways.' : state.busy ? 'Your campaign is taking shape.' : 'One video. Five fresh directions.';
    $('#download-all').hidden = !count; $('#download-all').disabled = state.busy;
  }
  async function generateOne(index) {
    state.active.add(index); state.errors[index] = null; renderCards();
    try {
      const { promotionArtwork, ...brief } = state.brief;
      const promoLayout = promotionArtwork.length ? { hasPromotion: true, promotionSide: promotionSides[index] } : { hasPromotion: false };
      const response = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...brief, ...promoLayout, variation: index }), signal: AbortSignal.timeout(270000) });
      let data; try { data = await response.json(); } catch { throw new Error('The server returned an invalid response. Please retry.'); }
      if (!response.ok) throw new Error(data.error || 'Generation failed.');
      state.results[index] = await compose(data.image, state.brief, index);
    } catch (error) { state.errors[index] = error.name === 'TimeoutError' ? 'Request timed out. A previous request may still incur a charge.' : error.message; }
    finally { state.active.delete(index); renderCards(); }
  }
  async function run(indices) {
    if (state.busy) return;
    state.busy = true; state.active = new Set(); lock(); $('#generate').textContent = 'Creating your posters…'; $('#progress').hidden = false; $('#progress').textContent = 'Keep this page open while your posters are generated.'; message('Generating with your selected reference frames. This can take several minutes.');
    const queue = [...indices];
    const work = async () => { while (queue.length) { await generateOne(queue.shift()); $('#progress').textContent = state.results.filter(Boolean).length + ' of 5 posters ready. Keep this page open.'; } };
    await Promise.all([work(), work()]); state.busy = false; lock(); renderCards(); $('#generate').textContent = 'Create 5 posters';
    const count = state.results.filter(Boolean).length; $('#progress').textContent = count === 5 ? 'All five posters are ready to review.' : count + ' of 5 ready. Retry the failed variations below.';
    message(count === 5 ? 'Ready. Your video has become five posters with AI-written taglines. Review before publishing.' : 'Some posters could not be generated. Successful posters are available to download.', count < 5);
  }
  $('#brief').onsubmit = async event => {
    event.preventDefault(); if (state.busy || state.extracting || state.loadingPackshot || state.loadingReferences || !state.configured) return;
    try {
      if (!state.frames.length) throw new Error('Upload one video to create your posters.');
      const needsAnalysis = !state.analysis || state.analysisInputKey !== creativeInputKey();
      if (state.results.some(Boolean)) { state.pendingFace = null; state.pendingVideo = null; state.pendingReanalyze = needsAnalysis; state.pendingBrief = needsAnalysis ? null : makeBrief(); $('#replace-dialog').showModal(); return; }
      if (needsAnalysis) { await autoCreate(); return; }
      const brief = makeBrief();
      state.brief = brief; state.results.fill(null); state.errors.fill(null); await run([0, 1, 2, 3, 4]);
    } catch (error) { message(error.message, true); }
  };
  $('#confirm-replace').onclick = async () => {
    $('#replace-dialog').close(); state.results.forEach(url => { if (url) URL.revokeObjectURL(url); }); state.results.fill(null); state.errors.fill(null);
    if (state.pendingVideo) { const file = state.pendingVideo; state.pendingVideo = null; await loadVideo(file); return; }
    if (state.pendingFace) { const person = state.pendingFace; state.pendingFace = null; await useFace(person); return; }
    if (state.pendingReanalyze) { state.pendingReanalyze = false; await autoCreate(); return; }
    state.brief = state.pendingBrief; await run([0, 1, 2, 3, 4]);
  };
  $('#cancel-replace').onclick = () => { state.pendingFace = null; state.pendingVideo = null; state.pendingReanalyze = false; $('#replace-dialog').close(); }; $('#replace-dialog').addEventListener('cancel', () => { state.pendingFace = null; state.pendingVideo = null; state.pendingReanalyze = false; }); $('#close-dialog').onclick = () => $('#poster-dialog').close();
  $('#download-all').onclick = async () => { for (let i = 0; i < 5; i++) if (state.results[i]) { download(i); await new Promise(resolve => setTimeout(resolve, 250)); } };
  window.addEventListener('beforeunload', event => { if (state.busy) { event.preventDefault(); event.returnValue = ''; } });
  async function checkConnection() {
    $('#recheck').disabled = true;
    try {
      const response = await fetch('/api/status'); if (!response.ok) throw new Error('Connection check failed');
      const data = await response.json(); const wasConfigured = state.configured; state.configured = data.configured;
      $('#connection-text').textContent = data.configured ? 'OpenAI connected' : 'Connect OpenAI to generate';
      $('#connection').classList.toggle('connected', data.configured); $('#setup').hidden = data.configured;
      if (!wasConfigured && state.configured && state.frames.length && !state.analysis && !state.busy) setTimeout(() => autoCreate(), 0);
    } catch { state.configured = false; $('#connection-text').textContent = 'Could not check connection'; message('Unable to reach the server. Check the connection again.', true); }
    finally { $('#recheck').disabled = false; lock(); }
  }
  $('#recheck').onclick = checkConnection; renderCards(); checkConnection();
})();
