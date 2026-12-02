import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compareVisuals} from './transfer-pixels.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const dependencyRoot = resolve(process.env.TRANSFER_REFERENCE_DIR ?? here);
const output = resolve(process.env.TRANSFER_OUTPUT_DIR ?? join(here, 'artifacts', 'transfer'));
const font = process.env.TRANSFER_FONT ?? 'Arial';
const fontFile = process.env.TRANSFER_FONT_FILE;
const boldFontFile = process.env.TRANSFER_BOLD_FONT_FILE;
const args = process.argv.slice(2);
assert(args.length === 0 || args[0] === '--native' && args.length >= 2
  || args[0] === '--captures' && args.length === 2,
  'Usage: node reference/transfer.mjs [--native executable [prefix-args ...] | --captures directory]');
assert(/^[\w -]+$/.test(font), 'Use a plain font family name');
const require = createRequire(join(dependencyRoot, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const {PNG} = require('pngjs');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await readJson(join(here, '../research/upstreams.json'));
const lock = (await readJson(join(dependencyRoot, 'package-lock.json'))).packages;
assert.deepEqual(
  ['version', 'resolved', 'integrity'].map(k => lock['node_modules/@react-spectrum/s2'][k]),
  [s2.version, s2.tarball, s2.integrity],
);
for (const [name, version, commit] of [
  [s2.name, s2.version, s2.commit],
  ['react-aria', '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
]) {
  const installed = await readJson(join(dependencyRoot, 'node_modules', name, 'package.json'));
  assert.deepEqual([installed.version, installed.gitHead], [version, commit], name);
  assert.equal(lock['node_modules/' + name].version, version, name);
}

const moduleSource = await readFile(join(here, 'transfer-fixture.jsx'), 'utf8');
const {outputFiles} = await build({
  stdin: {contents: moduleSource, loader: 'jsx', resolveDir: dependencyRoot},
  outfile: 'transfer.js',
  bundle: true,
  write: false,
  format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
  target: 'chrome141',
});
const html = '<!doctype html><html lang="en-US" dir="ltr"><meta charset="utf-8">'
  + '<link rel="stylesheet" href="/page.css"><link rel="stylesheet" href="/transfer.css">'
  + '<link rel="icon" href="data:,"><style>'
  + (fontFile ? '@font-face { font-family: "' + font + '"; src: url("/fixture-font.ttf") }' : '')
  + (boldFontFile ? '@font-face { font-family: "' + font + '"; font-weight: 700; src: url("/fixture-bold.ttf") }' : '')
  + ':root { --s2-font-family-sans: "' + font + '"; font-family: "' + font + '", sans-serif }'
  + 'body { margin: 0; min-height: 100vh; background: light-dark(#f8f8f8, #1b1b1b) }'
  + '</style><div id="app"></div><script type="module" src="/transfer.js"></script>';
const responses = new Map([
  ['/', ['text/html', html]],
  ['/page.css', ['text/css', await readFile(join(dependencyRoot, 'node_modules', s2.name, 'page.css'))]],
  ...outputFiles.map(file => [('/' + file.path.split(/[\\/]/).at(-1)),
    [file.path.endsWith('.css') ? 'text/css' : 'text/javascript', file.text]]),
]);
if (fontFile) responses.set('/fixture-font.ttf', ['font/ttf', await readFile(fontFile)]);
if (boldFontFile) responses.set('/fixture-bold.ttf', ['font/ttf', await readFile(boldFontFile)]);
const origin = 'http://transfer.test';
await mkdir(output, {recursive: true});
const browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
try {
  const report = {s2, browser: browser.version(), font, dpr: 1, results: {}};
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: {width: 640, height: 520}, deviceScaleFactor: 1, locale: 'en-US',
      colorScheme: theme, reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const entry = url.origin === origin && responses.get(url.pathname);
      if (!entry) {
        errors.push('Unexpected request ' + url);
        return route.abort();
      }
      return route.fulfill({contentType: entry[0], body: entry[1]});
    });
    await page.goto(origin);
    if (fontFile) {
      await page.evaluate(async family => {
        if (!(await document.fonts.load('14px "' + family + '"')).length) {
          throw new Error('The fixture font did not load');
        }
      }, font);
    }
    await page.getByRole('button', {name: 'Drag source'}).waitFor()
      .catch(cause => { throw new AggregateError([cause, ...errors.map(error => new Error(error))]); });
    const zone = name => page.locator('[data-transfer-zone="' + name + '"] > div');
    const send = (name, type, delta = 0) => zone(name).evaluate((element, {type, delta}) => {
      const dataTransfer = new DataTransfer();
      Object.defineProperty(dataTransfer, 'effectAllowed', {value: 'copyMove'});
      dataTransfer.setData('text/plain', 'Transfer text');
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(new DragEvent(type, {
        bubbles: true, cancelable: true, dataTransfer,
        clientX: rect.x + 40 + delta, clientY: rect.y + 20,
      }));
    }, {type, delta});
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'focus');
    await send('accepted', 'dragenter');
    await send('accepted', 'dragover', 8);
    await send('replacement', 'dragenter');
    await send('rejected', 'dragenter');
    for (const name of ['accepted', 'replacement']) {
      assert.equal(await zone(name).getAttribute('data-drop-target'), 'true');
    }
    assert.equal(await zone('rejected').getAttribute('data-drop-target'), null);
    assert.equal(await zone('focus').getAttribute('data-focus-visible'), 'true');
    assert.equal(await zone('replacement').innerText(), 'Drop file to replace');
    const pixels = await page.screenshot({
      clip: {x: 0, y: 0, width: 640, height: 440}, path: join(output, theme + '-browser.png'),
    });
    await send('accepted', 'drop');
    await send('replacement', 'dragleave');
    await send('rejected', 'dragleave');
    const pointer = await page.evaluate(() => window.transferTrace.splice(0));
    assert.deepEqual(pointer, [
      'enter:accepted', 'move:accepted', 'enter:replacement', 'drop:accepted:copy:text',
      'exit:accepted', 'exit:replacement',
    ]);

    const source = page.getByRole('button', {name: 'Drag source'});
    await source.evaluate(element => {
      element.style.left = '252px';
      element.style.top = '0px';
    });
    await source.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.transferTrace.includes('enter:idle'), null, {timeout: 3000})
      .catch(async cause => {
        throw new Error('Keyboard start trace: ' + JSON.stringify(await page.evaluate(() => window.transferTrace)), {cause});
      });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.transferTrace.includes('enter:accepted'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.transferTrace.includes('end:copy'));
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'accepted');
    await source.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.transferTrace.filter(x => x === 'enter:idle').length === 2);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.activeElement.textContent === 'Drag source');
    const keyboard = await page.evaluate(() => window.transferTrace.splice(0));
    assert.deepEqual(keyboard, [
      'start', 'enter:idle', 'exit:idle', 'enter:accepted', 'drop:accepted:copy:text',
      'end:copy', 'exit:accepted', 'start', 'enter:idle', 'exit:idle', 'end:cancel',
    ]);

    const button = page.getByRole('button', {name: 'Choose files'});
    const input = page.locator('input[type=file]');
    assert.equal(await input.getAttribute('accept'), '.txt');
    assert.notEqual(await input.getAttribute('multiple'), null);
    const file = {name: 'Sample 文.txt', mimeType: 'text/plain', buffer: Buffer.from('fixture')};
    await button.focus();
    for (const key of ['Enter', 'Space']) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press(key)]);
      await chooser.setFiles(file);
    }
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
    await input.dispatchEvent('cancel');
    assert.equal(chooser.isMultiple(), true);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Choose files');
    const picker = await page.evaluate(() => window.transferTrace.splice(0));
    assert.deepEqual(picker, ['selected:Sample 文.txt', 'selected:Sample 文.txt']);
    assert.deepEqual(errors, []);
    report.results[theme] = {pointer, keyboard, picker};
    if (args.length) {
      const path = join(args[0] === '--native' ? output : resolve(args[1]), theme + '-native.rgba');
      if (args[0] === '--native') {
        execFileSync(args[1], [...args.slice(2), '--visuals', theme, font, path],
          {stdio: 'inherit', windowsHide: true, timeout: 30000});
      }
      report.results[theme].pixels = await compareVisuals(PNG, pixels, path, theme, output);
    }
    await context.close();
  }
  await writeFile(join(output, 'comparison.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report.results, null, 2));
} finally {
  await browser.close();
}
