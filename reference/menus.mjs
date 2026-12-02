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

async function waitForPaint(page, selector) {
  const handle = await selector.elementHandle();
  try {
    await page.waitForFunction(element => {
      for (let node = element; node; node = node.parentElement) {
        if (node.hasAttribute('data-entering') || getComputedStyle(node).opacity !== '1') return false;
      }
      return true;
    }, handle, {timeout: 3000});
  } finally {
    await handle.dispose();
  }
}

async function metrics(page, selector, file, heading = false) {
  await waitForPaint(page, selector);
  const bounds = await selector.boundingBox();
  assert(bounds, file);
  const pixels = await page.screenshot({path: join(output, file + '.png')});
  const image = PNG.sync.read(pixels);
  const offset = (x, y) => 4 * (y * image.width + x);
  const first = offset(Math.floor(bounds.x + 4), Math.floor(bounds.y + (heading ? 3 : bounds.height / 2)));
  const pixel = [...image.data.subarray(first, first + 4)];
  if (!heading) return {bounds, pixel};
  let ink = 0;
  for (let y = Math.ceil(bounds.y + bounds.height / 4); y < Math.floor(bounds.y + bounds.height * 3 / 4); y++) {
    for (let x = Math.ceil(bounds.x + 4); x < Math.floor(bounds.x + bounds.width - 4); x++) {
      if (Math.abs(image.data[offset(x, y)] - pixel[0]) >= 20) ink++;
    }
  }
  return {bounds, pixel, ink};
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
        let page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin);
        const actions = page.getByRole('button', {name: 'Actions', exact: true});
        const palette = page.getByRole('menu', {name: 'Actions'});
        const edit = page.getByRole('menuitem', {name: 'Edit', exact: true});
        const more = page.getByRole('menuitem', {name: 'Move to', exact: true});
        const folder = page.getByRole('menuitem', {name: 'Folder', exact: true});
        const local = page.getByRole('menuitem', {name: 'Local', exact: true});
        const parts = {};
        const measure = (part, locator) => metrics(page, locator, `${name}-${part}`, part.endsWith('Section'));
        const focusKey = () => page.evaluate(() => {
          const label = document.activeElement?.textContent.trim();
          return label === 'Move to' ? 'more' : label?.toLowerCase();
        });
        const active = async locator => {
          const handle = await locator.elementHandle();
          try {
            await page.waitForFunction(el => el === document.activeElement, handle, {timeout: 3000});
          } catch (error) {
            const focus = await page.evaluate(() => {
              const el = document.activeElement;
              return [el?.tagName, el?.getAttribute('role'), el?.textContent.trim().slice(0, 60)];
            });
            throw new Error(`${name} ${locator}: active element ${JSON.stringify(focus)}`, {cause: error});
          } finally {
            await handle.dispose();
          }
        };
        await actions.focus();
        await actions.press('ArrowDown');
        await edit.waitFor();
        const menu = await metrics(page, palette, name + '-menu');
        await active(edit);
        parts.MenuTrigger = {opened: await palette.isVisible(), initial: await focusKey()};
        parts.MenuItem = await measure('MenuItem', edit);
        parts.MenuSection = await measure('MenuSection', page.getByText('Tools', {exact: true}));
        await page.keyboard.press('ArrowDown');
        await active(more);
        parts['SubmenuTrigger.anchor'] = await measure('SubmenuTrigger.anchor', more);
        await page.keyboard.press('ArrowRight');
        await active(folder);
        const submenu = await metrics(page, folder, name + '-submenu');
        parts.SubmenuTrigger = {first: await focusKey()};
        await page.keyboard.press('ArrowRight');
        await active(local);
        parts.SubmenuTrigger.second = await focusKey();
        await page.keyboard.press('Escape');
        await active(folder);
        parts.SubmenuTrigger.innerReturn = await focusKey();
        await page.keyboard.press('Escape');
        await active(more);
        parts.SubmenuTrigger.outerReturn = await focusKey();
        await page.keyboard.press('Escape');
        await active(actions);
        parts.MenuTrigger.restored = await focusKey();

        await actions.press('ArrowDown');
        await active(edit);
        await page.keyboard.press('ArrowDown');
        await active(more);
        await page.keyboard.press('ArrowDown');
        const unavailable = page.getByRole('menuitem', {name: /Export/});
        await active(unavailable);
        parts['UnavailableMenuItemTrigger.anchor'] = await measure('UnavailableMenuItemTrigger.anchor', unavailable);
        const beforeUnavailable = await page.evaluate(() => window.menuTrace.filter(([event]) => event === 'action').length);
        await page.keyboard.press('ArrowRight');
        const explanation = page.getByText('Save the file before exporting.', {exact: true});
        await explanation.waitFor({timeout: 3000});
        await page.screenshot({path: join(output, name + '-unavailable.png')});
        parts.UnavailableMenuItemTrigger = {
          explained: await explanation.isVisible(),
          committed: await page.evaluate(before => window.menuTrace.filter(([event]) => event === 'action').length > before, beforeUnavailable),
          child: await explanation.evaluate(element => element.closest('[role]')?.getAttribute('role')),
        };
        await page.mouse.click(620, 440);
        await explanation.waitFor({state: 'hidden', timeout: 3000});
        parts.UnavailableMenuItemTrigger.dismissed = await explanation.isHidden();
        await palette.waitFor({state: 'hidden', timeout: 3000});

        const actionMenu = page.getByRole('button', {name: 'More actions'});
        await actionMenu.click();
        parts.ActionMenu = {opened: await edit.isVisible()};
        await edit.click();
        await active(actionMenu);
        parts.ActionMenu.restored = await actionMenu.evaluate(el => el === document.activeElement);
        parts.ActionMenu.action = await page.evaluate(() => window.menuTrace.filter(([event]) => event === 'action').at(-1)?.[1]);

        const picker = page.getByRole('button', {name: /Material/}).first();
        await picker.click();
        const maple = page.getByRole('option', {name: 'Maple', exact: true});
        await maple.waitFor();
        const pickerPanel = await metrics(page, page.getByRole('listbox'), name + '-picker');
        parts.PickerSection = await measure('PickerSection', page.getByText('Wood', {exact: true}));
        await maple.click();
        assert.match(await picker.textContent(), /Maple/);
        await picker.click();
        await maple.waitFor();
        parts.PickerItem = await measure('PickerItem', maple);
        parts.PickerItem.selected = await maple.getAttribute('aria-selected') === 'true';
        await page.mouse.click(620, 440);
        await maple.waitFor({state: 'hidden', timeout: 3000});

        const combo = page.getByRole('combobox', {name: 'Search materials'});
        await combo.fill('apl');
        await page.getByRole('option', {name: 'Maple', exact: true}).waitFor();
        assert.equal(await page.getByRole('option', {name: 'Granite', exact: true}).count(), 0);
        const comboPanel = await metrics(page, page.getByRole('listbox'), name + '-combo');
        parts.ComboBoxSection = await measure('ComboBoxSection', page.getByText('Wood', {exact: true}));
        await combo.press('ArrowDown');
        const input = await combo.elementHandle();
        await page.waitForFunction(el => document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent === 'Maple', input, {timeout: 3000});
        parts.ComboBoxItem = await measure('ComboBoxItem', page.getByRole('option', {name: 'Maple', exact: true}));
        parts.ComboBoxItem.active = await combo.evaluate(element =>
          document.getElementById(element.getAttribute('aria-activedescendant'))?.textContent === 'Maple');
        await combo.press('Enter');
        await page.waitForFunction(el => el.value === 'Maple', input, {timeout: 3000});
        await input.dispose();
        await active(combo);
        const search = page.getByRole('searchbox', {name: 'Autocomplete'});
        await search.focus();
        await search.press('ArrowDown');
        const editor = await search.elementHandle();
        const apparentFocus = el => document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent.trim();
        try {
          await page.waitForFunction(el => document.getElementById(el.getAttribute('aria-activedescendant'))
            ?.textContent.trim() === 'Granite', editor, {timeout: 3000});
          parts.Autocomplete = {
            active: (await search.evaluate(apparentFocus)).toLowerCase(),
            editorFocused: await search.evaluate(el => el === document.activeElement),
          };
          await search.press('Enter');
          parts.Autocomplete.action = await page.evaluate(() => window.menuTrace.filter(([event]) => event === 'action').at(-1)?.[1]);
        } finally {
          await editor.dispose();
        }
        const trace = await page.evaluate(() => window.menuTrace);
        parts.PickerItem.committed = trace.find(([event]) => event === 'picker')?.[1];
        parts.ComboBoxItem.committed = trace.find(([event]) => event === 'combo')?.[1];
        await page.close();
        page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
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
        await page.locator('[data-placement]').waitFor({state: 'detached', timeout: 3000});
        const reviewMenu = page.getByRole('button', {name: 'Review menu'});
        await reviewMenu.focus();
        await reviewMenu.press('ArrowDown');
        const apple = page.getByRole('menuitem', {name: 'Apple', exact: true});
        await active(apple);
        await waitForPaint(page, apple);
        await page.keyboard.press('a');
        await active(apple);
        assert.deepEqual(await page.evaluate(() => window.menuTrace), []);
        // Start the second typeahead check with a new search buffer.
        await page.reload();
        await reviewMenu.focus();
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
        report.profiles[name] = {menu, submenu, picker: pickerPanel, combo: comboPanel,
          trace, parts, review: 'passed', composingKeys};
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
