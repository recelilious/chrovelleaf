// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv[2] ?? join(dir, 'artifacts', 'overlay-parts', 'browser.json'));
const deps = resolve(process.argv[3] ?? dir);
const load = createRequire(join(deps, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await read(join(dir, '../research/upstreams.json'));
const {packages} = await read(join(dir, 'package-lock.json'));
const upstream = {};
for (const [name, version, commit] of [
  [s2.name, s2.version, s2.commit],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria', '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-stately', '3.51.0', '1abc52dd5ad238143f168912963ff3ad932547a4']
]) {
  const path = 'node_modules/' + name;
  const installed = await read(join(deps, path, 'package.json'));
  assert.equal(packages[path].version, version);
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, commit);
  upstream[name] = {version, commit};
}
assert.equal(packages['node_modules/' + s2.name].integrity, s2.integrity);
const playwrightPath = 'node_modules/playwright-core';
const playwright = await read(join(deps, playwrightPath, 'package.json'));
assert.equal(playwright.version, packages[playwrightPath].version);
const {browsers} = await read(join(deps, playwrightPath, 'browsers.json'));
const revision = browsers.find(browser => browser.name === 'chromium-headless-shell');
const assets = await build({
  absWorkingDir: dir, entryPoints: ['overlay-parts-fixture.jsx'], bundle: true,
  nodePaths: [join(deps, 'node_modules')], outdir: dirname(output), write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'}
});
const files = new Map(assets.outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8">
<link rel="stylesheet" href="/overlay-parts-fixture.css">
<style>body{margin:0} body *{font-family:Arial,sans-serif!important}</style>
<div id="app"></div><script type="module" src="/overlay-parts-fixture.js"></script>`;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (files.has(path)) {
    const contentType = path.endsWith('.css') ? 'text/css' : 'text/javascript';
    return response.writeHead(200, {'Content-Type': contentType}).end(files.get(path));
  }
  if (path === '/') return response.writeHead(200, {'Content-Type': 'text/html'}).end(html);
  response.writeHead(404).end();
});

const viewport = {width: 640, height: 440};
const cases = {
  'dialog-container': [
    ['origin', 'Tab', false], ['child-presented', 'Enter', true],
    ['child-dismissed', 'Enter', false], ['child-presented-again', 'Enter', true],
    ['host-removed-child', null, false]
  ],
  'dialog-trigger': [['origin', 'Tab', false], ['activated', 'Enter', true], ['escape', 'Escape', false]],
  'tooltip-trigger': [
    ['keyboard-focus', 'Tab', true], ['escape', 'Escape', false], ['leave-after-escape', 'Tab', false],
    ['keyboard-refocus', 'Shift+Tab', true], ['blur', 'Tab', false]
  ]
};

async function record(page, part, step, shown) {
  const role = part === 'tooltip-trigger' ? 'tooltip' : 'dialog';
  // Include the exiting DOM in the wait even after it becomes aria-hidden.
  await page.locator(`[role="${role}"]`).waitFor({state: shown ? 'visible' : 'hidden'});
  if (shown) {
    await page.locator(`[role="${role}"]`).evaluate(async surface => {
      await new Promise(requestAnimationFrame);
      const animations = [...surface.getAnimations(), ...surface.parentElement.getAnimations()];
      await Promise.allSettled(animations.map(animation => animation.finished));
    });
    await page.waitForFunction(role => {
      const surface = document.querySelector(`[role="${role}"]`);
      return surface?.checkVisibility({opacityProperty: true, visibilityProperty: true})
        && !surface.closest('[data-entering]');
    }, role);
  }
  // FocusScope restores focus in a deferred animation frame.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const observation = await page.evaluate(({part, role}) => {
    const origin = document.querySelector('#origin');
    const surface = document.querySelector(`[role="${role}"]`);
    const active = document.activeElement;
    const bounds = surface?.getBoundingClientRect();
    const visible = !!bounds && bounds.width > 0 && bounds.height > 0
      && surface.checkVisibility({opacityProperty: true, visibilityProperty: true});
    const inside = visible && bounds.left >= 0 && bounds.top >= 0
      && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
    const profile = {
      width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
      font: getComputedStyle(origin).fontFamily.split(',')[0].replaceAll('"', ''),
      theme: getComputedStyle(origin).colorScheme,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches
    };
    return {
      ...window.readOverlayOwner(), visible, inside, profile,
      focus: ['before', 'after', 'origin', 'done'].includes(active.id) ? active.id
        : active === surface && role === 'dialog' ? 'dialog' : 'other',
      pressed: part === 'dialog-trigger' && origin.hasAttribute('data-pressed')
    };
  }, {part, role});
  assert.equal(observation.visible, shown, `${part}/${step} surface`);
  if (shown) assert.equal(observation.inside, true, `${part}/${step} surface clipped`);
  const {inside, profile, ...state} = observation;
  return {row: {part, step, ...state}, profile};
}

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
const pageErrors = [];
let browser;
try {
  browser = await chromium.launch({headless: true});
  assert.equal(browser.version(), revision.browserVersion);
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-US'
  });
  await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const rows = [];
  let profile;
  for (const [part, actions] of Object.entries(cases)) {
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(base + '/?' + new URLSearchParams({part}));
    await page.locator('#before').focus();
    for (const [step, input, shown] of [['before', undefined, false], ...actions]) {
      if (input === null) await page.evaluate(() => window.removeOverlayChild());
      else if (input) await page.keyboard.press(input);
      const observed = await record(page, part, step, shown);
      profile ??= observed.profile;
      assert.deepEqual(observed.profile, profile, `${part}/${step} profile`);
      rows.push(observed.row);
    }
    await page.close();
  }
  assert.deepEqual(pageErrors, []);
  const manifest = {
    upstream, integrity: s2.integrity, browser: browser.version(), playwright: playwright.version,
    profile: {...profile, input: 'keyboard'}, rows
  };
  await mkdir(dirname(output), {recursive: true});
  await writeFile(output, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Captured ${rows.length} browser states in Chromium ${manifest.browser}`);
} finally {
  await browser?.close();
  server.close();
}
