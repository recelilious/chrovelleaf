import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pins = JSON.parse(readFileSync(join(root, 'research/upstreams.json')));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert(args.length <= 1 && !args[0]?.startsWith('-'),
  'Usage: node tools/generate-transfer-tokens.mjs [--check] [upstreams-directory]');
const upstreams = resolve(args[0] ?? join(root, '.project-local'));

function archive(key) {
  const pin = pins[key];
  const bytes = readFileSync(join(upstreams, key, new URL(pin.tarball).pathname.split('/').at(-1)));
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), pin.integrity);
  return file => execFileSync('tar', ['-xzOf', '-', 'package/' + file],
    {input: bytes, encoding: 'utf8', windowsHide: true});
}

const s2 = archive('s2');
const readTokens = archive('tokens');
const palette = JSON.parse(readTokens('src/color-palette.json'));
const previewSource = s2('src/DragPreview.tsx');
const zoneSource = s2('src/DropZone.tsx');
const previewCss = s2('dist/private/DragPreview.css');
const zoneCss = s2('dist/private/DropZone.css');
const page = s2('page.css');
const properties = [];

function add(name, type, value, source) {
  properties.push(`    // ${source}\n    out property <${type}> ${name}: ${value};`);
}

function sourceNumber(name, content, pattern, location) {
  const value = pattern.exec(content)?.[1];
  assert(value, location);
  add(name, 'length', value + 'px', location);
}

function colors(name, css, selector, source, tokens) {
  const [light, dark] = selector.exec(css)?.slice(1) ?? [];
  assert(light && dark, source);
  for (const [index, [theme, value]] of [['light', light], ['dark', dark]].entries()) {
    const token = tokens[index] ?? tokens[0];
    const rgb = palette[token].sets[theme].value.match(/\d+/g).map(Number);
    const hex = '#' + rgb.map(channel => channel.toString(16).padStart(2, '0')).join('');
    const expanded = value.length === 4 ? '#' + [...value.slice(1)].map(digit => digit.repeat(2)).join('') : value;
    assert.equal(expanded, hex, `${source}, ${theme}`);
    add(`${name}-${theme}`, 'color', hex, `${source} → src/color-palette.json#${token}[${theme}]`);
  }
}

const pair = String.raw`light-dark\((#[a-f0-9]+), (#[a-f0-9]+)\)`;
const colorRule = (className, property) =>
  new RegExp(`\\.${className} \\{\\s+${property}: ${pair}`);
colors('card', previewCss, colorRule('gX182', 'background-color'),
  'DragPreview.tsx#dragPreviewCard.backgroundColor', ['gray-25']);
colors('preview-border', previewCss, colorRule('iw182', 'border-color'),
  'DragPreview.tsx#dragPreviewCard.borderColor', ['blue-900']);
colors('preview-label', previewCss, colorRule('pt182', 'color'),
  'DragPreview.tsx#dragPreviewCard.color', ['gray-800']);
colors('preview-description', previewCss, colorRule('pv182', 'color'),
  'DragPreview.tsx#description.color', ['gray-700']);
colors('zone-border', zoneCss, colorRule('iq182', 'border-color'),
  'DropZone.tsx#dropzone.borderColor.default', ['gray-300']);
colors('zone-active-border', zoneCss, colorRule('ix182', 'border-color'),
  'DropZone.tsx#dropzone.borderColor.isDropTarget', ['blue-800']);
colors('zone-active-surface', zoneCss, colorRule('g_e182', 'background-color'),
  'DropZone.tsx#dropzone.backgroundColor.isDropTarget', ['blue-200']);
colors('zone-banner', zoneCss, colorRule('g2182', 'background-color'),
  'DropZone.tsx#banner.backgroundColor', ['blue-900', 'blue-800']);

for (const [name, pattern, property] of [
  ['preview-width', /width: (\d+),/, 'dragPreviewCard.width'],
  ['preview-height', /minHeight: \{\s*default: (\d+),/, 'dragPreviewCard.minHeight'],
  ['preview-height-large', /minHeight: \{\s*default: \d+,\s*scale: \{\s*large: (\d+)/, 'dragPreviewCard.minHeight.scale.large'],
  ['preview-padding', /paddingY: (\d+),/, 'dragPreviewCard.paddingY'],
  ['preview-offset', /top: (\d+),/, 'dragPreviewCardBack.top'],
  ['preview-border-width', /borderWidth: (\d+),/, 'dragPreviewCard.borderWidth'],
]) sourceNumber(name, previewSource, pattern, 'DragPreview.tsx#' + property);
const previewMinimums = [...previewCss.matchAll(/min-height: calc\(([\d.]+)rem \* var\(--s2-scale\)\);/g)];
assert.deepEqual(previewMinimums.map(([, rem]) => Number(rem) * 16), [40, 50],
  'DragPreview compiled minimums retain the density multiplier');
for (const [name, pattern, property] of [
  ['zone-border-width', /borderWidth: (\d+),/, 'dropzone.borderWidth'],
  ['zone-padding', /padding: (\d+),/, 'dropzone.padding'],
  ['banner-min-height', /minHeight: (\d+),/, 'banner.minHeight'],
  ['banner-width-s', /S: (\d+),/, 'banner.maxWidth.S'],
  ['banner-width-m', /maxWidth: \{\s*default: (\d+),/, 'banner.maxWidth.default'],
  ['banner-width-l', /L: (\d+)\s*\}/, 'banner.maxWidth.L'],
]) sourceNumber(name, zoneSource, pattern, 'DropZone.tsx#' + property);

for (const [name, rem] of [['badge-radius', 0.25], ['card-radius', 0.5], ['zone-radius', 0.625]]) {
  const css = name === 'zone-radius' ? zoneCss : previewCss;
  assert(css.includes(`border-start-start-radius: ${String(rem).slice(1)}rem`));
  add(name, 'length', rem * 16 + 'px', 'S2 compiled border-radius, 16px root em');
}

const scales = [...page.matchAll(/--s2-scale:\s*([\d.]+);\s*--s2-font-size-base:\s*(\d+);/g)];
assert.equal(scales.length, 2);
for (const [index, [, scale, base]] of scales.entries()) {
  const density = index === 0 ? 'fine' : 'coarse';
  add('scale-' + density, 'float', scale, 'S2 page.css#--s2-scale');
  const font = Math.round(Number(base));
  const small = Math.round(Number(base) / 1.125);
  const uiLineHeight = size => Math.round(size * (1.15 + (1 - (size - 10) / 22) * 0.15) / 2) * 2;
  add('font-' + density, 'length', font + 'px', 'S2 page.css#--s2-font-size-base');
  add('small-font-' + density, 'length', small + 'px', 'DragPreview.css#ui-sm exponent -1');
  add('line-' + density, 'length', uiLineHeight(font) + 'px', 'DragPreview.css#UI line height');
  add('small-line-' + density, 'length', uiLineHeight(small) + 'px', 'DragPreview.css#UI small line height');
}

const output = '// Generated by tools/generate-transfer-tokens.mjs. Do not edit.\n'
  + 'export global TransferTokens {\n' + properties.join('\n') + '\n}\n';
const destination = join(root, 'ui/generated/transfer.slint');
if (check) assert.equal(readFileSync(destination, 'utf8').replaceAll('\r\n', '\n'), output);
else writeFileSync(destination, output);
