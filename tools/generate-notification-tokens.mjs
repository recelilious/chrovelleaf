import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert(args.length <= 1, 'Usage: node tools/generate-notification-tokens.mjs [--check] [upstreams-directory]');
const cache = resolve(args[0] ?? join(root, '.project-local'));
const json = async file => JSON.parse(await readFile(join(root, file), 'utf8'));
const {s2, tokens} = await json('research/upstreams.json');
const {workflow} = await json('research/artwork-sources.json');
const iconLock = await json('research/notifications-artwork.json');

async function archive(key, pin) {
  const bytes = await readFile(join(cache, key, new URL(pin.tarball).pathname.split('/').at(-1)));
  assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), pin.integrity, pin.name);
  return file => execFileSync('tar', ['-xzOf', '-', 'package/' + file], {
    input: bytes, encoding: 'utf8', windowsHide: true
  }).replaceAll('\r\n', '\n');
}

const [readS2, readTokens] = await Promise.all([archive('s2', s2), archive('tokens', tokens)]);
const inline = readS2('dist/private/InlineAlert.css');
const toast = readS2('dist/private/Toast.css');
const page = readS2('page.css');
const motion = readS2('src/Toast.module.css');
const toastSource = readS2('src/Toast.tsx');
const palette = JSON.parse(readTokens('src/color-palette.json'));
const legacyToast = JSON.parse(readTokens('src/toast.json'));
const layout = JSON.parse(readTokens('src/layout.json'));

function declaration(css, selector, property) {
  const escaped = selector.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
  const rule = new RegExp('\\.' + escaped + ' \\{([^}]+)\\}').exec(css)?.[1];
  const value = new RegExp('^\\s*' + property + ':\\s*([^;]+);', 'm').exec(rule ?? '')?.[1];
  assert(value, selector + ' ' + property);
  return value;
}

function rgb(value) {
  const channels = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
  assert(channels, value);
  return '#' + channels.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
}

