import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { renderPage } from './render-page.mjs';
import { renderLanding } from './render-landing.mjs';
const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const [rawApi, refs, html, landing] = await Promise.all([read('worker/api.js'), read('worker/detail-refs.js'), renderPage(), renderLanding()]);
// Inline the style references so the Worker remains a single deployable module.
const api = refs.replace(/^export /gm, '') + rawApi.replace(/^import .*detail-refs\.js.*$/m, '');
await mkdir(new URL('dist/server/', root), { recursive: true });
await mkdir(new URL('dist/.openai/', root), { recursive: true });
await writeFile(new URL('dist/server/index.js', root), api + '\nexport default createWorker(' + JSON.stringify(html) + ', ' + JSON.stringify({ landing }) + ');\n');
await writeFile(new URL('dist/.openai/hosting.json', root), await read('.openai/hosting.json'));
console.log('Built self-contained studio Worker.');
