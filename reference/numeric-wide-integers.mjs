import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const [command, path, ...receipts] = process.argv.slice(2);
assert(path && ['capture', 'compare'].includes(command), 'usage: numeric-wide-integers.mjs capture|compare directory [receipt...]');
const directory = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(path);
const cases = [];
const float = new DataView(new ArrayBuffer(4));

function fromBits(bits) {
  float.setUint32(0, bits);
  return float.getFloat32(0);
}

function ungrouped(value, style = 'decimal') {
  return new Intl.NumberFormat('en-US', {useGrouping: false, style}).format(value).replace(/%$/, '');
}

const limit = fromBits(0x7f7fffff);

function add(id, options) {
  const spec = {
    id, locale: 'en-US', style: 'decimal', grouping: true, minimum: -limit,
    maximum: limit, step: 0, trigger: 'enter', wholeReplacement: false, ...options,
  };
  assert.equal(Math.fround(spec.initial), spec.initial, id);
  spec.edit ??= String(spec.initial);
  cases.push(spec);
}

for (const initial of [-1099511627776, -2147483904, -2147483648, -1073741952, 123456, 8388607, 8388608,
  16777215, 16777216, 16777218, 134217744, 268435488, 1073741952, 2147483648, 2147483904, 34359742464,
  1099511627776, 2 ** 53, 2 ** 60]) {
  add(`${initial}-grouped`, {initial, shared: true});
  add(`${initial}-plain`, {initial, grouping: false, trigger: 'blur'});
}
add('enter-positive', {initial: 2147483648, edit: '2147483904', step: 1});
add('blur-negative', {initial: -2147483904, edit: '-1073741952', step: 1, trigger: 'blur'});
add('step-from-distant-origin', {initial: 16, edit: '33', minimum: -2147483648, step: 16});
add('step-negative-from-distant-origin', {initial: -16, edit: '-25', minimum: -2147483648, step: 16});
add('step-distant-origin-on-tie', {initial: -16, edit: '-24', minimum: -2147483648, step: 16});
add('step-below-reachable-maximum', {initial: 0, edit: '33', minimum: -2147483648, maximum: 29, step: 16});
add('bounded-clamp', {initial: 1073741952, edit: '2147483904', maximum: 2147483648, step: 1});
add('fractional-step-roundtrip', {initial: 2147483904, step: 0.01});
add('decimal-nearest-represented', {
  initial: 16777216, edit: '16777217', nativeText: '16,777,216', nativeEvents: [],
});
add('french-grouping', {initial: 1099511627776, locale: 'fr-FR', edit: '2 147 483 904'});
add('arabic-grouping', {initial: -2147483904, locale: 'ar-EG', edit: '-١٬٠٧٣٬٧٤١٬٩٥٢', trigger: 'blur'});
add('german-currency', {initial: -1073741952, locale: 'de-DE', style: 'currency', currency: 'EUR', edit: '2147483904'});
add('french-currency-plain', {initial: 2147483904, locale: 'fr-FR', style: 'currency', currency: 'EUR', grouping: false});
add('en-yen', {initial: 34359742464, style: 'currency', currency: 'JPY', edit: '-34359742464', trigger: 'blur'});
add('usual-percent', {initial: Math.fround(0.42), style: 'percent', edit: '57'});
add('small-percent-fraction-digits', {
  initial: Math.fround(0.42), style: 'percent', maximumFractionDigits: 6, edit: '41.999999',
});
add('percent-just-below-integral-float', {
  initial: 83886.078125, style: 'percent', maximumFractionDigits: 4, edit: '8388607.8125', trigger: 'blur',
});
add('percent-scale-boundary', {initial: 1677721.75, style: 'percent', edit: '167772175'});
add('percent-widened-parse', {initial: 134217744, style: 'percent', edit: '214748390400'});
add('percent-arabic', {initial: -1099511627776, locale: 'ar-EG', style: 'percent', edit: '-٢١٤٧٤٨٣٩٠٤٠٠', trigger: 'blur'});
add('percent-grouped-labels', {initial: 2147483904, style: 'percent', edit: '214748390400', shared: true});
for (const sign of [1, -1]) {
  for (let bits = 0x7f7ffffb; bits <= 0x7f7fffff; bits++) {
    const initial = sign * fromBits(bits);
    const name = `${initial < 0 ? 'negative' : 'positive'}-${bits.toString(16)}`;
    add(`finite-${name}`, {initial, grouping: false, edit: ungrouped(initial), trigger: bits % 2 ? 'enter' : 'blur'});
    if (bits >= 0x7f7ffffe) {
      add(`finite-percent-${name}`, {
        initial, style: 'percent', edit: ungrouped(initial, 'percent'), shared: true,
      });
    }
  }
  for (const style of ['decimal', 'percent']) {
    // Exact midpoint between the largest finite binary32 and the overflow exponent.
    const midpoint = '340282356779733661637539395458142568448';
    const edit = (sign < 0 ? '-' : '') + midpoint + (style === 'percent' ? '00' : '');
    add(`overflow-${style}-${sign}`, {
      initial: sign * limit, style, grouping: false, edit, wholeReplacement: true, rejectOverflow: true,
      trigger: sign < 0 ? 'blur' : 'enter',
    });
  }
}
add('decimal-rounds-to-finite-limit', {
  initial: limit, grouping: false, edit: '340282350000000000000000000000000000000', nativeText: ungrouped(limit),
});
add('enter-from-penultimate-to-maximum', {
  initial: fromBits(0x7f7ffffe), edit: ungrouped(limit), step: 1,
});
add('blur-from-penultimate-to-minimum', {
  initial: -fromBits(0x7f7ffffe), edit: ungrouped(-limit, 'percent'), step: 1, style: 'percent', trigger: 'blur',
});

