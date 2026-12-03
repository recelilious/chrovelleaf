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
if (args.length > 1 || args[0]?.startsWith('-')) {
  throw new Error('Usage: node tools/generate-selection-tokens.mjs [--check] [upstreams-directory]');
}
const upstreams = resolve(args[0] ?? join(root, '.project-local'));

function openArchive(key) {
  const pin = pins[key];
  const archive = readFileSync(join(upstreams, key, new URL(pin.tarball).pathname.split('/').at(-1)));
  const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
  if (integrity !== pin.integrity) throw new Error('Archive digest mismatch for ' + pin.name);
  return member => execFileSync('tar', ['-xzOf', '-', 'package/' + member], {
    input: archive, encoding: 'utf8', windowsHide: true
  }).replaceAll('\r\n', '\n');
}

const readTokens = openArchive('tokens');
const readS2 = openArchive('s2');
const data = Object.assign({}, ...['color-palette', 'color-aliases', 'semantic-color-palette'].map(file =>
  JSON.parse(readTokens('src/' + file + '.json'))));
const lines = [];
function add(name, type, value) {
  lines.push(`    out property <${type}> ${name}: ${value};`);
}
function color(name, scheme) {
  const token = data[name];
  if (!token) throw new Error('Unknown color token ' + name);
  const value = (token.sets?.[scheme] ?? token).value;
  if (value.startsWith('{')) return color(value.slice(1, -1), scheme);
  const components = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
  if (!components) throw new Error('Expected an RGB value for ' + name);
  return '#' + components.slice(1).map(value => Number(value).toString(16).padStart(2, '0')).join('');
}

const colors = {
  surface: 'gray-25',
  disabled: 'gray-400',
  neutral: 'gray-800',
  'neutral-interactive': 'gray-900',
  emphasized: 'accent-color-900',
  'emphasized-interactive': 'accent-color-1000',
  invalid: 'negative-border-color-default',
  'invalid-interactive': 'negative-border-color-hover',
  focus: 'focus-indicator-color',
  help: 'neutral-subdued-content-color-default'
};
for (const [name, token] of Object.entries(colors)) {
  for (const theme of ['light', 'dark']) add(name + '-' + theme, 'color', color(token, theme));
}

