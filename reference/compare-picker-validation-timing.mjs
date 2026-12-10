import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir, output] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Pass browser and native directories, then an optional report destination.');
const read = async dir => JSON.parse(await readFile(join(dir, 'picker-validation-timing.json'), 'utf8'));
const [browser, native] = await Promise.all([read(browserDir), read(nativeDir)]);
assert.equal(browser.browser, '141.0.7390.37');
assert.equal(browser.upstream.commit, '064154814f6de5cd96968947b982431f8e6ff605');
assert.equal(native.scale, 1);

const paired = {};
const browserOnly = {};
const cases = [];
function exactKeys(object, keys, label) {
  assert.deepEqual(Object.keys(object).sort(), [...keys].sort(), label);
}

for (const kind of ['single', 'range']) {
  const range = kind === 'range';
  const phases = {
    host: ['initial', 'unchangedBlur', 'opened', 'cancelled', 'hostValid', 'hostInvalidWhileFocused',
      'hostThenBlur', 'hostRepairAfterError', 'validSubmitAfterError', 'forcedInvalid', 'releasedValid'],
    anchor: ['edited', ...(range ? ['secondEndpointFocus'] : []), 'blurred', 'repaired', 'repairBlurred'],
    popup: ['startEdited', ...(range ? ['endEdited'] : []), 'clockBlurred', ...(range ? ['endRepaired'] : []),
      'startRepaired', 'repairBlurred', 'closed', 'reopened'],
    cancel: ['markedClock', 'cancelled', 'reopened'],
    submit: ['invalidSubmit', 'reset', 'resubmitted'],
    selection: [...(range ? ['rangeAnchor'] : []), 'selected'],
  };
  for (const mode of ['default', 'aria']) {
    const defaultMode = mode === 'default';
    for (const [scenario, expectedPhases] of Object.entries(phases)) {
      const name = `${kind}.${mode}.${scenario}`;
      cases.push(name);
      const fixture = browser.traces[name];
      const local = native.traces[name];
      assert(fixture && local, `${name} missing case`);
      exactKeys(local, expectedPhases, `${name} native phases`);
      exactKeys(fixture, scenario === 'host' ? [...expectedPhases, 'forcedValid', 'removedOverride'] : expectedPhases,
        `${name} Chromium phases`);
      if (scenario === 'host') {
        assert.equal(fixture.forcedValid.anchor.invalid, false, `${name} browser controlled false`);
        assert.equal(fixture.removedOverride.anchor.invalid, true, `${name} browser restored validation`);
        browserOnly[name] = {forcedValid: fixture.forcedValid.anchor.invalid, removedOverride: fixture.removedOverride.anchor.invalid};
      }
      for (const phase of expectedPhases) {
        const label = `${name}.${phase}`;
        const expected = fixture[phase];
        const actual = local[phase];
        assert(Object.hasOwn(actual, 'value') && Object.hasOwn(expected, 'value'), `${label} missing controlled value`);
        assert.deepEqual(actual.value, expected.value, `${label} value`);
        assert.equal(actual.open, expected.open, `${label} popup open`);
        assert.deepEqual(actual.events, expected.events.map(([event, value]) =>
          event === 'open' ? value ? 'open' : 'close' : event), `${label} callback order`);
        assert.equal(actual.anchor.immediate, defaultMode ? expected.nativeInvalid : expected.anchor.invalid, `${label} anchor validity`);
        assert.equal(actual.anchor.shown, expected.anchor.marked, `${label} anchor decoration`);
        assert.equal(actual.anchor.shown, expected.anchor.errors.length > 0, `${label} anchor visible error`);
        assert.equal(actual.anchor.accessibleError, expected.anchor.invalid, `${label} anchor accessible validity`);
        assert.equal(actual.anchor.accessibleError, expected.anchor.describedErrors.length > 0, `${label} anchor accessible error`);
        assert.equal(actual.calendarError, expected.open && expected.calendarErrors.length > 0, `${label} calendar error`);
        const visibleClocks = expected.open ? expected.clocks : [];
        assert.equal(actual.clocks.length, visibleClocks.length, `${label} clock count`);
        for (const [i, clock] of visibleClocks.entries()) {
          const measured = actual.clocks[i];
          assert.equal(measured.immediate, defaultMode ? clock.nativeInvalid : clock.invalid, `${label} clock ${i} validity`);
          assert.equal(measured.shown, clock.marked, `${label} clock ${i} decoration`);
          assert.equal(measured.accessibleError, clock.invalid, `${label} clock ${i} accessible validity`);
          assert.equal(measured.accessibleError, clock.describedErrors.length > 0, `${label} clock ${i} accessible error`);
        }
        paired[label] = actual;
      }
    }
    assert.equal(browser.traces[`${kind}.${mode}.selection`].selected.focus, 'Calendar');
    assert.equal(browser.traces[`${kind}.${mode}.cancel`].cancelled.focus, 'Calendar');
  }
}
exactKeys(browser.traces, cases, 'Chromium cases');
exactKeys(native.traces, cases, 'native cases');

async function dimensions(directory, name) {
  const {width, height} = PNG.sync.read(await readFile(join(directory, name)));
  return [width, height];
}
const defaultOpen = {};
for (const kind of ['single', 'range']) {
  defaultOpen[kind] = {browser: await dimensions(browserDir, `browser-${kind}-default-open.png`),
    native: await dimensions(nativeDir, `native-${kind}-default-open.png`)};
}
const report = JSON.stringify({browser: browser.browser, platform: native.platform, backend: native.backend,
  scale: native.scale, pairedStates: Object.keys(paired).length, defaultOpen, browserOnly, paired}, null, 2) + '\n';
if (output) await writeFile(output, report);
else process.stdout.write(report);
