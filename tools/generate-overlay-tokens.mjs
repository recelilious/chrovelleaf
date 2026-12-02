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
assert.ok(args.length <= 1, 'Usage: node tools/generate-overlay-tokens.mjs [--check] [upstreams-directory]');
const directory = resolve(args[0] ?? join(root, '.project-local'));

function openArchive(key) {
  const pin = pins[key];
  const archive = readFileSync(join(directory, key, new URL(pin.tarball).pathname.split('/').at(-1)));
  assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), pin.integrity);
  return path => execFileSync('tar', ['-xzOf', '-', 'package/' + path], {
    input: archive, encoding: 'utf8', windowsHide: true
  }).replaceAll('\r\n', '\n');
}

const readS2 = openArchive('s2');
const readTokens = openArchive('tokens');
const files = ['color-aliases', 'color-palette', 'layout'];
const index = new Map(files.flatMap(file =>
  Object.entries(JSON.parse(readTokens('src/' + file + '.json')))
    .map(([name, token]) => [name, {token, file: 'src/' + file + '.json'}])));
const rows = [];
function add(property, type, value, source) {
  rows.push({property, type, value, source});
}

function resolveToken(name, theme, visited = []) {
  assert.ok(!visited.includes(name), 'Token alias cycle at ' + name);
  const entry = index.get(name);
  assert.ok(entry, 'Missing token ' + name);
  const source = entry.file + '#' + name + (entry.token.sets ? '[' + theme + ']' : '');
  const value = (entry.token.sets ? entry.token.sets[theme] : entry.token).value;
  assert.ok(value !== undefined, 'Missing value for ' + source);
  if (typeof value === 'string' && value.startsWith('{')) {
    const target = resolveToken(value.slice(1, -1), theme, [...visited, name]);
    return {value: target.value, source: [source, ...target.source]};
  }
  return {value, source: [source]};
}

function color(value) {
  const channels = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
  assert.ok(channels, 'Unexpected color ' + value);
  const alpha = channels[4] === undefined ? [] : [Math.round(Number(channels[4]) * 255)];
  return '#' + [...channels.slice(1, 4), ...alpha]
    .map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
}

function token(property, type, name, theme, usage) {
  const {value, source} = resolveToken(name, theme);
  add(property, type, type === 'color' ? color(value) : value, [...source, usage]);
}
for (const theme of ['light', 'dark']) {
  token('tooltip-fill-' + theme, 'color', 'neutral-background-color-default', theme, 'S2 src/Tooltip.tsx#tooltip');
  token('tooltip-text-' + theme, 'color', 'gray-25', theme, 'S2 src/Tooltip.tsx#tooltip');
  token('popover-outline-' + theme, 'color', theme === 'light' ? 'transparent-white-25' : 'gray-200',
    theme, 'S2 src/Popover.tsx#popover');
}
token('backdrop', 'color', 'transparent-black-500', undefined, 'S2 src/Modal.tsx#modalOverlayStyles');
token('tooltip-radius', 'length', 'corner-radius-medium-default', undefined, 'S2 style/spectrum-theme.ts#borderRadius');
token('popover-radius', 'length', 'corner-radius-large-default', undefined, 'S2 style/spectrum-theme.ts#borderRadius');
token('modal-radius', 'length', 'corner-radius-extra-large-default', undefined, 'S2 style/spectrum-theme.ts#borderRadius');

function readValues(path, definitions) {
  const source = readS2(path);
  for (const [property, type, pattern] of definitions) {
    const value = pattern.exec(source)?.[1];
    assert.ok(value, 'Cannot resolve ' + property + ' from ' + path);
    const unit = type === 'length' ? 'px' : type === 'duration' ? 'ms' : '';
    add(property, type, value + unit, ['S2 ' + path + ' / ' + pattern.source]);
  }
}

