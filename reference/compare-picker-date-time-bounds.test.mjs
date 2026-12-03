import assert from 'node:assert/strict';
import {test} from 'node:test';
import {comparePickerBounds, pairedPhases} from './compare-picker-date-time-bounds.mjs';

function captures() {
  const initial = '2024-02-28T09:30:19';
  const state = () => ({value: initial, open: false, anchorInvalid: false, clocks: [], events: []});
  const traces = Object.fromEntries(Object.entries(pairedPhases).map(([name, phases]) => [name,
    Object.fromEntries(phases.map(phase => [phase, state()])),
  ]));
  traces['single-boundaries'].openBelow.days = [];
  traces['single-boundaries'].closed.focus = 'Calendar';
  traces.overnight.after.focus = 'Calendar';
  for (const precision of ['hour', 'minute']) traces[precision].restored.focus = precision;
  for (const phase of ['empty', 'pending', 'reopened']) traces.pending[phase].value = null;
  const native = {scale: 1, traces: structuredClone(traces)};
  native.traces['single-boundaries'].openBelow.available = [];
  native.traces['date-maximum'].legacy = state();
  traces['native-validation-timing'] = {
    before: state(), blur: state(),
    popupEdit: {...state(), value: '2024-02-28T09:29:19', anchorInvalid: true, clocks: [{invalid: false}]},
  };
  return {browser: {traces}, native};
}

test('the comparison requires every case and phase on both sides', () => {
  const {browser, native} = captures();
  assert.equal(comparePickerBounds(browser, native).pairedStates, 39);
  const missingBrowser = structuredClone(browser);
  delete missingBrowser.traces['zoned-cross-day'];
  assert.throws(() => comparePickerBounds(missingBrowser, native), /browser cases/);
  delete native.traces['zoned-cross-day'].equal;
  assert.throws(() => comparePickerBounds(browser, native), /native zoned-cross-day phases/);
});

test('the comparison checks controlled values without a value callback', () => {
  const {browser, native} = captures();
  const wrongValue = structuredClone(native);
  wrongValue.traces['single-boundaries'].below.value = '1900-01-01T00:00:00';
  assert.throws(() => comparePickerBounds(browser, wrongValue), /single-boundaries\.below controlled value/);
  wrongValue.traces['single-boundaries'].below.value = browser.traces['single-boundaries'].below.value;
  wrongValue.traces['single-boundaries'].hostUpper.value = '1900-01-01T00:00:00';
  assert.throws(() => comparePickerBounds(browser, wrongValue), /single-boundaries\.hostUpper controlled value/);
  delete browser.traces.pending.empty.value;
  assert.throws(() => comparePickerBounds(browser, native), /browser pending\.empty missing controlled value/);
});
