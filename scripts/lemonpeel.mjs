import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { checkPosterExporter, exportPosterClip, sendPosterClip } from './export-poster-clip.mjs';

const modelId = 1073; // LemonPeel's Hailou 3 img2vid
const settings = { duration: 5, resolution: '768P', enable_safety_checker: true };
const prompt = [
  'Create a subtle five-second loop from Image 1. Animate only existing background elements, such as a soft gradient, haze, or distant bokeh behind the foreground.',
  'Treat the foreground and all poster graphics as a frozen layer. Keep every product, package, label, person, face, hand, logo, headline, price, and button fixed in position, size, shape, lighting, and appearance throughout the clip.',
  'Anyone pictured is a still photograph. Hold the exact pose, gaze, eyelid position, and facial expression on every frame. No blinking, eye movement, smiling changes, breathing, head turns, or movement of hands, fingers, hair, or clothing. Products held by the person remain completely fixed.',
  'Lock the camera and preserve the original framing. No pan, zoom, shake, parallax, full-frame effects, or background motion crossing the subject or text.',
  'Keep the background changes small and return to the original background at the end for a seamless loop. If the background has no suitable elements, keep it still.'
].join(' ');
const maxPosterBytes = 8 * 1024 * 1024;
const client = readFileSync(new URL('./poster-motion.js', import.meta.url), 'utf8');
const hostedClient = client.replaceAll(' · Safety checker on', '');

function lemonPeelConnection() {
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  delete env.GROQ_API_KEY;
  const processHandle = spawn('codex', ['app-server'], { env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const pending = new Map();
  let nextId = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (const request of pending.values()) request.finish(null, new Error('LemonPeel connection closed. Check the Codex MCP sign-in.'));
    processHandle.kill();
  };
  processHandle.on('error', stop);
  processHandle.on('exit', stop);
  processHandle.stdin.on('error', stop);
  createInterface({ input: processHandle.stdout }).on('line', line => {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const request = pending.get(message.id);
    if (!request) return;
    request.finish(message.result, message.error && new Error('Codex could not complete the LemonPeel request.'));
  });
  function send(message) {
    processHandle.stdin.write(JSON.stringify(message) + '\n');
  }
  function request(method, params) {
    if (stopped) return Promise.reject(new Error('LemonPeel connection closed. Check the Codex MCP sign-in.'));
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        finish(null, new Error('LemonPeel took too long to respond.'));
        stop();
      }, 45000);
      function finish(result, error) {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(error);
        else resolve(result);
      }
      pending.set(id, { finish });
      send({ id, method, params });
    });
  }
  const ready = (async () => {
    await request('initialize', {
      clientInfo: { name: 'poster_studio', title: 'Poster Studio', version: '1.0.0' },
      capabilities: { experimentalApi: true }
    });
    send({ method: 'initialized', params: {} });
    const { thread } = await request('thread/start', { ephemeral: true, cwd: process.cwd() });
    return thread.id;
  })();
  return {
    get stopped() { return stopped; },
    async call(tool, args) {
      const threadId = await ready;
      const result = await request('mcpServer/tool/call', { threadId, server: 'lemonpeel', tool, arguments: args });
      const message = result.content?.find(item => item.type === 'text')?.text;
      let output = result.structuredContent;
      if (!output && message) {
        try { output = JSON.parse(message); } catch { /* A tool error can be plain text. */ }
      }
      if (result.isError || !output || output.error) {
        const reason = typeof output?.error === 'string' ? output.error : message;
        throw new Error(reason?.length < 300 ? reason : 'LemonPeel could not complete the request.');
      }
      return output;
    }
  };
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function readPoster(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxPosterBytes) throw new Error('The poster exceeds the 8 MB animation upload limit.');
    chunks.push(chunk);
  }
  const poster = Buffer.concat(chunks);
  if (!poster.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    throw new Error('Animation needs a finished PNG poster.');
  }
  return poster;
}

function mediaUrl(value) {
  const url = new URL(value);
  const domain = url.hostname;
  const allowed = ['lemonpeel.ai', 'fal.media', 'fal.run', 'runware.ai', 'minimax.io', 'hailuoai.video'].some(host => domain === host || domain.endsWith('.' + host));
  const bucket = /^lemonpeel-images(?:-in)?\.s3(?:[.-]ap-south-1)?\.amazonaws\.com$/.test(domain);
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !(allowed || bucket)) throw new Error('LemonPeel returned an unexpected video host.');
  return url;
}

