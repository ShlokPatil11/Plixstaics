import { readFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
export async function renderPage() {
  const [template, css, promotion, client, logo] = await Promise.all([
    ...['web/index.html', 'web/style.css', 'web/promotion.js', 'web/app.js'].map(path => readFile(new URL(path, root), 'utf8')),
    readFile(new URL('assets/plix-logo.png', root)),
  ]);
  return template.replace('/* STYLES */', css).replace('/* CLIENT */', () => promotion + '\n' + client).replaceAll('__PLIX_LOGO__', 'data:image/png;base64,' + logo.toString('base64'));
}
