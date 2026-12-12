import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pins = JSON.parse(readFileSync(join(root, 'research/upstreams.json'), 'utf8'));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert(args.length <= 1, 'Usage: node tools/generate-colors-tokens.mjs [--check] [upstreams-directory]');
const archives = resolve(args[0] ?? join(root, '.project-local'));

function reader(folder) {
  const pin = pins[folder];
  const name = new URL(pin.tarball).pathname.split('/').at(-1);
  const archive = readFileSync(join(archives, folder, name));
  assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), pin.integrity);
  return file => execFileSync('tar', ['-xzOf', '-', 'package/' + file], {
    input: archive, encoding: 'utf8', windowsHide: true,
  });
}

const s2 = reader('s2');
const token = reader('tokens');
const artworkPath = 'ui/internal/color-parts.slint';
const {modules} = JSON.parse(readFileSync(join(root, 'research/component-artwork.json'), 'utf8'));
const handlePath = 'src/ColorHandle.tsx';
const handle = s2(handlePath);
const gitBlob = createHash('sha1').update('blob ' + Buffer.byteLength(handle) + '\0').update(handle).digest('hex');
assert.deepEqual(modules[artworkPath], [{
  origin: 'react-spectrum-s2',
  source: 'packages/@react-spectrum/s2/' + handlePath,
  blob: gitBlob,
}]);
const loupe = /\bd="(M25 1a24 24[^"]+)"/.exec(handle)?.[1];
assert(loupe && readFileSync(join(root, artworkPath), 'utf8').includes('commands: "' + loupe + '"'),
  'The native outer loupe path differs from the pinned S2 source.');
const palette = JSON.parse(token('src/color-palette.json'));
const aliases = JSON.parse(token('src/color-aliases.json'));
const radius = JSON.parse(token('src/layout.json'));
const rows = [];
function add(name, type, value, source) {
  assert(value, source);
  rows.push('    // ' + source, '    out property <' + type + '> ' + name + ': ' + value + ';');
}
function sourceValue(file, expression) {
  const source = s2(file);
  const match = expression.exec(source);
  assert(match, file + ' ' + expression);
  return match[1];
}

for (const [name, color] of [
  ['track-outline', 'gray-1000'], ['selected', 'gray-900'], ['selected-contrast', 'gray-25'],
  ['slash', 'red-900'], ['disabled', aliases['disabled-background-color'].value.slice(1, -1)],
  ['disabled-text', aliases['disabled-content-color'].value.slice(1, -1)],
  ['focus', aliases['focus-indicator-color'].value.slice(1, -1)],
  ['label', aliases['neutral-subdued-content-color-default'].value.slice(1, -1)],
]) {
  for (const theme of ['light', 'dark']) {
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(palette[color].sets[theme].value);
    assert(rgb, color);
    add(name + '-' + theme, 'color',
      '#' + rgb.slice(1).map(value => Number(value).toString(16).padStart(2, '0')).join(''),
      'Spectrum Tokens src/color-palette.json#' + color + '[' + theme + ']');
  }
}
for (const [name, key] of [['track-radius', 'corner-radius-medium-default'], ['swatch-radius', 'corner-radius-small-default']]) {
  const target = radius[key].value.slice(1, -1);
  add(name, 'length', radius[target].value, 'Spectrum Tokens src/layout.json#' + key + ' → ' + target);
}

for (const [name, file, expression] of [
  ['area-size', 'src/ColorArea.tsx', /size: (192)/],
  ['area-minimum', 'src/ColorArea.tsx', /minSize: (64)/],
  ['slider-length', 'src/ColorSlider.tsx', /horizontal: (192)/],
  ['slider-track', 'src/ColorSlider.tsx', /vertical: (24)/],
  ['slider-gap', 'src/ColorSlider.tsx', /rowGap: (4)/],
  ['wheel-size', 'src/ColorWheel.tsx', /size = (192)/],
  ['wheel-minimum', 'src/ColorWheel.tsx', /Math.max\(size, (175)\)/],
  ['wheel-track', 'src/ColorWheel.tsx', /let thickness = (24)/],
  ['thumb', 'src/ColorHandle.tsx', /HANDLE_SIZE = (16)/],
  ['thumb-focused', 'src/ColorHandle.tsx', /isFocusVisible: (32)/],
  ['thumb-border', 'src/ColorHandle.tsx', /borderWidth: (2)/],
  ['checker-period', 'src/ColorHandle.tsx', /50% \/ (16)px/],
  ['swatch-xs', 'src/ColorSwatch.tsx', /XS: (16)/],
  ['swatch-s', 'src/ColorSwatch.tsx', /S: (24)/],
  ['swatch-m', 'src/ColorSwatch.tsx', /M: (32)/],
  ['swatch-l', 'src/ColorSwatch.tsx', /L: (40)/],
  ['picker-compact', 'src/ColorSwatchPicker.tsx', /compact: space\((2)\)/],
  ['picker-regular', 'src/ColorSwatchPicker.tsx', /regular: (4)/],
  ['picker-spacious', 'src/ColorSwatchPicker.tsx', /spacious: space\((6)\)/],
  ['loupe-width', 'src/ColorHandle.tsx', /LOUPE_WIDTH = (48)/],
  ['loupe-height', 'src/ColorHandle.tsx', /LOUPE_HEIGHT = (64)/],
  ['loupe-offset', 'src/ColorHandle.tsx', /LOUPE_OFFSET = (12)/],
]) {
  add(name, 'length', sourceValue(file, expression) + 'px', 'S2 ' + file);
}

