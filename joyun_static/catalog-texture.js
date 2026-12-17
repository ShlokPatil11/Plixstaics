const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const verifiedProducts = require('./catalog-references.json');

const CATALOG_ORIGIN = 'https://joyun.in';
const SHOPIFY_FILES = '/s/files/1/0793/7835/0337/files/';
const MAX_IMAGE_BYTES = 2500000;
const CATALOG_TTL = 5 * 60 * 1000;
const PRODUCT_TTL = 24 * 60 * 60 * 1000;
const storage = path.join(__dirname, '.catalog-cache');
const catalogCache = new Map();
const productHandle = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

const catalogRequest = () => ({ signal: AbortSignal.timeout(8000), redirect: 'error' });

async function loadCollection(collection) {
  const now = Date.now();
  const cached = catalogCache.get(collection);
  if (cached && cached.expires > now) return cached.products;
  const products = (async () => {
    const response = await fetch(`${CATALOG_ORIGIN}/collections/${collection}/products.json?limit=250`, catalogRequest());
    if (!response.ok) throw new Error('Joyun’s catalog is temporarily unavailable.');
    const data = await response.json();
    if (!Array.isArray(data.products)) throw new Error('Joyun’s catalog could not be read.');
    return data.products.filter(product => typeof product.title === 'string' && productHandle.test(product.handle || ''));
  })();
  catalogCache.set(collection, { expires: now + CATALOG_TTL, products });
  try {
    const result = await products;
    await storeRecord(collection + '-collection', result);
    return result;
  } catch (error) {
    catalogCache.delete(collection);
    const previous = await readRecord(collection + '-collection');
    if (previous) return previous;
    throw error;
  }
}

async function readRecord(name) {
  try { return JSON.parse(await fs.readFile(path.join(storage, name + '.json'), 'utf8')); }
  catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code) || error instanceof SyntaxError) return null; throw error; }
}

