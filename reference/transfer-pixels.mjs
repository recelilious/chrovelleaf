import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const cases = {
  'preview-empty': [16, 16, 204, 45], 'preview-single': [16, 72, 204, 48],
  'preview-multiple': [16, 128, 208, 65], 'preview-wrap': [16, 204, 204, 80],
  'preview-truncate': [16, 294, 204, 48],
  'zone-idle': [252, 16, 176, 112], 'zone-accepted': [444, 16, 176, 112],
  'zone-focus': [252, 144, 176, 112], 'zone-rejected': [444, 144, 176, 112],
  'zone-replacement': [252, 272, 368, 112], 'trigger-child': [252, 400, 176, 24],
};
const palettes = {
  light: {preview: '#ffffff', stack: '#3b63fb', active: '#e5f0fe', accent: '#3b63fb', base: '#f8f8f8', dashed: '#dadada'},
  dark: {preview: '#111111', stack: '#5681ff', active: '#0f1c52', accent: '#4069fd', base: '#1b1b1b', dashed: '#393939'},
};

export async function compareVisuals(PNG, browser, path, theme, output) {
  const reference = PNG.sync.read(browser);
  const raw = await readFile(path);
  const start = raw.indexOf(10) + 1;
  const [width, height] = raw.subarray(0, start - 1).toString().split(' ').map(Number);
  const native = new PNG({width, height});
  native.data = raw.subarray(start);
  assert.equal(native.data.length, width * height * 4);
  assert.equal(width * reference.height, height * reference.width, 'matched native viewport aspect ratio');
  const scale = width / reference.width;
  const pixel = (img, x, y) => {
    const factor = img === native ? scale : 1;
    const offset = (Math.floor(y * factor) * img.width + Math.floor(x * factor)) * 4;
    return img.data.subarray(offset, offset + 3);
  };
  const hex = (img, x, y) => '#' + pixel(img, x, y).toString('hex');
  const palette = palettes[theme];
  for (const image of [reference, native]) {
    assert.equal(hex(image, 28, 25), palette.preview, 'empty card surface');
    assert.equal(hex(image, 215, 152), palette.stack, 'stacked front card edge');
    assert.equal(hex(image, 221, 152), palette.stack, 'stacked rear card edge');
    assert.equal(hex(image, 462, 65), palette.active, 'accepted target surface');
    assert.equal(hex(image, 271, 75), palette.base, 'idle target is transparent');
    assert.equal(hex(image, 462, 200), palette.base, 'rejected target is transparent');
    assert.equal(hex(image, 378, 311), palette.accent, 'replacement banner');
    assert.equal(hex(image, 264, 411), '#496570', 'file trigger child surface');
    let edge = 0;
    for (let x = 262; x < 418; x++) {
      edge += Number(hex(image, x, 16) === palette.dashed);
      assert.equal(hex(image, x, 72), palette.base, 'idle center clear of border ink');
    }
    assert(edge > 40 && edge < 140, 'idle dashed stroke follows the upper edge');
  }
  await writeFile(join(output, theme + '-native.png'), PNG.sync.write(native));
  const scores = {};
  for (const [name, [left, top, span, rows]] of Object.entries(cases)) {
    let different = 0;
    let total = 0;
    for (let y = top; y < top + rows; y++) {
      for (let x = left; x < left + span; x++) {
        const a = pixel(reference, x, y);
        const b = pixel(native, x, y);
        const error = a.reduce((sum, channel, index) => sum + Math.abs(channel - b[index]), 0);
        different += Number(error !== 0);
        total += error;
      }
    }
    const count = span * rows;
    const round = n => Number(n.toFixed(2));
    scores[name] = {pixels: count, changedPercent: round(different * 100 / count),
      meanChannelError: round(total / (count * 3))};
    // Observe visual fidelity without requiring identical font and border rasterizers.
    assert(total / (count * 3) < 28, name + ': excessive mean channel error');
  }
  return {nativeScale: scale, scores};
}
