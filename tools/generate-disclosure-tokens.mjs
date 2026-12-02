import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pins = JSON.parse(readFileSync(join(root, 'research/upstreams.json'), 'utf8'));
const inventory = JSON.parse(readFileSync(join(root, 'distribution-inventory.json'), 'utf8'));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert(args.length <= 1, 'Usage: node tools/generate-disclosure-tokens.mjs [--check] [upstreams-directory]');
const local = resolve(args[0] ?? join(root, '.project-local'));

function openPin(key) {
  const pin = pins[key];
  const archive = readFileSync(join(local, key, new URL(pin.tarball).pathname.split('/').at(-1)));
  assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), pin.integrity);
  return file => execFileSync('tar', ['-xzOf', '-', 'package/' + file],
    {input: archive, encoding: 'utf8', windowsHide: true}).replaceAll('\r\n', '\n');
}

const s2 = openPin('s2');
const tokens = openPin('tokens');
const disclosureSource = s2('src/Disclosure.tsx');
const disclosure = s2('dist/private/Disclosure.css');
const tabs = s2('dist/private/Tabs.css');
const chevron = s2('dist/private/Chevron.mjs');
const page = s2('page.css');
const rows = [];
const add = (type, key, value, source) => {
  assert(value !== undefined, source);
  rows.push(`    // ${source}\n    out property <${type}> ${key}: ${value};`);
};

function cssValue(css, selector, name) {
  return new RegExp(`\\.${selector} \\{[^}]*?\\b${name}: ([^;]+);`).exec(css)?.[1];
}

