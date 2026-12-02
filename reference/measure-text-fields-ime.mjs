import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, parse, resolve} from 'node:path';
import {PNG} from 'pngjs';

assert(process.argv.length === 3, 'Usage: node reference/measure-text-fields-ime.mjs <desktop-probe.json>');
const input = resolve(process.argv[2]);
const {dir, name} = parse(input);
const {capture, insertion, focusRestored, commitEvents} = JSON.parse(readFileSync(input, 'utf8'));
assert(focusRestored && commitEvents === 1, 'Expected a completed and cleaned-up desktop probe');

function read(state) {
  const png = PNG.sync.read(readFileSync(join(dir, name + '-' + state + '.png')));
  assert.deepEqual([png.width, png.height], [capture[2] - capture[0], capture[3] - capture[1]]);
  return png;
}

const baseline = read('baseline');
const left = insertion[0] - capture[0];
const center = insertion[1] - capture[1];
const offsetAt = (png, x, y) => (y * png.width + x) * 4;
const screen = bounds => bounds.map((coordinate, index) => coordinate + capture[index % 2]);

function measurePanel(state) {
  const png = read(state);
  let bounds;
  // In this Windows profile the opaque candidate panel is dark and its shadow is lighter.
  for (let y = center + 8; y < Math.min(png.height, center + 90); y++) {
    let first = png.width;
    let last = 0;
    let count = 0;
    for (let x = left; x < png.width; x++) {
      const i = offsetAt(png, x, y);
      const dark = Math.max(png.data[i], png.data[i + 1], png.data[i + 2]) <= 100;
      const changed = [0, 1, 2].some(channel => baseline.data[i + channel] - png.data[i + channel] > 20);
      if (!dark || !changed) continue;
      first = Math.min(first, x);
      last = Math.max(last, x + 1);
      count++;
    }
    if (count < 100) continue;
    bounds = bounds
      ? [Math.min(bounds[0], first), bounds[1], Math.max(bounds[2], last), y + 1]
      : [first, y, last, y + 1];
  }
  assert(bounds, 'No dark candidate panel found in ' + state);
  return {bounds: screen(bounds), deltaFromInsertion: [bounds[0] - left, bounds[1] - center]};
}

const caret = [];
for (let y = center - 10; y < center + 10; y++) {
  const i = offsetAt(baseline, left, y);
  if (Math.max(baseline.data[i], baseline.data[i + 1], baseline.data[i + 2]) < 80) caret.push(y);
}

console.log(JSON.stringify({
  caret: caret.length ? screen([left, caret[0], left + 1, caret.at(-1) + 1]) : null,
  selection: measurePanel('selection-preedit'),
  cancel: measurePanel('cancel-preedit')
}, null, 2));
