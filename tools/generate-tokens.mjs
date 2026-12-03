import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pins = JSON.parse(readFileSync(join(root, 'research/upstreams.json'), 'utf8'));

const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
if (args.length > 1 || args[0]?.startsWith('-')) {
  throw new Error('Usage: node tools/generate-tokens.mjs [--check] [upstreams-directory]');
}
const upstreams = resolve(args[0] ?? join(root, '.project-local'));

function openArchive(key) {
  const pin = pins[key];
  const archivePath = join(upstreams, key, new URL(pin.tarball).pathname.split('/').at(-1));
  const archive = readFileSync(archivePath);
  const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
  if (integrity !== pin.integrity) {
    throw new Error('Archive digest mismatch for ' + pin.name);
  }
  return (member) => execFileSync('tar', ['-xzOf', '-', 'package/' + member], {
    input: archive,
    encoding: 'utf8',
    windowsHide: true,
  }).replaceAll('\r\n', '\n');
}

const readTokens = openArchive('tokens');
const readS2 = openArchive('s2');
const tokenIndex = new Map();
for (const name of ['color-aliases', 'color-palette', 'divider', 'layout', 'layout-component', 'typography']) {
  const file = 'src/' + name + '.json';
  const source = JSON.parse(readTokens(file));
  for (const [key, token] of Object.entries(source)) {
    if (!token.$schema) continue;
    if (tokenIndex.has(key)) throw new Error('Duplicate token ' + key);
    tokenIndex.set(key, { file, token });
  }
}

function resolveToken(name, context = {}, seen = []) {
  const entry = tokenIndex.get(name);
  if (!entry) throw new Error('Unknown token ' + name);
  if (seen.includes(name)) throw new Error('Token alias cycle: ' + [...seen, name].join(' -> '));

  const { token, file } = entry;
  const kind = token.$schema.split('/').at(-1);
  let row = token;
  let mode;
  if (token.sets) {
    if (kind === 'color-set.json') mode = context.theme;
    if (kind === 'scale-set.json') mode = context.scale;
    row = token.sets[mode];
    if (!row) throw new Error('No matching context for ' + name + ' (' + JSON.stringify(context) + ')');
  }
  const location = file + '#' + name + (mode ? '[' + mode + ']' : '');
  if (row.$schema.endsWith('/alias.json')) {
    const alias = /^\{([\w-]+)\}$/.exec(row.value);
    if (!alias) throw new Error('Unsupported token alias ' + location);
    const target = resolveToken(alias[1], context, [...seen, name]);
    return { value: target.value, trace: [location, ...target.trace] };
  }
  if (!Object.hasOwn(row, 'value')) throw new Error('Missing token value at ' + location);
  return { value: row.value, trace: [location] };
}

function hexColor(value) {
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
  if (!rgb || rgb.slice(1).some((channel) => Number(channel) > 255)) {
    throw new Error('Expected an RGB color, got ' + value);
  }
  return '#' + rgb.slice(1).map((channel) => Number(channel).toString(16).padStart(2, '0')).join('');
}

function requireUpstream(condition, message) {
  if (!condition) throw new Error('Pinned upstream mismatch: ' + message);
}

const rows = [];
function add(property, type, value, trace) {
  if (type === 'length' && !/^\d+(\.\d+)?px$/.test(value)) {
    throw new Error('Expected pixel dimension for ' + property + ', got ' + value);
  }
  if (type === 'float' && !Number.isFinite(value)) {
    throw new Error('Expected number for ' + property + ', got ' + value);
  }
  rows.push({ property, type, value, trace });
}

const dividerCss = readS2('dist/private/Divider.css');
const dividerSource = readS2('src/Divider.tsx');
const pageCss = readS2('page.css');

for (const token of ['gray-200', 'gray-800', 'background-base-color',
  'background-layer-1-color', 'background-layer-2-color', 'neutral-content-color-default']) {
  const colors = {};
  const cssColors = {};
  for (const theme of ['light', 'dark']) {
    const resolved = resolveToken(token, { theme });
    colors[theme] = hexColor(resolved.value);
    cssColors[theme] = resolved.value;
    add(token + '-' + theme, 'color', colors[theme], resolved.trace);
  }
  if (token.startsWith('gray-')) {
    requireUpstream(dividerCss.includes('light-dark(' + colors.light + ', ' + colors.dark + ')'),
      'Divider theme colors for ' + token);
  }
  if (token.startsWith('background-')) {
    requireUpstream(pageCss.includes('light-dark(' + cssColors.light + ', ' + cssColors.dark + ')'),
      'S2 container colors for ' + token);
  }
}

