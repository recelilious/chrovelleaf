import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const [dependencies = reference, destination] = process.argv.slice(2);
assert(destination, 'Usage: node reference/text-skeleton-lines.mjs REFERENCE_DEPENDENCIES PRIVATE_DESTINATION');
const output = resolve(destination);
const deps = resolve(dependencies);
const require = createRequire(join(deps, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const pins = JSON.parse(await readFile(join(reference, '../research/upstreams.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(deps, 'package-lock.json'), 'utf8'));
assert.equal(lock.packages['node_modules/' + pins.s2.name].integrity, pins.s2.integrity);
const installed = JSON.parse(await readFile(join(deps, 'node_modules', pins.s2.name, 'package.json'), 'utf8'));
assert.equal(installed.gitHead, pins.s2.commit);

const {outputFiles} = await build({
  absWorkingDir: reference, entryPoints: ['text-skeleton-lines.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', nodePaths: [join(deps, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8">' +
  '<link rel="stylesheet" href="/text-skeleton-lines.css"><div id="fixture"></div>' +
  '<script type="module" src="/text-skeleton-lines.js"></script></html>';
const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  } else if (files.has(request.url)) {
    const type = request.url.endsWith('.css') ? 'text/css' : 'text/javascript';
    response.writeHead(200, {'Content-Type': type}).end(files.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const viewport = {width: 330, height: 240};
const dpr = 2;
const arabic = 'تتساقط أوراق الشجر الحمراء أمام بوابة الحديقة.';
const samples = [
  ['wrap', {}],
  ['resize', {width: 222}],
  ['arabic-ltr', {width: 178, copy: arabic}],
  ['rtl', {direction: 'rtl', width: 178, copy: arabic}],
  ['rtl-left', {direction: 'rtl', align: 'left', width: 178, copy: arabic}],
  ['center', {align: 'center'}],
  ['leading', {lineHeight: 34, dark: true}],
  ['hard-break', {copy: 'Bright leaves\n\nUnder the garden gate.', width: 159}],
  ['elide', {mode: 'elide', width: 125}],
  ['character', {mode: 'character', width: 117, copy: 'Extraordinaryamberleaf'}],
  ['restored-wrap', {}],
  ['settled', {loading: false}],
];
const measurements = {};
let browser;
try {
  await mkdir(output, {recursive: true});
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const context = await browser.newContext({viewport, deviceScaleFactor: dpr, reducedMotion: 'reduce'});
  const page = await context.newPage();
  await page.goto(origin);
  await page.locator('#copy').waitFor();
  for (const [name, fields] of samples) {
    await page.evaluate(async fields => {
      window.updateSkeletonText(fields);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, fields);
    const layout = await page.locator('#box').evaluate(box => {
      const host = box.querySelector('#copy');
      const inner = host.firstElementChild;
      const area = box.getBoundingClientRect();
      const rect = entry => ({x: entry.x - area.x, y: entry.y - area.y, width: entry.width, height: entry.height});
      const style = getComputedStyle(inner ?? host);
      const lines = new Map();
      for (const fragment of [...(inner ?? host).getClientRects()].map(rect)) {
        const row = lines.get(fragment.y);
        if (row) {
          const right = Math.max(row.x + row.width, fragment.x + fragment.width);
          row.x = Math.min(row.x, fragment.x);
          row.width = right - row.x;
        } else {
          lines.set(fragment.y, fragment);
        }
      }
      return {
        copy: host.textContent, width: area.width, height: area.height, direction: getComputedStyle(box).direction,
        lineHeight: Number.parseFloat(style.lineHeight), font: style.fontFamily, size: Number.parseFloat(style.fontSize),
        radius: inner ? Number.parseFloat(style.borderTopLeftRadius) : 0,
        inert: host.inert, motion: inner?.getAnimations().length ?? 0,
        lines: [...lines.values()],
      };
    });
    assert.equal(layout.inert, fields.loading !== false);
    assert.equal(layout.motion, 0);
    measurements[name] = {...layout, ...fields};
    await page.screenshot({path: join(output, name + '.png')});
  }
  assert(measurements.wrap.lines.length >= 2);
  assert(measurements.resize.lines.length < measurements.wrap.lines.length);
  assert.deepEqual(measurements.wrap.lines, measurements.settled.lines);
  assert.deepEqual(measurements.wrap.lines, measurements['restored-wrap'].lines);
  assert(measurements.rtl.lines.every(line => line.x + line.width > 177.9));
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.reload();
  await page.locator('#copy > span').waitFor();
  const animation = await page.locator('#copy > span').evaluate(el => {
    const [animation] = el.getAnimations();
    return {duration: animation.effect.getTiming().duration, start: animation.startTime};
  });
  assert.deepEqual(animation, {duration: 2000, start: 0});
  await writeFile(join(output, 'reference.json'), JSON.stringify({
    s2: pins.s2, chromium: browser.version(), viewport, dpr, samples: measurements, animation,
  }, null, 2) + '\n');
  console.log('Measured ' + samples.length + ' pinned Text loading and layout states');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
