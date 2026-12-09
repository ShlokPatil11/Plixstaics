// Live regression check of this application's endpoints with the user's test video.
// Run while the local studio server is up. Makes paid analysis and image calls.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { TEST_POSTER_LIMIT } from '../worker/api.js';
const output = resolve(process.argv.find(arg => arg.startsWith('--output='))?.slice(9) || 'outputs/qa-v2'); await mkdir(output, { recursive: true });
const video = process.argv.slice(2).find(arg => !arg.startsWith('--')) || resolve('test video', (await readdir('test video')).find(name => name.endsWith('.mp4')));
const origin = process.env.STUDIO_URL || 'http://127.0.0.1:3000';
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', video], { encoding: 'utf8' }));
const duration = Number(probe.format.duration); const stream = probe.streams.find(item => item.codec_type === 'video');
const frames = [];
async function api(path, body, type = 'application/json') {
  const response = await fetch(origin + path, { method: 'POST', headers: { 'content-type': type }, body: type === 'application/json' ? JSON.stringify(body) : body, signal: AbortSignal.timeout(300000) });
  const data = await response.json(); if (!response.ok) throw new Error(path + ': ' + data.error); return data;
}
if (!process.argv.includes('--generate-only')) {
console.log('Sampling the test video…');
for (let i = 0; i < 10; i++) {
  const time = duration * (i + 0.5) / 10; const path = resolve(output, 'frame-' + i + '.jpg');
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(time), '-i', video, '-frames:v', '1', '-q:v', '2', path]);
  frames.push({ time, image: 'data:image/jpeg;base64,' + (await readFile(path)).toString('base64') });
}
execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', video, '-vn', '-ar', '16000', '-ac', '1', resolve(output, 'audio.wav')]);
console.log('Transcribing and analyzing…');
const { transcript } = await api('/api/transcribe', await readFile(resolve(output, 'audio.wav')), 'audio/wav');
const analysis = await api('/api/analyze', { frames, transcript, supportsFaceSelection: true });
await writeFile(resolve(output, 'analysis.json'), JSON.stringify(analysis, null, 2));
if (analysis.faceSelectionRequired) { console.log('Multiple people detected. Select and lock a person in the studio UI; no posters were generated.'); process.exit(0); }
console.log(JSON.stringify({ product: analysis.product, taglines: analysis.taglines, crops: analysis.referenceCrops.length }));
const references = []; const referenceRoles = [];
for (const [index, crop] of analysis.referenceCrops.entries()) {
  const x = Math.round(crop.x * stream.width); const y = Math.round(crop.y * stream.height);
  const width = Math.min(stream.width - x, Math.round(crop.width * stream.width)); const height = Math.min(stream.height - y, Math.round(crop.height * stream.height));
  const path = resolve(output, 'reference-' + index + '-' + crop.role + '.jpg');
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', resolve(output, 'frame-' + crop.frameIndex + '.jpg'), '-vf', 'crop=' + [width, height, x, y].join(':'), '-frames:v', '1', '-q:v', '2', path]);
  references.push('data:image/jpeg;base64,' + (await readFile(path)).toString('base64')); referenceRoles.push(crop.role);
}
const brief = { product: analysis.product, background: analysis.background, taglines: analysis.taglines, frames: references, referenceRoles, packshot: null, format: 'square', quality: 'high' };
await writeFile(resolve(output, 'brief.json'), JSON.stringify(brief));
if (process.argv.includes('--references-only')) { console.log('References saved for inspection.'); process.exit(0); }
}
const brief = JSON.parse(await readFile(resolve(output, 'brief.json'), 'utf8'));
const queue = Array.from({ length: TEST_POSTER_LIMIT }, (_, variation) => variation);
async function generate() {
  while (queue.length) {
    const variation = queue.shift(); console.log('Generating concept ' + (variation + 1) + '…');
    const result = await api('/api/generate', { ...brief, variation });
    const rawPath = resolve(output, 'poster-' + (variation + 1) + '-generated.png');
    await writeFile(rawPath, Buffer.from(result.image, 'base64'));
    const corner = ['bottom-left', 'top-right', 'top-left', 'bottom-right', 'bottom-left'][variation];
    const x = corner.endsWith('right') ? 'main_w-overlay_w-49' : '49'; const y = corner.startsWith('top') ? '49' : 'main_h-overlay_h-49';
    execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', rawPath, '-i', resolve('assets/plix-logo.png'), '-filter_complex', '[0:v]scale=1080:1080[poster];[1:v]crop=199:64:219:164,scale=173:56[logo];[poster][logo]overlay=' + x + ':' + y + ':format=auto', '-frames:v', '1', resolve(output, 'poster-' + (variation + 1) + '.png')]);
    console.log('Saved ' + result.name);
  }
}
await Promise.all([generate(), generate()]);
const columns = Math.min(3, TEST_POSTER_LIMIT);
const rows = Math.ceil(TEST_POSTER_LIMIT / columns);
execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-start_number', '1', '-i', resolve(output, 'poster-%d.png'), '-vf', `trim=end_frame=${TEST_POSTER_LIMIT},scale=512:512,tile=${columns}x${rows}`, '-frames:v', '1', resolve(output, 'poster-contact-sheet.jpg')]);
console.log(`${TEST_POSTER_LIMIT} generated posters saved to ${output}`);
