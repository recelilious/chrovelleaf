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
  const mutations = [];
  for (const kind of ['action', 'single', 'multiple', 'segment']) {
    for (const rtl of [false, true]) {
      for (const change of ['disable', 'remove']) {
        for (const outside of [false, true]) {
          const settings = {kind, rtl, vertical: false, disabled: false, selected: ''};
          const rows = items('standard');
          await page.evaluate(({settings, rows}) => window.resetSample(settings, rows), {settings, rows});
          await sample();
          await page.locator('#before').focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press(rtl ? 'ArrowLeft' : 'ArrowRight');
          const focused = await sample();
          if (outside) await page.keyboard.press('Tab');
          const beforeMutation = await sample();
          const updated = change === 'disable' ? rows.map(row => ({...row, disabled: row.key === 'b'}))
            : rows.filter(row => row.key !== 'b');
          await page.evaluate(updated => window.updateSample(updated), updated);
          const afterMutation = await sample();
          if (outside) await page.keyboard.press('Shift+Tab');
          const entry = await sample();
          await page.keyboard.press(outside === rtl ? 'ArrowRight' : 'ArrowLeft');
          const arrow = await sample();
          mutations.push({kind, rtl, change, outside, focused, beforeMutation, afterMutation, entry, arrow});
        }
      }
    }
  }
  const pointer = [];
  for (const kind of ['action', 'single', 'multiple', 'segment']) {
    for (const rtl of [false, true]) {
      const settings = {kind, rtl, vertical: false, disabled: false, selected: ''};
      const rows = items('standard');
      await page.evaluate(({settings, rows}) => window.resetSample(settings, rows), {settings, rows});
      await sample();
      const middle = page.locator('#group').getByText('b', {exact: true});
      await middle.focus();
      const programmatic = await sample();
      await middle.click();
      const clicked = await sample();
      await page.keyboard.press('Tab');
      const exit = await sample();
      await page.keyboard.press('Shift+Tab');
      const entry = await sample();
      pointer.push({kind, rtl, programmatic, clicked, exit, entry});
    }
  }
  const segmentCommits = [];
  for (const {policy, selected} of [
    {policy: 'implicit', selected: ''}, {policy: 'default', selected: 'b'},
    {policy: 'accept', selected: 'a'}, {policy: 'reject', selected: 'a'},
    {policy: 'read-only', selected: 'a'},
  ]) {
    for (const input of ['Space', 'Enter', 'click']) {
      const settings = {kind: 'segment', policy, selected, rtl: false, vertical: false, disabled: false};
      const rows = [{key: 'a'}, {key: 'b'}, {key: 'x', disabled: true}];
      await page.evaluate(({settings, rows}) => window.resetSample(settings, rows), {settings, rows});
      const initial = await sample();
      const commits = [];
      const locate = key => page.getByRole('radio', {name: key, exact: true});
      for (const key of ['a', 'a', 'b', 'b', 'a', 'a']) {
        const radio = locate(key);
        if (input === 'click') {
          const box = await radio.boundingBox();
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
        } else {
          await radio.focus();
          assert(await radio.evaluate(item => item === document.activeElement));
          await page.keyboard.down(input);
          await page.keyboard.down(input); // Playwright marks a second down as a repeated key.
        }
        const down = await sample();
        if (input === 'click') await page.mouse.up();
        else await page.keyboard.up(input);
        const up = await sample();
        commits.push({key, down, up});
      }
      const disabled = locate('x');
      const box = await disabled.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const disabledPointer = await sample();
      const outside = await locate('a').boundingBox();
      await page.mouse.move(outside.x + outside.width / 2, outside.y + outside.height / 2);
      await page.mouse.down();
      await page.mouse.move(380, 200);
      await page.mouse.up();
      const cancelled = await sample();
      const beforeDisabledFocus = await disabled.evaluate(item => {
        item.focus();
        return item === document.activeElement;
      });
      assert.equal(beforeDisabledFocus, false);
      const programmatic = ['accept', 'reject', 'read-only'].includes(policy)
        ? await page.evaluate(() => { window.setHostSelection('b'); return window.readSample(); })
        : null;
      segmentCommits.push({policy, input, initial, commits, disabledPointer, cancelled, programmatic});
    }
  }
  assert.equal(segmentCommits.length, 15);
  assert.equal(pointer.length, 8);
  assert.equal(mutations.length, 32);
  assert.deepEqual(errors, []);
  assert.equal(cases.length, 168);
  await mkdir(out, {recursive: true});
  await writeFile(join(out, 'browser.json'), JSON.stringify({engine: browser.version(), pins: {s2: s2.commit, aria}, cases, mutations, pointer, segmentCommits}, null, 2) + '\n');
  console.log(`Recorded ${cases.length} pinned Chromium focus cases.`);
} finally {
  await browser.close();
}
