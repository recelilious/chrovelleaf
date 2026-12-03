import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir, output] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Pass browser and native capture directories, followed by an optional report file.');
const readTrace = async dir => JSON.parse(await readFile(join(dir, 'popup-times.json'), 'utf8'));
const browser = await readTrace(browserDir);
const native = await readTrace(nativeDir);
const reference = browser.traces;
const actual = native.traces;
const segments = state => state.popup.map(([, display]) => display);
const commit = state => state.events.findLast(([name]) => name === 'value')?.[1];
const density = native.scale;
assert.equal(density, 1);

for (const kind of ['single', 'range']) {
  for (const precision of ['day', 'hour', 'minute', 'second']) {
    const id = kind + '-' + precision;
    const expected = reference[id];
    const tested = actual[id];
    assert.deepEqual(tested.popup, segments(expected.open), id);
    assert.equal(tested.surface.width, actual[kind + '-day'].surface.width, id);
    if (precision === 'day') continue;
    for (const phase of ['startEdit', 'endEdit', 'anchorEdit'].filter(phase => expected[phase])) {
      assert.equal(expected[phase].open, true, `${id} ${phase}`);
      assert.deepEqual(tested[phase], commit(expected[phase]), `${id} ${phase}`);
    }
    assert.deepEqual(expected.hostEdit.events, expected.anchorEdit.events, id);
    assert.equal(tested.hostHour, segments(expected.hostEdit)[0], id);
    assert.equal(expected.escape.focus, 'Calendar', id);
    assert.equal(tested.buttonRestored, true, id);
    assert.equal(expected.segmentRestore.focus, 'hour', id);
    assert.equal(tested.segmentRestored, true, id);
  }
  const blank = reference[kind + '-blank'];
  assert.equal(commit(blank.timeOnly), undefined, kind);
  assert.deepEqual(actual[kind + '-blank'].reopened.map(Number), segments(blank.reopened).slice(0, 2).map(Number));
  assert.deepEqual(actual[kind + '-blank'].timeFirst, commit(blank.committed), kind);
  const dateFirst = reference[kind + '-date-first'];
  assert.equal(commit(dateFirst.dateOnly), undefined, kind);
  assert.deepEqual(actual[kind + '-blank'].dateFirst, commit(dateFirst.timed), kind);
  assert.equal(reference[kind + '-disabled'].open, false, kind);
  assert.equal(reference[kind + '-disabled'].triggerDisabled, true, kind);
  assert.equal(reference[kind + '-locked'].readOnly.triggerDisabled, true, kind);
  assert.equal(reference[kind + '-locked'].readOnly.open, true, kind);
  assert(commit(reference[kind + '-locked'].popupEdit), kind);
}
assert.equal(actual.locked.readOnlyNoChange, true);
assert.equal(actual.locked.disabledClosed, true);
assert.equal(reference.localized.direction, 'rtl');
assert.deepEqual(actual.localized, {popup: segments(reference.localized), rtl: true});
assert.deepEqual(actual['keyboard-reverse'].grid, commit(reference['single-reverse']));
assert.deepEqual(actual['keyboard-reverse'].endPeriod, commit(reference['range-reverse'].edit));
assert.deepEqual(reference['range-reverse'].stops, ['Next', 'Previous', 'dayPeriod']);
for (const method of ['tab', 'pointer']) {
  const {preview, departed} = reference['range-preview-' + method];
  assert.equal(commit(preview), undefined, method);
  const tested = actual['range-preview-departure'][method];
  assert.equal(tested.open, departed.open, method);
  assert.deepEqual(tested.value, commit(departed), method);
  assert.deepEqual(tested.events, departed.events.map(([event, value]) =>
    'date-range-picker:' + (event === 'value' ? 'changed' : value ? 'open' : 'close')), method);
}

const images = {};
for (const kind of ['single', 'range']) {
  const name = `${kind}-second`;
  const expected = PNG.sync.read(await readFile(join(browserDir, `browser-${name}.png`)));
  const tested = PNG.sync.read(await readFile(join(nativeDir, `native-popup-${name}.png`)));
  const width = Math.min(tested.width, expected.width);
  const height = Math.min(tested.height, expected.height);
  let delta = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        delta += Math.abs(expected.data[(y * expected.width + x) * 4 + channel]
          - tested.data[(y * tested.width + x) * 4 + channel]);
      }
    }
  }
  images[name] = {browser: [expected.width, expected.height], native: [tested.width, tested.height],
    overlap: [width, height], meanAbsoluteRgb: Number((delta / (width * height * 3)).toFixed(3))};
}
const range = actual['range-second'];
const [left, right] = reference['range-second'].open.geometry.groups;
const labelStep = {
  browser: Math.round(right.bounds[0] - left.bounds[0]),
  native: range.endField.x - range.field.x,
};
assert.equal(labelStep.native, labelStep.browser);
assert.equal(range.endField.x - range.field.x - range.field.width, 16);

const report = JSON.stringify({browser: browser.browser, sourceRevision: browser.upstream.commit,
  platform: native.platform, backend: native.backend, scale: density, labelStep, images,
  readOnlyDifference: 'The pinned Alt+Down path opens an editable popup. Native opening and mutation stay guarded.',
  cases: Object.keys(actual)}, null, 2) + '\n';
if (output) await writeFile(output, report);
else process.stdout.write(report);
