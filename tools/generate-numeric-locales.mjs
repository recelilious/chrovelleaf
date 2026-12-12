// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert.equal(args.length, 1,
  'Usage: node tools/generate-numeric-locales.mjs [--check] <locked reference dependencies>');
const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const {numericCurrency: source} = JSON.parse(await read('../research/upstreams.json'));
const require = createRequire(resolve(args[0], 'package.json'));
assert.equal(require('./package-lock.json').packages['node_modules/playwright'].version, '1.56.1');
assert.equal(require('playwright/package.json').version, '1.56.1');

// Retain currencies present in the existing 26^3-code audit, including historical
// codes that supportedValuesOf omits. Minor-unit counts stay in the existing table.
const previous = await read('../ui/generated/numeric-currency.slint');
const historical = [...previous.matchAll(/code == "([A-Z]{3})"/g)].map(match => match[1]);
const locales = [
  ['en-US', 'en'], ['en-IN'], ['de-DE', 'de'], ['de-CH'],
  ['fr-FR', 'fr'], ['fr-CA'], ['ar-EG', 'ar'], ['hi-IN', 'hi'],
  ['ja-JP', 'ja'], ['zh-CN', 'zh'], ['es-ES', 'es'], ['sv-SE', 'sv'],
  ['fa-IR', 'fa'], ['bn-BD', 'bn'],
];
const systems = ['latn', 'arab', 'arabext', 'beng', 'deva', 'fullwide', 'hanidec', 'thai'];
const {chromium} = require('playwright');
const browser = await chromium.launch();
let data;
try {
  assert.equal(browser.version(), source.chromiumVersion);
  const page = await browser.newPage();
  data = await page.evaluate(({locales, systems, historical}) => {
    const currencies = [...new Set([...Intl.supportedValuesOf('currency'), ...historical])].sort();
    const numberTypes = new Set(['integer', 'group', 'decimal', 'fraction']);
    const text = parts => parts.map(({type, value}) => type === 'currency' ? '|currency|' : value).join('');
    const csv = new Map();
    const intern = (map, record) => {
      const key = JSON.stringify(record);
      if (!map.has(key)) map.set(key, map.size);
      return map.get(key);
    };
    const currencyMaps = new Map();
    const symbolMaps = new Map();
    const profiles = [];
    const digits = systems.map(numberingSystem => Array.from({length: 10}, (_, digit) =>
      new Intl.NumberFormat('en', {numberingSystem, useGrouping: false}).format(digit)));
    function readStyle(locale, numberingSystem, style, currency) {
      const base = {style, currency, numberingSystem};
      // Chromium 141 range formatting resolves nu from the tag. A numberingSystem
      // option by itself changes formatToParts but can leave formatRange on default digits.
      const formatter = new Intl.NumberFormat(locale + '-u-nu-' + numberingSystem, {style, currency});
      const fractions = new Intl.NumberFormat(locale, {...base, minimumFractionDigits: 2, maximumFractionDigits: 2});
      const percent = style === 'percent' ? 100 : 1;
      const sample = fractions.formatToParts(12345678.5 / percent);
      const integers = sample.filter(part => part.type === 'integer').map(part => [...part.value].length);
      const threshold = [4, 5, 6].find(width =>
        formatter.formatToParts(10 ** (width - 1) / percent).some(part => part.type === 'group'));
      if (!threshold || integers.length < 3 || integers.at(-1) !== 3 || ![2, 3].includes(integers.at(-2))) throw new Error('Missing grouping data for ' + locale);
      const affixes = value => {
        const parts = formatter.formatToParts(value);
        const first = parts.findIndex(part => numberTypes.has(part.type));
        const last = parts.findLastIndex(part => numberTypes.has(part.type));
        return [text(parts.slice(0, first)), text(parts.slice(last + 1))];
      };
      function range(start, end) {
        const parts = formatter.formatRangeToParts(start, end);
        // ICU can label an endpoint's fraction as shared. Identify each complete
        // number by its contiguous parts, irrespective of their source labels.
        let endpoint = 0;
        return parts.map((part, index) => {
          if (!numberTypes.has(part.type)) return text([part]);
          if (numberTypes.has(parts[index - 1]?.type)) return '';
          return endpoint++ === 0 ? '|start|' : '|end|';
        }).join('');
      }
      const info = {
        decimal: sample.find(part => part.type === 'decimal').value,
        group: sample.find(part => part.type === 'group').value,
        primary: integers.at(-1), secondary: integers.at(-2), threshold,
        positive: affixes(1), negative: affixes(-1),
        plus: range(1, 2), minus: range(-2, -1), mixed: range(-1, 2),
        approximate: range(1, 1), approximateNegative: range(-1, -1),
        percent: sample.find(part => part.type === 'percentSign')?.value ?? '',
      };
      const symbol = sample.find(part => part.type === 'currency')?.value;
      return [intern(csv, info), symbol];
    }
    for (const [locale] of locales) {
      const defaultSystem = systems.indexOf(new Intl.NumberFormat(locale).resolvedOptions().numberingSystem);
      if (defaultSystem < 0) throw new Error('Missing digits for ' + locale);
      const variants = [];
      for (const system of systems) {
        const decimal = readStyle(locale, system, 'decimal')[0];
        const percent = readStyle(locale, system, 'percent')[0];
        const defaultCurrency = readStyle(locale, system, 'currency', 'QQQ')[0];
        const rules = {}, symbols = {};
        for (const code of currencies) {
          const [pattern, symbol] = readStyle(locale, system, 'currency', code);
          if (pattern !== defaultCurrency) (rules[pattern] ??= []).push(code);
          if (symbol !== code) (symbols[symbol] ??= []).push(code);
        }
        const currencyMap = intern(currencyMaps, {fallback: defaultCurrency, rules});
        const symbolMap = intern(symbolMaps, symbols);
        variants.push([decimal, percent, currencyMap, symbolMap]);
      }
      profiles.push({defaultSystem, variants});
    }
    return {digits, profiles, patterns: [...csv.keys()].map(JSON.parse),
      currencyMaps: [...currencyMaps.keys()].map(JSON.parse), symbolMaps: [...symbolMaps.keys()].map(JSON.parse)};
  }, {locales, systems, historical});
} finally {
  await browser.close();
}

