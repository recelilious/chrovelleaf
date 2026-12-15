import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {platform, release} from 'node:os';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {triggerModes} from './menu-trigger-modes.mjs';
import {nestedMenus, submenuEndpoint} from './nested-menus.mjs';
import {menuPointerTrajectory} from './menu-pointer-trajectory.mjs';
import {menuMotionRouting} from './menu-motion-routing.mjs';
import {menuReopenFocus} from './menu-reopen-focus.mjs';
import {menuTabCycle} from './menu-tab-cycle.mjs';
import {menuEscapeFocus} from './menu-escape-focus.mjs';
import {menuOutside} from './menu-outside.mjs';
import {menuChildRelease} from './menu-child-release.mjs';
import {menuCrossProcess, menuDeepDrag} from './menu-deep-drag.mjs';
import {menuLayouts} from './menu-layouts.mjs';
import {localizedOptions} from './menu-locale-filter.mjs';
import {asyncLoading} from './menu-async-loading.mjs';
import {commandMenuLoadingMotion} from './command-menu-loading-motion.mjs';
import {commandMenuLoading} from './command-menu-loading.mjs';
import {pickerAsyncPagination} from './picker-async-pagination.mjs';
import {virtualRows, virtualProviderFocus} from './menu-virtual-rows.mjs';
import {listenLoopback} from './listen-loopback.mjs';
import {menuDepthReader} from './menu-depth-reader.mjs';
import {menuCoarsePopover} from './menu-coarse-popover.mjs';
import {emptyMenuWidths, intrinsicMenuWidths, sharedMenuColumns, stationaryMenuPointer} from './menu-intrinsic-width.mjs';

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
  const {pathname: path, searchParams} = new URL(request.url, 'http://localhost');
  if (path === '/') response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
    (searchParams.has('coarse-menu') || searchParams.has('intrinsic-menu'))
      ? html.replace('<link', '<meta name="viewport" content="width=device-width,initial-scale=1"><link')
      : html);
  else if (files.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(files.get(path));
  else response.writeHead(404).end();
});

