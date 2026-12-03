import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {PNG} from 'pngjs';
import {resizeTrace} from './tables-resize.mjs';

const [output, mode] = process.argv.slice(2);
assert(output && (!mode || mode === '--resize-only'),
  'Usage: node reference/tables-capture.mjs <output-directory> [--resize-only]');
const dir = fileURLToPath(new URL('.', import.meta.url));
const json = async path => JSON.parse(await readFile(join(dir, path), 'utf8'));
const {s2} = await json('../research/upstreams.json');
const lock = (await json('package-lock.json')).packages;
assert.equal(lock['node_modules/' + s2.name].integrity, s2.integrity);
for (const [name, version, revision] of [
  [s2.name, s2.version, s2.commit],
  ['react-aria', '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-stately', '3.51.0', '1abc52dd5ad238143f168912963ff3ad932547a4'],
]) {
  const installed = await json('node_modules/' + name + '/package.json');
  assert.equal(lock['node_modules/' + name].version, version);
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, revision);
}

await mkdir(output, {recursive: true});
const result = await build({absWorkingDir: dir, entryPoints: ['tables-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141'});
const assets = new Map(result.outputFiles.map(file => [basename(file.path), file.contents]));
const server = createServer((request, response) => {
  const name = new URL(request.url, 'http://localhost').pathname.slice(1);
  if (!name) {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
      '<!doctype html><html lang="en-US"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<link rel="stylesheet" href="/tables-fixture.css">' +
      '<div id="app"></div><script type="module" src="/tables-fixture.js"></script>');
  } else if (assets.has(name)) {
    response.writeHead(200, {'Content-Type': name.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(assets.get(name));
  } else response.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;

async function open(theme, coarse, query = '') {
  const page = await browser.newPage({viewport: {width: 740, height: 470}, deviceScaleFactor: 1,
    colorScheme: theme, reducedMotion: 'reduce', locale: 'en-US', hasTouch: coarse, isMobile: coarse});
  page.setDefaultTimeout(4500);
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  page.on('pageerror', error => console.error(error));
  await page.goto(origin + '/?theme=' + theme + query);
  const grid = page.getByRole('grid', {name: 'Inventory'});
  const tree = page.getByRole('treegrid', {name: 'Folders'});
  await grid.getByRole('row').filter({hasText: 'Alpha'}).waitFor();
  await tree.getByRole('row').filter({hasText: 'Documents'}).waitFor();
  return {page, grid, tree};
}

const logicalRow = (root, key) => root.locator('[role=row][data-key=' + JSON.stringify(key) + ']');
async function capture(page, name, coarse) {
  const png = PNG.sync.read(await page.screenshot({path: join(output, name + '.png'), animations: 'disabled'}));
  assert.equal(png.width, 740);
  assert.equal(png.height, 470);
  const points = {'table-frame': [150, 20], 'table-header': [140, 30],
    'table-row0': [140, coarse ? 78 : 60], 'table-row1': [140, coarse ? 128 : 100],
    'tree-row0': [700, 22], 'tree-row1': [700, coarse ? 72 : 62]};
  const samples = Object.fromEntries(Object.entries(points).map(([key, [x, y]]) => {
    const index = (y * png.width + x) * 4;
    return [key, '#' + png.data.subarray(index, index + 3).toString('hex')];
  }));
  const geometry = await page.evaluate(() => {
    const table = document.querySelector('[role=grid]');
    const tree = document.querySelector('[role=treegrid]');
    const properties = element => ({width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height});
    return {table: properties(table), tree: properties(tree), header: properties(table.querySelector('[role=columnheader][data-key="c0"]')),
      row: properties(table.querySelector('[role=row][data-key]')), treeRow: properties(tree.querySelector('[role=row][data-key]')),
      pointerFine: matchMedia('(hover: hover) and (pointer: fine)').matches};
  });
  return {samples, geometry};
}

async function profile(theme, coarse) {
  const {page, grid, tree} = await open(theme, coarse);
  const prefix = theme + '-' + (coarse ? 'coarse' : 'fine');
  const idle = await capture(page, prefix + '-idle', coarse);
  assert.equal(idle.geometry.pointerFine, !coarse);
  const row = logicalRow(grid, 'r0');
  await page.mouse.move(125, coarse ? 81 : 71);
  const hovered = await capture(page, prefix + '-hovered', coarse);
  await page.mouse.down();
  const pressed = await capture(page, prefix + '-pressed', coarse);
  await page.mouse.move(726, 299);
  await page.mouse.up();
  assert.equal(await row.getAttribute('aria-selected'), 'false');
  await row.locator('label').first().click();
  assert.equal(await row.getAttribute('aria-selected'), 'true');
  await page.mouse.move(726, 299);
  const selected = await capture(page, prefix + '-selected', coarse);
  await logicalRow(tree, 'docs').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await logicalRow(tree, 'docs').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  assert.equal(await logicalRow(tree, 'reports').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('ArrowDown');
  const expanded = await capture(page, prefix + '-expanded', coarse);
  const focused = await page.evaluate(() => document.activeElement.closest('[role=row]')?.getAttribute('data-key'));
  assert.equal(focused, 'year');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await logicalRow(tree, 'reports').getAttribute('aria-expanded'), 'false');
  const events = await page.evaluate(() => window.fixtureEvents);
  await page.close();
  return {idle, hovered, pressed, selected, expanded, events};
}

async function interactions() {
  const {page, grid} = await open('light', false);
  const name = grid.getByRole('columnheader', {name: /Name/});
  const control = name.getByRole('button').first();
  await control.click();
  await page.getByRole('menuitem', {name: /descending/i}).click();
  assert.equal(await name.getAttribute('aria-sort'), 'descending');
  const sorted = await capture(page, 'sort-input', false);
  const row = logicalRow(grid, 'r7');
  await row.hover({position: {x: 145, y: 10}});
  await row.getByRole('button', {name: 'Edit quantity'}).click();
  const field = page.getByRole('textbox', {name: 'Quantity'});
  await field.waitFor();
  const editing = await capture(page, 'editing', false);
  const selection = await field.evaluate(el => [el.selectionStart, el.selectionEnd]);
  assert.deepEqual(selection, [0, 8]);
  await page.keyboard.press('Escape');
  await field.waitFor({state: 'hidden'});
  await row.getByRole('button', {name: 'Edit quantity'}).click();
  await field.fill('9');
  await page.keyboard.press('Enter');
  await field.waitFor({state: 'hidden'});
  const events = await page.evaluate(() => window.fixtureEvents);
  assert(events.some(event => event[0] === 'edit-submit' && event[1] === 'r7' && event[3] === '9'));
  await page.close();
  return {sorted, editing, selection, events};
}

async function parts() {
  const {page, grid, tree} = await open('light', false, '&parts');
  try {
    const summary = grid.getByText('Summary', {exact: true});
    await summary.scrollIntoViewIfNeeded();
    assert(await summary.isVisible());
    const cellSelector = '[role="gridcell"], [role="rowheader"], td, th';
    const index = await summary.evaluate((element, selector) => {
      const cell = element.closest(selector);
      return [...cell.closest('[role="row"], tr').querySelectorAll(selector)].indexOf(cell);
    }, cellSelector);
    assert(index >= 0, 'Summary is inside a footer cell');
    const cell = logicalRow(grid, 'footer').locator(cellSelector).nth(index);
    const bounds = () => cell.evaluate(element => {
      const {x, y, width, height} = element.getBoundingClientRect();
      return [x, y, width, height];
    });
    const footer = {text: await cell.innerText(), bounds: await bounds()};
    await capture(page, 'table-footer-part', false);
    await page.evaluate(() => window.setFooterText(''));
    await summary.waitFor({state: 'detached'});
    assert.deepEqual(await bounds(), footer.bounds);
    await capture(page, 'table-footer-empty', false);
    const progress = tree.getByRole('progressbar', {includeHidden: true});
    await progress.waitFor({state: 'visible'});
    await page.waitForFunction(() => window.fixtureEvents.some(([kind]) => kind === 'tree-pending-sentinel'));
    const requests = () => page.evaluate(() => window.fixtureEvents.filter(([kind]) => kind === 'tree-load').length);
    const pendingRequests = await requests();
    await capture(page, 'tree-loader-part', false);
    await page.evaluate(() => window.finishTreeLoad());
    const loaded = logicalRow(tree, 'loaded');
    await loaded.waitFor();
    return {footer, treeLoader: {
      pendingRequests, requests: await requests(), loaded: await loaded.textContent(),
    }, pendingSentinelObserved: await page.evaluate(() =>
      window.fixtureEvents.some(([kind]) => kind === 'tree-pending-sentinel'))};
  } finally {
    await page.close();
  }
}

try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  if (mode === '--resize-only') {
    const traces = await resizeTrace(open);
    await writeFile(join(output, 'browser-resize.json'), JSON.stringify({upstream: s2, chromium: browser.version(), traces}, null, 2) + '\n');
    console.log('Pinned table resize trace recorded');
  } else {
    const profiles = {};
    for (const theme of ['light', 'dark']) {
      for (const coarse of [false, true]) profiles[theme + '-' + (coarse ? 'coarse' : 'fine')] = await profile(theme, coarse);
    }
    await writeFile(join(output, 'browser.json'), JSON.stringify({upstream: s2, chromium: browser.version(), profiles,
      interaction: await interactions(), parts: await parts()}, null, 2) + '\n');
    console.log('Pinned table and tree reference assertions passed');
  }
} finally {
  await browser?.close();
  server.close();
}
