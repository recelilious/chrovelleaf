// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONS_REFERENCE_DIR ?? here);
const [directory, mode] = process.argv.slice(2);
assert(directory && (!mode || mode === '--record'), 'Usage: node reference/link-pointer.mjs OUTPUT_DIRECTORY [--record]');
const output = resolve(directory);
const require = createRequire(join(deps, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(here, 'package-lock.json'))).packages;
assert.equal(lock[`node_modules/${s2.name}`].integrity, s2.integrity);
const reactAria = '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc';
const pins = {[s2.name]: s2.commit, 'react-aria': reactAria, 'react-aria-components': reactAria};
for (const [name, commit] of Object.entries(pins)) {
  const pkg = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(pkg.version, lock[`node_modules/${name}`].version);
  assert.equal(pkg.gitHead, commit);
}
const playwrightVersion = require('playwright/package.json').version;
assert.equal(playwrightVersion, lock['node_modules/playwright'].version);
const {outputFiles} = await build({
  stdin: {contents: await readFile(join(here, 'link-pointer.jsx'), 'utf8'),
    sourcefile: 'link-pointer.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(output, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://link-pointer.test';
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Link pointer</title>
  <link rel="stylesheet" href="/fixture.css"><link rel="icon" href="data:,">
  <style>main{display:grid;justify-items:start;gap:8px;padding:12px}
  #outside{position:fixed;left:320px;top:75px;padding:20px;background:#ddd}</style>
  <div id="app"></div><script type="module" src="/fixture.js"></script>`;
const rows = ['inline-route', 'standalone-route', 'inline-action', 'standalone-action',
  'button', 'current-button', 'disabled-button'];
const gestures = [
  {id: 'primary', button: 'left'},
  {id: 'control', button: 'left', key: 'Control'},
  {id: 'shift', button: 'left', key: 'Shift'},
  {id: 'alt', button: 'left', key: 'Alt'},
  {id: 'meta', button: 'left', key: 'Meta'},
  {id: 'control-released', button: 'left', key: 'Control', early: true},
  {id: 'middle', button: 'middle'},
  {id: 'secondary', button: 'right'},
  {id: 'release-outside', button: 'left', outside: true},
];
const browser = await chromium.launch();
const cdp = await browser.newBrowserCDPSession();
await mkdir(output, {recursive: true});
const results = [];
const unexpected = [];
try {
  for (const router of [false, true]) {
    for (const id of rows) {
      for (const gesture of gestures) {
        const context = await browser.newContext({viewport: {width: 480, height: 360}, acceptDownloads: true});
        const trace = [];
        const requests = [];
        const downloads = [];
        const children = new Set();
        const page = await context.newPage();
        const install = child => {
          children.add(child);
          child.on('download', download => downloads.push(download.url()));
          child.on('popup', install);
        };
        install(page);
        const intercept = async route => {
          const url = new URL(route.request().url());
          if (url.origin !== origin) {
            unexpected.push(url.href);
            return route.abort('blockedbyclient');
          }
          if (url.pathname === '/fixture') {
            return route.fulfill({contentType: 'text/html', body: html, headers: {
              'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
            }});
          }
          if (url.pathname.startsWith('/route/')) {
            requests.push(url.pathname);
            return route.fulfill({contentType: 'text/html', body: '<title>Local destination</title>'});
          }
          const body = files.get(url.pathname);
          if (!body) return route.fulfill({status: 404, body: ''});
          return route.fulfill({
            contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript', body,
          });
        };
        await context.route('**/*', intercept);
        try {
          // Bind before an actual click can replace the document.
          await page.exposeFunction('savePointerTrace', events => trace.push(...events));
          await page.goto(origin + '/fixture' + (router ? '?router' : ''));
          const locator = page.locator(`[data-sample="${id}"] > :first-child`);
          await locator.waitFor();
          const markup = await locator.evaluate(el => ({tag: el.tagName, href: el.getAttribute('href'),
            disabled: el.getAttribute('aria-disabled')}));
          // Prevent HTML anchor dragging from consuming the release-outside gesture.
          if (gesture.outside) await locator.evaluate(el => { el.draggable = false; });
          await page.evaluate(() => {
            const trace = window.pointerTrace;
            trace.push = (...events) => {
              Array.prototype.push.apply(trace, events);
              void window.savePointerTrace(events);
              return trace.length;
            };
          });
          const box = await locator.boundingBox();
          assert(box, id);
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          if (gesture.key) await page.keyboard.down(gesture.key);
          await page.mouse.down({button: gesture.button});
          const beforeRelease = trace.filter(event => event.type === 'press' || event.type === 'route');
          if (gesture.early) await page.keyboard.up(gesture.key);
          if (gesture.outside) {
            const box = await page.locator('#outside').boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps: 4});
          }
          await page.mouse.up({button: gesture.button});
          if (gesture.key && !gesture.early) await page.keyboard.up(gesture.key);
          await delay(100);
          const {targetInfos} = await cdp.send('Target.getTargets');
          const destinationContexts = targetInfos.filter(target =>
            target.type === 'page' && target.url === origin + '/route/' + id).length;
          results.push({router, id, gesture: gesture.id, markup, beforeRelease, trace, requests,
            location: page.url(), destinationContexts,
            popups: [...children].slice(1).map(child => child.url()), downloads});
        } finally {
          await context.close();
        }
      }
    }
  }
  await writeFile(join(output, 'browser.json'), JSON.stringify({
    chromium: browser.version(), playwright: playwrightVersion, pins, unexpected, results,
  }, null, 2) + '\n');
  assert.deepEqual(unexpected, [], 'fixture attempted a request outside the local origin');
  if (!mode) {
    assert.equal(results.length, 126, 'expected 126 browser pointer cases');
    assert.equal(new Set(results.map(({router, id, gesture}) => [router, id, gesture].join('/'))).size,
      results.length, 'browser pointer cases must be unique');
    for (const result of results) verify(result);
  }
  console.log(`${results.length} Chromium pointer cases ${mode ? 'recorded' : 'passed'}`);
} finally {
  await browser.close();
}

function verify(result) {
  const {id, router, gesture, trace, beforeRelease} = result;
  const label = `${router ? 'router' : 'browser'}/${id}/${gesture}`;
  const presses = trace.filter(event => event.type === 'press');
  const routes = trace.filter(event => event.type === 'route');
  const primary = !['middle', 'secondary', 'release-outside'].includes(gesture);
  const enabled = id !== 'disabled-button';
  const hasHref = enabled && !id.endsWith('-action');
  const route = router && hasHref && id !== 'button' && ['primary', 'control-released'].includes(gesture);
  const modifiers = {control: 'C', shift: 'S', alt: 'A', meta: 'M'}[gesture] ?? '';
  const path = '/route/' + id;
  const requests = hasHref && !route && !['alt', 'secondary', 'release-outside'].includes(gesture);
  const currentPage = requests && id !== 'button' && ['primary', 'control-released', 'meta'].includes(gesture);
  assert.deepEqual(result.requests, requests ? [path] : [], label);
  assert.equal(new URL(result.location).pathname, currentPage ? path : '/fixture', label);
  assert.equal(result.destinationContexts, requests ? 1 : 0, label);
  assert.equal(result.markup.tag, hasHref ? 'A' : 'SPAN', label);
  assert.equal(result.markup.href, id.endsWith('-action') ? null : path, label);
  assert.equal(result.markup.disabled, enabled ? null : 'true', label);
  assert.deepEqual(beforeRelease, [], label);
  const down = trace.findIndex(event => event.type === 'pointerdown' && event.id === id && event.trusted);
  const up = trace.findIndex(event => event.type === 'pointerup' && event.trusted);
  assert.ok(down >= 0 && down < up, label);
  assert.equal(trace[up].id, gesture === 'release-outside' ? null : id, label);
  if (presses.length) assert.ok(up < trace.indexOf(presses[0]), label);
  if (gesture === 'middle' || gesture === 'secondary') {
    const [type, button] = gesture === 'middle' ? ['auxclick', 1] : ['contextmenu', 2];
    const events = trace.filter(event => event.type === type);
    assert.deepEqual(events, [{type, id, button, modifiers: '', trusted: true}], label);
  }
  if (gesture === 'alt') assert.deepEqual(result.downloads, [], label);
  assert.deepEqual(presses, enabled && primary ? [{type: 'press', id, pointerType: 'mouse', modifiers}] : [], label);
  assert.deepEqual(routes.map(event => event.href), route ? ['/route/' + id] : [], label);
  if (route) assert.ok(trace.indexOf(presses[0]) < trace.indexOf(routes[0]), label);
}
