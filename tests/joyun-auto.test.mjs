import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('a completed Auto Generate poster offers GIF animation and opens its quote flow on demand', async () => {
  const source = await readFile(new URL('../joyun_static/public/auto-generator.js', import.meta.url), 'utf8');
  class Element {
    classList = { add() {}, remove() {}, toggle() {}, contains: () => true };
    children = [];
    listeners = {};
    dataset = {};
    value = '';
    append(...children) { this.children.push(...children); }
    replaceChildren() { this.children = []; }
    add() {}
    addEventListener(event, handler) { this.listeners[event] = handler; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    reportValidity() { return true; }
    setAttribute() {}
    remove() {}
    focus() { this.focused = true; }
  }
  const elements = new Map();
  function $(selector) {
    if (!elements.has(selector)) elements.set(selector, new Element());
    return elements.get(selector);
  }
  const window = {};
  const poster = 'data:image/png;base64,poster';
  runInNewContext(source, {
    $, window, AbortSignal,
    document: { createElement: () => new Element() },
    Option: class {},
    fetch: async () => Response.json({ products: [{ title: 'Serum', handle: 'serum' }] }),
    state: { configured: true, working: 0 },
    selectedPosterRatios: () => ['1:1'],
    makePosterJobs: () => [{ variant: { id: 'product', name: 'Product' }, ratio: '1:1' }],
    setPosterPreviewRatio() {},
    postJson: async path => {
      if (path === 'api/auto-brief') return { briefId: 'brief', product: 'Serum', copy: { headline: 'New' } };
      assert.equal(path, 'api/auto-generate');
      return { image: 'artwork' };
    },
    composeStaticPoster: async () => poster,
  });

  await $('#modeAutoTab').listeners.click();
  $('#autoProduct').value = 'serum';
  await $('#autoForm').listeners.submit({ preventDefault() {}, submitter: $('#autoGenerate') });
  const [card] = $('#autoResults').children;
  const [, footer] = card.children;
  const animate = footer.children.find(element => element.textContent === 'Animate to GIF');
  assert.ok(animate);
  animate.listeners.click();
  assert.match(footer.children.find(element => /unavailable/.test(element.textContent)).textContent, /LemonPeel/);

  window.PosterMotion = (image, name, options) => {
    assert.equal(image, poster);
    assert.equal(name, 'joyun-serum-product-1x1');
    assert.equal(options.format, 'gif');
    return new Element();
  };
  animate.listeners.click();
  assert.equal(card.children.at(-1).focused, true);
});
