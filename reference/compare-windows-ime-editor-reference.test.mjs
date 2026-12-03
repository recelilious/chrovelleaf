import assert from 'node:assert/strict';
import test from 'node:test';
import {locateCandidate, requireFirstReturn, requirePreedit} from './compare-windows-ime-editor-reference.mjs';

const baseline = {name: 'title', value: 'Atlas seed', selection: [5, 5]};
const preedit = {
  focused: true, name: 'title', value: "Atlasni'hao seed", callbacks: [],
  dom: [
    {type: 'compositionstart', editor: 'title', isTrusted: true},
    {type: 'compositionupdate', editor: 'title', data: "ni'hao", isTrusted: true},
  ],
};
const firstReturn = {
  focused: true, value: 'Atlasnihao seed', selection: [10, 10], callbacks: [],
  dom: [
    {type: 'keydown', key: 'Process', keyCode: 229, isTrusted: true, isComposing: true},
    {type: 'input', data: 'nihao', isTrusted: true},
    {type: 'compositionend', data: 'nihao', isTrusted: false},
  ],
};

test('associates a surface with the trusted preedit at the captured insertion point', () => {
  assert.equal(requirePreedit({state: preedit}, baseline, /^ni'?hao$/), "ni'hao");
  assert.deepEqual(locateCandidate([89, 87, 728, 121], [136, 140, 137, 157], [48, 71]), {
    bounds: [137, 158, 776, 192], delta: [1, 1],
  });
});

test('rejects an unrelated candidate surface or an untrusted DOM composition update', () => {
  assert.throws(() => locateCandidate([209, 157, 848, 191], [136, 140, 137, 157], [48, 71]), /detached from the measured caret/);
  const wrongEditor = {...preedit, dom: preedit.dom.map(event => ({...event, editor: 'notes'}))};
  const synthetic = {...preedit, dom: preedit.dom.map(event => ({...event, isTrusted: false}))};
  for (const state of [wrongEditor, synthetic]) {
    assert.throws(() => requirePreedit({state}, baseline, /^ni'?hao$/), /trusted preedit in the active fixture editor/);
  }
});

test('preserves the trusted IME commit and rejects a form submit or extra newline on the first Return', () => {
  assert.equal(requireFirstReturn({baseline, firstReturn}), 'nihao');
  const submitted = {...firstReturn, callbacks: [{type: 'submit'}]};
  const insertedLine = {...firstReturn, value: 'Atlasnihao\n seed'};
  assert.throws(() => requireFirstReturn({baseline, firstReturn: submitted}), /submitted the form/);
  assert.throws(() => requireFirstReturn({baseline, firstReturn: insertedLine}), /changed text outside the original insertion point/);
});
