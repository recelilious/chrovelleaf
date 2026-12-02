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
  'Usage: node tools/generate-tables-tokens.mjs [--check] [upstreams-directory]');
const archives = resolve(args[0] ?? join(root, '.project-local'));
const pins = JSON.parse(readFileSync(join(root, 'research/upstreams.json'), 'utf8'));

function reader(folder) {
  const pin = pins[folder];
  const name = new URL(pin.tarball).pathname.split('/').at(-1);
  const input = readFileSync(join(archives, folder, name));
  assert.equal('sha512-' + createHash('sha512').update(input).digest('base64'), pin.integrity, name);
  return path => execFileSync('tar', ['-xzOf', '-', 'package/' + path], {
    input, encoding: 'utf8', windowsHide: true,
  }).replaceAll('\r\n', '\n');
}

const s2 = reader('s2');
const tokens = reader('tokens');
const table = s2('src/TableView.tsx');
const tree = s2('src/TreeView.tsx');
const treeCss = s2('dist/private/TreeView.css');
const palette = JSON.parse(tokens('src/color-palette.json'));
const aliases = JSON.parse(tokens('src/color-aliases.json'));
const definitions = [];
const add = (name, value, source, type = 'length') => definitions.push({name, value, source, type});
const s2Value = (pattern, file, source) => {
  const match = pattern.exec(file);
  assert(match, source);
  return Number(match[1]);
};

