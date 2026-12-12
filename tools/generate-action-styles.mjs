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
assert(args.length <= 1, 'Usage: node tools/generate-action-styles.mjs [--check] [upstreams-directory]');
const upstreams = resolve(args[0] ?? join(root, '.project-local'));

function archive(key) {
  const pin = pins[key];
  const data = readFileSync(join(upstreams, key, new URL(pin.tarball).pathname.split('/').at(-1)));
  assert.equal('sha512-' + createHash('sha512').update(data).digest('base64'), pin.integrity);
  return member => execFileSync('tar', ['-xzOf', '-', 'package/' + member], {
    input: data, encoding: 'utf8', windowsHide: true
  }).replaceAll('\r\n', '\n');
}

const s2 = archive('s2');
const tokens = archive('tokens');
const tokenData = Object.assign({}, ...['color-palette', 'semantic-color-palette', 'color-aliases', 'layout']
  .map(file => JSON.parse(tokens('src/' + file + '.json'))));

function value(name, context) {
  const token = tokenData[name];
  assert(token, 'Unknown Spectrum token ' + name);
  const row = token.sets ? token.sets[context] : token;
  assert(row, 'No ' + context + ' set for ' + name);
  const alias = /^\{([\w-]+)\}$/.exec(row.value);
  return alias ? value(alias[1], context) : row.value;
}

function color(name, context) {
  const css = value(name, context);
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(css);
  assert(rgb, 'Expected RGB for ' + name + ': ' + css);
  return '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
}

const action = s2('src/ActionButton.tsx');
const controls = s2('src/style-utils.ts');
const close = s2('src/CloseButton.tsx');
const group = s2('src/ActionButtonGroup.tsx');
const buttonGroup = s2('src/ButtonGroup.tsx');
const bar = s2('src/ActionBar.tsx');
const segment = s2('src/SegmentedControl.tsx');
const link = s2('src/Link.tsx');
const theme = s2('style/spectrum-theme.ts');
const button = s2('src/Button.tsx');
const page = s2('page.css');
const css = s2('dist/private/ActionButton.css');
const declaredSize = /const controlSizeM = \{\s*default: (\d+),\s*size: \{\s*XS: (\d+),\s*S: (\d+),\s*L: (\d+),\s*XL: (\d+)/.exec(controls);
assert(declaredSize);
const sizes = [declaredSize[2], declaredSize[3], declaredSize[1], declaredSize[4], declaredSize[5]].map(Number);
const multipliers = [-2, -1, 0, 1, 2];
assert(controls.includes('Math.pow(1.125, -2)') && controls.includes('Math.pow(1.125, 2)'));
assert(theme.includes('self(height, self(minHeight)) * 3 / 8'));
assert(theme.includes('fontRelative(6)') && theme.includes('fontRelative(8, 17)'));
assert(action.includes('fontRelative(-2)') && close.includes("S: 'L', M: 'XL', L: 'XXL', XL: 'XXXL'"));
assert(link.includes("variant = 'primary'") && segment.includes("borderRadius: 'lg'"));
const duration = Number(/transitionDuration: (\d+),\s*transitionTimingFunction: 'default'/.exec(theme)[1]);
const delay = Number(/setIsProgressVisible\(true\);\s*\}, (\d+)\)/.exec(button)[1]);
const slide = Number(/transitionDuration: (\d+)/.exec(segment)[1]);
const segmentRadius = value('corner-radius-large-default', 'light');
assert.match(segmentRadius, /^\d+px$/);
assert(theme.includes("lg: pxToRem(getToken('corner-radius-large-default'))"));
const coarseScale = Number(/--s2-scale:\s*(1\.\d+)/.exec(page)[1]);
const compactGap = Number(/compact: (\d+)/.exec(group)[1]);
const regularGaps = /XS: (\d+),\s*S: \d+,\s*M: (\d+)/.exec(group);
const buttonGaps = /S: (\d+),\s*M: (\d+)/.exec(buttonGroup);
const barGap = Number(/gap: (\d+)/.exec(bar)[1]);
const segmentGap = Number(/gap: (\d+)/.exec(segment)[1]);
const alpha = [...css.matchAll(/- l\) \* infinity\) 0 0 \/ ([\d.]+)\)/g)].map(x => Number(x[1]));
for (const expected of [0.11, 0.14, 0.21, 0.85, 0.94]) {
  assert(alpha.includes(expected), 'Expected action overlay alpha ' + expected);
}
const fontBases = [...page.matchAll(/--s2-font-size-base:\s*(\d+)/g)].map(match => Number(match[1]));
assert.equal(fontBases.length, 2);
assert(css.includes('line-height: round(1em * (1.15 + (1 - ((min(32,'));
const metricRows = [];
for (const [profile, scale] of [1, coarseScale].entries()) {
  const base = fontBases[profile];
  for (const [index, exponent] of multipliers.entries()) {
    const minimum = sizes[index] * scale;
    const unroundedFont = base * 1.125 ** exponent;
    const font = Math.round(unroundedFont);
    const line = 2 * Math.round(font / 2 * (1.15 + (1 - ((Math.min(32, unroundedFont) - 10) / 22)) * 0.15));
    const precision = number => Number(number.toFixed(4));
    metricRows.push(`        { extent: ${minimum}px, radius: ${Math.round(8 * scale * 1.125 ** exponent)}px, font: ${font}px, line: ${line}px, padding: ${minimum * 3 / 8}px, gap: ${precision(font * (scale === 1 ? 6 : 8) / base)}px, icon-margin: ${precision(font * -2 / base)}px },`);
  }
}

