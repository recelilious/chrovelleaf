import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertNumericLocaleContext, source as numericCurrency} from '../tools/numeric-locale-source.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.env.NUMBERS_REFERENCE_DIR ?? directory);
const output = resolve(process.env.NUMBERS_REFERENCE_OUTPUT ?? join(directory, 'artifacts', 'numbers'));
const require = createRequire(join(dependencies, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const {NumberParser} = require('@internationalized/number');
const {s2} = JSON.parse(await readFile(join(directory, '../research/upstreams.json'), 'utf8'));
const {packages} = JSON.parse(await readFile(join(dependencies, 'package-lock.json'), 'utf8'));
const upstream = join(dependencies, 'node_modules', s2.name);
const installed = require(join(upstream, 'package.json'));
assert.deepEqual([installed.version, installed.gitHead], [s2.version, s2.commit]);
const locked = packages[`node_modules/${s2.name}`];
assert.deepEqual([locked.version, locked.resolved, locked.integrity], [s2.version, s2.tarball, s2.integrity]);
for (const [name, version] of [['react-aria', '3.53.1'], ['react-aria-components', '1.22.1'],
  ['react-stately', '3.51.0'], ['@internationalized/number', '3.6.9']]) {
  assert.equal(packages[`node_modules/${name}`].version, version);
  assert.equal(require(join(dependencies, 'node_modules', name, 'package.json')).version, version);
}

const {outputFiles} = await build({
  stdin: {contents: await readFile(join(directory, 'numbers-fixture.jsx'), 'utf8'),
    loader: 'jsx', resolveDir: dependencies, sourcefile: 'numbers-fixture.jsx'},
  outfile: join(output, 'numbers.js'),
  bundle: true,
  write: false,
  format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'}
});
const css = `:root { --s2-font-family-sans: Arial; font-family: Arial, sans-serif }
body { margin: 16px } .row { display: grid; align-items: start;
  grid-template-columns: 208px 224px 224px; gap: 28px; margin-bottom: 12px }
#behavior { display: grid; gap: 12px; width: 240px }`;
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Spectrum numeric inputs</title>
  <link rel="stylesheet" href="/numbers.css"><style>${css}</style>
  <div id="app"></div><script type="module" src="/numbers.js"></script></html>`;
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const desktopTabBlur = process.argv.includes('--tab-blur');
const desktopFocusOnly = process.argv.includes('--windows-system-focus');
const observeWindowBlur = desktopFocusOnly || (process.argv.includes('--stepper-repeat-only') && process.env.NUMBERS_REFERENCE_HEADFUL === '1');
const currencyOnly = process.argv.includes('--currency-only');
const origin = currencyOnly ? 'https://numbers.test' : 'http://numbers.test';
if (observeWindowBlur) {
  // Playwright 1.56.1 enables focus emulation on its own Chromium session.
  // Disable that command for this process so minimizing the actual window can
  // change document focus. A separate CDP session cannot undo the override.
  const {CRSession} = require(join(dependencies, 'node_modules/playwright-core/lib/server/chromium/crConnection.js'));
  const send = CRSession.prototype.send;
  CRSession.prototype.send = function(method, params, ...rest) {
    if (method === 'Emulation.setFocusEmulationEnabled' && params.enabled) params = {enabled: false};
    return send.call(this, method, params, ...rest);
  };
}
const browser = await chromium.launch({headless: !observeWindowBlur,
  args: ['--force-color-profile=srgb', '--disable-gpu', ...(desktopFocusOnly ? ['--force-renderer-accessibility'] : [])]});
assert.equal(browser.version(), '141.0.7390.37');
await mkdir(output, {recursive: true});

async function makePage(colorScheme, deviceScaleFactor, path, hasTouch = false) {
  const context = await browser.newContext({viewport: {width: 760, height: 580}, colorScheme,
    deviceScaleFactor, locale: numericCurrency.chromiumLocale, reducedMotion: 'no-preference', hasTouch});
  const errors = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
    if (url.pathname === '/favicon.ico') return route.fulfill({status: 204});
    const body = files.get(url.pathname);
    assert(body, url.pathname);
    return route.fulfill({body, contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript'});
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + path);
  await assertNumericLocaleContext(page);
  await page.locator(path === '?matrix' ? '#matrix input' : '#behavior input').first().waitFor({state: 'attached', timeout: 8000})
    .catch(error => { throw new AggregateError([error, ...errors.map(reason => new Error(reason))]); });
  assert.deepEqual(errors, []);
  return page;
}

async function focusSample(page) {
  const group = page.locator('.number [role=group]');
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return group.evaluate(group => {
    const elements = [group, group.querySelector('input'), group.querySelector('[slot=decrement]'),
      group.querySelector('[slot=increment]')];
    return {
      active: ['group', 'editor', 'decrease', 'increase'][elements.indexOf(document.activeElement)]
        ?? (document.activeElement === document.body ? 'body'
          : document.activeElement.id === 'before' ? 'before' : 'next'),
      draft: elements[1].value,
      outlines: elements.map(el => {
        const css = getComputedStyle(el);
        return css.outlineStyle === 'none' ? null : [css.outlineColor, css.outlineWidth, css.outlineOffset];
      }),
      focusVisible: elements.map(el => el.hasAttribute('data-focus-visible')),
      cssFocusVisible: elements[1].matches(':focus-visible'),
      changes: window.numericEvents.splice(0)
    };
  });
}

async function focusBehavior(theme) {
  const page = await makePage(theme, 1, '?focus');
  const trace = {};
  const amount = page.getByRole('textbox', {name: 'Amount'});
  const increase = page.getByRole('button', {name: 'Increase Amount'});
  const label = page.locator('.number label');
  const before = page.locator('#before');
  const after = page.locator('#after-amount');
  const mark = async name => { trace[name] = await focusSample(page); };
  const scriptFocus = target => target.evaluate(el => el.focus());
  const scriptBlur = target => target.evaluate(el => el.blur());
  await mark('idle');
  await scriptFocus(amount);
  await mark('initial-programmatic');
  await amount.click();
  await mark('editor-click-on-ring');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await mark('editor-keys');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('1');
  await mark('editor-type');
  await page.keyboard.press('Escape');
  await mark('editor-escape');
  await page.keyboard.press('Tab');
  await mark('tab-out');
  await page.keyboard.press('Shift+Tab');
  await mark('shift-tab-in');
  await page.keyboard.press('Shift+Tab');
  await mark('shift-tab-out');
  await page.keyboard.press('Tab');
  await mark('tab-in');
  await before.click();
  await amount.click();
  await mark('direct-editor-click');
  await scriptFocus(before);
  await page.keyboard.down('Tab');
  await mark('tab-enter-held-from-before');
  await page.keyboard.up('Tab');
  await amount.click();
  await mark('stationary-editor-click-after-tab');
  await scriptFocus(after);
  await page.keyboard.down('Shift');
  await page.keyboard.down('Tab');
  await mark('shift-tab-enter-held-from-after');
  await page.keyboard.up('Tab');
  await page.keyboard.up('Shift');
  await before.click();
  await label.click();
  await mark('label-click');
  await before.click();
  await scriptFocus(amount);
  await mark('programmatic-after-pointer');
  await scriptBlur(amount);
  await page.keyboard.press('Escape');
  await scriptFocus(amount);
  await mark('programmatic-after-keyboard');
  await scriptBlur(amount);
  await before.click();
  await page.keyboard.press('Tab');
  await amount.hover();
  await mark('pointer-move-on-ring');

  await increase.click();
  await mark('stepper-from-keyboard-editor');
  await before.click();
  await increase.hover();
  await page.mouse.down();
  await mark('stepper-down');
  await page.waitForFunction(() => window.numericEvents.length >= 1, undefined, {timeout: 2000});
  await mark('stepper-repeat');
  await page.mouse.move(735, 30);
  await page.mouse.up();
  await mark('stepper-release-outside');
  await page.keyboard.press('ArrowDown');
  await mark('stepper-then-arrow');
  await page.keyboard.press('Escape');
  await mark('stepper-then-escape');
  await scriptBlur(amount);
  await scriptFocus(increase);
  await mark('programmatic-stepper-after-keyboard');
  await page.keyboard.press('Space');
  await mark('keyboard-stepper-activation');
  await page.keyboard.down('Space');
  await mark('keyboard-stepper-down');
  await page.waitForFunction(() => window.numericEvents.length >= 1, undefined, {timeout: 2000});
  await mark('keyboard-stepper-repeat');
  await page.keyboard.up('Space');
  await page.waitForTimeout(90);
  await mark('keyboard-stepper-up');
  await page.keyboard.down('Space');
  await mark('keyboard-stepper-cancel-start');
  await scriptBlur(increase);
  await page.waitForTimeout(440);
  await page.keyboard.up('Space');
  await mark('keyboard-stepper-cancel');
  await page.evaluate(() => window.setNumericNumber(7));
  await increase.click({button: 'right'});
  await scriptFocus(increase);
  await mark('programmatic-stepper-after-pointer');
  await scriptFocus(amount);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.setNumericDisabled(true));
  await mark('disabled');
  await page.waitForTimeout(180);
  await mark('disabled-settled');
  await page.evaluate(() => window.setNumericDisabled(false));
  await mark('reenabled');
  await scriptFocus(amount);
  await mark('focus-after-reenable');
  await scriptBlur(amount);
  await mark('blur');
  await increase.dispatchEvent('click', {detail: 0, pointerType: ''});
  await mark('virtual-stepper');
  await page.keyboard.press('Space');
  await mark('virtual-stepper-space');
  await page.keyboard.press('Shift+Tab');
  await mark('stepper-shift-tab');
  await page.context().close();

  const touchPage = await makePage(theme, 1, '?focus', true);
  const cdp = await touchPage.context().newCDPSession(touchPage);
  const bounds = await touchPage.getByRole('button', {name: 'Increase Amount'}).boundingBox();
  const touchPoints = [{x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2}];
  await touchPage.evaluate(() => window.setNumericNumber(9));
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints});
  trace['touch-down'] = await focusSample(touchPage);
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  trace['touch-tap'] = await focusSample(touchPage);
  const touchAmount = touchPage.getByRole('textbox', {name: 'Amount'});
  await touchPage.locator('#before').click();
  await touchPage.mouse.move(735, 30);
  await touchPage.keyboard.press('Escape');
  await scriptFocus(touchAmount);
  trace['script-after-host-key'] = await focusSample(touchPage);
  await touchPage.keyboard.press('Escape');
  await scriptBlur(touchAmount);
  await touchAmount.hover();
  await touchPage.mouse.move(735, 30);
  await scriptFocus(touchAmount);
  trace['script-after-host-pointer-move'] = await focusSample(touchPage);
  await touchPage.evaluate(() => window.setNumericReadOnly(true));
  await touchAmount.click();
  await scriptFocus(touchPage.locator('#after-amount'));
  await touchPage.keyboard.down('Shift');
  await touchPage.keyboard.down('Tab');
  trace['shift-tab-enter-held-read-only'] = await focusSample(touchPage);
  await touchPage.keyboard.up('Tab');
  await touchPage.keyboard.up('Shift');
  await touchPage.evaluate(() => {
    window.setNumericReadOnly(false);
    window.setNumericNumber(NaN);
  });
  await touchAmount.click();
  await scriptFocus(touchPage.locator('#before'));
  await touchPage.keyboard.down('Tab');
  trace['tab-enter-held-empty'] = await focusSample(touchPage);
  await touchPage.keyboard.up('Tab');
  await touchPage.context().close();
  return trace;
}

async function mixedFocus(theme) {
  const {PNG} = require('pngjs');
  const scenarios = {
    'editor-entry': ['editor'],
    'stepper-entry': ['increase', 'editor'],
    'editor-first': ['editor', 'increase', 'editor'],
    'outside-reset': ['increase', 'before', 'editor'],
    'explicit-blur': ['increase', 'editor', 'blur'],
    'editor-draft': ['editor', 'edit'],
    'stepper-draft': ['increase', 'editor', 'edit']
  };
  const trace = {};
  for (const [name, path] of Object.entries(scenarios)) {
    const page = await makePage(theme, 1, '?focus');
    const group = page.locator('.number [role=group]');
    const editor = page.getByRole('textbox', {name: 'Amount'});
    const targets = {editor, increase: page.getByRole('button', {name: 'Increase Amount'}), before: page.locator('#before')};
    await page.evaluate(() => {
      window.mixedFocusEvents = [];
      for (const type of ['focusin', 'focusout', 'blur']) {
        document.addEventListener(type, event => window.mixedFocusEvents.push([
          type, event.target.getAttribute('slot') || (event.target.tagName === 'INPUT' ? 'editor' : event.target.id),
          event.isTrusted
        ]), true);
      }
    });
    for (const target of path) {
      if (target === 'blur') await editor.evaluate(el => el.blur());
      else if (target === 'edit') {
        await page.keyboard.press('Control+a');
        await page.keyboard.insertText('6');
      }
      else await targets[target].evaluate(el => el.focus());
    }
    const states = {};
    const mark = async state => {
      await page.waitForTimeout(175);
      const bounds = await group.boundingBox();
      const x = Math.round(bounds.x);
      const y = Math.round(bounds.y + bounds.height / 2);
      const image = PNG.sync.read(await page.screenshot({clip: {x: x - 5, y, width: 9, height: 1}}));
      const pixels = Array.from({length: image.width}, (_, column) =>
        Array.from(image.data.subarray(column * 4, column * 4 + 3)));
      const {active, outlines, draft, changes} = await focusSample(page);
      states[state] = {active, outline: outlines[0], draft, changes, pixels, ...await group.evaluate(group => ({
        focusWithin: group.hasAttribute('data-focus-within'),
        border: getComputedStyle(group).borderLeftColor,
        events: window.mixedFocusEvents.splice(0)
      }))};
    };
    await mark('before-disable');
    await page.evaluate(() => window.setNumericDisabled(true));
    await mark('disabled');
    await editor.evaluate(el => el.focus());
    await mark('focus-while-disabled');
    await page.evaluate(() => window.setNumericDisabled(false));
    await mark('reenabled');
    await targets.before.evaluate(el => el.focus());
    await mark('outside-focus');
    trace[name] = states;
    await page.context().close();
  }
  return trace;
}

async function mixedPaintLifecycle(theme) {
  const {PNG} = require('pngjs');
  const paths = {
    'retained-reentry': ['increase', 'editor', 'disable', 'enable', 'editor',
      'disable', 'enable', 'editor', 'blur', 'editor', 'disable'],
    'peer-reset': ['increase', 'editor', 'disable', 'enable', 'peer',
      'editor', 'disable', 'enable', 'peer', 'peer-increase', 'peer', 'disable-peer', 'enable-peer', 'editor'],
    'pointer-transfer': ['pointer', 'increase', 'editor', 'disable', 'enable', 'outside'],
    'stepper-only': ['increase', 'disable', 'enable'],
    'disable-after-editor-stepper': ['editor', 'increase', 'disable', 'enable'],
    'outside-signal': ['increase', 'editor', 'disable', 'enable', 'outside-unreported', 'notify'],
    'outside-and-clear': ['increase', 'editor', 'disable', 'enable', 'outside-and-clear', 'notify']
  };
  const trace = {};
  for (const [name, path] of Object.entries(paths)) {
    const page = await makePage(theme, 1, '?focus');
    const amount = page.getByRole('textbox', {name: 'Amount'});
    const peer = page.getByRole('textbox', {name: 'Price'});
    const before = page.locator('#before');
    const group = input => page.locator('[role=group]').filter({has: input});
    const mainGroup = group(amount);
    const peerGroup = group(peer);
    const targets = {editor: amount, peer, outside: before,
      increase: page.getByRole('button', {name: 'Increase Amount'}),
      'peer-increase': peerGroup.locator('[slot=increment]'),
      'outside-unreported': page.locator('#after-amount')};
    const sample = async group => {
      const bounds = await group.boundingBox();
      const x = Math.round(bounds.x);
      const y = Math.round(bounds.y + bounds.height / 2);
      const image = PNG.sync.read(await page.screenshot({clip: {x: x - 5, y, width: 6, height: 1}}));
      const pixels = Array.from({length: image.width}, (_, column) =>
        Array.from(image.data.subarray(column * 4, column * 4 + 3)));
      const states = await group.evaluate(el => ({
        focused: el.contains(document.activeElement),
        armed: el.hasAttribute('data-focus-within'),
        disabled: el.hasAttribute('data-disabled')
      }));
      return {...states, pixels};
    };
    trace[name] = [];
    for (const action of path) {
      if (action === 'pointer') await before.click();
      else if (action === 'blur') await amount.evaluate(el => el.blur());
      else if (action === 'outside-and-clear') await targets['outside-unreported'].evaluate(el => {
        el.focus();
        el.blur();
      });
      else if (action.endsWith('-peer')) {
        await page.evaluate(disabled => window.setNumericPeerDisabled(disabled), action === 'disable-peer');
      } else if (action === 'disable' || action === 'enable') {
        await page.evaluate(disabled => window.setNumericDisabled(disabled), action === 'disable');
      } else if (action !== 'notify') await targets[action].evaluate(el => el.focus());
      await page.waitForTimeout(175);
      const active = await page.evaluate(() => document.activeElement === document.body ? 'body' :
        document.activeElement.id === 'before' ? 'before' : document.activeElement.tagName.toLowerCase());
      trace[name].push({action, active, amount: await sample(mainGroup), peer: await sample(peerGroup)});
    }
    await page.context().close();
  }
  return trace;
}

async function siblingModality() {
  const page = await makePage('light', 1, '?focus');
  const editor = page.getByRole('textbox', {name: 'Amount'});
  const sibling = page.locator('#after-amount');
  const bounds = await sibling.boundingBox();
  const focus = target => target.evaluate(el => el.focus());
  const sample = async () => {
    const {active, outlines} = await focusSample(page);
    return [active === 'editor', active === 'next', outlines[0]];
  };
  await focus(sibling);
  await page.keyboard.press('Escape');
  await focus(editor);
  const keyboardEntry = await sample();
  await page.mouse.move(bounds.x + 2, bounds.y + 2);
  const pointerWhileFocused = await sample();
  await focus(sibling);
  await page.mouse.move(bounds.x + 4, bounds.y + 2);
  await focus(editor);
  const pointerEntry = await sample();
  await focus(sibling);
  await page.keyboard.press('Escape');
  await focus(editor);
  const keyboardReturn = await sample();
  await page.context().close();
  return {keyboardEntry, pointerWhileFocused, pointerEntry, keyboardReturn};
}

async function reentrantOutsideFocus(theme) {
  const {PNG} = require('pngjs');
  const trace = {};
  for (const action of ['redirect', 'clear']) {
    const page = await makePage(theme, 1, '?focus');
    const amount = page.getByRole('textbox', {name: 'Amount'});
    const group = page.locator('[role=group]').filter({has: amount});
    const sample = async () => {
      await page.waitForTimeout(175);
      const {active, outlines} = await focusSample(page);
      const {x, y, height} = await group.boundingBox();
      const image = PNG.sync.read(await page.screenshot({clip: {
        x: Math.round(x) - 5, y: Math.round(y + height / 2), width: 6, height: 1
      }}));
      const pixels = Array.from({length: image.width}, (_, column) =>
        Array.from(image.data.subarray(column * 4, column * 4 + 3)));
      return {active, outline: outlines[0], pixels};
    };
    await page.getByRole('button', {name: 'Increase Amount'}).evaluate(el => el.focus());
    await sample();
    await amount.evaluate(el => el.focus());
    await sample();
    await page.evaluate(() => window.setNumericDisabled(true));
    await sample();
    await page.evaluate(() => window.setNumericDisabled(false));
    const retained = await sample();
    const events = await amount.evaluate((editor, action) => {
      const sibling = document.querySelector('#after-amount');
      const events = [];
      const capture = event => events.push({
        target: event.target === sibling ? 'sibling' : event.target === editor ? 'editor' : 'other',
        trusted: event.isTrusted,
        activeIsTarget: document.activeElement === event.target
      });
      document.addEventListener('focus', capture, true);
      sibling.addEventListener('focus', () => {
        events.push({target: 'sibling-callback', activeIsTarget: document.activeElement === sibling});
        if (action === 'redirect') editor.focus();
        else sibling.blur();
      }, {once: true});
      sibling.focus();
      document.removeEventListener('focus', capture, true);
      return events;
    }, action);
    const afterSibling = await sample();
    await page.evaluate(() => window.setNumericDisabled(true));
    const disabled = await sample();
    await page.evaluate(() => window.setNumericDisabled(false));
    const enabled = await sample();
    trace[action] = {retained, events, afterSibling, disabled, enabled};
    await page.context().close();
  }
  return trace;
}

async function focusLifecycle(theme) {
  const page = await makePage(theme, 1, '?focus');
  const amount = page.getByRole('textbox', {name: 'Amount'});
  const increase = page.getByRole('button', {name: 'Increase Amount'});
  const before = page.locator('#before');
  const trace = {};
  const sample = async name => { trace[name] = await focusSample(page); };
  const disable = value => page.evaluate(disabled => window.setNumericDisabled(disabled), value);
  const focus = target => target.evaluate(el => el.focus());
  const blur = target => target.evaluate(el => el.blur());

  await focus(amount);
  await sample('script-focus-before-input');
  await disable(true);
  await sample('disable-keyboard-direct');
  await page.waitForTimeout(180);
  await sample('disable-keyboard-settled');
  await disable(false);
  await sample('reenable-keyboard');
  await before.click();
  await sample('after-unrelated-pointer-press');
  await focus(amount);
  await sample('script-after-unrelated-pointer-press');
  await disable(true);
  await sample('disable-pointer-direct');
  await disable(false);
  await sample('reenable-pointer');
  await focus(before);
  await page.keyboard.press('Escape');
  await focus(amount);
  await sample('script-after-unrelated-key');
  await page.mouse.move(735, 30);
  await sample('host-pointer-move-while-focused');
  await blur(amount);
  await sample('explicit-blur');
  await focus(amount);
  await sample('script-after-unrelated-pointer-move');
  await blur(amount);
  await disable(true);
  await sample('disable-after-explicit-blur');
  await disable(false);

  const focusInHandler = event => before.evaluate((element, type) => {
    element.addEventListener(type, () => document.querySelector('.number input').focus(), {once: true});
  }, event);
  await focusInHandler('click');
  await before.click();
  await sample('script-during-unrelated-click');
  await focus(before);
  await focusInHandler('keydown');
  await page.keyboard.down('Escape');
  await sample('script-during-unrelated-key');
  await page.keyboard.up('Escape');
  await blur(amount);

  await focus(increase);
  await page.keyboard.down('Space');
  await sample('early-release-stepper-down');
  await blur(increase);
  await page.keyboard.up('Space');
  await page.waitForTimeout(480);
  await sample('early-release-after-stepper-blur');
  await page.evaluate(() => window.setNumericNumber(9));
  await focus(increase);
  await page.keyboard.down('Space');
  await sample('held-stepper-down');
  await blur(increase);
  await page.waitForFunction(() => window.numericEvents.length >= 2, undefined, {timeout: 2000});
  await sample('held-after-stepper-blur');
  await page.keyboard.up('Space');
  await page.waitForTimeout(110);
  await sample('release-after-stepper-blur');
  await page.context().close();
  return trace;
}

async function behavior() {
  const page = await makePage('light', 1, '');
  const trace = {};
  const amount = page.getByRole('textbox', {name: 'Amount'});
  const price = page.getByRole('textbox', {name: 'Price'});
  const ratio = page.getByRole('textbox', {name: 'Ratio'});
  const slider = page.locator('.slider input');
  const track = selector => page.locator(`${selector} [data-orientation]`).filter({has: page.locator('input')}).last();
  const thumb = selector => page.locator(`${selector} [data-focused], ${selector} [data-dragging]`);
  const state = async name => {
    await page.evaluate(() => new Promise(requestAnimationFrame));
    trace[name] = await page.evaluate(() => ({
      values: Array.from(document.querySelectorAll('#behavior input:not([type=hidden])'), i => i.value),
      active: Array.from(document.querySelectorAll('#behavior input')).indexOf(document.activeElement),
      callbacks: window.numericEvents.splice(0)
    }));
  };
  const replace = async (editor, value) => {
    await editor.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(value);
  };
  await state('idle');
  assert.equal(await page.locator('.range output').textContent(), '25–75');
  await replace(amount, '6');
  await state('draft');
  await amount.press('Enter');
  await state('commit-tie');
  await amount.press('Control+a');
  await amount.press('Backspace');
  await amount.press('Enter');
  await state('commit-empty');
  await amount.press('ArrowUp');
  await state('step-empty');
  await amount.hover();
  await page.mouse.wheel(0, -100);
  await state('wheel-up');
  await page.mouse.wheel(0, 100);
  await state('wheel-down');
  const increase = page.getByRole('button', {name: 'Increase Amount'});
  const bounds = await increase.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await state('stepper-down');
  await page.waitForFunction(() => window.numericEvents.length >= 2);
  await state('stepper-repeat');
  await page.mouse.move(735, 30);
  await page.mouse.up();
  await state('stepper-release-outside');
  await page.evaluate(() => window.setNumericNumber(11));
  await state('host-update');
  await page.evaluate(() => window.setNumericReadOnly(true));
  await amount.press('ArrowUp');
  await state('read-only');
  await replace(price, '1.242,25');
  await price.press('Enter');
  await state('currency');
  await replace(ratio, '42');
  await ratio.press('Enter');
  await state('percent');
  await slider.press('ArrowRight');
  await state('slider-arrow');
  await slider.press('Shift+ArrowUp');
  await state('slider-shift-up');
  await slider.press('PageDown');
  await state('slider-page-down');
  await slider.press('Home');
  await state('slider-home');
  await slider.press('Home');
  await state('slider-home-no-change');
  const range = await track('.range').boundingBox();
  await page.mouse.move(range.x + range.width / 2, range.y + range.height / 2);
  await page.mouse.down();
  await state('range-midpoint-down');
  await page.mouse.move(range.x - 25, range.y + 40);
  await state('range-cross-outside');
  await page.mouse.up();
  await state('range-up-outside');
  assert.equal(await page.locator('.range output').textContent(), '~25');
  assert.equal(await thumb('.range').count(), 1);
  await page.evaluate(() => window.setNumericRange({start: 100, end: 100}));
  await page.mouse.move(range.x + range.width - 3, range.y + range.height / 2);
  await page.mouse.down();
  await page.mouse.move(range.x + range.width * 0.75, range.y + range.height / 2);
  await page.mouse.up();
  await state('range-coincident-max');
  await page.locator('.rtl-slider input').press('ArrowRight');
  await state('rtl-arrow-right');
  await page.locator('.rtl-slider input').press('ArrowUp');
  await state('rtl-arrow-up');
  await page.evaluate(() => window.setNumericDisabled(true));
  await page.mouse.click(range.x + range.width / 2, range.y + range.height / 2);
  await state('disabled-click');
  await page.context().close();
  return trace;
}

async function stepperRepeat(theme) {
  const page = await makePage(theme, 1, '?stepper-repeat');
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 100));
  const first = page.getByRole('button', {name: 'Increase First count'});
  const second = page.getByRole('button', {name: 'Increase Second count'});
  const outside = page.locator('#outside');
  const focus = target => target.evaluate(el => el.focus());
  const trace = {};
  const sample = async name => {
    trace[name] = await page.evaluate(() => {
      const steppers = [...document.querySelectorAll('[slot=increment]')];
      const active = document.activeElement;
      return {
        active: ['first', 'second'][steppers.indexOf(active)] ?? (active.id || 'body'),
        values: [...document.querySelectorAll('#behavior input')].map(el => Number(el.value)),
        pressed: steppers.map(el => el.hasAttribute('data-pressed')),
        changes: window.numericEvents.splice(0)
      };
    });
  };

  await focus(first);
  await page.keyboard.down('Space');
  await page.clock.runFor(25);
  await focus(outside);
  await page.keyboard.up('Space');
  await page.clock.runFor(500);
  await sample('early-release');

  await focus(first);
  await page.keyboard.down('Space');
  await page.clock.runFor(25);
  await focus(second);
  await page.keyboard.down('Space');
  await sample('late-held-before-delay');
  await page.keyboard.press('Escape');
  await page.clock.runFor(390);
  await sample('late-after-delay');
  await page.keyboard.up('Space');
  await page.clock.runFor(150);
  await sample('late-release-other-stepper');

  await focus(first);
  await page.keyboard.down('Space');
  await page.clock.runFor(20);
  await focus(second);
  await page.keyboard.down('Enter');
  await page.clock.runFor(400);
  await sample('two-fields-held');
  await page.keyboard.up('Space');
  await page.clock.runFor(75);
  await sample('two-fields-first-release');
  await page.keyboard.up('Enter');
  await page.clock.runFor(150);
  await sample('two-fields-both-released');

  if (!observeWindowBlur) {
    await page.context().close();
    return trace;
  }
  const cdp = await page.context().newCDPSession(page);
  await page.bringToFront();
  await page.evaluate(() => {
    window.windowBlurTrace = [];
    window.addEventListener('blur', event => {
      window.windowBlurTrace.push({trusted: event.isTrusted, documentFocused: document.hasFocus()});
    });
  });
  await focus(first);
  await page.keyboard.down('Space');
  await page.clock.runFor(20);
  await focus(outside);
  await sample('before-window-deactivation');
  const hadFocus = await page.evaluate(() => document.hasFocus());
  const {windowId} = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'minimized'}});
  for (let attempt = 0; attempt < 30 && await page.evaluate(() => document.hasFocus()); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  await page.clock.runFor(400);
  trace.windowBlur = {hadFocus, ...await page.evaluate(() => ({
    focused: document.hasFocus(),
    events: window.windowBlurTrace
  }))};
  assert.deepEqual(trace.windowBlur, {hadFocus: true, focused: false,
    events: [{trusted: true, documentFocused: false}]});
  await sample('after-window-deactivation');
  await cdp.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'normal'}});
  await page.bringToFront();
  for (let attempt = 0; attempt < 30 && !await page.evaluate(() => document.hasFocus()); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert(await page.evaluate(() => document.hasFocus()), 'The Chromium window regained focus before key-up.');
  await page.keyboard.up('Space');
  await page.clock.runFor(180);
  await sample('after-window-reactivation');
  await page.context().close();
  return trace;
}

async function matrix(theme, dpr) {
  const page = await makePage(theme, dpr, '?matrix');
  const states = {};
  for (const state of ['idle', 'variant', 'disabled']) {
    await page.evaluate(state => window.setNumericMatrix(state), state);
    await page.locator(`#matrix[data-state="${state}"]`).waitFor();
    await page.screenshot({path: join(output, `${theme}-${dpr}-${state}.png`), animations: 'disabled'});
    states[state] = await page.locator('.row').evaluateAll(rows => rows.map(row => {
      const measure = element => {
        const {width, height, x, y} = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {width, height, x, y, background: style.backgroundColor, border: style.borderColor,
          radius: style.borderRadius, font: style.fontSize, transition: style.transitionDuration,
          easing: style.transitionTimingFunction};
      };
      const controls = Array.from(row.children, control => {
        const track = control.querySelector('[data-orientation]:has(input) [data-orientation]:has(input)');
        const parts = track ? [track, track.firstElementChild, track.firstElementChild.firstElementChild,
          ...Array.from(track.querySelectorAll(':scope > [style*="translate"]'), thumb => thumb.lastElementChild.firstElementChild)]
          : [control.querySelector('input').closest('[role=group]'), ...control.querySelectorAll('[role=button]')];
        return {root: measure(control), parts: parts.filter(Boolean).map(measure)};
      });
      return {size: row.dataset.size, controls};
    }));
  }
  if (dpr === 1) {
    const row = page.locator('.row[data-size="M"]');
    for (const [index, kind, target] of [[0, 'number', 2], [1, 'slider', 3], [2, 'range', 3]]) {
      const part = states.idle[1].controls[index].parts[target];
      for (const state of ['hover', 'focus', 'pressed']) {
        await page.reload();
        await row.locator('input').first().waitFor({state: 'attached'});
        await page.mouse.move(748, 540);
        if (state === 'focus') {
          for (let tab = 0; tab < 5 + index; tab++) await page.keyboard.press('Tab');
          const active = row.locator(`.${kind} input:not([type=hidden])`).first();
          assert(await active.evaluate(input => input === document.activeElement), `${kind} keyboard focus`);
        } else {
          await page.mouse.move(part.x + part.width / 2, part.y + part.height / 2);
          if (state === 'pressed') await page.mouse.down();
        }
        await page.screenshot({path: join(output, `${theme}-1-${kind}-${state}.png`), animations: 'disabled'});
        if (state === 'pressed') await page.mouse.up();
      }
    }
  }
  await page.context().close();
  return states;
}

