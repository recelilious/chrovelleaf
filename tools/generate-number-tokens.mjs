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
  'Usage: node tools/generate-number-tokens.mjs [--check] [upstreams-directory]');
const cache = resolve(args[0] ?? join(root, '.project-local'));

function archive(key) {
  const pin = pins[key];
  const name = new URL(pin.tarball).pathname.split('/').at(-1);
  const bytes = readFileSync(join(cache, key, name));
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), pin.integrity);
  return path => execFileSync('tar', ['-xzOf', '-', 'package/' + path],
    {input: bytes, encoding: 'utf8', windowsHide: true}).replaceAll('\r\n', '\n');
}

const tokens = archive('tokens');
const s2 = archive('s2');
const index = new Map();
for (const name of ['layout', 'color-palette', 'color-aliases', 'semantic-color-palette']) {
  const file = `src/${name}.json`;
  for (const [key, token] of Object.entries(JSON.parse(tokens(file)))) {
    if (token.$schema) index.set(key, {file, token});
  }
}

function lookup(key, scheme, trace = []) {
  const entry = index.get(key);
  assert(entry, 'Unknown Spectrum token ' + key);
  const source = `${entry.file}#${key}`;
  assert(!trace.includes(source), 'Alias cycle at ' + source);
  const token = entry.token.sets?.[scheme] ?? entry.token;
  const path = [...trace, source];
  return token.$schema.endsWith('/alias.json')
    ? lookup(token.value.slice(1, -1), scheme, path)
    : {value: token.value, path};
}

const properties = [];
function emit(name, type, value, source) {
  properties.push(`    // ${source}`, `    out property <${type}> ${name}: ${value};`);
}

const colors = {
  surface: 'gray-25', 'disabled-background': 'disabled-background-color',
  'track-background': 'gray-300', 'track-fill': 'gray-700',
  'track-accent': 'blue-900', 'disabled-border': 'disabled-border-color',
  'disabled-content': 'disabled-content-color',
  foreground: 'neutral-content-color-default', 'strong-foreground': 'gray-900',
  subdued: 'neutral-subdued-content-color-default', placeholder: 'gray-600',
  'hover-border': 'gray-400', 'invalid-border': 'negative-border-color-default',
  'invalid-active': 'red-1000', focus: 'focus-indicator-color',
  'stepper-background': 'gray-100', 'stepper-hover': 'gray-200'
};
const compiled = ['Slider', 'Field', 'NumberField'].map(name => s2(`dist/private/${name}.css`)).join('\n');
for (const [property, key] of Object.entries(colors)) {
  const rows = ['light', 'dark'].map(scheme => {
    const {value, path} = lookup(key, scheme);
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
    assert(rgb, 'Expected RGB at ' + key);
    const hex = rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
    return {scheme, hex, path};
  });
  const short = hex => hex.replace(/^(.)\1(.)\2(.)\3$/, '$1$2$3');
  const cssColor = 'light-dark(' + rows.map(({hex}) => '#' + short(hex)).join(', ') + ')';
  assert(compiled.includes(cssColor), 'Missing S2 compiled color ' + cssColor + ' for ' + property);
  for (const {scheme, hex, path} of rows) emit(`${property}-${scheme}`, 'color', '#' + hex, path.join(' → '));
}

function extract(source, pattern) {
  const match = pattern.exec(source);
  assert(match, 'Missing S2 recipe ' + pattern);
  return match.slice(1);
}

