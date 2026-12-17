(() => {
  const ui = {
    tab: $('#modeAutoTab'), panel: $('#autoMode'), form: $('#autoForm'), product: $('#autoProduct'),
    original: $('#autoOriginal'), offer: $('#autoOffer'), ratios: $('#autoRatios'), generate: $('#autoGenerate'), reload: $('#autoReload'),
    status: $('#autoStatus'), profile: $('#autoProductProfile'), results: $('#autoResults'), source: $('#autoSource'),
    analyze: $('#joyobotAnalyze'), feedback: $('#joyobotStatus'), plan: $('#joyobotPlan'),
    findings: $('#joyobotFindings'), catalog: $('#joyobotCatalog'), options: $('#joyobotOptions'),
    generateDirected: $('#joyobotGenerate')
  };
  let products;
  let loading = false;
  let generating = false;
  let planning = false;
  let plan;
  let batch;
  let jobs = makePosterJobs(selectedPosterRatios(ui.ratios));
  const recentHeadlines = new Map();
  const lenses = { 'korean-film': 'Korean film', bollywood: 'Bollywood', hollywood: 'Hollywood', 'product-led': 'Product-led' };

  function status(message, error = false) {
    ui.status.textContent = message;
    ui.status.classList.toggle('error', error);
  }

  function selectedDirection() {
    return ui.options.querySelector('input:checked')?.value;
  }

  function canReuseArtwork() {
    const ratios = selectedPosterRatios(ui.ratios);
    return batch?.handle === ui.product.value && batch.ratios.join() === ratios.join()
      && jobs.some(job => job.artwork);
  }

  function updateControls() {
    const busy = generating || planning;
    const hasProduct = products?.has(ui.product.value);
    ui.product.disabled = busy || !products;
    ui.original.disabled = busy;
    ui.offer.disabled = busy;
    const count = makePosterJobs(selectedPosterRatios(ui.ratios)).length;
    ui.ratios.disabled = busy;
    ui.generate.disabled = busy || !hasProduct || !count;
    ui.generate.textContent = count ? `Generate ${count} posters` : 'Generate posters';
    ui.analyze.disabled = busy || !hasProduct;
    ui.generateDirected.disabled = busy || !selectedDirection() || !count;
    ui.generateDirected.textContent = canReuseArtwork() ? 'Apply caption to existing posters' : `${ui.generate.textContent} with this caption`;
    for (const option of ui.options.querySelectorAll('input')) option.disabled = busy;
  }

  async function loadProducts() {
    if (loading || products) return;
    loading = true;
    ui.reload.classList.add('hidden');
    status('Loading the Joyun catalog…');
    try {
      const response = await fetch('api/catalog-products', { signal: AbortSignal.timeout(15000) });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.products) || !data.products.length) throw new Error();
      products = new Map(data.products.map(product => [product.handle, product]));
      for (const product of products.values()) ui.product.add(new Option(product.title, product.handle));
      status('Choose a product to begin.');
    } catch {
      status('Could not load the Joyun catalog.', true);
      ui.reload.classList.remove('hidden');
    } finally { loading = false; updateControls(); }
  }

  function addText(parent, tag, text, className) {
    if (!text) return;
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
  }

  function renderPlan() {
    ui.options.replaceChildren();
    ui.findings.replaceChildren();
    ui.plan.classList.toggle('hidden', !plan);
    if (!plan) return;
    addText(ui.findings, 'p', plan.summary);
    addText(ui.findings, 'p', plan.ingredients.length ? `Ingredients: ${plan.ingredients.join(', ')}` : '');
    addText(ui.findings, 'p', plan.texture ? `Texture: ${plan.texture}` : '');
    ui.catalog.href = plan.productUrl;
    for (const direction of plan.directions) {
      const label = document.createElement('label');
      label.className = 'joyobot-option';
      const option = document.createElement('input');
      option.type = 'radio';
      option.name = 'joyobot-direction';
      option.value = direction.id;
      const copy = document.createElement('span');
      addText(copy, 'small', lenses[direction.id]);
      addText(copy, 'span', direction.headline, 'joyobot-headline');
      addText(copy, 'small', direction.support);
      label.append(option, copy);
      ui.options.append(label);
    }
  }

  function feedback(message, error = false) {
    ui.feedback.textContent = message;
    ui.feedback.classList.toggle('error', error);
  }

  async function analyzeScenario() {
    const handle = ui.product.value;
    if (planning || generating || !products?.has(handle)) return;
    if (!state.configured) { feedback('Connect OpenAI to use Joyobot.', true); return; }
    planning = true;
    state.working++;
    updateControls();
    renderResults();
    feedback('Joyobot is analyzing the product and its official references…');
    try {
      const used = recentHeadlines.get(handle) || [];
      const previousOptions = plan?.directions.map(direction => direction.headline) || [];
      plan = await postJson('api/joyobot-directions', { handle, recentHeadlines: [...used, ...previousOptions].slice(-5) });
      renderPlan();
      feedback('');
      $('#joyobotPlanTitle').focus();
    } catch (error) {
      feedback(error.message, true);
    } finally {
      planning = false;
      state.working--;
      updateControls();
      renderResults();
    }
  }

  function renderResults() {
    ui.results.replaceChildren();
    for (const job of jobs) {
      const title = `${job.variant.name} · ${job.ratio}`;
      const card = document.createElement('article');
      card.className = 'gen-card';
      const preview = document.createElement('div');
      preview.className = 'gen-preview';
      setPosterPreviewRatio(preview, job.ratio);
      preview.classList.toggle('loading', Boolean(job.loading));
      if (job.image) {
        const image = document.createElement('img');
        image.src = job.image;
        image.alt = `${batch.product}, ${title} poster`;
        preview.append(image);
      } else {
        preview.textContent = job.loading ? 'Generating…' : job.queued ? 'Queued' : '';
      }

      const footer = document.createElement('div');
      footer.className = 'gen-foot';
      const heading = document.createElement('strong');
      heading.textContent = title;
      footer.append(heading);
      if (job.image) {
        const download = document.createElement('a');
        download.href = job.image;
        download.download = `joyun-${batch.handle}-${job.variant.id}-${job.ratio.replace(':', 'x')}.png`;
        download.textContent = 'Download PNG';
        footer.append(download);
        if (!job.motion) {
          const animate = document.createElement('button');
          animate.type = 'button';
          animate.textContent = 'Animate to GIF';
          const feedback = document.createElement('p');
          feedback.setAttribute('role', 'status');
          feedback.className = 'gen-error';
          feedback.textContent = job.motionError || '';
          feedback.hidden = !job.motionError;
          animate.addEventListener('click', () => {
            if (typeof window.PosterMotion !== 'function') {
              job.motionError = 'Animation is unavailable on this deployment. Ask your admin to check the LemonPeel setup.';
              feedback.textContent = job.motionError;
              feedback.hidden = false;
              return;
            }
            job.motion = window.PosterMotion(job.image, download.download.slice(0, -4), { format: 'gif' });
            animate.remove();
            feedback.remove();
            card.append(job.motion);
            job.motion.tabIndex = -1;
            job.motion.focus();
          });
          footer.append(animate, feedback);
        }
      }
      if (job.image || job.error) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.disabled = generating || planning;
        retry.textContent = job.image ? 'Regenerate' : 'Retry';
        retry.addEventListener('click', () => run(() => generatePoster(job)));
        footer.append(retry);
      }
      if (job.error) {
        const error = document.createElement('p');
        error.className = 'gen-error';
        error.textContent = job.error;
        footer.append(error);
      }
      card.append(preview, footer);
      if (job.motion) card.append(job.motion);
      ui.results.append(card);
    }
  }

  async function generatePoster(job) {
    job.queued = false;
    job.loading = true;
    job.error = '';
    status(`Generating ${job.variant.name.toLowerCase()} · ${job.ratio}…`);
    renderResults();
    try {
      const artwork = await postJson('api/auto-generate', { briefId: batch.briefId, variant: job.variant.id, ratio: job.ratio });
      const image = await composeArtwork(job, artwork, batch.copy);
      replaceImage(job, image);
      Object.assign(job, { artwork, layoutCopy: batch.copy });
    } catch (error) {
      job.error = error.message;
    } finally {
      job.loading = false;
      renderResults();
    }
  }

  function composeArtwork(job, artwork, copy, layoutCopy) {
    return composeStaticPoster(artwork.image, {
      ...artwork, product: batch.product, protectedAreas: artwork.protectedAreas ?? null,
      variant: job.variant.id, ratio: job.ratio, copy, layoutCopy
    });
  }

  function replaceImage(job, image) {
    if (job.image === image) return;
    if (job.motion) job.motion.dataset.cancelled = 'true';
    job.image = image;
    job.motion = null;
    job.motionError = '';
  }

  async function applyCaption({ headline, emphasis, support }) {
    status('Updating the text on the existing artwork…');
    const copy = { ...batch.copy, headline, emphasis, support };
    const updated = [];
    for (const job of jobs) {
      if (!job.artwork) continue;
      const image = await composeArtwork(job, job.artwork, copy, job.layoutCopy);
      updated.push({ job, image });
    }
    for (const { job, image } of updated) replaceImage(job, image);
    batch.copy = copy;
    const used = recentHeadlines.get(batch.handle) || [];
    recentHeadlines.set(batch.handle, [...used, headline].slice(-5));
  }

  async function run(work, needsOpenAI = true) {
    if (generating || planning) return;
    if (needsOpenAI && !state.configured) { status('Connect OpenAI to generate posters.', true); return; }
    generating = true;
    state.working++;
    updateControls();
    renderResults();
    try {
      await work();
      const ready = jobs.filter(job => job.image).length;
      const failed = jobs.some(job => job.error);
      status(`${ready} / ${jobs.length} posters ready.${failed ? ' Review the cards to retry.' : ''}`, failed);
    } catch (error) {
      status(error.message, true);
    } finally {
      generating = false;
      state.working--;
      updateControls();
      renderResults();
    }
  }

  async function showProductProfile(handle) {
    ui.profile.replaceChildren();
    ui.profile.classList.toggle('hidden', !handle);
    if (!handle) return;
    addText(ui.profile, 'p', 'Reading the official Joyun product page…');
    try {
      const product = await postJson('api/catalog-profile', { handle });
      if (ui.product.value !== handle) return;
      ui.profile.replaceChildren();
      addText(ui.profile, 'strong', product.title);
      if (product.texture) addText(ui.profile, 'p', 'Texture: ' + product.texture);
      if (product.use) addText(ui.profile, 'p', 'Application: ' + product.use);
      if (product.comparison) addText(ui.profile, 'p', 'Before & after: ' + product.comparison);
      const link = document.createElement('a');
      link.href = product.productUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = product.hasComparison ? 'Joyun product page and comparison photos ↗' : 'Joyun product page ↗';
      ui.profile.append(link);
    } catch (error) {
      if (ui.product.value !== handle) return;
      ui.profile.replaceChildren();
      addText(ui.profile, 'p', error.message);
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'secondary-button studio-button';
      retry.textContent = 'Retry product analysis';
      retry.addEventListener('click', () => showProductProfile(handle));
      ui.profile.append(retry);
    }
  }

  ui.product.addEventListener('change', () => {
    const product = products?.get(ui.product.value);
    ui.original.value = product?.originalPrice ?? '';
    ui.offer.value = product?.offerPrice ?? '';
    plan = null;
    renderPlan();
    feedback('');
    updateControls();
    status(product ? 'Review the prices, then generate.' : 'Choose a product to begin.');
    showProductProfile(ui.product.value);
  });

  ui.form.addEventListener('submit', async event => {
    event.preventDefault();
    const ratios = selectedPosterRatios(ui.ratios);
    if (generating || planning || !products?.has(ui.product.value) || !ratios.length) return;
    const chosen = event.submitter === ui.generateDirected ? plan?.directions.find(option => option.id === selectedDirection()) : null;
    if (event.submitter === ui.generateDirected && !chosen) return;
    if (chosen && canReuseArtwork()) {
      await run(() => applyCaption(chosen), false);
      return;
    }
    if (!ui.form.reportValidity()) return;
    if (ui.original.value && Number(ui.original.value) <= Number(ui.offer.value)) {
      status('The original price must be higher than the new price.', true);
      ui.original.focus();
      return;
    }
    const handle = ui.product.value;
    const used = recentHeadlines.get(handle) || [];
    const inputs = { handle, originalPrice: ui.original.value, offerPrice: ui.offer.value, recentHeadlines: used };
    if (chosen) Object.assign(inputs, { planId: plan.planId, directionId: chosen.id });
    if (jobs.some(job => job.image) && !confirm('Replace the current posters? This starts a new paid batch.')) return;
    await run(async () => {
      status(chosen ? 'Preparing the posters with your selected caption…' : 'Reading the catalog and writing a new caption…');
      const brief = await postJson('api/auto-brief', inputs);
      batch = { ...brief, handle, ratios };
      recentHeadlines.set(handle, [...used, brief.copy.headline].slice(-5));
      ui.source.href = brief.productUrl;
      ui.source.textContent = brief.textureSource ? 'Joyun product & texture ↗' : 'Joyun product ↗';
      ui.source.classList.remove('hidden');
      for (const job of jobs) if (job.motion) job.motion.dataset.cancelled = 'true';
      jobs = makePosterJobs(ratios).map(job => ({ ...job, queued: true }));
      for (const job of jobs) await generatePoster(job);
    });
  });

  ui.tab.addEventListener('click', loadProducts);
  ui.reload.addEventListener('click', loadProducts);
  ui.analyze.addEventListener('click', analyzeScenario);
  ui.options.addEventListener('change', updateControls);
  ui.ratios.addEventListener('change', () => {
    if (!batch) {
      jobs = makePosterJobs(selectedPosterRatios(ui.ratios));
      renderResults();
    }
    updateControls();
  });
  renderResults();
  if (!ui.panel.classList.contains('hidden')) loadProducts();
})();