const styleUtils = readS2('src/style-utils.ts');
const theme = readS2('style/spectrum-theme.ts');
const checkbox = readS2('src/Checkbox.tsx');
const checkboxCss = readS2('dist/private/Checkbox.css');
const switchSource = readS2('src/Switch.tsx');
const radioSource = readS2('src/RadioGroup.tsx');
const pressSource = readS2('src/pressScale.ts');
const focusSource = readS2('style/index.ts');
const pageCss = readS2('page.css');
const fieldSource = readS2('src/Field.tsx');
const typography = JSON.parse(readTokens('src/typography.json'));
function capture(source, pattern) {
  const match = pattern.exec(source);
  if (!match) throw new Error('Missing pinned expression ' + pattern);
  return match[1];
}
function number(source, pattern) {
  return Number(capture(source, pattern));
}
function controlSizes(name) {
  const table = capture(styleUtils, new RegExp('const ' + name + ' = (.*?) as const;', 's'));
  return ['S', 'default', 'L', 'XL'].map(size => number(table, new RegExp('\\b' + size + ': (\\d+)')));
}
const suffixes = ['s', 'm', 'l', 'xl'];
const fontTokens = ['ui-sm', 'ui', 'ui-lg', 'ui-xl'];
for (const [index, suffix] of suffixes.entries()) {
  const uiSize = fontTokens[index];
  const name = capture(theme, new RegExp("(?:'" + uiSize + "'|" + uiSize + "): fontSizeToken\\('([^']+)'\\)"));
  const fontSize = typography[name].sets.desktop.value;
  add('font-' + suffix, 'length', fontSize);
}
add('font-xs', 'length', typography['font-size-50'].sets.desktop.value);
const errorSizes = capture(fieldSource, /props.showErrorIcon && ([\s\S]*?)<\/CenterBaseline>/);
for (const size of suffixes) {
  add('error-icon-' + size, 'length', number(errorSizes, new RegExp('\\b' + size.toUpperCase() + ': (\\d+)')) + 'px');
}
add('error-icon-gap', 'length', number(theme, /'text-to-visual': \{\s*default: fontRelative\((\d+)\)/) + 'px');
for (const [name, suffix] of [['mark', 'S'], ['field', 'M']]) {
  const sizes = controlSizes('controlSize' + suffix);
  for (const [index, size] of sizes.entries()) add(name + '-' + suffixes[index], 'length', size + 'px');
}
const scale = number(pageCss, /--s2-scale: (1\.\d+)/);
add('coarse-scale', 'float', scale);
const baseFonts = [...pageCss.matchAll(/--s2-font-size-base: (\d+)/g)].map(match => +match[1]);
if (baseFonts.length !== 2) throw new Error('Expected fine and coarse font baselines');
add('coarse-font-scale', 'float', baseFonts[1] / baseFonts[0]);
add('baseline-font', 'length', baseFonts[0] + 'px');
add('label-gap-base', 'length', number(theme, /'text-to-control': fontRelative\((\d+)\)/) + 'px');
add('switch-width-base', 'length', number(switchSource, /value: fontRelative\((\d+)\)/) + 'px');
const trackBorder = number(switchSource, /borderWidth: (\d+)/);
add('border', 'length', number(checkbox, /borderWidth: space\((\d+)\)/) + 'px');
add('switch-border', 'length', trackBorder + 'px');
add('thumb-off-inset-total', 'length', number(switchSource, /handle is (\d+)px smaller/) + 'px');
add('thumb-on-inset-total', 'length', number(switchSource, /grows to (\d+)px smaller/) + 'px');
add('thumb-perspective-depth', 'length', number(switchSource, /translateZ\(-(\d+)px\)/) + 'px');
add('radio-center', 'length', number(radioSource, /self\(height\) - \((\d+) \/ 16\)/) + 'px');
add('ring-width', 'length', number(focusSource, /outlineWidth: (\d+)/) + 'px');
add('ring-offset', 'length', number(focusSource, /outlineOffset: (\d+)/) + 'px');
add('press-perspective', 'length', number(pressSource, /width \/ 3, (\d+)/) + 'px');
add('press-depth', 'length', number(pressSource, /translate3d\(0, 0, -(\d+)px\)/) + 'px');
add('horizontal-gap', 'length', number(radioSource, /columnGap: (\d+)/) + 'px');
add('transition-time', 'duration', number(theme, /transitionDuration: (\d+)/) + 'ms');
add('transition-curve', 'easing', 'cubic-bezier(' + capture(theme, /default: 'cubic-bezier\(([^)]+)\)'/) + ')');
// The compiled Checkbox radius is the rounded small base radius times a size ratio.
const smallRadius = number(checkboxCss, /--radius: ([\d.]+)rem/) * 16;
const ratio = number(styleUtils, /Math.pow\(([\d.]+), -2\)/);
for (const [index, suffix] of suffixes.entries()) {
  add('check-radius-' + suffix, 'length', Math.round(smallRadius * ratio ** (index - 1)) + 'px');
}

const output = '// Generated by tools/generate-selection-tokens.mjs from research/upstreams.json.\n'
  + '// Derived from Adobe Spectrum design data and React Spectrum 2.\n'
  + '// Copyright 2024 Adobe. All rights reserved.\n'
  + '// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream licenses and attribution.\n\n'
  + 'export global SelectionTokens {\n' + lines.join('\n') + '\n}\n';
const destination = join(root, 'ui/generated/selection-tokens.slint');
if (check) {
  if (readFileSync(destination, 'utf8').replaceAll('\r\n', '\n') !== output) {
    throw new Error('Selection tokens differ from pinned upstreams');
  }
} else {
  writeFileSync(destination, output);
}