function twinColors(css, file, selector, property, name) {
  const value = cssValue(css, selector, property);
  const match = /^light-dark\((#[a-f0-9]+), (#[a-f0-9]+)\)$/.exec(value);
  assert(match, `${file} .${selector}`);
  for (const [index, theme] of ['light', 'dark'].entries()) {
    add('color', name + '-' + theme, match[index + 1], `${file} .${selector} ${property}`);
  }
}

const disclosureCss = 'Disclosure.css';
const tabsCss = 'Tabs.css';
for (const [selector, property, name] of [
  ['gabY4te182', 'background-color', 'disclosure-hover'],
  ['gnSjEFb182', 'background-color', 'disclosure-press'],
  ['po182', 'color', 'active-ink'],
  ['pp182', 'color', 'disabled-ink'],
  ['Oh182', 'outline-color', 'focus']
]) twinColors(disclosure, disclosureCss, selector, property, name);
for (const [selector, property, name] of [
  ['pv182', 'color', 'tab-subdued'],
  ['gH182', 'background-color', 'tab-indicator-disabled']
]) twinColors(tabs, tabsCss, selector, property, name);

const typography = JSON.parse(tokens('src/typography.json'));
for (const [theme, mode] of [['fine', 'desktop'], ['coarse', 'mobile']]) {
  const value = typography['font-size-100'].sets[mode].value;
  assert(page.includes('--s2-font-size-base: ' + parseFloat(value)));
  add('length', 'font-' + theme, value, 'src/typography.json#font-size-100 and S2 page.css');
}

for (const size of ['S', 'M', 'L', 'XL']) {
  const match = new RegExp(`\\b${size}: \\{\\s*density: \\{\\s*compact: (\\d+),\\s*regular: (\\d+),\\s*spacious: (\\d+)`).exec(disclosureSource);
  assert(match, size + ' disclosure minimum height');
  for (const [index, density] of ['compact', 'regular', 'spacious'].entries()) {
    add('length', `title-${size.toLowerCase()}-${density}`, match[index + 1] + 'px',
      `src/Disclosure.tsx buttonStyles.minHeight.${size}.${density}`);
  }
}

for (const [css, file, selector, property, name] of [
  [disclosure, disclosureCss, 'Tt182', 'padding-top', 'panel-top'],
  [disclosure, disclosureCss, 'Qf182', 'padding-bottom', 'panel-bottom'],
  [disclosure, disclosureCss, 'St182', 'padding-inline-start', 'panel-inset-s'],
  [disclosure, disclosureCss, 'SLabwmd182', 'padding-inline-start', 'panel-inset-m'],
  [disclosure, disclosureCss, 'Se182', 'padding-inline-start', 'panel-inset-l'],
  [disclosure, disclosureCss, 'Sz5EUbe182', 'padding-inline-start', 'panel-inset-xl'],
  [disclosure, disclosureCss, 'Ng182', 'min-width', 'disclosure-width'],
  [disclosure, disclosureCss, 'qb182', 'column-gap', 'header-gap'],
  [disclosure, disclosureCss, 'ob182', 'border-start-start-radius', 'disclosure-radius'],
  [tabs, tabsCss, 'Fz182', 'height', 'tab-height-regular'],
  [tabs, tabsCss, 'Fx182', 'height', 'tab-height-compact'],
  [tabs, tabsCss, 'qp182', 'column-gap', 'tab-gap-regular'],
  [tabs, tabsCss, 'qj182', 'column-gap', 'tab-gap-compact'],
  [tabs, tabsCss, 'ql182', 'column-gap', 'tab-gap-hidden-compact'],
  [tabs, tabsCss, 'Ix182', 'margin-inline-start', 'tab-list-start'],
  [tabs, tabsCss, 'Hz182', 'margin-inline-end', 'tab-list-end'],
  [tabs, tabsCss, 'FLvNfn182', 'height', 'tab-indicator-thickness'],
  [tabs, tabsCss, 'SssxDec182', 'padding-inline-start', 'tab-hidden-padding'],
  [tabs, tabsCss, 'Js182', 'margin-top', 'tab-panel-gap']
]) {
  const value = cssValue(css, selector, property);
  const length = /^([.\d]+)(px|rem)$/.exec(value) ?? /^calc\(([.\d]+)(rem) \* var\(--s2-scale\)\)$/.exec(value);
  assert(length, `${file} .${selector} ${property}`);
  add('length', name, Number(length[1]) * (length[2] === 'rem' ? 16 : 1) + 'px', `${file} .${selector} ${property}`);
}

for (const [css, file, duration, timing, name] of [
  [disclosure, disclosureCss, 'Xb182', '_2b182', 'disclosure'],
  [tabs, tabsCss, 'Xc182', '_2a182', 'indicator']
]) {
  const milliseconds = parseFloat(cssValue(css, duration, 'transition-duration')) * 1000;
  const easing = cssValue(css, timing, 'transition-timing-function');
  assert(Number.isFinite(milliseconds) && easing?.startsWith('cubic-bezier('));
  add('duration', name + '-duration', milliseconds + 'ms', `${file} .${duration}`);
  add('easing', name + '-easing', easing.replaceAll(/(?<!\d)\.(?=\d)/g, '0.'), `${file} .${timing}`);
}

// Resolve the pinned SVG's relative and shorthand commands. Slint can then
// animate the actual coordinates even on renderers without item rotation.
function rotatingPath(path, center) {
  const tokens = path.match(/[a-z]|[-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi);
  const counts = {M: 2, L: 2, C: 6, S: 4, A: 7};
  const format = n => Number(n.toFixed(6));
  const point = ([x, y], prefix = '') =>
    `${prefix}x: root.rotated-x(${format(x - center)}, ${format(y - center)}) + ${center}; ` +
    `${prefix}y: root.rotated-y(${format(x - center)}, ${format(y - center)}) + ${center};`;
  let position = [0, 0];
  let lastControl;
  let command;
  let index = 0;
  const elements = [];
  while (index < tokens.length) {
    if (/^[a-z]$/i.test(tokens[index])) command = tokens[index++];
    const kind = command?.toUpperCase();
    const count = counts[kind];
    assert(count && index + count <= tokens.length, 'Unexpected chevron path command ' + command);
    const args = tokens.slice(index, index += count).map(Number);
    assert(args.every(Number.isFinite), 'Unexpected chevron path coordinate');
    const relative = command === command.toLowerCase();
    const absolute = (offset) => [args[offset] + (relative ? position[0] : 0),
      args[offset + 1] + (relative ? position[1] : 0)];
    const end = absolute(count - 2);
    if (kind === 'M' || kind === 'L') {
      elements.push(`${kind === 'M' ? 'MoveTo' : 'LineTo'} { ${point(end)} }`);
      if (kind === 'M') command = relative ? 'l' : 'L';
    } else if (kind === 'A') {
      const [rx, ry, rotation, large, sweep] = args;
      assert(rx === ry && rotation === 0 && [0, 1].includes(large) && [0, 1].includes(sweep));
      elements.push(`ArcTo { radius-x: ${rx}; radius-y: ${ry}; large-arc: ${Boolean(large)}; sweep: ${Boolean(sweep)}; ${point(end)} }`);
    } else {
      const first = kind === 'C' ? absolute(0) :
        lastControl ? position.map((coordinate, i) => 2 * coordinate - lastControl[i]) : position;
      const second = absolute(count - 4);
      elements.push(`CubicTo { ${point(first, 'control-1-')} ${point(second, 'control-2-')} ${point(end)} }`);
      lastControl = second;
    }
    if (kind !== 'C' && kind !== 'S') lastControl = undefined;
    position = end;
  }
  elements.push('Close {}');
  return elements.map(element => '        ' + element).join('\n');
}

const glyphs = [];
const artwork = [];
for (const [size, glyph] of [['s', 75], ['m', 100], ['l', 200], ['xl', 300]]) {
  assert(chevron.includes(`S2_ChevronSize${glyph}.mjs`));
  const file = `dist/private/S2_ChevronSize${glyph}.mjs`;
  const source = s2(file);
  const map = JSON.parse(s2(file + '.map'));
  const svgPath = `packages/@react-spectrum/s2/ui-icons/S2_ChevronSize${glyph}.svg`;
  assert.deepEqual(map.sources, [svgPath]);
  assert.equal(map.sourcesContent.length, 1);
  const svg = Buffer.from(map.sourcesContent[0], 'utf8');
  const blob = createHash('sha1').update(`blob ${svg.length}\0`).update(svg).digest('hex');
  artwork.push({origin: 'react-spectrum-s2', source: svgPath, blob});
  const box = /viewBox: "0 0 (\d+) \1"/.exec(source)?.[1];
  const path = /\bd: "([^"]+)"/.exec(source)?.[1];
  assert(box && path, file);
  add('length', 'chevron-' + size + '-size', box + 'px', file + ' viewBox');
  glyphs.push(`    // ${file} path, rotated around the SVG viewport center.
    if root.size == ControlSize.${size}: Path {
        width: 100%;
        height: 100%;
        viewbox-width: ${box};
        viewbox-height: ${box};
        fill: root.foreground;
        fill-rule: nonzero;
${rotatingPath(path, Number(box) / 2)}
    }`);
}

assert.deepEqual(inventory.embeddedArtwork['ui/generated/disclosure-tokens.slint'], artwork);
const output = `// Generated by tools/generate-disclosure-tokens.mjs from research/upstreams.json.
// Derived from Adobe Spectrum design data and React Spectrum 2.
// Copyright 2024 Adobe. All rights reserved.
// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream licenses and attribution.

import { ControlSize } from "../types.slint";

export global SpectrumDisclosureTokens {
${rows.join('\n')}
}

export component DisclosureChevronArtwork inherits Rectangle {
    in property <ControlSize> size;
    in property <angle> angle;
    in property <color> foreground;
    private property <float> cosine: Math.cos(angle);
    private property <float> sine: Math.sin(angle);
    pure function rotated-x(x: float, y: float) -> float { return x * cosine - y * sine; }
    pure function rotated-y(x: float, y: float) -> float { return x * sine + y * cosine; }

${glyphs.join('\n\n')}
}
`;
const destination = join(root, 'ui/generated/disclosure-tokens.slint');
if (check) assert.equal(readFileSync(destination, 'utf8').replaceAll('\r\n', '\n'), output);
else writeFileSync(destination, output);
