import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

export async function pixels(directory, name, row, focusColor = 0x4b75ff) {
  const png = PNG.sync.read(await readFile(join(directory, `${name}.png`)));
  assert.deepEqual([png.width, png.height], [Math.round(400 * row.scale), Math.round(230 * row.scale)], name);
  const [titleX, titleY, titleWidth, titleHeight] = row.title;
  const boxes = {accessory: [Infinity, Infinity, -1, -1], body: [Infinity, Infinity, -1, -1]};
  let focus = 0;
  let disabledInk = 0;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      const rgb = (png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2];
      const box = rgb === 0xa62080 ? boxes.accessory : rgb === 0x166e43 ? boxes.body : null;
      if (box) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
      if (x / row.scale >= titleX - 4 && x / row.scale < titleX + titleWidth + 4 &&
          y / row.scale >= titleY - 4 && y / row.scale < titleY + titleHeight + 4) {
        if (rgb === focusColor) focus++;
        if (rgb === 0xc6c6c6) disabledInk++;
      }
    }
  }
  const logical = ([left, top, right, bottom]) => right < 0 ? null :
    [left, top, right - left + 1, bottom - top + 1].map(value => value / row.scale);
  return {accessory: logical(boxes.accessory), body: logical(boxes.body), focus, disabledInk, canvas: png.data.readUIntBE(0, 3)};
}

export function near(actual, expected, tolerance, label) {
  assert.ok(actual, `${label}: missing geometry`);
  assert.equal(actual.length, expected.length, label);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, `${label}: ${actual} vs ${expected}`);
  }
}
