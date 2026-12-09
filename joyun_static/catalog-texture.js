const CATALOG_ORIGIN = 'https://joyun.in';
const SHOPIFY_FILES = '/s/files/1/0793/7835/0337/files/';
const MAX_IMAGE_BYTES = 2500000;
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

function productWords(name) {
  return (name.toLowerCase().match(/[a-z0-9]+/g) || []).filter(word => word !== 'joyun');
}

function matchProduct(products, name) {
  const words = productWords(name);
  if (words.length === 0) return null;
  const candidates = products.filter(product => typeof product.title === 'string'
    && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.handle || ''));
  const exact = candidates.filter(product => [product.title, product.handle]
    .some(value => productWords(value).join(' ') === words.join(' ')));
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const matches = candidates.filter(product => {
    const keywords = new Set(productWords(`${product.title} ${product.handle}`));
    return words.every(word => keywords.has(word));
  });
  return matches.length === 1 ? matches[0] : null;
}

function textureUrl(media) {
  if (media.media_type !== 'image' || typeof media.src !== 'string'
    || !/\btexture and formula close[ -]?up\b/i.test(media.alt || '')) return null;
  if (!URL.canParse(media.src, CATALOG_ORIGIN)) return null;
  const url = new URL(media.src, CATALOG_ORIGIN);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const official = (url.origin === CATALOG_ORIGIN && url.pathname.startsWith('/cdn/shop/files/'))
    || (url.hostname === 'cdn.shopify.com' && url.pathname.startsWith(SHOPIFY_FILES));
  if (!official) return null;
  url.searchParams.set('width', '1080');
  return url;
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
  const request = { signal: AbortSignal.timeout(8000), redirect: 'error' };
  try {
    const catalog = await fetch(`${CATALOG_ORIGIN}/collections/singles/products.json?limit=50`, request);
    if (!catalog.ok) return null;
    const { products } = await catalog.json();
    const match = matchProduct(products, productName);
    if (!match) return null;
    const productUrl = `${CATALOG_ORIGIN}/products/${match.handle}`;
    const product = await fetch(`${productUrl}.js`, request);
    if (!product.ok) return null;
    const { media } = await product.json();
    const url = (media || []).map(textureUrl).find(Boolean);
    if (!url) return null;
    const response = await fetch(url, request);
    const image = response.ok ? await fetchImage(response) : null;
    return image ? { image, productUrl } : null;
  } catch {
    return null;
  }
}

module.exports = { findCatalogTexture };
