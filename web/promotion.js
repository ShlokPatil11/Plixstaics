// Remove the end card's background while keeping the original foreground RGB.
function isolatePromotionLettering({ data, width, height }) {
  const border = [];
  for (let x = 0; x < width; x += 2) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y += 2) border.push(y * width, y * width + width - 1);

  function hue(r, g, b, hi, delta) {
    if (hi === r) return ((g - b) / delta + 6) % 6;
    if (hi === g) return (b - r) / delta + 2;
    return (r - g) / delta + 4;
  }
  const colors = new Map();
  const hueBins = new Uint16Array(24);
  for (const pixel of border) {
    const i = pixel * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = colors.get(key) || { count: 0, r: 0, g: 0, b: 0 };
    bin.count++; bin.r += r; bin.g += g; bin.b += b;
    colors.set(key, bin);
    const hi = Math.max(r, g, b);
    const delta = hi - Math.min(r, g, b);
    if (delta >= 38 && delta / hi >= 0.45) hueBins[Math.floor(hue(r, g, b, hi, delta) * 4)]++;
  }
  const palette = [...colors.values()].sort((a, b) => b.count - a.count)
    .filter(bin => bin.count >= border.length * 0.035).slice(0, 8);
  const largestHue = hueBins.reduce((best, count, index) => count > hueBins[best] ? index : best, 0);
  const dominantHue = [hueBins[(largestHue + 23) % 24], hueBins[largestHue], hueBins[(largestHue + 1) % 24]]
    .reduce((sum, count) => sum + count, 0) >= border.length * 0.55;
  if (!dominantHue && palette.reduce((sum, bin) => sum + bin.count, 0) < border.length * 0.55) return null;
  const background = palette.map(bin => [bin.r / bin.count, bin.g / bin.count, bin.b / bin.count]);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    let alpha = 1;
    for (const [red, green, blue] of background) {
      const distance = Math.hypot(r - red, g - green, b - blue);
      alpha = Math.min(alpha, Math.max(0, (distance - 20) / 29));
    }
    if (dominantHue) {
      const hi = Math.max(r, g, b);
      const delta = hi - Math.min(r, g, b);
      if (delta >= 38 && delta / hi >= 0.45) {
        const offset = Math.abs(hue(r, g, b, hi, delta) - (largestHue + 0.5) / 4);
        alpha = Math.min(alpha, Math.max(0, (Math.min(offset, 6 - offset) - 0.36) / 0.12));
      }
    }
    data[i + 3] *= alpha;
  }

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(visited.length);
  const minArea = Math.max(8, Math.round(width * height * 0.0001));
  let left = width, top = height, right = 0, bottom = 0, kept = 0;
  for (let start = 0; start < visited.length; start++) {
    if (visited[start] || data[start * 4 + 3] < 20) continue;
    let size = 1, componentLeft = width, componentTop = height, componentRight = 0, componentBottom = 0;
    queue[0] = start; visited[start] = 1;
    for (let head = 0; head < size; head++) {
      const pixel = queue[head], x = pixel % width, y = Math.floor(pixel / width);
      componentLeft = Math.min(componentLeft, x); componentTop = Math.min(componentTop, y);
      componentRight = Math.max(componentRight, x + 1); componentBottom = Math.max(componentBottom, y + 1);
      for (const neighbor of [x ? pixel - 1 : -1, x + 1 < width ? pixel + 1 : -1, pixel - width, pixel + width]) {
        if (neighbor >= 0 && neighbor < visited.length && !visited[neighbor] && data[neighbor * 4 + 3] >= 20) {
          queue[size++] = neighbor; visited[neighbor] = 1;
        }
      }
    }
    const touchesCrop = componentLeft === 0 || componentTop === 0 || componentRight === width || componentBottom === height;
    if (touchesCrop || size < minArea) {
      for (let i = 0; i < size; i++) data[queue[i] * 4 + 3] = 0;
      continue;
    }
    left = Math.min(left, componentLeft); top = Math.min(top, componentTop);
    right = Math.max(right, componentRight); bottom = Math.max(bottom, componentBottom);
    kept += size;
  }
  if (kept < width * height * 0.015 || kept > width * height * 0.78) return null;
  // A distant speck or a second block of end-card content is not part of a tight text crop.
  let emptyRows = 0;
  for (let y = top; y < bottom; y++) {
    let ink = 0;
    for (let x = left; x < right; x++) {
      if (data[(y * width + x) * 4 + 3] >= 100) ink++;
    }
    emptyRows = ink >= (right - left) * 0.05 ? 0 : emptyRows + 1;
    if (emptyRows > (bottom - top) * 0.23) return null;
  }
  for (let pixel = 0; pixel < visited.length; pixel++) {
    if (!visited[pixel]) data[pixel * 4 + 3] = 0;
  }
  if (dominantHue && largestHue >= 13 && largestHue <= 18) {
    // A neon outline can enclose a dark-blue letter fill that matches the keyed backdrop.
    restoreNeonLetterFills(data, width, { left, top, right, bottom }, visited, queue);
  }
  return { left, top, width: right - left, height: bottom - top };
}

