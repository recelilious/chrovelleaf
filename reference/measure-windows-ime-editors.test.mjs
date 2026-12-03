import assert from 'node:assert/strict';
import test from 'node:test';
import {measureWindowsImeEditors} from './measure-windows-ime-editors.mjs';

const client = [0, 0, 280, 180];
const notesViewport = [20, 60, 190, 122];
const tallText = Array.from({length: 12}, (_, index) =>
  'Line ' + String(index).padStart(2, '0') + ' atlas row').join('\n');
const offset = tallText.lastIndexOf(' atlas') + 6;
const commit = '你好';

function fill(image, [left, top, right, bottom], red) {
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = (y * image.width + x) * 4;
      image.data.fill(red, i, i + 3);
    }
  }
}

function fixture({dx = 0, dy = 0, transform = cases => cases} = {}) {
  const cases = [
    {name: 'single', editor: [20, 24, 190, 42], firstY: 26, caretX: 70, caretY: 26},
    {name: 'newline', editor: notesViewport, firstY: 62, caretX: 70, caretY: 74},
    {name: 'wrapped', editor: notesViewport, firstY: 62, caretX: 70, caretY: 74},
    {
      name: 'scrolled', editor: [20, -24, 190, 122], firstY: 62, caretX: 129 + dx, caretY: 110 + dy,
      firstCaret: {offset: 0}, caret: {offset},
      selected: {commit, value: tallText.slice(0, offset) + commit + tallText.slice(offset)},
    },
  ].map(sample => ({
    ...sample, client, firstClient: client, postCancelClient: client, selectionClient: client, cancelClient: client,
  }));
  const probe = {
    cases: transform(cases), focusRestored: true, testLayoutRestored: true, foregroundRestored: true,
    originalLayoutUnchanged: true, clipboardUnchanged: true, slintScale: 1, winitScale: 1, windowDpi: 96,
  };
  return measureWindowsImeEditors(probe, (sample, state) => {
    const [,, width, height] = client;
    const image = {width, height, data: new Uint8Array(width * height * 4).fill(255)};
    if (sample.name === 'scrolled') {
      // The independently visible glyphs stay fixed in both mutated scenarios.
      for (const top of [64, 76, 88, 100, 112]) fill(image, [25, top, 47, top + 6], 40);
    }
    if (state === 'first-blink-1') fill(image, [20, sample.firstY, 21, sample.firstY + 10], 40);
    const {caretX, caretY} = sample;
    if (state === 'baseline-blink-1') fill(image, [caretX, caretY, caretX + 1, caretY + 10], 40);
    if (state.endsWith('-preedit')) fill(image, [caretX + 1, caretY + 11, caretX + 115, caretY + 27], 40);
    return image;
  });
}

test('accepts the anchored candidate at the verified last visible document row', () => {
  const actual = fixture().cases.at(-1);
  assert.deepEqual(actual.viewport, notesViewport);
  assert.deepEqual(actual.caret, [129, 110, 130, 120]);
  assert.deepEqual(actual.scrollEvidence,
    {scroll: 84, documentRow: 11, documentColumn: 13, inkTop: 112, expectedCaretX: 129, expectedCaretY: [110, 120]});
  assert.deepEqual(actual.selection.fromCaretBottom, [1, 1]);
  assert.deepEqual(actual.cancellation.fromCaretBottom, [1, 1]);
});

test('rejects shifting the caret and both candidate panels outside the viewport', () => {
  assert.throws(() => fixture({dy: 20}), /outside the independent scrolled viewport/);
});

test('rejects shifting the caret and both candidate panels to another visible row', () => {
  assert.throws(() => fixture({dy: -12}), /did not align with the actual scrolled ink row/);
});

test('rejects shifting the caret and both candidate panels left on the same row', () => {
  assert.throws(() => fixture({dx: -40}), /did not align with the UIA insertion column/);
});

test('rejects replacing all four cases with copies of the single-line capture', () => {
  assert.throws(() => fixture({transform: cases => cases.map(() => structuredClone(cases[0]))}),
    /Expected the four distinct IME case IDs in fixture order/);
});

test('rejects relabeling the single-line capture as the other three IDs', () => {
  assert.throws(() => fixture({transform: cases => cases.map(({name}) => ({...cases[0], name}))}),
    /Expected a later visible row/);
});
