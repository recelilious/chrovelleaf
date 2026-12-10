// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkProviderModal, checkProviderRoute} from './numberfield-provider-check.mjs';

const key = 'increment/retain/focus-request';
const difference = (layer, property, expected, observed) => ({key, layer, property, expected, observed});
const gap = [
  difference('fixture focus and value vs Chromium DOM', 'owner', 'increment', 'after-amount'),
  difference('native provider vs Chromium AX and DOM', 'focused', true, false),
  difference('native provider vs Chromium AX and DOM', 'reportedOwners', ['increment'], ['after-amount'])
];
const check = (differences, attempt = true) =>
  checkProviderRoute({provider: 'AT-SPI', rows: [{key, attempt}], differences});

test('accepts the documented focus gap and a fully corrected request', () => {
  check(gap);
  check([]);
  assert.throws(() => check(gap.slice(1)), /focus-request/);
  assert.throws(() => check([...gap, difference('provider settled samples', 'focused', true, false)]), /focus-request/);
  assert.throws(() => check([], false), /focus-request/);
});

test('requires the actual focus owner and both provider witnesses on corrected routes', () => {
  const row = {key, attempt: true};
  const route = {provider: 'AT-SPI', rows: [row], requireDirectFocus: true};
  checkProviderRoute({...route, differences: []});
  for (const observed of gap) {
    assert.throws(() => checkProviderRoute({...route, differences: [observed]}), /focus-request/);
  }
  assert.throws(() => checkProviderRoute({...route, rows: [{...row, attempt: false}], differences: []}),
    /focus-request/);
});

test('rejects callback changes and missing held or fresh disabled requests', () => {
  const action = 'decrement/depart/disabled-action';
  for (const provider of ['UI Automation', 'AT-SPI']) {
    const outcome = provider === 'UI Automation' ? {exception: 'ElementNotEnabledException'} : true;
    const attempt = {held: outcome, fresh: outcome};
    const route = {provider, rows: [{key: action, attempt}], differences: []};
    checkProviderRoute(route);
    assert.throws(() => checkProviderRoute({...route, differences: [{key: action, property: 'changes'}]}),
      /disabled-action/);
    for (const kind of ['held', 'fresh']) {
      const rows = [{key: action, attempt: {...attempt, [kind]: 'unavailable'}}];
      assert.throws(() => checkProviderRoute({...route, rows}), new RegExp('disabled-action/' + kind));
    }
  }
});

test('requires modal focus, blocked actions and restored focus', () => {
  const sample = (owner, closeExposed, backgroundEnabled) => ({
    internal: {owner, value: 7, changes: 0, disabled: false, editorFocused: false},
    focusedOwners: [owner], closeExposed, backgroundEnabled
  });
  const open = sample('Close provider modal', true, null);
  const closed = sample('After provider amount', false, true);
  const modal = {opened: open, afterFocus: open, afterAction: open, closed,
    focusAttempt: false, actionAttempt: false, closeAttempt: true};
  const route = {provider: 'AT-SPI', profile: 'extended'};
  checkProviderModal({...route, modal});
  assert.throws(() => checkProviderModal(route), /Missing modal/);
  assert.throws(() => checkProviderModal({...route, modal: {...modal, focusAttempt: undefined}}), /focusAttempt/);
  assert.throws(() => checkProviderModal({...route, modal: {...modal, afterFocus: {
    ...open, focusedOwners: ['Increase Provider amount']
  }}}), /afterFocus/);
  assert.throws(() => checkProviderModal({...route, modal: {...modal, afterAction: {
    ...open, internal: {...open.internal, value: 9, changes: 1}
  }}}), /afterAction/);
  assert.throws(() => checkProviderModal({...route, modal: {...modal, closed: open}}), /closed/);
});
