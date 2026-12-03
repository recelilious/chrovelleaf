import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, parse, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

// The fixture uses Courier New from the Windows host at the M token size (14px).
// cour.ttf gives the ASCII glyphs and space an advance of 1229 units at 2048 units/em.
export const courierNewAdvance = 14 * 1229 / 2048;

export function findPanel(before, active) {
  // The tested Windows theme renders the opaque Pinyin surface dark and the shadow lighter.
  const rows = [];
  for (let y = 0; y < active.height; y++) {
    let run;
    let longest;
    for (let x = 0; x < active.width; x++) {
      const i = (y * active.width + x) * 4;
      const dark = Math.max(active.data[i], active.data[i + 1], active.data[i + 2]) <= 100;
      const changed = [0, 1, 2].some(channel => before.data[i + channel] - active.data[i + channel] > 25);
      if (!dark || !changed) continue;
      // Short gaps accommodate the labels painted over the opaque panel. Nearby
      // reflowed text must be excluded from the candidate window's bounds.
      if (!run || x - run.right > 9) run = {left: x, right: x + 1, pixels: 0};
      run.right = x + 1;
      run.pixels++;
      if (!longest || run.pixels > longest.pixels) longest = run;
    }
    if (!longest || longest.pixels < 100) continue;
    const {left: first, right: last} = longest;
    if (rows.length) assert(y <= rows.at(-1).y + 2, 'Found multiple wide changed regions.');
    rows.push({first, last, y});
  }
  if (rows.length < 12) return null;
  // Below the labels and above the rounded corners, the opaque side edges
  // are stable even if the underlying soft wrap changed on the row above.
  const edges = rows.slice(Math.floor(rows.length * 0.65), Math.ceil(rows.length * 0.85));
  const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const bounds = [median(edges.map(row => row.first)), rows[0].y,
    median(edges.map(row => row.last)), rows.at(-1).y + 1];
  assert(bounds[0] > 0 && bounds[2] < active.width && bounds[1] > 0 && bounds[3] < active.height,
    'The candidate surface extends outside the owned client crop.');
  return bounds;
}

function blink(before, after) {
  let left = before.width;
  let top = before.height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < before.height; y++) {
    for (let x = 0; x < before.width; x++) {
      const i = (y * before.width + x) * 4;
      if (Math.abs(before.data[i] - after.data[i]) < 65) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const width = right - left;
  const height = bottom - top;
  return width > 0 && width <= 5 && height >= 8 && height <= 44 ? [left, top, right, bottom] : null;
}

export function paintedCaret(read, sample, prefix, rect, baseline) {
  const frames = [baseline, ...[1, 2].map(frame => read(sample, prefix + '-blink-' + frame, rect))];
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    const bounds = blink(frames[a], frames[b]);
    if (!bounds) continue;
    const [left, top, right, bottom] = bounds;
    let difference = 0;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const i = (y * baseline.width + x) * 4;
        difference += frames[a].data[i] - frames[b].data[i];
      }
    }
    assert(difference !== 0, 'Could not distinguish the caret-free frame.');
    return {bounds: bounds.map((point, i) => point + rect[i % 2]), textFrame: difference > 0 ? frames[a] : frames[b]};
  }
  assert.fail(`No isolated painted caret blink in ${sample.name} ${prefix}.`);
}

function intersection(a, b) {
  return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
}

function assertCaretVisible(caret, viewport, name) {
  assert.deepEqual(intersection(caret, viewport), caret, `Painted caret lies outside the independent ${name} viewport.`);
}

function rowTops(image, client, viewport, scale, repeatedPrefix) {
  // The scroll case has the same "Line " glyphs at the start of every row.
  // The other cases use the caret-free image across the editable text lane.
  const left = Math.ceil(viewport[0] - client[0] + 3 * scale);
  const right = Math.floor((repeatedPrefix ? viewport[0] + 29 * scale : viewport[2] - 3 * scale) - client[0]);
  const borderInset = repeatedPrefix ? 0 : Math.ceil(scale);
  const glyphGap = Math.ceil(3 * scale);
  const rows = [];
  let lastInk = -Infinity;
  for (let y = Math.ceil(viewport[1]) + borderInset; y < Math.floor(viewport[3]) - borderInset; y++) {
    let hasInk = false;
    for (let x = left; x < right; x++) {
      const i = ((y - client[1]) * image.width + x) * 4;
      if (Math.max(image.data[i], image.data[i + 1], image.data[i + 2]) < 150) {
        hasInk = true;
        break;
      }
    }
    if (hasInk) {
      if (y - lastInk > glyphGap) rows.push(y);
      lastInk = y;
    }
  }
  return rows;
}

