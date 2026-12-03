import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const [upstreams, flag] = process.argv.slice(2);
assert(upstreams && (!flag || flag === '--check'),
  'Usage: node tools/generate-collections-tokens.mjs <upstreams-directory> [--check]');
const pins = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));

function readArchive(name) {
  const pin = pins[name];
  const path = join(resolve(upstreams), name, new URL(pin.tarball).pathname.split('/').at(-1));
  const archive = readFileSync(path);
  assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), pin.integrity);
  return path => execFileSync('tar', ['-xzOf', '-', 'package/' + path], {
    input: archive, encoding: 'utf8'
  }).replaceAll('\r\n', '\n');
}

const readS2 = readArchive('s2');
const readTokens = readArchive('tokens');
const source = readS2('src/ListView.tsx');
const css = readS2('dist/private/ListView.css');
const tokenFiles = ['color-aliases', 'color-palette', 'layout', 'layout-component', 'list-view', 'typography'];
const index = new Map(tokenFiles.flatMap(file => Object.entries(JSON.parse(readTokens('src/' + file + '.json')))
  .map(([name, token]) => [name, {file, token}])));

function tokenValue(name, mode) {
  const {file, token} = index.get(name);
  const {value} = token.sets ? token.sets[mode] : token;
  const trace = 'tokens src/' + file + '.json#' + name + (token.sets ? '[' + mode + ']' : '');
  const alias = /^\{([\w-]+)\}$/.exec(value);
  if (!alias) return {value, trace};
  const next = tokenValue(alias[1], mode);
  return {value: next.value, trace: trace + ' → ' + next.trace};
}

const rows = [];
function add(property, type, value, trace) {
  rows.push('    // ' + trace, '    out property <' + type + '> ' + property + ': ' + value + ';');
}

