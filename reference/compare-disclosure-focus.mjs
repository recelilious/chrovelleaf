import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [browserRoot, nativeRoot, mode] = process.argv.slice(2);
assert.ok(browserRoot && nativeRoot && ['stock', 'policy'].includes(mode),
  'usage: node reference/compare-disclosure-focus.mjs <browser-root> <native-root> <stock|policy>');

const pointerCases = {
  exposed: {hit: 'body', focus: 'body', accepts: true},
  padding: {hit: 'panel', focus: 'none', accepts: false},
  outside: {hit: 'outside', focus: 'none', accepts: false},
  neighbor: {hit: 'neighbor', focus: 'neighbor', accepts: true},
  disabled: {hit: 'accessory', focus: 'none', accepts: false},
  'disabled-open': {hit: 'accessory', focus: 'none', accepts: false},
};
const pointerPhases = ['before', 'down', 'up', 'afterKey'];
const cases = {
  ...Object.fromEntries(Object.keys(pointerCases).map(name => [name, pointerPhases])),
  reversal: ['closing', 'reversing', 'open', 'grown'],
  reduced: ['before', 'immediate', 'stable', 'tab']
};

function geometry(value, size) {
  assert.ok(Array.isArray(value) && value.length === size && value.every(Number.isFinite));
  return value;
}
function contains([x, y, width, height], [px, py]) {
  return px >= x && px < x + width && py >= y && py < y + height;
}
function readNumberList(value, length) {
  return geometry(value.split(',').map(part => part === '' ? NaN : Number(part)), length);
}

