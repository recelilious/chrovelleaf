import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert.equal(args.length, 1, 'Usage: node tools/generate-swatch-names.mjs [--check] <pinned npm tarball directory>');
assert.equal(process.versions.cldr, '48.0', 'Use a Node build with the pinned CLDR data.');
assert.equal(process.versions.icu, '78.3', 'Use a Node build with the pinned ICU data.');
const archiveDirectory = resolve(args[0]);
const lock = JSON.parse(readFileSync(join(root, 'reference/package-lock.json'), 'utf8')).packages;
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

function percentPattern(locale) {
  const number = new Intl.NumberFormat(locale, {style: 'percent'});
  const example = number.formatToParts(.58);
  const integer = example.findIndex(part => part.type === 'integer');
  assert(integer >= 0, locale);
  const decimal = new Intl.NumberFormat(locale, {useGrouping: false});
  const digits = Array.from({length: 10}, (_, i) => decimal.formatToParts(i).find(part => part.type === 'integer').value);
  const normalized = parts => parts.map(part => part.value).join('').replace(/\s+/g, ' ');
  return {prefix: normalized(example.slice(0, integer)), suffix: normalized(example.slice(integer + 1)), digits};
}

const numberFormats = [];
const formatIds = new Map();
function percentIndex(locale) {
  const pattern = percentPattern(locale);
  const key = JSON.stringify(pattern);
  if (!formatIds.has(key)) {
    const format = new Intl.NumberFormat(locale, {style: 'percent'});
    for (let amount = 0; amount <= 100; amount++) {
      const value = [...String(amount)].map(digit => pattern.digits[Number(digit)]).join('');
      assert.equal(pattern.prefix + value + pattern.suffix, format.format(amount / 100).replace(/\s+/g, ' '), locale);
    }
    formatIds.set(key, numberFormats.length);
    numberFormats.push(pattern);
  }
  return formatIds.get(key);
}
const fallbackNumber = percentIndex('en-US');
const languageNumbers = [...wordsByLanguage.keys()].map(key => [key, percentIndex(key)]);
const regionNumbers = new Map();
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
for (const [key, fallback] of languageNumbers) {
  for (const first of letters) for (const second of letters) {
    const locale = key + '-' + first + second;
    const index = percentIndex(locale);
    if (index === fallback) continue;
    if (!regionNumbers.has(index)) regionNumbers.set(index, []);
    regionNumbers.get(index).push(locale.toLowerCase());
  }
}

const encode = value => Array.isArray(value) ? '[' + value.map(quote).join(', ') + ']' : quote(value);
const rowFields = row => Object.entries(row).map(([name, value]) => name + ': ' + encode(value));
const matchLanguage = ([tag, index]) => `        if lower == "${tag}" || lower.starts-with("${tag}-") { return ${index}; }`;
const output = [
  '// Generated by tools/generate-swatch-names.mjs from the pinned Adobe color dictionaries.',
  '// Dictionary strings and templates copyright Adobe, Apache-2.0. See licenses/react-spectrum-s2.LICENSE.',
  '// Percent locale patterns were read from Node ICU 78.3 / CLDR 48.0. See licenses/unicode-cldr.LICENSE.',
  '',
  'export struct SwatchNameWords {',
  '    transparent: string, picker: string, black: string, white: string,',
  '    hues: [string], lightness: [string], chroma: [string],',
  '    reversed: bool, commas: bool, alpha-prefix: string, alpha-suffix: string,',
  '}',
  'struct SwatchPercentPattern { prefix: string, suffix: string, digits: [string] }',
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
  '    public pure function percent(locale: string, amount: int) -> string {',
  '        let format = root.percentages[root.percent-index(locale)];',
  '        let tens = floor(amount / 10);',
  '        let digits = amount == 100 ? format.digits[1] + format.digits[0] + format.digits[0]',
  '            : (tens > 0 ? format.digits[tens] : "") + format.digits[Math.mod(amount, 10)];',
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
  ...[...regionNumbers].flatMap(([index, tags]) => tags.map(tag =>
    `        if lower == "${tag}" { return ${index}; }`)),
  ...languageNumbers.filter(([, index]) => index !== fallbackNumber).map(matchLanguage),
  '        return ' + fallbackNumber + ';',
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
