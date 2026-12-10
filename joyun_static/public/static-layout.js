const DEFAULT_STATIC_CTA = 'Shop Now';
const STATIC_POSTER_VARIANTS = [
  { id: 'model', name: 'AI model · wide angle' },
  { id: 'product', name: 'Product only · top view' },
  { id: 'application', name: 'Application · texture close-up' },
  { id: 'before-after', name: 'Before & after · skin appearance' }
];

async function composeStaticPoster(raw, { ratio, variant, copy, product, protectedAreas, skinComparison }) {
  const posterCopy = { ...copy, cta: copy.cta || DEFAULT_STATIC_CTA };
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = ratio === '9:16' ? 1920 : 1080;
  const ctx = canvas.getContext('2d');
  await ensureBrandFonts();
  const image = await loadImage(raw);
  if (protectedAreas === undefined && !skinComparison) {
    drawCover(ctx, image, canvas.width, canvas.height);
    drawPosterText(ctx, posterCopy, '', { variant, product });
  } else {
    drawAdaptivePoster(ctx, image, posterCopy, variant, product, protectedAreas, skinComparison);
  }
  return canvas.toDataURL('image/png');
}

// Keep the existing canvas typography and move its individual blocks around the artwork.
function drawAdaptivePoster(ctx, image, copy, variant, product, protectedAreas, skinComparison = false) {
  const { width, height } = ctx.canvas;
  const overlay = document.createElement('canvas');
  overlay.width = width; overlay.height = height;
  const layerContext = overlay.getContext('2d', { willReadFrequently: true });
  const layers = [];

  if (skinComparison) drawComparisonArtwork(ctx, image);
  else drawCover(ctx, image, width, height);
  const collectCopy = comparisonGradient => drawPosterText(layerContext, copy, '', {
    variant, product, toneContext: ctx, skinComparison, comparisonGradient,
    capture(name) {
      const pixels = layerContext.getImageData(0, 0, width, height);
      let left = width, top = height, right = 0, bottom = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (!pixels.data[(y * width + x) * 4 + 3]) continue;
          left = Math.min(left, x); right = Math.max(right, x + 1);
          top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
        }
      }
      if (right <= left || bottom <= top) return;
      const bitmap = document.createElement('canvas');
      bitmap.width = right - left; bitmap.height = bottom - top;
      bitmap.getContext('2d').drawImage(overlay, left, top, bitmap.width, bitmap.height, 0, 0, bitmap.width, bitmap.height);
      layers.push({ name, bitmap, x: left, y: top, width: bitmap.width, height: bitmap.height });
      layerContext.clearRect(0, 0, width, height);
    }
  });
  collectCopy(skinComparison);
  if (!layers.length) return;
  if (skinComparison) {
    placeComparisonCopy(ctx, layers);
    return;
  }

  const coverScale = Math.max(width / image.width, height / image.height);
  const coverWidth = image.width * coverScale;
  const coverHeight = image.height * coverScale;
  const obstacles = protectedAreas?.map(area => ({
    x: (width - coverWidth) / 2 + area.x * coverWidth,
    y: (height - coverHeight) / 2 + area.y * coverHeight,
    width: area.width * coverWidth,
    height: area.height * coverHeight
  }));
  const placements = obstacles?.length && placePosterCopy(layers, obstacles, width, height);
  if (placements) {
    placements.forEach(({ bitmap, x, y, width: w, height: h }) => ctx.drawImage(bitmap, x, y, w, h));
    return;
  }

  const comparison = variant === 'before-after';
  if (comparison) {
    layers.length = 0;
    collectCopy(true);
  }
  drawPosterInAvailableSpace(ctx, image, layers, comparison);
}

function placePosterCopy(layers, obstacles, width, height) {
  const overlaps = (a, b) => a.x < b.x + b.width + 24 && a.x + a.width + 24 > b.x
    && a.y < b.y + b.height + 24 && a.y + a.height + 24 > b.y;
  const placements = [];
  for (const layer of layers) {
    const leftEdge = layer.name === 'after' ? width / 2 : 0;
    const rightEdge = layer.name === 'before' ? width / 2 : width;
    let best = null;
    for (const scale of [1, 0.9, 0.8, 0.72]) {
      const w = layer.width * scale, h = layer.height * scale;
      const minX = leftEdge + 16, maxX = rightEdge - 16 - w;
      const minY = 16, maxY = height - 16 - h;
      if (maxX < minX || maxY < minY) continue;
      const originX = Math.max(minX, Math.min(maxX, layer.x + (layer.width - w) / 2));
      const originY = Math.max(minY, Math.min(maxY, layer.y + (layer.height - h) / 2));
      const columns = [originX, minX, maxX];
      const rows = [originY, minY, maxY];
      for (let x = minX + 24; x < maxX; x += 24) columns.push(x);
      for (let y = minY + 16; y < maxY; y += 16) rows.push(y);
      for (const y of rows) {
        for (const x of columns) {
          const distance = Math.abs(y - originY) + Math.abs(x - originX) + (1 - scale) * 440;
          if (best && distance >= best.distance) continue;
          const box = { bitmap: layer.bitmap, x, y, width: w, height: h };
          if (obstacles.some(area => overlaps(box, area)) || placements.some(area => overlaps(box, area))) continue;
          best = { ...box, distance };
        }
      }
    }
    if (!best) return null;
    placements.push(best);
  }
  return placements;
}

