import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

// Expected native event-loop time relative to the first recorded checkpoint, in ms.
const standard = {
  idle: 0, 'open-start': 0, 'open-35': 35, 'open-65': 65,
  'close-start': 65, 'close-25': 90, 'reopen-start': 90, 'reopen-30': 120,
  'second-close-start': 120, 'second-close-20': 140, 'second-closed': 300,
  'grow-open-45': 345, 'grow-still-45': 345, 'grow-open-75': 375, 'grow-settled': 480,
  'open-shrunk': 480, 'resize-close-45': 525, 'resize-close-still-45': 525,
  'resize-reopen-start': 525, 'resize-reopen-45': 570, 'resize-reopen-settled': 705,
  'reduce-close-45': 750, 'reduce-during-close': 750, 'reduce-close-settled': 885,
  'reduced-open-start': 885, 'reduced-open-45': 930, 'reduced-open-settled': 1065,
  'reduced-closed': 1245, 'reduce-open-45': 1290, 'reduce-during-open': 1290,
  'reduce-grow': 1290, 'reduce-open-settled': 1425, 'restore-motion': 1425,
  'motion-restored-close': 1605, 'motion-restored-open-45': 1650, 'motion-restored-open': 1785,
  'body-focused': 1785, 'body-close-45': 1830, 'body-reopen-35': 1865, 'body-reopened': 2010,
  'body-activated': 2010, 'body-closed': 2190, 'closed-title-tab': 2190, 'closed-after-tab': 2190,
  'title-activated': 2370
};
const initiallyReduced = {
  idle: 0, 'reduced-open-start': 0, 'reduced-open-45': 45, 'reduced-open-settled': 180, 'reduced-closed': 360
};
const cases = ['disclosure', 'accordion'].flatMap(control =>
  ['ltr', 'rtl', 'initial-reduced'].map(profile => [control, profile]));
const focusTargets = {
  'body-focused': 'body', 'body-close-45': 'body', 'body-reopen-35': 'body', 'body-reopened': 'body',
  'body-activated': 'body', 'closed-title-tab': 'title', 'closed-after-tab': 'after', 'title-activated': 'title'
};
const closedAndHidden = new Set([
  'idle', 'second-closed', 'reduced-closed', 'motion-restored-close',
  'body-closed', 'closed-title-tab', 'closed-after-tab'
]);
const cancelledPixelHeight = new Set(['reduce-grow', 'reduce-open-settled', 'restore-motion']);
const collapse = new Set([
  ...closedAndHidden, 'close-start', 'close-25', 'second-close-start', 'second-close-20',
  'resize-close-45', 'resize-close-still-45', 'reduce-close-45', 'reduce-during-close',
  'reduce-close-settled', 'body-close-45'
]);
const reducedMotion = new Set([
  'reduce-during-close', 'reduce-close-settled', 'reduced-open-start', 'reduced-open-45',
  'reduced-open-settled', 'reduced-closed', 'reduce-during-open', 'reduce-grow', 'reduce-open-settled'
]);
const reversals = {
  'close-start': [71.6973, 71.6973], 'reopen-start': [99.9651, 99.9651],
  'second-close-start': [71.4711, 71.4711], 'resize-reopen-start': [150, 32.1396],
  'reduce-during-close': [0, 150], 'reduce-during-open': [0, 150], 'reduced-open-start': [0, 150]
};
// Independent reference endpoints. Chromium can retain its temporary height after cancellation.
const endpoints = new Map([
  ...[...closedAndHidden, 'open-start', 'reduce-during-close', 'reduce-close-settled'].map(key => [key, 0]),
  ...[...cancelledPixelHeight, 'open-shrunk', 'reduce-during-open', 'reduced-open-start', 'reduced-open-45',
    'reduced-open-settled'].map(key => [key, 64]),
  ...['grow-settled', 'resize-reopen-settled', 'motion-restored-open',
    'body-focused', 'body-reopened', 'body-activated', 'title-activated'].map(key => [key, 84])
]);

function near(actual, expected, limit, where) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= limit,
    where + ' expected ' + expected + ' ± ' + limit + ', got ' + actual);
}
function boolean(value) {
  assert.ok(value === 'true' || value === 'false', 'invalid Boolean in native capture');
  return value === 'true';
}
function parseNative(tsv, control, profile, mode) {
  const [metadata, ...records] = tsv.trimEnd().split(/\r?\n/);
  assert.equal(metadata, [control, profile, mode].join('\t'), 'native capture identity');
  return Object.fromEntries(records.map((line, i) => {
    const columns = line.split('\t');
    assert.equal(columns.length, 9, 'invalid native sample at line ' + (i + 2));
    const [key, time, height, angle, expanded, reduced, focus, accessory, body] = columns;
    for (const value of [time, height, angle, accessory, body]) {
      assert.match(value, /^\d+(?:\.\d+)?$/, 'invalid native number in ' + key);
    }
    return [key, {line: i + 2, time: Number(time), height: Number(height), angle: Number(angle),
      expanded: boolean(expanded), reduced: boolean(reduced), focus, counts: [Number(accessory), Number(body)]}];
  }));
}

