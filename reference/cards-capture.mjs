import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {PNG} from 'pngjs';

const [output, mode] = process.argv.slice(2);
assert(output, 'Usage: node reference/cards-capture.mjs <output-directory> [--reflow]');
const dir = fileURLToPath(new URL('.', import.meta.url));
const json = async path => JSON.parse(await readFile(join(dir, path), 'utf8'));
const {s2} = await json('../research/upstreams.json');
const {packages} = await json('package-lock.json');
assert.equal(packages['node_modules/' + s2.name].integrity, s2.integrity);
for (const [name, version, revision] of [
  [s2.name, s2.version, s2.commit],
  ['react-aria', '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-stately', '3.51.0', '1abc52dd5ad238143f168912963ff3ad932547a4'],
]) {
  assert.equal(packages['node_modules/' + name].version, version);
  const installed = await json('node_modules/' + name + '/package.json');
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, revision);
}
const {outputFiles} = await build({absWorkingDir: dir, entryPoints: ['cards-fixture.jsx'],
  bundle: true, write: false, outdir: output, format: 'esm', target: 'chrome141',
  define: {'process.env.NODE_ENV': '"production"'}});
const files = new Map(outputFiles.map(file => [basename(file.path), file.contents]));
const server = createServer((request, response) => {
  const name = new URL(request.url, 'http://localhost').pathname.slice(1);
  if (!name) {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(`<!doctype html>
      <html lang="en-US"><meta charset="utf-8"><link rel="stylesheet" href="/cards-fixture.css">
      <style>body{margin:0} #subject *{font-family:Arial,sans-serif!important}.matrix{
      padding:8px;display:grid;grid-template-columns:repeat(5,240px);column-gap:8px;align-items:start}
      [id=subject]{margin:8px}</style><div id="app"></div><script type="module" src="/cards-fixture.js"></script>`);
  } else if (files.has(name)) {
    response.writeHead(200, {'Content-Type': name.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(files.get(name));
  } else response.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;

async function load(page, query) {
  await page.goto(origin + '/?' + query);
  const subject = page.locator('#subject');
  await subject.waitFor();
  return subject;
}

function describe(el) {
  const rect = el.getBoundingClientRect();
  const css = getComputedStyle(el);
  return {width: Math.round(rect.width), height: Math.round(rect.height), x: Math.round(rect.x), y: Math.round(rect.y),
    background: css.backgroundColor, border: css.borderColor, radius: css.borderRadius,
    padding: css.padding, shadow: css.boxShadow, outline: css.outline, transform: css.transform,
    duration: css.transitionDuration, easing: css.transitionTimingFunction};
}

async function trace(page, root, role, filename, run) {
  const state = {};
  const item = id => root.locator(`${role}[data-key="${id}"]`);
  const key = shortcut => page.keyboard.press(shortcut);
  const tabIn = async () => { await page.locator('#before').focus(); await key('Tab'); };
  const log = async (name, id, screenshot) => {
    state[name] = await root.evaluate((element, role) => {
      const events = window.cardsEvents.slice();
      const visibleSelected = [...element.querySelectorAll(role + '[aria-selected=true]')].map(el => el.dataset.key).sort();
      const lastSelection = events.findLast(([kind]) => kind === 'selection')?.[1];
      return {focus: document.activeElement?.closest(role)?.getAttribute('data-key') ?? '',
        active: document.activeElement?.getAttribute('aria-label') ?? '',
        selected: Array.isArray(lastSelection) ? lastSelection : visibleSelected, visibleSelected, events};
    }, role);
    if (id) state[name].visual = await item(id).evaluate(describe);
    if (screenshot) {
      const png = PNG.sync.read(await root.screenshot({path: join(output, filename + '-' + name + '.png')}));
      if (id) {
        const rootBox = await root.boundingBox();
        const {x, y, width} = state[name].visual;
        const sample = (dx, dy) => {
          const offset = ((y - Math.round(rootBox.y) + dy) * png.width + x - Math.round(rootBox.x) + dx) * 4;
          return '#' + png.data.subarray(offset, offset + 3).toString('hex');
        };
        state[name].sample = sample(12, 40);
        state[name].edge = sample(Math.floor(width / 2), 1);
        state[name].ring = sample(-3, 56);
      }
    }
  };
  await run(item, key, tabIn, log);
  return state;
}

async function measured(page, waterfall) {
  const root = await load(page, 'scene=measured' + (waterfall ? '&waterfall' : ''));
  const grid = root.getByRole('grid');
  const capture = async name => {
    await page.waitForFunction(() => document.querySelector('[data-key="a"] img')?.complete);
    // Let image decode, ResizeObserver and the queued virtualizer commit settle.
    await page.waitForTimeout(180);
    await root.screenshot({path: join(output, `reflow-${waterfall ? 'waterfall' : 'grid'}-${name}.png`)});
    return grid.evaluate(el => {
      const origin = el.getBoundingClientRect();
      const rounded = value => Math.round(value * 100) / 100;
      return {width: origin.width, height: origin.height, scroll: el.scrollTop, extent: el.scrollHeight,
        focus: document.activeElement?.closest('[role=row]')?.dataset.key ?? '',
        selected: window.cardsEvents.findLast(event => event[0] === 'selection')?.[1] ?? [],
        rows: Object.fromEntries([...el.querySelectorAll('[role=row][data-key]')].map(row => {
          const rect = row.getBoundingClientRect();
          const title = row.querySelector('.measured-title');
          const child = row.querySelector('.intrinsic');
          return [row.dataset.key, {x: rounded(rect.x - origin.x), y: rounded(rect.y - origin.y + el.scrollTop),
            width: rounded(rect.width), height: rounded(rect.height), natural: child?.offsetHeight + 2,
            imageHeight: row.querySelector('img')?.naturalHeight,
            titleLines: (title?.offsetHeight - 24) / 18}];
        }))};
    });
  };
  await page.locator('#before').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  const initial = await capture('initial');
  await root.evaluate(el => el.style.width = '508px');
  const narrow = await capture('narrow');
  await page.keyboard.press('ArrowDown');
  const arrow = await capture('arrow');
  await grid.evaluate(el => el.scrollTop = 88);
  const beforeImage = await capture('before-image');
  await page.evaluate(() => window.loadMeasuredImage());
  const afterImage = await capture('after-image');
  await grid.evaluate(el => el.scrollTop = 0);
  await root.evaluate(el => el.style.width = '688px');
  const wide = await capture('wide');
  await page.keyboard.press('ArrowDown');
  const wideArrow = await capture('wide-arrow');
  return {initial, narrow, arrow, beforeImage, afterImage, wide, wideArrow};
}

async function captureCards(results) {
  results.themes = {};
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({viewport: {width: 1280, height: 920}, deviceScaleFactor: 1,
      colorScheme: theme, locale: 'en-US'});
    page.setDefaultTimeout(6000);
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const matrix = await load(page, 'scene=matrix');
    await matrix.locator('img').last().waitFor();
    await page.waitForFunction(() => [...document.images].every(image => image.complete && image.naturalWidth));
    const matrixBox = await matrix.boundingBox();
    const image = PNG.sync.read(await matrix.screenshot({path: join(output, theme + '-matrix.png')}));
    const recipePixels = [100, 350, 600, 850, 1100].map(x => {
      const offset = ((56 - Math.round(matrixBox.y)) * image.width + x - Math.round(matrixBox.x)) * 4;
      return '#' + image.data.subarray(offset, offset + 3).toString('hex');
    });
    const recipes = {};
    for (const id of ['card', 'asset', 'product', 'user', 'collection']) {
      const card = matrix.locator('#' + id);
      recipes[id] = {card: await card.evaluate(describe),
        preview: await card.locator('[slot=preview]').first().evaluate(describe),
        images: await Promise.all((await card.locator('img').all()).map(image => image.evaluate(describe)))};
    }
    const group = await load(page, 'scene=boxes&multiple');
    const options = await trace(page, group, '[role=option]', theme + '-boxes', async (item, key, tabIn, log) => {
      await log('idle', 'a', true);
      await item('a').hover();
      await page.waitForTimeout(180);
      await log('hover', 'a', true);
      await page.mouse.down();
      await page.waitForTimeout(180);
      await log('pressed', 'a', true);
      await page.mouse.move(800, 40);
      await page.mouse.up();
      await log('cancelled', 'a');
      await tabIn();
      await page.waitForTimeout(180);
      await log('tab', 'a', true);
      await key('ArrowRight'); await log('right');
      await key('Space'); await page.waitForTimeout(180); await log('space', 'c', true);
      await key('Shift+ArrowDown'); await log('range');
      await key('Home'); await key('e'); await log('typeahead');
      await key('Control+a'); await log('all');
      await log('disabled', 'b', true);
    });
    const horizontal = await load(page, 'scene=boxes&horizontal');
    const single = await trace(page, horizontal, '[role=option]', theme + '-horizontal', async (item, key, tabIn, log) => {
      await log('idle', 'a', true);
      await tabIn();
      await key('Enter'); await log('enter');
      await key('ArrowDown'); await log('down');
      await key('Space'); await log('space');
      await item('c').click(); await log('reclick');
    });
    const grid = await load(page, 'scene=grid');
    const cards = await trace(page, grid, '[role=row]', theme + '-grid', async (item, key, tabIn, log) => {
      await log('idle', 'a', true);
      await item('a').getByRole('button', {name: 'Card details'}).click(); await log('nested');
      await item('a').click({position: {x: 90, y: 80}}); await log('primary');
      await item('a').locator('label').click(); await page.waitForTimeout(180); await log('checkbox', 'a', true);
      await tabIn(); await key('Home'); await page.waitForTimeout(180); await log('focus', 'a', true);
      await key('ArrowRight'); await log('right');
      await key('Shift+ArrowDown'); await log('range');
      await page.evaluate(() => window.reorderCards()); await log('reorder');
      await grid.evaluate(element => element.style.width = '384px');
      await grid.getByRole('grid').evaluate(element => element.scrollTop = 0);
      await page.waitForTimeout(180); await log('narrow', 'a');
    });
    const highlight = await trace(page, await load(page, 'scene=grid&highlight'), '[role=row]',
      theme + '-highlight', async (item, key, tabIn, log) => {
        await tabIn(); await log('tab', 'a', true);
        await key('ArrowRight'); await log('right');
        await item('c').dblclick({position: {x: 90, y: 80}}); await log('double');
        await key('Escape'); await log('escape');
      });
    const waterfall = await load(page, 'scene=grid&waterfall');
    const waterfalls = await trace(page, waterfall, '[role=row]', theme + '-waterfall', async (item, key, tabIn, log) => {
      await page.waitForFunction(() => document.querySelector('#subject [data-key="a"] img')?.complete);
      await page.waitForTimeout(200);
      await log('first', 'a', true);
      await log('second', 'b');
      await tabIn(); await key('End'); await log('end', 'h');
    });
    const spatial = await load(page, 'scene=spatial-waterfall');
    const waterfallSpatial = await trace(page, spatial, '[role=row]', theme + '-waterfall-spatial', async (item, key, tabIn, log) => {
      const expected = {a: [0, 0, 100], b: [300, 0, 300], c: [0, 116, 100], d: [0, 232, 100]};
      const waitForGeometry = async keys => page.waitForFunction(({keys, expected}) => {
        const first = document.querySelector('[data-key="a"]')?.getBoundingClientRect();
        return first && keys.every(id => {
          const rect = document.querySelector(`[data-key="${id}"]`)?.getBoundingClientRect();
          const [x, y, height] = expected[id];
          return rect && Math.round(rect.x - first.x) === x && Math.round(rect.y - first.y) === y &&
            Math.round(rect.height) === height && Math.round(rect.width) === 280;
        });
      }, {keys, expected});
      await waitForGeometry(['a', 'b', 'c']);
      // Append d after measurement so the virtualizer places it in the already-shorter column.
      await page.evaluate(() => window.appendWaterfallCard());
      await waitForGeometry(Object.keys(expected));
      for (const id of Object.keys(expected)) await log(id, id);
      await tabIn(); await key('Space'); await log('anchor');
      await key('Shift+ArrowDown'); await log('range');
      await key('Shift+ArrowUp'); await log('contract');
      await key('Shift+ArrowDown'); await key('ArrowRight'); await log('right');
      await key('ArrowLeft'); await log('left');
    });
    for (const [step, focus, selected] of [
      ['anchor', 'a', ['a']], ['range', 'c', ['a', 'c']], ['contract', 'a', ['a']],
      ['right', 'b', ['a', 'c']], ['left', 'a', ['a', 'c']],
    ]) {
      assert.equal(waterfallSpatial[step].focus, focus, `spatial waterfall ${step} focus`);
      assert.deepEqual(waterfallSpatial[step].selected, selected, `spatial waterfall ${step} selection`);
    }
    await page.emulateMedia({reducedMotion: 'reduce'});
    const reduced = await trace(page, await load(page, 'scene=boxes&multiple'), '[role=option]',
      theme + '-reduced', async (item, key, tabIn, log) => {
        await log('idle', 'a');
        await item('a').hover(); await page.mouse.down();
        await page.waitForTimeout(180); await log('press', 'a');
        await page.mouse.up();
      });
    results.themes[theme] = {recipes, recipePixels, options, single, cards, highlight, waterfalls, waterfallSpatial, reduced};
    await page.close();
  }
  await writeFile(join(output, 'cards-browser.json'), JSON.stringify(results, null, 2) + '\n');
  console.log('Captured Cards and SelectBox reference in both schemes.');
}

try {
  await mkdir(output, {recursive: true});
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const results = {chromium: browser.version(), viewport: [1280, 920], dpr: 1};
  if (mode === '--reflow') {
    const page = await browser.newPage({viewport: {width: 1280, height: 920}, deviceScaleFactor: 1});
    results.grid = await measured(page, false);
    results.waterfall = await measured(page, true);
    await writeFile(join(output, 'cards-reflow-browser.json'), JSON.stringify(results, null, 2) + '\n');
  } else {
    await captureCards(results);
  }
} finally {
  if (browser) await browser.close();
  server.close();
}
