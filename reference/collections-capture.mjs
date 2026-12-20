import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {PNG} from 'pngjs';
import {captureRowHeights} from './collections-row-heights.mjs';
import {captureLoading} from './collections-loading.mjs';
import {captureGridSemantics} from './collections-grid-semantics.mjs';
import {captureTypeahead} from './collections-typeahead.mjs';
import {captureTabEntry} from './collections-tab-entry.mjs';
import {captureCheckboxEntry} from './collections-checkbox-entry.mjs';
import {listenLoopback} from './listen-loopback.mjs';

const [output, scenario] = process.argv.slice(2);
const windowsGrid = scenario === '--grid-uia';
assert(output && (!scenario || windowsGrid || ['--row-heights', '--loading', '--grid-semantics', '--typeahead', '--tab-entry', '--checkbox-entry'].includes(scenario)),
  'Usage: node reference/collections-capture.mjs <output-directory> [--row-heights|--loading|--grid-semantics|--grid-uia|--typeahead|--tab-entry|--checkbox-entry]');
if (windowsGrid) assert.equal(process.platform, 'win32', 'UI Automation requires Windows');
const dir = fileURLToPath(new URL('.', import.meta.url));
const json = async path => JSON.parse(await readFile(join(dir, path), 'utf8'));
const {s2} = await json('../research/upstreams.json');
const lock = (await json('package-lock.json')).packages;
for (const [name, version, revision] of [
  [s2.name, s2.version, s2.commit],
  ['react-aria', '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-stately', '3.51.0', '1abc52dd5ad238143f168912963ff3ad932547a4']
]) {
  assert.equal(lock['node_modules/' + name].version, version);
  const installed = await json('node_modules/' + name + '/package.json');
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, revision);
}
assert.equal(lock['node_modules/' + s2.name].integrity, s2.integrity);
const {outputFiles} = await build({
  absWorkingDir: dir, entryPoints: ['collections.jsx'], outdir: output, bundle: true, write: false,
  format: 'esm', define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141'
});
const files = new Map(outputFiles.map(file => [basename(file.path), file.contents]));
const server = createServer((request, response) => {
  const name = new URL(request.url, 'http://localhost').pathname.slice(1);
  if (!name) {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
      '<!doctype html><html lang="en-US"><meta charset="utf-8">' +
      '<link rel="stylesheet" href="/collections.css"><style>' +
      'body{margin:0;font-family:Arial,sans-serif} #subject{position:absolute;left:0;top:32px}' +
      '#subject *{font-family:Arial,sans-serif!important} #after{position:absolute;top:200px;left:0}' +
      '</style><div id="app"></div><script type="module" src="/collections.js"></script>');
  } else if (files.has(name)) {
    response.writeHead(200, {'Content-Type': name.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(files.get(name));
  } else response.writeHead(404).end();
});
const origin = await listenLoopback(server);
let browser;

const samples = {edge: [100, 0], surface: [300, 12], separator: [300, 40],
  focus: [300, 1], firstRow: [300, 20], secondRow: [300, 60], thirdRow: [300, 100]};
const hexPixel = (png, [x, y]) => '#' +
  png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3).toString('hex');

async function run(page, query, theme, name, body) {
  await page.goto(origin + '/?' + query);
  const root = page.locator('#subject');
  const grid = root.getByRole('grid');
  await grid.waitFor();
  const row = id => grid.locator('[role=row][data-key=' + JSON.stringify(id) + ']');
  const key = shortcut => page.keyboard.press(shortcut);
  const trace = {};
  const state = () => grid.evaluate((element, compareModel) => {
    const rows = [...element.querySelectorAll('[role=row][data-key]')];
    return {focus: document.activeElement?.closest('[role=row]')?.getAttribute('data-key') ?? '',
      selected: rows.filter(row => row.getAttribute('aria-selected') === 'true')
        .map(row => row.getAttribute('data-key')).sort(),
      actions: window.fixtureEvents.filter(([kind]) => kind === 'action').map(([, id]) => id),
      scrollTop: element.scrollTop, realized: rows.length,
      ...(compareModel && {visibleKeys: rows.map(row => [+row.getAttribute('aria-rowindex'), row.dataset.key])})};
  }, name === 'mutations');
  const record = async step => { trace[step] = await state(); };
  const capture = async step => {
    await record(step);
    const png = PNG.sync.read(await root.screenshot({path: join(output, theme + '-' + name + '-' + step + '.png')}));
    trace[step].pixels = Object.fromEntries(Object.entries(samples).map(([label, point]) =>
      [label, hexPixel(png, point)]));
  };
  const tabIn = async () => {
    await page.locator('#before').focus();
    await key('Tab');
  };
  const waitForRowInView = async id => page.waitForFunction(key => {
    const list = document.querySelector('#subject [role=grid]');
    const row = [...list.querySelectorAll('[role=row][data-key]')].find(row => row.dataset.key === key);
    if (!row) return false;
    const start = list.getBoundingClientRect().top + list.clientTop;
    const bounds = row.getBoundingClientRect();
    return bounds.top >= start - 0.25 && bounds.bottom <= start + list.clientHeight + 0.25;
  }, id);
  await body({root, grid, row, key, record, capture, tabIn, waitForRowInView});
  return trace;
}

