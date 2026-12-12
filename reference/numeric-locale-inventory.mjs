// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {assertNumericLocaleContext, readLocaleInventory, source} from '../tools/numeric-locale-source.mjs';

const [command, folder, ...inputs] = process.argv.slice(2);
assert(folder && ['capture', 'compare'].includes(command),
  'Usage: node reference/numeric-locale-inventory.mjs capture|compare <oracle-directory> [<native TSV> ...]');
const manifest = join(folder, 'sources.json');
const expected = join(folder, 'expected.tsv');
const byRows = text => text.trimEnd().replaceAll('\r\n', '\n').split('\n');
const tsv = data => data.map(row => row.join('\t')).join('\n') + '\n';

if (command === 'capture') {
  const dependencyRoot = resolve(process.env.NUMBERS_REFERENCE_DIR ?? 'reference');
  const require = createRequire(join(dependencyRoot, 'package.json'));
  assert.equal(require('playwright/package.json').version, '1.56.1');
  assert.equal(require(join(dependencyRoot, 'node_modules/@internationalized/number/package.json')).version, '3.6.9');
  assert.equal(require('./package-lock.json').packages['node_modules/@internationalized/number'].version, '3.6.9');
  const {chromium} = require('playwright');
  const {build} = require('esbuild');
  const {outputFiles: [parser]} = await build({bundle: true, write: false, format: 'iife', stdin: {
    contents: 'import {NumberParser} from "@internationalized/number"; globalThis.referenceParser = NumberParser;',
    loader: 'js', resolveDir: dependencyRoot,
  }});
  const {candidates} = await readLocaleInventory();
  const browser = await chromium.launch();
  let data;
  try {
    assert.equal(browser.version(), source.chromiumVersion);
    const page = await browser.newPage({locale: source.chromiumLocale});
    await assertNumericLocaleContext(page);
    await page.addScriptTag({content: parser.text});
    data = await page.evaluate(candidates => {
      const locales = new Set();
      for (const tag of candidates) {
        try {
          if (Intl.NumberFormat.supportedLocalesOf(tag).length) locales.add(Intl.getCanonicalLocales(tag)[0]);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
        }
      }
      const systems = Intl.supportedValuesOf('numberingSystem');
      const currencies = Intl.supportedValuesOf('currency');
      const cases = [], output = [];
      function record(locale, style, currency, grouping, input) {
        const quantity = style === 'percent' ? 0.125 : -1234567.5;
        const low = style === 'decimal' ? 1234.5 : -0.125;
        const high = style === 'decimal' ? 12345.5 : 0.375;
        const options = {style, currency, ...(grouping ? {} : {useGrouping: false})};
        const formatter = new Intl.NumberFormat(locale, options);
        const id = cases.length;
        cases.push([id, locale, style, currency, grouping, quantity, low, high, input ?? '-']);
        const text = formatter.format(quantity);
        const expected = [id, text, text, formatter.formatRange(low, high)];
        if (input) {
          const parser = new globalThis.referenceParser(locale, options);
          if (!parser.isValidPartialNumber(input)) throw new Error('Invalid oracle draft: ' + locale + '/' + input);
          const value = parser.parse(input);
          const committed = Number.isNaN(value) ? quantity : parser.parse(formatter.format(value));
          expected.push(input, formatter.format(committed), committed, committed === quantity ? '-' : committed);
        } else {
          expected.push('-', '-', '-', '-');
        }
        output.push(expected);
      }
      [...locales].sort().forEach((locale, ordinal) => {
        // The oracle builds expected strings directly from Intl. It does not
        // reconstruct any of the generated native patterns or their lookup keys.
        const input = new Intl.NumberFormat(locale, {useGrouping: false}).format(1234.5);
        record(locale, 'decimal', 'USD', true, input);
        record(locale, 'percent', 'USD', ordinal % 7 !== 1);
        record(locale, 'currency', currencies[ordinal % currencies.length], ordinal % 7 !== 1);
      });
      for (const system of systems) {
        for (const [base, style, currency, grouping] of [
          ['en-US', 'decimal', 'USD', true], ['ar-EG', 'percent', 'USD', false],
          ['hi-IN', 'decimal', 'USD', true], ['de-CH', 'currency', 'CHF', true],
          ['es-MX', 'currency', 'MXN', true], ['fa-IR', 'currency', 'KWD', true],
          ['bn-BD', 'currency', 'INR', true], ['fr-CA', 'currency', 'CAD', true],
        ]) {
          const locale = base + '-u-nu-' + system + '-x-matrix';
          record(locale, style, currency, grouping,
            style === 'decimal' ? new Intl.NumberFormat(locale, {useGrouping: false}).format(1234.5) : undefined);
        }
      }
      for (const locale of ['en-US-u-nu-arab-va-posix-x-test', 'en-US-u-va-posix-nu-deva', 'en-US-u-rg-inzzzz', 'es-ES-u-rg-mxzzzz']) {
        record(locale, 'decimal', 'USD', true);
      }
      for (const [locale, input, percent] of [
        ['en-u-nu-mathbold', '𝟏𝟐𝟑𝟒.𝟓', '𝟏𝟐𝟓'],
        ['fr-u-nu-adlm', '𞥑𞥒𞥓𞥔,𞥕', '𞥑𞥒𞥕'],
        ['en-US-u-nu-brah', '𑁧𑁨𑁩𑁪.𑁫', '𑁧𑁨𑁫'],
      ]) {
        record(locale, 'decimal', 'USD', true, input);
        record(locale, 'currency', 'USD', true, input);
        record(locale, 'percent', 'USD', true, percent);
      }
      record('uz-Latn-UZ', 'currency', 'USD', true);
      record('pa-Guru-IN', 'currency', 'AUD', true);
      return {cases, output, locales: locales.size, systems: systems.length};
    }, candidates);
  } finally {
    await browser.close();
  }
  await mkdir(folder, {recursive: true});
  await writeFile(join(folder, 'cases.tsv'), tsv(data.cases));
  await writeFile(expected, tsv(data.output));
  await writeFile(manifest, JSON.stringify({chromium: source.chromiumVersion, ambientLocale: source.chromiumLocale, locales: data.locales,
    systems: data.systems, cases: data.cases.length}, null, 2) + '\n');
  console.log(data.cases.length + ' Chromium controls oracle rows');
} else {
  assert(inputs.length, 'Pass at least one native result');
  const provenance = JSON.parse(await readFile(manifest, 'utf8'));
  assert.equal(provenance.chromium, source.chromiumVersion);
  assert.equal(provenance.ambientLocale, source.chromiumLocale);
  const expectedRows = byRows(await readFile(expected, 'utf8'));
  const cases = byRows(await readFile(join(folder, 'cases.tsv'), 'utf8'));
  assert.equal(expectedRows.length, provenance.cases);
  assert.equal(cases.length, provenance.cases);
  for (const file of inputs) {
    const rows = byRows(await readFile(file, 'utf8'));
    assert.equal(rows.length, expectedRows.length, 'missing or extra native checkpoints: ' + file);
    const differences = expectedRows.flatMap((expected, i) => expected !== rows[i]
      ? [{test: cases[i], expected, native: rows[i]}] : []);
    for (const row of differences.slice(0, 40)) console.error(JSON.stringify(row));
    assert.equal(differences.length, 0, file + ': locale inventory mismatch count');
    console.log(file + ': ' + rows.length + ' locale inventory cases matched');
  }
}