for (const [name, file, expression] of [
  ['thumb-duration', 'style/spectrum-theme.ts', /transitionDuration: (150),\s*transitionTimingFunction: 'default'/],
  ['loupe-duration', 'src/ColorHandle.tsx', /animationDuration: (125)/],
]) {
  add(name, 'duration', sourceValue(file, expression) + 'ms', 'S2 ' + file);
}

const generated = [
  '// Generated by tools/generate-colors-tokens.mjs from research/upstreams.json.',
  '// Derived from Adobe Spectrum design data and React Spectrum 2.',
  '// Copyright 2024 Adobe. All rights reserved.',
  '// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream attribution.',
  '',
  'export global ColorTokens {', ...rows, '}', '',
].join('\n');
const destination = join(root, 'ui/generated/colors-tokens.slint');
if (check) assert.equal(readFileSync(destination, 'utf8').replaceAll('\r\n', '\n'), generated);
else writeFileSync(destination, generated);

const search = [
  '// Generated by tools/generate-colors-tokens.mjs.',
  '// Slint forbids recursive functions. Each function splits a strided range.',
  '// The final level covers the entire signed model-index domain.',
  'import { ColorSwatchItem } from "../internal/color-model.slint";',
  'import { ColorName } from "../internal/color-name.slint";',
  '',
  'export global ColorSwatchSearch {',
  '    pure function at(items: [ColorSwatchItem], start: int, key: string, include-disabled: bool, prefix: string, locale: string) -> int {',
  '        if start < 0 || start >= items.length { return -1; }',
  '        let entry = items[start];',
  '        if !(include-disabled || !entry.disabled) || entry.key == "" || (key != "" && entry.key != key) { return -1; }',
  '        return prefix == "" || ColorName.fold-search(ColorName.search(entry.value, locale), locale).starts-with(prefix) ? start : -1;',
  '    }',
];
for (let depth = 1; depth <= 31; depth++) {
  const name = 'search-' + depth;
  const previous = depth === 1 ? 'at' : 'search-' + (depth - 1);
  search.push(
    '    pure function ' + name +
      '(items: [ColorSwatchItem], start: int, length: int, stride: int, key: string, include-disabled: bool, prefix: string, locale: string) -> int {',
    '        if length < 1 { return -1; }',
    '        if length == 1 { return root.at(items, start, key, include-disabled, prefix, locale); }',
    '        let half: int = length / 2;',
    '        let first = root.' + previous + (depth === 1 ? '(items, start, key, include-disabled, prefix, locale);' : '(items, start, half, stride, key, include-disabled, prefix, locale);'),
    '        return first >= 0 ? first : root.' + previous + (depth === 1 ? '(items, start + stride, key, include-disabled, prefix, locale);' : '(items, start + half * stride, length - half, stride, key, include-disabled, prefix, locale);'),
    '    }',
  );
}
search.push(
  '    public pure function first(items: [ColorSwatchItem], start: int, length: int, stride: int, key: string, include-disabled: bool) -> int {',
  '        return root.search-31(items, start, length, stride, key, include-disabled, "", "");',
  '    }',
  '    public pure function prefix(items: [ColorSwatchItem], start: int, length: int, prefix: string, locale: string) -> int {',
  '        return root.search-31(items, start, length, 1, "", false, prefix, locale);',
  '    }',
  '}', '',
);
const searchFile = join(root, 'ui/generated/colors-swatch-search.slint');
if (check) assert.equal(readFileSync(searchFile, 'utf8').replaceAll('\r\n', '\n'), search.join('\n'));
else writeFileSync(searchFile, search.join('\n'));
