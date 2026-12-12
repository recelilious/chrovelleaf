// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {readLocaleInventory, resolveLocaleInventory, source} from './numeric-locale-source.mjs';
import {renderNumericLocales} from './render-numeric-locales.mjs';

const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert.equal(args.length, 1,
  'Usage: node tools/generate-numeric-locales.mjs [--check] <locked reference dependencies>');
const read = path => readFile(new URL(path, import.meta.url), 'utf8');

const require = createRequire(resolve(args[0], 'package.json'));
assert.equal(require('./package-lock.json').packages['node_modules/playwright'].version, '1.56.1');
assert.equal(require('playwright/package.json').version, '1.56.1');

// Retain currencies present in the existing 26^3-code audit, including historical
// codes that supportedValuesOf omits. Minor-unit counts stay in the existing table.
const previous = await read('../ui/generated/numeric-currency.slint');
const historical = [...previous.matchAll(/code == "([A-Z]{3})"/g)].map(match => match[1]);
const inventory = await readLocaleInventory();
const {chromium} = require('playwright');
const browser = await chromium.launch();
let data;
try {
  assert.equal(browser.version(), source.chromiumVersion);
  const page = await browser.newPage();
  const {locales, resolved} = await page.evaluate(resolveLocaleInventory, inventory);
  data = await page.evaluate(({locales, historical}) => {
    const systems = Intl.supportedValuesOf('numberingSystem');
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
      const tag = new Intl.Locale(locale, {numberingSystem}).toString();
      const formatter = new Intl.NumberFormat(tag, {style, currency});
      const fractions = new Intl.NumberFormat(locale, {...base, minimumFractionDigits: 2, maximumFractionDigits: 2});
      const percent = style === 'percent' ? 100 : 1;
      const sample = fractions.formatToParts(12345678.5 / percent);
      const threshold = [4, 5, 6].find(width =>
        formatter.formatToParts(10 ** (width - 1) / percent).some(part => part.type === 'group')) ?? 42;
      const grouping = new Intl.NumberFormat(tag, {...base, useGrouping: 'always'}).formatToParts(12345678 / percent);
      const integers = grouping.filter(part => part.type === 'integer').map(part => [...part.value].length);
      if (integers.length > 1 && (integers.at(-1) !== 3 || ![2, 3].includes(integers.at(-2)))) {
        throw new Error('Unknown grouping width for ' + [locale, numberingSystem, style, currency].join('/'));
      }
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
        group: grouping.find(part => part.type === 'group')?.value ?? '',
        primary: integers.length > 1 ? integers.at(-1) : 3, secondary: integers.at(-2) ?? 3, threshold,
        positive: affixes(1), negative: affixes(-1),
        plus: range(1, 2), minus: range(-2, -1), mixed: range(-1, 2),
        approximate: range(1, 1), approximateNegative: range(-1, -1),
        percent: sample.find(part => part.type === 'percentSign')?.value ?? '',
      };
      const symbol = sample.find(part => part.type === 'currency')?.value;
      return [intern(csv, info), symbol];
    }
    // Numbering-system variants can share the complete currency rules for a given language.
    // Exercise several kinds of symbols and minor units before interning the shared rules.
    const probes = ['QQQ', 'USD', 'EUR', 'GBP', 'JPY', 'BHD', 'KWD', 'ILS', 'CNY', 'CHF', 'BRL', 'CAD'];
    const variants = new Map();
    for (const locale of locales) {
      const defaultSystem = systems.indexOf(new Intl.NumberFormat(locale).resolvedOptions().numberingSystem);
      if (defaultSystem < 0) throw new Error('Missing digits for ' + locale);
      const bySystem = [];
      const currencyVariants = new Map();
      for (const system of systems) {
        const decimal = readStyle(locale, system, 'decimal')[0];
        const percent = readStyle(locale, system, 'percent')[0];
        const signature = JSON.stringify(probes.map(code => readStyle(locale, system, 'currency', code)));
        if (!currencyVariants.has(signature)) {
          const defaultCurrency = readStyle(locale, system, 'currency', 'QQQ')[0];
          const rules = {}, symbols = {};
          for (const code of currencies) {
            const [pattern, symbol] = readStyle(locale, system, 'currency', code);
            if (pattern !== defaultCurrency) (rules[pattern] ??= []).push(code);
            if (symbol !== code) (symbols[symbol] ??= []).push(code);
          }
          currencyVariants.set(signature, [intern(currencyMaps, {fallback: defaultCurrency, rules}), intern(symbolMaps, symbols)]);
        }
        bySystem.push(intern(variants, [decimal, percent, ...currencyVariants.get(signature)]));
      }
      profiles.push({defaultSystem, bySystem});
    }
    return {systems, digits, profiles, variants: [...variants.keys()].map(JSON.parse), patterns: [...csv.keys()].map(JSON.parse),
      currencyMaps: [...currencyMaps.keys()].map(JSON.parse), symbolMaps: [...symbolMaps.keys()].map(JSON.parse)};
  }, {locales, historical});
  data.localeNames = locales;
  data.resolved = resolved;
  if (process.env.NUMERIC_LOCALE_GENERATION_REPORT) {
    await writeFile(process.env.NUMERIC_LOCALE_GENERATION_REPORT, JSON.stringify(data, null, 2) + '\n');
  }
} finally {
  await browser.close();
}

const generated = renderNumericLocales(data);
const path = '../ui/generated/numeric-locales.slint';
if (check) assert.equal((await read(path)).replaceAll('\r\n', '\n'), generated);
else await writeFile(new URL(path, import.meta.url), generated);
console.log('Numeric locales: ' + data.localeNames.length + ' locale profiles, ' + data.systems.length + ' numeral systems, ' +
  data.patterns.length + ' shared patterns, ' + Buffer.byteLength(generated) + ' bytes.');
