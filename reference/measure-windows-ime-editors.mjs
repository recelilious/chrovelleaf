import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, parse, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

assert(process.argv.length === 3 || process.argv.length === 4,
  'Usage: node reference/measure-windows-ime-editors.mjs <probe.json> [reference-dependencies]');
const {dir, name, base} = parse(resolve(process.argv[2]));
const load = createRequire(resolve(process.argv[3] ?? fileURLToPath(new URL('.', import.meta.url)), 'package.json'));
const {PNG} = load('pngjs');
const probe = JSON.parse(readFileSync(join(dir, base), 'utf8'));
assert(!probe.failure && probe.focusRestored && probe.testLayoutRestored && probe.foregroundRestored &&
  probe.originalLayoutUnchanged && probe.clipboardUnchanged, 'Expected a completed and cleaned-up desktop probe.');
assert.equal(probe.cases.length, 4);

function read(sample, state, bounds) {
  const png = PNG.sync.read(readFileSync(join(dir, `${name}-${sample.name}-${state}.png`)));
  assert.deepEqual([png.width, png.height], [bounds[2] - bounds[0], bounds[3] - bounds[1]]);
  return png;
}

function findPanel(before, active) {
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

function paintedCaret(sample, prefix, rect, baseline) {
  const frames = [baseline, ...[1, 2].map(frame => read(sample, prefix + '-blink-' + frame, rect))];
  const bounds = blink(frames[0], frames[1]) ?? blink(frames[0], frames[2]) ?? blink(frames[1], frames[2]);
  assert(bounds, `No isolated painted caret blink in ${sample.name} ${prefix}.`);
  return bounds.map((point, i) => point + rect[i % 2]);
}

const cases = probe.cases.map(sample => {
  const baseline = read(sample, 'baseline', sample.client);
  const caret = paintedCaret(sample, 'baseline', sample.client, baseline);
  const first = paintedCaret(sample, 'first', sample.firstClient, read(sample, 'first', sample.firstClient));
  if (['newline', 'wrapped'].includes(sample.name)) assert(caret[1] > first[1], 'Expected a later visible row.');
  if (sample.name === 'scrolled') {
    assert(caret[1] >= first[1] && caret[3] - first[1] <= 102 * probe.slintScale,
      'The last-line caret did not scroll into the field viewport.');
  }
  assert.deepEqual(sample.postCancelClient, sample.client, 'Window moved during cancel.');
  assert.equal(findPanel(baseline, read(sample, 'post-cancel', sample.postCancelClient)), null,
    'The candidate surface remained after Escape.');
  const candidate = (state, rect) => {
    assert.deepEqual(rect, sample.client, 'Window moved mid-composition.');
    const panel = findPanel(baseline, read(sample, state, rect));
    assert(panel, `No opaque dark Pinyin candidate surface in ${sample.name} ${state}.`);
    const bounds = panel.map((point, i) => point + rect[i % 2]);
    const fromCaretBottom = [bounds[0] - caret[0], bounds[1] - caret[3]];
    assert(Math.abs(fromCaretBottom[0]) <= 3 && fromCaretBottom[1] >= 0 && fromCaretBottom[1] <= 4,
      `Candidate surface detached from the painted caret in ${sample.name} ${state}: ${fromCaretBottom}.`);
    return {bounds, fromCaretBottom};
  };
  return {
    name: sample.name, editor: sample.editor, first, caret, uiaCaret: sample.caret,
    selection: candidate('selection-preedit', sample.selectionClient),
    cancellation: candidate('cancel-preedit', sample.cancelClient),
    uiaCandidate: sample.uiaCandidate ?? null, immAnchor: sample.immAnchor ?? null,
  };
});
console.log(JSON.stringify({
  client: probe.cases[0].client, slintScale: probe.slintScale, winitScale: probe.winitScale,
  windowDpi: probe.windowDpi, cases,
}, null, 2));