const styleTokens = readS2('style/tokens.ts');
const staticColorThreshold = Number(/calc\(\(([\d.]+) - l\) \* infinity\)/.exec(styleTokens)?.[1]);
requireUpstream(staticColorThreshold > 8 && staticColorThreshold <= 100,
  'expected an LCH lightness threshold on the cubic branch');
const compiledOverlays = [...dividerCss.matchAll(
  /lch\(from var\(--s2-container-bg\) calc\(\(([\d.]+) - l\) \* infinity\) 0 0 \/ ([\d.]+)\)/g,
)];
for (const tone of [200, 800]) {
  const token = 'transparent-white-' + tone;
  const { value, trace } = resolveToken(token);
  const opacity = /^rgba\(255,\s*255,\s*255,\s*(0(?:\.\d+)?|1)\)$/.exec(value)?.[1];
  requireUpstream(opacity !== undefined && Number(opacity) > 0 && Number(opacity) < 1,
    'expected translucent white in ' + token);
  requireUpstream(compiledOverlays.some(([, l, alpha]) =>
    Number(l) === staticColorThreshold && Number(alpha) === Number(opacity)), 'Divider overlay ' + tone);
  const overlayTrace = [...trace, 'S2 style/tokens.ts#generateOverlayColorScale'];
  add('static-overlay-white-' + tone, 'color', 'rgba(255, 255, 255, ' + opacity + ')', overlayTrace);
  add('static-overlay-black-' + tone, 'color', 'rgba(0, 0, 0, ' + opacity + ')', overlayTrace);
}

