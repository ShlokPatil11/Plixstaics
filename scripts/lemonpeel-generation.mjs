import { randomBytes } from 'node:crypto';

const base = 'https://api.lemonpeel.ai/api/v1';
const inputPrefix = '/animation-input/';
const inputLifetime = 15 * 60 * 1000;
const errors = {
  invalid_api_key: 'Check the LemonPeel organization key in Render.',
  feature_not_enabled: 'Enable Model API in your LemonPeel organization.',
  workspace_not_accessible: 'The LemonPeel key cannot access this workspace.',
  model_not_allowed: 'This LemonPeel workspace does not allow the selected model.',
  model_not_found: 'The selected LemonPeel model is unavailable.',
  invalid_setting: 'LemonPeel rejected the poster animation settings.',
  insufficient_credits: 'The LemonPeel organization has insufficient credits.',
  member_credit_limit_reached: 'The LemonPeel credit limit has been reached.',
  rate_limit_exceeded: 'LemonPeel is rate limited. Try again shortly.',
  too_many_running_runs: 'LemonPeel has too many animations running. Try again shortly.',
};

function settingValue(field, accepts, description) {
  if (!field) throw new Error('The LemonPeel model does not expose ' + description + '.');
  if (accepts(field.default)) return field.default;
  const option = field.options?.find(item => accepts(item.value) || accepts(item.label));
  if (option) return option.value;
  if (field.control === 'slider' && description === 'a five-second duration'
      && Number.isFinite(field.step) && field.min <= 5 && field.max >= 5
      && Math.abs((5 - field.min) / field.step - Math.round((5 - field.min) / field.step)) < 1e-8) return 5;
  throw new Error('The LemonPeel model does not support ' + description + '.');
}

export function createLemonPeelGeneration({ apiKey, modelId, origin, fetchApi = fetch }) {
  const modelPath = '/models/' + encodeURIComponent(modelId);
  const posters = new Map();
  let modelConfig;

  async function api(path, body) {
    let response;
    try {
      response = await fetchApi(base + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          authorization: 'Bearer ' + apiKey,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new Error('LemonPeel did not respond.');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      const code = data?.error?.code;
      const message = Object.hasOwn(errors, code) ? errors[code] : 'LemonPeel could not complete the request.';
      throw Object.assign(new Error(message), { status: response.ok ? undefined : response.status });
    }
    return data;
  }

  async function loadModel() {
    const model = await api(modelPath);
    const images = model.inputs?.images;
    if (model.type !== 'video' || !['start_frame', 'reference'].includes(images?.mode)
        || (images.mode === 'reference' && (images.min > 1 || images.max < 1))) {
      throw new Error('Select a LemonPeel video model that accepts a single poster image.');
    }
    const fields = new Map(model.settings?.map(field => [field.key, field]));
    const settings = {
      duration: settingValue(fields.get('duration'), value => /^5\s*(?:s|sec(?:onds?)?)?$/i.test(String(value)), 'a five-second duration'),
      resolution: settingValue(fields.get('resolution'), value => /^768p?$/i.test(String(value)), '768p resolution'),
    };
    const safety = fields.get('enable_safety_checker');
    if (safety) settings.enable_safety_checker = settingValue(safety, value => /^(true|on|enabled)$/i.test(String(value)), 'an enabled safety checker');
    return { inputMode: images.mode, settings };
  }

  function release(job) {
    posters.delete(job.posterToken);
    job.posterToken = null;
    job.poster = null;
  }

  return {
    async quote() {
      modelConfig ??= loadModel().catch(error => {
        modelConfig = null;
        throw error;
      });
      const { inputMode, settings } = await modelConfig;
      const quote = await api(modelPath + '/estimate', { settings });
      if (!Number.isFinite(quote.credits) || quote.credits < 0) {
        throw new Error('LemonPeel did not return a valid credit estimate.');
      }
      return { credits: quote.credits, inputMode, settings: quote.settings || settings };
    },

    async start(job, prompt) {
      const token = randomBytes(32).toString('base64url');
      const now = Date.now();
      for (const [key, entry] of posters) {
        if (entry.expires <= now) posters.delete(key);
      }
      posters.set(token, { poster: job.poster, expires: now + inputLifetime });
      job.posterToken = token;
      const input = origin + inputPrefix + token + '.png';
      const body = {
        prompt,
        ...(job.inputMode === 'start_frame' ? { start_frame: input } : { images: [input] }),
        settings: job.settings,
        client_reference: 'studio-' + job.id,
      };
      let run;
      try {
        run = await api(modelPath + '/runs', body);
      } catch (error) {
        if (error.status && error.status < 500) {
          release(job);
          throw error;
        }
        try {
          run = await api(modelPath + '/runs', body);
        } catch {
          throw new Error('LemonPeel could not confirm whether the run started.');
        }
      }
      const id = run.run_id ?? run.id;
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(String(id ?? ''))) {
        throw new Error('LemonPeel did not return a run ID.');
      }
      return id;
    },

    status(id) {
      return api('/model-runs/' + encodeURIComponent(id));
    },

    release,

    serveInput(req, res, url) {
      if (!url.pathname.startsWith(inputPrefix)) return false;
      const token = /^([a-zA-Z0-9_-]{43})\.png$/.exec(url.pathname.slice(inputPrefix.length))?.[1];
      const entry = posters.get(token);
      if (entry?.expires <= Date.now()) posters.delete(token);
      const poster = posters.get(token)?.poster;
      const headers = {
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      };
      if (!poster || !['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(404, headers).end();
      } else {
        res.writeHead(200, {
          ...headers, 'content-type': 'image/png', 'content-length': poster.length,
        }).end(req.method === 'GET' ? poster : undefined);
      }
      return true;
    },
  };
}