const roles = {
  'surface': 'gray-100', 'surface-active': 'gray-200',
  'neutral': 'neutral-content-color-default', 'neutral-active': 'neutral-content-color-hover',
  'subdued': 'neutral-subdued-content-color-default', 'subdued-active': 'neutral-subdued-content-color-hover',
  'selected': 'neutral-background-color-default', 'selected-active': 'neutral-background-color-hover',
  'link': 'accent-content-color-default', 'link-active': 'accent-content-color-hover',
  'emphasized': ['accent-color-900', 'accent-color-700'], 'emphasized-active': ['accent-color-1000', 'accent-color-600'],
  'disabled': 'disabled-content-color', 'selected-text': 'gray-25',
  'segment-line': 'gray-900',
  'segment-disabled-line': 'disabled-border-color',
  'elevated': 'background-elevated-color',
};
const palette = ['light', 'dark'].map((scheme, index) => {
  const fields = Object.entries(roles).map(([name, token]) =>
    `            ${name}: ${color(Array.isArray(token) ? token[index] : token, scheme)},`).join('\n');
  return `        { // ${scheme}\n${fields}\n        },`;
});
const colorFields = Object.keys(roles).map(name => `    ${name}: color,`).join('\n');
const result = `// Generated by tools/generate-action-styles.mjs from research/upstreams.json.
// Geometry: S2 ActionButton, CloseButton, ActionButtonGroup, ButtonGroup, ActionBar, SegmentedControl and style-utils.
// Typography: S2 page.css and compiled ActionButton CSS.
// Colors: Spectrum Tokens src/{color-aliases,color-palette,semantic-color-palette}.json.
// Derived from Adobe Spectrum design data and React Spectrum 2. Copyright 2024 Adobe. All rights reserved.
// SPDX-License-Identifier: Apache-2.0. See licenses/ for licenses.

export struct ActionMetrics {
    extent: length, radius: length, font: length, line: length, padding: length, gap: length, icon-margin: length,
}

export struct ActionPalette {
${colorFields}
}

export global SpectrumActionStyles {
    out property <[ActionMetrics]> metrics: [
${metricRows.join('\n')}
    ];
    out property <[ActionPalette]> palettes: [
${palette.join('\n')}
    ];
    out property <duration> transition: ${duration}ms;
    out property <duration> pending-delay: ${delay}ms;
    out property <duration> indicator-duration: ${slide}ms;
    out property <length> indicator-radius: ${segmentRadius};
    out property <length> regular-small-gap: ${regularGaps[1]}px;
    out property <length> regular-gap: ${regularGaps[2]}px;
    out property <length> compact-gap: ${compactGap}px;
    out property <length> button-small-gap: ${buttonGaps[1]}px;
    out property <length> button-gap: ${buttonGaps[2]}px;
    out property <length> segment-gap: ${segmentGap}px;
    out property <length> bar-gap: ${barGap}px;
    out property <float> static-idle: 0.11;
    out property <float> static-active: 0.14;
    out property <float> static-disabled: 0.21;
    out property <float> static-selected: 0.85;
    out property <float> static-selected-active: 0.94;
}
`;
const output = join(root, 'ui/generated/action-styles.slint');
if (check) assert.equal(readFileSync(output, 'utf8').replaceAll('\r\n', '\n'), result);
else writeFileSync(output, result);
