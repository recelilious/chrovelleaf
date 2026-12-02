import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.argv[2] ?? reference);
const output = resolve(process.argv[3] ?? join(reference, 'artifacts/navigation'));
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const pins = JSON.parse(await readFile(join(reference, '../research/upstreams.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(dependencies, 'package-lock.json'), 'utf8'));
const installed = load(join(dependencies, 'node_modules', pins.s2.name, 'package.json'));
assert.equal(lock.packages[`node_modules/${pins.s2.name}`].integrity, pins.s2.integrity);
assert.equal(installed.version, pins.s2.version);
assert.equal(installed.gitHead, pins.s2.commit);

const {outputFiles} = await build({
  absWorkingDir: reference, entryPoints: ['navigation-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', nodePaths: [join(dependencies, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141',
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8"><link rel="stylesheet" href="/navigation-fixture.css"><div id="app"></div><script type="module" src="/navigation-fixture.js"></script></html>';
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  else if (files.has(path)) response.writeHead(200, {
    'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript',
  }).end(files.get(path));
  else response.writeHead(404).end();
});
await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;

const profiles = [
  ['wide', 'width=600', 'light', 'M', false],
  ['narrow', 'width=200', 'light', 'M', false],
  ['dark-rtl', 'width=200&rtl', 'dark', 'L', false],
  ['coarse', 'width=600&coarse', 'light', 'S', true],
  ['disabled', 'width=200&disabled', 'light', 'M', false],
];

async function snapshot(page) {
  return page.evaluate(() => {
    const box = element => {
      if (!element) return null;
      const {x, y, width, height} = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {x, y, width, height, foreground: style.color, background: style.backgroundColor,
        family: style.fontFamily, font: style.fontSize};
    };
    return {
      crumbs: [...document.querySelectorAll('#crumbs ol > li')].map(element => ({text: element.innerText, ...box(element)})),
      panel: box(document.querySelector('[aria-label="Workspace panel"]')),
      nav: [...document.querySelectorAll('[role="treegrid"] [role="row"]:has([role="gridcell"])')]
        .map(element => ({text: element.getAttribute('aria-label') || element.innerText,
          current: element.matches('[data-current]') || !!element.querySelector('[aria-current]'),
          currentAncestor: element.hasAttribute('data-current-ancestor'), ...box(element)})),
      tags: [...document.querySelectorAll('#tags [role="row"]')]
        .map(element => ({text: element.innerText, selected: element.getAttribute('aria-selected'), ...box(element)})),
      tagLabel: box([...document.querySelectorAll('#tags *')].find(element =>
        element.childElementCount === 0 && element.textContent === 'Topics')),
      tagHelp: box([...document.querySelectorAll('#tags [slot="description"]')].at(-1)),
      focus: document.activeElement?.getAttribute('aria-label') || document.activeElement?.innerText,
      events: window.navigationEvents,
    };
  });
}

async function traceTagKeys(page, query) {
  await page.goto(`${origin}/?${query}&tag-keys`, {waitUntil: 'networkidle'});
  const alpha = page.getByRole('row', {name: /Alpha/});
  const beta = page.getByRole('row', {name: /Beta/});
  const [first, second] = await Promise.all([alpha.boundingBox(), beta.boundingBox()]);
  assert(first && second && first.y === second.y, 'Alpha and Beta share a row');
  const state = () => page.evaluate(() => ({
    focus: document.activeElement.dataset.key,
    selected: window.navigationEvents.filter(([event]) => event === 'selected').map(([, keys]) => keys),
  }));
  await alpha.focus();
  await page.keyboard.down('Enter');
  const enterDown = await state();
  assert.deepEqual(enterDown, {focus: 'Alpha', selected: [['Alpha']]});
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  const enterUp = await state();
  assert.deepEqual(enterUp, enterDown);

  const focus = [];
  for (const [key, expected] of [['ArrowDown', 'Beta'], ['ArrowRight', 'Alpha'], ['ArrowUp', 'Beta'],
    ['ArrowDown', 'Alpha'], ['ArrowLeft', 'Beta']]) {
    await page.keyboard.press(key);
    await page.waitForFunction(value => document.activeElement.dataset.key === value, expected);
    focus.push((await state()).focus);
  }
  return {enterDown, enterUp, focus};
}

try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const report = {upstream: pins.s2, version: browser.version(), dpr: 1, viewport: [640, 560], profiles: {}};
  for (const [name, query, colorScheme, size, hasTouch] of profiles) {
    const context = await browser.newContext({viewport: {width: 640, height: 560}, deviceScaleFactor: 1,
      locale: 'en-US', colorScheme, reducedMotion: 'reduce', hasTouch});
    try {
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${origin}/?${query}&size=${size}`, {waitUntil: 'networkidle'});
      const start = await snapshot(page);
      assert.equal(start.crumbs[0].text, 'Home');
      assert(start.crumbs.length <= 4);
      assert.equal(start.panel.width, 232);
      assert.equal(start.nav.length, 4);
      await page.screenshot({path: join(output, `${name}-idle.png`)});
      const trace = {start, currentCrumbRendered: start.crumbs.at(-1).text === 'Details'};
      if (name === 'narrow') {
        const overflow = page.getByRole('button', {name: 'More items'});
        await overflow.focus();
        await page.keyboard.press('Enter');
        const menu = page.getByRole('menu');
        await menu.waitFor();
        trace.menu = await menu.getByRole('menuitem').allTextContents();
        await page.keyboard.press('Escape');
        await menu.waitFor({state: 'hidden'});
        trace.afterEscape = await snapshot(page);
        const reports = page.getByRole('treegrid').getByRole('row', {name: 'Reports', exact: true});
        await reports.focus();
        await page.keyboard.press('ArrowRight');
        const usage = page.getByRole('treegrid').getByRole('row', {name: 'Usage', exact: true});
        await usage.waitFor();
        await page.keyboard.press('ArrowDown');
        trace.expanded = await snapshot(page);
        await page.screenshot({path: join(output, 'narrow-expanded.png')});
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        trace.route = await snapshot(page);
        assert(trace.route.events.some(([kind, target]) => kind === 'route' && target === '#settings'));
        await page.getByRole('button', {name: 'Collapse side panel'}).click();
        trace.rail = await snapshot(page);
        assert.equal(trace.rail.panel.width, 42);
        await page.screenshot({path: join(output, 'narrow-rail.png')});
        await page.getByRole('button', {name: 'Expand side panel'}).click();
        await usage.waitFor();
        trace.restored = await snapshot(page);
        await page.getByRole('button', {name: /Show all/}).click();
        const beta = page.getByRole('row', {name: /Beta/});
        await beta.focus();
        await page.keyboard.press('Space');
        await page.screenshot({path: join(output, 'narrow-selected.png')});
        await page.keyboard.press('Delete');
        await beta.waitFor({state: 'hidden'});
        trace.removed = await snapshot(page);
        assert(trace.removed.events.some(([kind, keys]) => kind === 'removed' && keys.includes('Beta')));
        await page.screenshot({path: join(output, 'narrow-removed.png')});
        trace.tagKeys = await traceTagKeys(page, `${query}&size=${size}`);
        await page.goto(`${origin}/?${query}&size=${size}&parts`, {waitUntil: 'networkidle'});
        const section = page.getByRole('treegrid', {name: 'Workspace', exact: true});
        await page.screenshot({path: join(output, 'narrow-side-parts.png')});
        const labelOrder = [];
        for (const label of ['Standalone parts', 'Content', 'Activity', 'Auxiliary item']) {
          const child = section.getByText(label, {exact: true});
          await child.waitFor();
          const measured = await child.evaluate(element => {
            const textRange = document.createRange();
            textRange.selectNodeContents(element);
            const {y, height} = textRange.getBoundingClientRect();
            return {label: element.textContent, y, height};
          });
          assert(measured.height > 0, label + ' has a visible line box');
          labelOrder.push(measured);
        }
        const link = section.getByRole('link', {name: 'Activity', exact: true});
        const {height} = await link.boundingBox();
        await link.click();
        const routes = await page.evaluate(() => window.navigationEvents.filter(([kind]) => kind === 'route').map(([, target]) => target));
        trace.sideParts = {labels: labelOrder.sort((a, b) => a.y - b.y).map(({label}) => label), height, routes};
      }
      assert.deepEqual(errors, []);
      report.profiles[name] = trace;
    } finally {
      await context.close();
    }
  }
  await writeFile(join(output, 'reference.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Compared pinned S2 navigation states in Chromium ${report.version}.`);
} finally {
  await browser?.close();
  server.close();
}
