// Static generator tab: posters from typed details + product photos (no video).
// Poster text comes from Product details, with a default call to action.
// Shares fonts, session store and helpers with app.js (loaded before this file).
(() => {
  const REFERENCE_LAYOUT_NAMES = {
    'before-after': 'Before & after', application: 'Application', product: 'Product showcase', lifestyle: 'Lifestyle'
  };
  const REFERENCE_VARIANT = { id: 'reference', name: 'Reference-inspired poster' };
  const VARIANTS = [...STATIC_POSTER_VARIANTS, REFERENCE_VARIANT];
  const MAX_PHOTOS = 3;
  const GEN_KEY = 'joyun-generator';
  const serverRunId = studioStatus.then(status => status.serverRunId || null, () => null);
  const g = { photos: [], refPoster: null, copy: null, copyKey: '', jobs: makePosterJobs(['1:1']), reference: null, busy: false };

  const ui = {
    videoTab: $('#modeVideoTab'), genTab: $('#modeGenTab'), video: $('#videoMode'), gen: $('#generatorMode'),
    form: $('#genForm'), brand: $('#genBrand'), product: $('#genProduct'), details: $('#genDetails'),
    model: $('#genModel'), notes: $('#genNotes'), ratios: $('#genRatios'), cost: $('#genCost'),
    files: $('#genFiles'), photoList: $('#genPhotoList'), refFile: $('#genRefFile'), refList: $('#genRefList'), generate: $('#genGenerate'), status: $('#genStatus'),
    copy: $('#genCopy'), results: $('#genResults')
  };

  function selectedJobs() {
    return makePosterJobs(selectedPosterRatios(ui.ratios), g.refPoster ? VARIANTS : STATIC_POSTER_VARIANTS);
  }

  function refreshJobs() {
    updateCount();
    if (!g.jobs.some(job => job.result || job.error)) {
      g.jobs = selectedJobs();
      renderCards();
    }
  }

  // ── tabs ──────────────────────────────────────────────────────────────
  function showMode(mode) {
    for (const [key, tab, panel] of modes) {
      tab.setAttribute('aria-selected', String(key === mode));
      panel.classList.toggle('hidden', key !== mode);
    }
  }
  const modes = [['video', ui.videoTab, ui.video], ['gen', ui.genTab, ui.gen], ['auto', $('#modeAutoTab'), $('#autoMode')]];
  for (const [mode, tab] of modes) tab.addEventListener('click', () => showMode(mode));

  function setStatus(text, error = false) {
    ui.status.textContent = text;
    ui.status.classList.toggle('error', error);
  }

  // ── persistence (same store as the video flow, separate key) ─────────────
  let saveTimer = null;
  let sessionWrite = Promise.resolve();
  let projectRevision = 0;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 700);
  }
  function save() {
    if (!g.photos.length && !ui.product.value.trim()) return;
    const snapshot = {
      version: 3,
      fields: { brand: ui.brand.value, product: ui.product.value, details: ui.details.value, model: ui.model.value, notes: ui.notes.value, ratios: selectedPosterRatios(ui.ratios) },
      photos: g.photos, refPoster: g.refPoster, copy: g.copy, copyKey: g.copyKey,
      jobs: g.jobs.map(({ variant, ratio, result, error }) => ({
        variant: variant.id, ratio, raw: result?.raw || null,
        product: result?.product, copy: result?.copy, protectedAreas: result?.protectedAreas,
        skinComparison: result?.skinComparison, fullBleed: result?.fullBleed, referenceLayout: result?.referenceLayout, textureSource: result?.textureSource, error
      }))
    };
    sessionWrite = sessionWrite.then(async () => {
      const runId = await serverRunId;
      if (runId) await sessionStore.set(GEN_KEY, { ...snapshot, serverRunId: runId });
    });
    return sessionWrite;
  }
  async function restore() {
    const revision = projectRevision;
    const [runId, saved] = await Promise.all([serverRunId, sessionStore.get(GEN_KEY)]);
    if (revision !== projectRevision || !runId || saved?.serverRunId !== runId || ![2, 3].includes(saved.version)) return;
    const f = saved.fields || {};
    ui.brand.value = f.brand || 'Joyun'; ui.product.value = f.product || ''; ui.details.value = f.details || '';
    ui.model.value = f.model || 'random'; ui.notes.value = f.notes || '';
    const savedRatios = f.ratios ?? (f.ratio === 'both' ? ['1:1', '9:16'] : [f.ratio || '1:1']);
    restorePosterRatios(ui.ratios, savedRatios);
    g.photos = Array.isArray(saved.photos) ? saved.photos.slice(0, MAX_PHOTOS) : [];
    g.refPoster = typeof saved.refPoster === 'string' ? saved.refPoster : null;
    g.copy = saved.copy || null; g.copyKey = saved.copyKey || '';
    const previous = saved.version === 2
      ? STATIC_POSTER_VARIANTS.map((variant, index) => ({ variant: variant.id, ratio: '1:1', raw: saved.raw?.[index], copy: g.copy, product: f.product }))
      : saved.jobs || [];
    const ratios = Object.keys(POSTER_HEIGHTS).filter(ratio => previous.some(job => job.ratio === ratio));
    if (ratios.length) {
      g.jobs = makePosterJobs(ratios, VARIANTS).filter(job => job.variant !== REFERENCE_VARIANT
        || previous.some(item => item.ratio === job.ratio && item.variant === REFERENCE_VARIANT.id));
    } else {
      g.jobs = selectedJobs();
    }
    await Promise.all(g.jobs.map(async job => {
      const item = previous.find(entry => entry.variant === job.variant.id && entry.ratio === job.ratio);
      if (!item) return;
      job.error = item.error;
      if (!item.raw || !item.copy) return;
      try {
        const composed = await composeStaticPoster(item.raw, { ...item, ratio: job.ratio, variant: displayVariant(job.variant, item) });
        if (revision !== projectRevision) return;
        job.result = {
          raw: item.raw, product: item.product, copy: item.copy, protectedAreas: item.protectedAreas,
          skinComparison: item.skinComparison, fullBleed: item.fullBleed, referenceLayout: item.referenceLayout, textureSource: item.textureSource, composed,
          motion: posterMotion(composed, job, { prepareAutomatically: false })
        };
      } catch { job.error = 'Could not restore this image. Regenerate to retry.'; }
    }));
    if (revision !== projectRevision) return;
    renderPhotos(); renderRef(); renderCopy(); renderCards(); updateCount();
    if (g.jobs.some(job => job.result)) setStatus('Restored your previous generator session.');
  }

  function resetProject() {
    if (ui.genTab.getAttribute('aria-selected') !== 'true') return;
    if (g.busy) {
      toast('Wait for the current poster generation to finish.');
      return;
    }
    projectRevision++;
    clearTimeout(saveTimer);
    sessionWrite = sessionWrite.then(() => sessionStore.del(GEN_KEY));
    for (const job of g.jobs) {
      if (job.result?.motion) job.result.motion.dataset.cancelled = 'true';
    }
    ui.form.reset();
    Object.assign(g, { photos: [], refPoster: null, copy: null, copyKey: '', reference: null });
    g.jobs = selectedJobs();
    renderPhotos(); renderRef(); renderCopy(); renderCards(); updateCount();
    setStatus('Add details and product photos to begin.');
    ui.product.focus();
  }
  $('#newProject').addEventListener('click', resetProject);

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
    const revision = projectRevision;
    const files = [...event.target.files]; event.target.value = '';
    const problems = [];
    for (const file of files) {
      if (g.photos.length >= MAX_PHOTOS) { problems.push(`Up to ${MAX_PHOTOS} photos.`); break; }
      try {
        const photo = await readPhoto(file);
        if (revision !== projectRevision) return;
        g.photos.push(photo);
      } catch (error) {
        if (revision !== projectRevision) return;
        problems.push(error.message);
      }
    }
    renderPhotos(); scheduleSave();
    if (problems.length) setStatus(problems.join(' '), true);
  });

  // ── optional reference poster ─────────────────────────────────────────
  function renderRef() {
    ui.refList.replaceChildren();
    if (g.refPoster) {
      const box = document.createElement('div'); box.className = 'gen-photo';
      const img = document.createElement('img'); img.src = g.refPoster; img.alt = 'Reference poster';
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', 'Remove reference poster');
      remove.addEventListener('click', () => {
        g.refPoster = null;
        g.reference = null;
        renderRef(); refreshJobs(); scheduleSave();
        setStatus('Reference removed. The next batch will have four posters per ratio.');
      });
      box.append(img, remove); ui.refList.append(box);
    }
    ui.refFile.disabled = Boolean(g.refPoster);
  }
  ui.refFile.addEventListener('change', async event => {
    const revision = projectRevision;
    const file = event.target.files[0]; event.target.value = '';
    if (!file) return;
    try {
      const poster = await readPhoto(file);
      if (revision !== projectRevision) return;
      g.refPoster = poster;
      renderRef(); refreshJobs(); scheduleSave();
      setStatus('Reference added. The next batch will include a reference-inspired poster for each ratio.');
    }
    catch (error) { if (revision === projectRevision) setStatus(error.message, true); }
  });

  // ── the copy that was read from the details ────────────────────────────────
  function renderCopy() {
    const c = g.copy;
    ui.copy.replaceChildren();
    ui.copy.classList.toggle('hidden', !c);
    if (!c) return;
    const rows = [
      ['Tagline', c.headline + (c.headlineWritten ? ' (written by AI, none found in your text)' : '')],
      ['Support', c.support], ['Product detail', c.productDetail], ['Before', c.before], ['After', c.after],
      ['Price', [c.originalPrice && `${c.originalPrice} (struck out)`, c.offerPrice].filter(Boolean).join(' → ')], ['Button', c.cta || DEFAULT_STATIC_CTA]
    ].filter(([, value]) => value);
    const title = document.createElement('p'); title.className = 'gen-copy-title'; title.textContent = 'Poster text';
    ui.copy.append(title);
    rows.forEach(([label, value]) => {
      const row = document.createElement('p'); row.className = 'gen-copy-row';
      const k = document.createElement('strong'); k.textContent = label;
      const v = document.createElement('span'); v.textContent = value;
      row.append(k, v); ui.copy.append(row);
    });
  }

  function posterMotion(composed, job, options) {
    return window.PosterMotion?.(composed, `joyun-static-${job.variant.id}-${job.ratio.replace(':', 'x')}`, options);
  }

  for (const field of [ui.brand, ui.product, ui.details, ui.model, ui.notes]) field.addEventListener('input', scheduleSave);
  ui.model.addEventListener('change', scheduleSave);
  ui.ratios.addEventListener('change', () => {
    refreshJobs();
    scheduleSave();
  });

  function updateCount() {
    const count = selectedJobs().length;
    ui.generate.disabled = g.busy || !count;
    ui.generate.textContent = count ? `Generate ${count} posters` : 'Generate posters';
    ui.cost.textContent = count ? `${count} images. Uses OpenAI credits for images and analysis.` : 'Select at least one aspect ratio.';
  }

  function download(job) {
    const item = job.result;
    if (!item) return;
    const ratio = job.ratio.replace(':', 'x');
    const slug = `static-${job.variant.id}-${ratio}`;
    const link = document.createElement('a');
    link.download = `${(ui.brand.value || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${slug}.png`;
    link.href = item.composed; link.click();
    postJson('/api/save-creative', { image: item.composed, index: VARIANTS.indexOf(job.variant) + 1, slug }).catch(() => {});
  }

  function displayVariant(variant, artwork) {
    return variant === REFERENCE_VARIANT && artwork.referenceLayout === 'before-after' ? 'before-after' : variant.id;
  }

  function renderCards(activeJob) {
    ui.results.replaceChildren();
    g.jobs.forEach(job => {
      const { variant, ratio, result, error } = job;
      const title = variant.id === 'before-after' && result && !result.skinComparison
        ? 'Before & after · application' : variant.name;
      const layout = variant === REFERENCE_VARIANT && REFERENCE_LAYOUT_NAMES[result?.referenceLayout];
      const name = [title, layout, ratio].filter(Boolean).join(' · ');
      const card = document.createElement('article'); card.className = 'gen-card';
      const preview = document.createElement('div'); preview.className = 'gen-preview';
      setPosterPreviewRatio(preview, ratio);
      if (result) {
        const img = document.createElement('img'); img.src = result.composed; img.alt = name; preview.append(img);
      } else {
        preview.textContent = activeJob === job ? 'Generating…' : error ? 'Needs retry' : g.busy ? 'Queued' : '';
        if (activeJob === job) preview.classList.add('loading');
      }
      const foot = document.createElement('div'); foot.className = 'gen-foot';
      const label = document.createElement('strong'); label.textContent = name; foot.append(label);
      if (result) {
        const save = document.createElement('button'); save.type = 'button'; save.textContent = 'Download PNG';
        save.addEventListener('click', () => download(job)); foot.append(save);
        if (result.textureSource) {
          const source = document.createElement('a');
          source.href = result.textureSource;
          source.target = '_blank';
          source.rel = 'noopener noreferrer';
          source.textContent = 'Joyun texture reference';
          foot.append(source);
        }
      }
      if (result || error) {
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '↻ Regenerate'; retry.disabled = g.busy;
        retry.addEventListener('click', () => run([job])); foot.append(retry);
      }
      if (error) {
        const message = document.createElement('p'); message.className = 'gen-error'; message.textContent = error; foot.append(message);
      }
      card.append(preview, foot);
      if (result?.motion) card.append(result.motion);
      ui.results.append(card);
    });
  }

  // ── generation ───────────────────────────────────────────────────────────
  function inputs() {
    const product = ui.product.value.trim(); const details = ui.details.value.trim();
    if (!product) throw new Error('Add the product name.');
    if (!details) throw new Error('Add the product details, such as the tagline, before/after and price.');
    if (!g.photos.length) throw new Error('Add at least one product photo.');
    return { brand: ui.brand.value.trim() || 'Joyun', product, details, notes: ui.notes.value.trim(), modelLook: ui.model.value, productImages: [...g.photos] };
  }

  async function analyzeReference({ brand, product, details, notes }, referenceImage) {
    const context = JSON.stringify({ brand, product, details, notes });
    if (g.reference?.image !== referenceImage || g.reference.context !== context) {
      setStatus('Analyzing the reference for poster five…');
      const analysis = await postJson('/api/static-reference', { brand, product, details, notes, referenceImage });
      g.reference = { image: referenceImage, context, analysis };
    }
    return g.reference.analysis;
  }

  async function run(retries) {
    if (g.busy) return;
    if (!state.configured) { toast('Connect OpenAI first.'); return; }
    let body;
    try { body = inputs(); } catch (error) { setStatus(error.message, true); return; }
    const jobs = retries || selectedJobs();
    const referenceImage = g.refPoster;
    if (jobs.some(job => job.variant === REFERENCE_VARIANT) && !referenceImage) {
      setStatus('Add a reference poster to regenerate this design.', true);
      return;
    }
    if (!jobs.length) return;
    if (!retries && g.jobs.some(job => job.result) && !confirm('Replace the current posters? This runs a new paid batch.')) return;
    g.busy = true; state.working++; ui.generate.disabled = true; ui.ratios.disabled = true;
    renderCards();
    try {
      const key = `${body.product}
${body.details}`;
      if (!g.copy || g.copyKey !== key) {
        setStatus('Reading the poster text from your details…');
        g.copy = await postJson('/api/static-copy', { brand: body.brand, product: body.product, details: body.details });
        g.copyKey = key;
      }
      renderCopy();
      let referenceAnalysis;
      if (!retries) {
        for (const job of g.jobs) if (job.result?.motion) job.result.motion.dataset.cancelled = 'true';
        g.jobs = jobs;
      }
      for (const job of jobs) {
        const { variant, ratio } = job;
        job.error = null; renderCards(job);
        try {
          const payload = { ...body, variant: variant.id, ratio };
          if (variant === REFERENCE_VARIANT) {
            referenceAnalysis ??= analyzeReference(body, referenceImage);
            payload.referenceAnalysis = await referenceAnalysis;
            payload.referenceImage = referenceImage;
          }
          setStatus(`Generating ${variant.name.toLowerCase()} · ${ratio}… keep this page open.`);
          const result = await postJson('/api/static-generate', payload);
          const copy = variant === REFERENCE_VARIANT ? { ...g.copy, before: '', after: '' } : g.copy;
          const composed = await composeStaticPoster(result.image, {
            ratio, variant: displayVariant(variant, result), copy, product: body.product,
            protectedAreas: result.protectedAreas ?? null, skinComparison: result.skinComparison, fullBleed: result.fullBleed
          });
          if (job.result?.motion) job.result.motion.dataset.cancelled = 'true';
          const motion = posterMotion(composed, job);
          job.result = {
            raw: result.image, composed, motion, product: body.product, copy,
            protectedAreas: result.protectedAreas ?? null, skinComparison: result.skinComparison, fullBleed: result.fullBleed, referenceLayout: result.referenceLayout, textureSource: result.textureSource
          };
        } catch (error) { job.error = error.message; }
      }
      const done = g.jobs.filter(job => job.result).length;
      const failed = g.jobs.some(job => job.error);
      setStatus(failed ? `${done} of ${g.jobs.length} ready. Regenerate the failed posters below.`
        : `${done} of ${g.jobs.length} posters ready. Check the text against your details before publishing.`, failed);
    } catch (error) {
      setStatus(error.message, true);
    } finally {
      g.busy = false; state.working--; ui.ratios.disabled = false; updateCount(); renderCards(); save();
    }
  }
  ui.form.addEventListener('submit', event => {
    event.preventDefault();
    run();
  });

  if (location.hash === '#generator') showMode('gen');
  if (location.hash === '#auto') showMode('auto');
  renderPhotos(); renderRef(); renderCards(); renderCopy(); updateCount();
  restore().catch(() => {});
})();