async function capture() {
  const dependencies = resolve(process.env.NUMBERS_REFERENCE_DIR ?? directory);
  const require = createRequire(join(dependencies, 'package.json'));
  const {s2} = JSON.parse(await readFile(join(directory, '../research/upstreams.json'), 'utf8'));
  const {packages} = JSON.parse(await readFile(join(dependencies, 'package-lock.json'), 'utf8'));
  const installed = require(join(dependencies, 'node_modules', s2.name, 'package.json'));
  assert.deepEqual([installed.version, installed.gitHead], [s2.version, s2.commit]);
  const locked = packages[`node_modules/${s2.name}`];
  assert.deepEqual([locked.version, locked.resolved, locked.integrity], [s2.version, s2.tarball, s2.integrity]);
  for (const [name, version] of [['react-stately', '3.51.0'], ['@internationalized/number', '3.6.9']]) {
    assert.equal(packages[`node_modules/${name}`].version, version);
    assert.equal(require(join(dependencies, 'node_modules', name, 'package.json')).version, version);
  }
  const {outputFiles} = await require('esbuild').build({
    stdin: {contents: await readFile(join(directory, 'numeric-wide-fixture.jsx'), 'utf8'), loader: 'jsx',
      resolveDir: dependencies, sourcefile: 'numeric-wide-fixture.jsx'},
    outfile: join(output, 'fixture.js'), bundle: true, write: false, format: 'esm',
    define: {'process.env.NODE_ENV': '"production"'},
  });
  const assets = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
  const browser = await require('playwright').chromium.launch();
  try {
    assert.equal(browser.version(), '141.0.7390.37');
    const page = await browser.newPage({locale: 'en-US'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('http://numeric-wide.test/**', route => {
      const {pathname} = new URL(route.request().url());
      if (pathname === '/') return route.fulfill({contentType: 'text/html; charset=utf-8', body:
        '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><div id="app"></div><script type="module" src="/fixture.js"></script>'});
      const body = assets.get(pathname);
      return body ? route.fulfill({body, contentType: pathname.endsWith('.css') ? 'text/css' : 'text/javascript'})
        : route.fulfill({status: 404});
    });
    await page.goto('http://numeric-wide.test/');
    await page.waitForFunction(() => window.mountNumber);
    const rows = [];
    for (const spec of cases) {
      await page.evaluate(spec => window.mountNumber(spec), spec);
      const field = page.getByRole('textbox', {name: 'Amount'});
      const initial = await field.inputValue();
      const labels = spec.shared ? await page.locator('output').allTextContents() : [];
      assert.equal(labels.length, spec.shared ? 2 : 0, spec.id);
      if (!spec.wholeReplacement) await field.fill('');
      await field.fill(spec.edit);
      const draft = await field.inputValue();
      assert.deepEqual(await page.evaluate(() => window.numericEvents), [], `${spec.id} early callback`);
      if (spec.trigger === 'enter') await field.press('Enter');
      else await page.getByRole('button', {name: 'Next'}).focus();
      const submitted = await field.inputValue();
      const changes = await page.evaluate(() => window.numericEvents);
      await page.getByRole('button', {name: 'Next'}).focus();
      assert.equal(await field.inputValue(), submitted, spec.id);
      assert.deepEqual(await page.evaluate(() => window.numericEvents), changes, spec.id);
      rows.push({id: spec.id, initial, labels, draft, submitted, changes});
    }
    assert.deepEqual(errors, []);
    await mkdir(output, {recursive: true});
    await writeFile(join(output, 'browser.json'), JSON.stringify(rows, null, 2) + '\n');
    const tsv = cases.map(({id, locale, style, currency, grouping, initial, minimum, maximum, step, edit, trigger,
      maximumFractionDigits, wholeReplacement}) =>
      [id, locale, style, currency ?? '', grouping, initial, minimum, maximum, step, edit, trigger,
        maximumFractionDigits ?? -1, wholeReplacement].join('\t'));
    await writeFile(join(output, 'cases.tsv'), tsv.join('\n') + '\n');
    console.log(`${cases.length} Chromium ${browser.version()} cases`);
  } finally {
    await browser.close();
  }
}

async function compare() {
  assert(receipts.length, 'at least one client receipt is required');
  const browser = JSON.parse(await readFile(join(output, 'browser.json'), 'utf8'));
  const ids = cases.map(spec => spec.id);
  assert.deepEqual(browser.map(row => row.id), ids);
  for (const receipt of receipts) {
    const rows = (await readFile(receipt, 'utf8')).replace(/\r?\n$/, '').split(/\r?\n/).map(line => line.split('\t'));
    assert.deepEqual(rows.map(([id]) => id), ids);
    assert(rows.every(row => row.length === 8), `${receipt}: incomplete native rows`);
    for (const [index, [id, initial, slider, range, draft, submitted, model, changes]] of rows.entries()) {
      const spec = cases[index];
      const expected = browser[index];
      assert.equal(initial, expected.initial, `${id} initial display`);
      if (spec.shared) {
        assert.equal(slider, expected.labels[0], `${id} single slider display`);
        const compact = text => text.replace(/ *– */g, '–');
        assert.equal(compact(range), compact(expected.labels[1]), `${id} range slider display`);
      }
      if (spec.rejectOverflow) {
        const browserValue = expected.changes.at(-1);
        assert(Number.isFinite(browserValue) && !Number.isFinite(Math.fround(browserValue)), `${id} crosses the model limit`);
        assert.equal(draft, expected.initial, `${id} rejected replacement`);
        assert.equal(submitted, expected.initial, `${id} committed display`);
        assert.equal(Number(model), spec.initial, `${id} committed model`);
        assert.equal(changes, '', `${id} callbacks`);
        continue;
      }
      assert.equal(draft, expected.draft, `${id} edit`);
      assert.equal(submitted, spec.nativeText ?? expected.submitted, `${id} committed display`);
      const value = Math.fround(expected.changes.at(-1) ?? spec.initial);
      assert.equal(Number(model), value, `${id} committed model`);
      const callbacks = changes ? changes.split(',').map(Number) : [];
      const projected = expected.changes.map(Math.fround);
      const distinct = projected.filter((value, index) => value !== (projected[index - 1] ?? spec.initial));
      assert.deepEqual(callbacks, spec.nativeEvents ?? distinct, `${id} callbacks`);
      if (spec.nativeText) assert.notEqual(expected.submitted, spec.nativeText, `${id} distinguishes the browser model`);
    }
    console.log(`${rows.length} cases matched: ${receipt}`);
  }
}

if (command === 'capture') await capture();
else await compare();
