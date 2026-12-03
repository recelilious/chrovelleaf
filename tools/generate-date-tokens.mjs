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
assert(args.length <= 1, 'Usage: node tools/generate-date-tokens.mjs [--check] [upstreams-directory]');
const upstreams = resolve(args[0] ?? join(root, '.project-local'));

function archive(key) {
  const pin = pins[key];
  const name = new URL(pin.tarball).pathname.split('/').at(-1);
  const input = readFileSync(join(upstreams, key, name));
  assert.equal('sha512-' + createHash('sha512').update(input).digest('base64'), pin.integrity, name);
  return member => execFileSync('tar', ['-xzOf', '-', 'package/' + member], {
    input, encoding: 'utf8', windowsHide: true,
  });
}

const s2 = archive('s2');
const tokens = archive('tokens');
const calendar = s2('src/Calendar.tsx');
const calendarCss = s2('dist/private/Calendar.css');
const dateField = s2('src/DateField.tsx');
const picker = s2('src/DatePicker.tsx');
const rangePicker = s2('src/DateRangePicker.tsx');
const page = s2('page.css');
const palette = JSON.parse(tokens('src/color-palette.json'));
const aliases = JSON.parse(tokens('src/color-aliases.json'));
const title = JSON.parse(tokens('src/title.json'));
const typography = JSON.parse(tokens('src/typography.json'));
const rows = [];

function number(name, source, pattern, file, unit = 'px', type = 'length') {
  const match = pattern.exec(source);
  assert(match, name);
  rows.push([name, type, `${Number(match[1])}${unit}`, file]);
}

