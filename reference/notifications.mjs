import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {traceToastRetention, traceToastStack} from './toast-stack-motion.mjs';

const fixture = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.env.NOTIFICATIONS_REFERENCE_DIR ?? fixture);
const output = resolve(process.env.NOTIFICATIONS_OUTPUT_DIR ?? join(fixture, 'artifacts', 'notifications'));
const require = createRequire(join(dependencies, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(fixture, '..', 'research', 'upstreams.json'));
const lock = await json(join(dependencies, 'package-lock.json'));
const installed = await json(join(dependencies, 'node_modules', s2.name, 'package.json'));
assert.deepEqual([installed.version, installed.gitHead], [s2.version, s2.commit]);
assert.equal(lock.packages[`node_modules/${s2.name}`].integrity, s2.integrity);
const {outputFiles} = await build({
  stdin: {contents: await readFile(join(fixture, 'notifications-fixture.jsx'), 'utf8'),
    sourcefile: 'notifications-fixture.jsx', loader: 'jsx', resolveDir: dependencies},
  outfile: join(output, 'notifications.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141'
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://notifications.test';
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Spectrum 2 notifications</title>
<link rel="stylesheet" href="/notifications.css"><link rel="icon" href="data:,">
<style>:root { --s2-font-family-sans: Arial; font-family: Arial, sans-serif }
body { margin: 0 }
main { display: grid; padding: 16px; gap: 12px; grid-template-columns: repeat(5, minmax(0, 1fr)) }
[data-alert] > div { width: 100% }</style>
<div id="app"></div><script type="module" src="/notifications.js"></script></html>`;

async function openPage(browser, scheme, query = '', behavior = false, reducedMotion = 'reduce') {
  const context = await browser.newContext({colorScheme: scheme, viewport: {width: 1320, height: 600},
    deviceScaleFactor: 1, locale: 'en-US', reducedMotion});
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/') {
      return route.fulfill({contentType: 'text/html', body: html});
    }
    if (url.origin === origin && files.has(url.pathname)) {
      return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
        body: files.get(url.pathname)});
    }
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (behavior) await page.clock.install();
  await page.goto(origin + '/' + query);
  await page.waitForFunction(() => !!window.notificationFixture);
  return {page, context, errors};
}

const add = (page, id, variant, message, options = {}) =>
  page.evaluate(args => window.notificationFixture.add(...args), [id, variant, message, options]);
const active = page => page.evaluate(() => ({
  tag: document.activeElement.tagName,
  role: document.activeElement.getAttribute('role'),
  text: document.activeElement.innerText?.trim()
}));
const messages = page => page.getByRole('alertdialog').count();
const settle = page => page.waitForFunction(() =>
  !document.documentElement.className.split(' ').some(name => name.includes('toast-')));

async function paint(locator) {
  return locator.evaluateAll(elements => {
    function metrics(element) {
      const css = getComputedStyle(element);
      const {x, y, width, height} = element.getBoundingClientRect();
      return {x, y, width, height, background: css.backgroundColor, border: css.borderTopColor,
        borderWidth: css.borderTopWidth, radius: css.borderTopLeftRadius, color: css.color,
        fill: css.fill, padding: css.padding, gap: css.gap, fontSize: css.fontSize,
        weight: css.fontWeight, lineHeight: css.lineHeight, shadow: css.boxShadow};
    }
    return elements.map(element => ({id: element.parentElement.dataset.alert ?? element.querySelector('[role=alert]')?.textContent,
      root: metrics(element), title: element.querySelector('h3, [role=alert]') &&
        metrics(element.querySelector('h3, [role=alert]')), description: element.querySelector('[slot=content]') &&
        metrics(element.querySelector('[slot=content]')), icon: element.querySelector('svg path') &&
        metrics(element.querySelector('svg path'))}));
  });
}

async function traceNotifications(browser, reference) {
  const observed = {reference, themes: {}, behavior: {}};
  for (const theme of ['light', 'dark']) {
    const {page, context, errors} = await openPage(browser, theme);
    const alerts = page.getByRole('alert');
    await alerts.last().waitFor();
    assert.equal(await alerts.count(), 15);
    observed.themes[theme] = {alerts: await paint(alerts), toasts: {}};
    await page.screenshot({path: join(output, `alerts-${theme}.png`)});
    for (const variant of ['neutral', 'info', 'positive', 'negative']) {
      await add(page, variant, variant, 'Changes saved');
      const toast = page.getByRole('alertdialog');
      await toast.waitFor();
      await settle(page);
      observed.themes[theme].toasts[variant] = await paint(toast);
      await page.screenshot({path: join(output, `toast-${variant}-${theme}.png`)});
      await page.evaluate(id => window.notificationFixture.close(id), variant);
      await toast.waitFor({state: 'detached'});
      await settle(page);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }

  observed.profiles = {};
  for (const [name, query] of [
    ['top', 'placement=top'], ['top-end', 'placement=top+end'],
    ['bottom-end', 'placement=bottom+end'], ['rtl-bottom-end', 'placement=bottom+end&rtl=1']
  ]) {
    const {page, context, errors} = await openPage(browser, 'light', '?' + query);
    await add(page, name, 'info', 'Changes saved');
    const toast = page.getByRole('alertdialog');
    await toast.waitFor();
    await settle(page);
    const box = await toast.boundingBox();
    const atTop = name.startsWith('top');
    const isEnd = name.endsWith('end');
    assert.equal(Math.round(atTop ? box.y : 600 - box.y - box.height), 16);
    if (isEnd) {
      assert.equal(Math.round(name.startsWith('rtl') ? box.x : 1320 - box.x - box.width), 16);
    } else {
      assert.equal(Math.round(box.x + box.width / 2), 660);
    }
    observed.profiles[name] = {box};
    await page.screenshot({path: join(output, 'toast-' + name + '.png')});
    assert.deepEqual(errors, []);
    await context.close();
  }

  const stackPage = await openPage(browser, 'light', '', false, 'no-preference');
  const stack = stackPage.page;
  for (const [id, variant] of [['old', 'negative'], ['middle', 'neutral'], ['lead', 'info']]) {
    await add(stack, id, variant, 'Changes saved');
    await stack.getByRole('alertdialog').first().waitFor();
    await settle(stack);
  }
  assert.equal(await messages(stack), 1);
  const decorated = await stack.getByRole('region').locator('[role=presentation] > [role=presentation]').count();
  observed.profiles.stack = {interactive: 1, decorativeDescendants: decorated};
  await stack.screenshot({path: join(output, 'toast-stack.png')});
  await stack.getByRole('button', {name: 'Show all'}).click();
  await stack.getByRole('alertdialog').nth(2).waitFor();
  await settle(stack);
  observed.profiles.expanded = {interactive: await messages(stack)};
  await stack.screenshot({path: join(output, 'toast-expanded.png')});
  // A second transition can interrupt collapse and the pending removal of the lead.
  await stack.keyboard.press('Escape');
  await stack.evaluate(() => window.notificationFixture.close('lead'));
  await settle(stack);
  assert.equal(await messages(stack), 1);
  assert.equal(await stack.getByRole('button', {name: 'Show all'}).count(), 1);
  observed.profiles.interruption = 'Escape followed immediately by a programmatic close retains a collapsed lead';
  assert.deepEqual(stackPage.errors, []);
  await stackPage.context.close();

  const {page, context, errors} = await openPage(browser, 'light', '?behavior=1', true);
  const behavior = observed.behavior;
  await page.getByText('Check your changes').waitFor();
  assert.equal((behavior.initialFocus = await active(page)).role, 'alert');
  await page.keyboard.press('Tab');
  assert.equal((behavior.tabFromAlert = await active(page)).text, 'After alert');
  await add(page, 'timed', 'info', 'Timed', {timeout: 1});
  const timed = page.getByRole('alertdialog', {name: 'Timed'});
  await timed.waitFor();
  await page.clock.runFor(3000);
  await timed.hover();
  await page.clock.runFor(6000);
  assert.equal(await timed.count(), 1);
  await page.mouse.move(0, 0);
  await page.clock.runFor(500);
  await timed.focus();
  await page.clock.runFor(6000);
  assert.equal(await timed.count(), 1);
  await page.getByRole('button', {name: 'Outside'}).focus();
  await page.clock.runFor(900);
  assert.equal(await timed.count(), 1);
  await page.clock.runFor(1500);
  assert.equal(await timed.count(), 0);
  behavior.timeout = 'Survives hover and focus, then closes after remaining time';

  await add(page, 'older', 'neutral', 'Older');
  await add(page, 'action', 'positive', 'Newest', {actionLabel: 'Undo', timeout: 1, shouldCloseOnAction: true});
  await page.clock.runFor(6000);
  assert.equal(await messages(page), 1);
  assert.equal(await page.getByRole('alertdialog', {name: 'Newest'}).count(), 1);
  await page.getByRole('button', {name: 'Show all'}).focus();
  await page.keyboard.press('Enter');
  assert.equal(await messages(page), 2);
  behavior.expandedFocus = await active(page);
  await page.keyboard.press('Escape');
  assert.equal(await messages(page), 1);
  behavior.collapsedFocus = await active(page);
  await page.getByRole('button', {name: 'Undo'}).focus();
  await page.keyboard.press('Space');
  assert.equal(await page.getByRole('alertdialog', {name: 'Older'}).count(), 1);
  behavior.focusAfterAction = await active(page);

  await add(page, 'extra', 'negative', 'Extra');
  await page.getByRole('button', {name: 'Show all'}).click();
  await page.getByRole('button', {name: 'Clear all'}).click();
  assert.equal(await messages(page), 0);
  behavior.events = await page.evaluate(() => window.notificationFixture.events);
  assert.deepEqual(behavior.events, [['close', 'timed'], ['action', 'action'], ['close', 'action']]);

  await add(page, 'repeat-first', 'positive', 'Same message');
  const liveToast = page.getByRole('alertdialog', {name: 'Same message'}).getByRole('alert');
  const firstLiveNode = await liveToast.elementHandle();
  await add(page, 'repeat-second', 'positive', 'Same message');
  await page.waitForFunction(first => !first.isConnected, firstLiveNode);
  assert.equal(await liveToast.count(), 1);
  behavior.repeatedMessage = 'Distinct toast keys use separate alert nodes for identical text';

  assert.deepEqual(errors, []);
  await context.close();
  await writeFile(join(output, 'browser.json'), JSON.stringify(observed, null, 2) + '\n');
  console.log(JSON.stringify({reference: observed.reference, behavior}, null, 2));
}

await mkdir(output, {recursive: true});
const browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
try {
  const reference = {version: s2.version, commit: s2.commit, chromium: browser.version(),
    viewport: [1320, 600], font: 'Arial', dpr: 1};
  if (process.argv.includes('--stack-motion')) {
    await traceToastStack(browser, openPage, add, output, reference);
  } else if (process.argv.includes('--stack-retention')) {
    await traceToastRetention(browser, openPage, add, output, reference);
  } else {
    await traceNotifications(browser, reference);
  }
} finally {
  await browser.close();
}
