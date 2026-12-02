import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const fixture = fileURLToPath(new URL('.', import.meta.url));
const references = resolve(process.env.NOTIFICATIONS_REFERENCE_DIR ?? fixture);
const require = createRequire(join(references, 'package.json'));
const {PNG} = require('pngjs');
const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir && process.argv.length === 4,
  'Usage: node reference/notifications-comparison.mjs BROWSER_CAPTURE_DIRECTORY NATIVE_CAPTURE_DIRECTORY');
const reference = JSON.parse(await readFile(join(browserDir, 'browser.json'), 'utf8'));
const results = {reference: reference.reference, sampleConditions: 'Compare flattened sRGB at logical pixel centers', cases: {}};

function pixel(image, x, y) {
  const index = 4 * (Math.floor(y) * image.width + Math.floor(x));
  return image.data.subarray(index, index + 3);
}

function equal(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

function readNative(bytes) {
  const lineEnd = bytes.indexOf(10);
  const [width, height] = bytes.subarray(0, lineEnd).toString().trim().split(' ').map(Number);
  assert(width > 0 && height > 0 && bytes.length === lineEnd + 1 + width * height * 4, 'RGBA capture dimensions');
  return {width, height, data: bytes.subarray(lineEnd + 1)};
}

const pngDir = join(nativeDir, 'png');
await mkdir(pngDir, {recursive: true});
async function pair(name) {
  const [browser, native] = await Promise.all([
    readFile(join(browserDir, name + '.png')).then(bytes => PNG.sync.read(bytes)),
    readFile(join(nativeDir, name + '.rgba')).then(readNative)
  ]);
  await writeFile(join(pngDir, name + '.png'), PNG.sync.write(native));
  const sx = native.width / browser.width;
  const sy = native.height / browser.height;
  assert(sx > 0 && Math.abs(sx - sy) < 0.01, name + ' aspect ratio');
  return {browser, native, sx, sy};
}

function compareProbe(pair, name, x, y) {
  const {browser, native, sx, sy} = pair;
  const expected = pixel(browser, x + 0.5, y + 0.5);
  const observed = pixel(native, (x + 0.5) * sx, (y + 0.5) * sy);
  assert(equal(expected, observed),
    name + ' at ' + x + ',' + y + ': expected ' + [...expected] + ', observed ' + [...observed]);
  return '#' + expected.toString('hex');
}

function difference({browser, native, sx, sy}, bounds) {
  let matches = 0;
  let error = 0;
  let pixels = 0;
  for (let y = Math.floor(bounds.y); y < Math.floor(bounds.y + bounds.height); y++) {
    for (let x = Math.floor(bounds.x); x < Math.floor(bounds.x + bounds.width); x++) {
      const a = pixel(browser, x + 0.5, y + 0.5);
      const b = pixel(native, (x + 0.5) * sx, (y + 0.5) * sy);
      if (equal(a, b)) matches++;
      error += a.reduce((sum, color, i) => sum + Math.abs(color - b[i]), 0);
      pixels++;
    }
  }
  return {exactPercent: Number((100 * matches / pixels).toFixed(2)),
    meanAbsoluteChannelError: Number((error / (3 * pixels)).toFixed(2))};
}

function horizontalRun(image, x, y) {
  const target = pixel(image, x, y);
  let left = Math.floor(x);
  let right = Math.floor(x) + 1;
  while (left > 0 && equal(pixel(image, left - 1, y), target)) left--;
  while (right < image.width && equal(pixel(image, right, y), target)) right++;
  return {left, right};
}

for (const [theme, states] of Object.entries(reference.themes)) {
  const alerts = await pair('alerts-' + theme);
  for (const {id, root} of states.alerts) {
    const name = 'inline/' + theme + '/' + id;
    const x = Math.floor(root.x);
    const y = Math.floor(root.y);
    const fill = compareProbe(alerts, name + ' fill', x + 16, y + 16);
    const edge = compareProbe(alerts, name + ' edge', x + Math.floor(root.width / 2), y);
    results.cases[name] = {fill, edge, ...difference(alerts, root)};
  }

  for (const [id, [{root}]] of Object.entries(states.toasts)) {
    const name = 'toast/' + theme + '/' + id;
    const captures = await pair('toast-' + id + '-' + theme);
    const x = Math.floor(root.x + root.width / 2);
    const y = Math.floor(root.y + 8);
    const fill = compareProbe(captures, name + ' fill', x, y);
    const browserRun = horizontalRun(captures.browser, x, y);
    const nativeRun = horizontalRun(captures.native, (x + 0.5) * captures.sx, (y + 0.5) * captures.sy);
    const browserWidth = browserRun.right - browserRun.left;
    const nativeWidth = (nativeRun.right - nativeRun.left) / captures.sx;
    assert(Math.abs(browserWidth - nativeWidth) <= 12, name + ' horizontal fill bounds');
    for (const offset of [3, 12, 52]) compareProbe(captures, name, x, Math.floor(root.y + offset));
    results.cases[name] = {fill, browserWidth, nativeWidth: Number(nativeWidth.toFixed(2)),
      ...difference(captures, root)};
  }
}
for (const [id, observation] of Object.entries(reference.profiles ?? {})) {
  if (id === 'interruption') continue;
  const captures = await pair('toast-' + id);
  if (observation.box) {
    const box = observation.box;
    const x = Math.floor(box.x + box.width / 2);
    const y = Math.floor(box.y + 8);
    const fill = compareProbe(captures, id, x, y);
    const run = horizontalRun(captures.native, (x + 0.5) * captures.sx, (y + 0.5) * captures.sy);
    const end = id.endsWith('end');
    const margin = id.startsWith('rtl') ? run.left / captures.sx
      : captures.browser.width - run.right / captures.sx;
    if (end) assert(Math.abs(margin - 16) <= 3, id + ' logical-end margin');
    results.cases['toast/profile/' + id] = {fill, browserBounds: box,
      ...difference(captures, box)};
  } else {
    results.cases['toast/profile/' + id] = {reference: observation,
      ...difference(captures, {x: 0, y: 0, width: captures.browser.width, height: captures.browser.height})};
  }
}
await writeFile(join(nativeDir, 'comparison.json'), JSON.stringify(results, null, 2) + '\n');
console.log('Compared ' + Object.keys(results.cases).length + ' notification states.');
