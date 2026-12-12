// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserFile, nativeFile, mode = '--candidate', ordinaryFile] = process.argv.slice(2);
assert(browserFile && nativeFile && ['--baseline', '--candidate'].includes(mode),
  'Usage: node tools/compare-segment-indicator-geometry.mjs BROWSER.json NATIVE.log [--baseline|--candidate] [ORDINARY.log]');
const read = file => readFileSync(file, 'utf8').trim();
const browser = JSON.parse(read(browserFile));
const labels = ['A', 'Medium', 'Longest label present'];
const frames = new Map();
const hits = new Map();
const standalone = new Map();
const comparisons = [];
const discrepancies = [];
let fixture;

for (const line of read(nativeFile).split(/\r?\n/)) {
  const [kind, profile, phase, ...fields] = line.split('\t');
  if (kind === 'fixture') fixture = {font: profile, scale: Number(phase)};
  if (kind === 'frame') {
    const [time, x, width, top, selected, commits, tray, height, tick] = fields;
    const key = profile + ':' + phase;
    if (!frames.has(key)) frames.set(key, []);
    frames.get(key).push({time: +time, x: +x, width: +width, top: +top, selected, commits: +commits,
      tray: +tray, height: +height, tick: +tick});
  }
  if (kind === 'hit' || kind === 'standalone') {
    const table = kind === 'hit' ? hits : standalone;
    const key = profile + ':' + phase;
    assert(!table.has(key), 'Duplicate ' + kind + ' ' + key);
    table.set(key, fields.map(Number));
  }
}
assert.deepEqual(fixture, {font: 'Arial', scale: 1});
assert.equal(browser.profiles.length, 32);
assert.equal(browser.comparison.length, 16);
const ordinary = ordinaryFile ? read(ordinaryFile).split(/\r?\n/)
  .filter(line => line.startsWith('ordinary\t')).map(line => line.split('\t').slice(1)) : [];
if (ordinaryFile) {
  assert.deepEqual(ordinary, mode === '--baseline' ? [
    ['false', 'false', 'c6c6c6', '8'], ['false', 'true', 'c6c6c6', '10'],
    ['true', 'false', '444444', '8'], ['true', 'true', '444444', '10'],
  ] : [
    ['false', 'false', 'dadada', '8'], ['false', 'true', 'dadada', '8'],
    ['true', 'false', '393939', '8'], ['true', 'true', '393939', '8'],
  ], 'Ordinary disabled two-pixel border and round-corner sample');
}

function check(pass, id, category, detail) {
  if (!pass) discrepancies.push({id, category, detail});
}

function relative(value, from, to) {
  return from + (to - from) * value;
}

function eased(progress) {
  let low = 0;
  let high = 1;
  for (let i = 0; i < 22; i++) {
    const t = (low + high) / 2;
    const x = 1.2 * (1 - t) * t * t + t * t * t;
    if (x < Math.max(0, Math.min(1, progress))) low = t;
    else high = t;
  }
  const t = (low + high) / 2;
  return 3 * (1 - t) * t * t + t * t * t;
}

function error(bounds, target) {
  return Math.max(Math.abs(bounds.x - target.x), Math.abs(bounds.width - target.width));
}

const geometryTolerance = 2.25;
for (const {family, explicitText, sample} of browser.comparison) {
  const standards = sample.standards === 'CSS1Compat';
  const widths = standards ? [33.34375, 73.796875, 157.875] :
    family === 'segment' ? [40, 61.796875, 145.875] : [40, 73.796875, 157.875];
  assert.deepEqual(sample.items.map(item => item.width), widths, family + ' ' + explicitText);
  assert(sample.items.every(item => item.min === (standards ? '32px' : '40px')));
  assert(sample.items.every(item => item.inlineEnd === '12px'
    && item.inlineStart === (!standards && family === 'segment' ? '0px' : '12px')));
}

