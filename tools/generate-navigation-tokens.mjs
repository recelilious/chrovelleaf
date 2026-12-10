import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert(args.length <= 1 && !args[0]?.startsWith('-'),
  'Usage: node tools/generate-navigation-tokens.mjs [--check] [upstreams-directory]');
const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
  {cwd: root, encoding: 'utf8'}).trim();
const archiveDir = resolve(args[0] ?? join(common, '..', '.project-local'));
const pins = JSON.parse(readFileSync(join(root, 'research/upstreams.json'), 'utf8'));

function openArchive(kind) {
  const pin = pins[kind];
  const name = new URL(pin.tarball).pathname.split('/').at(-1);
  const input = readFileSync(join(archiveDir, kind, name));
  assert.equal('sha512-' + createHash('sha512').update(input).digest('base64'), pin.integrity, name);
  return file => execFileSync('tar', ['-xzOf', '-', 'package/' + file],
    {input, encoding: 'utf8', windowsHide: true}).replaceAll('\r\n', '\n');
}

const s2 = openArchive('s2');
const tokens = openArchive('tokens');
const palette = JSON.parse(tokens('src/color-palette.json'));
const aliases = JSON.parse(tokens('src/color-aliases.json'));
const breadcrumb = s2('src/Breadcrumbs.tsx');
const side = s2('src/SideNav.tsx');
const panel = s2('src/SideNavPanel.tsx');
const sideMotion = s2('src/SideNav.module.css');
const tags = s2('src/TagGroup.tsx');
const tagCss = s2('dist/private/TagGroup.css');
const rows = [];
function add(name, value, type, source) { rows.push({name, value, type, source}); }
function length(name, value, source) { add(name, value + 'px', 'length', source); }
function extract(source, pattern) {
  const value = Number(pattern.exec(source)?.[1]);
  assert(Number.isFinite(value), pattern.source);
  return value;
}

