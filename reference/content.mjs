import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {platform, release} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.argv[2] ?? reference);
const output = resolve(process.argv[3] ?? join(reference, 'artifacts/content'));
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const {PNG} = load('pngjs');
const pins = JSON.parse(await readFile(join(reference, '../research/upstreams.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(dependencies, 'package-lock.json'), 'utf8'));
const installed = JSON.parse(await readFile(join(dependencies, 'node_modules', pins.s2.name, 'package.json'), 'utf8'));
const packageLock = lock.packages['node_modules/' + pins.s2.name];
assert.equal(packageLock.version, pins.s2.version);
assert.equal(packageLock.integrity, pins.s2.integrity);
assert.equal(installed.gitHead, pins.s2.commit);

const {outputFiles} = await build({
  absWorkingDir: reference, entryPoints: ['content-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', nodePaths: [join(dependencies, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141',
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8"><link rel="stylesheet" href="/content-fixture.css"><div id="app"></div><script type="module" src="/content-fixture.js"></script></html>';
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

function sample(image, x, y) {
  const start = (Math.floor(y) * image.width + Math.floor(x)) * 4;
  return [...image.data.subarray(start, start + 4)];
}

try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const results = {upstream: pins.s2, os: platform(), release: release(), browser: browser.version(), profiles: {}};
  for (const theme of ['light', 'dark']) {
    for (const density of ['fine', 'coarse']) {
      const name = theme + '-' + density;
      const context = await browser.newContext({
        viewport: {width: 640, height: 820}, deviceScaleFactor: 1, locale: 'en-US',
        colorScheme: theme, reducedMotion: 'reduce', hasTouch: density === 'coarse',
      });
      try {
        await context.route('**/*', route =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin, {waitUntil: 'networkidle'});
        await page.locator('#footer').waitFor();
        const metrics = await page.evaluate(() => {
          const get = id => document.getElementById(id);
          const rect = el => {
            const {x, y, width, height} = el.getBoundingClientRect();
            return {x, y, width, height};
          };
          const font = el => {
            const css = getComputedStyle(el);
            return {family: css.fontFamily, size: parseFloat(css.fontSize), line: parseFloat(css.lineHeight), weight: Number(css.fontWeight)};
          };
          const describe = id => {
            const el = get(id);
            return {tag: el.localName, text: el.textContent, rect: rect(el), font: font(el),
              scrollWidth: el.scrollWidth, overflow: getComputedStyle(el).textOverflow};
          };
          const baseline = id => {
            const row = get(id);
            return {row: rect(row), icon: rect(row.querySelector('.graphic')), marker: rect(row.querySelector('.baseline-mark')), font: font(row)};
          };
          const value = id => {
            const root = get(id);
            const value = root.lastElementChild;
            const label = root.children.length === 2 ? root.firstElementChild : null;
            return {label: label?.textContent ?? '', value: value.textContent, labelRect: label && rect(label),
              valueRect: rect(value), labelColor: label && getComputedStyle(label.firstElementChild).color,
              valueColor: getComputedStyle(value).color, font: font(value)};
          };
          const surface = id => {
            const el = get(id);
            const css = getComputedStyle(el);
            return {rect: rect(el), color: css.backgroundColor, backdrop: css.getPropertyValue('--s2-container-bg').trim(),
              scheme: css.colorScheme, lang: el.lang, direction: el.dir};
          };
          const flow = [...document.querySelectorAll('[data-flow-case]')].map(el => {
            const bounds = rect(el);
            const relative = ({x, y, width, height}) =>
              ({x: x - bounds.x, y: y - bounds.y, width, height});
            return {
              name: el.dataset.flowCase, box: relative(bounds), font: font(el),
              children: [...el.children].map(child => relative(rect(child))),
              fragments: [...el.children].map(child => [...child.getClientRects()].map(relative)),
            };
          });
          return {
            flow,
            dpr: devicePixelRatio, fine: matchMedia('(pointer: fine)').matches,
            header: describe('header'), footer: describe('footer'),
            content: {tag: get('content').localName, slot: get('content').slot, rect: rect(get('content')),
              children: [...get('content').children].map(child => child.textContent)},
            hiddenText: ['hidden-text', 'hidden-heading', 'hidden-keyboard'].map(id => Boolean(get(id))),
            heading: describe('heading'), defaultHeading: describe('heading-default'),
            headingScale: [1, 2, 3, 4, 5, 6].map(level => font(get('heading-scale-' + level)).size),
            wrap: describe('wrap'), elide: describe('elide'), keyboard: describe('keyboard'),
            inert: get('skeleton').hasAttribute('inert'),
            baselines: ['short-graphic', 'tall-graphic'].map(baseline),
            values: Object.fromEntries(['value-S', 'value-M', 'value-L', 'value-XL',
              'nested-value', 'sibling-value', 'rtl-value', 'empty-label'].map(id => [id, value(id)])),
            surfaces: Object.fromEntries(['outer', 'nested', 'transparent', 'sibling', 'rtl'].map(id => [id, surface(id)])),
          };
        });
        const cdp = await context.newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const {root} = await cdp.send('DOM.getDocument');
        const {nodeId} = await cdp.send('DOM.querySelector', {
          nodeId: root.nodeId, selector: '[data-flow-case="single"] span',
        });
        const {fonts} = await cdp.send('CSS.getPlatformFontsForNode', {nodeId});
        assert.deepEqual(fonts.map(font => [font.familyName, font.postScriptName, font.isCustomFont]),
          [['Arial', 'ArialMT', false]], 'Use the installed Arial Regular face');
        const tree = await cdp.send('Accessibility.getFullAXTree');
        metrics.roles = tree.nodes.filter(node => !node.ignored &&
          ['banner', 'contentinfo', 'heading', 'kbd'].includes(node.role?.value)).map(node => ({
          role: node.role.value, name: node.name?.value ?? '', level: node.properties?.find(item => item.name === 'level')?.value.value,
        }));
        const snapshot = PNG.sync.read(await page.screenshot({path: join(output, name + '.png')}));
        metrics.surfacePixels = Object.fromEntries(['outer', 'nested', 'sibling', 'rtl'].map(id => {
          const {x, y, width} = metrics.surfaces[id].rect;
          return [id, sample(snapshot, x + width - 3, y + 2)];
        }));
        metrics.graphicPixels = metrics.baselines.map(({icon}) => sample(snapshot, icon.x + 3, icon.y + 3));
        await page.goto(origin + '/?hidden', {waitUntil: 'networkidle'});
        await page.locator('#typography').waitFor();
        metrics.hiddenSlots = await page.evaluate(() =>
          ['header', 'content', 'footer'].map(id => document.getElementById(id) === null));
        assert.deepEqual(metrics.hiddenSlots, [true, true, true]);
        assert.deepEqual(errors, []);
        assert.equal(metrics.fine, density === 'fine');
        assert.equal(metrics.dpr, 1);
        assert.equal(metrics.content.tag, 'div');
        assert.equal(metrics.content.slot, 'body');
        assert.deepEqual(metrics.content.children, ['First child', 'Second child']);
        assert.deepEqual(metrics.hiddenText, [false, false, false]);
        assert.equal(metrics.wrap.tag, 'span');
        assert.equal(metrics.elide.overflow, 'ellipsis');
        assert(metrics.wrap.rect.height > metrics.elide.rect.height && metrics.elide.scrollWidth > 120);
        assert.equal(metrics.keyboard.tag, 'kbd');
        assert.equal(metrics.inert, true);
        assert.equal(metrics.defaultHeading.tag, 'h3');
        assert.deepEqual(metrics.headingScale, [28, 21, 16.38, 14, 11.62, 9.38]);
        assert.equal(metrics.roles.filter(node => node.role === 'banner').length, 1);
        assert.equal(metrics.roles.filter(node => node.role === 'contentinfo').length, 1);
        assert.deepEqual(metrics.roles.filter(node => node.role === 'heading').map(node => node.level), [2, 3]);
        assert.equal(metrics.surfaces.nested.lang, 'fr-FR');
        assert.equal(metrics.surfaces.transparent.lang, 'fr-FR');
        assert.equal(metrics.surfaces.sibling.lang, 'en-US');
        assert.equal(metrics.surfaces.rtl.direction, 'rtl');
        assert(metrics.values['rtl-value'].labelRect.x > metrics.values['rtl-value'].valueRect.x);
        assert(metrics.values['sibling-value'].labelRect.x < metrics.values['sibling-value'].valueRect.x);
        assert.equal(metrics.values['empty-label'].labelRect, null);
        results.profiles[name] = metrics;
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(join(output, 'observed.json'), JSON.stringify(results, null, 2) + '\n');
  console.log('Verified the pinned content reference in four Chromium profiles.');
} finally {
  await browser?.close();
  server.close();
}
