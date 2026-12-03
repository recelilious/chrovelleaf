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
assert(args.length <= 1, 'Usage: node tools/generate-menus-tokens.mjs [--check] [upstreams-directory]');
const archives = resolve(args[0] ?? join(root, '.project-local'));

function openArchive(folder) {
  const pin = pins[folder];
  const name = new URL(pin.tarball).pathname.split('/').at(-1);
  const archive = readFileSync(join(archives, folder, name));
  assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), pin.integrity, name);
  return member => execFileSync('tar', ['-xzOf', '-', 'package/' + member], {
    input: archive, encoding: 'utf8', windowsHide: true,
  }).replaceAll('\r\n', '\n');
}

const s2 = openArchive('s2');
const tokens = openArchive('tokens');
const menu = s2('src/Menu.tsx');
const combo = s2('src/ComboBox.tsx');
const picker = s2('src/Picker.tsx');
const styles = s2('src/style-utils.ts');
const action = s2('src/ActionMenu.tsx');
const more = s2('icons/More.mjs');
const moreMap = JSON.parse(s2('icons/More.mjs.map'));
const artwork = JSON.parse(readFileSync(join(root, 'research/component-artwork.json'), 'utf8'));
const [overflow] = artwork.modules['ui/menus/trigger.slint'];
assert.equal(overflow.origin, 'react-spectrum-s2');
assert.deepEqual(moreMap.sources, [overflow.source]);
const svg = Buffer.from(moreMap.sourcesContent[0]);
assert.equal(createHash('sha1').update(`blob ${svg.length}\0`).update(svg).digest('hex'), overflow.blob);
const localization = s2('dist/private/intl/en-US.mjs');
const medium = styles.split('const controlSizeM = {')[1].split('} as const')[0];
const page = s2('page.css');
const typography = JSON.parse(tokens('src/typography.json'));
const palette = JSON.parse(tokens('src/color-palette.json'));
const spectrumTheme = s2('style/spectrum-theme.ts');

const sizes = [['xs', 'XS', -2], ['s', 'S', -1], ['m', 'default', 0], ['l', 'L', 1], ['xl', 'XL', 2]];
const output = [];
const matrix = [];
function add(name, type, value, source) {
  assert(value !== undefined && !String(value).includes('NaN'), name);
  output.push(`    out property <${type}> ${name}: ${value};`);
  matrix.push(`| \`${name}\` | \`${value}\` | ${source} |`);
}

const densityScales = [...page.matchAll(/--s2-scale:\s*([\d.]+);/g)].map(match => Number(match[1]));
assert.deepEqual(densityScales, [1, 1.25]);
const separator = combo.split('const separatorWrapper = style({')[1].split('const avatar')[0];
const separatorHeight = Number(separator.match(/height: (\d+),/)?.[1]);
add('section-divider-thickness', 'length', separator.match(/height: '\[(\d+px)\]'/)?.[1],
  'S2 `src/ComboBox.tsx#dividerStyle`');
const edgeRatio = spectrumTheme.match(/baseSpacing\[height\]\} \* (\d+) \/ (\d+)/);
add('section-divider-inset-ratio', 'float', Number(edgeRatio?.[1]) / Number(edgeRatio?.[2]),
  'S2 `style/spectrum-theme.ts#edgeToText`');
const lineHeight = Object.fromEntries([...spectrumTheme.matchAll(/const ((?:min|max)Font(?:Scale|Size)) = ([\d.]+);/g)]
  .map(([, name, value]) => [name, Number(value)]));
const lineStep = Number(spectrumTheme.match(/const lineHeightCalc = .*\), (\d+)px\)`/)?.[1]);
assert(styles.includes("value: centerPadding('var(--field-height)')"));
for (const [index, density] of ['fine', 'coarse'].entries()) {
  const base = parseFloat(typography['font-size-100'].sets[index ? 'mobile' : 'desktop'].value);
  add(`section-gap-${density}`, 'length', separatorHeight * densityScales[index] + 'px',
    'S2 `src/ComboBox.tsx#separatorWrapper`, `page.css`');
  for (const [name, key, factor] of sizes) {
    const value = Number(new RegExp('\\b' + key + ': (\\d+)').exec(medium)?.[1]);
    const unroundedFont = base * 1.125 ** factor;
    const font = Math.round(unroundedFont);
    add(`height-${name}-${density}`, 'length', value * densityScales[index] + 'px', 'S2 `src/style-utils.ts#controlSizeM`, `page.css`');
    add(`font-${name}-${density}`, 'length', font + 'px', 'Tokens `src/typography.json#font-size-100`, S2 `src/style-utils.ts`');
    if (name !== 'xs') {
      const {minFontScale, maxFontScale, minFontSize, maxFontSize} = lineHeight;
      const mix = (Math.min(maxFontSize, unroundedFont) - minFontSize) / (maxFontSize - minFontSize);
      const line = lineStep * Math.round(font * (minFontScale + (1 - mix) * (maxFontScale - minFontScale)) / lineStep);
      add(`label-line-${name}-${density}`, 'length', line + 'px', 'S2 `style/spectrum-theme.ts#lineHeightCalc`');
    }
  }
}