const slider = s2('src/Slider.tsx');
const number = s2('src/NumberField.tsx');
const field = s2('src/Field.tsx');
const style = s2('src/style-utils.ts');
const styleTheme = s2('style/spectrum-theme.ts');
const ring = s2('style/index.ts');
const heights = extract(slider, /export let track = [\s\S]*?S: (\d+),\s+M: (\d+),\s+L: (\d+),\s+XL: (\d+)/);
const thumbs = extract(slider, /export let thumbContainer = [\s\S]*?S: (\d+),\s+M: (\d+),\s+L: (\d+),\s+XL: (\d+)/);
const precise = extract(slider, /export let thumb = [\s\S]*?precise: (\d+)[\s\S]*?precise: \{\s+size: \{\s+S: (\d+),\s+M: (\d+),\s+L: (\d+),\s+XL: (\d+)/);
const widths = extract(style, /'--defaultWidth': \{[\s\S]*?default: (\d+),[\s\S]*?\bS: (\d+),\s+L: (\d+),\s+XL: (\d+)/);
const steppers = extract(number, /const inputButton = [\s\S]*?width: \{\s+size: \{\s+S: (\d+),\s+M: (\d+),\s+L: (\d+),\s+XL: (\d+)/);
const stepperPosition = extract(number, /const stepperContainerStyles[\s\S]*?gap: \{\s+size: \{\s+S: (\d+),\s+M: (\d+),\s+L: (\d+),\s+XL: (\d+)[\s\S]*?marginEnd: \{\s+size: \{\s+S: (\d+),\s+M: (\d+),\s+L: space\((\d+)\),\s+XL: space\((\d+)\)/);
const [base, ratio] = [extract(styleTheme, /s2-font-size-base, (\d+)\) \* var\(--fs\)/)[0],
  extract(style, /S: Math\.pow\(([\d.]+), -1\)/)[0]].map(Number);
const [minScale, maxScale, minFont, maxFont] = extract(styleTheme,
  /const minFontScale = ([\d.]+);\s+const maxFontScale = ([\d.]+);\s+const minFontSize = (\d+);\s+const maxFontSize = (\d+);/).map(Number);
const fieldRadius = lookup('corner-radius-medium-default');
const stepperRadius = lookup('corner-radius-small-default');
const thinRadius = lookup('corner-radius-large-default');
const [border] = extract(field, /const fieldGroupStyles[\s\S]*?borderWidth: (\d+)/);

for (const [i, size] of ['s', 'm', 'l', 'xl'].entries()) {
  const unroundedFont = base * ratio ** (i - 1);
  const font = Math.round(unroundedFont);
  const lineScale = minScale + (1 - (Math.min(maxFont, unroundedFont) - minFont) / (maxFont - minFont)) * (maxScale - minScale);
  const lineHeight = 2 * Math.round(font * lineScale / 2);
  const radix = radius => Math.round(Number.parseFloat(radius.value) * ratio ** (i - 1));
  const length = (name, value, source) => emit(`${name}-${size}`, 'length', value + 'px', source);
  length('band', heights[i], 'S2 src/Slider.tsx#track and src/style-utils.ts#controlSizeM');
  length('thumb', thumbs[i], 'S2 src/Slider.tsx#thumbContainer');
  length('precise-thumb', precise[i + 1], 'S2 src/Slider.tsx#thumb');
  length('width', widths[[1, 0, 2, 3][i]], 'S2 src/style-utils.ts#fieldInput');
  length('stepper', steppers[i], 'S2 src/NumberField.tsx#inputButton');
  length('stepper-gap', stepperPosition[i], 'S2 src/NumberField.tsx#stepperContainerStyles');
  length('stepper-inset', Number(border) + Number(stepperPosition[i + 4]), 'S2 src/NumberField.tsx#stepperContainerStyles and src/Field.tsx');
  length('font', font, 'S2 style/spectrum-theme.ts#fontSizeCalc');
  length('line', lineHeight, 'S2 style/spectrum-theme.ts#lineHeightCalc');
  length('number-label', (Number(heights[i]) + lineHeight) / 2, 'S2 src/Field.tsx#FieldLabel and src/style-utils.ts#field');
  length('field-radius', radix(fieldRadius), 'S2 src/style-utils.ts#controlBorderRadius and ' + fieldRadius.path.join(' → '));
  length('stepper-radius', radix(stepperRadius), 'S2 src/style-utils.ts#controlBorderRadius and ' + stepperRadius.path.join(' → '));
}

for (const [name, type, value, source] of [
  ['precise-width', 'length', precise[0] + 'px', 'src/Slider.tsx#thumb'],
  ...extract(slider, /const trackStyling[\s\S]*?thin: (\d+),\s+thick: (\d+)/)
    .map((value, i) => [['thin-track', 'thick-track'][i], 'length', value + 'px', 'src/Slider.tsx#trackStyling']),
  ['thin-radius', 'length', thinRadius.value, 'src/Slider.tsx#trackStyling and ' + thinRadius.path.join(' → ')],
  ['thick-radius', 'length', stepperRadius.value, 'src/Slider.tsx#trackStyling and ' + stepperRadius.path.join(' → ')],
  ['input-border', 'length', border + 'px', 'src/Field.tsx#fieldGroupStyles'],
  ['thumb-border', 'length', extract(slider, /borderWidth: '\[(\d+)px\]'/)[0] + 'px', 'src/Slider.tsx#thumb'],
  ['ring-width', 'length', extract(ring, /outlineWidth: (\d+),/)[0] + 'px', 'style/index.ts#focusRing'],
  ['ring-gap', 'length', extract(ring, /outlineOffset: (\d+)/)[0] + 'px', 'style/index.ts#focusRing'],
  ['transition-time', 'duration', extract(styleTheme, /transitionDuration: (\d+),/)[0] + 'ms', 'style/spectrum-theme.ts#transition'],
  ['transition-curve', 'easing', 'cubic-bezier(' + extract(styleTheme, /default: 'cubic-bezier\(([^)]+)\)'/)[0] + ')', 'style/spectrum-theme.ts#timingFunction']
]) emit(name, type, value, 'S2 ' + source);

const artwork = [];
for (const [size, tier, extent] of [['s', 75, 8], ['m', 100, 10], ['l', 200, 12], ['xl', 300, 12]]) {
  const file = `dist/private/S2_AddSize${tier}.mjs`;
  const source = `packages/@react-spectrum/s2/ui-icons/S2_AddSize${tier}.svg`;
  const map = JSON.parse(s2(file + '.map'));
  assert.deepEqual(map.sources, [source]);
  assert.equal(map.sourcesContent.length, 1);
  const svg = Buffer.from(map.sourcesContent[0], 'utf8');
  const blob = createHash('sha1').update(`blob ${svg.length}\0`).update(svg).digest('hex');
  artwork.push({origin: 'react-spectrum-s2', source, blob});
  const [viewbox, path] = extract(s2(file), /viewBox: "0 0 (\d+) \d+",[\s\S]*?\bd: "([^"]+)"/);
  emit(`add-extent-${size}`, 'length', `${extent}px`, 'S2 dist/private/Add.css and ' + file);
  emit(`add-viewbox-${size}`, 'float', viewbox, 'S2 ' + file);
  emit(`add-path-${size}`, 'string', JSON.stringify(path), 'S2 ' + file);
}
const artworkLock = JSON.parse(readFileSync(join(root, 'research/component-artwork.json'), 'utf8'));
assert.deepEqual(artworkLock.modules['ui/generated/number-tokens.slint'], artwork);

const output = join(root, 'ui/generated/number-tokens.slint');
const result = [
  '// Generated by tools/generate-number-tokens.mjs.',
  `// Spectrum design data ${pins.tokens.version} and Spectrum 2 ${pins.s2.version}.`,
  '// Add glyphs copyright 2024 Adobe. All rights reserved. Licensed under Apache-2.0.',
  '// See licenses/react-spectrum-s2.LICENSE and licenses/spectrum-number-artwork.NOTICE.',
  'export global NumberTokens {', ...properties, '}', ''
].join('\n');
if (check) {
  assert.equal(readFileSync(output, 'utf8').replaceAll('\r\n', '\n'), result);
  console.log('Numeric token output matches the pinned archives.');
} else {
  writeFileSync(output, result);
}
