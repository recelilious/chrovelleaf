// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONS_REFERENCE_DIR ?? here);
const [directory] = process.argv.slice(2);
assert(directory, 'Usage: node reference/action-system-palette.mjs OUTPUT_DIRECTORY');
const out = resolve(directory);
const require = createRequire(join(deps, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const {PNG} = require('pngjs');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(here, 'package-lock.json'))).packages;
assert.equal(lock[`node_modules/${s2.name}`].integrity, s2.integrity);
const pins = {[s2.name]: s2.commit, 'react-aria': '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc',
  'react-aria-components': '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'};
for (const [name, revision] of Object.entries(pins)) {
  const installed = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(installed.version, lock[`node_modules/${name}`].version);
  assert.equal(installed.gitHead, revision);
}
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);
const {outputFiles} = await build({
  stdin: {contents: await readFile(join(here, 'actions-fixture.jsx'), 'utf8'),
    sourcefile: 'actions-fixture.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(out, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://action-palette.test';
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Action palette</title>
<link rel="stylesheet" href="/fixture.css"><style>
:root{--s2-font-family-sans:Arial;font-family:Arial}body{margin:20px;background:Canvas}
.samples{display:flex;align-items:center;gap:12px;padding:8px}.samples:first-of-type{background:#404040}
#palette-close{display:flex;gap:24px;padding:8px;background:Canvas}
</style><div id="app"></div><script type="module" src="/fixture.js"></script>`;
const viewport = {width: 1000, height: 840};
const dpr = 2;
await mkdir(out, {recursive: true});
const browser = await chromium.launch({args: ['--disable-gpu', '--force-color-profile=srgb']});

async function sample(locator) {
  return locator.evaluate(el => {
    const s = getComputedStyle(el);
    const {x, y, width, height} = el.getBoundingClientRect();
    return {box: [x, y, width, height], color: s.color, background: s.backgroundColor,
      border: s.borderTopColor, outline: s.outlineColor, outlineStyle: s.outlineStyle,
      glyph: el.querySelector('path') && getComputedStyle(el.querySelector('path')).fill,
      checked: el.getAttribute('aria-checked'), pressed: el.getAttribute('aria-pressed'),
      disabled: el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true'};
  });
}

function hits(image, [x, y, w, h], rgb) {
  const [r, g, b] = rgb.match(/\d+/g).map(Number);
  let count = 0;
  for (let row = Math.ceil(y * dpr); row < Math.floor((y + h) * dpr); row++) {
    for (let col = Math.ceil(x * dpr); col < Math.floor((x + w) * dpr); col++) {
      const n = (row * image.width + col) * 4;
      if (image.data[n] === r && image.data[n + 1] === g && image.data[n + 2] === b) count++;
    }
  }
  return count;
}

function cx(box) {
  const [x, y, w, h] = box;
  return [x + w / 4, y + h / 4, w / 2, h / 2];
}

async function compare(scheme) {
  const context = await browser.newContext({viewport, deviceScaleFactor: dpr, colorScheme: scheme,
    forcedColors: 'active'});
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
      if (!files.has(url.pathname)) return route.abort();
      return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: files.get(url.pathname)});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(origin + '/?palette');
    const grouped = {
      'palette-m-selected': ['Palette multiple', 'button', 'Selected'],
      'palette-m-disabled': ['Palette multiple', 'button', 'Unavailable'],
      'palette-m-idle': ['Palette multiple', 'button', 'Idle'],
      'palette-s-selected': ['Palette single', 'radio', 'Single selected'],
      'palette-s-idle': ['Palette single', 'radio', 'Single idle'],
    };
    const get = id => {
      if (!grouped[id]) return page.locator('#' + id);
      const [group, role, name] = grouped[id];
      return page.locator(`[aria-label="${group}"]`).getByRole(role, {name, exact: true});
    };
    await get('palette-bar').waitFor();
    await page.getByRole('radio', {name: 'Off', exact: true, checked: true}).waitFor();
    await page.waitForTimeout(260);
    const roles = await page.evaluate(() => Object.fromEntries(
      ['Canvas', 'CanvasText', 'ButtonFace', 'ButtonText', 'ButtonBorder', 'Highlight', 'HighlightText', 'GrayText'].map(role => {
        const node = document.createElement('span');
        node.style.cssText = `forced-color-adjust:none;color:${role}`;
        document.body.append(node);
        const value = getComputedStyle(node).color;
        node.remove();
        return [role, value];
      })));
    const screenshot = async phase => PNG.sync.read(await page.screenshot({path: join(out, `${scheme}-${phase}.png`)}));
    const settle = () => page.evaluate(() => document.getAnimations()
      .filter(a => a.transitionProperty).forEach(a => a.finish()));

    const initial = await screenshot('initial');
    const buttons = {};
    for (const [id, fg, bg] of [
      ['action-quiet', 'ButtonText', 'ButtonFace'], ['action-static', 'ButtonText', 'ButtonFace'],
      ['action-disabled', 'GrayText', 'ButtonFace'], ['first', 'ButtonText', 'ButtonFace'],
      ['skip', 'GrayText', 'ButtonFace'], ['toggle', 'ButtonText', 'ButtonFace'],
      ['toggle-selected', 'HighlightText', 'Highlight'], ['toggle-emphasized', 'HighlightText', 'Highlight'],
      ['toggle-disabled', 'GrayText', 'ButtonFace'], ['palette-m-selected', 'HighlightText', 'Highlight'],
      ['palette-m-disabled', 'GrayText', 'ButtonFace'], ['palette-m-idle', 'ButtonText', 'ButtonFace'],
      ['palette-s-selected', 'HighlightText', 'Highlight'], ['palette-s-idle', 'ButtonText', 'ButtonFace'],
      ['copy', 'ButtonText', 'ButtonFace'], ['palette-copy', 'ButtonText', 'ButtonFace'],
    ]) {
      const style = await sample(get(id));
      assert.equal(style.color, roles[fg], id);
      assert.equal(style.background, roles[bg], id);
      const paint = {foreground: hits(initial, cx(style.box), roles[fg]), surface: hits(initial, cx(style.box), roles[bg])};
      assert(paint.foreground > 5 && paint.surface > 100, JSON.stringify({id, paint}));
      buttons[id] = {style, foreground: fg, background: bg, paint};
    }

    const off = page.getByRole('radio', {name: 'Off', exact: true});
    const few = page.getByRole('radio', {name: 'Few', exact: true});
    async function segment(locator, image, ink, marker) {
      const style = await sample(locator);
      assert.equal(style.color, roles[ink]);
      const inkPixels = hits(image, cx(style.box), roles[ink]);
      assert(inkPixels > 0, JSON.stringify({style, ink, inkPixels}));
      const actual = marker ? await sample(locator.locator(':scope > div').first()) : null;
      if (marker) {
        assert.equal(actual.background, roles[marker]);
        assert.equal(actual.border, roles[marker]);
        assert(hits(image, actual.box, roles[marker]) > 100);
      }
      return {style, marker: actual, inkPixels};
    }
    const segments = {initialOff: await segment(off, initial, 'HighlightText', 'GrayText')};
    assert.equal(segments.initialOff.style.checked, 'true');
    assert.equal(buttons['toggle-disabled'].style.pressed, 'true');
    await few.click();
    segments.motion = await few.locator(':scope > div').first().evaluate(async marker => {
      let slide;
      for (let frame = 0; frame < 6 && !slide; frame++) {
        await new Promise(requestAnimationFrame);
        slide = marker.getAnimations().find(animation => animation.transitionProperty === 'translate');
      }
      if (!slide) return null;
      slide.pause();
      const duration = slide.effect.getTiming().duration;
      const position = time => {
        slide.currentTime = time;
        return marker.getBoundingClientRect().x;
      };
      const samples = [0, duration / 2, duration].map(position);
      slide.finish();
      return {duration, samples};
    });
    assert.equal(segments.motion?.duration, 200);
    const [start, during, end] = segments.motion.samples;
    assert(start < during && during < end, JSON.stringify(segments.motion));
    await settle();
    await page.waitForTimeout(230);
    const moved = await screenshot('selected-few');
    segments.afterOff = await segment(off, moved, 'GrayText');
    segments.afterFew = await segment(few, moved, 'HighlightText', 'Highlight');
    assert.equal(segments.afterOff.style.checked, 'false');
    assert.equal(segments.afterFew.style.checked, 'true');

    const close = page.getByRole('button', {name: 'Palette close', exact: true});
    const disabledClose = page.getByRole('button', {name: 'Palette close disabled', exact: true});
    const idleClose = await sample(close);
    const offClose = await sample(disabledClose);
    assert.equal(idleClose.glyph, roles.ButtonText);
    assert.equal(offClose.glyph, roles.GrayText);
    assert.match(idleClose.background, /^rgba\(.*?, 0\)$/);
    assert(hits(initial, cx(idleClose.box), roles.ButtonText) > 5);
    assert(hits(initial, cx(offClose.box), roles.GrayText) > 5);
    await close.hover();
    await settle();
    const closeHover = await sample(close);
    assert.equal(closeHover.background, roles.ButtonFace);
    const hover = await screenshot('close-hover');
    assert(hits(hover, cx(closeHover.box), roles.ButtonText) > 5);
    await page.mouse.move(950, 810);
    await page.keyboard.press('Tab');
    // Use an independent keyboard target after the hover so the visible ring is unambiguous.
    await get('group-before').focus();
    await page.keyboard.press('Tab');
    const focus = await sample(get('first'));
    assert.equal(focus.outline, roles.Highlight);
    assert.equal(focus.outlineStyle, 'solid');
    const focused = await screenshot('toolbar-focus');
    const [x, y, w] = focus.box;
    assert(hits(focused, [x, y - 5, w, 5], roles.Highlight) > 20);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'last');

    const bar = await sample(get('palette-bar'));
    const count = await sample(get('palette-bar').getByText('3 selected', {exact: true}));
    assert.equal(bar.outline, roles.ButtonBorder);
    assert.equal(bar.outlineStyle, 'solid');
    assert.equal(bar.background, roles.Canvas);
    assert.equal(count.color, roles.CanvasText);
    assert(hits(initial, count.box, roles.CanvasText) > 5);
    const [bx, by, bw, bh] = bar.box;
    assert(hits(initial, [bx + bw / 4, by - 2, bw / 2, 3], roles.ButtonBorder) > 40);
    assert(hits(initial, [bx + bw - 12, by + bh / 2 - 5, 5, 10], roles.Canvas) > 10);
    return {roles, buttons, segments, close: {idle: idleClose, disabled: offClose, hover: closeHover}, toolbarFocus: focus,
      bar, count};
  } finally {
    await context.close();
  }
}

try {
  const profiles = {};
  for (const scheme of ['light', 'dark']) profiles[scheme] = await compare(scheme);
  await writeFile(join(out, 'browser.json'), JSON.stringify({engine: browser.version(), pins, viewport, dpr,
    forcedColorsSource: 'Playwright media emulation', profiles}, null, 2) + '\n');
} finally {
  await browser.close();
}