for (const [name, regex] of [['m', /M: size\((\d+)\), \/\/ breadcrumbs/], ['l', /L: size\((\d+)\) \/\/ breadcrumbs/]]) {
  length('breadcrumb-gap-' + name, extract(breadcrumb, regex), 'S2 Breadcrumbs.tsx wrapper');
}
const chevron = s2('dist/private/Chevron.mjs');
const chevronCss = s2('dist/private/Chevron.css');
for (const size of ['M', 'L']) {
  const selector = chevron.match(new RegExp(`props.size === "${size}"\\) rules \\+= ' (\\w+)'`))?.[1];
  assert(selector, size);
  const rem = extract(chevronCss, new RegExp(`\\.${selector} \\{\\s+width: calc\\(([.\\d]+)rem`));
  length('breadcrumb-chevron-' + size.toLowerCase(), 16 * rem, 'S2 Chevron.mjs and Chevron.css');
}
const theme = s2('style/spectrum-theme.ts');
const textToVisual = theme.match(/'text-to-visual': \{([^}]+)\}/)?.[1];
const fineTextGap = extract(textToVisual, /default: fontRelative\((\d+)\)/);
const [touchTextGap, touchBase] = textToVisual.match(/touch: fontRelative\((\d+), (\d+)\)/).slice(1).map(Number);
length('breadcrumb-chevron-gap', Number((16 * fineTextGap / 14).toFixed(4)), 'S2 spectrum-theme.ts text-to-visual');
length('breadcrumb-chevron-gap-coarse', Number((16 * touchTextGap / touchBase).toFixed(4)), 'S2 spectrum-theme.ts touch text-to-visual');
for (const [name, pattern] of [
  ['side-min-width', /default: (\d+),\n\s+isInSideNavPanel/],
  ['side-row-height', /const treeRow = style\(\{[^}]+minHeight: (\d+),/],
  ['side-indent', /'--indent': \{\n\s+type: 'width',\n\s+value: (\d+)/],
  ['side-marker-width', /height: 18,\n\s+width: '\[(\d+)px\]'/],
  ['side-marker-height', /height: (\d+),\n\s+width: '\[2px\]'/],
  ['side-section-gap', /marginTop: \{':not\(:first-child\)': (\d+)/],
  ['side-heading-height', /paddingStart: 'edge-to-text',\n\s+marginBottom: '\[8px\]',\n\s+height: (\d+)/],
]) length(name, extract(side, pattern), 'S2 SideNav.tsx');
length('panel-rail', extract(panel, /'--collapsedWidth': \{\n\s+type: 'width',\n\s+value: (\d+)/), 'S2 SideNavPanel.tsx');
const panelDuration = extract(panel, /ANIMATION_DURATION = (\d+)/);
add('panel-duration', panelDuration + 'ms', 'duration', 'S2 SideNavPanel.tsx');
add('panel-expand-fallback', (panelDuration + extract(panel, /setTimeout\(expand, ANIMATION_DURATION \+ (\d+)/)) + 'ms',
  'duration', 'S2 SideNavPanel.tsx expand fallback');
add('side-reveal-duration', extract(sideMotion, /::view-transition-group\(\.side-nav-header\)\s*\{\s*animation-duration: (\d+)ms/) + 'ms',
  'duration', 'S2 SideNav.module.css view transition groups');
const headerReveal = sideMotion.match(/::view-transition-new\(\.side-nav-header\)\s*\{([^}]+)\}/g)?.at(-1);
add('side-heading-reveal-duration', extract(headerReveal, /animation-duration: (\d+)ms/) + 'ms',
  'duration', 'S2 SideNav.module.css expanding header');
add('side-heading-reveal-delay', extract(headerReveal, /animation-delay: (\d+)ms/) + 'ms',
  'duration', 'S2 SideNav.module.css expanding header');
length('tag-margin', extract(tags, /margin: (\d+),\n\s+cursor:/), 'S2 TagGroup.tsx');
const tagRadiusRem = extract(tagCss, /--radius: (\.[\d]+)rem;/);
length('tag-radius', 16 * tagRadiusRem, 'S2 TagGroup.css control radius');
assert(tagCss.includes('padding-inline-start: calc(var(--F, var(--M)) * 3 / 8)'));
assert.equal(aliases['neutral-subdued-content-color-default'].value, '{gray-700}');
assert.equal(aliases['neutral-content-color-default'].value, '{gray-800}');

for (const [name, keys] of Object.entries({
  ink: ['gray-800'], subdued: ['gray-700'], label: ['gray-600'], disabled: ['gray-400'],
  idle: ['gray-100'], hover: ['gray-200'], unselected: ['gray-25'],
  accent: ['blue-900', 'blue-700'], 'accent-hover': ['blue-1000', 'blue-600'],
})) {
  for (const [index, theme] of ['light', 'dark'].entries()) {
    const token = keys[index] ?? keys[0];
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(palette[token].sets[theme].value);
    assert(rgb, token);
    const value = '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
    add(name + '-' + theme, value, 'color', `Tokens src/color-palette.json#${token}[${theme}]`);
  }
}

const slint = [
  '// Generated by tools/generate-navigation-tokens.mjs from research/upstreams.json.',
  '// Derived from Adobe Spectrum design data and React Spectrum 2.',
  '// SPDX-License-Identifier: Apache-2.0. See licenses/ for the upstream license.',
  '', 'export global NavigationTokens {',
  ...rows.map(row => `    out property <${row.type}> ${row.name}: ${row.value};`), '}', '',
].join('\n');
const mapping = [
  '# Navigation token mapping', '',
  'Run `node tools/generate-navigation-tokens.mjs [--check] [upstreams-directory]`.',
  'The archive digests are checked against [the lock](../research/upstreams.json).',
  'The controls use the [shared button metrics](button-contract.md) for scaled fonts, heights and the focus ring.',
  '', '| Member | Value | Source |', '| --- | --- | --- |',
  ...rows.map(row => `| \`${row.name}\` | \`${row.value}\` | ${row.source} |`), '',
].join('\n');
for (const [file, expected] of [['ui/generated/navigation-tokens.slint', slint], ['docs/navigation-tokens.md', mapping]]) {
  if (check) assert.equal(readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n'), expected, file);
  else writeFileSync(join(root, file), expected);
}
console.log(check ? 'Navigation tokens match the pinned archives.' : 'Generated navigation tokens.');
