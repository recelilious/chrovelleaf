import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONBAR_REFERENCE_DIR ?? here);
const [directory, flag, ...rest] = process.argv.slice(2);
assert((!flag || ['--uia', '--reader', '--restoration-keys'].includes(flag)) && !rest.length,
  'Usage: node reference/action-bar-lifecycle.mjs [OUTPUT_DIRECTORY [--uia|--reader|--restoration-keys]]');
const native = flag === '--uia';
const reader = flag === '--reader';
const headed = native || reader;
const ozone = process.env.CHROVELLEAF_READER_OZONE;
assert(!native || process.platform === 'win32', 'UIA requires Windows and the desktop guard');
assert(!reader || process.platform === 'win32' || (process.platform === 'linux' && ['wayland', 'x11'].includes(ozone)),
  'Linux reader sessions require an explicit projected display protocol');
const out = resolve(directory ?? join(here, 'artifacts/action-bar-lifecycle'));
const require = createRequire(join(deps, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(deps, 'package-lock.json'))).packages;
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);
assert.deepEqual([lock['node_modules/' + s2.name].version, lock['node_modules/' + s2.name].integrity], [s2.version, s2.integrity]);
for (const [name, revision] of [[s2.name, s2.commit], ['react-aria', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria-components', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc']]) {
  const pkg = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(pkg.version, lock['node_modules/' + name].version);
  assert.equal(pkg.gitHead, revision);
}
const {outputFiles} = await build({
  stdin: {contents: await readFile(join(here, 'action-bar-lifecycle.jsx'), 'utf8'),
    sourcefile: 'action-bar-lifecycle.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(out, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'}
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const url = 'http://actionbar.test/';
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Collection ActionBar</title>
<link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css">
<style>:root{--s2-font-family-sans:Arial;font-family:Arial}#host{width:384px;margin:20px}
.standalone-host{height:220px;display:flex;flex-direction:column;justify-content:end;overflow:hidden}</style>
<div id="app"></div><script type="module" src="/fixture.js"></script></html>`;
await mkdir(out, {recursive: true});
const launchOptions = {headless: !headed, args: ['--disable-gpu', '--force-color-profile=srgb']};
if (headed) launchOptions.args.push('--disable-renderer-backgrounding');
if (reader && process.platform === 'linux') {
  launchOptions.args.push('--force-renderer-accessibility=complete', '--ozone-platform=' + ozone);
} else if (headed) launchOptions.args.push('--force-renderer-accessibility');
const server = headed && process.platform === 'win32' ? await chromium.launchServer(launchOptions) : null;
const browser = server ? await chromium.connect(server.wsEndpoint()) : await chromium.launch(launchOptions);
const bridgePath = fileURLToPath(new URL('../tools/modal-collection-action/uia.ps1', import.meta.url));
const bridge = native ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', bridgePath,
  '-ClientPid', String(server.process().pid), '-Browser'], {stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true}) : null;
const responses = bridge && createInterface({input: bridge.stdout})[Symbol.asyncIterator]();
const viewport = {width: 700, height: 540};
const evidence = {browser: browser.version(), s2: s2.commit, viewport, dpr: 1, profiles: {}};

async function uia(op, fields) {
  bridge.stdin.write(JSON.stringify({op, ...fields}) + '\n');
  const reply = await responses.next();
  assert(!reply.done, 'Chromium UI Automation bridge exited');
  const result = JSON.parse(reply.value);
  return result.error ?? result.value;
}

async function waitForProvider(test) {
  const deadline = Date.now() + 5000;
  do {
    const value = await test();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 40));
  } while (Date.now() < deadline);
  throw new Error('Timed out observing the Chromium UI Automation tree');
}

async function readFullAX(page) {
  const client = await page.context().newCDPSession(page);
  try {
    const {nodes} = await client.send('Accessibility.getFullAXTree');
    return nodes.filter(node => ['Copy', 'Clear selection', '1 selected', 'All selected'].includes(node.name?.value))
      .filter(node => ['button', 'StaticText'].includes(node.role?.value))
      .map(node => ({
        name: node.name.value, role: node.role.value, ignored: node.ignored,
        properties: Object.fromEntries((node.properties ?? []).map(property => [property.name, property.value.value])),
      }));
  } finally {
    await client.detach();
  }
}

async function run(mode, reducedMotion, focus = 'inside', traversal) {
  const page = await browser.newPage({viewport, deviceScaleFactor: 1, reducedMotion});
  await page.route('**/*', route => {
    const request = new URL(route.request().url());
    if (request.origin !== new URL(url).origin) return route.abort();
    if (request.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
    if (files.has(request.pathname)) return route.fulfill({contentType: request.pathname.endsWith('css')
      ? 'text/css' : 'text/javascript', body: files.get(request.pathname)});
    return route.abort();
  });
  await page.goto(url + '?mode=' + mode);
  const title = `Chrovelleaf ActionBar ${reducedMotion} ${process.pid}`;
  if (headed) {
    await page.evaluate(value => { document.title = value; }, title);
    await page.bringToFront();
  }
  const mediaReduced = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const origin = page.locator('#origin');
  await origin.focus();
  await page.evaluate(() => {
    const node = id => document.querySelector('#' + id);
    window.readBar = () => {
      const bar = node('bar'), copy = node('copy'), host = node('host'), grid = host.querySelector('[role="grid"]');
      const a = document.activeElement;
      const active = a.id || a.getAttribute('role') || a.tagName;
      const rect = el => el?.getBoundingClientRect();
      const br = rect(bar), hr = rect(host), cr = rect(copy);
      const cs = bar && getComputedStyle(bar);
      const hit = cr && document.elementFromPoint(cr.x + cr.width / 2, cr.y + cr.height / 2)?.closest('button,[role=row]');
      return {mounted: !!bar, retained: !!bar && bar === window.originalBar, active,
        activeName: a.getAttribute('aria-label') ?? (a.matches('button') ? a.textContent : null),
        text: bar?.innerText ?? null, position: cs?.position ?? null, transform: cs?.translate ?? null,
        easing: cs?.transitionTimingFunction ?? null,
        bottomFromHost: br ? hr.bottom - br.bottom : null, height: br?.height ?? null, hostHeight: hr.height,
        width: br?.width ?? null, copyTopFromHostBottom: cr ? cr.top - hr.bottom : null,
        padding: grid ? getComputedStyle(grid).paddingBottom : null, hit: hit?.id ?? null,
        disabled: copy?.disabled ?? null, events: window.trace.slice()};
    };
    window.animations = () => node('bar')?.getAnimations() ?? [];
    window.freeze = (t = 0) => window.animations().map(a => {
      const d = a.effect.getTiming().duration;
      a.pause();
      a.currentTime = Math.min(d, t);
      return {duration: d, property: a.transitionProperty, easing: a.effect.getKeyframes()[0].easing};
    });
    window.frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.finish = () => { for (const a of window.animations()) a.finish(); };
  });
  const read = () => page.evaluate(() => window.readBar());
  const ax = () => page.locator('#bar').ariaSnapshot({timeout: 1000}).catch(() => null);
  const set = state => page.evaluate(value => window.setSelection(value), state);
  const finish = () => page.evaluate(() => window.finish());
  const freeze = time => page.evaluate(t => window.freeze(t), time);
  const step = async (time, waitForMotion = false) => {
    if (waitForMotion) await page.waitForFunction(() => window.animations().length > 0);
    return {motion: await freeze(time), ...await read()};
  };
  if (reader) {
    assert.equal(browser.version(), '141.0.7390.37');
    assert.equal(await page.evaluate(() => document.compatMode), 'CSS1Compat');
    let processId = server?.process().pid;
    if (!processId) {
      const client = await browser.newBrowserCDPSession();
      try {
        const {processInfo} = await client.send('SystemInfo.getProcessInfo');
        processId = processInfo.find(process => process.type === 'browser')?.id;
        assert(Number.isInteger(processId) && processId > 0, 'Chromium process is identified');
      } finally {
        await client.detach();
      }
    }
    console.log(JSON.stringify({event: 'browser-ready', title, processId,
      version: browser.version(), s2: s2.commit}));
    for (let index = 0; ; index++) {
      const commandPath = join(out, 'actionbar-command-' + index);
      const deadline = Date.now() + 25000;
      let command;
      while (!command) {
        command = await readFile(commandPath, 'utf8').catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        if (!command && Date.now() >= deadline) throw new Error('No reader command ' + index);
        if (!command) await new Promise(resolve => setTimeout(resolve, 20));
      }
      if (command === 'quit') return;
      let clip;
      if (command === 'focus-origin') await origin.focus();
      else if (command === 'open' || command === 'reverse') {
        if (command === 'open' && await origin.count()) await origin.click();
        else await set(['0']);
        await page.locator('#bar').waitFor({state: 'attached'});
        await page.evaluate(() => { window.originalBar ??= document.querySelector('#bar'); });
        await page.waitForFunction(() => window.animations().length || window.readBar().bottomFromHost === 8);
        await finish();
        await page.evaluate(() => window.frames());
      } else if (command === 'focus-copy') await page.locator('#copy').focus();
      else if (command === 'clip') {
        await page.keyboard.press('Escape');
        clip = await step(150, true);
        assert.equal(clip.active, 'copy');
        assert(clip.copyTopFromHostBottom > 0 && clip.hit === null);
      } else if (command === 'finish') {
        await finish();
        await page.locator('#bar').waitFor({state: 'detached'});
        await page.evaluate(() => { window.originalBar = null; });
        await page.evaluate(() => window.frames());
      } else if (command === 'remove-origin') await page.evaluate(() => window.removeOrigin());
      else assert.equal(command, 'snapshot');
      const state = await read();
      const reply = join(out, 'actionbar-reply-' + index);
      await writeFile(reply + '.tmp', JSON.stringify({
        ...state, presented: state.mounted, clip: clip ?? null,
        copies: state.events.filter(event => event[0] === 'copy').length,
      }));
      await rename(reply + '.tmp', reply);
    }
  }
  const absent = await read();
  await origin.click();
  await page.locator('#bar').waitFor({state: 'attached'});
  await page.evaluate(() => { window.originalBar = document.querySelector('#bar'); });
  if (mode === 'live') {
    await page.waitForFunction(() => window.readBar().bottomFromHost === 8);
    await page.locator('#copy').focus();
    await page.keyboard.press('Escape');
    const late = await page.waitForFunction(() => {
      const animation = window.animations()[0];
      if (animation?.currentTime >= 125) {
        return {time: animation.currentTime, duration: animation.effect.getTiming().duration, ...window.readBar()};
      }
    }, null, {timeout: 3000});
    await page.keyboard.press('Enter');
    await page.locator('#bar').waitFor({state: 'detached'});
    await page.evaluate(() => window.frames());
    const result = {mediaReduced, late: await late.jsonValue(), closed: await read()};
    await page.close();
    return result;
  }
  const entered = await step(0, mode !== 'standalone');
  const entryMid = mode !== 'standalone' ? await step(90) : null;
  await finish();
  await page.evaluate(() => window.frames());
  const open = await read();
  if (native) {
    const names = ['Copy', 'Clear selection', '1 selected'];
    const lookup = (name, slot) => uia('lookup', {window: title, name, slot, details: true});
    async function snapshot() {
      return [await lookup(names[0]), await lookup(names[1]), await lookup(names[2])];
    }
    await page.locator('#copy').focus();
    const openNodes = await waitForProvider(async () => {
      const nodes = await snapshot();
      return nodes[0]?.focused && nodes.every(node => node?.runtimeId?.length) && nodes;
    });
    const original = await lookup('Copy', 'open');
    assert.deepEqual(original.runtimeId, openNodes[0].runtimeId);
    await page.keyboard.press('Escape');
    const frame = {...await step(150, true), timeMs: await page.evaluate(() => window.animations()[0].currentTime)};
    assert.equal(frame.timeMs, 150);
    assert.equal(frame.active, 'copy');
    assert(frame.retained && frame.copyTopFromHostBottom > 0 && frame.hit === null, JSON.stringify(frame));
    const fullAX = await readFullAX(page);
    const lateNodes = await waitForProvider(async () => {
      const nodes = await snapshot();
      return nodes.every(node => node?.offscreen && node?.bounds) && nodes;
    });
    assert.deepEqual(lateNodes.map(node => node.runtimeId), openNodes.map(node => node.runtimeId));
    assert.deepEqual(lateNodes.map(node => node.role), ['ControlType.Button', 'ControlType.Button', 'ControlType.Text']);
    for (const node of lateNodes.slice(0, 2)) {
      assert(node.enabled && node.focusable && node.invoke && node.bounds.height > 0, JSON.stringify(node));
    }
    assert.equal(lateNodes[0].focused, true);
    const heldAction = await uia('request', {slot: 'open', method: 'invoke'});
    assert.equal(heldAction, true);
    await page.waitForFunction(() => window.trace.some(event => event[0] === 'copy'));
    const afterInvoke = await read();
    assert.deepEqual(afterInvoke.events, [...frame.events, ['copy']]);
    const copy = await page.locator('#copy').boundingBox();
    await page.mouse.click(copy.x + copy.width / 2, copy.y + copy.height / 2);
    const afterPointer = await read();
    assert.deepEqual(afterPointer.events, afterInvoke.events);
    await finish();
    await page.locator('#bar').waitFor({state: 'detached'});
    await page.evaluate(() => window.frames());
    const removed = await waitForProvider(async () => {
      const nodes = await snapshot();
      return nodes.every(node => node === null) && nodes;
    });
    const staleAction = await uia('request', {slot: 'open', method: 'invoke'});
    assert.equal(staleAction, 'ElementNotAvailableException');
    const closed = await read();
    assert.equal(closed.active, 'origin');
    assert.deepEqual(closed.events, afterInvoke.events);
    await page.close();
    return {mediaReduced, open, frame, fullAX, names, openNodes, original, lateNodes,
      heldAction, afterInvoke, afterPointer, removed, staleAction, closed};
  }
  if (traversal) {
    const {lifetime, key} = traversal;
    assert.equal(await page.evaluate(() => document.compatMode), 'CSS1Compat');
    const sampleFocus = () => page.evaluate(() => {
      const active = document.activeElement;
      return {
        tag: active.tagName,
        id: active.id,
        role: active.getAttribute('role'),
        name: active.getAttribute('aria-label'),
        text: active.tagName === 'BODY' ? null : active.textContent.slice(0, 80),
        row: active.closest('[role=row]')?.textContent ?? null,
      };
    });
    const clip = async () => {
      await page.keyboard.press('Escape');
      const frame = await step(150, true);
      assert.equal(frame.active, 'copy');
      assert(frame.retained && frame.copyTopFromHostBottom > 0 && frame.hit === null);
    };
    const frames = () => page.evaluate(() => window.frames());
    const removeOrigin = () => page.evaluate(() => window.removeOrigin());
    const press = async () => {
      await page.keyboard.press(key);
      await frames();
      return sampleFocus();
    };
    await page.locator('#copy').focus();
    const before = await sampleFocus();
    if (lifetime === 'early') await removeOrigin();
    await clip();
    await set(['0']);
    await finish();
    await frames();
    assert.equal((await sampleFocus()).id, 'copy');
    await clip();
    if (lifetime === 'late') await removeOrigin();
    await finish();
    await page.locator('#bar').waitFor({state: 'detached'});
    await frames();
    const closed = await sampleFocus();
    const first = await press();
    const second = await press();
    await page.close();
    return {lifetime, key, before, closed, first, second};
  }

  await set(['0', '1']);
  const two = await read();
  await set('all');
  const all = await read();
  await page.locator('#copy').focus();
  if (focus === 'removed') await page.evaluate(() => window.removeOrigin());
  await page.keyboard.press('Escape');
  if (mode === 'standalone') {
    await page.locator('#bar').waitFor({state: 'detached'});
    await page.evaluate(() => window.frames());
    const closed = await read();
    await page.close();
    return {mediaReduced, absent, entered, entryMid, open, two, all, closed};
  }
  const exit = await step(0, true);
  const exitTail = {...await step(150), ax: await ax(), fullAX: await readFullAX(page)};
  if (focus === 'inside') {
    await page.keyboard.press('Enter');
    exitTail.afterEnter = await read();
  }
  const exitMid = {...await step(90), ax: await ax()};
  await page.screenshot({path: join(out, `${reducedMotion}-${focus}-exit.png`)});
  if (focus === 'inside') {
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    exitMid.afterTab = await read();
    await page.keyboard.press('Enter');
    exitMid.afterClear = await read();
    await page.locator('#copy').focus();
    await page.keyboard.down('Escape');
    await page.keyboard.down('Escape');
    await page.keyboard.up('Escape');
    exitMid.afterEscape = await read();
    const copy = await page.locator('#copy').boundingBox();
    await page.mouse.click(copy.x + copy.width / 2, copy.y + copy.height / 2);
    exitMid.afterClick = await read();
    await set(['0']);
  }
  const reopened = focus === 'inside' ? await step(0) : null;
  if (reopened) {
    await finish();
    await page.locator('#copy').focus();
    await page.keyboard.press('Escape');
    await step(90, true);
  } else if (focus === 'outside') {
    await page.locator('#after').focus();
  }
  const secondExit = await read();
  await finish();
  await page.locator('#bar').waitFor({state: 'detached'});
  await page.evaluate(() => window.frames());
  const closed = await read();
  await page.close();
  return {mediaReduced, absent, entered, entryMid, open, two, all, exit, exitMid, exitTail, reopened, secondExit, closed};
}

async function runLifecycle() {
  for (const [name, mode, motion, focus] of [
    ['standalone', 'standalone', 'no-preference', 'inside'], ['collection', 'collection', 'no-preference', 'inside'],
    ['reduced', 'collection', 'reduce', 'inside'], ['outside', 'collection', 'no-preference', 'outside'],
    ['removed', 'collection', 'no-preference', 'removed'],
    ['live', 'live', 'no-preference'], ['liveReduced', 'live', 'reduce'],
  ]) evidence.profiles[name] = await run(mode, motion, focus);
  const {standalone, collection, reduced, outside, removed, live, liveReduced} = evidence.profiles;
  assert.equal(standalone.entered.motion.length, 0);
  assert.equal(standalone.open.hostHeight, collection.open.hostHeight);
  assert.equal(standalone.open.width, 384);
  assert.equal(standalone.open.height, collection.open.height);
  assert.equal(standalone.open.bottomFromHost, 8);
  assert.equal(standalone.closed.active, 'origin');
  assert.equal(live.mediaReduced, false);
  assert.equal(liveReduced.mediaReduced, true);
  for (const p of [live, liveReduced]) {
    assert.ok(Math.abs(p.late.duration - 200) < 0.1);
    assert.equal(p.late.active, 'copy');
    assert.equal(p.late.retained, true);
    assert.equal(p.late.text, 'Copy\n1 selected');
    assert.equal(p.late.hit, null);
    assert.deepEqual(p.closed.events, [['selection', []], ['copy']]);
    assert.equal(p.closed.active, 'origin');
  }
  for (const p of [collection, reduced]) {
    assert.equal(p.entered.motion[0].duration, 200);
    assert.equal(p.open.easing, 'cubic-bezier(0.45, 0, 0.4, 1)');
    assert.equal(p.open.bottomFromHost, 8);
    assert.equal(p.entered.bottomFromHost, -56);
    assert.equal(p.exitMid.text, 'Copy\nAll selected');
    assert.equal(p.exitMid.padding, '72px');
    assert.equal(p.exitMid.hostHeight, p.absent.hostHeight);
    assert.equal(p.exitMid.hit, 'copy');
    assert.equal(p.exitTail.hit, null);
    assert.ok(p.exitTail.copyTopFromHostBottom >= 0);
    assert.match(p.exitTail.ax, /button "Copy"/);
    assert.match(p.exitTail.ax, /button "Clear selection"/);
    assert.match(p.exitTail.ax, /All selected/);
    const copy = p.exitTail.fullAX.find(node => node.name === 'Copy' && node.role === 'button');
    const clear = p.exitTail.fullAX.find(node => node.name === 'Clear selection' && node.role === 'button');
    assert.ok(copy && !copy.ignored && copy.properties.focusable && copy.properties.focused);
    assert.ok(clear && !clear.ignored && clear.properties.focusable);
    assert.ok(p.exitTail.fullAX.some(node => node.name === 'All selected' && !node.ignored));
    assert.deepEqual(p.exitTail.afterEnter.events, [...p.exitTail.events, ['copy']]);
    assert.match(p.exitMid.ax, /button "Copy"/);
    assert.equal(p.exitMid.afterTab.activeName, 'Clear selection');
    assert.deepEqual(p.exitMid.afterClear.events, [...p.exitMid.afterTab.events, ['selection', []]]);
    assert.deepEqual(p.exitMid.afterEscape.events, [...p.exitMid.afterClear.events, ['selection', []]]);
    assert.deepEqual(p.exitMid.afterClick.events, [...p.exitMid.afterEscape.events, ['copy']]);
    assert.equal(p.reopened.retained, true);
    assert.equal(p.reopened.active, 'copy');
    assert.equal(p.reopened.text, 'Copy\n1 selected');
    assert.equal(p.reopened.bottomFromHost, p.exitMid.bottomFromHost);
    assert.ok(Math.abs(p.reopened.motion[0].duration - 102.624) < 0.1);
    assert.equal(p.secondExit.text, 'Copy\n1 selected');
    assert.equal(p.closed.active, 'origin');
    assert.equal(p.closed.padding, '0px');
  }
  assert.equal(outside.closed.active, 'after');
  assert.equal(removed.closed.active, 'BODY');
  await writeFile(join(out, 'browser.json'), JSON.stringify(evidence, null, 2) + '\n');
}

try {
  if (reader) {
    await run('collection', 'no-preference');
  } else if (native) {
    evidence.provider = 'Chromium Windows UI Automation';
    for (const motion of ['no-preference', 'reduce']) evidence.profiles[motion] = await run('collection', motion);
    await writeFile(join(out, 'browser-uia.json'), JSON.stringify(evidence, null, 2) + '\n');
  } else if (flag === '--restoration-keys') {
    assert.equal(browser.version(), '141.0.7390.37');
    const results = [];
    for (const lifetime of ['live', 'early', 'late']) {
      for (const key of ['Tab', 'Shift+Tab', 'ArrowDown']) {
        results.push(await run('collection', 'no-preference', 'inside', {lifetime, key}));
      }
    }
    await writeFile(join(out, 'focus.json'), JSON.stringify({browser: browser.version(), commit: s2.commit, results}, null, 2) + '\n');
  } else {
    await runLifecycle();
  }
} finally {
  bridge?.stdin.end();
  await browser.close();
  await server?.close();
}