function visualLineStarts(text, width, advance) {
  const starts = [];
  let documentStart = 0;
  for (const line of text.split('\n')) {
    let rowStart = 0;
    starts.push(documentStart);
    for (const word of line.matchAll(/[^ ]+/g)) {
      assert(word[0].length * advance <= width, 'The fixture expects every word to fit within an editor row.');
      if ((word.index + word[0].length - rowStart) * advance > width) {
        rowStart = word.index;
        starts.push(documentStart + rowStart);
      }
    }
    documentStart += line.length + 1;
  }
  return starts;
}

export function verifyInsertion(sample, before, current, viewport, scale) {
  assert.equal(sample.firstCaret.offset, 0, 'The initial UIA caret did not identify the document start.');
  const {offset} = sample.caret;
  const {value, commit} = sample.selected;
  assert(Number.isInteger(offset) && offset >= 0 && commit && value.slice(offset, offset + commit.length) === commit,
    'The committed text did not identify the UIA insertion offset.');
  const text = value.slice(0, offset) + value.slice(offset + commit.length);
  assert.match(text, /^[ -~\n]+$/, 'The fixture requires printable monospaced ASCII and explicit newlines.');
  const singleLine = sample.name === 'single' || sample.name === 'search';
  const scrolled = sample.name === 'scrolled';
  const advance = courierNewAdvance * scale;
  const starts = singleLine ? [0] : visualLineStarts(text, viewport[2] - viewport[0], advance);
  const row = starts.findLastIndex(start => start <= offset);
  const lineStart = starts[row];
  const column = offset - lineStart;
  const documentRow = text.slice(0, offset).split('\n').length - 1;
  if (singleLine) assert(!text.includes('\n'), 'The single-line capture contains an explicit newline.');
  if (sample.name === 'newline') assert(documentRow > 0 && documentRow === row, 'Expected a later explicit row.');
  if (sample.name === 'wrapped') assert(row > 0 && !text.includes('\n'), 'Expected a later soft-wrapped row.');
  const first = before.bounds;
  const caret = current.bounds;
  const height = first[3] - first[1];
  const originY = singleLine ? Math.round((viewport[1] + viewport[3] - height) / 2) : viewport[1];
  assert(Math.abs(first[0] - viewport[0]) <= 2, 'The document start did not align with the UIA text origin.');
  assert(Math.abs(first[1] - originY) <= 2, 'The document start did not align with the UIA viewport row.');
  const initialRows = rowTops(before.textFrame, sample.client, viewport, scale, scrolled);
  const currentRows = rowTops(current.textFrame, sample.client, viewport, scale, scrolled);
  const scroll = viewport[1] - sample.editor[1];
  let inkTop;
  if (scrolled) {
    assert(scroll > viewport[3] - viewport[1], 'UIA did not report scrolling past the first visible page.');
    assert(initialRows.length >= 2 && currentRows.length >= 2, 'Could not resolve the scrolled TextArea ink rows.');
    assert.equal(row, starts.length - 1, 'The UIA insertion must be on the last visual row of the scrolled fixture.');
    const step = (initialRows.at(-1) - initialRows[0]) / (initialRows.length - 1);
    inkTop = currentRows.at(-1);
    assert.equal(Math.round((inkTop - initialRows[0] + scroll) / step), row,
      'The last visible ink row did not match the UIA insertion row.');
  } else {
    assert.equal(scroll, 0, 'An unscrolled fixture reported a translated Edit.');
    assert.equal(initialRows.length, starts.length, `The independent line breaks did not match the initial ${sample.name} rows.`);
    assert.deepEqual(currentRows, initialRows, 'The unscrolled text rows moved when placing the caret.');
    inkTop = currentRows[row];
  }
  const expectedTop = originY + inkTop - initialRows[0];
  const expectedBottom = expectedTop + height;
  assert(Math.abs(caret[1] - expectedTop) <= 2 && Math.abs(caret[3] - expectedBottom) <= 2,
    `The painted caret did not align with the actual ${sample.name} ink row.`);
  const expectedCaretX = Math.round(viewport[0] + column * advance);
  assert(Math.abs(caret[0] - expectedCaretX) <= 2, 'The painted caret did not align with the UIA insertion column.');
  return {scroll, documentRow, row, lineStart, column, inkTop, expectedCaretX, expectedCaretY: [expectedTop, expectedBottom]};
}

