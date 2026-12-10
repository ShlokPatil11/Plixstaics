// Shared poster typography (Joyun brandbook fonts: Bricolage Grotesque headline, Montserrat everything else).
// Used by the Static generator and by the video flow's product-only poster, so both look the same.
// Needs the helpers from app.js (getHeadlineParts, sampleTone) at call time.
const POSTER_INK = '#4E2769';
const POSTER_BRICOLAGE = '"Bricolage Grotesque", Arial, sans-serif';
const POSTER_MONTSERRAT = 'Montserrat, Arial, sans-serif';

function posterTracking(ctx, value) { if ('letterSpacing' in ctx) ctx.letterSpacing = value; }

function posterPill(ctx, x, y, w, h, fill) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fillStyle = fill; ctx.fill();
}

function posterFit(ctx, text, start, min, width, weight, family) {
  let size = start;
  while (size > min) { ctx.font = `${weight} ${size}px ${family}`; if (ctx.measureText(text).width <= width) break; size -= 2; }
  ctx.font = `${weight} ${size}px ${family}`;
  return size;
}

// "Dryness Out. Hydration Locked In." -> small lead line + large second line; otherwise setup phrase + hook.
function posterHeadlineParts(headline, emphasis = '') {
  const sentences = String(headline || '').split(/(?<=[.!?])\s+|\n+/).map(part => part.trim()).filter(Boolean);
  if (sentences.length >= 2) return { lead: sentences[0], focus: sentences.slice(1).join(' ') };
  return getHeadlineParts({ headline, emphasis });
}