async function checkRegressions() {
  const parsers = [
    ['en-US', false, '1,234', false, null], ['de-DE', false, '1.234,5', false, null],
    ['fr-FR', false, '1\u202f234,5', true, 1234.5], ['ar-EG', false, '١٬٢٣٤٫٥', false, null],
    ['ar-EG', true, '١٢,٥', true, 12.5], ['ar-EG', true, '١٢،٥', true, 12.5],
    ['ar-EG', true, '١٢٫٥', true, 12.5], ['ar-EG', true, '12.5', true, 12.5],
    ['ar-EG', true, '١.٢٣٤,٥', true, 1234.5],
  ];
  for (const [locale, useGrouping, input, partial, value] of parsers) {
    const parser = new NumberParser(locale, {useGrouping});
    assert.equal(parser.isValidPartialNumber(input), partial, `${locale} draft ${input}`);
    const parsed = parser.parse(input);
    assert.equal(Number.isNaN(parsed) ? null : parsed, value, `${locale} value ${input}`);
  }

  const page = await makePage('light', 1, '?regression');
  const text = name => page.getByRole('textbox', {name, exact: true});
  const arrows = async (input, key, from, direction) => {
    for (let i = 1; i <= 10; ++i) {
      await input.press(key);
      assert(Math.abs(Number(await input.inputValue()) - (from + direction * i / 10)) < 1e-8, `${key} step ${i}`);
    }
  };
  const field = text('Fractional field');
  await arrows(field, 'ArrowUp', 0.15, 1);
  assert.equal(await field.inputValue(), '1.15');
  assert.equal(await page.getByRole('button', {name: 'Increase Fractional field'}).isDisabled(), true);
  await arrows(field, 'ArrowDown', 1.15, -1);
  assert.equal(await field.inputValue(), '0.15');
  assert.equal(await page.getByRole('button', {name: 'Decrease Fractional field'}).isDisabled(), true);
  const slider = page.locator('.fractional-slider input');
  await arrows(slider, 'ArrowLeft', 0.15, 1);
  await arrows(slider, 'ArrowRight', 1.15, -1);
  const thumbs = page.locator('.fractional-range input');
  await arrows(thumbs.nth(0), 'ArrowUp', 0.15, 1);
  await arrows(thumbs.nth(0), 'ArrowDown', 1.15, -1);
  await arrows(thumbs.nth(1), 'ArrowDown', 1.15, -1);
  await arrows(thumbs.nth(1), 'ArrowUp', 0.15, 1);

  const replace = async (input, value) => {
    await input.press('Control+a');
    await page.keyboard.insertText(value);
    await input.press('Enter');
  };
  const ungrouped = text('Ungrouped field');
  await replace(ungrouped, '1,234.5');
  assert.equal(await ungrouped.inputValue(), '12');
  await replace(ungrouped, '1234.5');
  assert.equal(await ungrouped.inputValue(), '1234.5');
  const negative = text('Negative tie field');
  await replace(negative, '-0.5');
  assert.equal(await negative.inputValue(), '-1');
  await replace(text('Arabic digits'), '١٢,٥');
  assert.deepEqual(await page.evaluate(() => window.numericEvents.splice(0)), [['arabic', 12.5]]);
  await page.context().close();
  return {fractionalGrid: {minimum: 0.15, maximum: 1.15, step: 0.1, keysPerDirection: 10},
    negativeHalfStep: {step: 1, input: -0.5, committed: -1},
    parserCases: parsers.map(([locale, useGrouping, input, validPartial, value]) =>
      ({locale, useGrouping, input, validPartial, value}))};
}

