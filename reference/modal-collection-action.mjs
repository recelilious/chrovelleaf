// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const [directory, providerFlag, ...extra] = process.argv.slice(2);
assert(directory && (!providerFlag || providerFlag === '--uia') && !extra.length,
  'Usage: node reference/modal-collection-action.mjs OUTPUT_DIRECTORY [--uia]');
const native = providerFlag === '--uia';
assert(!native || process.platform === 'win32', '--uia requires Windows and the desktop guard');
const out = resolve(directory);
const deps = resolve(process.env.CHROVELLEAF_REFERENCE_DIR ?? here);
const require = createRequire(join(deps, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(here, 'package-lock.json'))).packages;
assert.equal(lock['node_modules/' + s2.name].integrity, s2.integrity);
const pins = {[s2.name]: s2.commit, 'react-aria': '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc',
  'react-aria-components': '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'};
for (const [name, revision] of Object.entries(pins)) {
  const installed = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(installed.gitHead, revision);
  assert.equal(installed.version, lock['node_modules/' + name].version);
}
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);

const {outputFiles} = await build({
  stdin: {contents: await readFile(join(here, 'modal-collection-action.jsx'), 'utf8'),
    sourcefile: 'modal-collection-action.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(out, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://collection-modal.test';
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Modal collection reference</title>' +
  '<link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"><style>:root{--s2-font-family-sans:Arial;font-family:Arial}</style>' +
  '<div id="app"></div><script type="module" src="/fixture.js"></script></html>';
const viewport = {width: 700, height: 540};
const animationTimeMs = 90;
const names = ['Collection Copy', 'Clear selection', '1 selected', 'Collection modal', 'Modal action', 'Open collection modal'];
const launchOptions = {headless: !native, args: ['--disable-gpu', '--force-color-profile=srgb']};
if (native) launchOptions.args.push('--force-renderer-accessibility', '--disable-renderer-backgrounding');
const server = native ? await chromium.launchServer(launchOptions) : null;
const browser = server ? await chromium.connect(server.wsEndpoint()) : await chromium.launch(launchOptions);
const bridgePath = fileURLToPath(new URL('../tools/modal-collection-action/uia.ps1', import.meta.url));
const bridge = native ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', bridgePath,
  '-ClientPid', String(server.process().pid), '-Browser'], {stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true}) : null;
const responses = bridge && createInterface({input: bridge.stdout})[Symbol.asyncIterator]();
async function uia(op, fields) {
  bridge.stdin.write(JSON.stringify({op, ...fields}) + '\n');
  const reply = await responses.next();
  assert(!reply.done, 'Browser UI Automation bridge exited');
  const result = JSON.parse(reply.value);
  return result.error ?? result.value;
}
async function observe(check, timeout = 5000) {
  const end = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 40));
  } while (Date.now() < end);
  throw new Error('Timed out observing the Chromium UI Automation control');
}
await mkdir(out, {recursive: true});

