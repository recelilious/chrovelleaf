import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

assert(process.argv[2], 'Usage: node reference/capture-dates.mjs <output-directory>');
const output = process.argv[2];
const dir = fileURLToPath(new URL('.', import.meta.url));
const readJson = async file => JSON.parse(await readFile(join(dir, file), 'utf8'));
const {s2} = await readJson('../research/upstreams.json');
const {packages} = await readJson('package-lock.json');
for (const [name, version] of [[s2.name, s2.version], ['react-aria-components', '1.22.1'],
  ['react-aria', '3.53.1'], ['react-stately', '3.51.0'], ['@internationalized/date', '3.12.4']]) {
  const path = `node_modules/${name}`;
  assert.equal(packages[path].version, version);
  assert.equal((await readJson(`${path}/package.json`)).version, version);
}
assert.equal(packages[`node_modules/${s2.name}`].integrity, s2.integrity);
assert.equal((await readJson(`node_modules/${s2.name}/package.json`)).gitHead, s2.commit);

const files = new Map((await build({absWorkingDir: dir, entryPoints: ['dates-fixture.jsx'], bundle: true,
  outdir: 'artifacts/dates', format: 'esm', write: false, define: {'process.env.NODE_ENV': '"production"'},
})).outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8"><link rel="stylesheet" href="/dates-fixture.css"><div id="app"></div><script type="module" src="/dates-fixture.js"></script>';
const server = createServer((request, response) => {
  const path = request.url.split('?')[0];
  if (files.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(files.get(path));
  else if (path === '/') response.writeHead(200, {'Content-Type': 'text/html'}).end(html);
  else response.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const viewport = {width: 720, height: 650};
const fixedTime = '2024-02-28T17:00:00Z';
const timezoneId = 'America/New_York';
const diagnostics = [];
await mkdir(output, {recursive: true});
let browser;

async function open({theme = 'light', locale = 'en-US', dpr = 1, coarse = false, zoned = false} = {}) {
  const context = await browser.newContext({viewport, timezoneId, colorScheme: theme, deviceScaleFactor: dpr,
    reducedMotion: 'reduce', hasTouch: coarse, isMobile: coarse});
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => diagnostics.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  await page.clock.setFixedTime(new Date(fixedTime));
  const query = new URLSearchParams({theme, locale});
  if (zoned) query.set('zoned', '1');
  await page.goto(`${base}/?${query}`);
  await page.locator('#range-calendar [role="grid"]').waitFor();
  return {page, context};
}

const controls = ['calendar', 'range-calendar', 'date-field', 'time-field', 'date-picker', 'date-range-picker'];
const focusedCell = (page, control) => page.locator(`#${control} [role="grid"] [tabindex="0"]:visible`).first();
const grid = page => page.locator('[role="dialog"] [role="grid"]').first();
const button = (page, control) => page.locator(`#${control} button`).first();
async function waitForPopupFocus(page) {
  await grid(page).waitFor();
  await page.waitForFunction(() => !!document.activeElement?.closest('[role="dialog"] [role="grid"]'));
}
const state = page => page.evaluate(() => {
  const active = document.activeElement;
  return {focus: active.getAttribute('role') ?? active.tagName.toLowerCase(),
    focusedText: active.getAttribute('aria-label') ?? active.textContent.trim().slice(0, 60),
    dialog: !!document.querySelector('[role="dialog"]'), events: window.dateEvents};
});

try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const result = {browser: browser.version(), upstream: {version: s2.version, commit: s2.commit},
    viewport, fixedTime, timezoneId, font: 'Arial', cases: {}, traces: {}};
  for (const theme of ['light', 'dark']) {
    const {page, context} = await open({theme});
    for (const control of controls) {
      const locator = page.locator(`#${control}`);
      const name = `${theme}-${control}`;
      result.cases[name] = await locator.boundingBox();
      await locator.screenshot({path: join(output, `browser-${name}.png`), animations: 'disabled'});
    }
    if (theme === 'light') {
      await focusedCell(page, 'calendar').focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      result.traces.unavailable = await state(page);
      await page.locator('#calendar').screenshot({path: join(output, 'browser-light-calendar-focus.png'), animations: 'disabled'});
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      result.traces.calendar = await state(page);

      await focusedCell(page, 'range-calendar').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowLeft');
      await page.locator('#range-calendar').screenshot({path: join(output, 'browser-light-range-calendar-preview.png'), animations: 'disabled'});
      await page.keyboard.press('Escape');
      result.traces.rangeCanceled = await state(page);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Enter');
      result.traces.rangeCommitted = await state(page);

      await page.locator('#date-field [contenteditable]').first().focus();
      await page.keyboard.type('2292024');
      result.traces.dateField = await state(page);
      await page.locator('#date-field').screenshot({path: join(output, 'browser-light-date-field-edit.png'), animations: 'disabled'});
      await page.locator('#time-field [contenteditable]').nth(1).focus();
      await page.keyboard.press('ArrowUp');
      result.traces.timeField = await state(page);

      await page.locator('#date-picker [contenteditable]').first().focus();
      await page.keyboard.press('Alt+ArrowDown');
      await waitForPopupFocus(page);
      const popover = page.locator('[data-placement]').filter({has: page.locator('[role="dialog"]')}).last();
      await popover.screenshot({path: join(output, 'browser-light-date-picker-open.png'), animations: 'disabled'});
      await page.keyboard.press('Escape');
      await grid(page).waitFor({state: 'hidden'});
      await page.waitForFunction(() => document.activeElement?.matches('#date-picker [contenteditable]'));
      result.traces.pickerEscape = await state(page);
      await button(page, 'date-picker').click();
      await waitForPopupFocus(page);
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Enter');
      await grid(page).waitFor({state: 'hidden'});
      result.traces.pickerCommitted = await state(page);

      await button(page, 'date-range-picker').click();
      await waitForPopupFocus(page);
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowLeft');
      await popover.screenshot({path: join(output, 'browser-light-date-range-picker-open.png'), animations: 'disabled'});
      await page.keyboard.press('Enter');
      await grid(page).waitFor({state: 'hidden'});
      result.traces.rangePicker = await state(page);
    }
    await context.close();
  }
  for (const locale of ['en-GB', 'th-TH-u-ca-buddhist', 'ar-EG']) {
    const {page, context} = await open({locale});
    result.traces[locale] = await page.evaluate(() => ({direction: getComputedStyle(document.querySelector('#calendar')).direction,
      renderedField: document.querySelector('#date-field').innerText,
      renderedCalendar: document.querySelector('#calendar').innerText.split('\n')[0],
      renderedTime: document.querySelector('#time-field').innerText}));
    await context.close();
  }
  const {page, context} = await open({zoned: true});
  await button(page, 'date-picker').click();
  await waitForPopupFocus(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await grid(page).waitFor({state: 'hidden'});
  result.traces.dst = await state(page);
  await context.close();
  assert.deepEqual(diagnostics, []);
  const lastCommit = (trace, name) => result.traces[trace].events.findLast(([event]) => event === name)?.[1];
  assert.equal(lastCommit('unavailable', 'calendar:changed'), undefined);
  assert.equal(lastCommit('calendar', 'calendar:changed'), '2024-03-01');
  assert.equal(lastCommit('rangeCanceled', 'range-calendar:changed'), undefined);
  assert.deepEqual(lastCommit('rangeCommitted', 'range-calendar:changed'), ['2024-02-26', '2024-02-28']);
  assert.equal(lastCommit('dateField', 'date-field:changed'), '2024-02-29');
  assert.equal(lastCommit('timeField', 'time-field:changed'), '23:00:00');
  assert.equal(lastCommit('pickerCommitted', 'date-picker:changed'), '2024-02-27');
  assert.deepEqual(lastCommit('rangePicker', 'date-range-picker:changed'), ['2024-02-26', '2024-02-28']);
  assert.equal(lastCommit('dst', 'date-picker:changed'), '2024-03-10T12:00:00-04:00[America/New_York]');
  await writeFile(join(output, 'browser.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(`Captured ${Object.keys(result.cases).length} date control bounds and ${Object.keys(result.traces).length} browser traces.`);
} finally {
  await browser?.close();
  server.close();
}
