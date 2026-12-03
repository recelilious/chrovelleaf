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

function fixture({shiftedCase = 'scrolled', dx = 0, dy = 0, transform = cases => cases} = {}) {
  const cases = [
    {
      name: 'single', editor: [20, 24, 190, 42], firstY: 28, caretX: 62, caretY: 28,
      seed: 'Atlas seed', offset: 5, inkRows: [30],
    },
    {
      name: 'newline', editor: notesViewport, firstY: 60, caretX: 70, caretY: 72,
      seed: 'first line\nsecond row\nthird line', offset: 17, inkRows: [64, 76, 88],
    },
    {
      name: 'wrapped', editor: notesViewport, firstY: 60, caretX: 79, caretY: 72,
      seed: 'alpha bravo charlie delta echo foxtrot golf', offset: 27, inkRows: [64, 76, 88],
    },
    {
      name: 'scrolled', editor: [20, -24, 190, 122], firstY: 60, caretX: 129, caretY: 108,
      seed: tallText, offset, inkRows: [64, 76, 88, 100, 112],
    },
  ].map(sample => ({
    ...sample, client, firstClient: client, postCancelClient: client, selectionClient: client, cancelClient: client,
    firstCaret: {offset: 0}, caret: {offset: sample.offset},
    selected: {commit, value: sample.seed.slice(0, sample.offset) + commit + sample.seed.slice(sample.offset)},
    caretX: sample.caretX + (sample.name === shiftedCase ? dx : 0),
    caretY: sample.caretY + (sample.name === shiftedCase ? dy : 0),
  }));
  const probe = {
    cases: transform(cases), focusRestored: true, testLayoutRestored: true, foregroundRestored: true,
    originalLayoutUnchanged: true, clipboardUnchanged: true, slintScale: 1, winitScale: 1, windowDpi: 96,
  };
  return measureWindowsImeEditors(probe, (sample, state) => {
    const [,, width, height] = client;
    const image = {width, height, data: new Uint8Array(width * height * 4).fill(255)};
    // The independently visible glyphs stay fixed in every mutated scenario.
    for (const top of sample.inkRows) fill(image, [25, top, 47, top + 6], 120);
    if (state === 'first-blink-1') fill(image, [20, sample.firstY, 21, sample.firstY + 10], 40);
    const {caretX, caretY} = sample;
    if (state === 'baseline-blink-1') fill(image, [caretX, caretY, caretX + 1, caretY + 10], 40);
    if (state.endsWith('-preedit')) fill(image, [caretX + 1, caretY + 11, caretX + 115, caretY + 27], 40);
    return image;
  });
}

test('accepts the four independently located insertions, including the soft line start', () => {
  const {cases} = fixture();
  assert.deepEqual(cases.map(({insertionEvidence: e}) => [e.row, e.lineStart, e.column, e.expectedCaretX]),
    [[0, 0, 5, 62], [1, 11, 6, 70], [1, 20, 7, 79], [11, 198, 13, 129]]);
  const actual = cases.at(-1);
  assert.deepEqual(actual.viewport, notesViewport);
  assert.deepEqual(actual.caret, [129, 108, 130, 118]);
  assert.deepEqual(actual.insertionEvidence,
    {scroll: 84, documentRow: 11, row: 11, lineStart: 198, column: 13, inkTop: 112, expectedCaretX: 129, expectedCaretY: [108, 118]});
  assert.deepEqual(actual.selection.fromCaretBottom, [1, 1]);
  assert.deepEqual(actual.cancellation.fromCaretBottom, [1, 1]);
});

test('rejects shifting the caret and both candidate panels outside the viewport', () => {
  assert.throws(() => fixture({dy: 20}), /outside the independent scrolled viewport/);
});

for (const [name, dy] of [['single', 3], ['newline', 12], ['wrapped', 12], ['scrolled', -12]]) {
  test(`rejects shifting the ${name} caret and panels together within the viewport`, () => {
    assert.throws(() => fixture({shiftedCase: name, dx: -40}), /did not align with the UIA insertion column/);
    assert.throws(() => fixture({shiftedCase: name, dy}), new RegExp(`did not align with the actual ${name} ink row`));
  });
}

test('rejects replacing all four cases with copies of the single-line capture', () => {
  assert.throws(() => fixture({transform: cases => cases.map(() => structuredClone(cases[0]))}),
    /Expected the four distinct IME case IDs in fixture order/);
});

test('rejects relabeling the single-line capture as the other three IDs', () => {
  assert.throws(() => fixture({transform: cases => cases.map(({name}) => ({...cases[0], name}))}),
    /Expected a later explicit row/);
});
