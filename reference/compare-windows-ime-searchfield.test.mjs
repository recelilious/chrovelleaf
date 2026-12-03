import assert from 'node:assert/strict';
import test from 'node:test';
import {locateCandidate} from './compare-windows-ime-editor-reference.mjs';
import {findPanel} from './measure-windows-ime-editors.mjs';
import {
  browserImeAction, nativeImeAction, nativeOrdinaryKey, requireMatchingCandidateOffsets, searchCaret,
} from './compare-windows-ime-searchfield.mjs';

const browserKey = (type, key, keyCode, isComposing) =>
  ({editor: 'query', type, key, keyCode, isComposing, isTrusted: true});
const processPress = browserKey('keydown', 'Process', 229, true);
const selected = [
  {editor: 'query', type: 'input', inputType: 'insertCompositionText', data: '你好', isComposing: true, isTrusted: true},
  {editor: 'query', type: 'compositionend', data: '你好', isTrusted: false},
  browserKey('keyup', '1', 49, false),
];

test('a browser candidate action needs new evidence in the focused search editor', () => {
  const before = {name: 'query', dom: [processPress, browserKey('keyup', 'o', 79, true)]};
  const snapshot = events => ({name: 'query', dom: [...before.dom, ...events]});
  browserImeAction(before, snapshot([processPress, ...selected]), '1', 49, '你好');
  assert.throws(() => browserImeAction(before, snapshot(selected), '1', 49, '你好'), /fresh Process keydown/);
  const foreign = {...selected[0], editor: 'notes'};
  assert.throws(() => browserImeAction(before, snapshot([processPress, foreign, ...selected.slice(1)]), '1', 49, '你好'),
    /active fixture editor/);
});

test('a native physical Return release must belong to the right pressed key and phase', () => {
  const release = {key: 'Named(Enter)', state: 'Released'};
  const ime = [{key: 'Named(Process)', state: 'Pressed'}, {preedit: ''}, {commit: 'nihao'}, release];
  nativeImeAction(ime, 'Named(Enter)', 'nihao');
  assert.throws(() => nativeImeAction(ime.slice(1), 'Named(Enter)', 'nihao'), /its own Process press/);
  const ordinary = [{key: 'Named(Enter)', state: 'Pressed'}, {action: 'search', value: 'Atlasnihao seed'}, release];
  nativeOrdinaryKey(ordinary, 'Named(Enter)');
  assert.throws(() => nativeOrdinaryKey(ordinary.slice(1), 'Named(Enter)'), /its own action phase/);
  assert.throws(() => nativeOrdinaryKey(ime, 'Named(Enter)'), /its own action phase/);
});

test('a jointly displaced SearchField caret and Pinyin panel fail the independent insertion witness', () => {
  const caret = [162, 193, 163, 209];
  const first = [120, 193, 121, 209];
  const panel = [163, 210, 802, 244];
  const witness = {expected: [162, 193, 162, 209], origin: [120, 193, 120, 209], viewport: [120, 185, 364, 225]};
  searchCaret(caret, first, witness);
  for (const [dx, dy] of [[40, 0], [0, 10]]) {
    const move = rect => rect.map((point, i) => point + (i % 2 === 0 ? dx : dy));
    assert.deepEqual(locateCandidate(move(panel), move(caret), [0, 0]).delta, [1, 1]);
    assert.throws(() => searchCaret(move(caret), first, witness), /independent DOM layout/);
  }
});

test('a native panel-only shift within locator tolerance fails each paired phase at either origin', () => {
  const width = 800;
  const height = 230;
  const baseline = {width, height, data: Buffer.alloc(width * height * 4, 255)};
  const panels = [
    ['cancelPreedit', 'cancel-preedit', 692],
    ['selectionPreedit', 'selection-preedit', 754],
    ['returnPreedit', 'return-preedit', 754],
  ];
  const measurePanel = (left, top, right, client, caret) => {
    const data = Buffer.from(baseline.data);
    for (let row = top; row < top + 34; row++) {
      data.fill(30, (row * width + left) * 4, (row * width + right) * 4);
    }
    return locateCandidate(findPanel(baseline, {width, height, data}), caret, client);
  };
  for (const [origin, dx, dy] of [['base', 0, 0], ['moved', 120, 70]]) {
    const browserClient = [48 + dx, 40 + dy];
    const nativeClient = [48 + dx, 71 + dy];
    const browserCaret = [162 + dx, 193 + dy, 163 + dx, 209 + dy];
    const nativeCaret = [162 + dx, 140 + dy, 163 + dx, 156 + dy];
    const browser = {};
    const native = {};
    const shifted = {};
    for (const [key, , right] of panels) {
      browser[key] = measurePanel(115, 170, right, browserClient, browserCaret);
      native[key] = measurePanel(115, 86, right, nativeClient, nativeCaret);
      shifted[key] = measurePanel(118, 86, right + 3, nativeClient, nativeCaret);
      assert.deepEqual(shifted[key].delta, [4, 1]);
      assert.deepEqual(native[key].delta, [1, 1]);
      assert.deepEqual(browser[key].delta, [1, 1]);
    }
    requireMatchingCandidateOffsets(browser, native, origin);
    for (const [key, phase] of panels) {
      assert.throws(() => requireMatchingCandidateOffsets(browser, {...native, [key]: shifted[key]}, origin),
        new RegExp(`at the ${origin} origin \\(${phase}\\)`));
    }
  }
});
