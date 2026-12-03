import assert from 'node:assert/strict';
import test from 'node:test';
import {locateCandidate, requireFirstReturn, requireOrdinaryReturn, requirePreedit} from './compare-windows-ime-editor-reference.mjs';

const baseline = {name: 'title', value: 'Atlas seed', selection: [5, 5]};
const preedit = {
  focused: true, name: 'title', value: "Atlasni'hao seed", callbacks: [],
  dom: [
    {type: 'compositionstart', editor: 'title', isTrusted: true},
    {type: 'compositionupdate', editor: 'title', data: "ni'hao", isTrusted: true},
  ],
};

function returnSample(editor = 'title') {
  const baselineState = {...baseline, name: editor};
  const key = (type, name, keyCode, isComposing) => ({type, editor, key: name, keyCode, isTrusted: true, isComposing});
  const returnPreedit = {state: {...preedit, name: editor, dom: [
    ...preedit.dom.map(event => ({...event, editor})),
    key('keydown', 'Process', 229, true),
    key('keyup', 'Process', 229, true),
  ]}};
  const firstReturn = {
    focused: true, name: editor, value: 'Atlasnihao seed', selection: [10, 10], callbacks: [],
    dom: [
      ...returnPreedit.state.dom,
      key('keydown', 'Process', 229, true),
      {type: 'compositionupdate', editor, data: 'nihao', isTrusted: true},
      {type: 'input', editor, inputType: 'insertCompositionText', data: 'nihao', isTrusted: true, isComposing: true},
      {type: 'compositionend', editor, data: 'nihao', isTrusted: false},
      key('keyup', 'Process', 229, false),
    ],
  };
  const plainReturn = {
    focused: true, name: editor, value: firstReturn.value, callbacks: [{type: 'submit'}],
    dom: [
      ...firstReturn.dom,
      key('keydown', 'Enter', 13, false),
      key('keyup', 'Enter', 13, false),
    ],
  };
  if (editor === 'notes') {
    plainReturn.value = 'Atlasnihao\n seed';
    plainReturn.callbacks = [{type: 'edit'}];
    plainReturn.dom.splice(-1, 0, {type: 'input', editor, inputType: 'insertLineBreak', isTrusted: true});
  }
  return {baseline: baselineState, returnPreedit, firstReturn, plainReturn};
}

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
  const sample = returnSample();
  const {firstReturn} = sample;
  assert.equal(requireFirstReturn(sample), 'nihao');
  const submitted = {...firstReturn, callbacks: [{type: 'submit'}]};
  const insertedLine = {...firstReturn, value: 'Atlasnihao\n seed'};
  assert.throws(() => requireFirstReturn({...sample, firstReturn: submitted}), /submitted the form/);
  assert.throws(() => requireFirstReturn({...sample, firstReturn: insertedLine}), /changed text outside the original insertion point/);
});

test('rejects the earlier composing key when first Return has no fresh keydown and ends with ordinary Enter', () => {
  const sample = returnSample();
  const start = sample.returnPreedit.state.dom.length;
  sample.firstReturn.dom.splice(start, 1);
  const up = sample.firstReturn.dom.at(-1);
  sample.firstReturn.dom[sample.firstReturn.dom.length - 1] = {...up, key: 'Enter', keyCode: 13};
  assert.throws(() => requireFirstReturn(sample), /fresh trusted Process\/229/);
});

test('requires first Return evidence to occur after the preedit snapshot and in the same editor', () => {
  for (const type of ['compositionupdate', 'input', 'compositionend']) {
    const sample = returnSample();
    const {dom} = sample.firstReturn;
    const before = sample.returnPreedit.state.dom;
    const index = dom.findIndex((event, i) => i >= before.length && event.type === type);
    const [event] = dom.splice(index, 1);
    dom.splice(before.length, 0, event);
    before.push(event);
    assert.throws(() => requireFirstReturn(sample), /fresh trusted composition|end the browser composition/);

    const foreign = returnSample();
    foreign.firstReturn.dom[index] = {...event, editor: 'notes'};
    assert.throws(() => requireFirstReturn(foreign), /active fixture editor/);
  }
});

test('ordinary Return requires fresh ordinary keys and the expected action in its editor', () => {
  requireOrdinaryReturn(returnSample());
  requireOrdinaryReturn(returnSample('notes'));

  const borrowed = returnSample();
  const {firstReturn, plainReturn} = borrowed;
  const [down] = plainReturn.dom.slice(firstReturn.dom.length);
  firstReturn.dom.push(down);
  assert.throws(() => requireOrdinaryReturn(borrowed), /fresh trusted Enter\/13/);

  const foreign = returnSample('notes');
  const index = foreign.firstReturn.dom.length;
  foreign.plainReturn.dom[index] = {...foreign.plainReturn.dom[index], editor: 'title'};
  assert.throws(() => requireOrdinaryReturn(foreign), /active fixture editor/);

  const missingInput = returnSample('notes');
  missingInput.plainReturn.dom.splice(-2, 1);
  assert.throws(() => requireOrdinaryReturn(missingInput), /input did not match the active editor/);
});