const colorTokens = {
  surface: 'gray-25', separator: 'gray-300', subdued: 'neutral-subdued-content-color-default',
  selected: 'neutral-content-color-default', disabled: 'disabled-content-color',
  'highlight-border': 'blue-900', focus: 'focus-indicator-color'
};
function rgb(value) {
  const match = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
  assert(match, value);
  return match.slice(1).map(Number);
}
const hex = channels => '#' + channels.map(c => c.toString(16).padStart(2, '0')).join('');
const normalize = value => value.length === 4 ? '#' + [...value.slice(1)].map(c => c + c).join('') : value;
const cssColors = [...css.matchAll(/light-dark\((#[\da-f]+), (#[\da-f]+)\)/g)]
  .map(([, light, dark]) => [normalize(light), normalize(dark)]);
const themes = ['light', 'dark'];
function addColors(name, values, trace) {
  assert(cssColors.some(pair => pair.every((color, i) => color === values[i])),
    'Missing compiled S2 color pair for ' + name + ': ' + values.join(', '));
  for (const [i, theme] of themes.entries()) add(name + '-' + theme, 'color', values[i], trace[i]);
}
for (const [name, key] of Object.entries(colorTokens)) {
  const tokens = themes.map(theme => tokenValue(key, theme));
  addColors(name, tokens.map(({value}) => hex(rgb(value))), tokens.map(({trace}) => trace));
}

for (const [name, foreground, percent] of [
  ['checkbox-tint', 'gray-900', 7], ['checkbox-active-tint', 'gray-900', 10],
  ['highlight-tint', 'blue-900', 10], ['highlight-active-tint', 'blue-900', 15]
]) {
  assert(source.includes("colorMix('gray-25', '" + foreground + "', " + percent + ')'));
  const a = themes.map(theme => tokenValue('gray-25', theme));
  const b = themes.map(theme => tokenValue(foreground, theme));
  const values = a.map(({value}, i) => {
    const front = rgb(b[i].value);
    return hex(rgb(value).map((back, c) => Math.round((back * (100 - percent) + front[c] * percent) / 100)));
  });
  addColors(name, values, a.map(({trace}, i) => 'S2 src/ListView.tsx colorMix ' +
    percent + '% · ' + trace + ' + ' + b[i].trace));
}
for (const [name, percent] of [['hover-overlay', 5], ['pressed-overlay', 10]]) {
  assert(source.includes("'gray-900/" + percent + "'"));
  const ink = themes.map(theme => tokenValue('gray-900', theme));
  const alpha = Math.round(255 * percent / 100).toString(16).padStart(2, '0');
  addColors(name, ink.map(({value}) => hex(rgb(value)) + alpha),
    ink.map(({trace}) => 'S2 src/ListView.tsx gray-900/' + percent + ' · ' + trace));
}

for (const [name, key, mode] of [
  ['row-fine', 'list-item-minimum-height', 'desktop'], ['row-coarse', 'list-item-minimum-height', 'mobile'],
  ['corner-radius', 'corner-radius-medium-default'], ['row-padding', 'spacing-100'],
  ['leading-inset-part', 'spacing-75'], ['label-gap', 'spacing-100'],
  ['border', 'border-width-100'], ['focus-width', 'border-width-200'],
  ['font-fine', 'font-size-100', 'desktop'], ['font-coarse', 'font-size-100', 'mobile'],
  ['description-fine', 'font-size-75', 'desktop'], ['description-coarse', 'font-size-75', 'mobile'],
  ['line-fine', 'line-height-font-size-100', 'desktop'], ['line-coarse', 'line-height-font-size-100', 'mobile'],
  ['description-line-fine', 'line-height-font-size-75', 'desktop'],
  ['description-line-coarse', 'line-height-font-size-75', 'mobile']
]) {
  const {value, trace} = tokenValue(key, mode);
  assert.match(value, /^\d+px$/);
  add(name, 'length', value, trace);
}
const rowFine = tokenValue('list-item-minimum-height', 'desktop').value.slice(0, -2);
const rowCoarse = tokenValue('list-item-minimum-height', 'mobile').value.slice(0, -2);
assert(source.includes("let rowHeight = scale === 'large' ? " + rowCoarse + ' : ' + rowFine));
assert(source.includes('default: ' + rowFine + ',\n    scale: {\n      large: ' + rowCoarse));
assert.equal(Number(/--root-drop-radius: ([\d.]+)rem/.exec(css)?.[1]) * 16 + 'px',
  tokenValue('corner-radius-medium-default').value);

for (const [name, pattern, location] of [
  ['minimum-width', /minWidth: (\d+),/, 'listViewWrapper'],
  ['trailing-inset', /'var\(--trailing-icon-width\)',\n    (\d+)/, 'listitem.gridTemplateColumns'],
  ['description-gap', /':has\(\[slot=description\]\)': space\((\d+)\)/, 'listitem.rowGap'],
  ['load-height', /loaderHeight: (\d+),/, 'Virtualizer.layoutOptions'],
  ['empty-padding', /boxSizing: 'border-box',\n  padding: (\d+)/, 'emptyStateWrapper']
]) {
  const value = pattern.exec(source)?.[1];
  assert(value, location);
  add(name, 'length', value + 'px', 'S2 src/ListView.tsx#' + location);
}

const loaderPadding = /<GridListLoadMoreItem[\s\S]+?paddingY: (\d+)/.exec(source)?.[1];
const spinnerPadding = /const loadingSpinnerWrapper = style\({\s*padding: space\((\d+)\)/.exec(source)?.[1];
assert(loaderPadding && spinnerPadding, 'ListView append spinner padding');
add('load-progress-top', 'length', Number(loaderPadding) + Number(spinnerPadding) + 'px',
  'S2 src/ListView.tsx#GridListLoadMoreItem.paddingY and #loadingSpinnerWrapper.padding');

const contents = [
  '// Generated by tools/generate-collections-tokens.mjs from research/upstreams.json.',
  '// Derived from Adobe Spectrum design data and React Spectrum 2.',
  '// Copyright 2026 Adobe. All rights reserved.',
  '// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream licenses and attribution.',
  '',
  'export global CollectionsTokens {', ...rows, '}', ''
].join('\n');
const destination = new URL('../ui/generated/collections-tokens.slint', import.meta.url);
if (flag === '--check') assert.equal(readFileSync(destination, 'utf8').replaceAll('\r\n', '\n'), contents);
else writeFileSync(destination, contents);