export function createAnimationRoutes(workflowId, origin, generation) {
  const enabled = Boolean(workflowId || generation);
  const jobs = new Map();
  const byPoster = new Map();
  let connection;
  let ticket;
  let uploadQueue = Promise.resolve();

  const call = (tool, args) => {
    if (!connection || connection.stopped) connection = lemonPeelConnection();
    return connection.call(tool, args);
  };

  async function upload(poster) {
    if (!ticket || ticket.remaining === 0 || Date.now() >= ticket.expires) {
      const data = await call('upload_asset_direct', { workflow_id: workflowId, file_type: 'image' });
      ticket = { ...data, seen: new Set(), remaining: data.max_files, expires: Date.now() + (data.expires_in_seconds - 30) * 1000 };
    }
    ticket.remaining--;
    const url = new URL(ticket.upload_url);
    if (url.origin !== 'https://api.lemonpeel.ai' || url.pathname !== '/api/mcp/upload') throw new Error('LemonPeel returned an unexpected upload URL.');
    const form = new FormData();
    form.append(ticket.form_field, new Blob([poster], { type: 'image/png' }), 'poster.png');
    const response = await fetch(url, { method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(45000) });
    if (!response.ok) throw new Error('LemonPeel could not upload the poster.');
    const data = await call('get_upload', { upload_id: ticket.upload_id, workflow_id: workflowId });
    const ids = (data.nodes ?? []).map(node => node.id ?? node.node_id).filter(Boolean);
    const id = ids.find(nodeId => !ticket.seen.has(nodeId));
    if (!id) {
      ticket = null;
      throw new Error('LemonPeel did not return the uploaded image node.');
    }
    ticket.seen.add(id);
    return id;
  }

  async function prepare(job, poster) {
    await checkPosterExporter();
    if (generation) {
      const quote = await generation.quote();
      Object.assign(job, quote, { poster, phase: 'approval' });
      return;
    }
    // One ticket can upload several posters. Resolve each new canvas node before uploading the next.
    const uploaded = uploadQueue.then(() => upload(poster));
    uploadQueue = uploaded.catch(() => { ticket = null; });
    const image = await uploaded;
    const node = await call('create_video_node', { workflow_id: workflowId, label: 'Poster animation', prompt });
    job.nodeId = node.node_id ?? node.id;
    if (!job.nodeId) throw new Error('LemonPeel did not return a video node.');
    await call('connect_nodes', { from_node_id: image, to_node_id: job.nodeId });
    await call('update_node', { node_id: job.nodeId, model_id: modelId });
    await call('update_node_settings', { node_id: job.nodeId, settings });
    const quote = await call('preview_run', { node_id: job.nodeId });
    const credits = quote.est_credits;
    const balance = quote.balance ?? quote.balance_credits ?? quote.remaining_credits;
    if (!Number.isFinite(credits)) throw new Error('LemonPeel did not return a credit estimate.');
    if (Number.isFinite(balance) && balance < credits) throw new Error('The canvas has insufficient LemonPeel credits.');
    Object.assign(job, { phase: 'approval', credits, balance });
  }

  function fail(job, error) {
    generation?.release(job);
    job.phase = 'failed';
    job.error = error.message;
  }

  async function refresh(job) {
    const node = generation ? await generation.status(job.runId) : await call('get_node', { node_id: job.nodeId });
    const result = node.node ?? node;
    const video = (!generation || result.status === 'completed')
      && result.outputs?.find(output => ['videoUrl', 'video'].includes(output.type) && output.url);
    if (video) {
      const remote = await fetch(mediaUrl(video.url), { redirect: 'error', signal: AbortSignal.timeout(60000) });
      if (!remote.ok || !remote.body) throw new Error('The animation file is unavailable.');
      try {
        job.video = await exportPosterClip(Readable.fromWeb(remote.body));
      } catch (error) {
        if (!generation) throw error;
        fail(job, new Error('The animation rendered, but the studio could not export it. Check LemonPeel before running it again.'));
        job.phase = 'unknown';
        return;
      }
      job.phase = 'ready';
      generation?.release(job);
    } else if (['failed', 'error', 'canceled', 'cancelled'].includes(String(result.status).toLowerCase())) {
      fail(job, new Error('LemonPeel reported that this video generation failed.'));
    } else if (generation && result.status === 'completed') {
      fail(job, new Error('LemonPeel completed the run without returning a video.'));
    }
  }

  function pollHosted(job, deadline = Date.now() + 20 * 60 * 1000) {
    setTimeout(async () => {
      if (job.phase !== 'running') return;
      if (Date.now() >= deadline) {
        generation.release(job);
        job.phase = 'unknown';
        job.error = 'The studio stopped waiting for this run. Check LemonPeel before starting another paid run.';
        return;
      }
      try { await refresh(job); } catch { /* Try again if the provider or its media host is temporarily unavailable. */ }
      if (job.phase === 'running') pollHosted(job, deadline);
    }, 5000).unref();
  }

  function publicJob(job) {
    const { id, phase, credits, balance, error } = job;
    return { id, phase, credits, balance, error };
  }

  return async function handleAnimation(request, response, owner) {
    const url = new URL(request.url, origin);
    const route = /^\/api\/animations(?:\/([a-f0-9-]+)(\/(?:video|gif))?)?$/.exec(url.pathname);
    if (url.pathname === '/api/animations/client.js' && request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      response.end(generation ? hostedClient : workflowId ? client : '');
      return true;
    }
    if (!route) return false;
    const requestOrigin = request.headers.origin;
    const localHost = new URL(origin).host;
    const allowedHost = request.headers.host === localHost || request.headers.host === localHost.replace('127.0.0.1', 'localhost');
    const allowedLocal = allowedHost && (!requestOrigin || [origin, origin.replace('127.0.0.1', 'localhost')].includes(requestOrigin))
      && request.headers['sec-fetch-site'] !== 'cross-site';
    if (generation ? !owner : !allowedLocal) {
      sendJson(response, 403, { error: generation ? 'Sign in to animate posters.' : 'Open this studio locally to animate posters.' });
      return true;
    }
    const [, id, mediaRoute] = route;
    try {
      if (!enabled) {
        sendJson(response, 503, { error: 'A LemonPeel canvas is not configured for this studio.' });
      } else if (request.method === 'POST' && !id && request.headers['content-type'] === 'image/png') {
        if (Number(request.headers['content-length']) > maxPosterBytes) {
          sendJson(response, 413, { error: 'The poster exceeds the 8 MB animation upload limit.' });
          return true;
        }
        const poster = await readPoster(request);
        const digest = (owner ? owner + ':' : '') + createHash('sha256').update(poster).digest('hex');
        let job = byPoster.get(digest);
        if (!job || job.phase === 'failed') {
          if (jobs.size >= (generation ? 12 : 100)) {
            const oldest = [...jobs.values()].find(item => ['failed', 'ready', 'approval', 'unknown'].includes(item.phase));
            if (!oldest) throw new Error('Too many animations are in progress. Try again when a job finishes.');
            jobs.delete(oldest.id);
            generation?.release(oldest);
            if (byPoster.get(oldest.digest) === oldest) byPoster.delete(oldest.digest);
          }
          job = { id: randomUUID(), phase: 'preparing', digest, owner };
          jobs.set(job.id, job);
          byPoster.set(digest, job);
          prepare(job, poster).catch(error => fail(job, error));
        }
        sendJson(response, 202, publicJob(job));
      } else {
        const job = jobs.get(id);
        if (!job || job.owner !== owner) {
          sendJson(response, 404, { error: 'Animation job expired. Prepare it again from the poster.' });
        } else if (mediaRoute === '/gif' && request.method === 'GET' && job.video) {
          job.gifExport ??= exportPosterClip(Readable.from([job.video]), { format: 'gif' }).finally(() => { job.gifExport = null; });
          const gif = await job.gifExport;
          response.writeHead(200, {
            'content-type': 'image/gif', 'content-length': gif.length,
            'cache-control': generation ? 'private, no-store' : 'private, max-age=300',
          });
          response.end(gif);
        } else if (mediaRoute === '/video' && request.method === 'GET' && job.video) {
          sendPosterClip(request, response, job.video, { noStore: Boolean(generation) });
        } else if (!mediaRoute && request.method === 'POST' && request.headers['content-type'] === 'application/json') {
          if (job.phase === 'approval') {
            if (generation && [...jobs.values()].filter(item => item.phase === 'running').length >= 2) {
              sendJson(response, 429, { error: 'Two animations are running. Try again when one finishes.' });
              return true;
            }
            job.phase = 'running';
            const start = generation
              ? generation.start(job, prompt).then(runId => {
                job.runId = runId;
                job.poster = null;
                pollHosted(job);
              })
              : call('run_node', { node_id: job.nodeId, confirmed: true });
            job.refresh = start.catch(error => {
              if (generation && error.status >= 400 && error.status < 500) {
                fail(job, error);
                return;
              }
              job.error = error.message + ' Check LemonPeel before starting another paid run.';
              job.phase = 'unknown';
            }).finally(() => { job.refresh = null; });
          }
          sendJson(response, 202, publicJob(job));
        } else if (!mediaRoute && request.method === 'GET') {
          if (!generation && job.phase === 'running' && !job.refresh) {
            job.refresh = refresh(job).finally(() => { job.refresh = null; });
            await job.refresh;
          }
          sendJson(response, 200, publicJob(job));
        } else {
          sendJson(response, 405, { error: 'Unsupported animation request.' });
        }
      }
    } catch (error) {
      if (!response.headersSent) sendJson(response, 502, { error: error.message });
    }
    return true;
  };
}