function compareCase(entry, mode) {
  const {control, profile, browser, native} = entry;
  const base = [control, profile, mode].join('/');
  const reducedInitially = profile === 'initial-reduced';
  const schedule = reducedInitially ? initiallyReduced : standard;
  const keys = Object.keys(schedule);
  const rtl = profile === 'rtl';
  assert.deepEqual(
    [browser.control, browser.profile, browser.initialReduced, browser.chromium, browser.s2, browser.commit,
      browser.reactAria, browser.reactAriaCommit],
    [control, rtl ? 'dark-rtl' : 'disabled-accessory', reducedInitially, '141.0.7390.37', '1.8.2',
      '064154814f6de5cd96968947b982431f8e6ff605', '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
    base + ' browser capture identity');
  assert.deepEqual(Object.keys(browser.samples), keys, base + ' browser checkpoints');
  assert.deepEqual(Object.keys(native), keys, base + ' native checkpoints');
  if (mode === 'live') {
    assert.ok(keys.some(key => Math.abs(native[key].time - native.idle.time - schedule[key]) > 0.05),
      base + ' has exact synthetic clock timestamps in a live capture');
  }
  let previousTime = native.idle.time;
  let previousTick = 0;
  let maximumDrift = 0;
  for (const [index, key] of keys.entries()) {
    const tag = base + '/' + key;
    const b = browser.samples[key];
    const n = native[key];
    assert.equal(n.line, index + 2, tag + ' repeated or out-of-order checkpoint');
    const expectedHidden = closedAndHidden.has(key);
    assert.equal(b.hidden, expectedHidden, tag + ' reference hidden state');
    assert.ok(Number.isFinite(b.height) && b.height >= 0 && b.height <= 84, tag + ' browser height bounds');
    assert.ok(Number.isFinite(b.angle) && b.angle >= 0 && b.angle <= 180, tag + ' browser angle bounds');
    for (const value of [b.heightDuration, b.angleDuration]) {
      assert.ok(Number.isFinite(value) && value >= 0 && value <= 150, tag + ' browser duration bounds');
    }
    if (reversals[key]) {
      near(b.heightDuration, reversals[key][0], 0.05, tag + ' reference height duration');
      near(b.angleDuration, reversals[key][1], 0.05, tag + ' reference angle duration');
    }
    const tick = schedule[key];
    const elapsed = n.time - previousTime;
    if (mode === 'clock') {
      assert.equal(n.time, tick, tag + ' simulated native clock');
    } else {
      const delay = tick - previousTick;
      assert.ok(elapsed >= Math.max(0, delay - 3) && elapsed <= delay + (delay ? 70 : 15),
        tag + ' live sample interval ' + elapsed + ' ms for scheduled ' + delay + ' ms');
      maximumDrift = Math.max(maximumDrift, n.time - native.idle.time - tick);
    }
    const drift = mode === 'live' ? Math.max(0, n.time - native.idle.time - tick) : 0;
    const endpoint = endpoints.get(key);
    if (endpoint !== undefined) assert.equal(b.height, endpoint, tag + ' reference panel endpoint');
    const expectedHeight = cancelledPixelHeight.has(key) ? 84 : b.height;
    const heightTolerance = mode === 'live' && endpoint === undefined ? Math.min(22, 3 + drift * 1.1) : 0.45;
    const angleInFlight = b.angleDuration > 0 || ['resize-reopen-45', 'body-reopen-35'].includes(key);
    const angleTolerance = mode === 'live' && angleInFlight ? Math.min(25, 4 + drift * 1.3) : 0.55;
    near(n.height, expectedHeight, heightTolerance, tag + ' native height');
    near(n.angle, b.angle, angleTolerance, tag + ' native angle');
    assert.ok(n.height >= 0 && n.height <= 84, tag + ' native height bounds');
    assert.ok(n.angle >= 0 && n.angle <= 180, tag + ' native angle bounds');
    const focus = focusTargets[key] ?? 'none';
    assert.equal(b.focus, focus, tag + ' browser focus');
    assert.equal(n.focus, focus, tag + ' native focus');
    const counts = [0, !reducedInitially && index >= keys.indexOf('body-activated') ? 1 : 0];
    assert.deepEqual(b.counts, counts, tag + ' browser activations');
    assert.deepEqual(n.counts, counts, tag + ' native activations');
    assert.equal(b.expanded, !collapse.has(key), tag + ' browser expansion');
    assert.equal(n.expanded, b.expanded, tag + ' logical expansion');
    assert.equal(b.reduced, reducedInitially || reducedMotion.has(key), tag + ' browser motion preference');
    assert.equal(n.reduced, b.reduced, tag + ' explicit native panel override');
    previousTime = n.time;
    previousTick = tick;
  }
  if (!reducedInitially) {
    for (const samples of [browser.samples, native]) {
      assert.ok(0 < samples['open-35'].height && samples['open-35'].height < samples['open-65'].height &&
        samples['open-65'].height < 64, base + ' opening advances through intermediate heights');
      assert.ok(samples['close-25'].height < samples['close-start'].height &&
        samples['reopen-30'].height > samples['reopen-start'].height &&
        samples['second-close-20'].height < samples['second-close-start'].height,
        base + ' height moves in each reversed direction');
    }
    for (const [before, after] of [['grow-open-45', 'grow-still-45'],
      ['resize-close-45', 'resize-close-still-45']]) {
      const first = native[before];
      const second = native[after];
      const elapsedTicks = Math.ceil(second.time - first.time);
      // Both tracks have full duration and fixed 64px/90° distances here. The
      // independent artwork sample distinguishes a clock tick from a clip jump.
      const angleTravel = (second.angle - first.angle) * (rtl ? -1 : 1);
      near(browser.samples[after].height, browser.samples[before].height, 0, base + ' locked reference endpoint');
      near(second.height - first.height, angleTravel * 64 / 90, 0.2, base + ' native clip continuity');
      near(second.height, first.height, 0.2 + elapsedTicks * 1.2, base + ' native clip timing');
    }
  }
  return {checkpoints: keys.length, liveDriftMs: Number(maximumDrift.toFixed(3))};
}

function compare(entries, mode) {
  assert.deepEqual(entries.map(({control, profile}) => [control, profile]), cases, 'required profile matrix');
  return Object.fromEntries(entries.map(entry => [
    entry.control + '/' + entry.profile, compareCase(entry, mode)
  ]));
}

const [browserRoot, nativeRoot, mode, option] = process.argv.slice(2);
assert.ok(browserRoot && nativeRoot && ['clock', 'live'].includes(mode) && [undefined, '--negative'].includes(option),
  'usage: node reference/compare-disclosure-transition.mjs <browser-root> <native-root> <clock|live> [--negative]');
const entries = await Promise.all(cases.map(async ([control, profile]) => ({
  control, profile,
  browser: JSON.parse(await readFile(join(browserRoot, control, profile, 'transition.json'), 'utf8')),
  native: parseNative(await readFile(join(nativeRoot, control, profile, 'transition.tsv'), 'utf8'), control, profile, mode)
})));
const results = compare(entries, mode);
if (option === '--negative') {
  const mutations = [
    [/required profile matrix/, matrix => matrix.pop()],
    [/browser checkpoints/, ([entry]) => { delete entry.browser.samples['grow-still-45']; }],
    [/native checkpoints/, ([entry]) => { delete entry.native['second-close-20']; }],
    [/reference angle duration/, ([entry]) => { entry.browser.samples['resize-reopen-start'].angleDuration = 150; }],
    [/native angle/, ([entry]) => { entry.native['close-25'].angle = 90; }],
    [/native height/, ([entry]) => { entry.native['grow-still-45'].height = 84; }],
    [/native clip continuity/, ([entry]) => { entry.native['grow-still-45'].height += 0.35; }],
    [/native height/, ([entry]) => { entry.native['reduce-grow'].height = 64; }],
    [/reference panel endpoint/, ([entry]) => {
      entry.browser.samples['grow-settled'].height = entry.native['grow-settled'].height = 64;
    }],
    [/native focus/, ([entry]) => { entry.native['body-reopen-35'].focus = 'none'; }],
    [/clock|interval/, ([entry]) => { entry.native['open-65'].time = 0; }]
  ];
  if (mode === 'live') {
    mutations.push([/synthetic clock/, ([entry]) => {
      for (const [key, time] of Object.entries(standard)) entry.native[key].time = time;
    }]);
  }
  for (const [reason, mutate] of mutations) {
    const modified = structuredClone(entries);
    mutate(modified);
    assert.throws(() => compare(modified, mode), reason);
  }
  console.log('Rejected ' + mutations.length + ' incomplete or corrupted matrices.');
}
console.log(JSON.stringify({mode, results}, null, 2));