async function waitForPaint(page, selector) {
  const handle = await selector.elementHandle();
  try {
    await page.waitForFunction(element => {
      for (let node = element; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (node.hasAttribute('data-entering') || style.opacity !== '1' || style.visibility !== 'visible') return false;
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
  const pixels = await page.screenshot({path: join(output, file + '.png'), animations: 'disabled'});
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

async function optionSurface(page, anchor, file) {
  const list = page.getByRole('listbox');
  const popup = list.locator('xpath=ancestor::*[@data-placement][1]');
  await popup.waitFor();
  await popup.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const panel = await metrics(page, popup, file);
  const background = await popup.evaluate(element =>
    getComputedStyle(element).backgroundColor.match(/\d+/g).map(Number));
  assert.deepEqual(panel.pixel, [...background, 255], `${file} painted popup`);
  const anchorBounds = await anchor.boundingBox();
  const placement = await popup.getAttribute('data-placement');
  return {...panel, anchor: anchorBounds, placement};
}

async function groupBoundary(page, panel, file, coarse) {
  const first = await page.getByRole('option', {name: 'First', exact: true}).boundingBox();
  const stone = await page.getByText('Stone', {exact: true}).boundingBox();
  const marble = await page.getByRole('option', {name: 'Marble', exact: true}).boundingBox();
  const wood = await page.getByText('Wood', {exact: true}).boundingBox();
  assert.equal(stone.y, first.y + first.height, `${file} no divider before the first group`);
  const gap = wood.y - marble.y - marble.height;
  assert.equal(gap, coarse ? 15 : 12, `${file} divider gap`);
  const center = wood.y - gap / 2 - panel.bounds.y;
  const image = PNG.sync.read(await readFile(join(output, file + '.png')));
  const at = (x, y) => {
    const offset = 4 * (Math.floor(y) * image.width + Math.floor(x));
    return [...image.data.subarray(offset, offset + 4)];
  };
  const x = panel.bounds.x + panel.bounds.width / 2;
  const y = panel.bounds.y + center;
  const pixel = at(x, y);
  assert.notDeepEqual(pixel, panel.pixel, `${file} divider pixel`);
  assert.deepEqual(at(x, y - 3), panel.pixel);
  assert.deepEqual(at(x, y + 3), panel.pixel);
  return {divider: {center, pixel}, backdrop: at(0, 0)};
}

async function geometryCases(page, name, active) {
  const result = {};
  for (const direction of ['top', 'bottom']) {
    for (const rtl of [false, true]) {
      const scenario = `${direction}-${rtl ? 'rtl' : 'ltr'}`;
      await page.goto(`${origin}/?geometry=${direction}${rtl ? '&rtl' : ''}`);
      const picker = page.getByRole('button', {name: /Material/}).first();
      await picker.press('ArrowDown');
      const pickerFile = `${name}-geometry-${scenario}-picker`;
      const pickerPanel = await optionSurface(page, picker, pickerFile);
      const pickerBoundary = await groupBoundary(page, pickerPanel, pickerFile, name.endsWith('-coarse'));
      const first = page.getByRole('option', {name: 'First', exact: true});
      await active(first);
      await first.press('Escape');
      await active(picker);
      await page.getByRole('listbox').waitFor({state: 'hidden'});

      const combo = page.getByRole('combobox', {name: 'Search materials'});
      await combo.press('ArrowDown');
      const comboFile = `${name}-geometry-${scenario}-combo`;
      const comboPanel = await optionSurface(page, combo.locator('xpath=..'), comboFile);
      const comboBoundary = await groupBoundary(page, comboPanel, comboFile, name.endsWith('-coarse'));
      await active(combo);
      assert(await combo.evaluate(element =>
        document.getElementById(element.getAttribute('aria-activedescendant'))?.textContent === 'First'));
      await combo.press('Escape');
      await active(combo);
      await page.getByRole('listbox').waitFor({state: 'hidden'});
      result[scenario] = {picker: {...pickerPanel, ...pickerBoundary, focusRestored: true},
        combo: {...comboPanel, ...comboBoundary, focusRestored: true}};
    }
  }
  return result;
}

await mkdir(output, {recursive: true});
const origin = await listenLoopback(server);
let browser;
try {
  const readerMode = process.argv[4] === '--menu-depth-reader';
  const headedReader = readerMode && process.argv.includes('--headed');
  const args = ['--force-color-profile=srgb', '--disable-gpu'];
  if (headedReader) args.push('--force-renderer-accessibility=complete');
  browser = await chromium.launch({headless: !headedReader, args});
  const report = {upstream: pins.s2, os: platform(), release: release(), browser: browser.version(), profiles: {}};
  if (readerMode) {
    assert.equal(report.browser, '141.0.7390.37');
    report.menuDepthReader = await menuDepthReader(browser, origin, output, headedReader);
  } else if (process.argv[4] === '--coarse-popover') {
    assert.equal(report.browser, '141.0.7390.37');
    report.menuCoarsePopover = await menuCoarsePopover(browser, origin);
  } else if (process.argv[4] === '--intrinsic-width') {
    assert.equal(report.browser, '141.0.7390.37');
    report.intrinsicMenuWidths = await intrinsicMenuWidths(browser, origin);
    report.sharedMenuColumns = await sharedMenuColumns(browser, origin);
    report.sharedMenuColumnsArial = await sharedMenuColumns(browser, origin, true);
    report.statusMenuWidths = await emptyMenuWidths(browser, origin);
    report.stationaryMenuPointer = await stationaryMenuPointer(browser, origin);
  } else if (process.argv[4] === '--trigger-modes') {
    report.triggerModes = await triggerModes(browser, origin, output, waitForPaint);
  } else if (process.argv[4] === '--nested') {
    report.nested = await nestedMenus(browser, origin, output, waitForPaint);
  } else if (process.argv[4] === '--submenu-endpoint') {
    report.submenuEndpoint = await submenuEndpoint(browser, origin);
  } else if (process.argv[4] === '--pointer-trajectory') {
    report.pointerTrajectory = await menuPointerTrajectory(browser, origin);
  } else if (process.argv[4] === '--motion-routing') {
    report.motionRouting = await menuMotionRouting(browser, origin, output);
  } else if (process.argv[4] === '--reopen-focus') {
    report.reopenFocus = await menuReopenFocus(browser, origin);
  } else if (process.argv[4] === '--tab-cycle') {
    report.tabCycle = await menuTabCycle(browser, origin);
  } else if (process.argv[4] === '--outside') {
    report.outside = await menuOutside(browser, origin);
  } else if (process.argv[4] === '--child-release') {
    report.childRelease = await menuChildRelease(browser, origin);
  } else if (['--deep-drag', '--deep-drag-reduced'].includes(process.argv[4])) {
    const reduced = process.argv[4] === '--deep-drag-reduced';
    report.deepDrag = await menuDeepDrag(browser, origin, reduced);
    report.deepDragMotion = reduced ? 'reduce' : 'no-preference';
  } else if (process.argv[4] === '--windows-cross-process') {
    report.windowsCrossProcess = await menuCrossProcess(browser, origin);
  } else if (process.argv[4] === '--windows-held-capture') {
    report.windowsCapture = (await menuDeepDrag(browser, origin, false, true)).right;
  } else if (process.argv[4] === '--escape-focus') {
    report.escapeFocus = await menuEscapeFocus(browser, origin);
  } else if (process.argv[4] === '--layout') {
    report.cases = await menuLayouts(browser, origin, output, waitForPaint);
  } else if (process.argv[4] === '--locale-filter') {
    report.localizedOptions = await localizedOptions(browser, origin);
  } else if (process.argv[4] === '--command-menu-loading-motion') {
    assert.equal(report.browser, '141.0.7390.37');
    report.commandMenuLoadingMotion = await commandMenuLoadingMotion(browser, origin, output);
  } else if (process.argv[4] === '--command-menu-loading') {
    assert.equal(report.browser, '141.0.7390.37');
    report.commandMenuLoading = await commandMenuLoading(browser, origin);
  } else if (process.argv[4] === '--picker-async-pagination') {
    report.pickerAsyncPagination = await pickerAsyncPagination(browser, origin);
  } else if (process.argv[4] === '--async-loading') {
    report.asyncLoading = await asyncLoading(browser, origin);
  } else if (process.argv[4] === '--virtual-rows') {
    report.virtualRows = await virtualRows(browser, origin);
  } else if (process.argv[4] === '--virtual-provider') {
    report.virtualProvider = await virtualProviderFocus(browser, origin);
  } else for (const theme of ['light', 'dark']) {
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
        const pickerPanel = await optionSurface(page, picker, name + '-picker');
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
        const comboPanel = await optionSurface(page, combo.locator('xpath=..'), name + '-combo');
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
        const geometry = await geometryCases(page, name, active);
        assert.deepEqual(errors, []);
        report.profiles[name] = {menu, submenu, picker: pickerPanel, combo: comboPanel,
          trace, parts, review: 'passed', composingKeys, geometry};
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