function color(value) {
  assert(/^#[0-9a-f]{3,8}$/.test(value), value);
  return value.length === 4 ? '#' + [...value.slice(1)].map(channel => channel.repeat(2)).join('') : value;
}

function colorPair(css, selector, property, paletteName) {
  const values = /^light-dark\((#[0-9a-f]+), (#[0-9a-f]+)\)$/.exec(declaration(css, selector, property));
  assert(values, selector + ' ' + property);
  const pair = values.slice(1).map(color);
  if (paletteName) {
    assert.deepEqual(pair, ['light', 'dark'].map(theme => rgb(palette[paletteName].sets[theme].value)), paletteName);
  }
  return pair;
}

const roles = [
  ['focus-ring', 'Oh182', 'outline-color'],
  ['border-neutral', 'iy182', 'border-color', 'gray-700'],
  ['border-info', 'ix182', 'border-color', 'blue-800'],
  ['border-positive', 'il182', 'border-color', 'green-700'],
  ['border-notice', 'is182', 'border-color', 'orange-700'],
  ['border-negative', 'it182', 'border-color', 'red-800'],
  ['surface', 'gX182', 'background-color', 'gray-25'],
  ['subtle-neutral', 'gI182', 'background-color'],
  ['subtle-info', 'gG182', 'background-color'],
  ['subtle-positive', 'gA182', 'background-color'],
  ['subtle-notice', 'gV182', 'background-color'],
  ['subtle-negative', 'gU182', 'background-color'],
  ['bold-neutral', 'g6182', 'background-color'],
  ['bold-info', 'g2182', 'background-color'],
  ['bold-positive', 'g1182', 'background-color'],
  ['bold-notice', 'gQ182', 'background-color'],
  ['bold-negative', 'gB182', 'background-color'],
  ['icon-info', '-_8sjo0b-tu182', '--iconPrimary'],
  ['icon-positive', '-_8sjo0b-tt182', '--iconPrimary'],
  ['icon-notice', '-_8sjo0b-tm182', '--iconPrimary'],
  ['icon-negative', '-_8sjo0b-tq182', '--iconPrimary'],
  ['title', 'po182', 'color'],
  ['body', 'pt182', 'color']
];
const properties = roles.map(([name, selector, property, paletteName]) => {
  const [light, dark] = colorPair(inline, selector, property, paletteName);
  if (name.startsWith('bold-') && name !== 'bold-notice') {
    assert.deepEqual([light, dark], colorPair(toast, selector, property), name);
  }
  return '    // InlineAlert.css .' + selector + ' ' + property +
    (paletteName ? ' · color-palette.json ' + paletteName : '') +
    '\n    public pure function ' + name + '(dark: bool) -> color { return dark ? ' + dark + ' : ' + light + '; }';
});

function pixels(value) {
  const amount = /^([\d.]+)(px|rem)$/.exec(value);
  assert(amount, value);
  return Number(amount[1]) * (amount[2] === 'rem' ? 16 : 1);
}

function remScale(selector, property) {
  const value = /^calc\(([\d.]+rem) \* var\(--s2-scale\)\)$/.exec(declaration(toast, selector, property));
  assert(value, selector);
  return pixels(value[1]);
}

function add(name, value, source, unit = 'px') {
  assert(Number.isFinite(value), name);
  properties.push('    // ' + source + '\n    out property <' + (unit === 'ms' ? 'duration' : 'length') +
    '> ' + name + ': ' + value + unit + ';');
}

for (const [name, css, selector, property] of [
  ['radius', inline, 'oc182', 'border-start-start-radius'],
  ['alert-padding', inline, 'Th182', 'padding-top'],
  ['alert-border', inline, '_kc182', 'border-top-width'],
  ['focus-width', inline, '_Mc182', 'outline-width'],
  ['focus-offset', inline, '_Kd182', 'outline-offset'],
  ['edge', toast, 'Wu182', 'top'],
  ['toast-padding-start', toast, 'Sf182', 'padding-inline-start'],
  ['toast-padding-end', toast, 'Rt182', 'padding-inline-end'],
  ['toast-padding-vertical', toast, 'Te182', 'padding-top'],
  ['toast-gap', toast, 'ql182', 'column-gap']
]) {
  add(name, pixels(declaration(css, selector, property)),
    (css === inline ? 'InlineAlert.css .' : 'Toast.css .') + selector + ' ' + property);
}
const listGap = /const toastList = style\(\{[\s\S]*?\n  gap: (\d+),/.exec(toastSource)?.[1];
assert(listGap);
add('stack-gap', Number(listGap), 'Toast.tsx toastList.gap');
const bodyGap = /const toastBody = style\(\{[\s\S]*?columnGap: (\d+)/.exec(toastSource)?.[1];
const expandMargins = /marginInlineStart: variant === 'neutral' \? (-?\d+) : (\d+)/.exec(toastSource);
const perspective = /perspective: (\d+),/.exec(toastSource)?.[1];
const origins = /let origin = isHovered \? (\d+) : (\d+)/.exec(toastSource);
const depth = /\(-(\d+) \* index\) \/ 16/.exec(toastSource)?.[1];
assert(expandMargins && origins);
add('toast-body-gap', Number(bodyGap), 'Toast.tsx toastBody.columnGap');
add('show-all-neutral-margin', Number(expandMargins[1]), 'Toast.tsx Show all neutral leading margin');
add('show-all-severity-margin', Number(expandMargins[2]), 'Toast.tsx Show all severity leading margin');
add('stack-perspective', Number(perspective), 'Toast.tsx SpectrumToastList perspective');
add('stack-perspective-rest', Number(origins[2]), 'Toast.tsx SpectrumToastList default perspective origin');
add('stack-perspective-hover', Number(origins[1]), 'Toast.tsx SpectrumToastList hovered perspective origin');
add('stack-z-step', Number(depth), 'Toast.tsx SpectrumToast background translation');
add('toast-content-gap', pixels(declaration(toast, 'qe182', 'column-gap')), 'Toast.css .qe182 column-gap');
const activeHeight = remScale('Mj182', 'min-height');
const activeWidth = remScale('-Zn3gsb-L0uB6Qb182', '--maxWidth');
assert.equal(activeHeight + 'px', layout['banner-minimum-height'].sets.desktop.value);
assert.equal(activeWidth + 'px', legacyToast['toast-maximum-width'].sets.desktop.value);
const scales = [...page.matchAll(/--s2-scale: ([\d.]+);/g)].map(match => Number(match[1]));
const fontSizes = [...page.matchAll(/--s2-font-size-base: ([\d.]+);/g)].map(match => Number(match[1]));
assert.equal(scales.length, 2);
assert.equal(fontSizes.length, 2);
for (const [i, density] of ['fine', 'coarse'].entries()) {
  add('toast-height-' + density, activeHeight * scales[i], 'Toast.css .Mj182 × page.css --s2-scale');
  add('toast-max-width-' + density, activeWidth * scales[i], 'Toast.css .-Zn3gsb-L0uB6Qb182 × page.css --s2-scale');
  add('font-' + density, fontSizes[i], 'page.css --s2-font-size-base');
}
const duration = Number(/&::view-transition-group\(\*\) \{\s*animation-duration: (\d+)ms/.exec(motion)?.[1]);
const slide = Number(/--slideY: calc\(100% \+ (\d+)px\)/.exec(motion)?.[1]);
add('transition-duration', duration, 'Toast.module.css view-transition-group(*)', 'ms');
for (const [phase, css] of [['expand', 'toast-expand'], ['collapse', 'toast-collapse']]) {
  const scoped = motion.slice(motion.indexOf('html.' + css + ',\nhtml:active-view-transition-type'));
  const button = /^html\.[^\n]+\n[^\n]+\n\s*&::view-transition-group\(toast-expand\) \{\s*animation-duration: (\d+)ms/.exec(scoped);
  add('show-all-' + phase + '-duration', Number(button?.[1]),
    'Toast.module.css ' + css + ' view-transition-group(toast-expand)', 'ms');
}
add('slide-inset', slide, 'Toast.module.css --slideY');
const scrim = color(declaration(toast, 'g8182', 'background-color'));
properties.push('    // Toast.css backdrop from transparent-black-500.\n    out property <color> scrim: ' + scrim + ';');

function blobHash(bytes) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}

async function blob(label, repository, revision, path, expected) {
  const file = join(cache, 'notifications', 'upstream', label + '-' + path.split('/').at(-1));
  let bytes = await readFile(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!bytes) {
    const response = await fetch('https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + path,
      {signal: AbortSignal.timeout(20000)});
    assert(response.ok, String(response.status) + ' ' + path);
    bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(blobHash(bytes), expected, path);
    await mkdir(dirname(file), {recursive: true});
    await writeFile(file, bytes);
  }
  assert.equal(blobHash(bytes), expected, path);
  return bytes;
}

const artwork = await Promise.all(Object.entries(iconLock).map(async ([name, hash]) => {
  const file = 'S2_Icon_' + name + '_20_N.svg';
  const [licensed, referenced] = await Promise.all([
    blob('workflow', workflow.repository, workflow.commit, 'icons/assets/svg/' + file, hash),
    blob('s2', new URL(s2.repository).pathname.slice(1), s2.commit,
      'packages/@react-spectrum/s2/s2wf-icons/' + file, hash)
  ]);
  assert.deepEqual(licensed, referenced);
  const source = licensed.toString('utf8');
  assert.match(source, /viewBox="0 0 20 20"/);
  const paths = [...source.matchAll(/<path\s+d="([^"]+)"\s+fill="var\(--iconPrimary, #222\)"(?:\s+stroke-width="0")?\s*\/>/g)];
  assert(paths.length && paths.length === [...source.matchAll(/<path/g)].length, file);
  const kind = name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
  const elements = paths.map(([, path]) => [
    '        Path {',
    '            width: 100%; height: 100%;',
    '            fill: root.foreground; fill-rule: nonzero;',
    '            viewbox-width: 20; viewbox-height: 20;',
    '            commands: ' + JSON.stringify(path) + ';',
    '        }'
  ].join('\n')).join('\n');
  return {kind, element: '    // ' + file + '\n    if root.kind == NotificationGlyphKind.' + kind +
    ': Rectangle {\n        width: 100%; height: 100%;\n' + elements + '\n    }'};
}));

const file = join(root, 'ui', 'generated', 'notification-tokens.slint');
const result = [
  '// Generated by tools/generate-notification-tokens.mjs.',
  '// Spectrum 2 artwork and token attribution: docs/notifications.md and ui/generated/licenses/.',
  '',
  'export global NotificationTokens {',
  ...properties,
  '}', '',
  'export enum NotificationGlyphKind { ' + artwork.map(({kind}) => kind).join(', ') + ' }',
  'export component NotificationGlyph inherits Rectangle {',
  '    in property <NotificationGlyphKind> kind;',
  '    in property <color> foreground;',
  '    width: 20px; height: 20px;',
  ...artwork.map(({element}) => element),
  '}', ''
].join('\n');
if (check) {
  assert.equal((await readFile(file, 'utf8')).replaceAll('\r\n', '\n'), result);
} else {
  await writeFile(file, result);
}
console.log('Verified Spectrum notification sources and ' + (check ? 'checked' : 'generated') + ' Slint tokens.');
