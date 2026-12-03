import assert from 'node:assert/strict';
import {test} from 'node:test';
import {scene} from './toast-stack-frames.mjs';
import {
  capturePlan, checkCard, checkPredecessor, checkRetentionTimes, checkWidthTrajectory, indexFrames, indexHeader, sampleOffsets, validateAssets, validateBrowserTrace,
} from './toast-stack-validation.mjs';

test('the replay requires the full native and browser frame manifests', () => {
  const plan = capturePlan();
  const rows = [...plan].map(([name, time]) => [name, time, time, 'true', 'true', 'lead', 3, 0].join('\t'));
  const parse = records => indexFrames([indexHeader, ...records].join('\n'));
  assert.equal(parse(rows).size, 66);
  assert.throws(() => parse(rows.filter(row => !row.startsWith('normal-expand-100\t'))), /Missing frame normal-expand-100/);
  assert.throws(() => parse([...rows, rows[1]]), /Duplicate frame normal-expand-100/);
  assert.throws(() => parse([...rows, rows[1].replace('normal-expand-100', 'normal-expand-999')]), /Unexpected frame/);
  const browser = capturePlan(true);
  const files = [...browser.keys()].map(name => name + '.png');
  assert.equal(browser.size, 54);
  validateAssets(files, '.png', browser);
  assert.throws(() => validateAssets(files.slice(1), '.png', browser), /Missing capture normal-expand-0/);
  assert.throws(() => validateAssets([...files, 'unexpected.png'], '.png', browser), /Unexpected captures/);
});

test('the browser trace requires each timed sample once', () => {
  const frames = times => times.map(time => ({time}));
  const interrupted = () => ({before: {time: 120}, after: frames([0, 200, 400, 600])});
  const scenarios = () => ({
    steady: {expand: frames(sampleOffsets), collapse: frames(sampleOffsets)},
    arrival: interrupted(), dismissal: interrupted(), reversal: interrupted(),
  });
  const trace = {offsets: sampleOffsets, scenarios: {normal: scenarios(), reduced: scenarios()}};
  validateBrowserTrace(trace);
  trace.scenarios.normal.steady.expand[1].time = 0;
  assert.throws(() => validateBrowserTrace(trace), /normal expand samples/);
});

function widths(elapsedMs, lead, middle, old) {
  const cards = Object.fromEntries(Object.entries({lead, middle, old}).map(([key, width]) => [key, {box: [0, 0, width, 56]}]));
  return {elapsedMs, native: {cards}};
}

test('the nominal replay rejects inverted, overshooting and skipped width motion', () => {
  const start = widths(0, 305, 265, 234);
  const end = widths(400, 293, 293, 293);
  const midpoint = widths(140, 299, 281, 269);
  checkWidthTrajectory([start, midpoint, end], start, end, 'expand', 'control trace');
  assert.throws(() => checkWidthTrajectory([start, midpoint, end], end, start, 'expand', 'inverted'), /width direction/);
  assert.throws(() => checkWidthTrajectory([start, widths(140, 307, 281, 269), end], start, end, 'expand', 'skipped'), /intermediate width/);
  assert.throws(() => checkWidthTrajectory([start, widths(140, 299, 331, 269), end], start, end, 'expand', 'overshoot'), /outside endpoints/);
});

test('interruption geometry permits reflow within comparable positions and rejects displacement', () => {
  const browser = [[513, 528, 293, 56], [513, 464, 293, 56]];
  const tolerance = [6, 8, 6, 4];
  checkCard([513, 467, 293, 56], browser, tolerance, 'arrival');
  assert.throws(() => checkCard([513, 420, 293, 56], browser, tolerance, 'arrival'), /arrival y measured 420/);
  assert.throws(() => checkCard([513, 467, 336, 56], browser, tolerance, 'arrival'), /arrival width measured 336/);
});

test('retention replay rejects forged times and compressed samples', () => {
  const prefix = 'normal-repeat-remove';
  const times = [['before-120', 135], ['0', 38], ['120', 147], ['260', 278], ['400', 410], ['520', 524]];
  const frames = new Map(times.map(([name, elapsedMs]) => [prefix + '-' + name, {elapsedMs}]));
  checkRetentionTimes(frames, prefix);
  frames.get(prefix + '-before-120').elapsedMs = 400;
  assert.throws(() => checkRetentionTimes(frames, prefix), /outside the 120–350 ms window/);
  frames.get(prefix + '-before-120').elapsedMs = 135;
  frames.get(prefix + '-260').elapsedMs = 50;
  assert.throws(() => checkRetentionTimes(frames, prefix), /outside the 255–370 ms window/);
  frames.get(prefix + '-260').elapsedMs = 278;
  frames.get(prefix + '-0').elapsedMs = 99;
  frames.get(prefix + '-120').elapsedMs = 120;
  assert.throws(() => checkRetentionTimes(frames, prefix), /elapsed gap from the previous sample is 21 ms/);
});

test('an unpainted predecessor cannot stand in for a repeated publication', () => {
  const image = {width: 1320, height: 600, data: new Uint8Array(1320 * 600 * 4).fill(147)};
  assert.throws(() => checkPredecessor(image, 'repeat-remove-before'), /no painted predecessor/);
  for (let y = 546; y < 551; y++) {
    for (let x = 520; x < 600; x++) image.data.set([59, 88, 246, 255], 4 * (y * image.width + x));
  }
  assert.throws(() => checkPredecessor(image, 'repeat-remove-before'), /no painted predecessor/);
  for (let y = 546; y < 551; y++) {
    for (let x = 520; x < 600; x++) image.data.set([101, 122, 197, 255], 4 * (y * image.width + x));
  }
  assert.throws(() => checkPredecessor(image, 'repeat-remove-before'), /no painted predecessor/);
  for (let y = 546; y < 551; y++) {
    for (let x = 520; x < 600; x++) image.data.set([66, 83, 170, 255], 4 * (y * image.width + x));
  }
  assert.equal(checkPredecessor(image, 'repeat-remove-before'), 400);
  for (let y = 480; y < 485; y++) {
    for (let x = 520; x < 600; x++) image.data.set([5, 131, 78, 255], 4 * (y * image.width + x));
  }
  assert.throws(() => checkPredecessor(image, 'replace-replacement-before'), /no painted predecessor/);
  for (let y = 480; y < 485; y++) {
    for (let x = 520; x < 600; x++) image.data.set([45, 114, 68, 255], 4 * (y * image.width + x));
  }
  assert.equal(checkPredecessor(image, 'replace-replacement-before'), 400);
});

test('reduced dismissal can locate promoted green through the fading blue card', () => {
  const image = {width: 1320, height: 600, data: new Uint8Array(1320 * 600 * 4).fill(147)};
  for (let y = 500; y < 584; y++) {
    for (let x = 546; x < 775; x++) image.data.set([59, 99, 251, 255], 4 * (y * image.width + x));
  }
  assert.equal(scene(image, {mixedGreen: true}).cards.middle, null);
  for (let y = 500; y < 584; y++) {
    for (let x = 546; x < 775; x++) image.data.set([44, 135, 126, 255], 4 * (y * image.width + x));
  }
  assert.equal(scene(image).cards.middle, null);
  assert.deepEqual(scene(image, {mixedGreen: true}).cards.middle.box, [546, 500, 229, 84]);
});
