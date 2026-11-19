(() => {
  const $ = selector => document.querySelector(selector);
  const names = ['Fresh focus', 'Everyday ritual', 'Color story', 'Studio close-up', 'Soft spotlight'];
  const state = { frames: [], selected: new Set(), packshot: null, videoUrl: null, results: Array(5).fill(null), errors: Array(5).fill(null), configured: false, busy: false, extracting: false, loadingPackshot: false, brief: null };
  const inputs = () => document.querySelectorAll('#brief input, #brief textarea, #brief select, .frame, #capture, #remove-packshot');
  function message(text, error = false) { $('#message').textContent = text; $('#message').className = error ? 'message error' : 'message'; }
  function lock() { inputs().forEach(el => { el.disabled = state.busy || state.extracting || state.loadingPackshot; }); $('#generate').disabled = state.busy || state.extracting || state.loadingPackshot || !state.configured; }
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
  function snapshot(video) {
    const canvas = document.createElement('canvas'); const scale = Math.min(1, 1200 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.86);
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
    if (!file || state.busy || state.extracting || state.loadingPackshot) return;
    if (!file.type.startsWith('video/') || file.size > 200 * 1024 * 1024) { message('Choose a video under 200 MB.', true); return; }
    state.extracting = true; lock(); message('Finding reference frames…');
    const video = $('#video'); state.frames = []; state.selected.clear(); drawFrames(); $('#reference-section').hidden = true;
    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl); state.videoUrl = URL.createObjectURL(file);
    try {
      await videoEvent(video, 'loadeddata', () => { video.src = state.videoUrl; video.load(); });
      if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 180) throw new Error('Choose a video up to 3 minutes long.');
      for (let i = 0; i < 10; i++) {
        const time = Math.max(0, Math.min(video.duration * (i + 0.5) / 10, video.duration - 0.001));
        if (Math.abs(video.currentTime - time) > 0.0001) await videoEvent(video, 'seeked', () => { video.currentTime = time; });
        state.frames.push({ image: snapshot(video), time });
      }
      state.selected.add(0); drawFrames();
      $('#video-name').textContent = file.name; $('#video-size').textContent = (file.size / 1024 / 1024).toFixed(1) + ' MB · ' + Math.round(video.duration) + ' sec';
      $('#reference-section').hidden = false; $('#upload-hint').textContent = 'Video ready. Choose another to replace it.';
      message('Choose frames where the face and product label are clearest.');
    } catch (error) { state.frames = []; state.selected.clear(); drawFrames(); message(error.message, true); }
    finally { state.extracting = false; $('#video-file').value = ''; lock(); }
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
  function makeBrief() {
    if (!state.frames.length || !state.selected.size) throw new Error('Upload a video and select at least one reference frame.');
    const taglines = $('#tagline').value.split('\n').map(t => t.trim()).filter(Boolean);
    if (![1, 5].includes(taglines.length) || taglines.some(t => t.length > 90)) throw new Error('Enter one tagline for all five posters, or five lines with one tagline per poster (90 characters each).');
    if (!$('#product').value.trim()) throw new Error('Add your product name.');
    return { product: $('#product').value.trim(), taglines, background: $('#background').value.trim(), format: $('#format').value, quality: $('#quality').value, frames: [...state.selected].map(i => state.frames[i].image), packshot: state.packshot };
  }
  function wrapText(ctx, text, width) {
    const words = text.split(/\s+/); const lines = []; let line = '';
    for (const word of words) { const next = line ? line + ' ' + word : word; if (ctx.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next; }
    if (line) lines.push(line); return lines;
  }
  async function compose(image, brief, index) {
    const img = new Image(); img.src = 'data:image/png;base64,' + image; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = brief.format === 'portrait' ? 1350 : 1080;
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const top = ctx.createLinearGradient(0, 0, 0, canvas.height * 0.33); top.addColorStop(0, 'rgba(255,255,255,.98)'); top.addColorStop(0.75, 'rgba(255,255,255,.90)'); top.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = top; ctx.fillRect(0, 0, 1080, canvas.height * 0.33);
    ctx.fillStyle = '#282235'; ctx.font = '900 45px Arial, sans-serif'; ctx.fillText('plix', 64, 77);
    const text = brief.taglines[brief.taglines.length === 1 ? 0 : index]; let size = 62; let lines;
    do { ctx.font = '700 ' + size + 'px Arial, sans-serif'; lines = wrapText(ctx, text, 952); if (lines.length <= 2 && lines.every(line => ctx.measureText(line).width <= 952)) break; size -= 2; } while (size > 16);
    ctx.font = '700 ' + size + 'px Arial, sans-serif'; lines.forEach((line, i) => ctx.fillText(line, 64, 150 + i * (size + 10)));
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png')); if (!blob) throw new Error('Could not export the poster. Retry this variation.');
    return URL.createObjectURL(blob);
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
        const brand = document.createElement('strong'); brand.textContent = 'plix'; const title = document.createElement('span'); title.textContent = ['A fresh\nperspective.', 'A little\neveryday magic.', 'Good vibes.\nGreat color.', 'Your moment\nto glow.', 'Simply\nfeel good.'][index];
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
      const response = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...state.brief, variation: index }), signal: AbortSignal.timeout(270000) });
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
    await Promise.all([work(), work()]); state.busy = false; lock(); renderCards(); $('#generate').textContent = 'Generate 5 posters';
    const count = state.results.filter(Boolean).length; $('#progress').textContent = count === 5 ? 'All five posters are ready to review.' : count + ' of 5 ready. Retry the failed variations below.';
    message(count === 5 ? 'Ready. Review the face, product label and copy before using your ads.' : 'Some posters could not be generated. Successful posters are available to download.', count < 5);
  }
  $('#brief').onsubmit = async event => {
    event.preventDefault(); if (state.busy || state.extracting || state.loadingPackshot || !state.configured) return;
    try {
      const brief = makeBrief();
      if (state.results.some(Boolean)) { $('#replace-dialog').showModal(); state.pendingBrief = brief; return; }
      state.brief = brief; state.results.fill(null); state.errors.fill(null); await run([0, 1, 2, 3, 4]);
    } catch (error) { message(error.message, true); }
  };
  $('#confirm-replace').onclick = async () => {
    $('#replace-dialog').close(); state.results.forEach(url => { if (url) URL.revokeObjectURL(url); }); state.results.fill(null); state.errors.fill(null); state.brief = state.pendingBrief; await run([0, 1, 2, 3, 4]);
  };
  $('#cancel-replace').onclick = () => $('#replace-dialog').close(); $('#close-dialog').onclick = () => $('#poster-dialog').close();
  $('#download-all').onclick = async () => { for (let i = 0; i < 5; i++) if (state.results[i]) { download(i); await new Promise(resolve => setTimeout(resolve, 250)); } };
  window.addEventListener('beforeunload', event => { if (state.busy) { event.preventDefault(); event.returnValue = ''; } });
  async function checkConnection() {
    $('#recheck').disabled = true;
    try {
      const response = await fetch('/api/status'); if (!response.ok) throw new Error('Connection check failed');
      const data = await response.json(); state.configured = data.configured;
      $('#connection-text').textContent = data.configured ? 'OpenAI connected' : 'Connect OpenAI to generate';
      $('#connection').classList.toggle('connected', data.configured); $('#setup').hidden = data.configured;
    } catch { state.configured = false; $('#connection-text').textContent = 'Could not check connection'; message('Unable to reach the server. Check the connection again.', true); }
    finally { $('#recheck').disabled = false; lock(); }
  }
  $('#recheck').onclick = checkConnection; renderCards(); checkConnection();
})();
