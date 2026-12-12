import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert.equal(args.length, 2, 'Usage: node tools/generate-swatch-names.mjs [--check] <pinned npm tarball directory> <locked reference dependencies>');
const archiveDirectory = resolve(args[0]);
const dependencyDirectory = resolve(args[1]);
const lock = JSON.parse(readFileSync(join(root, 'reference/package-lock.json'), 'utf8')).packages;
const require = createRequire(join(dependencyDirectory, 'package.json'));
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);
const sharedLicense = readFileSync(join(root, 'ui/generated/licenses/react-spectrum-s2.LICENSE'));
const packages = [
  ['react-stately', 'color/intlStrings.mjs'],
  ['react-aria', 'color/intlStrings.mjs'],
  ['react-aria-components', 'intlStrings.mjs'],
];
const extract = mkdtempSync(join(tmpdir(), 'chrovelleaf-swatch-names-'));
const dictionaries = [];
try {
  for (const [name, source] of packages) {
    const {resolved, integrity} = lock['node_modules/' + name];
    const archive = join(archiveDirectory, basename(new URL(resolved).pathname));
    const bytes = readFileSync(archive);
    assert.equal('sha512-' + createHash('sha512').update(bytes).digest('base64'), integrity, name);
    const folder = join(extract, name);
    mkdirSync(folder);
    execFileSync('tar', ['-xzf', archive, '-C', folder, 'package/LICENSE',
      'package/dist/private/intl', 'package/dist/private/' + source]);
    assert(readFileSync(join(folder, 'package/LICENSE')).equals(sharedLicense), name + ' license');
    dictionaries.push((await import(pathToFileURL(join(folder, 'package/dist/private', source)))).default);
  }
} finally {
  assert.equal(dirname(extract), resolve(tmpdir()));
  rmSync(extract, {recursive: true});
}

const [colors, swatches, pickers] = dictionaries;
const locales = Object.keys(colors);
assert.equal(locales.length, 34);
const language = locale => locale.split('-')[0];
const wordsByLanguage = new Map();
const exact = [];
const hueKeys = ['gray', 'pink', 'pink red', 'red', 'red orange', 'orange', 'orange yellow',
  'brown', 'brown yellow', 'yellow', 'yellow green', 'green', 'green cyan', 'cyan', 'cyan blue',
  'blue', 'blue purple', 'purple', 'purple magenta', 'magenta', 'magenta pink'];
const lightnessKeys = ['very dark', 'dark', '', 'light', 'very light'];
const chromaKeys = ['', 'pale', 'grayish', 'vibrant'];
const whitespace = text => text.replace(/\s+/g, ' ').trim();
const quote = value => JSON.stringify(value);
const rows = [];
for (const [index, locale] of locales.entries()) {
  if (wordsByLanguage.has(language(locale))) exact.push([locale, index]);
  else wordsByLanguage.set(language(locale), index);
  const messages = colors[locale];
  const markers = {lightness: 'LIGHTNESS', chroma: 'CHROMA', hue: 'HUE', percentTransparent: 'PERCENT'};
  const opaque = messages.colorName(markers);
  const alpha = messages.transparentColorName(markers);
  assert(opaque === 'LIGHTNESS CHROMA HUE' || opaque === 'HUE CHROMA LIGHTNESS' ||
    opaque === 'LIGHTNESS, CHROMA, HUE', locale + ' opaque template');
  assert(alpha.startsWith(opaque + ', ') && alpha.split('PERCENT').length === 2, locale + ' alpha template');
  const [alphaPrefix, alphaSuffix] = alpha.slice(opaque.length).split('PERCENT');
  const suffix = alphaSuffix ? ' ' + whitespace(alphaSuffix) : '';
  const names = {
    transparent: swatches[locale].transparent,
    picker: pickers[locale].colorSwatchPicker,
    black: messages.black,
    white: messages.white,
    hues: hueKeys.map(key => whitespace(key === 'gray' ? messages[key] : messages[key].toLocaleLowerCase(locale))),
    lightness: lightnessKeys.map(key => key ? whitespace(messages[key]) : ''),
    chroma: chromaKeys.map(key => key ? whitespace(messages[key]) : ''),
    reversed: opaque.startsWith('HUE'),
    commas: opaque.includes(','),
    'alpha-prefix': whitespace(alphaPrefix) + ' ',
    'alpha-suffix': suffix,
  };
  assert(Object.values(names).every(value => value !== undefined), locale + ' name dictionary');
  rows.push(names);
}

