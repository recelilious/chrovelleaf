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
assert(args.length <= 1 && !args[0]?.startsWith('-'),
  'Usage: node tools/generate-content-tokens.mjs [--check] [upstreams-directory]');
const archives = resolve(args[0] ?? join(root, '.project-local'));

function openArchive(pin) {
  const name = new URL(pin.tarball).pathname.split('/').at(-1);
  const folder = pin === pins.s2 ? 's2' : 'tokens';
  const input = readFileSync(join(archives, folder, name));
  assert.equal('sha512-' + createHash('sha512').update(input).digest('base64'), pin.integrity, name);
  return member => execFileSync('tar', ['-xzOf', '-', 'package/' + member], {
    input, encoding: 'utf8', windowsHide: true,
  }).replaceAll('\r\n', '\n');
}

const s2 = openArchive(pins.s2);
const tokens = openArchive(pins.tokens);
const readJson = file => JSON.parse(tokens(file));
const colorAliases = readJson('src/color-aliases.json');
const palette = readJson('src/color-palette.json');
const typography = readJson('src/typography.json');
const page = s2('page.css');
const styles = s2('src/style-utils.ts');
const valueCss = s2('dist/private/LabeledValue.css');
const fieldCss = s2('dist/private/Field.css');
const skeleton = s2('src/Skeleton.tsx');
assert.equal(colorAliases['neutral-subdued-content-color-default'].value, '{gray-700}');
assert(styles.includes("default: 'neutral-subdued'") && skeleton.includes("${color('gray-100')}"));
assert(valueCss.includes('1.15 + (1 - ((min(32, var(--s2-font-size-base, 14) * var(--fs)) - 10)) / 22) * .15'));
assert(valueCss.includes('column-gap: .75rem;'));

const scales = [...page.matchAll(/--s2-scale:\s*([\d.]+);/g)].map(match => Number(match[1]));
const bases = [...page.matchAll(/--s2-font-size-base:\s*(\d+);/g)].map(match => Number(match[1]));
assert.equal(scales.length, 2);
assert.equal(bases.length, 2);
const sizes = [
  ['s', 'S', -1], ['m', 'default', 0], ['l', 'L', 1], ['xl', 'XL', 2],
];

function sizeValues(pattern, label) {
  const block = pattern.exec(styles)?.[1];
  assert(block, label);
  return sizes.map(([, key]) => Number(new RegExp('\\b' + key + ': (\\d+)').exec(block)?.[1]));
}

const heights = sizeValues(/const controlSizeM = \{([\s\S]+?) as const;/, 'controlSizeM');
const widths = sizeValues(/'--defaultWidth': \{([\s\S]+?)containIntrinsicWidth:/, 'fieldInput width');

const rows = [];
function add(name, value, source, type = 'length') {
  rows.push({name, value, source, type});
}
for (const [i, scale] of ['desktop', 'mobile'].entries()) {
  const density = i === 0 ? 'fine' : 'coarse';
  assert.equal(typography['font-size-100'].sets[scale].value, bases[i] + 'px');
  add('base-font-' + density, bases[i] + 'px', 'Tokens src/typography.json#font-size-100[' + scale + '], S2 page.css');
  for (const [index, [name, , step]] of sizes.entries()) {
    const factor = 1.125 ** step;
    assert(valueCss.includes('pow(1.125, ' + step + ')'));
    const raw = bases[i] * factor;
    const font = Math.round(raw);
    const line = 2 * Math.round(font * (1.15 + (1 - (Math.min(32, raw) - 10) / 22) * 0.15) / 2);
    add('field-font-' + name + '-' + density, font + 'px', 'S2 LabeledValue.css font-size, page.css');
    add('field-line-' + name + '-' + density, line + 'px', 'S2 LabeledValue.css UI line-height, page.css');
    for (const [dimension, numbers, source] of [
      ['height', heights, 'S2 style-utils.ts#controlSizeM'],
      ['width', widths, 'S2 style-utils.ts#fieldInput'],
    ]) {
      assert(Number.isFinite(numbers[index]));
      assert(valueCss.includes('calc(' + numbers[index] / 16 + 'rem * var(--s2-scale))'));
      add('field-' + dimension + '-' + name + '-' + density, numbers[index] * scales[i] + 'px', source + ', page.css');
    }
  }
}
add('field-column-gap', '12px', 'S2 style-utils.ts#field, LabeledValue.css');
for (const [name, token] of [['label', 'gray-700'], ['skeleton', 'gray-100']]) {
  const values = ['light', 'dark'].map(theme => {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(palette[token].sets[theme].value);
    const color = '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
    const source = name === 'label'
      ? 'S2 Field.css, Tokens src/color-aliases.json#neutral-subdued-content-color-default'
      : 'S2 src/Skeleton.tsx';
    add(name + '-' + theme, color, source + ', Tokens src/color-palette.json#' + token + '[' + theme + ']', 'color');
    return color;
  });
  if (name === 'label') assert(fieldCss.includes('light-dark(' + values.join(', ') + ')'));
}

const output = [
  '// Generated by tools/generate-content-tokens.mjs from research/upstreams.json.',
  '// Derived from Adobe Spectrum design data and React Spectrum 2.',
  '// Copyright 2024 Adobe. All rights reserved.',
  '// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream licenses and attribution.',
  '',
  'export global SpectrumContentTokens {',
  ...rows.map(row => '    out property <' + row.type + '> ' + row.name + ': ' + row.value + ';'),
  '}',
  '',
].join('\n');

const mapping = [
  '# Content token mapping',
  '',
  'Run `node tools/generate-content-tokens.mjs [--check] [upstreams-directory]`.',
  'Archive integrity and source revisions are in [the lock](../research/upstreams.json).',
  'S2 CSS refers to the compiled CSS in `dist/private/`.',
  'Provider surfaces and text foreground reuse the [shared tokens](token-mapping.md).',
  '',
  '| SpectrumContentTokens member | Slint value | Source |',
  '| --- | --- | --- |',
  ...rows.map(row => '| `' + row.name + '` | `' + row.value + '` | ' + row.source + ' |'),
  '',
].join('\n');

for (const [path, value] of [['ui/generated/content-tokens.slint', output], ['docs/content-tokens.md', mapping]]) {
  const destination = join(root, path);
  if (check) assert.equal(readFileSync(destination, 'utf8').replaceAll('\r\n', '\n'), value, path);
  else writeFileSync(destination, value);
}
console.log(check ? 'Content tokens match the pinned archives.' : 'Generated content tokens.');
