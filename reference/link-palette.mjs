// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONS_REFERENCE_DIR ?? here);
const [directory] = process.argv.slice(2);
assert(directory, 'Usage: node reference/link-palette.mjs OUTPUT_DIRECTORY');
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
  const pkg = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(pkg.version, lock[`node_modules/${name}`].version);
  assert.equal(pkg.gitHead, revision);
}
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);
const {outputFiles} = await build({
  stdin: {contents: await readFile(join(here, 'link-palette.jsx'), 'utf8'),
    sourcefile: 'link-palette.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(out, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://link-palette.test';
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Link palette</title>
  <link rel="stylesheet" href="/fixture.css"><link rel="icon" href="data:,">
  <style>:root{--s2-font-family-sans:Arial;font:16px Arial} main{display:grid;grid-template-columns:180px 180px;gap:12px}
  main>div{padding:12px}.pairs{row-gap:4px}.pairs>div{padding-block:6px}
  .dark{background:#303030}.light{background:#e0e0e0}</style>
  <div id="app"></div><script type="module" src="/fixture.js"></script>`;
const names = ['primary', 'secondary', 'quiet', 'white', 'black', 'auto-light', 'auto-dark', 'button'];
const pairKeys = ['primary-inline', 'secondary-inline', 'primary-standalone', 'secondary-standalone',
  'primary-quiet-static', 'secondary-quiet-static'];
const viewport = {width: 420, height: 318};
const dpr = 2;
await mkdir(out, {recursive: true});
const browser = await chromium.launch({args: ['--disable-gpu', '--force-color-profile=srgb']});

function rows(image, [x, y, w, h], rgb) {
  const [r, g, b] = rgb.match(/\d+/g).map(Number);
  return Array.from({length: Math.floor((y + h) * dpr) - Math.ceil(y * dpr)}, (_, row) => {
    const py = Math.ceil(y * dpr) + row;
    let count = 0;
    for (let px = Math.ceil(x * dpr); px < Math.floor((x + w) * dpr); px++) {
      const offset = (py * image.width + px) * 4;
      if (image.data[offset] === r && image.data[offset + 1] === g && image.data[offset + 2] === b) count++;
    }
    return count;
  });
}

function finishTransitions(page) {
  return page.evaluate(() => {
    // Resolve the media style before asking for the resulting CSS transitions.
    getComputedStyle(document.querySelector('main a')).color;
    document.getAnimations().forEach(animation => animation.finish());
  });
}

function freezePairTransitions(page, ids, time) {
  return page.evaluate(({ids, time}) => Object.fromEntries(ids.map(id => {
    const el = document.getElementById(id);
    getComputedStyle(el).color;
    const animations = el.getAnimations().map(animation => {
      const {duration} = animation.effect.getTiming();
      animation.pause();
      animation.currentTime = time ?? duration / 2;
      return {property: animation.transitionProperty, durationMs: duration, frozenAtMs: animation.currentTime};
    });
    return [id, animations];
  })), {ids, time});
}

function checkPairPaint(image, sample, ink, underlined, id) {
  const paint = rows(image, sample.bounds, ink);
  assert.ok(paint.filter(count => count > 0).length >= 3, `${id}: ${JSON.stringify({sample, paint})}`);
  assert.equal(Math.max(...paint) >= sample.bounds[2] * dpr * 0.45, underlined,
    `${id}: ${JSON.stringify({sample, paint})}`);
}

function hasUnderline(key, kind, reveal = false) {
  if (key.includes('quiet')) return reveal;
  return !key.endsWith('-standalone') || kind === 'href';
}

async function exercisePairInput(page, url, read, snapshot, roles, coarse) {
  const results = {};
  const cdp = coarse ? await page.context().newCDPSession(page) : null;
  for (const forced of ['none', 'active']) {
    await page.emulateMedia({forcedColors: forced});
    await page.goto(url + '&pairs');
    await page.locator('#primary-inline-href').waitFor();
    const states = {};
    for (const key of pairKeys) {
      for (const kind of ['href', 'action']) {
        const id = `${key}-${kind}`;
        const idle = await read(id);
        const [x, y, w, h] = idle.bounds;
        const center = {x: x + w / 2, y: y + h / 2};
        let hover = null;
        if (!coarse) {
          await page.mouse.move(center.x, center.y);
          await finishTransitions(page);
          hover = await read(id);
          assert(hover.hovered && !hover.focusVisible, id);
          const underline = hasUnderline(key, kind, true);
          assert.equal(hover.decoration, underline ? 'underline' : 'none', id);
          checkPairPaint(await snapshot(`${forced}-${id}-hover`), hover, hover.paintColor, underline, id);
          await page.mouse.down();
        } else {
          await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [center]});
        }
        await finishTransitions(page);
        const pressed = await read(id);
        assert(pressed.pressed && !pressed.focusVisible, id);
        assert.deepEqual(pressed.bounds, idle.bounds, id);
        if (forced === 'active') assert.equal(pressed.color, roles.LinkText, id);
        const underline = hasUnderline(key, kind, !coarse);
        assert.equal(pressed.decoration, underline ? 'underline' : 'none', id);
        checkPairPaint(await snapshot(`${forced}-${id}-pressed`), pressed, pressed.paintColor, underline, id);
        if (coarse) {
          await cdp.send('Input.dispatchTouchEvent', {type: 'touchCancel', touchPoints: []});
        } else {
          await page.mouse.move(viewport.width - 4, viewport.height - 4);
          await page.mouse.up();
        }
        assert.equal((await read(id)).pressed, false, id);
        states[id] = {hover, pressed};
      }
    }
    assert.deepEqual(await page.evaluate(() => window.linkPresses), []);
    await page.goto(url + '&pairs');
    await page.locator('#primary-inline-href').waitFor();
    for (const key of pairKeys) {
      for (const kind of ['href', 'action']) {
        const id = `${key}-${kind}`;
        await page.keyboard.press('Tab');
        await finishTransitions(page);
        const focus = await read(id);
        assert(focus.focused && focus.focusVisible, id);
        const underline = hasUnderline(key, kind, true);
        assert.equal(focus.decoration, underline ? 'underline' : 'none', id);
        assert.equal(focus.outlineStyle, 'solid', id);
        if (forced === 'active') assert.equal(focus.outline, roles.Highlight, id);
        const focusPaint = await snapshot(`${forced}-${id}-focus`);
        checkPairPaint(focusPaint, focus, focus.paintColor, underline, id);
        const [x, y, width] = focus.bounds;
        assert(Math.max(...rows(focusPaint, [x, y - 6, width, 6], focus.paintOutline)) > 20, id);
        states[id].focus = focus;
      }
    }
    results[forced] = states;
  }
  await cdp?.detach();
  return results;
}

async function compareHrefPairs(page, url, profile, roles, coarse) {
  await page.goto(url + '&pairs');
  await page.locator('#primary-inline-href').waitFor();
  const read = id => page.locator('#' + id).evaluate(el => {
    const style = getComputedStyle(el);
    const {x, y, width, height} = el.getBoundingClientRect();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    const toSrgb = color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return `rgb(${r}, ${g}, ${b})`;
    };
    return {tag: el.tagName, text: el.textContent, color: style.color, decoration: style.textDecorationLine,
      computedDecorationColor: style.textDecorationColor, outline: style.outlineColor,
      outlineStyle: style.outlineStyle, focused: el === document.activeElement, bounds: [x, y, width, height],
      paintColor: toSrgb(style.color), paintOutline: toSrgb(style.outlineColor),
      focusVisible: el.hasAttribute('data-focus-visible'), hovered: el.hasAttribute('data-hovered'),
      pressed: el.hasAttribute('data-pressed')};
  });
  const snapshot = async file => PNG.sync.read(await page.screenshot({path: join(out, `${profile}-${file}.png`)}));
  const idle = await snapshot('pairs-idle');
  const records = {};
  for (const key of pairKeys) {
    const quiet = key.includes('quiet');
    const pair = {};
    for (const kind of ['href', 'action']) {
      const id = `${key}-${kind}`;
      const plainStandaloneAction = key.endsWith('-standalone') && kind === 'action';
      const idleUnderline = !quiet && !plainStandaloneAction;
      const unfocused = await read(id);
      assert.equal(unfocused.text, 'Pair link');
      assert.equal(unfocused.tag, kind === 'href' ? 'A' : 'SPAN');
      const ink = roles.LinkText;
      assert.equal(unfocused.color, ink, id);
      assert.equal(unfocused.decoration, idleUnderline ? 'underline' : 'none', id);
      const checkBody = (image, sample, underlined) => {
        const paint = rows(image, sample.bounds, ink);
        assert.ok(paint.filter(count => count > 0).length >= 3, id);
        assert.equal(Math.max(...paint) >= sample.bounds[2] * dpr * 0.45, underlined, id);
      };
      checkBody(idle, unfocused, idleUnderline);
      await page.keyboard.press('Tab');
      const focused = await read(id);
      assert(focused.focused, id);
      assert.equal(focused.color, ink);
      assert.equal(focused.decoration, plainStandaloneAction ? 'none' : 'underline', id);
      assert.equal(focused.outline, roles.Highlight);
      assert.equal(focused.outlineStyle, 'solid');
      const focusPaint = await snapshot(`pairs-${id}-focused`);
      checkBody(focusPaint, focused, !plainStandaloneAction);
      const [x, y, width] = focused.bounds;
      assert.ok(Math.max(...rows(focusPaint, [x, y - 6, width, 6], roles.Highlight)) > 20, id);
      pair[kind] = {unfocused, focused, paintedForeground: ink, paintedOutline: roles.Highlight};
    }
    assert.deepEqual(pair.href.unfocused.bounds.slice(2), pair.action.unfocused.bounds.slice(2));
    records[key] = pair;
  }

  await page.emulateMedia({forcedColors: 'none'});
  await page.goto(url + '&pairs');
  await page.locator('#primary-inline-href').waitFor();
  const pairIds = pairKeys.flatMap(key => ['href', 'action'].map(kind => `${key}-${kind}`));
  const ordinary = await snapshot('pairs-ordinary');
  const ordinaryStandalone = {};
  for (const variant of ['primary', 'secondary']) {
    ordinaryStandalone[variant] = {};
    for (const kind of ['href', 'action']) {
      const id = `${variant}-standalone-${kind}`;
      const sample = await read(id);
      const expected = kind === 'href';
      const paint = rows(ordinary, sample.bounds, sample.color);
      assert.equal(sample.decoration, expected ? 'underline' : 'none', id);
      assert.ok(paint.filter(count => count > 0).length >= 3, id);
      assert.equal(Math.max(...paint) >= sample.bounds[2] * dpr * 0.45, expected, id);
      ordinaryStandalone[variant][kind] = {decoration: sample.decoration, paintedUnderline: expected};
    }
  }
  await page.emulateMedia({forcedColors: 'active'});
  const transition = await freezePairTransitions(page, pairIds);
  const during = await snapshot('pairs-switch-half');
  const liveSwitch = {};
  for (const id of Object.keys(transition)) {
    const sample = await read(id);
    const expected = id.endsWith('-href') ? roles.LinkText : roles.CanvasText;
    assert.equal(sample.color, expected, id);
    const paint = rows(during, sample.bounds, sample.color);
    assert.ok(paint.filter(count => count > 0).length >= 3, id);
    liveSwitch[id] = {animations: transition[id], computedForeground: sample.color, paintedForeground: sample.color};
  }
  const boundary = {};
  for (const time of [149, 150]) {
    const phase = await freezePairTransitions(page, pairIds, time);
    const pixels = await snapshot(`pairs-switch-${time}`);
    boundary[time] = {};
    for (const id of pairIds) {
      const sample = await read(id);
      const expected = time === 149 && id.endsWith('-action') ? roles.CanvasText : roles.LinkText;
      const clock = phase[id].find(a => a.property === 'color');
      assert.deepEqual(clock, {property: 'color', durationMs: 150, frozenAtMs: time}, id);
      assert.equal(sample.color, expected, id);
      assert.ok(rows(pixels, sample.bounds, expected).filter(count => count > 0).length >= 3, id);
      boundary[time][id] = {clock, foreground: sample.color, decoration: sample.computedDecorationColor};
    }
  }
  await finishTransitions(page);
  const settled = await snapshot('pairs-switch-settled');
  for (const id of Object.keys(liveSwitch)) {
    const sample = await read(id);
    assert.equal(sample.color, roles.LinkText, id);
    const paint = rows(settled, sample.bounds, sample.color);
    assert.ok(paint.filter(count => count > 0).length >= 3, id);
    liveSwitch[id].settledForeground = sample.color;
  }
  const selected = 'primary-inline-action';
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal((await read(selected)).focused, true);
  await page.emulateMedia({forcedColors: 'none'});
  const reverse = (await freezePairTransitions(page, [selected]))[selected];
  assert(reverse.some(animation => animation.property === 'color'));
  assert.equal((await read(selected)).focused, true);
  await page.emulateMedia({forcedColors: 'active'});
  const interrupted = (await freezePairTransitions(page, [selected]))[selected];
  const middle = await read(selected);
  checkPairPaint(await snapshot('pairs-interrupted-half'), middle, roles.CanvasText, true, selected);
  await finishTransitions(page);
  const restored = await read(selected);
  assert(restored.focused && middle.focused);
  assert.equal(restored.color, roles.LinkText);
  checkPairPaint(await snapshot('pairs-interrupted-settled'), restored, roles.LinkText, true, selected);
  assert.deepEqual(await page.evaluate(() => window.linkPresses), []);
  const input = await exercisePairInput(page, url, read, snapshot, roles, coarse);
  return {forcedMount: records, ordinaryStandalone, liveSwitch, boundary, input,
    interruption: {selected, reverse, interrupted, middle, restored}};
}

async function compare(scheme, coarse, motion) {
  const profile = `${scheme}-${coarse ? 'rtl-coarse' : 'ltr-fine'}-${motion}`;
  const context = await browser.newContext({viewport, deviceScaleFactor: dpr, colorScheme: scheme,
    reducedMotion: motion, hasTouch: coarse});
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
      if (!files.has(url.pathname)) return route.abort();
      return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: files.get(url.pathname)});
    });
    const page = await context.newPage();
    const url = `${origin}/?scheme=${scheme}&rtl=${coarse}`;
    await page.goto(url);
    const element = id => page.locator('#' + id);
    await element('primary').waitFor();
    const read = () => page.evaluate(names => Object.fromEntries(names.map(name => {
      const el = document.getElementById(name);
      const style = getComputedStyle(el);
      const {x, y, width, height} = el.getBoundingClientRect();
      return [name, {tag: el.tagName, color: style.color, outlineColor: style.outlineColor, outlineStyle: style.outlineStyle,
        decoration: style.textDecorationLine, decorationColor: style.textDecorationColor,
        direction: style.direction, bounds: [x, y, width, height], focused: el === document.activeElement}];
    })), names);
    const ordinary = await read();
    assert.equal(ordinary.primary.direction, coarse ? 'rtl' : 'ltr');
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), coarse);
    assert.notEqual(ordinary.primary.color, ordinary.secondary.color);
    assert.equal(ordinary.secondary.decoration, 'underline');
    assert.equal(ordinary.quiet.decoration, 'none');
    await page.screenshot({path: join(out, `${profile}-ordinary.png`)});
    await page.emulateMedia({forcedColors: 'active'});
    const roles = await page.evaluate(() => Object.fromEntries(['LinkText', 'Highlight', 'CanvasText'].map(keyword => {
      const item = document.createElement('span');
      item.style.cssText = `forced-color-adjust:none;color:${keyword}`;
      document.body.append(item);
      const value = getComputedStyle(item).color;
      item.remove();
      return [keyword, value];
    })));
    assert.notEqual(roles.LinkText, roles.Highlight);
    await finishTransitions(page);
    const forced = await read();
    const idlePaint = PNG.sync.read(await page.screenshot({path: join(out, `${profile}-forced.png`)}));
    const painted = {};
    for (const name of names.slice(0, -1)) {
      const sample = forced[name];
      const expected = roles.LinkText;
      assert.equal(sample.tag, name === 'secondary' ? 'SPAN' : 'A', name);
      assert.equal(sample.color, expected, name);
      assert.equal(sample.decoration, name === 'quiet' ? 'none' : 'underline', name);
      assert.deepEqual(sample.bounds, ordinary[name].bounds, name);
      const paint = rows(idlePaint, sample.bounds, expected);
      const underline = Math.max(...paint) >= sample.bounds[2] * dpr * 0.45;
      assert.ok(paint.filter(count => count > 0).length >= 3, `${name} has no painted system-color glyphs`);
      assert.equal(underline, name !== 'quiet', `${name} has unexpected underline pixels`);
      painted[name] = {rgb: expected, coloredRows: paint.filter(count => count > 0).length, underline};
    }
    let hover = null;
    if (!coarse) {
      await element('quiet').hover();
      hover = (await read()).quiet;
      assert.equal(hover.decoration, 'underline');
      assert.equal(hover.color, roles.LinkText);
      await page.mouse.move(410, 300);
    }
    await element('secondary').focus();
    await page.keyboard.press('Tab');
    const focused = (await read()).quiet;
    assert.equal(focused.focused, true);
    assert.equal(focused.decoration, 'underline');
    assert.equal(focused.outlineColor, roles.Highlight);
    assert.equal(focused.outlineStyle, 'solid');
    const focusPaint = PNG.sync.read(await page.screenshot({path: join(out, `${profile}-focused.png`)}));
    const [x, y, w] = focused.bounds;
    assert.ok(Math.max(...rows(focusPaint, [x, y - 6, w, 6], roles.Highlight)) > 20);
    assert.ok(Math.max(...rows(focusPaint, focused.bounds, roles.LinkText)) >= w * dpr * 0.45);
    await page.keyboard.down('Control');
    await page.keyboard.down('Enter');
    const pressed = (await read()).quiet;
    assert.equal(pressed.color, roles.LinkText);
    assert.equal(pressed.outlineColor, roles.Highlight);
    assert.equal(pressed.focused, true);
    assert.deepEqual(await page.evaluate(() => window.linkPresses), []);
    await page.emulateMedia({forcedColors: 'none'});
    await page.waitForFunction(expected => getComputedStyle(document.querySelector('#quiet')).color !== expected, roles.LinkText);
    const ordinaryFocus = (await read()).quiet;
    assert.equal(ordinaryFocus.focused, true);
    assert.notEqual(ordinaryFocus.color, roles.LinkText);
    await page.emulateMedia({forcedColors: 'active'});
    assert.equal((await read()).quiet.focused, true);
    await page.keyboard.up('Enter');
    await page.keyboard.up('Control');
    const afterModified = await page.evaluate(() => ({presses: [...window.linkPresses], hash: location.hash}));
    assert.deepEqual(afterModified, {presses: [{key: 'quiet', control: true}], hash: ''});
    await element('secondary').focus();
    await page.keyboard.press('Enter');
    await element('primary').focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(url => url.hash === '#inline');
    const actions = await page.evaluate(() => window.linkPresses);
    assert.deepEqual(actions, [{key: 'quiet', control: true}, {key: 'secondary', control: false}, {key: 'primary', control: false}]);
    const hrefPairs = await compareHrefPairs(page, url, profile, roles, coarse);
    return {profile, scheme, coarse, motion, roles, ordinary, forced, painted, hover, focused, pressed, ordinaryFocus,
      afterModified, actions, hrefPairs};
  } finally {
    await context.close();
  }
}

try {
  const profiles = [];
  for (const scheme of ['light', 'dark']) {
    for (const coarse of [false, true]) {
      for (const motion of ['reduce', 'no-preference']) profiles.push(await compare(scheme, coarse, motion));
    }
  }
  await writeFile(join(out, 'browser.json'), JSON.stringify({engine: browser.version(), pins, viewport, dpr,
    forcedColorsSource: 'Playwright media emulation', profiles}, null, 2) + '\n');
} finally {
  await browser.close();
}
