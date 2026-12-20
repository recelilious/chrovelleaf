import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const {PNG} = createRequire(join(resolve(process.env.TRANSFER_REFERENCE_DIR ?? here), 'package.json'))('pngjs');
const [browser, stock, candidate, destination, mode] = process.argv.slice(2);
const calibrated = mode === '--calibrated';
assert(destination && (process.argv.length === 6 || (process.argv.length === 7 && calibrated)),
  'Usage: node reference/compare-dragpreview-stack-flow.mjs browser-dir stock-dir candidate-dir report.json [--calibrated]');
const report = JSON.parse(await readFile(join(browser, 'browser.json'), 'utf8'));
assert.equal(report.reports.length, 16);
const results = [];

async function nativeCapture(directory, name, dpr) {
  const base = join(directory, dpr + '-' + name);
  const raw = await readFile(base + '.rgba');
  const headerEnd = raw.indexOf(10);
  const metricsEnd = raw.indexOf(10, headerEnd + 1);
  const [width, height, scale] = raw.subarray(0, headerEnd).toString().split(' ').map(Number);
  const metrics = JSON.parse(raw.subarray(headerEnd + 1, metricsEnd).toString());
  const data = raw.subarray(metricsEnd + 1);
  assert.equal(scale, dpr, base);
  assert.equal(metrics.length, 48, base);
  assert.equal(data.length, width * height * 4, base);
  await writeFile(base + '.png', PNG.sync.write({width, height, data}));
  return {width, height, data, metrics};
}

function bounds(image, crop) {
  let left = crop.right, top = crop.bottom, right = -1, bottom = -1;
  for (let y = crop.top; y < crop.bottom; y++) for (let x = crop.left; x < crop.right; x++) {
    const i = (y * image.width + x) * 4;
    if (image.data[i] === 37 && image.data[i + 1] === 53 && image.data[i + 2] === 69) continue;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  assert(right >= left && bottom >= top, 'paint missing in ' + JSON.stringify(crop));
  return {left, top, right: right + 1, bottom: bottom + 1};
}

function cropAt(x, y, width, height, dpr) {
  return {left: Math.round(x * dpr), top: Math.round(y * dpr),
    right: Math.round((x + width) * dpr), bottom: Math.round((y + height) * dpr)};
}

function equalPixels(before, after, crop) {
  for (let y = crop.top; y < crop.bottom; y++) {
    const start = (y * before.width + crop.left) * 4;
    const end = (y * before.width + crop.right) * 4;
    if (!before.data.subarray(start, end).equals(after.data.subarray(start, end))) return false;
  }
  return true;
}

for (const {name, dpr, cases, coarse} of report.reports) {
  assert.equal(cases.length, 16);
  const web = PNG.sync.read(await readFile(join(browser, dpr + '-' + name + '.png')));
  const before = await nativeCapture(stock, name, dpr);
  const after = await nativeCapture(candidate, name, dpr);
  assert.deepEqual([before.width, before.height, after.width, after.height],
    [web.width, web.height, web.width, web.height]);
  for (const [index, sample] of cases.entries()) {
    const label = [name, dpr, sample.name].join('/');
    const {x, y, height} = sample.host;
    const {front, rear, marker} = sample;
    const natural = !(sample.name.startsWith('shorter-') || sample.name.startsWith('taller-'));
    const wrapped = sample.descriptionLines > 1;
    const near = (actual, expected, part) => assert(Math.abs(actual - expected) <= 1.6,
      label + ' ' + part + ': ' + actual + ' vs ' + expected);
    const cardCrop = cropAt(x, y, front.width + 8, 132, dpr);
    const markerCrop = cropAt(marker.x - 2, y, marker.width + 4, 144, dpr);
    const [browserPaint, stockPaint, candidatePaint] =
      [web, before, after].map(image => bounds(image, cardCrop));
    const [browserMarker, stockMarker, candidateMarker] =
      [web, before, after].map(image => bounds(image, markerCrop));
    const numbers = image => image.metrics.slice(index * 3, index * 3 + 3);
    const [stockPreferred, stockHeight, stockSibling] = numbers(before);
    const [preferred, allocated, sibling] = numbers(after);

    const cardsPixelIdentical = equalPixels(before, after, cardCrop);
    if (!calibrated || !wrapped) assert(cardsPixelIdentical, label + ' front or rear pixels changed');
    const priorWrapResidual = wrapped && coarse ? -3 : 0;
    const expectedChange = calibrated ? priorWrapResidual : rear ? 6 : 0;
    assert.equal(stockPreferred - preferred, expectedChange, label + ' preferred-height adjustment');
    assert.equal(allocated, natural ? preferred : height, label + ' candidate allocation');
    assert.equal(sibling, allocated, label + ' candidate sibling');
    assert.equal(stockSibling, stockHeight, label + ' stock sibling');
    assert.equal(stockSibling - sibling, natural ? expectedChange : 0, label + ' sibling adjustment');
    // The original comparison replays the stack flow change before calibration.
    const preferredDelta = calibrated ? 0 : priorWrapResidual;
    assert.equal(preferred - front.height, preferredDelta, label + ' browser-to-native preferred height');

    near(candidatePaint.top, front.y * dpr, 'paint top');
    near(candidatePaint.left, front.x * dpr, 'paint left');
    near(candidatePaint.right, (front.x + front.width + (rear ? 6 : 0)) * dpr, 'paint right');
    near(candidatePaint.bottom, (y + preferred + (rear ? 6 : 0)) * dpr, 'paint bottom with rear');
    near(candidateMarker.left, marker.x * dpr, 'marker left');
    near(candidateMarker.top, (y + sibling) * dpr, 'marker top');
    near(stockMarker.top, (y + stockSibling) * dpr, 'stock marker top');
    near(candidateMarker.top, browserMarker.top + (natural ? preferredDelta * dpr : 0),
      'browser-to-native marker top');

    results.push({name, dpr, sample, cardCrop, markerCrop, browserPaint, stockPaint, candidatePaint,
      browserMarker, stockMarker, candidateMarker, stockPreferred, stockHeight, stockSibling,
      preferred, allocated, sibling, siblingDeltaFromBrowser: sibling - (sample.sibling.y - y),
      paintBottomDelta: candidatePaint.bottom - browserPaint.bottom, cardsPixelIdentical});
  }
}
await writeFile(destination, JSON.stringify({reference: report.s2, chromium: report.chromium,
  font: report.font, results}, null, 2) + '\n');
console.log('Verified ' + results.length + ' paired adjacent siblings and card rasters');
