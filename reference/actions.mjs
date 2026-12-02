import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.env.ACTIONS_REFERENCE_DIR ?? here);
const output = resolve(process.env.ACTIONS_OUTPUT_DIR ?? join(here, 'artifacts', 'actions'));
const require = createRequire(join(dependencies, 'package.json'));
const {build} = require('esbuild');
const {chromium} = require('playwright');
const {PNG} = require('pngjs');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(dependencies, 'package-lock.json'))).packages;
const installed = async name => json(join(dependencies, 'node_modules', name, 'package.json'));
assert.deepEqual([lock['node_modules/' + s2.name].version, lock['node_modules/' + s2.name].integrity],
  [s2.version, s2.integrity]);
assert.equal((await installed(s2.name)).gitHead, s2.commit);
for (const name of ['react-aria', 'react-aria-components']) {
  assert.equal((await installed(name)).version, lock['node_modules/' + name].version);
  assert.equal((await installed(name)).gitHead, '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc');
}
const {outputFiles} = await build({
  stdin: {contents: await readFile(join(here, 'actions-fixture.jsx'), 'utf8'),
    sourcefile: 'actions-fixture.jsx', loader: 'jsx', resolveDir: dependencies},
  outfile: join(output, 'actions.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'}
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://actions.test';
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Actions reference</title>
  <link rel="stylesheet" href="/actions.css"><link rel="icon" href="data:,">
  <style>
  :root { --s2-font-family-sans: Arial; font-family: Arial; }
  body { margin: 20px; }
  .samples { display:flex; align-items:center; gap:12px; padding:8px; }
  .samples:nth-of-type(1) { background:#404040; }
  </style><div id="app"></div><script type="module" src="/actions.js"></script>`;
const profile = {viewport: {width: 1000, height: 680}, deviceScaleFactor: 2, locale: 'en-US'};
await mkdir(output, {recursive: true});
const browser = await chromium.launch({args: ['--force-color-profile=srgb', '--disable-gpu']});
const result = {s2, browser: browser.version(), profile, schemes: {}};
try {
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({...profile, colorScheme: scheme});
    const errors = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
      if (url.origin === origin && files.has(url.pathname)) {
        return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
          body: files.get(url.pathname)});
      }
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const segmentNames = {disabled: 'Off', few: 'Few', many: 'More items'};
    const element = id => Object.hasOwn(segmentNames, id)
      ? page.getByRole('radio', {name: segmentNames[id]}) : page.locator('#' + id);
    await page.goto(origin);
    await element('segments').waitFor({timeout: 10000});
    const settle = () => page.waitForTimeout(260);
    const drain = () => page.evaluate(() => globalThis.actionEvents.splice(0));
    const active = () => page.evaluate(() => document.activeElement.id || document.activeElement.textContent);
    const sample = locator => locator.evaluate(el => {
      const c = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {box: [rect.x, rect.y, rect.width, rect.height], size: [rect.width, rect.height],
        color: c.color, background: c.backgroundColor,
        radius: c.borderTopLeftRadius, padding: c.paddingInlineStart, font: [c.fontSize, c.lineHeight, c.fontWeight],
        columnGap: c.columnGap, outline: [c.outlineWidth, c.outlineOffset, c.outlineColor], transform: c.transform,
        decoration: c.textDecorationLine, pressed: el.getAttribute('aria-pressed'), checked: el.getAttribute('aria-checked'),
        role: el.getAttribute('role') || el.tagName.toLowerCase(), disabled: el.matches(':disabled,[aria-disabled=true]')};
    });
    const pixels = async (frame, boxes) => {
      const data = await page.screenshot({path: join(output, scheme + '-' + frame + '.png')});
      const png = PNG.sync.read(data);
      const read = (x, y) => {
        const offset = 4 * (Math.round(y * profile.deviceScaleFactor) * png.width + Math.round(x * profile.deviceScaleFactor));
        return [...png.data.subarray(offset, offset + 4)];
      };
      return Object.fromEntries(Object.entries(boxes).map(([name, [x, y, width, height]]) =>
        [name, {fill: read(x + width / 2, y + 4), above: read(x + width / 2, y - 3),
          middle: read(x + width / 2, y + height / 2)}]));
    };
    await settle();
    const entry = result.schemes[scheme] = {initial: await drain(), states: {}};
    assert.deepEqual(entry.initial, [['segment-change', 'disabled']]);
    for (const id of ['action-XS','action-S','action-M','action-L','action-XL','action-disabled','action-pending',
      'action-quiet','action-static','toggle','toggle-selected','toggle-emphasized','toggle-disabled','link','link-quiet',
      'link-button','link-disabled','toolbar','toggle-group','segments','bar','disabled','few','many','cancel','continue']) {
      entry.states[id] = {idle: await sample(element(id))};
    }
    for (const size of ['S','M','L','XL']) {
      const close = element('close-' + size).locator('button');
      const svg = close.locator('svg');
      const paint = await svg.locator('path').first().evaluate(path => getComputedStyle(path).fill);
      entry.states['close-' + size] = {idle: await sample(close), glyph: (await svg.boundingBox()).width, paint};
    }
    entry.pixels = {idle: await pixels('idle', Object.fromEntries(Object.entries(entry.states).map(([name, row]) =>
      [name, row.idle.box])))};
    for (const id of ['action-M','action-quiet','action-static','toggle','toggle-emphasized','link','link-quiet','link-button','few','many']) {
      await element(id).hover();
      await settle();
      entry.states[id].hover = await sample(element(id));
      if (id === 'action-M') entry.pixels.hover = await pixels('hover', {[id]: entry.states[id].hover.box});
      await page.mouse.down();
      await settle();
      entry.states[id].down = await sample(element(id));
      if (id === 'action-M') entry.pixels.down = await pixels('down', {[id]: entry.states[id].down.box});
      await page.mouse.move(970, 640);
      await page.mouse.up();
      await element(id).focus();
      await page.keyboard.press('Tab');
      await element(id).focus();
      await settle();
      entry.states[id].focus = await sample(element(id));
      if (id === 'action-M') entry.pixels.focus = await pixels('focus', {[id]: entry.states[id].focus.box});
    }
    assert(!(await drain()).some(([name]) => name.endsWith('-press')), 'outside release committed');
    const pending = await sample(element('action-pending'));
    entry.states['action-pending'].delayed = {
      ...pending, progress: await element('action-pending').getByRole('progressbar').isVisible()
    };
    assert.equal(entry.states['action-pending'].delayed.progress, true);
    entry.pixels.pending = await pixels('pending', {'action-pending': pending.box});
    entry.keys = {};
    for (const id of ['action-M','toggle','link','link-button']) {
      entry.keys[id] = {};
      await element(id).focus();
      for (const key of ['Space', 'Enter', 'Control+Enter']) {
        const modified = key.startsWith('Control+');
        const physicalKey = modified ? 'Enter' : key;
        if (modified) await page.keyboard.down('Control');
        await page.keyboard.down(physicalKey);
        const down = await drain();
        await page.keyboard.up(physicalKey);
        if (modified) await page.keyboard.up('Control');
        entry.keys[id][key] = {down, up: await drain(), hash: new URL(page.url()).hash};
        await page.evaluate(() => history.replaceState(null, '', '/'));
      }
    }
    entry.group = [];
    await element('group-before').focus();
    for (const key of ['Tab', 'ArrowRight', 'ArrowRight', 'Home', 'Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      entry.group.push([key, await active()]);
    }
    await page.evaluate(() => actionFixture.setRtl(true));
    await page.waitForFunction(() => document.querySelector('#toolbar').closest('[dir]')?.dir === 'rtl');
    await element('first').focus();
    await page.keyboard.press('ArrowLeft');
    entry.rtl = await active();
    assert.deepEqual(entry.group.map(([, focus]) => focus), ['first', 'last', 'last', 'last', 'group-after', 'last']);
    assert.equal(entry.rtl, 'last');
    await page.evaluate(() => actionFixture.setRtl(false));
    await page.getByRole('button', {name: 'Filter One'}).click();
    await page.getByRole('button', {name: 'Filter Two'}).click();
    await page.getByRole('button', {name: 'Filter One'}).click();
    entry.toggleGroup = await drain();
    assert.deepEqual(entry.toggleGroup, [['group-change', ['filter-one']],
      ['group-change', ['filter-one', 'filter-two']], ['group-change', ['filter-two']]]);
    const offsets = () => element('button-width').locator('button,a').evaluateAll(buttons =>
      buttons.map(b => [b.offsetLeft, b.offsetTop]));
    entry.overflow = [await offsets()];
    await page.evaluate(() => actionFixture.setWidth(120));
    await settle();
    entry.overflow.push(await offsets());
    assert.equal(entry.overflow[0][1][1], 0);
    assert(entry.overflow[1][1][1] > 0);
    entry.pixels.overflow = await pixels('overflow', {continue: (await sample(element('continue'))).box});
    await element('many').focus();
    await page.keyboard.press('Space');
    entry.segment = {events: await drain(), committed: await sample(element('many'))};
    assert.deepEqual(entry.segment.events, [['segment-change', 'many']]);
    await settle();
    entry.pixels.segment = await pixels('segment', {many: entry.segment.committed.box});
    await page.evaluate(() => actionFixture.setCount(0));
    await element('bar').waitFor({state: 'detached'});
    await element('trigger').click();
    await element('copy').focus();
    await page.keyboard.press('Escape');
    await element('bar').waitFor({state: 'detached'});
    await page.waitForFunction(() => document.activeElement.id === 'trigger');
    entry.bar = {events: await drain(), focus: await active()};
    assert.deepEqual(entry.bar.events, [['clear', null]]);
    assert.equal(entry.bar.focus, 'trigger');
    await page.evaluate(() => actionFixture.setCount('all'));
    await element('bar').waitFor();
    entry.bar.all = await element('bar').innerText();
    entry.pixels.all = await pixels('all', {bar: (await sample(element('bar'))).box});
    assert.deepEqual(errors, []);
    await context.close();
  }
  await writeFile(join(output, 'browser.json'), JSON.stringify(result, null, 2) + '\n');
} finally {
  await browser.close();
}
