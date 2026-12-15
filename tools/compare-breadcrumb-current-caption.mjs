import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';

const [dependencies, browserDir, nativeDir, output] = process.argv.slice(2);
assert(dependencies && browserDir && nativeDir && output, 'Provide dependencies, browser, native and output paths');
const {PNG} = createRequire(join(resolve(dependencies), 'package.json'))('pngjs');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(join(browserDir, 'current-caption.json'));
const native = read(join(nativeDir, 'current-caption-native.json'));
assert.deepEqual(browser.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);

const layouts = [
  ['tight', 'none'], ['tight', 'host'], ['tight', 'outer'],
  ['embedded', 'none'], ['embedded', 'host'], ['embedded', 'outer'],
  ['roomy', 'none'],
];
const profiles = ['ltr', 'rtl'].flatMap(direction => layouts.flatMap(([layout, clip]) =>
  ['back', 'front'].map(layer => [direction, layout, clip, layer].join('-')))).sort();
assert.deepEqual(Object.keys(browser.cases).sort(), profiles, 'browser profiles');
assert.deepEqual(Object.keys(native).sort(), profiles, 'native profiles');

function inkCounts(raster, bounds, host) {
  let inside = 0;
  let outside = 0;
  for (let y = Math.floor(bounds.y); y < Math.ceil(bounds.y + bounds.height); y++) {
    for (let x = Math.floor(bounds.x); x < Math.ceil(bounds.x + bounds.width); x++) {
      const offset = (y * raster.width + x) * 4;
      if (Math.max(...raster.data.subarray(offset, offset + 3)) >= 190) continue;
      if (x < host.x || x >= host.x + host.width) outside++;
      else inside++;
    }
  }
  return {inside, outside};
}

const logicalStart = (row, host, rtl) => rtl ? host.x + host.width - row.x - row.width : row.x - host.x;
const tab = ['k0', 'folder', 'k5', 'neighbor', 'after'];
const cases = {};
for (const id of profiles) {
  const [direction, layout, clip, layer] = id.split('-');
  const rtl = direction === 'rtl';
  const narrow = layout !== 'roomy';
  const paint = narrow && clip !== 'host' && (clip !== 'outer' || layout === 'embedded');
  const front = layer === 'front';
  const hit = front || (narrow && !paint) ? 'adjacent' : narrow ? 'current' : 'OL';
  const ref = browser.cases[id];
  const app = native[id];
  assert.equal(ref.flexShrink, '0', id);
  assert.equal(ref.currentLink, false, id);
  assert.equal(ref.textOverflow, 'clip', id);
  assert.equal(ref.textOverflowX, 'visible', id);
  assert.equal(ref.hostOverflow, clip === 'host' ? 'clip' : 'visible', id);
  assert.equal(ref.outerOverflow, clip === 'outer' ? 'clip' : 'visible', id);
  assert.equal(ref.hit, hit, id);
  const ink = PNG.sync.read(readFileSync(join(nativeDir, id + '.png')));
  const captionInk = inkCounts(ink, app.caption, app.host);
  const standalone = app.standalone;
  const standaloneInk = inkCounts(ink, {x: standalone.x - 14, y: standalone.y,
    width: standalone.width + 28, height: standalone.height}, standalone);
  assert.equal(app.host.width, ref.host.width, id);
  assert.equal(app.outer.width, ref.outer.width, id);
  assert.equal(app.row.height, ref.row.height, id);
  assert.equal(app.standalone.width, 24, id);
  assert(standaloneInk.inside > 0, id);
  assert.equal(standaloneInk.outside, 0, id);
  assert(ref.insideInk > 0 && captionInk.inside > 0, id);
  assert.equal(ref.outsideInk > 0, paint, `${id} browser ink after host edge`);
  assert.equal(captionInk.outside > 0, paint, `${id} native ink after host edge`);
  assert.deepEqual(ref.tab, tab, id);
  assert.deepEqual(app.tab, tab, id);
  const events = hit === 'adjacent' ? [{kind: 'neighbor', value: 'adjacent'}] : [];
  assert.deepEqual(ref.events, events, id);
  assert.deepEqual(app.events, events, id);
  assert.equal(ref.neighborFocusedOnClick, hit === 'adjacent', id);
  assert.equal(app.neighborFocusedOnClick, ref.neighborFocusedOnClick, id);
  const startDelta = logicalStart(app.row, app.host, rtl) - logicalStart(ref.row, ref.host, rtl);
  const widthDelta = app.row.width - ref.row.width;
  assert(Math.abs(startDelta) <= 0.125, `${id} row start ${startDelta}`);
  assert(Math.abs(widthDelta) <= 0.03125, `${id} row width ${widthDelta}`);
  cases[id] = {startDelta, widthDelta, browserInk: {inside: ref.insideInk, outside: ref.outsideInk},
    nativeInk: captionInk, standaloneInk, hit, browser: ref, native: app};
}
writeFileSync(output, JSON.stringify({chromium: browser.chromium, cases}, null, 2) + '\n');
console.log(JSON.stringify({profiles: profiles.length, visibleSpill: Object.values(cases).filter(c => c.nativeInk.outside).length,
  maxStartDelta: Math.max(...Object.values(cases).map(c => Math.abs(c.startDelta))),
  maxWidthDelta: Math.max(...Object.values(cases).map(c => Math.abs(c.widthDelta)))}));
