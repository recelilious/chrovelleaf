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
  'Usage: node tools/generate-text-field-tokens.mjs [--check] [upstreams-directory]');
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
const data = new Map();
for (const file of ['color-aliases', 'color-palette', 'semantic-color-palette', 'layout']) {
  for (const [name, token] of Object.entries(JSON.parse(tokens('src/' + file + '.json')))) {
    if (token.$schema) data.set(name, {file, token});
  }
}
function resolveToken(name, theme, path = []) {
  assert(!path.some(entry => entry.endsWith('#' + name)), 'Token cycle at ' + name);
  assert(data.has(name), 'Unknown Spectrum token ' + name);
  const {file, token} = data.get(name);
  const row = token.sets ? token.sets[theme] : token;
  const trace = [...path, 'src/' + file + '.json#' + name];
  return row.$schema.endsWith('/alias.json')
    ? resolveToken(row.value.slice(1, -1), theme, trace)
    : {value: row.value, trace};
}

const properties = [];
function property(name, type, value, source) {
  properties.push('    // ' + source, '    out property <' + type + '> ' + name + ': ' + value + ';');
}
const fieldCss = s2('dist/private/Field.css').replaceAll('\n', ' ');
for (const [name, token] of Object.entries({
  'surface': 'gray-25',
  'border': 'gray-300',
  'hover-border': 'gray-400',
  'focus-border': 'gray-900',
  'invalid-border': 'negative-border-color-default',
  'invalid-focus-border': 'red-1000',
  'disabled-border': 'disabled-border-color',
  'foreground': 'neutral-content-color-default',
  'strong-foreground': 'gray-900',
  'subdued': 'neutral-subdued-content-color-default',
  'placeholder': 'gray-600',
  'disabled': 'disabled-content-color',
  'negative': 'negative-content-color-default',
  'outline': 'focus-indicator-color'
})) {
  const colors = ['light', 'dark'].map(theme => {
    const {value, trace} = resolveToken(token, theme);
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
    assert(rgb, 'Expected a pinned RGB token at ' + token);
    const hex = rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
    return {theme, hex, trace};
  });
  const short = hex => hex.replace(/^(.)\1(.)\2(.)\3$/, '$1$2$3');
  assert(fieldCss.includes('light-dark(' + colors.map(({hex}) => '#' + short(hex)).join(', ') + ')'),
    'Expected compiled S2 field color for ' + name);
  for (const {theme, hex, trace} of colors) {
    property(name + '-' + theme, 'color', '#' + hex, trace.join(' → '));
  }
}

const style = s2('src/style-utils.ts');
const form = s2('src/Form.tsx');
const theme = s2('style/spectrum-theme.ts');
const fieldStyle = s2('src/Field.tsx');
const ring = s2('style/index.ts');
const take = (source, pattern) => {
  const match = source.match(pattern);
  assert(match, 'Could not find pinned recipe ' + pattern);
  return match.slice(1);
};
const heights = take(style, /const controlSizeM = \{\s+default: (\d+),[\s\S]*?\bS: (\d+),\s+L: (\d+),\s+XL: (\d+)/).map(Number);
const widths = take(style, /'--defaultWidth': \{[\s\S]*?default: (\d+),[\s\S]*?\bS: (\d+),\s+L: (\d+),\s+XL: (\d+)/).map(Number);
const gaps = take(form, /rowGap: \{[\s\S]*?\bS: (\d+),\s+M: (\d+),\s+L: (\d+),\s+XL: (\d+)/).map(Number);
const radius = resolveToken('corner-radius-medium-default');
const powers = {s: -1, m: 0, l: 1, xl: 2};
const [ratio] = take(style, /S: Math\.pow\(([\d.]+), -1\)/);
for (const [i, size] of ['m', 's', 'l', 'xl'].entries()) {
  property('height-' + size, 'length', heights[i] + 'px', 'S2 src/style-utils.ts#controlSizeM');
  property('width-' + size, 'length', widths[i] + 'px', 'S2 src/style-utils.ts#fieldInput');
  property('form-gap-' + size, 'length', gaps[size === 's' ? 0 : size === 'm' ? 1 : i] + 'px', 'S2 src/Form.tsx#rowGap');
  property('radius-' + size, 'length',
    Math.round(Number.parseFloat(radius.value) * Number(ratio) ** powers[size]) + 'px',
    'S2 src/style-utils.ts#controlBorderRadius and ' + radius.trace.join(' → '));
}
property('size-step', 'float', ratio, 'S2 style/spectrum-theme.ts#fontSizeCalc and dist/private/Field.css');
property('font-base', 'length', take(theme, /s2-font-size-base, (\d+)\) \* var\(--fs\)/)[0] + 'px',
  'S2 style/spectrum-theme.ts#fontSizeCalc');
property('label-gap', 'length', take(style, /columnGap: (\d+),\s+disableTapHighlight/)[0] + 'px',
  'S2 src/style-utils.ts#field');
property('border-width', 'length', take(fieldStyle, /borderWidth: (\d+),/)[0] + 'px', 'S2 src/Field.tsx');
property('ring-width', 'length', take(ring, /outlineWidth: (\d+),/)[0] + 'px', 'S2 style/index.ts#focusRing');
property('ring-offset', 'length', take(ring, /outlineOffset: (\d+)/)[0] + 'px', 'S2 style/index.ts#focusRing');
property('transition-time', 'duration', take(theme, /transitionDuration: (\d+),/)[0] + 'ms',
  'S2 style/spectrum-theme.ts#transition');
property('transition-curve', 'easing', 'cubic-bezier(' + take(theme, /default: 'cubic-bezier\(([^)]+)\)'/)[0] + ')',
  'S2 style/spectrum-theme.ts#timingFunction');

const output = join(root, 'ui/generated/text-field-tokens.slint');
const generated = [
  '// Generated by tools/generate-text-field-tokens.mjs.',
  '// Spectrum design data ' + pins.tokens.version + ' and Spectrum 2 ' + pins.s2.version + '.',
  '// See the licenses in ui/generated/licenses.',
  'export global TextFieldTokens {',
  ...properties,
  '}',
  ''
].join('\n');
if (check) {
  assert.equal(readFileSync(output, 'utf8').replaceAll('\r\n', '\n'), generated);
  console.log('Text field token output matches the pinned archives.');
} else {
  writeFileSync(output, generated);
}