const q = JSON.stringify;
const lines = [
  '// Generated by tools/generate-numeric-locales.mjs.',
  '// Chromium ' + source.chromiumVersion + ' Intl.NumberFormat, ICU ' + source.version +
    '. See licenses/numeric-currency.LICENSE.',
  '',
  'export struct NumericLocalePattern {',
  '    decimal: string, group: string, primary: int, secondary: int, threshold: int,',
  '    positive-prefix: string, positive-suffix: string, negative-prefix: string, negative-suffix: string,',
  '    positive-range: string, negative-range: string, mixed-range: string,',
  '    approximate: string, approximate-negative: string, percent: string,',
  '}',
  'export struct NumericLocaleVariant { decimal: int, percent: int, currency: int, symbols: int }',
  '',
  'export global NumericLocaleData {',
  '    public pure function locale(tag: string) -> int {',
];
const starts = name => 'tag == "' + name + '" || tag.starts-with("' + name + '-")';
for (const [[tag], index] of locales.map((value, index) => [value, index])) {
  lines.push('        if ' + starts(tag.toLowerCase()) + ' { return ' + index + '; }');
}
for (const [[, language], index] of locales.map((value, index) => [value, index])) {
  if (language) lines.push('        if ' + starts(language) + ' { return ' + index + '; }');
}
lines.push('        return 0;', '    }', '', '    public pure function explicit-system(tag: string) -> int {',
  '        // A supported nu key can follow another Unicode locale key.',
  '        let extension = tag + "-";',
  '        if extension.replace-all("-u-", "") == extension || extension.replace-all("-x-", "") != extension { return -1; }');
systems.forEach((system, index) => lines.push(
  '        if extension.replace-all("-nu-' + system + '-", "") != extension { return ' + index + '; }'));