const length = (name, pattern) => [name, 'length', pattern];
const duration = (name, pattern) => [name, 'duration', pattern];
readValues('src/Popover.tsx', [
  length('popover-width-s', /S: (\d+),/),
  length('popover-width-m', /M: (\d+),/),
  length('popover-width-l', /L: (\d+)\s*\}/),
  length('popover-padding', /default: (\d+),\s*none: 0/),
  length('popover-arrow-width', /width: (\d+),\s*height: \d+,\s*rotate:/),
  length('popover-arrow-height', /height: (\d+),\s*rotate:/),
  length('popover-offset', /props.offset \?\? (\d+)/),
  length('popover-arrow-offset', /hideArrow \? 0 : (\d+)/),
  length('anchor-slide', /isEntering: (4),/),
  duration('anchor-duration', /transitionDuration: (\d+),/)
]);
readValues('src/Tooltip.tsx', [
  length('tooltip-max-width', /maxWidth: (\d+)/),
  length('tooltip-min-height', /minHeight: (\d+)/),
  length('tooltip-arrow-width', /width: (\d+),\s*height: \d+,\s*rotate:/),
  length('tooltip-arrow-height', /height: (\d+),\s*rotate:/),
  length('tooltip-offset', /offset=\{4 \+ 5\} \/\/ (4)px offset/)
]);
readValues('src/Modal.tsx', [
  length('modal-width-s', /S: (\d+),/),
  length('modal-width-m', /M: (\d+),/),
  length('modal-width-l', /L: (\d+),/),
  length('modal-width-xl', /XL: (\d+),/),
  length('fullscreen-total-inset', /fullscreen: 'calc\(100% - (\d+)px\)'/),
  length('modal-slide', /isEntering: (\d+)\s*\}\s*,\s*transition: '\[opacity, translate\]'/),
  duration('modal-enter', /transitionDuration: \{\s*default: (\d+)/),
  duration('modal-exit', /transitionDuration: \{\s*default: \d+,\s*isExiting: (\d+)/),
  duration('modal-delay', /transitionDelay: \{\s*default: (\d+)/)
]);
readValues('src/Dialog.tsx', [
  length('dialog-padding', /paddingX: \{\s*default: (\d+)/),
  length('dialog-title-gap', /marginBottom: \{\s*default: (\d+)/)
]);
readValues('src/CustomDialog.tsx', [
  length('custom-padding-fine', /default: \{\s*default: (\d+)/),
  length('custom-padding-wide', /default: \{\s*default: \d+,\s*sm: (\d+)/)
]);
readValues('src/FullscreenDialog.tsx', [
  length('fullscreen-padding', /padding: \{\s*default: (\d+)/)
]);
readValues('src/ContextualHelp.tsx', [
  length('help-width', /width: (\d+),\s*padding:/),
  length('help-padding', /width: \d+,\s*padding: (\d+)/),
  length('help-title-gap', /marginBottom: space\((\d+)\)/)
]);
readValues('style/spectrum-theme.ts', [
  ['ease-exit', 'easing', /in: '(cubic-bezier\(0\.5, 0, 1, 1\))'/],
  ['ease-modal', 'easing', /default: '(cubic-bezier\(0\.45, 0, 0\.4, 1\))'/]
]);
const shadowCss = 'dist/private/Popover.css';
const shadowDecl = /box-shadow: (0 [^;]+);/.exec(readS2(shadowCss))?.[1];
const shadows = [...(shadowDecl ?? '').matchAll(/0 (\d+(?:px)?) (\d+px) light-dark\((#[0-9a-f]{8}), (#[0-9a-f]{8})\)/g)];
assert.equal(shadows.length, 3, 'S2 elevated popover shadow count');
for (const [index, [, offset, blur, light, dark]] of shadows.entries()) {
  const name = 'popover-shadow-' + index;
  const source = ['S2 ' + shadowCss + '#box-shadow[' + index + ']'];
  add(name + '-y', 'length', offset === '0' ? '0px' : offset, source);
  add(name + '-blur', 'length', blur, source);
  add(name + '-light', 'color', light, source);
  add(name + '-dark', 'color', dark, source);
}
const alertCss = 'dist/private/AlertDialog.css';
const icons = [...readS2(alertCss).matchAll(/--iconPrimary: light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/g)];
assert.equal(icons.length, 2, 'S2 error and warning icon colors');
for (const [index, [, light, dark]] of icons.entries()) {
  const name = index === 0 ? 'alert-error' : 'alert-warning';
  add(name + '-light', 'color', light, ['S2 src/AlertDialog.tsx#icon', 'S2 ' + alertCss]);
  add(name + '-dark', 'color', dark, ['S2 src/AlertDialog.tsx#icon', 'S2 ' + alertCss]);
}
const generated = [
  '// SPDX-License-Identifier: Apache-2.0',
  '// Generated by tools/generate-overlay-tokens.mjs. See docs/overlays-tokens.json.',
  'export global SpectrumOverlayTokens {',
  ...rows.map(row => '    out property <' + row.type + '> ' + row.property + ': ' + row.value + ';'),
  '}',
  ''
].join('\n');
for (const [path, value] of [
  ['ui/generated/overlay-tokens.slint', generated],
  ['docs/overlays-tokens.json', JSON.stringify({upstreams: {s2: pins.s2, tokens: pins.tokens}, rows}, null, 2) + '\n']
]) {
  const file = join(root, path);
  if (check) assert.equal(readFileSync(file, 'utf8').replaceAll('\r\n', '\n'), value, 'Stale ' + path);
  else writeFileSync(file, value);
}