try {
  if (desktopFocusOnly) {
    const {desktopFocus} = await import('./numberfield-desktop-focus.mjs');
    await desktopFocus({makePage, browser, output, PNG: require('pngjs').PNG,
      theme: process.argv.includes('--dark') ? 'dark' : 'light', tabBlur: desktopTabBlur});
  } else if (process.argv.includes('--retained-siblings-only')) {
    const {captureRetainedSiblings} = await import('./numberfield-retained-siblings.mjs');
    const reference = {version: s2.version, commit: s2.commit, chromium: browser.version()};
    const rows = await captureRetainedSiblings(makePage, require('pngjs').PNG);
    await writeFile(join(output, 'browser-retained-siblings.json'), JSON.stringify({reference, rows}, null, 2) + '\n');
    console.log(`Captured ${rows.length} retained NumberField checkpoints`);
  } else if (process.argv.includes('--range-track-only')) {
    const {captureRangeTrack} = await import('./range-track.mjs');
    const rows = await captureRangeTrack(makePage);
    const reference = {version: s2.version, commit: s2.commit, chromium: browser.version()};
    await writeFile(join(output, 'browser-range-track.json'), JSON.stringify({reference, rows}, null, 2) + '\n');
    console.log(`Captured ${rows.length} RangeSlider track and thumb checkpoints in Chromium ${browser.version()}`);
  } else if (process.argv.includes('--grouping-only')) {
    const {captureGrouping} = await import('./number-grouping.mjs');
    const reference = {version: s2.version, commit: s2.commit, chromium: browser.version(), ambientLocale: numericCurrency.chromiumLocale};
    const {rows, manifest} = await captureGrouping(makePage);
    await writeFile(join(output, 'grouping-cases.tsv'), manifest);
    await writeFile(join(output, 'browser-grouping.json'), JSON.stringify({reference, rows}, null, 2) + '\n');
    console.log(`Captured ${rows.length} grouping checkpoints in Chromium ${browser.version()}`);
  } else if (process.argv.includes('--locale-only')) {
    const {captureLocales} = await import('./number-locales.mjs');
    const reference = {version: s2.version, commit: s2.commit, chromium: browser.version(), ambientLocale: numericCurrency.chromiumLocale};
    const rows = await captureLocales(makePage);
    await writeFile(join(output, 'browser-locales.json'), JSON.stringify({reference, rows}, null, 2) + '\n');
    console.log('Captured ' + rows.length + ' locale checkpoints in Chromium ' + browser.version());
  } else if (currencyOnly) {
    const {captureCurrency} = await import('./number-currency.mjs');
    const reference = {version: s2.version, commit: s2.commit, chromium: browser.version()};
    const rows = await captureCurrency(makePage);
    await writeFile(join(output, 'browser-currency.json'), JSON.stringify({reference, rows}, null, 2) + '\n');
    console.log(`Captured ${rows.length} currency checkpoints in Chromium ${browser.version()}`);
  } else if (process.argv.includes('--stepper-provider-reference-only')) {
    const {captureStepperProviderReference} = await import('./numberfield-stepper-provider.mjs');
    const reference = {version: s2.version, commit: s2.commit, chromium: browser.version()};
    const rows = await captureStepperProviderReference(makePage);
    await writeFile(join(output, 'browser-stepper-provider.json'), JSON.stringify({reference, rows}, null, 2) + '\n');
    console.log(`Captured ${rows.length} Chromium DOM and DevTools AX checkpoints`);
  } else if (process.argv.includes('--disabled-stepper-only')) {
    const {captureDisabledStepper, captureDisabledStepperDepartures} = await import('./numberfield-disabled-stepper.mjs');
    const trace = {reference: {version: s2.version, commit: s2.commit, chromium: browser.version()},
      cases: await captureDisabledStepper(makePage)};
    await writeFile(join(output, 'browser-disabled-stepper.json'), JSON.stringify(trace, null, 2) + '\n');
    const departures = {reference: trace.reference, cases: await captureDisabledStepperDepartures(makePage)};
    await writeFile(join(output, 'browser-disabled-stepper-departure.json'), JSON.stringify(departures, null, 2) + '\n');
    console.log(`Verified ${trace.cases.length} disabled stepper paths in Chromium ${browser.version()}`);
  } else if (process.argv.includes('--reentrant-outside-focus-only')) {
    const reentrant = {reference: {version: s2.version, commit: s2.commit, chromium: browser.version()},
      light: await reentrantOutsideFocus('light'), dark: await reentrantOutsideFocus('dark')};
    await writeFile(join(output, 'browser-reentrant-outside-focus.json'), JSON.stringify(reentrant, null, 2) + '\n');
  } else if (process.argv.includes('--mixed-focus-only')) {
    const mixed = {reference: {version: s2.version, commit: s2.commit, chromium: browser.version()},
      light: await mixedFocus('light'), dark: await mixedFocus('dark'), sibling: await siblingModality(),
      paintLifecycle: {light: await mixedPaintLifecycle('light'), dark: await mixedPaintLifecycle('dark')}};
    await writeFile(join(output, 'browser-mixed-focus.json'), JSON.stringify(mixed, null, 2) + '\n');
  } else if (process.argv.includes('--stepper-repeat-only')) {
    const repeat = {reference: {version: s2.version, commit: s2.commit, chromium: browser.version()},
      light: await stepperRepeat('light'), dark: await stepperRepeat('dark')};
    await writeFile(join(output, 'browser-stepper-repeat.json'), JSON.stringify(repeat, null, 2) + '\n');
  } else if (process.argv.includes('--focus-only')) {
    const focus = {reference: {version: s2.version, commit: s2.commit, chromium: browser.version()},
      light: await focusBehavior('light'), dark: await focusBehavior('dark'),
      lifecycle: {light: await focusLifecycle('light'), dark: await focusLifecycle('dark')}};
    await writeFile(join(output, 'browser-focus.json'), JSON.stringify(focus, null, 2) + '\n');
    console.log(`Captured Chromium ${browser.version()} NumberField focus in ${output}`);
  } else {
    const regressions = await checkRegressions();
    const results = {reference: {version: s2.version, commit: s2.commit, chromium: browser.version()},
      behavior: await behavior(), regressions, matrix: {}};
    for (const theme of ['light', 'dark']) {
      for (const dpr of [1, 2]) results.matrix[`${theme}-${dpr}`] = await matrix(theme, dpr);
    }
    await writeFile(join(output, 'browser.json'), JSON.stringify(results, null, 2) + '\n');
    console.log(`Captured Chromium ${browser.version()} observations in ${output}`);
  }
} finally {
  await browser.close();
}
