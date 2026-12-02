import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {platform, release} from 'node:os';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const fixture = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.argv[2] ?? fixture);
const output = resolve(process.argv[3] ?? join(fixture, 'artifacts/menus'));
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const {PNG} = load('pngjs');
const pins = JSON.parse(await readFile(join(fixture, '../research/upstreams.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(dependencies, 'package-lock.json'), 'utf8'));
const fixtureLock = JSON.parse(await readFile(join(fixture, 'package-lock.json'), 'utf8'));
for (const name of [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately']) {
  const installed = JSON.parse(await readFile(join(dependencies, 'node_modules', name, 'package.json'), 'utf8'));
  const key = `node_modules/${name}`;
  assert.equal(installed.version, fixtureLock.packages[key].version);
  assert.equal(lock.packages[key].integrity, fixtureLock.packages[key].integrity);
  if (name === pins.s2.name) {
    assert.equal(lock.packages[key].integrity, pins.s2.integrity);
    assert.equal(installed.gitHead, pins.s2.commit);
  }
}

const {outputFiles} = await build({
  absWorkingDir: fixture, entryPoints: ['menus-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', nodePaths: [join(dependencies, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8"><link rel="stylesheet" href="/menus-fixture.css"><style>body{margin:0}</style><div id="app"></div><script type="module" src="/menus-fixture.js"></script></html>';
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  else if (files.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(files.get(path));
  else response.writeHead(404).end();
});

async function metrics(page, selector, file) {
  await selector.evaluate(el => Promise.all(el.closest('[data-placement]')?.getAnimations().map(animation => animation.finished.catch(() => {})) ?? []));
  const bounds = await selector.boundingBox();
  assert(bounds, file);
  const pixels = await page.screenshot({path: join(output, file + '.png')});
  const image = PNG.sync.read(pixels);
  const x = Math.floor(bounds.x + 4);
  const y = Math.floor(bounds.y + bounds.height / 2);
  const first = (y * image.width + x) * 4;
  return {bounds, pixel: [...image.data.subarray(first, first + 4)]};
}

await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const report = {upstream: pins.s2, os: platform(), release: release(), browser: browser.version(), profiles: {}};
  for (const theme of ['light', 'dark']) {
    for (const density of ['fine', 'coarse']) {
      const name = `${theme}-${density}`;
      const context = await browser.newContext({
        viewport: {width: 640, height: 470}, deviceScaleFactor: 1, locale: 'en-US',
        colorScheme: theme, reducedMotion: 'reduce', hasTouch: density === 'coarse',
      });
      try {
        await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin);
        const actions = page.getByRole('button', {name: 'Actions', exact: true});
        const palette = page.getByRole('menu', {name: 'Actions'});
        const edit = page.getByRole('menuitem', {name: 'Edit', exact: true});
        const more = page.getByRole('menuitem', {name: 'Move to', exact: true});
        const folder = page.getByRole('menuitem', {name: 'Folder', exact: true});
        const local = page.getByRole('menuitem', {name: 'Local', exact: true});
        const active = async locator => {
          const handle = await locator.elementHandle();
          await page.waitForFunction(el => el === document.activeElement, handle, {timeout: 3000});
          await handle.dispose();
        };
        await actions.focus();
        await actions.press('ArrowDown');
        await edit.waitFor();
        const menu = await metrics(page, palette, name + '-menu');
        await active(edit);
        await page.keyboard.press('ArrowDown');
        await active(more);
        await page.keyboard.press('ArrowRight');
        await active(folder);
        const submenu = await metrics(page, folder, name + '-submenu');
        await page.keyboard.press('ArrowRight');
        await active(local);
        await page.keyboard.press('Escape');
        await active(folder);
        await page.keyboard.press('Escape');
        await active(more);
        await page.keyboard.press('Escape');
        await active(actions);

        const actionMenu = page.getByRole('button', {name: 'More actions'});
        await actionMenu.click();
        await edit.click();
        await active(actionMenu);

        const picker = page.getByRole('button', {name: /Material/}).first();
        await picker.click();
        const maple = page.getByRole('option', {name: 'Maple', exact: true});
        await maple.waitFor();
        const pickerPanel = await metrics(page, page.getByRole('listbox'), name + '-picker');
        await maple.click();
        assert.match(await picker.textContent(), /Maple/);

        const combo = page.getByRole('combobox', {name: 'Search materials'});
        await combo.fill('apl');
        await page.getByRole('option', {name: 'Maple', exact: true}).waitFor();
        assert.equal(await page.getByRole('option', {name: 'Granite', exact: true}).count(), 0);
        const comboPanel = await metrics(page, page.getByRole('listbox'), name + '-combo');
        await combo.press('ArrowDown');
        const input = await combo.elementHandle();
        await page.waitForFunction(el => document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent === 'Maple', input, {timeout: 3000});
        await combo.press('Enter');
        await page.waitForFunction(el => el.value === 'Maple', input, {timeout: 3000});
        await input.dispose();
        await active(combo);
        const trace = await page.evaluate(() => window.menuTrace);
        await page.goto(origin + '/?review');
        const reviewCombo = page.getByRole('combobox', {name: 'Review combo'});
        await reviewCombo.click();
        await page.keyboard.type('a');
        assert.equal(await reviewCombo.inputValue(), 'a');
        await page.getByRole('option', {name: 'Apple', exact: true}).waitFor({timeout: 3000});
        await page.keyboard.press('ArrowDown');
        const reviewInput = await reviewCombo.elementHandle();
        const readActive = el => document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent.trim();
        const activeOption = await page.waitForFunction(readActive, reviewInput, {timeout: 2000}).catch(async error => {
          const detail = await reviewCombo.evaluate(el => ({value: el.value, active: el === document.activeElement,
            id: el.getAttribute('aria-activedescendant'), expanded: el.getAttribute('aria-expanded'),
            options: [...document.querySelectorAll('[role="option"]')].map(option => [option.id, option.textContent, option.hasAttribute('data-focused')]),
          }));
          throw new Error(`${name} ArrowDown: ${JSON.stringify(detail)}`, {cause: error});
        });
        assert.equal(await activeOption.jsonValue(), 'Apple');
        await activeOption.dispose();
        await page.keyboard.type('p');
        assert.equal(await reviewCombo.inputValue(), 'ap');
        await page.waitForFunction(el => !el.getAttribute('aria-activedescendant'), reviewInput, {timeout: 3000});
        await reviewCombo.press('Enter');
        assert.equal(await reviewCombo.inputValue(), '');
        assert.deepEqual(await page.evaluate(() => window.menuTrace), []);
        await reviewCombo.press('Tab');
        await active(page.getByRole('button', {name: 'Next control'}));
        await reviewCombo.press('ArrowDown');
        assert.equal(await reviewCombo.getAttribute('aria-expanded'), 'true');
        const arrow = await page.locator('#review-field button').boundingBox();
        await page.mouse.move(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(20);
        assert.equal(await reviewCombo.getAttribute('aria-expanded'), 'false');
        await page.mouse.up();
        assert.equal(await reviewCombo.getAttribute('aria-expanded'), 'false');
        const reviewMenu = page.getByRole('button', {name: 'Review menu'});
        await reviewMenu.press('ArrowDown');
        const apple = page.getByRole('menuitem', {name: 'Apple', exact: true});
        await active(apple);
        await apple.press('a');
        await active(apple);
        await apple.press('Escape');
        await active(reviewMenu);
        await reviewMenu.press('ArrowDown');
        await active(apple);
        for (const key of ['s', 'a', 'v', 'e', 'Space']) await page.keyboard.press(key);
        await active(page.getByRole('menuitem', {name: 'Save as', exact: true}));
        assert.deepEqual(await page.evaluate(() => window.menuTrace), []);
        await reviewInput.dispose();
        await page.goto(origin + '/?review');
        await reviewCombo.fill('a');
        await page.getByRole('option', {name: 'Apple', exact: true}).waitFor({timeout: 3000});
        await reviewCombo.press('ArrowDown');
        const composingEditor = await reviewCombo.elementHandle();
        await page.waitForFunction(el => document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent.trim() === 'Apple', composingEditor);
        await composingEditor.dispose();
        // Synthetic DOM events exercise React Aria without a desktop input method.
        const composingKeys = [];
        for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'Escape']) {
          composingKeys.push(await reviewCombo.evaluate(async (el, key) => {
            el.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true, isComposing: true}));
            await new Promise(resolve => requestAnimationFrame(resolve));
            return {key, value: el.value, focused: el === document.activeElement,
              expanded: el.getAttribute('aria-expanded'),
              option: document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent.trim()};
          }, key));
        }
        assert.deepEqual(composingKeys, ['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].map(key => ({
          key, value: 'a', focused: true, expanded: 'true', option: 'Apple',
        })));
        assert.deepEqual(await page.evaluate(() => window.menuTrace), []);
        assert.deepEqual(errors, []);
        report.profiles[name] = {menu, submenu, picker: pickerPanel, combo: comboPanel, trace, review: 'passed', composingKeys};
      } finally {
        await context.close();
      }
    }
  }
  await writeFile(join(output, 'observed.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('Locked browser menu traces passed.');
} finally {
  await browser?.close();
  server.close();
}
