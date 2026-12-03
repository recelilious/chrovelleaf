import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir, output] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Pass browser and native capture directories, then an optional report file.');
const read = async dir => JSON.parse(await readFile(join(dir, 'picker-bounds.json'), 'utf8'));
const browser = await read(browserDir);
const native = await read(nativeDir);
assert.equal(native.scale, 1);
const timing = browser.traces['native-validation-timing'];
assert.equal(timing.before.anchorInvalid, false);
assert.equal(timing.blur.anchorInvalid, false);
assert.equal(timing.popupEdit.anchorInvalid, true);
assert.deepEqual(timing.popupEdit.clocks.map(clock => clock.invalid), [false]);

const controlledValues = {
  'single-boundaries.hostUpper': '2024-02-28T17:45:39',
  'overnight.correctNight': '2024-02-29T01:00:00',
};
const matched = {};
for (const [name, reference] of Object.entries(browser.traces)) {
  if (name === 'native-validation-timing') continue;
  const testing = native.traces[name];
  assert(testing, name);
  for (const [phase, expected] of Object.entries(typeof reference.open === 'boolean' ? {open: reference} : reference)) {
    const label = `${name}.${phase}`;
    const actual = testing[phase];
    assert.equal(actual.open, expected.open, label);
    assert.equal(actual.anchorInvalid, expected.anchorInvalid, label);
    assert.deepEqual(actual.clocks, expected.open ? expected.clocks.map(clock => clock.invalid) : [], label);
    assert.deepEqual(actual.events, expected.events.map(([event, value]) =>
      event === 'open' ? value ? 'open' : 'close' : event), label);
    const value = controlledValues[label] ?? expected.events.findLast(([event]) => event === 'value')?.[1];
    if (value !== undefined) assert.deepEqual(actual.value, value, label);
    matched[label] = {anchorInvalid: actual.anchorInvalid, clockInvalid: actual.clocks, value: actual.value};
  }
}

for (const precision of ['hour', 'minute']) assert.equal(browser.traces[precision].restored.focus, precision);
assert.equal(browser.traces['single-boundaries'].closed.focus, 'Calendar');
assert.equal(browser.traces.overnight.after.focus, 'Calendar');
const days = browser.traces['single-boundaries'].openBelow.days.filter(day => /2[789] February 2024/.test(day.label));
assert.deepEqual(days.map(day => !day.disabled), native.traces['single-boundaries'].openBelow.available);
assert.equal(native.traces['date-maximum'].legacy.anchorInvalid, false);

async function dimensions(directory, name) {
  const {width, height} = PNG.sync.read(await readFile(join(directory, name)));
  return [width, height];
}
const invalidPopup = {
  browser: await dimensions(browserDir, 'browser-bounds-invalid.png'),
  native: await dimensions(nativeDir, 'native-bounds-invalid.png'),
};
const report = JSON.stringify({
  browser: browser.browser, sourceRevision: browser.upstream.commit, platform: native.platform,
  backend: native.backend, pairedStates: Object.keys(matched).length, matched, invalidPopup,
  defaultBrowserValidation: {before: timing.before.anchorInvalid, afterAnchorBlur: timing.blur.anchorInvalid,
    afterPopupEdit: timing.popupEdit.anchorInvalid, popupClockAfterEdit: timing.popupEdit.clocks[0].invalid},
}, null, 2) + '\n';
if (output) await writeFile(output, report);
else process.stdout.write(report);