for (const profile of browser.profiles) {
  const {rtl, touch, reduced, layout, still, motion} = profile;
  const id = [rtl ? 'rtl' : 'ltr', touch ? 'coarse' : 'fine', reduced ? 'reduced' : 'normal', layout].join('/');
  const series = phase => {
    const rows = frames.get(id + ':' + phase);
    assert(rows?.length >= 3, 'Missing or too-sparse frames for ' + id + ':' + phase);
    assert(rows.every(row => Number.isFinite(row.x) && row.width > 0), 'Marker palette mask missing on ' + id + ':' + phase);
    return rows;
  };
  if (layout === 'standalone') {
    assert.match(profile.upstreamError, /must be rendered inside a <SharedElementTransition>/);
    const paired = browser.profiles.find(p => p.rtl === rtl && p.touch === touch && p.reduced === reduced
      && p.layout === 'fit');
    for (const item of paired.still.settled.items) {
      const [width, minimum] = standalone.get(id + ':' + item.label) ?? [];
      assert.equal(minimum, parseFloat(item.min));
      assert(Math.abs(width - item.width) <= geometryTolerance, 'Native standalone metrics ' + id + ':' + item.label);
    }
    continue;
  }

  const item = Object.fromEntries(still.settled.items.map(item => [item.label, item]));
  assert(still.settled.items.every(item => item.font === (touch ? '17px / 22px Arial' : '14px / 18px Arial')
    && item.inlineStart === (touch ? '15px' : '12px') && item.inlineEnd === item.inlineStart));
  assert.equal(parseFloat(item.A.min), touch ? 40 : 32);
  const [a, b, c] = labels;
  const stable = {};
  for (const [phase, key] of [['mount', c], ['rest-a', a], ['rest-b', b]]) {
    const rows = series(phase);
    const last = rows.at(-1);
    const target = item[key];
    stable[key] = last;
    assert(last.time >= 205, 'Missing settled frame for ' + id);
    assert(rows.every(row => row.selected === key && row.commits === 0 && row.height === target.height));
    check(error(last, target) <= geometryTolerance, id, 'resting-marker', {phase, native: last, expected: target});
    check(Math.abs(last.tray - still.settled.tray.width) <= geometryTolerance, id, 'tray', last.tray);
    if (phase === 'mount') {
      assert.equal(still.mountLong.marker.animations.length, 0);
      assert.equal(still.firstLong.marker.animations.length, 0);
      assert.equal(still.firstLong.marker.radius, '10px');
      assert.equal(still.firstLong.marker.border, '2px');
      assert(error(still.mountLong.marker, target) < 0.05);
      assert(error(still.firstLong.marker, target) < 0.05);
      check(rows.every(row => error(row, last) <= 1), id, 'mount-motion', rows.slice(0, 3));
    }
    if (reduced) check(rows.every(row => error(row, last) <= 1), id, 'reduced-motion', phase);
  }
  for (const key of labels) {
    const [x, count] = hits.get(id + ':' + key) ?? [];
    const target = item[key];
    if (target.disabled) {
      assert.equal(count, 0);
      assert.deepEqual(motion.disabledActivation.commits, []);
    } else {
      check(Math.abs(x - 0.5 - target.x) <= geometryTolerance && Math.abs(count - target.width) <= geometryTolerance,
        id, 'pointer-bounds', {key, x, count, target});
    }
  }
  if (layout === 'narrow') continue;

  for (const [suffix, key] of [['a', a], ['b', b]]) {
    const reference = motion[key];
    const forward = series('forward-' + suffix);
    const returned = series('turn-' + suffix);
    const first = returned[0];
    assert(forward.every(row => row.selected === c && row.commits === 0));
    assert(returned.every(row => row.selected === key && row.commits === 0));
    assert(error(returned.at(-1), stable[key]) <= 1);
    if (reduced) {
      assert.equal(reference.interrupted.marker.properties, 'none');
      assert(error(reference.after[0].marker, item[key]) < 0.05);
      check(forward.every(row => error(row, stable[c]) <= 1) && returned.every(row => error(row, stable[key]) <= 1),
        id, 'reduced-motion', key);
      continue;
    }
    const referenceAt60 = reference.interrupted.marker;
    const origin = reference.start.marker;
    const e = eased(0.30);
    assert(error(referenceAt60, {x: relative(e, origin.x, item[c].x),
      width: relative(e, origin.width, item[c].width)}) < 0.1, 'Chromium controlled 60 ms sample');
    assert(error(reference.after[0].marker, referenceAt60) < 0.1, 'Chromium keeps the pre-interruption bounds');
    assert(reference.after.find(row => row.marker.animations.length)?.marker.animations
      .every(anim => anim.duration === 200 && anim.easing === 'cubic-bezier(0, 0, 0.4, 1)'),
    'Chromium applies the full easing and duration on the new instance');

    function fit(rows, start, end) {
      // Check both axes at the animation clock used by the renderer. Older
      // traces have only the setter's wall clock with a bounded phase offset.
      const renderClock = rows.every(row => Number.isFinite(row.tick));
      const time = row => renderClock ? row.tick : row.time;
      const offsets = renderClock ? [0] : Array.from({length: 13}, (_, index) => index - 6);
      assert(rows.filter(row => time(row) > 15 && time(row) < 180).length >= 3);
      return Math.min(...offsets.map(offset => Math.max(...rows.slice(1).map(row => {
        const e = eased((time(row) + offset) / 200);
        return error(row, {x: relative(e, start.x, end.x), width: relative(e, start.width, end.width)});
      }))));
    }
    const forwardError = fit(forward, stable[a], stable[c]);
    const returnError = fit(returned, first, stable[key]);
    check(forwardError <= 6 && returnError <= 6, id, 'trajectory', {key, forwardError, returnError});
    const before = forward.at(-1);
    const earlier = Number.isFinite(before.tick) ? before.tick : before.time;
    const sinceLast = returned[0].time + Math.max(0, 67 - before.time) + 12;
    const possibleTravel = Math.max(Math.abs(stable[c].x - stable[a].x), Math.abs(stable[c].width - stable[a].width))
      * (eased((earlier + sinceLast) / 200) - eased(earlier / 200));
    check(error(first, before) <= 3 + possibleTravel, id, 'retarget-continuity', {key, first, before});
    comparisons.push({id, key, forwardError, returnError});
  }
  const activated = series('activation');
  assert(activated.every(row => row.commits === 1 && row.selected === c), 'Native activation ' + id);
  assert(error(activated.at(-1), stable[c]) <= 1);
  assert.deepEqual(motion.activation.commits, [c]);
  if (!reduced) {
    assert(error(motion.optOut.marker, item[c]) < 0.05);
    check(series('opt-out').every(row => error(row, stable[c]) <= 1), id, 'motion-opt-out', 'first frame and after');
  }
}
assert.equal(standalone.size, 24);
assert.equal(hits.size, 72);
const summary = {mode, matrix: browser.profiles.length, framePhases: frames.size, hits: hits.size, standalone: standalone.size,
  ordinarySamples: ordinary.length,
  animatedTrajectories: comparisons.length, worstForwardError: Math.max(...comparisons.map(x => x.forwardError)),
  worstReturnError: Math.max(...comparisons.map(x => x.returnError)), discrepancies};
console.log(JSON.stringify(summary, null, 2));
if (mode === '--baseline') {
  assert(discrepancies.some(x => x.category === 'motion-opt-out'), 'Baseline must reproduce live reduced motion');
  assert(discrepancies.some(x => x.id === 'rtl/coarse/normal/narrow' && x.category === 'resting-marker'),
    'Baseline must reproduce narrow right-to-left overflow');
} else assert.equal(discrepancies.length, 0, 'Candidate differs from the measured contract.');
