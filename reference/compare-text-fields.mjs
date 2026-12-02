import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {PNG} from 'pngjs';

const verify = process.argv[2] === '--verify';
const directory = resolve(process.argv[verify ? 3 : 2] ?? 'reference/artifacts/text-fields');
const referenceDirectory = resolve(process.argv[verify ? 4 : 3] ?? directory);
const browser = JSON.parse(readFileSync(join(referenceDirectory, 'browser.json')));
const states = ['idle', 'hover', 'focus', 'invalid', 'selection', 'readonly', 'invalid-top', 'disabled-side'];
const palette = {
  light: {surface: '#ffffff', outline: '#4b75ff'},
  dark: {surface: '#111111', outline: '#4069fd'}
};

function rgbAt(image, x, y) {
  const offset = 4 * (image.width * y + x);
  return '#' + image.data.subarray(offset, offset + 3).toString('hex');
}

function boxesAt(image, x, surface) {
  const boxes = [];
  const scale = image.width / browser.logicalViewport[0];
  assert.equal(image.height / browser.logicalViewport[1], scale);
  const column = Math.round(x * scale);
  const borderWidth = 2 * scale;
  let start = -1;
  for (let row = 0; row <= image.height; row++) {
    if (row < image.height && rgbAt(image, column, row) === surface) {
      if (start < 0) start = row;
    } else {
      if (start >= 0 && row - start >= 16 * scale) {
        const top = start - borderWidth;
        boxes.push({
          top: top / scale,
          height: (row - start + 2 * borderWidth) / scale,
          border: rgbAt(image, column, start - 1),
          outline: rgbAt(image, column, top - 3 * scale)
        });
      }
      start = -1;
    }
  }
  return boxes;
}

const result = {scale: browser.scale, viewport: browser.logicalViewport, themes: {}};
for (const [theme, {surface, outline}] of Object.entries(palette)) {
  const measured = {};
  for (const state of states) {
    const read = (kind, path) => PNG.sync.read(readFileSync(join(path, kind + '-' + theme + '-' + state + '.png')));
    const reference = read('browser', referenceDirectory);
    const native = read('native', directory);
    if (verify) {
      assert.equal(native.width, reference.width);
      assert.equal(native.height, reference.height);
    }
    const column = (image, x) => boxesAt(image, x, surface);
    const a = [...column(reference, 290), ...column(reference, 720)];
    const b = [...column(native, 290), ...column(native, 720)];
    const names = ['title', 'notes', 'search', 'S', 'M', 'L', 'XL'];
    assert.equal(a.length, names.length, theme + ' ' + state + ' browser field count');
    assert.equal(b.length, names.length, theme + ' ' + state + ' native field count');
    assert.deepEqual(b.map(item => item.border), a.map(item => item.border), theme + " " + state + " field border pixels");
    assert.deepEqual(b.slice(3).map(item => item.height), a.slice(3).map(item => item.height),
      theme + " " + state + " sized field heights");
    measured[state] = Object.fromEntries(names.map((name, i) => [name, {
      browser: [a[i].top, a[i].height, a[i].border],
      native: [b[i].top, b[i].height, b[i].border]
    }]));
    if (['focus', 'invalid', 'selection'].includes(state)) {
      measured[state].titleOutline = {browser: a[0].outline === outline, native: b[0].outline === outline};
    }
    if (state === 'focus' || state === 'invalid') {
      assert.equal(a[0].outline, outline);
      assert.equal(b[0].outline, outline);
    }
  }
  result.themes[theme] = measured;
}
writeFileSync(join(directory, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
if (verify) {
  const expected = JSON.parse(readFileSync(new URL('../research/text-fields-comparison.json', import.meta.url)));
  assert.deepEqual(result, expected);
}
console.log('Compared browser and native field paint in light and dark.');