lines.push('        return -1;', '    }', '', '    public pure function default-system(locale: int) -> int {');
data.profiles.forEach(({defaultSystem}, index) => {
  if (defaultSystem) lines.push('        if locale == ' + index + ' { return ' + defaultSystem + '; }');
});
lines.push('        return 0;', '    }', '',
  '    private property <[NumericLocaleVariant]> variants: [');
data.profiles.forEach(({variants}) => variants.forEach(([decimal, percent, currency, symbols]) => {
  lines.push('        { decimal: ' + decimal + ', percent: ' + percent + ', currency: ' + currency + ', symbols: ' + symbols + ' },');
}));
lines.push('    ];', '', '    public pure function variant(locale: int, system: int) -> NumericLocaleVariant {',
  '        return root.variants[locale * ' + systems.length + ' + system];', '    }', '',
  '    private property <[NumericLocalePattern]> patterns: [');
data.patterns.forEach(p => {
  lines.push('        { decimal: ' + q(p.decimal) + ', group: ' + q(p.group) +
    ', primary: ' + p.primary + ', secondary: ' + p.secondary + ', threshold: ' + p.threshold + ',',
  '            positive-prefix: ' + q(p.positive[0]) + ', positive-suffix: ' + q(p.positive[1]) +
    ', negative-prefix: ' + q(p.negative[0]) + ', negative-suffix: ' + q(p.negative[1]) + ',',
  '            positive-range: ' + q(p.plus) + ', negative-range: ' + q(p.minus) + ', mixed-range: ' + q(p.mixed) + ',',
  '            approximate: ' + q(p.approximate) + ', approximate-negative: ' + q(p.approximateNegative) +
    ', percent: ' + q(p.percent) + ' },');
});
lines.push('    ];', '', '    public pure function pattern(index: int) -> NumericLocalePattern {',
  '        return root.patterns[index];', '    }');
function emitCurrency(name, type, maps, fallback, rules, value) {
  lines.push('', '    public pure function ' + name + '(index: int, code: string) -> ' + type + ' {');
  maps.forEach((map, index) => {
    lines.push('        if index == ' + index + ' {');
    for (const [result, codes] of Object.entries(rules(map))) {
      for (let i = 0; i < codes.length; i += 6) lines.push('            if ' +
        codes.slice(i, i + 6).map(code => 'code == ' + q(code)).join(' || ') + ' { return ' + value(result) + '; }');
    }
    lines.push('            return ' + fallback(map) + ';', '        }');
  });
  lines.push('        return ' + fallback(maps[0]) + ';', '    }');
}
emitCurrency('currency-pattern', 'int', data.currencyMaps, row => row.fallback, row => row.rules, Number);
emitCurrency('currency-symbol', 'string', data.symbolMaps, () => 'code', row => row, q);
for (const [name, localize] of [['localized-digits', true], ['ascii-digits', false]]) {
  lines.push('', '    public pure function ' + name + '(text: string, system: int) -> string {');
  data.digits.slice(1).forEach((digits, index) => {
    const pairs = digits.map((digit, number) => '.replace-all(' + (localize ? q(String(number)) + ', ' + q(digit)
      : q(digit) + ', ' + q(String(number))) + ')');
    lines.push('        if system == ' + (index + 1) + ' { return text' + pairs.slice(0, 5).join(''),
      '            ' + pairs.slice(5).join('') + '; }');
  });
  lines.push('        return text;', '    }');
}
lines.push('', '    public pure function written-system(text: string, fallback: int) -> int {');
for (let system = 1; system < systems.length; system++) lines.push(
  '        if root.ascii-digits(text, ' + system + ') != text { return ' + system + '; }');
lines.push('        return fallback;', '    }', '}', '');

const generated = lines.join('\n');
const path = '../ui/generated/numeric-locales.slint';
if (check) assert.equal((await read(path)).replaceAll('\n', '\n'), generated);
else await writeFile(new URL(path, import.meta.url), generated);
console.log('Numeric locales: ' + locales.length + ' locale profiles, ' + systems.length + ' numeral systems, ' +
  data.patterns.length + ' shared patterns, ' + Buffer.byteLength(generated) + ' bytes.');
