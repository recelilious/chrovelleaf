import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

export const pairedPhases = {
  'single-boundaries': ['below', 'openBelow', 'equalsMin', 'aboveMin', 'hostUpper', 'equalsMax', 'aboveMax', 'closed', 'repaired'],
  hour: ['hiddenBelow', 'opened', 'inside', 'restored'],
  minute: ['hiddenBelow', 'opened', 'inside', 'restored'],
  'range-boundaries': ['startBelow', 'bothOutside', 'endAbove', 'equal', 'reversed'],
  overnight: ['before', 'after', 'wrongNight', 'correctNight'],
  'interior-day': ['open'],
  'host-bounds': ['initial', 'tightened', 'inclusive'],
  pending: ['empty', 'pending', 'reopened', 'committed'],
  zoned: ['before', 'resolved'],
  'zoned-cross-day': ['equal', 'earlier'],
  'date-maximum': ['open'],
};

function assertKeys(object, keys, label) {
  assert.deepEqual(Object.keys(object).sort(), [...keys].sort(), label);
}

function controlledValue(state, label) {
  assert(Object.hasOwn(state, 'value'), `${label} missing controlled value`);
  return state.value;
}

export function comparePickerBounds(browser, native) {
  assert.equal(native.scale, 1);
  const browserPhases = {...pairedPhases, 'native-validation-timing': ['before', 'blur', 'popupEdit']};
  const nativePhases = {...pairedPhases, 'date-maximum': ['open', 'legacy']};
  for (const [side, traces, manifest] of [
    ['browser', browser.traces, browserPhases], ['native', native.traces, nativePhases],
  ]) {
    assertKeys(traces, Object.keys(manifest), `${side} cases`);
    for (const [name, phases] of Object.entries(manifest)) {
      assertKeys(traces[name], phases, `${side} ${name} phases`);
    }
  }

  const matched = {};
  for (const [name, phases] of Object.entries(pairedPhases)) {
    for (const phase of phases) {
      const label = `${name}.${phase}`;
      const expected = browser.traces[name][phase];
      const actual = native.traces[name][phase];
      const value = controlledValue(actual, `native ${label}`);
      assert.deepEqual(value, controlledValue(expected, `browser ${label}`), `${label} controlled value`);
      assert.equal(actual.open, expected.open, label);
      assert.equal(actual.anchorInvalid, expected.anchorInvalid, label);
      assert.deepEqual(actual.clocks, expected.open ? expected.clocks.map(clock => clock.invalid) : [], label);
      assert.deepEqual(actual.events, expected.events.map(([event, value]) =>
        event === 'open' ? value ? 'open' : 'close' : event), label);
      matched[label] = {anchorInvalid: actual.anchorInvalid, clockInvalid: actual.clocks, value};
    }
  }

  const timing = browser.traces['native-validation-timing'];
  const initialValue = browser.traces['single-boundaries'].below.value;
  assert.equal(controlledValue(timing.before, 'browser timing.before'), initialValue);
  assert.equal(controlledValue(timing.blur, 'browser timing.blur'), initialValue);
  assert.equal(controlledValue(timing.popupEdit, 'browser timing.popupEdit'), '2024-02-28T09:29:19');
  assert.equal(timing.before.anchorInvalid, false);
  assert.equal(timing.blur.anchorInvalid, false);
  assert.equal(timing.popupEdit.anchorInvalid, true);
  assert.deepEqual(timing.popupEdit.clocks.map(clock => clock.invalid), [false]);

  for (const precision of ['hour', 'minute']) assert.equal(browser.traces[precision].restored.focus, precision);
  assert.equal(browser.traces['single-boundaries'].closed.focus, 'Calendar');
  assert.equal(browser.traces.overnight.after.focus, 'Calendar');
  const days = browser.traces['single-boundaries'].openBelow.days.filter(day => /2[789] February 2024/.test(day.label));
  assert.deepEqual(days.map(day => !day.disabled), native.traces['single-boundaries'].openBelow.available);
  const legacy = native.traces['date-maximum'].legacy;
  assert.equal(controlledValue(legacy, 'native date-maximum.legacy'), browser.traces['date-maximum'].open.value);
  assert.equal(legacy.anchorInvalid, false);

  return {
    pairedStates: Object.keys(matched).length, matched,
    defaultBrowserValidation: {before: timing.before.anchorInvalid, afterAnchorBlur: timing.blur.anchorInvalid,
      afterPopupEdit: timing.popupEdit.anchorInvalid, popupClockAfterEdit: timing.popupEdit.clocks[0].invalid},
  };
}

async function main() {
  const [browserDir, nativeDir, output] = process.argv.slice(2);
  assert(browserDir && nativeDir, 'Pass browser and native capture directories, then an optional report file.');
  const read = async dir => JSON.parse(await readFile(join(dir, 'picker-bounds.json'), 'utf8'));
  const [browser, native] = await Promise.all([read(browserDir), read(nativeDir)]);
  const results = comparePickerBounds(browser, native);
  const {PNG} = await import('pngjs');
  async function dimensions(directory, name) {
    const {width, height} = PNG.sync.read(await readFile(join(directory, name)));
    return [width, height];
  }
  const invalidPopup = {
    browser: await dimensions(browserDir, 'browser-bounds-invalid.png'),
    native: await dimensions(nativeDir, 'native-bounds-invalid.png'),
  };
  const report = JSON.stringify({browser: browser.browser, sourceRevision: browser.upstream.commit,
    platform: native.platform, backend: native.backend, ...results, invalidPopup}, null, 2) + '\n';
  if (output) await writeFile(output, report);
  else process.stdout.write(report);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