const densityBlocks = /const ROW_HEIGHTS = \{([\s\S]*?)\n\};/.exec(table)[1];
const headerBlock = /const DEFAULT_HEADER_HEIGHT = \{([\s\S]*?)\n\};/.exec(table)[1];
for (const [scale, upstream] of [['fine', 'medium'], ['coarse', 'large']]) {
  const value = new RegExp(upstream + ': (\\d+)');
  add('header-' + scale, s2Value(value, headerBlock, 'DEFAULT_HEADER_HEIGHT') + 'px', 'TableView.tsx DEFAULT_HEADER_HEIGHT');
  for (const density of ['compact', 'regular', 'spacious']) {
    const block = new RegExp(density + ': \\{([^}]+)').exec(densityBlocks)[1];
    add(density + '-' + scale, s2Value(value, block, density) + 'px', 'TableView.tsx ROW_HEIGHTS');
  }
}
add('tree-fine', s2Value(/rowHeight: scale === 'large' \? \d+ : (\d+)/, tree, 'tree row height') + 'px', 'TreeView.tsx Virtualizer');
add('tree-coarse', s2Value(/rowHeight: scale === 'large' \? (\d+) :/, tree, 'tree row height') + 'px', 'TreeView.tsx Virtualizer');
add('loader-height', s2Value(/loaderHeight: (\d+)/, table, 'table loader') + 'px', 'TableView.tsx Virtualizer');
add('table-radius', s2Value(/borderRadius: \{\s+default: '\[(\d+)px\]'/, table, 'table radius') + 'px', 'TableView.tsx table');
add('tree-indent', s2Value(/'--indent': \{\s+type: 'width',\s+value: (\d+)/, tree, 'tree indent') + 'px', 'TreeView.tsx treeViewWrapper');
add('tree-checkbox-inset', s2Value(/const treeCheckbox = style\(\{\s+gridArea: 'checkbox',\s+marginStart: (\d+)/,
  tree, 'tree checkbox inset') + 'px', 'TreeView.tsx treeCheckbox');
add('tree-chevron', s2Value(/height: (\d+),\s+width: \d+,\s+display: 'flex'/, tree.slice(tree.indexOf('const expandButton')), 'tree chevron') + 'px', 'TreeView.tsx expandButton');
add('cell-padding', s2Value(/paddingX: (\d+) \/\/ table-edge-to-content/, table, 'table padding') + 'px', 'TableView.tsx cellContent');
add('selection-fine', s2Value(/minWidth=\{scale === 'medium' \? (40) : \d+\}/, table, 'header selection') + 'px', 'TableView.tsx TableHeader');
add('selection-coarse', s2Value(/minWidth=\{scale === 'medium' \? 40 : (\d+)\}/, table, 'header selection') + 'px', 'TableView.tsx TableHeader');
add('chevron-motion', s2Value(/transition-duration: \.(\d+)s/, treeCss, 'chevron transition') * 10 + 'ms', 'TreeView.css transition-duration', 'duration');
assert(treeCss.includes('cubic-bezier(.45, 0, .4, 1)'));
const chevronFile = 'dist/private/S2_ChevronSize100.mjs';
const chevronSvg = 'packages/@react-spectrum/s2/ui-icons/S2_ChevronSize100.svg';
const chevron = s2(chevronFile);
const chevronMap = JSON.parse(s2(chevronFile + '.map'));
assert.deepEqual(chevronMap.sources, [chevronSvg]);
assert.equal(chevronMap.sourcesContent.length, 1);
const chevronBytes = Buffer.from(chevronMap.sourcesContent[0], 'utf8');
const chevronBlob = createHash('sha1').update(`blob ${chevronBytes.length}\0`).update(chevronBytes).digest('hex');
const artwork = JSON.parse(readFileSync(join(root, 'research/component-artwork.json'), 'utf8'));
for (const key of ['repository', 'commit', 'version', 'integrity']) {
  assert.equal(artwork[key], pins.s2[key], 'component artwork ' + key);
}
assert.deepEqual(artwork.modules['ui/generated/tables-tokens.slint'], [
  {origin: 'react-spectrum-s2', source: chevronSvg, blob: chevronBlob},
]);
assert(chevron.includes('viewBox: "0 0 10 10"'));
const chevronPath = /\bd: "([^"]+)"/.exec(chevron)[1];

// Slint's software renderer draws native paths but does not rotate its item tree.
// Normalize the pinned asset into absolute SVG commands so the coordinates can be animated.
function animatedPath(path) {
  const commands = [];
  let cursor = [0, 0];
  for (const [, command, values] of path.matchAll(/([MCcslLa])([^MCcslLa]*)/g)) {
    const upper = command.toUpperCase();
    const relative = command !== upper;
    const size = {M: 2, L: 2, S: 4, C: 6, A: 7}[upper];
    const args = values.match(/[-+]?(?:\d*\.\d+|\d+)/g).map(Number);
    assert.equal(args.length % size, 0, values);
    for (let index = 0; index < args.length; index += size) {
      const numbers = args.slice(index, index + size);
      const arc = upper === 'A' ? numbers.splice(0, 5) : [];
      if (arc.length) assert.equal(arc[0], arc[1]);
      const points = [];
      for (let i = 0; i < numbers.length; i += 2) {
        const point = numbers.slice(i, i + 2).map((value, axis) => +(value + (relative ? cursor[axis] : 0)).toFixed(6));
        points.push(point);
      }
      cursor = points.at(-1);
      commands.push([upper === 'M' && index > 0 ? 'L' : upper, ...arc,
        ...points.map(([x, y]) => '\\{root.rotate(' + x + ', ' + y + ')}')].join(' '));
    }
  }
  assert.equal(commands.length, 19, 'all chevron commands accounted for');
  return commands.join(' ') + ' Z';
}

function channels(key, theme) {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(palette[key].sets[theme].value);
  assert(match, key);
  return match.slice(1).map(Number);
}

function hex(rgb) {
  return '#' + rgb.map(value => Math.round(value).toString(16).padStart(2, '0')).join('');
}

const colors = [
  ['surface', 'gray-25'], ['header-fill', 'gray-75'], ['edge', 'gray-300'], ['footer', 'gray-200'],
  ['foreground', 'gray-800'], ['subdued', 'gray-700'], ['disabled-ink', 'gray-400'],
  ['focus', aliases['focus-indicator-color']?.value.slice(1, -1) ?? 'blue-800'],
  ['drop-ink', 'blue-800'],
];
const mixes = [
  ['neutral-hover', 'gray-900', 7], ['neutral-active', 'gray-900', 10],
  ['highlight', 'blue-900', 10], ['highlight-active', 'blue-900', 15],
  ['root-drop-row', 'blue-900', 17], ['root-drop-selected', 'blue-900', 28],
];
for (const theme of ['light', 'dark']) {
  for (const [name, token] of colors) {
    add(name + '-' + theme, hex(channels(token, theme)), 'Spectrum Tokens color-palette.json ' + token, 'color');
  }
  for (const [name, token, pct] of mixes) {
    assert(table.includes("colorMix('gray-25', '" + token + "', " + pct + ')'));
    const base = channels('gray-25', theme);
    const tint = channels(token, theme);
    add(name + '-' + theme, hex(base.map((channel, i) => (channel * (100 - pct) + tint[i] * pct) / 100)),
      'TableView.tsx sRGB mix of gray-25 with ' + pct + '% ' + token, 'color');
  }
}

const slint = [
  '// Generated by tools/generate-tables-tokens.mjs from research/upstreams.json.',
  '// Derived from Adobe Spectrum design data and React Spectrum 2.',
  '// Copyright 2024 Adobe. All rights reserved.',
  '// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream licenses and attribution.',
  '', 'export global TablesTokens {',
  ...definitions.map(({name, value, type}) => `    out property <${type}> ${name}: ${value};`),
  '}', '',
  'export component TablesChevron inherits Path {',
  '    in property <angle> angle;',
  '    viewbox-width: 10;',
  '    viewbox-height: 10;',
  '    commands: "' + animatedPath(chevronPath) + '";',
  '',
  '    pure function rotate(x: float, y: float) -> string {',
  '        let horizontal = 5 + (x - 5) * Math.cos(angle) - (y - 5) * Math.sin(angle);',
  '        let vertical = 5 + (x - 5) * Math.sin(angle) + (y - 5) * Math.cos(angle);',
  '        return "\\{horizontal} \\{vertical}";',
  '    }',
  '}', '',
].join('\n');
const mapping = [
  '# Table and tree token mapping', '',
  'Run `node tools/generate-tables-tokens.mjs [--check] [upstreams-directory]`.',
  'The command checks the package archives against [the upstream lock](../research/upstreams.json).',
  'Shared typography and scale come from the [shared tokens](token-mapping.md).', '',
  '| TablesTokens member | Slint value | Source |', '| --- | --- | --- |',
  ...definitions.map(({name, value, source}) => `| \`${name}\` | \`${value}\` | ${source} |`), '',
  '`TablesChevron` transforms the 10 × 10 path from `dist/private/S2_ChevronSize100.mjs`.',
  'The React Spectrum S2 Apache-2.0 license ships at `ui/generated/licenses/react-spectrum-s2.LICENSE`.', '',
].join('\n');
for (const [path, content] of [['ui/generated/tables-tokens.slint', slint], ['docs/tables-tokens.md', mapping]]) {
  const destination = join(root, path);
  if (check) assert.equal(readFileSync(destination, 'utf8').replaceAll('\r\n', '\n'), content, path);
  else writeFileSync(destination, content);
}