function numericData(dictionaryLanguages) {
  const digitsByNumberingSystem = new Map();
  function percentPattern(locale) {
    const number = new Intl.NumberFormat(locale, {style: 'percent'});
    const example = number.formatToParts(.58);
    const integer = example.findIndex(part => part.type === 'integer');
    if (integer < 0) throw new Error('Missing integer part for ' + locale);
    const {numberingSystem} = number.resolvedOptions();
    if (!digitsByNumberingSystem.has(numberingSystem)) {
      const decimal = new Intl.NumberFormat('en', {numberingSystem, useGrouping: false});
      const digits = Array.from({length: 10}, (_, i) => decimal.formatToParts(i).find(part => part.type === 'integer').value);
      digitsByNumberingSystem.set(numberingSystem, digits);
    }
    const normalized = parts => parts.map(part => part.value).join('').replace(/\s+/g, ' ');
    return {prefix: normalized(example.slice(0, integer)), suffix: normalized(example.slice(integer + 1)),
      digits: digitsByNumberingSystem.get(numberingSystem), hundred: normalized(number.formatToParts(1))};
  }

  const numberFormats = [];
  const formatIds = new Map();
  function percentIndex(locale) {
    const pattern = percentPattern(locale);
    const key = JSON.stringify(pattern);
    if (!formatIds.has(key)) {
      const format = new Intl.NumberFormat(locale, {style: 'percent'});
      for (let amount = 0; amount < 100; amount++) {
        const value = [...String(amount)].map(digit => pattern.digits[Number(digit)]).join('');
        if (pattern.prefix + value + pattern.suffix !== format.format(amount / 100).replace(/\s+/g, ' ')) {
          throw new Error('Unexpected percent pattern for ' + locale + ' at ' + amount);
        }
      }
      formatIds.set(key, numberFormats.length);
      numberFormats.push(pattern);
    }
    return formatIds.get(key);
  }

  const fallbackNumber = percentIndex('en-US');
  // Numeric locale support is independent of the localized color words.
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lowerLetters = [...letters.toLowerCase()];
  const primaryTags = lowerLetters.flatMap(first => lowerLetters.flatMap(second =>
    [first + second, ...lowerLetters.map(third => first + second + third)]));
  const numericLanguages = new Set([...dictionaryLanguages,
    ...Intl.NumberFormat.supportedLocalesOf(primaryTags, {localeMatcher: 'lookup'}).map(tag => tag.split('-')[0])]);
  const languageNumbers = [...numericLanguages].sort().map(key => [key, percentIndex(key)]);
  const regionNumbers = new Map();
  for (const [key, fallback] of languageNumbers) {
    for (const first of letters) for (const second of letters) {
      const locale = key + '-' + first + second;
      const index = percentIndex(locale);
      if (index === fallback) continue;
      if (!regionNumbers.has(index)) regionNumbers.set(index, []);
      regionNumbers.get(index).push(locale.toLowerCase());
    }
  }
  return {numberFormats, fallbackNumber, languageNumbers, regionNumbers: [...regionNumbers]};
}

function characterFolds({locales, characters}) {
  const pairs = characters.map(character =>
    [character, character.normalize('NFD').replace(/\p{M}/gu, '')])
    .filter(([from, to]) => from !== to && [...to].length === 1);
  return locales.map(locale => {
    const search = new Intl.Collator(locale, {usage: 'search', sensitivity: 'base'});
    return [locale, pairs.filter(([from, to]) => search.compare(from, to) === 0)];
  });
}

// Derive the data from the actual browser reference. Node may localize a
// language for which pinned headless Chromium falls back to English.
const browser = await require('playwright').chromium.launch({headless: true});
let numbers;
let searchProfiles;
try {
  assert.equal(browser.version(), '141.0.7390.37');
  const page = await browser.newPage({locale: 'en-US'});
  numbers = await page.evaluate(numericData, [...wordsByLanguage.keys()]);
  const vocabulary = rows.flatMap(row => [row.black, row.white, ...row.hues, ...row.lightness, ...row.chroma]).join('');
  const latin1 = Array.from({length: 64}, (_, index) => String.fromCharCode(0xc0 + index)).join('');
  const characters = [...new Set((latin1 + vocabulary).toLowerCase())].sort();
  searchProfiles = await page.evaluate(characterFolds,
    {locales: [...new Set([...locales, ...wordsByLanguage.keys()])], characters});
} finally {
  await browser.close();
}
const {numberFormats, fallbackNumber, languageNumbers, regionNumbers} = numbers;

