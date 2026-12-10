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
  main>div{padding:12px}.dark{background:#303030}.light{background:#e0e0e0}</style>
  <div id="app"></div><script type="module" src="/fixture.js"></script>`;
const names = ['primary', 'secondary', 'quiet', 'white', 'black', 'auto-light', 'auto-dark', 'button'];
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

async function compare(scheme, coarse) {
  const profile = `${scheme}-${coarse ? 'rtl-coarse' : 'ltr-fine'}`;
  const context = await browser.newContext({viewport, deviceScaleFactor: dpr, colorScheme: scheme,
    reducedMotion: 'reduce', hasTouch: coarse});
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
      if (!files.has(url.pathname)) return route.abort();
      return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript', body: files.get(url.pathname)});
    });
    const page = await context.newPage();
    await page.goto(`${origin}/?scheme=${scheme}&rtl=${coarse}`);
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
    await page.waitForFunction(expected => getComputedStyle(document.querySelector('#primary')).color === expected, roles.LinkText);
    const forced = await read();
    const idlePaint = PNG.sync.read(await page.screenshot({path: join(out, `${profile}-forced.png`)}));
    const painted = {};
    for (const name of names.slice(0, -1)) {
      const sample = forced[name];
      const expected = name === 'secondary' ? roles.CanvasText : roles.LinkText;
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
    return {profile, scheme, coarse, roles, ordinary, forced, painted, hover, focused, pressed, ordinaryFocus, afterModified, actions};
  } finally {
    await context.close();
  }
}

try {
  const profiles = [];
  for (const scheme of ['light', 'dark']) {
    for (const coarse of [false, true]) profiles.push(await compare(scheme, coarse));
  }
  await writeFile(join(out, 'browser.json'), JSON.stringify({engine: browser.version(), pins, viewport, dpr,
    forcedColorsSource: 'Playwright media emulation', profiles}, null, 2) + '\n');
} finally {
  await browser.close();
}
