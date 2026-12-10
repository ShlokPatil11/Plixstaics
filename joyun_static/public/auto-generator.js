(() => {
  const ui = {
    tab: $('#modeAutoTab'), panel: $('#autoMode'), form: $('#autoForm'), product: $('#autoProduct'),
    original: $('#autoOriginal'), offer: $('#autoOffer'), generate: $('#autoGenerate'), reload: $('#autoReload'),
    status: $('#autoStatus'), results: $('#autoResults'), source: $('#autoSource')
  };
  let products;
  let loading = false;
  let generating = false;
  let batch;
  let jobs = makeJobs();
  const recentHeadlines = new Map();

  function makeJobs(queued = false) {
    return STATIC_POSTER_VARIANTS.map(variant => ({ variant, queued }));
  }

  function status(message, error = false) {
    ui.status.textContent = message;
    ui.status.classList.toggle('error', error);
  }

  async function loadProducts() {
    if (loading || products) return;
    loading = true;
    ui.reload.classList.add('hidden');
    status('Loading the Joyun catalog…');
    try {
      const response = await fetch('/api/catalog-products', { signal: AbortSignal.timeout(15000) });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.products) || !data.products.length) throw new Error();
      products = new Map(data.products.map(product => [product.handle, product]));
      for (const product of products.values()) ui.product.add(new Option(product.title, product.handle));
      ui.product.disabled = false;
      status('Choose a product to begin.');
    } catch {
      status('Could not load the Joyun catalog.', true);
      ui.reload.classList.remove('hidden');
    } finally { loading = false; }
  }

  function renderResults() {
    ui.results.replaceChildren();
    for (const job of jobs) {
      const title = job.variant.name;
      const card = document.createElement('article');
      card.className = 'gen-card';
      const preview = document.createElement('div');
      preview.className = 'gen-preview';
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
        download.download = `joyun-${batch.handle}-${job.variant.id}.png`;
        download.textContent = 'Download PNG';
        footer.append(download);
      }
      if (job.image || job.error) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.disabled = generating;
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
      ui.results.append(card);
    }
  }

  async function generatePoster(job) {
    job.queued = false;
    job.loading = true;
    job.error = '';
    status(`Generating ${job.variant.name.toLowerCase()}…`);
    renderResults();
    try {
      const artwork = await postJson('/api/auto-generate', { briefId: batch.briefId, variant: job.variant.id });
      job.image = await composeStaticPoster(artwork.image, { ...artwork, ...batch, variant: job.variant.id });
    } catch (error) {
      job.error = error.message;
    } finally {
      job.loading = false;
      renderResults();
    }
  }

  async function run(work) {
    if (generating) return;
    if (!state.configured) { status('Connect OpenAI to generate posters.', true); return; }
    generating = true;
    state.working++;
    for (const field of [ui.product, ui.original, ui.offer, ui.generate]) field.disabled = true;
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
      for (const field of [ui.product, ui.original, ui.offer, ui.generate]) field.disabled = false;
      renderResults();
    }
  }

  ui.product.addEventListener('change', () => {
    const product = products?.get(ui.product.value);
    ui.original.value = product?.originalPrice ?? '';
    ui.offer.value = product?.offerPrice ?? '';
    ui.generate.disabled = !product;
    status(product ? 'Review the prices, then generate.' : 'Choose a product to begin.');
  });

  ui.form.addEventListener('submit', async event => {
    event.preventDefault();
    if (generating || !products?.has(ui.product.value)) return;
    if (ui.original.value && Number(ui.original.value) <= Number(ui.offer.value)) {
      status('The original price must be higher than the new price.', true);
      ui.original.focus();
      return;
    }
    const handle = ui.product.value;
    const used = recentHeadlines.get(handle) || [];
    const inputs = { handle, originalPrice: ui.original.value, offerPrice: ui.offer.value, recentHeadlines: used };
    if (jobs.some(job => job.image) && !confirm('Replace the current posters? This starts a new paid batch.')) return;
    await run(async () => {
      status('Reading the catalog and writing a new caption…');
      const brief = await postJson('/api/auto-brief', inputs);
      batch = { ...brief, handle };
      recentHeadlines.set(handle, [...used, brief.copy.headline].slice(-5));
      ui.source.href = brief.productUrl;
      ui.source.textContent = brief.textureSource ? 'Joyun product & texture ↗' : 'Joyun product ↗';
      ui.source.classList.remove('hidden');
      jobs = makeJobs(true);
      for (const job of jobs) await generatePoster(job);
    });
  });

  ui.tab.addEventListener('click', loadProducts);
  ui.reload.addEventListener('click', loadProducts);
  renderResults();
  if (!ui.panel.classList.contains('hidden')) loadProducts();
})();