// Draws brand line, headline, support line, optional Before/After panel and the price + button bar.
// copy: { headline, emphasis?, support?, before?, after?, originalPrice?, offerPrice?, cta? }
function drawPosterText(ctx, copy, brand, { variant, product, capture, captionStartsAt, toneContext = ctx, skinComparison = false, comparisonGradient = false, compact = false } = {}) {
  const colors = window.JOYUN_BRAND_SYSTEM.colors;
  const height = ctx.canvas.height;
  const model = variant === 'model';
  const comparison = variant === 'before-after';
  const application = variant === 'application';
  ctx.textBaseline = 'top'; ctx.textAlign = 'center';
  const top = model
    ? { main: colors.core.white, accent: colors.core.superglow }
    : comparisonGradient
    ? { main: POSTER_INK, accent: '#8F40FF' }
    : sampleTone(toneContext, 0, 330) > 0.55
      ? { main: POSTER_INK, accent: '#D072F7' }
      : { main: '#FFFFFF', accent: '#FDF179' };
  function drawHeading(text, y, color, width, size) {
    if (model || compact) {
      // Keep the contrast edge with the text when adaptive layout moves it over different artwork.
      ctx.save();
      ctx.strokeStyle = POSTER_INK;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(4, Math.round(size * 0.09));
      ctx.strokeText(text, 540, y, width);
      ctx.restore();
    }
    ctx.fillStyle = color;
    ctx.fillText(text, 540, y, width);
  }
  let y = 26;

  // brand line, K/J-ad style
  if (brand) {
    ctx.font = `600 20px ${POSTER_MONTSERRAT}`; posterTracking(ctx, '10px');
    ctx.fillStyle = top.main; ctx.fillText(brand.toUpperCase(), 540 + 5, y); posterTracking(ctx, '0px');
    y += 44;
  } else y += 14;

  if (!compact && product && (application || comparison)) {
    const size = posterFit(ctx, product, 30, 20, 900, 700, POSTER_MONTSERRAT);
    ctx.fillStyle = top.main; ctx.fillText(product, 540, y, 900); y += size + 14;
  }

  captionStartsAt?.(Math.floor(y));
  if (copy?.headline) {
    if (compact) {
      const headline = copy.headline.replace(/\s+/g, ' ').trim();
      const size = posterFit(ctx, headline, 62, 30, 940, 800, POSTER_BRICOLAGE);
      drawHeading(headline, y, colors.core.white, 940, size);
    } else {
      const parts = posterHeadlineParts(copy.headline, copy.emphasis || '');
      if (parts.lead) {
        const size = posterFit(ctx, parts.lead, 52, 26, 900, 700, POSTER_BRICOLAGE);
        drawHeading(parts.lead, y, top.main, model ? 900 : undefined, size); y += size * 1.08;
      }
      if (parts.focus) {
        const size = posterFit(ctx, parts.focus, 112, 40, 940, 800, POSTER_BRICOLAGE);
        drawHeading(parts.focus, y, top.accent, model ? 940 : undefined, size); y += size * 1.0;
      }
    }
  }
  const support = ((application || comparison) && copy?.productDetail) || copy?.support;
  if (!compact && support) {
    const size = posterFit(ctx, support, 25, 16, 880, 500, POSTER_MONTSERRAT);
    drawHeading(support, y + 10, top.main, 880, size); y += size + 22;
  }

  // before / after panel (solid white so it reads on any image)
  const rows = [
    ['BEFORE', copy?.before, variant ? colors.secondary.mauveMist : '#8E7C9B'],
    ['AFTER', copy?.after, colors.core.periwinkle]
  ].filter(([, text]) => text);
  if (rows.length && !application && !comparison) {
    const rowH = 54, padY = 14, w = 900, x = 90, h = rows.length * rowH + padY * 2;
    y += 6;
    ctx.save(); ctx.shadowColor = 'rgba(78,39,105,.18)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 30); ctx.fillStyle = 'rgba(255,255,255,.86)'; ctx.fill(); ctx.restore();
    rows.forEach(([label, text, color], index) => {
      const ry = y + padY + index * rowH;
      posterPill(ctx, x + 22, ry + 7, 118, 40, color);
      ctx.font = `700 16px ${POSTER_MONTSERRAT}`; posterTracking(ctx, '3px'); ctx.fillStyle = variant ? POSTER_INK : '#fff'; ctx.textAlign = 'center';
      ctx.fillText(label, x + 22 + 59 + 1.5, ry + 19); posterTracking(ctx, '0px');
      ctx.textAlign = 'left'; posterFit(ctx, text, 28, 16, w - 22 - 118 - 26 - 22, 600, POSTER_MONTSERRAT);
      ctx.fillStyle = POSTER_INK; ctx.fillText(text, x + 22 + 118 + 26, ry + 12);
    });
    ctx.textAlign = 'center';
  }

  capture?.('headline');

  if (comparison) {
    const labelY = Math.round(height * (compact ? 0.75 : 0.36));
    const labelWidth = compact ? 120 : 310;
    ctx.textAlign = 'center'; ctx.fillStyle = POSTER_INK;
    ctx.font = `700 22px ${POSTER_MONTSERRAT}`;
    posterPill(ctx, 270 - labelWidth / 2, labelY, labelWidth, 44, colors.secondary.mauveMist);
    ctx.fillStyle = POSTER_INK; ctx.fillText(skinComparison ? 'Before' : 'Before application', 270, labelY + 9);
    capture?.('before');
    posterPill(ctx, 810 - labelWidth / 2, labelY, labelWidth, 44, colors.core.superglow);
    ctx.fillStyle = POSTER_INK; ctx.fillText(skinComparison ? 'After' : 'After application', 810, labelY + 9);
    capture?.('after');
    const noteY = compact ? height - 170 : Math.round(height * 0.81);
    const noteWidth = compact ? 278 : 420;
    posterPill(ctx, 540 - noteWidth / 2, noteY, noteWidth, 38, colors.core.white);
    ctx.fillStyle = POSTER_INK; ctx.font = `600 20px ${POSTER_MONTSERRAT}`;
    ctx.fillText(skinComparison ? 'AI-generated illustration' : 'AI illustration of cosmetic finish', 540, noteY + 7);
    capture?.('disclosure');
  }

  // price + button along the bottom
  const barH = 80, barY = height - 40 - barH;
  const hasPrice = Boolean(copy?.offerPrice), hasCta = Boolean(copy?.cta);
  let priceW = 0;
  if (hasPrice) {
    ctx.font = `800 46px ${POSTER_BRICOLAGE}`; const offerW = ctx.measureText(copy.offerPrice).width;
    let origW = 0;
    if (copy.originalPrice) { ctx.font = `600 26px ${POSTER_MONTSERRAT}`; origW = ctx.measureText(copy.originalPrice).width + 16; }
    priceW = 34 + origW + offerW + 34;
  }
  let ctaW = 0;
  if (hasCta) { ctx.font = `700 28px ${POSTER_MONTSERRAT}`; ctaW = ctx.measureText(copy.cta).width + 76; }
  const gap = 24, both = hasPrice && hasCta;
  if (variant) {
    // Allow long user-supplied prices and CTAs to fit without overlapping.
    priceW = Math.min(priceW, both ? 580 : 972);
    ctaW = Math.min(ctaW, both ? 368 : 972);
  }
  let x = both ? 54 : (1080 - (hasPrice ? priceW : ctaW)) / 2;
  if (hasPrice) {
    ctx.save(); ctx.shadowColor = 'rgba(78,39,105,.2)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6; posterPill(ctx, x, barY, priceW, barH, variant ? colors.core.superglow : '#FFFFFF'); ctx.restore();
    let cx = x + 34; ctx.textAlign = 'left';
    if (copy.originalPrice) {
      ctx.font = `600 26px ${POSTER_MONTSERRAT}`;
      ctx.fillStyle = variant ? POSTER_INK : '#8E7C9B';
      const measured = ctx.measureText(copy.originalPrice).width;
      const w = variant ? Math.min(measured, (priceW - 84) * 0.45) : measured;
      ctx.fillText(copy.originalPrice, cx, barY + barH / 2 - 14, w); ctx.fillRect(cx - 2, barY + barH / 2 - 1, w + 4, 2.5);
      cx += w + 16;
    }
    ctx.font = `800 46px ${POSTER_BRICOLAGE}`; ctx.fillStyle = POSTER_INK; ctx.fillText(copy.offerPrice, cx, barY + barH / 2 - 26, variant ? x + priceW - 34 - cx : 1080);
  }
  if (hasCta) {
    x = both ? 1080 - 54 - ctaW : (1080 - ctaW) / 2;
    ctx.save(); ctx.shadowColor = 'rgba(78,39,105,.28)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6; posterPill(ctx, x, barY, ctaW, barH, POSTER_INK); ctx.restore();
    ctx.beginPath(); ctx.roundRect(x + 1.5, barY + 1.5, ctaW - 3, barH - 3, (barH - 3) / 2); ctx.strokeStyle = 'rgba(255,255,255,.88)'; ctx.lineWidth = 3; ctx.stroke(); // stays visible on dark images
    ctx.font = `700 28px ${POSTER_MONTSERRAT}`; ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.fillText(copy.cta, x + ctaW / 2, barY + barH / 2 - 16, variant ? ctaW - 76 : 1080);
  }
  capture?.('offer');
}