for (const control of ['accordion', 'disclosure']) {
  const browser = JSON.parse(await readFile(join(browserRoot, control, 'focus.json'), 'utf8'));
  assert.deepEqual([browser.control, browser.chromium, browser.s2, browser.commit, browser.reactAria, browser.reactAriaCommit],
    [control, '141.0.7390.37', '1.8.2', '064154814f6de5cd96968947b982431f8e6ff605',
      '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc']);
  assert.deepEqual(Object.keys(browser.cases), Object.keys(cases), 'every browser case is required');
  const [header, ...lines] = (await readFile(join(nativeRoot, control, 'focus.tsv'), 'utf8')).trimEnd().split(/\r?\n/);
  assert.equal(header, control + '\t' + mode);
  const fields = lines.map(line => line.split('\t'));
  assert.deepEqual(fields.map(row => row.slice(0, 2)), Object.entries(cases)
    .flatMap(([name, phases]) => phases.map(phase => [name, phase])), 'every native sample is required');
  assert.ok(fields.every(row => row.length === 11), "every native field is required");
  const native = {};
  for (const [name, phase, focus, input, accessory, body, panelBounds, bodyBounds, point, accessible, value = '', ...extra] of fields) {
    assert.equal(extra.length, 0);
    assert.ok(['true', 'false'].includes(accessible));
    assert.ok(['0', '1'].includes(body) && accessory === '0');
    (native[name] ??= {})[phase] = {
      focus, input, counts: [0, Number(body)], panel: readNumberList(panelBounds, 4), body: readNumberList(bodyBounds, 4),
      point: point === '-' ? null : readNumberList(point, 2), accessible: accessible === 'true', neighborValue: value
    };
  }

  let activations = 0;
  let value = '';
  for (const [name, expected] of Object.entries(pointerCases)) {
    const ref = browser.cases[name];
    assert.deepEqual(Object.keys(ref), ['hit', 'point', ...pointerPhases]);
    assert.equal(ref.hit, expected.hit, name + ' Chromium hit');
    for (const phase of pointerPhases) {
      const label = control + '/' + name + '/' + phase;
      const sample = native[name][phase];
      const refSample = ref[phase];
      const isBefore = phase === 'before';
      const startFocus = name === 'disabled-open' ? 'title' : 'body';
      const expectedFocus = isBefore ? startFocus : expected.focus;
      const nativeFocus = mode === 'stock' && expectedFocus === 'none' ? startFocus : expectedFocus;
      const count = activations + (name === 'exposed' && (phase === 'up' || phase === 'afterKey') ? 1 : 0);
      const expectedValue = name === 'neighbor' && phase === 'afterKey' ? 'x' : value;

      assert.equal(refSample.focus, expectedFocus, label + ' Chromium focus');
      assert.equal(sample.focus, nativeFocus, label + ' native focus');
      assert.deepEqual(sample.counts, [0, count], label + ' native activations');
      assert.deepEqual(refSample.counts, [0, count], label + ' Chromium activations');
      assert.equal(sample.neighborValue, expectedValue, label + ' native neighbor text');
      assert.equal(refSample.neighborValue, expectedValue, label + ' Chromium neighbor text');
      assert.equal(refSample.hidden, false);
      assert.equal(refSample.ariaHidden, name !== 'disabled-open');
      assert.ok(sample.accessible, label + ' closing native body remains present');
      if (phase === 'down') {
        assert.equal(sample.input, expected.accepts ? 'accepted' : 'rejected', label + ' native pointer routing');
      } else if (phase === 'up') {
        assert.ok(['accepted', 'rejected'].includes(sample.input));
        if (name === 'exposed') assert.equal(sample.input, 'accepted', label + ' body release');
      } else {
        assert.equal(sample.input, '-');
      }

      for (const [row, point] of [[sample, sample.point], [refSample, ref.point]]) {
        const panel = geometry(row.panel, 4);
        const body = geometry(row.body, 4);
        geometry(point, 2);
        if (name === 'disabled-open') assert.equal(panel[3], 64, label + ' settled open panel');
        else assert.ok(panel[3] > 13 && panel[3] < 46, label + ' meaningful partial clip');
        if (name === 'exposed' || name === 'padding') {
          assert.ok(contains(panel, point), label + ' point inside the panel');
          assert.equal(contains(body, point), name === 'exposed', label + ' point relative to the child');
        } else if (name === 'outside' || name === 'neighbor') {
          assert.ok(contains(body, point) && !contains(panel, point), label + ' point beyond the clip');
        }
      }
    }
    if (name === 'exposed') ++activations;
    if (name === 'neighbor') value = 'x';
  }

  const finalCounts = [0, 1];
  for (const trace of [browser.cases, native]) {
    assert.deepEqual(Object.keys(trace.reversal), cases.reversal);
    const {closing, reversing, open, grown} = trace.reversal;
    assert.ok(closing.panel[3] > 13 && reversing.panel[3] > closing.panel[3] && reversing.panel[3] < 64,
      'reverse from the current height without jumping');
    assert.equal(open.panel[3], 64, 'expanded panel');
    assert.equal(grown.panel[3], 84, 'live content growth');
    for (const row of Object.values(trace.reversal)) {
      assert.equal(row.focus, 'body', 'reversal and growth retain the body focus');
      assert.deepEqual(row.counts, finalCounts, 'reversal and growth are silent');
      assert.equal(row.neighborValue, 'x', 'neighbor state survives');
    }
    assert.deepEqual(Object.keys(trace.reduced), cases.reduced);
    const {before, immediate, stable, tab} = trace.reduced;
    assert.equal(before.focus, 'body');
    assert.equal(before.panel[3], 84);
    assert.ok(['body', 'none'].includes(immediate.focus), 'same-task reduced-motion focus');
    assert.equal(stable.focus, 'none', 'stable reduced-motion focus');
    assert.equal(tab.focus, 'after', 'Tab skips the zero-height body');
    for (const row of [immediate, stable, tab]) {
      assert.equal(row.panel[3], 0, 'reduced-motion close is immediate');
      assert.deepEqual(row.counts, finalCounts, 'host close does not activate anything');
    }
  }
  assert.equal(browser.cases.reduced.stable.hidden, true);
  assert.equal(native.reversal.open.accessible, true);
  assert.equal(native.reduced.immediate.accessible, false);
  assert.equal(native.reduced.stable.accessible, false);
  assert.equal(native.reduced.tab.accessible, false);
  console.log(control + ' ' + mode + ': ' + fields.length + ' focus checkpoints passed');
}