async function storeRecord(name, record) {
  await fs.mkdir(storage, { recursive: true });
  const destination = path.join(storage, name + '.json');
  const temporary = destination + '.' + randomUUID();
  try {
    await fs.writeFile(temporary, JSON.stringify(record, null, 2));
    await fs.rename(temporary, destination);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

function productWords(name) {
  return (name.toLowerCase().match(/[a-z0-9]+/g) || []).filter(word => word !== 'joyun');
}

function matchProduct(products, name) {
  const words = productWords(name);
  if (words.length === 0) return null;
  const exact = products.filter(product => [product.title, product.handle]
    .some(value => productWords(value).join(' ') === words.join(' ')));
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const matches = products.filter(product => {
    const keywords = new Set(productWords(`${product.title} ${product.handle}`));
    return words.every(word => keywords.has(word));
  });
  return matches.length === 1 ? matches[0] : null;
}

function officialImageUrl(src, width = 1080) {
  if (typeof src !== 'string' || !URL.canParse(src, CATALOG_ORIGIN)) return null;
  const url = new URL(src, CATALOG_ORIGIN);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const official = (url.origin === CATALOG_ORIGIN && url.pathname.startsWith('/cdn/shop/files/'))
    || (url.hostname === 'cdn.shopify.com' && url.pathname.startsWith(SHOPIFY_FILES));
  if (!official) return null;
  url.searchParams.set('width', String(width));
  return url;
}

function textureUrl(media) {
  if (media.media_type && media.media_type !== 'image') return null;
  if (!/\b(?:texture(?: and formula)? close[ -]?up|formula close[ -]?up|texture swatch)\b/i.test(media.alt || '')) return null;
  return officialImageUrl(media.src);
}

function plainText(html) {
  const entities = { amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', rsquo: '’' };
  return String(html || '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|amp|nbsp|quot|apos|lt|gt|rsquo);/gi, (entity, name) => {
      const code = Number(name.slice(1));
      return name.startsWith('#') && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entities[name.toLowerCase()] || entity;
    }).replace(/\s+/g, ' ').trim();
}

function readSections(html) {
  const page = html.replace(/<(?:script|style|template)\b[^>]*>[\s\S]*?<\/(?:script|style|template)>/gi, '');
  const headings = [...page.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
  function section(pattern) {
    const index = headings.findIndex(heading => pattern.test(plainText(heading[2])));
    if (index < 0) return '';
    const start = headings[index];
    const end = headings.slice(index + 1).find(heading => Number(heading[1]) <= Number(start[1]));
    return page.slice(start.index + start[0].length, end?.index).slice(0, 45000);
  }
  return { application: section(/^(?:how to use\b|directions for use\b)/i), comparison: section(/^before\s*(?:&|and|\/|-|vs\.?)\s*after\b/i) };
}

function pageImages(html) {
  const sources = new Map();
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const attrs = Object.fromEntries([...tag.matchAll(/\s(src|data-src|srcset|alt)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
      .map(([, key, double, single]) => [key.toLowerCase(), (double ?? single).replaceAll('&amp;', '&')]));
    const url = [attrs['data-src'], attrs.src, attrs.srcset?.trim().split(/\s+/)[0]].map(src => officialImageUrl(src)).find(Boolean);
    if (url && !sources.has(url.pathname)) sources.set(url.pathname, { url: url.href, label: plainText(attrs.alt) });
  }
  return [...sources.values()];
}

function productMedia(product, html, verified) {
  const images = product.images || [];
  const gallery = pattern => {
    const media = images.find(image => pattern.test(image.alt || '') && officialImageUrl(image.src));
    return media ? { url: officialImageUrl(media.src).href, label: plainText(media.alt) } : null;
  };
  const sections = readSections(html);
  const application = pageImages(sections.application).slice(0, 3);
  const usageGuide = gallery(/\b(?:how to use|application steps|directions for use)\b/i);
  if (usageGuide && !application.some(image => image.url === usageGuide.url)) application.push(usageGuide);
  const comparison = pageImages(sections.comparison);
  const before = comparison.find(image => /(?:^|[\/_-])before(?:[_.-]|$)/i.test(new URL(image.url).pathname))
    || comparison.find(image => /^before\b/i.test(image.label));
  const after = comparison.find(image => /(?:^|[\/_-])after(?:[_.-]|$)/i.test(new URL(image.url).pathname))
    || comparison.find(image => /^after\b/i.test(image.label) && image !== before);
  const combined = gallery(/\bbefore\s*(?:&|and|\/|-|vs\.?)\s*after\b/i);
  return {
    packshot: officialImageUrl(product.image?.src || images[0]?.src)?.href || verified?.media.packshot,
    texture: images.map(textureUrl).find(Boolean)?.href || verified?.media.texture,
    application: verified?.media.application || application,
    comparison: before && after ? [{ ...before, label: 'Official Before' }, { ...after, label: 'Official After' }]
      : verified?.media.comparison || (combined ? [{ ...combined, label: 'Official Before & After' }] : []),
    ingredients: gallery(/\b(?:ingredient breakdown|key ingredients and skin benefits|product details and key ingredients)\b/i),
    use: verified?.use || plainText(sections.application).slice(0, 1000)
  };
}

async function fetchImage(response) {
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!imageTypes.has(type) || !response.body || Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let size = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_IMAGE_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return size ? `data:${type};base64,${Buffer.concat(chunks, size).toString('base64')}` : null;
}

async function findCatalogTexture(productName) {
  try {
    const match = matchProduct(await loadCollection('singles'), productName);
    if (!match) return null;
    const productUrl = `${CATALOG_ORIGIN}/products/${match.handle}`;
    return await downloadTexture(await readProduct(productUrl), productUrl);
  } catch {
    return null;
  }
}

async function readProduct(productUrl) {
  const response = await fetch(`${productUrl}.json`, catalogRequest());
  if (!response.ok) return null;
  return (await response.json()).product ?? null;
}

async function downloadImage(url) {
  if (!url) return null;
  const cdn = new URL(url);
  if (cdn.origin === CATALOG_ORIGIN) {
    cdn.hostname = 'cdn.shopify.com';
    cdn.pathname = cdn.pathname.replace('/cdn/shop/files/', SHOPIFY_FILES);
  }
  const key = 'image-' + createHash('sha256').update(cdn.href).digest('hex');
  if (cdn.searchParams.has('v')) {
    const cached = await readRecord(key);
    if (cached) return cached;
  }
  for (const source of new Set([cdn.href, url.href])) {
    try {
      const response = await fetch(source, catalogRequest());
      const image = response.ok ? await fetchImage(response) : null;
      if (image) {
        if (cdn.searchParams.has('v')) await storeRecord(key, image);
        return image;
      }
    } catch { /* Try the same official image on the storefront. */ }
  }
  return null;
}

async function downloadTexture(product, productUrl) {
  const url = (product?.images || []).map(textureUrl).find(Boolean);
  const image = await downloadImage(url);
  return image ? { image, productUrl } : null;
}

function asPrice(value) {
  return typeof value === 'string' && /^\d{1,6}(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

function catalogSummary(product) {
  const variants = product.variants || [];
  const variant = variants.find(item => item.available && asPrice(item.price)) || variants.find(item => asPrice(item.price));
  const original = asPrice(variant?.compare_at_price);
  const offerPrice = asPrice(variant?.price);
  return { handle: product.handle, title: product.title, originalPrice: original > offerPrice ? original : null, offerPrice };
}

function productList() {
  return loadCollection('all-products').catch(error => {
    if (!Object.keys(verifiedProducts).length) throw error;
    return [];
  });
}

async function listCatalogProducts() {
  const products = new Map(Object.entries(verifiedProducts).map(([handle, product]) => [handle, { handle, ...product }]));
  for (const product of await productList()) products.set(product.handle, catalogSummary(product));
  return [...products.values()].map(({ handle, title, originalPrice, offerPrice }) => ({ handle, title, originalPrice, offerPrice }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

async function fetchProductPage(productUrl) {
  const response = await fetch(productUrl, catalogRequest());
  if (!response.ok) return '';
  return response.text();
}

async function catalogRecord(handle, match) {
  if (!productHandle.test(handle) || handle.length > 180) return null;
  const previous = await readRecord('product-' + handle);
  if (previous?.expires > Date.now()) return previous;
  const verified = Object.hasOwn(verifiedProducts, handle) ? verifiedProducts[handle] : null;
  match ??= (await productList()).find(product => product.handle === handle);
  if (!match && !verified) return previous;
  const productUrl = CATALOG_ORIGIN + '/products/' + handle;
  const [details, html] = await Promise.all([
    readProduct(productUrl).catch(() => null), fetchProductPage(productUrl).catch(() => '')
  ]);
  if (!html && !details && previous) return previous;
  const source = details || match || {};
  const media = productMedia(source, html, verified);
  if (previous) {
    media.packshot ||= previous.media.packshot;
    media.texture ||= previous.media.texture;
    media.ingredients ||= previous.media.ingredients;
    if (!html && previous.media.application.length) media.application = previous.media.application;
    if (!html && previous.media.comparison.length) media.comparison = previous.media.comparison;
    media.use ||= previous.media.use;
  }
  const record = {
    ...(match ? catalogSummary(match) : { handle, title: verified.title, originalPrice: verified.originalPrice, offerPrice: verified.offerPrice }),
    productUrl, type: source.product_type || verified?.type || '',
    description: plainText(source.body_html || verified?.description).slice(0, 1800),
    verifiedTexture: verified?.texture || '',
    verifiedComparison: verified?.comparison || '',
    media,
    expires: Date.now() + (html && details ? PRODUCT_TTL : CATALOG_TTL)
  };
  if (previous?.analysis && JSON.stringify({ ...previous, expires: null, analysis: null }) === JSON.stringify({ ...record, expires: null, analysis: null })) {
    record.analysis = previous.analysis;
  }
  await storeRecord('product-' + handle, record);
  return record;
}

async function loadReference(reference) {
  const url = officialImageUrl(reference?.url);
  const image = await downloadImage(url);
  return image ? { ...reference, image } : null;
}

async function loadCatalogProduct(handle) {
  const record = await catalogRecord(handle);
  if (!record) return null;
  const { media, ...product } = record;
  const [packshot, texture, ingredients, application, comparison] = await Promise.all([
    downloadImage(officialImageUrl(media.packshot)),
    loadReference({ url: media.texture, label: 'Official texture close-up' }),
    loadReference(media.ingredients),
    Promise.all(media.application.map(loadReference)),
    Promise.all(media.comparison.map(loadReference))
  ]);
  return {
    ...product, media, packshot, texture: texture && { ...texture, productUrl: product.productUrl },
    application: application.filter(Boolean), comparison: comparison.every(Boolean) ? comparison : [],
    evidence: [ingredients, ...application].filter(Boolean)
  };
}

async function saveCatalogAnalysis(product, analysis) {
  const record = await readRecord('product-' + product.handle);
  if (record) await storeRecord('product-' + product.handle, { ...record, analysis });
}

async function syncCatalog() {
  const products = await loadCollection('all-products');
  for (let start = 0; start < products.length; start += 3) {
    await Promise.all(products.slice(start, start + 3).map(product => catalogRecord(product.handle, product)));
  }
  return products.length;
}

module.exports = { findCatalogTexture, listCatalogProducts, loadCatalogProduct, saveCatalogAnalysis };

if (require.main === module) {
  syncCatalog().then(count => console.log('Saved source profiles for ' + count + ' Joyun products.'))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
