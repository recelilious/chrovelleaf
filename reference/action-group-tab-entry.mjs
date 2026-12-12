// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONS_REFERENCE_DIR ?? here);
const [directory] = process.argv.slice(2);
assert(directory, 'Usage: node reference/action-group-tab-entry.mjs OUTPUT_DIRECTORY');
const out = resolve(directory);
const require = createRequire(join(deps, 'package.json'));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(here, 'package-lock.json'))).packages;
const aria = '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc';
for (const [name, commit] of [[s2.name, s2.commit], ['react-aria', aria], ['react-aria-components', aria]]) {
  const pkg = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(pkg.version, lock['node_modules/' + name].version);
  assert.equal(pkg.gitHead, commit);
}
assert.equal(lock['node_modules/' + s2.name].integrity, s2.integrity);
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);

const {outputFiles} = await require('esbuild').build({
  stdin: {contents: await readFile(join(here, 'action-group-tab-entry.jsx'), 'utf8'),
    sourcefile: 'action-group-tab-entry.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(out, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://action-group.test';
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css">'
  + '<link rel="icon" href="data:,"><div id="app"></div><script type="module" src="/fixture.js"></script>';

function items(profile) {
  const keys = profile === 'empty' ? [] : profile === 'boundaries' ? ['x', 'a', 'b', 'c', 'y'] : ['a', 'b', 'c'];
  return keys.map(key => ({key, disabled: ['x', 'y'].includes(key) || (profile === 'one' && key !== 'b'),
    pending: profile === 'pending' && key === 'c'}));
}

const browser = await require('playwright').chromium.launch();
try {
  const context = await browser.newContext({viewport: {width: 480, height: 360}});
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html, headers: {
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    }});
    if (!files.has(url.pathname)) return route.fulfill({status: 404, body: ''});
    return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript',
      body: files.get(url.pathname)});
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  await page.waitForFunction(() => !!window.resetSample);
  const cases = [];
  const sample = () => page.evaluate(() => window.readSample());
  for (const kind of ['action', 'single', 'multiple', 'segment']) {
    for (const rtl of [false, true]) {
      for (const vertical of kind === 'segment' ? [false] : [false, true]) {
        const profiles = ['standard', 'boundaries', 'one', 'disabled', 'empty', kind === 'action' ? 'pending' : 'selected'];
        for (const profile of profiles) {
          for (const reverse of [false, true]) {
            const settings = {kind, rtl, vertical, disabled: profile === 'disabled', selected: profile === 'selected' ? 'b' : ''};
            await page.evaluate(({settings, items}) => window.resetSample(settings, items), {settings, items: items(profile)});
            const stages = {};
            const step = async (name, key) => {
              if (key) await page.keyboard.press(key);
              stages[name] = await sample();
            };
            await step('initial');
            await page.locator(reverse ? '#after' : '#before').focus();
            const tab = reverse ? 'Shift+Tab' : 'Tab';
            const returnTab = reverse ? 'Tab' : 'Shift+Tab';
            await step('entry', tab);
            await step('activate', 'Space');
            await step('arrow', vertical ? (reverse ? 'ArrowUp' : 'ArrowDown')
              : reverse === rtl ? 'ArrowRight' : 'ArrowLeft');
            await step('exit', tab);
            await step('return', returnTab);
            await step('otherExit', returnTab);
            cases.push({kind, rtl, vertical, profile, reverse, stages});
          }
        }
      }
    }
  }
  assert.deepEqual(errors, []);
  assert.equal(cases.length, 168);
  await mkdir(out, {recursive: true});
  await writeFile(join(out, 'browser.json'), JSON.stringify({engine: browser.version(), pins: {s2: s2.commit, aria}, cases}, null, 2) + '\n');
  console.log(`Recorded ${cases.length} pinned Chromium focus cases.`);
} finally {
  await browser.close();
}