const encode = value => Array.isArray(value) ? '[' + value.map(quote).join(', ') + ']' : quote(value);
const rowFields = row => Object.entries(row).map(([name, value]) => name + ': ' + encode(value));
const matchLanguage = ([tag, index]) => `        if lower == "${tag}" || lower.starts-with("${tag}-") { return ${index}; }`;
const searchFolds = [];
const foldIds = new Map();
const languageFolds = new Map(searchProfiles.map(([locale, pairs]) => {
  const key = JSON.stringify(pairs);
  if (!foldIds.has(key)) {
    foldIds.set(key, searchFolds.length);
    searchFolds.push(pairs);
  }
  return [locale, foldIds.get(key)];
}));
const defaultFold = languageFolds.get('en-US');
const searchOverrides = locales.filter(tag => languageFolds.get(tag) !== languageFolds.get(language(tag)));
function emitFold(pairs, index) {
  const lines = [`    pure function search-fold-${index}(text: string) -> string {`];
  let last = 'text';
  for (let start = 0; start < pairs.length; start += 8) {
    const name = 'part-' + start;
    const replacements = pairs.slice(start, start + 8).map(([from, to]) =>
      `.replace-all(${quote(from)}, ${quote(to)})`).join('');
    lines.push(`        let ${name} = ${last}${replacements};`);
    last = name;
  }
  lines.push(`        return ${last};`, '    }');
  return lines;
}
const languageGroups = new Map();
for (const [tag, format] of languageNumbers) {
  if (format === fallbackNumber) continue;
  if (!languageGroups.has(format)) languageGroups.set(format, []);
  languageGroups.get(format).push(tag);
}
function emitLanguageGroup([format, tags]) {
  const lines = [];
  // Keep generated branch and expression depth bounded for the stock compiler.
  for (let start = 0; start < tags.length; start += 6) {
    const tests = tags.slice(start, start + 6).map(tag => `lower == "${tag}" || lower.starts-with("${tag}-")`);
    lines.push('        if ' + tests.join('\n            || ') + ' { return ' + format + '; }');
  }
  return lines;
}
const output = [
  '// Generated by tools/generate-swatch-names.mjs from the pinned Adobe color dictionaries.',
  '// Dictionary strings and templates copyright Adobe, Apache-2.0. See licenses/react-spectrum-s2.LICENSE.',
  '// Percent locale patterns were read from Chromium 141.0.7390.37. See licenses/unicode-cldr.LICENSE.',
  '// Single-character search equivalences were read from the same Chromium build.',
  '',
  'export struct SwatchNameWords {',
  '    transparent: string, picker: string, black: string, white: string,',
  '    hues: [string], lightness: [string], chroma: [string],',
  '    reversed: bool, commas: bool, alpha-prefix: string, alpha-suffix: string,',
  '}',
  'struct SwatchPercentPattern { prefix: string, suffix: string, digits: [string], hundred: string }',
  '',
  'export global SwatchNameData {',
  '    private property <[SwatchNameWords]> names: [',
  ...rows.flatMap((row, i) => ['        { // ' + locales[i],
    ...rowFields(row).map(field => '            ' + field + ','), '        },']),
  '    ];',
  '    private property <[SwatchPercentPattern]> percentages: [',
  ...numberFormats.map(row => '        { ' + rowFields(row).join(', ') + ' },'),
  '    ];',
  '',
  '    public pure function words(locale: string) -> SwatchNameWords {',
  '        return root.names[root.language-index(locale)];',
  '    }',
  '',
  '    public pure function search-fold(locale: string, text: string) -> string {',
  '        let lower = locale.to-lowercase();',
  '        let turkic = lower == "tr" || lower.starts-with("tr-") || lower == "az" || lower.starts-with("az-");',
  '        let source = (turkic ? text.replace-all("I", "ı") : text).replace-all("İ", "i").to-lowercase();',
  ...searchOverrides.map(tag => `        if lower == "${tag.toLowerCase()}" { return root.search-fold-${languageFolds.get(tag)}(source); }`),
  ...[...wordsByLanguage.keys()].filter(tag => languageFolds.get(tag) !== defaultFold).map(tag =>
    `        if lower == "${tag}" || lower.starts-with("${tag}-") { return root.search-fold-${languageFolds.get(tag)}(source); }`),
  `        return root.search-fold-${defaultFold}(source);`,
  '    }',
  '',
  ...searchFolds.flatMap(emitFold),
  '',
  '    public pure function percent(locale: string, amount: int) -> string {',
  '        let format = root.percentages[root.percent-index(locale)];',
  '        if amount == 100 { return format.hundred; }',
  '        let tens = floor(amount / 10);',
  '        let digits = (tens > 0 ? format.digits[tens] : "") + format.digits[Math.mod(amount, 10)];',
  '        return format.prefix + digits + format.suffix;',
  '    }',
  '',
  '    pure function language-index(locale: string) -> int {',
  ...exact.map(([tag, index]) => `        if locale == "${tag}" { return ${index}; }`),
  '        let lower = locale.to-lowercase();',
  ...[...wordsByLanguage].map(matchLanguage),
  '        return ' + locales.indexOf('en-US') + ';',
  '    }',
  '',
  '    pure function percent-index(locale: string) -> int {',
  '        let lower = locale.to-lowercase();',
  ...[...regionNumbers].map(([index, tags]) =>
    `        if root.has-tag("|${tags.join('|')}|", lower) { return ${index}; }`),
  ...[...languageGroups].flatMap(emitLanguageGroup),
  '        return ' + fallbackNumber + ';',
  '    }',
  '',
  '    pure function has-tag(tags: string, tag: string) -> bool {',
  '        return tags.replace-all("|" + tag + "|", "") != tags;',
  '    }',
  '}',
  '',
].join('\n');

const destination = join(root, 'ui/generated/colors-swatch-names.slint');
if (check) {
  assert.equal(readFileSync(destination, 'utf8').replaceAll('\r\n', '\n'), output, destination);
} else {
  writeFileSync(destination, output);
}
console.log(`Verified ${locales.length} swatch dictionaries and ${numberFormats.length} percent formats.`);