export function measureWindowsImeEditors(probe, read) {
  assert(!probe.failure && probe.focusRestored && probe.testLayoutRestored && probe.foregroundRestored &&
    probe.originalLayoutUnchanged && probe.clipboardUnchanged, 'Expected a completed and cleaned-up desktop probe.');
  assert.deepEqual(probe.cases.map(sample => sample.name), ['single', 'newline', 'wrapped', 'scrolled'],
    'Expected the four distinct IME case IDs in fixture order.');
  const [single, newline, wrapped] = probe.cases;
  const client = single.client;
  assert.deepEqual(newline.editor, wrapped.editor, 'The unscrolled Notes samples did not agree on the viewport.');
  const notesViewport = intersection(newline.editor, client);
  const cases = probe.cases.map(sample => {
    assert.deepEqual(sample.client, client, 'Window moved between editor cases.');
    assert.deepEqual(sample.firstClient, client, 'Window moved before caret placement.');
    const viewport = sample.name === 'single' ? intersection(sample.editor, client) : notesViewport;
    const baseline = read(sample, 'baseline', client);
    const firstFrame = read(sample, 'first', client);
    const current = paintedCaret(read, sample, 'baseline', client, baseline);
    const before = paintedCaret(read, sample, 'first', client, firstFrame);
    const caret = current.bounds;
    const first = before.bounds;
    assertCaretVisible(first, viewport, sample.name);
    assertCaretVisible(caret, intersection(viewport, sample.editor), sample.name);
    const insertionEvidence = verifyInsertion(sample, before, current, viewport, probe.slintScale);
    assert.deepEqual(sample.postCancelClient, client, 'Window moved during cancel.');
    assert.equal(findPanel(baseline, read(sample, 'post-cancel', client)), null,
      'The candidate surface remained after Escape.');
    const candidate = (state, rect) => {
      assert.deepEqual(rect, client, 'Window moved mid-composition.');
      const panel = findPanel(baseline, read(sample, state, client));
      assert(panel, `No opaque dark Pinyin candidate surface in ${sample.name} ${state}.`);
      const bounds = panel.map((point, i) => point + client[i % 2]);
      const fromCaretBottom = [bounds[0] - caret[0], bounds[1] - caret[3]];
      assert(Math.abs(fromCaretBottom[0]) <= 3 && fromCaretBottom[1] >= 0 && fromCaretBottom[1] <= 4,
        `Candidate surface detached from the painted caret in ${sample.name} ${state}: ${fromCaretBottom}.`);
      return {bounds, fromCaretBottom};
    };
    return {
      name: sample.name, editor: sample.editor, viewport, first, caret, uiaCaret: sample.caret, insertionEvidence,
      selection: candidate('selection-preedit', sample.selectionClient),
      cancellation: candidate('cancel-preedit', sample.cancelClient),
      uiaCandidate: sample.uiaCandidate ?? null, immAnchor: sample.immAnchor ?? null,
    };
  });
  return {client, slintScale: probe.slintScale, winitScale: probe.winitScale, windowDpi: probe.windowDpi, cases};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  assert(process.argv.length === 3 || process.argv.length === 4,
    'Usage: node reference/measure-windows-ime-editors.mjs <probe.json> [reference-dependencies]');
  const {dir, name, base} = parse(resolve(process.argv[2]));
  const load = createRequire(resolve(process.argv[3] ?? fileURLToPath(new URL('.', import.meta.url)), 'package.json'));
  const {PNG} = load('pngjs');
  const probe = JSON.parse(readFileSync(join(dir, base), 'utf8'));
  const result = measureWindowsImeEditors(probe, (sample, state, bounds) => {
    const png = PNG.sync.read(readFileSync(join(dir, `${name}-${sample.name}-${state}.png`)));
    assert.deepEqual([png.width, png.height], [bounds[2] - bounds[0], bounds[3] - bounds[1]]);
    return png;
  });
  console.log(JSON.stringify(result, null, 2));
}
