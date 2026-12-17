(() => {
  const api = '/api/animations';

  async function request(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || 'The animation request failed.'), { status: response.status });
    return data;
  }

  window.PosterMotion = function posterMotion(poster, name, { prepareAutomatically = true, format = 'mp4' } = {}) {
    const gif = format === 'gif';
    const panel = document.createElement('section');
    panel.className = 'poster-motion';
    panel.setAttribute('aria-label', 'Poster animation');
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const details = document.createElement('small');
    details.textContent = gif ? '768p generation · Looping 480px GIF export · Safety checker on' : '768p generation · Silent 480p MP4 export · Safety checker on';
    details.hidden = true;
    const action = document.createElement('button');
    action.type = 'button';
    action.hidden = true;
    panel.append(status, details, action);

    let job;
    let pollFailures = 0;
    function show(data) {
      job = data;
      pollFailures = 0;
      action.hidden = true;
      details.hidden = job.phase !== 'approval';
      if (job.phase === 'approval') {
        const balance = Number.isFinite(job.balance) ? ' · ' + job.balance + ' available' : '';
        status.textContent = 'Hailuo 3 · 5 sec · ' + job.credits + ' LemonPeel credits' + balance;
        action.textContent = 'Animate for ' + job.credits + ' credits';
        action.onclick = approve;
        action.hidden = false;
      } else if (job.phase === 'ready') {
        const src = api + '/' + job.id + '/video';
        const video = document.createElement('video');
        video.src = src;
        video.controls = true;
        video.loop = true;
        video.muted = true;
        video.defaultMuted = true;
        video.playsInline = true;
        video.autoplay = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        video.preload = 'metadata';
        const download = document.createElement('a');
        download.href = gif ? api + '/' + job.id + '/gif' : src;
        download.download = name + '-animation.' + format;
        download.textContent = gif ? 'Download GIF' : 'Download MP4';
        status.textContent = 'Poster animation';
        panel.append(video, download);
      } else if (job.phase === 'failed') {
        status.textContent = job.error;
        action.textContent = 'Retry animation setup';
        action.onclick = prepare;
        action.hidden = false;
      } else if (job.phase === 'unknown') {
        status.textContent = job.error;
      } else {
        status.textContent = job.phase === 'running' ? 'Generating the LemonPeel animation…' : 'Preparing animation and checking credits…';
        setTimeout(poll, job.phase === 'running' ? 5000 : 1800);
      }
    }

    async function poll() {
      if (panel.dataset.cancelled || !panel.isConnected) return;
      try {
        show(await request(api + '/' + job.id));
      } catch (error) {
        if (++pollFailures < 3) {
          setTimeout(poll, 5000);
          return;
        }
        status.textContent = error.message;
        action.textContent = 'Check animation status';
        action.onclick = () => { action.hidden = true; pollFailures = 0; poll(); };
        action.hidden = false;
      }
    }

    async function approve() {
      action.hidden = true;
      status.textContent = 'Starting the LemonPeel animation…';
      try {
        show(await request(api + '/' + job.id, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
      } catch (error) {
        if (error.status === 429) {
          show(job);
          status.textContent = error.message;
          return;
        }
        await poll();
      }
    }

    async function prepare() {
      action.hidden = true;
      status.textContent = 'Preparing animation and checking credits…';
      try {
        const body = typeof poster === 'string' ? await (await fetch(poster)).blob() : poster;
        if (panel.dataset.cancelled) return;
        show(await request(api, { method: 'POST', headers: { 'content-type': 'image/png' }, body }));
      } catch (error) {
        show({ phase: 'failed', error: error.message });
      }
    }

    if (prepareAutomatically) {
      prepare();
    } else {
      status.textContent = 'Check the LemonPeel credit estimate before animating.';
      action.textContent = gif ? 'Animate to GIF · 5 sec' : 'Set up animation';
      action.onclick = prepare;
      action.hidden = false;
    }
    return panel;
  };
})();