for (const [name, token] of Object.entries({
  'resting': 'gray-100', 'active': 'gray-200', 'foreground': 'gray-800',
  'disabled': 'gray-500', 'subdued': 'gray-700', 'outline': 'blue-800',
  'invalid': 'red-800', 'border': 'gray-400',
})) {
  for (const theme of ['light', 'dark']) {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(palette[token].sets[theme].value);
    add(`${name}-${theme}`, 'color', '#' + rgb.slice(1).map(value => Number(value).toString(16).padStart(2, '0')).join(''),
      `Tokens \`src/color-palette.json#${token}\``);
  }
}

const optionOffsets = content => [...content.matchAll(/menuOffset = (\d+);/g)].map(match => Number(match[1]));
const offsets = optionOffsets(picker);
assert.equal(offsets.length, 4);
assert.deepEqual(optionOffsets(combo), offsets);
for (const [index, [size]] of sizes.slice(1).entries()) {
  add(`option-offset-${size}`, 'length', offsets[index] + 'px', 'S2 `src/Picker.tsx#menuOffset`, `src/ComboBox.tsx#menuOffset`');
}
add('menu-padding', 'length', menu.match(/padding:\s*\{\s*isPopover:\s*\{\s*default: (\d+)/)?.[1] + 'px', 'S2 `src/Menu.tsx#menu`');
add('maximum-menu-width', 'length', menu.match(/maxWidth:\s*\{\s*isPopover: (\d+)/)?.[1] + 'px', 'S2 `src/Menu.tsx#menu`');
add('menu-offset', 'length', menu.match(/contextMenu' \? 0 : (\d+)/)?.[1] + 'px', 'S2 `src/Menu.tsx#MenuTrigger`');
const submenu = menu.match(/offset: (-?\d+), crossOffset: (-?\d+), placement: 'end top'/);
add('submenu-offset', 'length', submenu?.[1] + 'px', 'S2 `src/Menu.tsx#SubmenuTrigger`');
add('submenu-cross-offset', 'length', submenu?.[2] + 'px', 'S2 `src/Menu.tsx#SubmenuTrigger`');
add('loading-delay', 'duration', combo.match(/setShowLoading\(true\);\s*\}, (\d+)/)?.[1] + 'ms', 'S2 `src/ComboBox.tsx#showLoading`');

assert(action.includes('<MoreIcon />') && more.includes('viewBox: "0 0 20 20"'));
for (const [name, key] of [['more-actions', 'menu.moreActions'], ['picker-placeholder', 'picker.placeholder'],
  ['unavailable', 'menu.unavailable'], ['no-results', 'menu.noResults'], ['loading', 'menu.loading']]) {
  const text = localization.split(`"${key}": \``)[1]?.split('`')[0];
  assert(text, key);
  add(name, 'string', JSON.stringify(text), `S2 \`dist/private/intl/en-US.mjs#${key}\``);
}

const generated = new Map([
  ['ui/generated/menus-tokens.slint', [
    '// Generated by tools/generate-menus-tokens.mjs from research/upstreams.json.',
    '// Copyright Adobe. SPDX-License-Identifier: Apache-2.0. See licenses/.',
    '', 'export global SpectrumMenuTokens {', ...output, '}', '',
  ].join('\n')],
  ['docs/menus-tokens.md', [
    '# Menu and picker token mapping', '',
    'Run `node tools/generate-menus-tokens.mjs [--check] [upstreams-directory]`.', '',
    '| Parameter | Value | Source |', '| --- | --- | --- |', ...matrix, '',
  ].join('\n')],
]);
for (const [path, content] of generated) {
  if (check) assert.equal(readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n'), content, path);
  else writeFileSync(join(root, path), content);
}
