const CATALOG_ORIGIN = 'https://joyun.in';
const SHOPIFY_FILES = '/s/files/1/0793/7835/0337/files/';
const MAX_IMAGE_BYTES = 2500000;
const CATALOG_TTL = 5 * 60 * 1000;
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
  try { return await products; }
  catch (error) { catalogCache.delete(collection); throw error; }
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
  try {
    const response = await fetch(url, catalogRequest());
    return response.ok ? await fetchImage(response) : null;
  } catch { return null; }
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

async function listCatalogProducts() {
  return (await loadCollection('all-products')).map(catalogSummary).sort((a, b) => a.title.localeCompare(b.title));
}

async function loadCatalogProduct(handle, { includeEvidence = false } = {}) {
  const match = (await loadCollection('all-products')).find(product => product.handle === handle);
  if (!match) return null;
  const productUrl = `${CATALOG_ORIGIN}/products/${handle}`;
  const details = await readProduct(productUrl).catch(() => null);
  const mainImage = officialImageUrl(details?.image?.src) || officialImageUrl(match.images?.[0]?.src);
  const [packshot, texture, evidence] = await Promise.all([
    downloadImage(mainImage), downloadTexture(details || match, productUrl),
    includeEvidence ? downloadProductEvidence(details?.images || []) : []
  ]);
  const description = String(details?.body_html || match.body_html || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:amp|nbsp|quot|lt|gt|#39);/gi, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 1800);
  return { ...catalogSummary(match), packshot, texture, description, productUrl, type: match.product_type || '', evidence };
}

async function downloadProductEvidence(images) {
  const labels = [
    ['Ingredients', /\b(?:ingredient breakdown|key ingredients and skin benefits|product details and key ingredients)\b/i],
    ['How to use', /\b(?:how to use|application steps|directions for use)\b/i]
  ];
  const evidence = await Promise.all(labels.map(async ([label, pattern]) => {
    const media = images.find(image => pattern.test(image.alt || '') && officialImageUrl(image.src, 768));
    const image = await downloadImage(officialImageUrl(media?.src, 768));
    return image ? { label, image } : null;
  }));
  return evidence.filter(Boolean);
}

module.exports = { findCatalogTexture, listCatalogProducts, loadCatalogProduct };