number('cell-size', calendar, /'--cell-max-width': \{\s*type: 'width',\s*value: (\d+)/, 'S2 Calendar.tsx calendarStyles');
number('cell-inline-padding', calendar, /'--cell-gap': \{\s*type: 'paddingStart',\s*value: (\d+)/, 'S2 Calendar.tsx calendarStyles');
number('cell-block-padding', calendar, /const cellStyles[\s\S]*?paddingTop: \{\s*default: (\d+)/, 'S2 Calendar.tsx cellStyles');
number('calendar-gap', calendar, /flexDirection: 'column',\s*gap: (\d+)/, 'S2 Calendar.tsx calendarStyles');
number('weekday-gap', calendar, /paddingBottom: (\d+)\s*\}\);\s*\s*const cellStyles/, 'S2 Calendar.tsx weekdayStyles');
number('today-size', calendar, /const todayStyles[\s\S]*?width: (\d+)/, 'S2 Calendar.tsx todayStyles');
number('focus-width', calendarCss, /outline-width: (\d+)px/, 'S2 Calendar.css');
const duration = /transition-duration: (\.\d+)s/.exec(calendarCss);
const easing = /transition-timing-function: (cubic-bezier\([\d., ]+\))/.exec(calendarCss);
assert(duration && easing);
rows.push(['cell-transition', 'duration', `${Number(duration[1]) * 1000}ms`, 'S2 Calendar.css']);
rows.push(['cell-easing', 'easing', easing[1].replace(/(^|[ ,(])\./g, '$10.'), 'S2 Calendar.css']);
number('coarse-scale', page, /--s2-scale:\s*(1\.\d+)/, 'S2 page.css', '', 'float');
number('segment-radius', dateField, /borderRadius: '\[(\d+)px\]'/, 'S2 DateField.tsx dateSegment');
number('segment-inline-padding', dateField, /paddingX: \{\s*default: (\d+),\s*isPunctuation: 0/, 'S2 DateField.tsx dateSegment');
number('segment-block-padding', dateField, /paddingY: (\d+)/, 'S2 DateField.tsx dateSegment');
number('popup-inline-padding', picker, /paddingX: (\d+)/, 'S2 DatePicker.tsx CalendarPopover');
number('popup-block-padding', picker, /paddingY: (\d+)/, 'S2 DatePicker.tsx CalendarPopover');
number('popup-time-inline-gap', rangePicker, /showTimeField && \([\s\S]*?gap: (\d+)/, 'S2 DateRangePicker.tsx time row');
number('popup-range-time-block-gap', rangePicker, /showTimeField && \([\s\S]*?marginTop: (\d+)/, 'S2 DateRangePicker.tsx time row');

const triggerSizes = /width: \{\s*size: \{\s*S: (\d+),\s*M: (\d+),\s*L: (\d+),\s*XL: (\d+)/.exec(picker);
assert(triggerSizes, 'Date picker trigger sizes');
for (const [index, size] of ['s', 'm', 'l', 'xl'].entries()) {
  rows.push([`trigger-size-${size}`, 'length', `${triggerSizes[index + 1]}px`, 'S2 DatePicker.tsx inputButton']);
}

for (const [slot, token] of [['heading', 'title-size-l'], ['weekday', 'title-size-s']]) {
  const size = title[token].value.replace(/[{}]/g, '');
  for (const [density, platform] of [['fine', 'desktop'], ['coarse', 'mobile']]) {
    rows.push([`${slot}-font-${density}`, 'length', typography[size].sets[platform].value,
      `S2 Calendar.tsx; Spectrum Tokens ${token} → ${size} (${platform})`]);
  }
}

function color(name, light, dark = light) {
  for (const [theme, input] of [['light', light], ['dark', dark]]) {
    const alias = aliases[input];
    const key = (alias?.sets?.[theme]?.value ?? alias?.value)?.replace(/[{}]/g, '') ?? input;
    const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(palette[key]?.sets[theme].value);
    assert(channels, `${input} ${key} ${theme}`);
    const value = '#' + channels.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
    rows.push([`${name}-${theme}`, 'color', value, `Spectrum Tokens ${input} → ${key} (${theme})`]);
  }
}

color('focus', 'blue-800');
color('hover', 'gray-100');
color('trigger-open', 'gray-200');
color('trigger-pressed', 'gray-300');
color('selected', 'blue-900', 'blue-700');
color('selected-hot', 'blue-1000', 'blue-600');
color('range', 'blue-subtle-background-color-default');
color('range-hover', 'blue-500');
color('invalid', 'red-900', 'red-700');
color('invalid-hot', 'red-1000', 'red-600');
color('invalid-range', 'red-subtle-background-color-default');
color('text', 'neutral-content-color-default');
color('heading', 'gray-900');
color('subdued', 'neutral-subdued-content-color-default');
color('disabled', 'disabled-content-color');

const slint = [
  '// Generated by tools/generate-date-tokens.mjs from research/upstreams.json.',
  '// Derived from Adobe Spectrum design data and React Spectrum 2.',
  '// Copyright 2024 Adobe. All rights reserved.',
  '// SPDX-License-Identifier: Apache-2.0. See licenses/ for upstream attribution.',
  '', 'export global DateTokens {',
  ...rows.map(([name, type, value]) => `    out property <${type}> ${name}: ${value};`), '}', '',
].join('\n');
const mapping = [
  '# Date token mapping', '',
  'Run `node tools/generate-date-tokens.mjs [--check] [upstreams-directory]`.',
  'The generator verifies both archives against [the lock](../research/upstreams.json).',
  'Color mappings follow `cellInnerStyles`, `todayStyles`, `dateSegment` and the shared neutral palette.',
  '', '| DateTokens member | Value | Source |', '| --- | --- | --- |',
  ...rows.map(([name, , value, source]) => `| \`${name}\` | \`${value}\` | ${source} |`), '',
].join('\n');

for (const [file, content] of [['ui/generated/date-tokens.slint', slint], ['docs/date-tokens.md', mapping]]) {
  const output = join(root, file);
  if (check) assert.equal(readFileSync(output, 'utf8').replaceAll('\r\n', '\n'), content, file);
  else writeFileSync(output, content);
}
