import { readFile } from 'node:fs/promises';

export async function renderLanding() {
  const folder = new URL('../web/landing/', import.meta.url);
  const [template, css, client, video, plixImage, joyunImage] = await Promise.all([
    ...['index.html', 'style.css', 'app.js'].map(file => readFile(new URL(file, folder), 'utf8')),
    ...['intro.mp4', 'plix-statics.jpg', 'joyun-statics.png'].map(file => readFile(new URL(file, folder))),
  ]);
  return {
    html: template.replace('/* STYLES */', css).replace('/* CLIENT */', client),
    video: video.toString('base64'),
    plixImage: plixImage.toString('base64'),
    joyunImage: joyunImage.toString('base64'),
  };
}
