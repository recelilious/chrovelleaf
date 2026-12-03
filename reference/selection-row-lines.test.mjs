import assert from 'node:assert/strict';
import {test} from 'node:test';
import {measureRowText, verifyRowText} from './selection-row-lines.mjs';

const profile = {scale: 1, coarse: false, column: 144, kind: 'checkbox-group', dir: 'ltr'};

function row(omit = () => false, scale = 1, dir = 'ltr', shift = 0) {
  const width = 160 * scale;
  const height = 265 * scale;
  const data = Buffer.alloc(width * height * 4, 255);
  const paint = (left, top, w, h) => {
    const x0 = dir === 'rtl' ? width - (left + w) * scale : left * scale;
    for (let y = top * scale; y < (top + h) * scale; y++) {
      for (let x = x0; x < x0 + w * scale; x++) {
        data.fill(60, (y * width + x) * 4, (y * width + x) * 4 + 3);
      }
    }
  };
  const line = (part, index, at, x) => {
    if (omit(part, index)) return;
    for (const offset of [0, 12, 21, 30, 44]) paint(x + offset, at + shift, 4, 6);
  };
  const parts = {
    caption: [[13, 8], [31, 8]],
    label: [[62, 34], [79, 34], [97, 34]],
    'item-help': [[115, 34], [132, 34]],
    second: [[161, 34], [181, 34]],
    'group-help': [[210, 8], [229, 8], [245, 8]],
  };
  for (const [part, ranges] of Object.entries(parts)) {
    ranges.forEach(([y, x], index) => line(part, index, y, x));
  }
  paint(144, 14, 7, 6); // Separate required glyph at the caption's trailing edge.
  paint(8, 60, 16, 14); // Checkbox indicator adjacent to the first option label.
  return {data, width, height};
}

test('accepts complete rows, including a small raster offset at scale 2 in RTL', () => {
  for (const [scale, dir, shift] of [[1, 'ltr', 0], [2, 'rtl', 2]]) {
    const image = row(undefined, scale, dir, shift);
    verifyRowText(measureRowText(image, {...profile, scale, dir}), scale, 'fixture');
  }
});

test('rejects one erased caption line with the required glyph still present', () => {
  const image = row((part, index) => part === 'caption' && index === 0);
  assert.throws(() => verifyRowText(measureRowText(image, profile), 1, 'fixture'), /missing native caption line 1/);
});

test('rejects removal of option help or group help', () => {
  for (const removed of ['item-help', 'group-help']) {
    const image = row(part => part === removed);
    assert.throws(() => verifyRowText(measureRowText(image, profile), 1, 'fixture'),
      new RegExp(`missing native ${removed} line 1`));
  }
});

test('rejects an erased middle option-label line with the indicator intact', () => {
  const image = row((part, index) => part === 'label' && index === 1);
  assert.throws(() => verifyRowText(measureRowText(image, profile), 1, 'fixture'), /missing native label line 2/);
});