function drawPosterInAvailableSpace(ctx, image, layers, comparisonGradient = false) {
  const { width, height } = ctx.canvas;
  if (comparisonGradient) {
    paintComparisonGradient(ctx);
  } else {
    const { secondary } = window.JOYUN_BRAND_SYSTEM.colors;
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    // Match the original headline's light/dark treatment when copy moves off the artwork.
    const dark = sampleTone(ctx, 0, 330) <= 0.55;
    gradient.addColorStop(0, dark ? POSTER_INK : secondary.goldenCream);
    gradient.addColorStop(1, dark ? '#241133' : secondary.mauveMist);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }

  const headline = layers.find(layer => layer.name === 'headline');
  const comparison = layers.filter(layer => layer.name === 'before' || layer.name === 'after');
  const footer = layers.filter(layer => layer.name === 'disclosure' || layer.name === 'offer');
  const paste = (layer, x, y) => ctx.drawImage(layer.bitmap, x, y);
  let top = 16;
  if (headline) {
    paste(headline, (width - headline.width) / 2, top);
    top += headline.height + 12;
  }
  if (comparison.length) {
    for (const layer of comparison) {
      const center = layer.name === 'before' ? width / 4 : width * 3 / 4;
      paste(layer, center - layer.width / 2, top);
    }
    top += Math.max(...comparison.map(layer => layer.height)) + 12;
  }
  const footerHeight = footer.reduce((sum, layer) => sum + layer.height + 12, 0);
  let footerY = height - footerHeight - 8;
  const artworkHeight = footerY - top - 12;
  const scale = Math.min(width / image.width, artworkHeight / image.height);
  const w = image.width * scale, h = image.height * scale;
  ctx.drawImage(image, (width - w) / 2, top + (artworkHeight - h) / 2, w, h);
  for (const layer of footer) {
    paste(layer, layer.name === 'offer' ? layer.x : (width - layer.width) / 2, footerY);
    footerY += layer.height + 12;
  }
}

function paintComparisonGradient(ctx) {
  const { width, height } = ctx.canvas;
  const { secondary } = window.JOYUN_BRAND_SYSTEM.colors;
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, secondary.goldenCream);
  gradient.addColorStop(0.52, secondary.cloudDew);
  gradient.addColorStop(1, secondary.mauveMist);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

function drawComparisonArtwork(ctx, image) {
  const { width, height } = ctx.canvas;
  const { header, footer } = window.JOYUN_BRAND_SYSTEM.comparisonLayout;
  const artworkHeight = height - header - footer;
  paintComparisonGradient(ctx);

  // The generated aspect ratio matches this full-width region. Trim minor
  // differences from alternate image models symmetrically.
  const scale = Math.max(width / image.width, artworkHeight / image.height);
  const sourceWidth = width / scale, sourceHeight = artworkHeight / scale;
  ctx.drawImage(image, (image.width - sourceWidth) / 2, (image.height - sourceHeight) / 2,
    sourceWidth, sourceHeight, 0, header, width, artworkHeight);
}

function placeComparisonCopy(ctx, layers) {
  const { width, height } = ctx.canvas;
  const { header, footer } = window.JOYUN_BRAND_SYSTEM.comparisonLayout;
  const center = width / 2;
  const footerY = height - footer;
  const positions = {
    headline: { x: center, y: 12, height: header - 69, width: width - 56 },
    before: { x: width / 4, y: header - 50, height: 40, width: center - 44 },
    after: { x: width * 3 / 4, y: header - 50, height: 40, width: center - 44 },
    disclosure: { x: center, y: footerY + 9, height: 36, width: width - 64 },
    offer: { x: center, y: footerY + 50, height: footer - 61, width: width - 64 }
  };
  for (const layer of layers) {
    const box = positions[layer.name];
    const scale = Math.min(1, box.width / layer.width, box.height / layer.height);
    const w = layer.width * scale, h = layer.height * scale;
    ctx.drawImage(layer.bitmap, box.x - w / 2, box.y + (box.height - h) / 2, w, h);
  }
}