const horizontalSizes = /height:\s*\{\s*orientation:\s*\{\s*horizontal:\s*\{[\s\S]*?default: '\[([^\]]+)\]',\s*size:\s*\{\s*S: '\[([^\]]+)\]',\s*L: '\[([^\]]+)\]'/;
const verticalSizes = /width:\s*\{\s*orientation:\s*\{\s*vertical:\s*\{[\s\S]*?default: '\[([^\]]+)\]',\s*size:\s*\{\s*S: '\[([^\]]+)\]',\s*L: '\[([^\]]+)\]'/;
const horizontal = horizontalSizes.exec(dividerSource);
const vertical = verticalSizes.exec(dividerSource);
requireUpstream(horizontal && vertical, 'S2 Divider orientation and size rules');
for (const [size, name, sourceIndex] of [['s', 'small', 2], ['m', 'medium', 1], ['l', 'large', 3]]) {
  const legacyName = 'divider-thickness-' + name;
  const { file, token } = tokenIndex.get(legacyName);
  const shared = resolveToken(token.renamed, { scale: 'desktop' });
  requireUpstream(token.value === shared.value, legacyName + ' and its desktop replacement');
  requireUpstream(['height', 'width'].every((axis) => dividerCss.includes(axis + ': ' + shared.value + ';')),
    'fixed Divider geometry for size ' + size);
  requireUpstream(horizontal[sourceIndex] === shared.value && vertical[sourceIndex] === shared.value,
    'S2 Divider size mapping for ' + size);
  add('divider-thickness-' + size, 'length', shared.value, [
    file + '#' + legacyName + '.renamed', ...shared.trace, 'S2 src/Divider.tsx',
  ]);
}

for (const [name, type] of [
  ['corner-radius-full', 'float'], ['corner-radius-100', 'length'],
  ['border-width-100', 'length'], ['spacing-100', 'length'],
]) {
  const { value, trace } = resolveToken(name);
  add(name, type, value, trace);
}

const pointerScales = [...pageCss.matchAll(/--s2-scale:\s*([\d.]+);/g)];
const pointerFontSizes = [...pageCss.matchAll(/--s2-font-size-base:\s*(\d+);/g)];
requireUpstream(pointerScales.length === 2 && pointerFontSizes.length === 2, 'S2 page density settings');
for (const [index, scale] of ['desktop', 'mobile'].entries()) {
  for (const token of ['bar-thickness-small', 'font-size-100']) {
    const { value, trace } = resolveToken(token, { scale });
    if (token === 'font-size-100') {
      requireUpstream(value === pointerFontSizes[index][1] + 'px', 'base font size for ' + scale);
    }
    add(token + '-' + scale, 'length', value, trace);
  }
  const pointer = scale === 'desktop' ? 'fine' : 'coarse';
  add('density-scale-' + pointer, 'float', Number(pointerScales[index][1]), ['S2 page.css#--s2-scale']);
}

// Compose the linear-sRGB-to-XYZ matrix with the D65-to-D50 Bradford transform.
// Lab lightness is monotonic in D50 Y, so compare with the inverse threshold in Y.
// https://www.w3.org/TR/css-color-4/#color-conversion-code
const srgbToXyz = [
  [506752 / 1228815, 87881 / 245763, 12673 / 70218],
  [87098 / 409605, 175762 / 245763, 12673 / 175545],
  [7918 / 409605, 87881 / 737289, 1001167 / 1053270],
];
const xyzD65ToD50Y = [0.02962780877005599, 0.9904344267538799, -0.017073799063418826];
const channelWeights = ['red', 'green', 'blue'].map((channel, column) => {
  const weight = srgbToXyz.reduce((sum, row, index) => sum + row[column] * xyzD65ToD50Y[index], 0);
  return weight.toFixed(12) + ' * linear-srgb(backdrop.' + channel + ' / 255.0)';
});
const lchThresholdY = ((staticColorThreshold + 16) / 116) ** 3;

const slint = [
  '// Generated by tools/generate-tokens.mjs from research/upstreams.json.',
  '// Derived from Adobe Spectrum design data and React Spectrum 2.',
  '// Copyright 2024 Adobe. All rights reserved.',
  '// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream licenses and attribution.',
  '',
  'export global SpectrumTokens {',
  ...rows.map(({ property, type, value }) => '    out property <' + type + '> ' + property + ': ' + value + ';'),
  '',
  '    pure function linear-srgb(channel: float) -> float {',
  '        return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);',
  '    }',
  '',
  '    // Pass the opaque sRGB container color after resolving any transparency.',
  '    public pure function static-overlay-prefers-white(backdrop: color) -> bool {',
  '        return (' + channelWeights.join('\n            + ') + ') < ' + lchThresholdY.toFixed(12) + ';',
  '    }',
  '}',
  '',
].join('\n');

const code = (value) => '`' + value + '`';
const mapping = [
  '# Generated Spectrum token mapping',
  '',
  'Regenerate with ' + code('node tools/generate-tokens.mjs') + '. Upstream pins and digests are in',
  '[research/upstreams.json](../research/upstreams.json). Paths below refer to members under',
  code('package/') + ' in the Spectrum tokens archive. Paths marked S2 refer to the React Spectrum S2 archive.',
  '',
  '| SpectrumTokens member | Slint value | Source and resolution |',
  '| --- | --- | --- |',
  ...rows.map(({ property, value, trace }) =>
    '| ' + code(property) + ' | ' + code(value) + ' | ' + trace.map(code).join(' → ') + ' |'),
  '| ' + code('static-overlay-prefers-white(backdrop)') + ' | D50 LCH lightness < ' + staticColorThreshold +
    ' | ' + code('S2 style/tokens.ts#autoStaticColor') + ' · [CSS Color 4 conversions](https://www.w3.org/TR/css-color-4/#color-conversion-code) |',
  '',
].join('\n');

const outputs = [
  ['ui/generated/tokens.slint', slint],
  ['docs/token-mapping.md', mapping],
  ['ui/generated/licenses/spectrum-tokens.LICENSE', readTokens('LICENSE')],
  ['ui/generated/licenses/react-spectrum-s2.LICENSE', readS2('LICENSE')],
];

const drift = [];
for (const [relativePath, content] of outputs) {
  const path = join(root, relativePath);
  if (check) {
    let current;
    try {
      current = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (current !== content) drift.push(relativePath);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
  }
}
if (drift.length) {
  throw new Error('Token output drift: ' + drift.join(', ') + '. Regenerate with tools/generate-tokens.mjs.');
}
console.log(check ? 'Spectrum token outputs match the pinned archives' : 'Generated Spectrum token outputs');
