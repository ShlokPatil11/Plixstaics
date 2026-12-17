import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const ffmpeg = promisify(execFile);
const commandOptions = { windowsHide: true, timeout: 60000 };

let verified;
export async function checkPosterExporter() {
  verified ??= ffmpeg('ffmpeg', ['-version'], commandOptions).catch(() => {
    verified = null;
    throw new Error('Install FFmpeg and make it available on PATH before starting a poster animation.');
  });
  await verified;
}

export async function exportPosterClip(source, { format = 'mp4' } = {}) {
  const gif = format === 'gif';
  const folder = await mkdtemp(join(tmpdir(), 'poster-clip-'));
  const input = join(folder, 'source.mp4');
  const output = join(folder, gif ? 'export.gif' : 'export.mp4');
  let bytes = 0;
  const limit = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > 64 * 1024 * 1024) callback(new Error('The source animation exceeds the export size limit.'));
      else callback(null, chunk);
    }
  });
  try {
    await pipeline(source, limit, createWriteStream(input));
    await ffmpeg('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error',
      '-protocol_whitelist', 'file', '-f', 'mov', '-i', input,
      '-map', '0:v:0', '-an', '-t', '5',
      ...(gif ? [
        '-filter_complex_threads', '1',
        '-vf', 'fps=10,scale=480:480:force_original_aspect_ratio=decrease:flags=lanczos,tpad=stop_mode=clone:stop_duration=5,trim=duration=5,split[frames][colors];[colors]palettegen[palette];[frames][palette]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
        '-loop', '0'
      ] : [
        '-vf', "scale=w='if(gte(iw,ih),-2,480)':h='if(gte(iw,ih),480,-2)'",
        '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-maxrate', '3M', '-bufsize', '3M',
        '-pix_fmt', 'yuv420p', '-movflags', '+faststart'
      ]), output
    ], commandOptions).catch(() => { throw new Error(gif ? 'FFmpeg could not finish the GIF export.' : 'FFmpeg could not finish the silent 480p export.'); });
    return await readFile(output);
  } finally {
    await Promise.all([rm(input, { force: true }), rm(output, { force: true })]);
    await rmdir(folder);
  }
}

export function sendPosterClip(request, response, video, { noStore = false } = {}) {
  const headers = {
    'content-type': 'video/mp4', 'accept-ranges': 'bytes',
    'cache-control': noStore ? 'private, no-store' : 'private, max-age=300',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, video.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(video.length - 1, Number(range[2])) : video.length - 1;
    if (start > end || start >= video.length) {
      response.writeHead(416, { ...headers, 'content-range': `bytes */${video.length}` });
      response.end();
      return;
    }
    response.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${video.length}`, 'content-length': end + 1 - start });
    response.end(video.subarray(start, end + 1));
    return;
  }
  response.writeHead(200, { ...headers, 'content-length': video.length });
  response.end(video);
}
