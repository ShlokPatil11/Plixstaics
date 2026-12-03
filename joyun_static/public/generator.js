// Static generator tab: posters from typed details + product photos (no video).
// All poster text (tagline, before/after, price, button) is read from the Product details box.
// TEST PHASE: exactly two posters per run, one with an AI model and one product-only.
// Shares fonts, session store and helpers with app.js (loaded before this file).
(() => {
  const VARIANTS = [
    { id: 'model', name: 'AI model · wide angle' },
    { id: 'product', name: 'Product only · top view' }
  ];
  const MAX_PHOTOS = 3;
  const GEN_KEY = 'joyun-generator';
  const g = { photos: [], refPoster: null, copy: null, copyKey: '', results: VARIANTS.map(() => null), errors: VARIANTS.map(() => null), busy: false };

  const ui = {
    videoTab: $('#modeVideoTab'), genTab: $('#modeGenTab'), video: $('#videoMode'), gen: $('#generatorMode'),
    form: $('#genForm'), brand: $('#genBrand'), product: $('#genProduct'), details: $('#genDetails'),
    model: $('#genModel'), notes: $('#genNotes'),
    files: $('#genFiles'), photoList: $('#genPhotoList'), refFile: $('#genRefFile'), refList: $('#genRefList'), generate: $('#genGenerate'), status: $('#genStatus'),
    copy: $('#genCopy'), results: $('#genResults')
  };

  // ── tabs ──────────────────────────────────────────────────────────────
  function showMode(mode) {
    const gen = mode === 'gen';
    ui.video.classList.toggle('hidden', gen);
    ui.gen.classList.toggle('hidden', !gen);
    ui.videoTab.setAttribute('aria-selected', String(!gen));
    ui.genTab.setAttribute('aria-selected', String(gen));
  }
  ui.videoTab.addEventListener('click', () => showMode('video'));
  ui.genTab.addEventListener('click', () => showMode('gen'));

  function setStatus(text, error = false) {
    ui.status.textContent = text;
    ui.status.classList.toggle('error', error);
  }

  // ── persistence (same store as the video flow, separate key) ─────────────
  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 700);
  }
  function save() {
    if (!g.photos.length && !ui.product.value.trim()) return;
    return sessionStore.set(GEN_KEY, {
      version: 2,
      fields: { brand: ui.brand.value, product: ui.product.value, details: ui.details.value, model: ui.model.value, notes: ui.notes.value },
      photos: g.photos, refPoster: g.refPoster, copy: g.copy, copyKey: g.copyKey, raw: g.results.map(item => item?.raw || null)
    });
  }
  async function restore() {
    const saved = await sessionStore.get(GEN_KEY);
    if (!saved || saved.version !== 2) return;
    const f = saved.fields || {};
    ui.brand.value = f.brand || 'Joyun'; ui.product.value = f.product || ''; ui.details.value = f.details || '';
    ui.model.value = f.model || 'korean-female'; ui.notes.value = f.notes || '';
    g.photos = Array.isArray(saved.photos) ? saved.photos.slice(0, MAX_PHOTOS) : [];
    g.refPoster = typeof saved.refPoster === 'string' ? saved.refPoster : null;
    g.copy = saved.copy || null; g.copyKey = saved.copyKey || '';
    renderPhotos(); renderRef(); renderCopy();
    for (const [index, raw] of (saved.raw || []).entries()) {
      if (raw && g.copy) { try { g.results[index] = { raw, composed: await composeStatic(raw) }; } catch { /* ignore */ } }
    }
    renderCards();
    if (g.results.some(Boolean)) setStatus('Restored your previous generator session.');
  }

  // ── product photos ─────────────────────────────────────────────────────
  function readPhoto(file) {
    return new Promise((resolve, reject) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) { reject(new Error(`${file.name}: use a JPG, PNG or WebP under 15 MB.`)); return; }
      const url = URL.createObjectURL(file);
      loadImage(url).then(image => {
        const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); // flatten transparency
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      }).catch(() => reject(new Error(`${file.name}: could not read this image.`))).finally(() => URL.revokeObjectURL(url));
    });
  }
  function renderPhotos() {
    ui.photoList.replaceChildren();
    g.photos.forEach((photo, index) => {
      const box = document.createElement('div'); box.className = 'gen-photo';
      const img = document.createElement('img'); img.src = photo; img.alt = `Product photo ${index + 1}`;
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `Remove product photo ${index + 1}`);
      remove.addEventListener('click', () => { g.photos.splice(index, 1); renderPhotos(); scheduleSave(); });
      box.append(img, remove); ui.photoList.append(box);
    });
    ui.files.disabled = g.photos.length >= MAX_PHOTOS;
  }
  ui.files.addEventListener('change', async event => {
    const files = [...event.target.files]; event.target.value = '';
    const problems = [];
    for (const file of files) {
      if (g.photos.length >= MAX_PHOTOS) { problems.push(`Up to ${MAX_PHOTOS} photos.`); break; }
      try { g.photos.push(await readPhoto(file)); } catch (error) { problems.push(error.message); }
    }
    renderPhotos(); scheduleSave();
    if (problems.length) setStatus(problems.join(' '), true);
  });

  // ── optional reference poster: the posters are made similar to it ─────────────
  function renderRef() {
    ui.refList.replaceChildren();
    if (g.refPoster) {
      const box = document.createElement('div'); box.className = 'gen-photo';
      const img = document.createElement('img'); img.src = g.refPoster; img.alt = 'Reference poster';
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', 'Remove reference poster');
      remove.addEventListener('click', () => { g.refPoster = null; renderRef(); scheduleSave(); });
      box.append(img, remove); ui.refList.append(box);
    }
    ui.refFile.disabled = Boolean(g.refPoster);
  }
  ui.refFile.addEventListener('change', async event => {
    const file = event.target.files[0]; event.target.value = '';
    if (!file) return;
    try { g.refPoster = await readPhoto(file); renderRef(); scheduleSave(); setStatus('Reference poster added. The next batch will be made similar to it.'); }
    catch (error) { setStatus(error.message, true); }
  });

  // ── the copy that was read from the details ────────────────────────────────
  function renderCopy() {
    const c = g.copy;
    ui.copy.replaceChildren();
    ui.copy.classList.toggle('hidden', !c);
    if (!c) return;
    const rows = [
      ['Tagline', c.headline + (c.headlineWritten ? ' (written by AI, none found in your text)' : '')],
      ['Support', c.support], ['Before', c.before], ['After', c.after],
      ['Price', [c.originalPrice && `${c.originalPrice} (struck out)`, c.offerPrice].filter(Boolean).join(' → ')], ['Button', c.cta]
    ].filter(([, value]) => value);
    const title = document.createElement('p'); title.className = 'gen-copy-title'; title.textContent = 'Poster text read from your details';
    ui.copy.append(title);
    rows.forEach(([label, value]) => {
      const row = document.createElement('p'); row.className = 'gen-copy-row';
      const k = document.createElement('strong'); k.textContent = label;
      const v = document.createElement('span'); v.textContent = value;
      row.append(k, v); ui.copy.append(row);
    });
  }

  // ── typography lives in poster-text.js (shared with the video flow's product-only poster) ──
  async function composeStatic(raw) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    await ensureBrandFonts();
    drawCover(ctx, await loadImage(raw), 1080, 1080);
    drawPosterText(ctx, g.copy, ui.brand.value.trim());
    return canvas.toDataURL('image/png');
  }
  async function recomposeAll() {
    if (!g.copy) return;
    for (const item of g.results) {
      if (item?.raw) {
        try {
          const composed = await composeStatic(item.raw);
          if (composed !== item.composed && item.motion) {
            item.motion.dataset.cancelled = 'true';
            delete item.motion;
          }
          item.composed = composed;
        } catch { /* keep previous */ }
      }
    }
    renderCards();
  }
  let recomposeTimer = null;
  ui.brand.addEventListener('input', () => { clearTimeout(recomposeTimer); recomposeTimer = setTimeout(recomposeAll, 350); });
  for (const field of [ui.brand, ui.product, ui.details, ui.model, ui.notes]) field.addEventListener('input', scheduleSave);
  ui.model.addEventListener('change', scheduleSave);

  // ── cards ────────────────────────────────────────────────────────────────
  function download(index) {
    const item = g.results[index]; if (!item?.composed) return;
    const link = document.createElement('a');
    link.download = `${(ui.brand.value || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-static-${VARIANTS[index].id}.png`;
    link.href = item.composed; link.click();
    postJson('/api/save-creative', { image: item.composed, index: index + 1, slug: `static-${VARIANTS[index].id}` }).catch(() => {});
  }
  function renderCards(activeIndex = -1) {
    ui.results.replaceChildren();
    VARIANTS.forEach((variant, index) => {
      const card = document.createElement('article'); card.className = 'gen-card';
      const preview = document.createElement('div'); preview.className = 'gen-preview';
      const item = g.results[index];
      if (item?.composed) { const img = document.createElement('img'); img.src = item.composed; img.alt = variant.name; preview.append(img); }
      else { preview.textContent = g.errors[index] ? 'Needs retry' : activeIndex === index ? 'Generating…' : g.busy ? 'Queued' : variant.name; if (activeIndex === index) preview.classList.add('loading'); }
      const foot = document.createElement('div'); foot.className = 'gen-foot';
      const label = document.createElement('strong'); label.textContent = variant.name; foot.append(label);
      if (item?.composed) {
        const save = document.createElement('button'); save.type = 'button'; save.textContent = 'Download PNG'; save.addEventListener('click', () => download(index)); foot.append(save);
      }
      if (g.results[index] || g.errors[index]) {
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '↻ Regenerate'; retry.disabled = g.busy;
        retry.addEventListener('click', () => run([index])); foot.append(retry);
      }
      if (g.errors[index]) { const error = document.createElement('p'); error.className = 'gen-error'; error.textContent = g.errors[index]; foot.append(error); }
      card.append(preview, foot);
      if (item?.motion) card.append(item.motion);
      ui.results.append(card);
    });
  }

  // ── generation ───────────────────────────────────────────────────────────
  function inputs() {
    const product = ui.product.value.trim(); const details = ui.details.value.trim();
    if (!product) throw new Error('Add the product name.');
    if (!details) throw new Error('Add the product details (include the tagline, before/after, price and button text).');
    if (!g.photos.length) throw new Error('Add at least one product photo.');
    return { brand: ui.brand.value.trim() || 'Joyun', product, details, notes: ui.notes.value.trim(), modelLook: ui.model.value, productImages: g.photos, referenceImage: g.refPoster || '' };
  }
  async function run(indices) {
    if (g.busy) return;
    if (!state.configured) { toast('Connect OpenAI first.'); return; }
    let body;
    try { body = inputs(); } catch (error) { setStatus(error.message, true); return; }
    g.busy = true; state.working++; ui.generate.disabled = true; renderCards();
    try {
      const key = `${body.product}\n${body.details}`;
      if (!g.copy || g.copyKey !== key) {
        setStatus('Reading the poster text from your details…');
        g.copy = await postJson('/api/static-copy', { brand: body.brand, product: body.product, details: body.details });
        g.copyKey = key;
      }
      renderCopy();
      for (const index of indices) {
        g.errors[index] = null; renderCards(index);
        setStatus(`Generating ${VARIANTS[index].name.toLowerCase()}… keep this page open.`);
        try {
          const result = await postJson('/api/static-generate', { ...body, variant: VARIANTS[index].id });
          const composed = await composeStatic(result.image);
          const previous = g.results[index]?.motion;
          if (previous) previous.dataset.cancelled = 'true';
          const motion = window.PosterMotion?.(composed, 'joyun-static-' + VARIANTS[index].id);
          g.results[index] = { raw: result.image, composed, motion };
        } catch (error) { g.errors[index] = error.message; }
        renderCards();
      }
      const done = g.results.filter(item => item?.composed).length;
      setStatus(done === VARIANTS.length ? 'Both test posters are ready. Check the text against your details before publishing.' : `${done} of ${VARIANTS.length} ready. Regenerate the rest below.`, done < VARIANTS.length);
    } catch (error) {
      setStatus(error.message, true);
    } finally {
      g.busy = false; state.working--; ui.generate.disabled = false; renderCards(); save();
    }
  }
  ui.form.addEventListener('submit', event => {
    event.preventDefault();
    if (g.results.some(item => item?.composed) && !confirm('Replace the current posters? This runs a new paid batch.')) return;
    for (const item of g.results) if (item?.motion) item.motion.dataset.cancelled = 'true';
    g.results.fill(null); g.errors.fill(null);
    run(VARIANTS.map((_, index) => index));
  });

  if (location.hash === '#generator') showMode('gen');
  renderPhotos(); renderRef(); renderCards(); renderCopy();
  restore().catch(() => {});
})();