async function run(closeOrder) {
  const context = await browser.newContext({viewport, deviceScaleFactor: 1, reducedMotion: 'no-preference'});
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
      if (!files.has(url.pathname)) return route.abort();
      return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
        body: files.get(url.pathname)});
    });
    const page = await context.newPage();
    await page.goto(origin);
    const title = 'Chrovelleaf Chromium modal ' + closeOrder + ' ' + process.pid;
    const sideTitle = 'Chrovelleaf Chromium sibling ' + closeOrder + ' ' + process.pid;
    await page.evaluate(title => { document.title = title; }, title);
    const popup = page.waitForEvent('popup');
    await page.evaluate(() => window.open('/?sibling', 'Sibling', 'popup,width=360,height=180'));
    const sibling = await popup;
    await sibling.evaluate(title => { document.title = title; }, sideTitle);
    await page.bringToFront();
    const provider = native ? {title, sideTitle} : null;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Accessibility.enable');
    const ax = async () => (await cdp.send('Accessibility.getFullAXTree')).nodes
      .filter(node => !node.ignored && names.includes(node.name?.value) && ['button', 'dialog', 'StaticText'].includes(node.role?.value))
      .map(node => ({name: node.name.value, role: node.role.value, id: node.backendDOMNodeId}));
    const toolbar = page.locator('#bar');
    const primary = page.getByRole('button', {name: 'Collection Copy', exact: true});
    const trigger = page.getByRole('button', {name: 'Open collection modal', exact: true});
    const close = page.getByRole('button', {name: 'Close collection modal', exact: true});
    const dialog = page.getByRole('dialog', {name: 'Collection modal', exact: true});
    const counters = () => page.evaluate(() => ({...window.actions}));
    const focus = () => page.evaluate(() => document.activeElement.id);
    const finish = () => toolbar.evaluate(node => node.getAnimations().forEach(animation => animation.finish()));
    const frame = () => toolbar.evaluate(node => {
      const [animation] = node.getAnimations();
      const panel = node.getBoundingClientRect();
      const host = document.querySelector('#host').getBoundingClientRect();
      return {position: getComputedStyle(node).translate, visibleHeight: Math.max(0, Math.min(panel.bottom, host.bottom) - panel.top),
        currentTime: animation?.currentTime, duration: animation?.effect.getTiming().duration,
        sameElement: node === window.originalBar};
    });
    const pauseExit = async () => {
      await page.waitForFunction(() => document.querySelector('#bar')?.getAnimations().length);
      await toolbar.evaluate((node, offset) => {
        for (const animation of node.getAnimations()) {
          animation.pause();
          animation.currentTime = offset;
        }
      }, animationTimeMs);
    };

    await page.locator('#select').click();
    await primary.waitFor();
    await toolbar.evaluate(node => { window.originalBar = node; });
    await finish();
    const open = await frame();
    const held = await primary.elementHandle();
    assert(held);
    if (provider) {
      provider.before = await observe(async () => {
        const found = await uia('lookup', {window: title, name: 'Collection Copy', slot: 'open'});
        return typeof found === 'object' && found?.role === 'ControlType.Button' && found;
      });
      assert.equal(provider.before.invoke, true, JSON.stringify(provider.before));
      assert.equal(await uia('request', {slot: 'open', method: 'invoke'}), true);
      await page.waitForFunction(() => window.actions.copy === 1);
      await primary.focus();
    } else {
      await held.press('Enter');
    }
    assert.equal((await counters()).copy, 1);

    await page.keyboard.press('Escape');
    await pauseExit();
    const exit = await frame();
    assert(exit.sameElement && exit.duration === 200 && exit.currentTime === animationTimeMs);
    assert(exit.visibleHeight > 0 && exit.visibleHeight < open.visibleHeight, JSON.stringify({open, exit}));
    const before = await ax();
    if (provider) {
      provider.exit = await uia('lookup', {window: title, name: 'Collection Copy', slot: 'exit'});
      assert(provider.exit?.invoke, JSON.stringify(provider.exit));
    }
    assert(before.some(node => node.name === 'Collection Copy'));
    await trigger.click();
    await dialog.waitFor();
    const overlap = await frame();
    assert.deepEqual(overlap, exit);
    const covered = await ax();
    assert(covered.some(node => node.name === 'Collection modal' && node.role === 'dialog'));
    assert(!covered.some(node => ['Collection Copy', 'Clear selection', '1 selected'].includes(node.name)), JSON.stringify(covered));

    if (provider) {
      provider.modal = await observe(async () => {
        const found = await uia('lookup', {window: title, name: 'Collection modal'});
        return typeof found === 'object' && found;
      });
      provider.freshCovered = await uia('lookup', {window: title, name: 'Collection Copy'});
      assert.equal(provider.freshCovered, null);
      provider.heldCovered = {};
      for (const slot of ['open', 'exit']) {
        provider.heldCovered[slot] = {
          invoke: await uia('request', {slot, method: 'invoke'}),
          focus: await uia('request', {slot, method: 'focus'}),
        };
      }
      assert.equal((await counters()).copy, 1);
    }
    const tap = await held.boundingBox();
    assert(tap);
    const hit = await page.evaluate(({x, y}) => document.elementFromPoint(x, y)?.closest('button')?.id ?? null,
      {x: tap.x + tap.width / 2, y: tap.y + tap.height / 2});
    assert.notEqual(hit, 'copy');
    await page.mouse.click(tap.x + tap.width / 2, tap.y + tap.height / 2);
    assert.equal((await counters()).copy, 1);
    await page.getByRole('button', {name: 'Modal action', exact: true}).click();
    assert.deepEqual(await counters(), {copy: 1, modal: 1, sibling: 0});
    await page.screenshot({path: join(out, closeOrder + '-overlap.png')});

    let reversal = null;
    if (closeOrder === 'after-removal') {
      await finish();
      await toolbar.waitFor({state: 'detached'});
      assert(!await held.evaluate(node => node.isConnected));
      assert.equal(await focus(), 'modal-action');
    }
    if (provider) {
      await observe(async () => {
        const found = await uia('lookup', {window: sideTitle, name: 'Sibling action'});
        return found?.invoke;
      });
      provider.sibling = await uia('invoke', {window: sideTitle, name: 'Sibling action'});
      assert.equal(provider.sibling, true);
      await sibling.waitForFunction(() => window.actions.sibling === 1);
    } else {
      await sibling.getByRole('button', {name: 'Sibling action', exact: true}).click();
    }
    await page.bringToFront();
    const siblingWindowActions = await sibling.evaluate(() => window.actions.sibling);
    assert.equal(siblingWindowActions, 1);
    const dismissedByWindowTransfer = !await dialog.isVisible();
    if (!dismissedByWindowTransfer) await close.click();
    await dialog.waitFor({state: 'hidden'});
    await page.waitForFunction(() => document.activeElement.id === 'modal-origin');
    const restored = await ax();
    assert.equal(restored.some(node => node.name === 'Collection Copy'), closeOrder === 'before-removal');

    if (closeOrder === 'before-removal') {
      if (provider) {
        provider.restored = await observe(async () => {
          const found = await uia('lookup', {window: title, name: 'Collection Copy'});
          return found?.invoke && found;
        });
        assert.equal(await uia('invoke', {window: title, name: 'Collection Copy'}), true);
        await page.waitForFunction(() => window.actions.copy === 2);
      } else {
        await primary.press('Enter');
      }
      assert.equal((await counters()).copy, 2);
      await page.evaluate(() => window.selectOne());
      reversal = await frame();
      assert(reversal.sameElement);
      await finish();
      await primary.press('Enter');
      assert.equal((await counters()).copy, 3);
      await page.keyboard.press('Escape');
      await pauseExit();
      await finish();
      await toolbar.waitFor({state: 'detached'});
    }
    assert(!(await ax()).some(node => node.name === 'Collection Copy'));
    if (provider) {
      const baseline = (await counters()).copy;
      provider.removed = await uia('request', {slot: 'exit', method: 'invoke'});
      assert.equal(await uia('lookup', {window: title, name: 'Collection Copy'}), null);
      assert.equal((await counters()).copy, baseline);
    }
    return {open, exit, overlap, before, covered, hit, restored, reversal,
      finalFocus: await focus(), actions: await counters(), siblingWindowActions, dismissedByWindowTransfer, provider};
  } finally {
    await context.close();
  }
}

try {
  const evidence = {browser: browser.version(), pins, viewport, dpr: 1,
    clock: {mode: 'paused CSS transition', animationTimeMs},
    input: native ? 'Chromium Windows UI Automation plus trusted Playwright input' : 'Chromium AX lookup and trusted Playwright input',
    profiles: {}};
  for (const closeOrder of ['before-removal', 'after-removal']) evidence.profiles[closeOrder] = await run(closeOrder);
  await writeFile(join(out, 'chromium.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log('Chromium retained a partially visible ActionBar while excluding its actions from the modal AX tree.');
} finally {
  bridge?.stdin.end();
  await browser.close();
  await server?.close();
}
