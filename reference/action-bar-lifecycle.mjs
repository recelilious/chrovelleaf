import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONBAR_REFERENCE_DIR ?? here);
const out = resolve(process.argv[2] ?? join(here, 'artifacts/action-bar-lifecycle'));
const require = createRequire(join(deps, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(deps, 'package-lock.json'))).packages;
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
const browser = await chromium.launch({args: ['--disable-gpu', '--force-color-profile=srgb']});
const viewport = {width: 700, height: 540};
const evidence = {browser: browser.version(), s2: s2.commit, viewport, dpr: 1, profiles: {}};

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

async function run(mode, reducedMotion, focus = 'inside') {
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

try {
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
} finally {
  await browser.close();
}