async function captureStates() {
  const all = {chromium: browser.version(), samples, themes: {}};
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({viewport: {width: 420, height: 240}, deviceScaleFactor: 1,
      colorScheme: theme, locale: 'en-US'});
    page.setDefaultTimeout(8000);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const checkbox = await run(page, 'action', theme, 'checkbox', async ({row, key, record, capture, tabIn, waitForRowInView}) => {
      await page.mouse.move(400, 230);
      await capture('idle');
      await row('a').hover({position: {x: 130, y: 20}});
      await capture('hover');
      await page.mouse.down();
      await capture('pressed');
      await page.mouse.move(400, 230);
      await page.mouse.up();
      await record('cancelled');
      await row('a').click({position: {x: 130, y: 20}});
      await record('primary-action');
      const checkbox = row('a').locator('label');
      await checkbox.hover();
      await page.mouse.down();
      await row('a').hover({position: {x: 130, y: 20}});
      await page.mouse.up();
      await record('checkbox-cancelled');
      await checkbox.click();
      await page.mouse.move(400, 230);
      await capture('checked');
      await row('c').click({position: {x: 130, y: 20}, modifiers: ['Shift']});
      await record('pointer-range');
      await key('Home');
      await capture('keyboard-focus');
      await key('Enter');
      await record('enter-with-selection');
      await key('Escape');
      await row('b').click({position: {x: 130, y: 20}, force: true});
      await record('disabled');
      await tabIn();
      await key('ArrowDown');
      await record('skip-disabled');
      await key('Space');
      await record('space');
      await key('Shift+ArrowDown');
      await waitForRowInView('d');
      await record('keyboard-range');
      await key('Control+a');
      await record('select-all');
      await key('Escape');
      await key('e');
      await waitForRowInView('e');
      await record('typeahead');
      await key('End');
      await waitForRowInView('f');
      await record('end');
      await key('Tab');
      await record('tab-out');
    });
    const highlight = await run(page, 'style=highlight&action', theme, 'highlight',
      async ({row, key, capture, record, tabIn}) => {
        await tabIn();
        await record('enter');
        await key('ArrowDown');
        await capture('arrow-selection');
        await row('a').dblclick({position: {x: 130, y: 20}});
        await page.mouse.move(400, 230);
        await capture('double-action');
        await row('c').click({position: {x: 130, y: 20}, modifiers: ['Control']});
        await record('modifier-selection');
      });
    const single = await run(page, 'mode=single', theme, 'single', async ({row, record}) => {
      await row('a').click({position: {x: 130, y: 20}});
      await record('single-selected');
      await row('c').click({position: {x: 130, y: 20}});
      await record('single-replaced');
      await row('c').click({position: {x: 130, y: 20}});
      await record('single-cleared');
    });
    const none = await run(page, 'mode=none&action', theme, 'none', async ({row, record}) => {
      await row('a').click({position: {x: 130, y: 20}});
      await record('action-only');
    });
    const mutations = await run(page, '', theme, 'mutations', async ({row, record}) => {
      await row('a').locator('label').click();
      await row('c').locator('label').click();
      await record('before');
      await page.evaluate(() => window.reorderFixtureRows(['c', 'a', 'b', 'd', 'e', 'f']));
      await page.waitForFunction(() => document.querySelector('#subject [role=row][data-key="c"]')
        ?.getAttribute('aria-rowindex') === '1');
      await record('reordered');
      await page.evaluate(() => window.removeFixtureRow('c'));
      await row('c').waitFor({state: 'detached'});
      await record('removed');
    });
    const large = await run(page, 'count=10000', theme, 'large', async ({key, record, tabIn, waitForRowInView}) => {
      await tabIn();
      await record('first');
      await key('End');
      await waitForRowInView('row-9999');
      await record('last');
    });
    const empty = await run(page, 'count=0', theme, 'empty', async ({grid, capture}) => {
      await grid.getByText('No files').waitFor();
      await capture('empty');
    });
    const loading = await run(page, 'count=0&loading', theme, 'loading', async ({grid, capture}) => {
      await grid.getByRole('progressbar').waitFor();
      await capture('loading');
    });
    all.themes[theme] = {checkbox, highlight, single, none, mutations, large, empty, loading};
    await page.close();
  }
  await writeFile(join(output, 'collections-browser.json'), JSON.stringify(all, null, 2) + '\n');
}

try {
  await mkdir(output, {recursive: true});
  const args = ['--force-color-profile=srgb', '--disable-gpu'];
  if (windowsGrid) args.push('--force-renderer-accessibility');
  browser = await chromium.launch({headless: !windowsGrid, args});
  if (scenario === '--row-heights') await captureRowHeights(browser, origin, output);
  else if (scenario === '--typeahead') await captureTypeahead(browser, origin, output);
  else if (scenario === '--tab-entry') await captureTabEntry(browser, origin, output);
  else if (scenario === '--checkbox-entry') await captureCheckboxEntry(browser, origin, output);
  else if (scenario === '--loading') await captureLoading(browser, origin, output);
  else if (scenario === '--grid-semantics' || windowsGrid) await captureGridSemantics(browser, origin, output, windowsGrid);
  else await captureStates();
} finally {
  await browser?.close();
  server.close();
}