function restoreNeonLetterFills(data, width, bounds, visited, queue) {
  visited.fill(0);
  for (let y = bounds.top; y < bounds.bottom; y++) {
    for (let x = bounds.left; x < bounds.right; x++) {
      const start = y * width + x;
      if (visited[start] || data[start * 4 + 3] >= 50) continue;
      let size = 1, edge = 0, neonEdge = 0, open = false;
      queue[0] = start; visited[start] = 1;
      for (let head = 0; head < size; head++) {
        const pixel = queue[head], col = pixel % width, row = Math.floor(pixel / width);
        if (col === bounds.left || row === bounds.top || col + 1 === bounds.right || row + 1 === bounds.bottom) open = true;
        for (const neighbor of [col > bounds.left ? pixel - 1 : -1, col + 1 < bounds.right ? pixel + 1 : -1, row > bounds.top ? pixel - width : -1, row + 1 < bounds.bottom ? pixel + width : -1]) {
          if (neighbor < 0) continue;
          const i = neighbor * 4;
          if (data[i + 3] >= 50) {
            edge++;
            const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
            if (g > 105 && g > b * 1.38 && g > r * 0.65) neonEdge++;
          } else if (!visited[neighbor]) {
            visited[neighbor] = 1; queue[size++] = neighbor;
          }
        }
      }
      if (!open && size >= 10 && neonEdge >= Math.max(8, edge * 0.08)) {
        for (let i = 0; i < size; i++) data[queue[i] * 4 + 3] = 255;
      }
    }
  }
}

// Snap approximate erase boxes to the actual lettering bands in the alpha mask.
function promotionEraseBounds({ data, width, height }, erase) {
  const ink = new Uint32Array(height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] >= 24) ink[y]++;
    }
  }
  const minInk = Math.max(2, Math.round(width * 0.005));
  const maxGap = Math.max(1, Math.round(height * 0.005));
  const bands = [];
  for (let y = 0; y < height; y++) {
    if (ink[y] < minInk) continue;
    const last = bands.at(-1);
    if (last && y - last.bottom <= maxGap) last.bottom = y + 1;
    else bands.push({ top: y, bottom: y + 1 });
  }
  const pad = Math.max(1, Math.round(height * 0.008));
  return erase.flatMap(box => {
    const left = Math.floor(box.x * width);
    const right = Math.min(width, Math.ceil((box.x + box.width) * width));
    const top = Math.floor(box.y * height);
    const bottom = Math.min(height, Math.ceil((box.y + box.height) * height));
    return bands.flatMap((band, index) => {
      const overlapTop = Math.max(top, band.top);
      const overlapBottom = Math.min(bottom, band.bottom);
      if (overlapTop >= overlapBottom) return [];
      let covered = 0, total = 0;
      for (let y = overlapTop; y < overlapBottom; y++) {
        total += ink[y];
        for (let x = left; x < right; x++) {
          if (data[(y * width + x) * 4 + 3] >= 24) covered++;
        }
      }
      if (!covered) return [];
      const gapAbove = band.top - (bands[index - 1]?.bottom ?? band.top);
      const wholeBand = (left === 0 && right === width) || (gapAbove >= pad * 2 && covered >= total * 0.62);
      const x = wholeBand ? 0 : Math.max(0, left - pad);
      const end = wholeBand ? width : Math.min(width, right + pad);
      const y = Math.max(bands[index - 1]?.bottom ?? 0, band.top - pad);
      const endY = Math.min(bands[index + 1]?.top ?? height, band.bottom + pad);
      return [{ x, y, width: end - x, height: endY - y }];
    });
  });
}
