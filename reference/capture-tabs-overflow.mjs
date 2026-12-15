import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {PNG} from 'pngjs';
import {listenLoopback} from './listen-loopback.mjs';
import {tabsReader} from './tabs-panel-reader.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv[2] ?? join(root, 'artifacts/tabs-overflow'));
const reader = process.argv[3] === '--reader';
const json = async name => JSON.parse(await readFile(join(root, name), 'utf8'));
const {s2} = await json('../research/upstreams.json');
const {packages} = await json('package-lock.json');
const locked = packages['node_modules/' + s2.name];
assert.deepEqual([locked.version, locked.resolved, locked.integrity], [s2.version, s2.tarball, s2.integrity]);
assert.equal((await json('node_modules/' + s2.name + '/package.json')).gitHead, s2.commit);
const {outputFiles} = await build({absWorkingDir: root, entryPoints: ['tabs-overflow-fixture.jsx'],
  outdir: output, bundle: true, write: false, format: 'esm', define: {'process.env.NODE_ENV': '"production"'}});
const assets = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Responsive TabPanel Reader Fixture</title><link rel="stylesheet" href="/tabs-overflow-fixture.css">
<style>:root{--s2-font-family-sans:Arial;font-family:Arial,sans-serif}body{margin:24px;background:white}</style><div id="root"></div>
<script type="module" src="/tabs-overflow-fixture.js"></script></html>`;
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/') return response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  const asset = assets.get(url.pathname);
  if (!asset) return response.writeHead(404).end();
  response.writeHead(200, {'Content-Type': url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(asset);
});
const origin = await listenLoopback(server);

async function settle(page) {
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  });
}

async function resize(page, width) {
  await page.evaluate(width => window.fixture.resize(width), width);
  await settle(page);
}

async function sample(page) {
  return page.evaluate(() => {
    const area = document.querySelector('#tabs');
    const list = area.querySelector('[role=tablist]');
    const picker = area.querySelector('button[aria-haspopup]');
    const popup = document.querySelector('[role=listbox]');
    const options = [...(popup?.querySelectorAll('[role=option]') ?? [])];
    const active = document.activeElement;
    const panel = area.querySelector('[data-body]');
    const hidden = [...area.querySelectorAll('[data-hidden-tab]')];
    const labels = hidden.map(tab => tab.getBoundingClientRect());
    const bounds = picker?.getBoundingClientRect();
    return {
      mode: list ? 'strip' : picker ? 'picker' : 'none',
      width: area.getBoundingClientRect().width,
      required: labels.length ? Math.max(...labels.map(rect => rect.right)) - Math.min(...labels.map(rect => rect.left)) : null,
      trigger: bounds ? [bounds.width, bounds.height] : null,
      triggerDisabled: picker?.disabled ?? false,
      expanded: picker?.getAttribute('aria-expanded') === 'true',
      value: picker?.textContent.trim() ?? '',
      key: window.fixture.selected,
      panel: panel?.dataset.body ?? '',
      panelRole: panel?.closest('[role=tabpanel], [role=group]')?.getAttribute('role') ?? '',
      focus: active === document.body ? 'none' : active === picker ? 'picker' :
        active === popup ? 'list' :
        active.id === 'before' || active.id === 'after' ? active.id :
          panel && active.contains(panel) ? 'panel' : active.textContent.trim(),
      menuCount: options.length,
      menu: options.map(option => [option.textContent.trim(), option.getAttribute('aria-disabled') === 'true',
        option.getAttribute('aria-selected') === 'true', active === option]),
      commits: window.fixture.events
    };
  });
}

async function boundary(page) {
  let low = 20;
  let high = 500;
  while (high - low > 1) {
    const width = Math.floor((low + high) / 2);
    await resize(page, width);
    if ((await sample(page)).mode === 'strip') high = width;
    else low = width;
  }
  await resize(page, low);
  const below = await sample(page);
  await resize(page, high);
  return {below, fits: await sample(page)};
}

async function flow(page, activation) {
  const steps = {};
  const record = async name => { await settle(page); steps[name] = await sample(page); };
  const key = name => page.keyboard.press(name);
  await page.getByRole('tab', {name: 'Overview'}).focus();
  await key('ArrowRight');
  await record('wide-arrow');
  await resize(page, 110);
  await record('narrow-from-strip');
  const trigger = await page.locator('#tabs button[aria-haspopup]').boundingBox();
  const raster = PNG.sync.read(await page.screenshot());
  const x = Math.floor(trigger.x + trigger.width / 2);
  const y = Math.floor(trigger.y + trigger.height);
  const paint = [1, 2, 3, 4].map(inset => [...raster.data.subarray(4 * ((y - inset) * raster.width + x),
    4 * ((y - inset) * raster.width + x) + 3)]);
  await page.locator('#before').focus();
  await key('Tab');
  await record('narrow-tab');
  await key('ArrowDown');
  await record('open');
  await key('Home');
  await key('ArrowDown');
  await record('skip-disabled');
  const disabled = await page.getByRole('option', {name: 'Details'}).boundingBox();
  await page.mouse.click(disabled.x + disabled.width / 2, disabled.y + disabled.height / 2);
  await record('disabled-pointer');
  if (activation === 'automatic') await key('Home');
  await key('Enter');
  await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => {}))));
  await record('commit');
  await key('Escape');
  await record('menu-closed');
  await page.evaluate(() => window.fixture.select('a'));
  await record('host-selection');
  await key('ArrowRight');
  await record('closed-arrow');
  await key('ArrowDown');
  await record('reopen');
  await resize(page, 320);
  await record('wide-from-open');
  await key('Tab');
  await record('wide-first-tab');
  await key('Tab');
  await record('wide-tab');
  await resize(page, 110);
  await page.locator('#before').focus();
  await key('Tab');
  await key('ArrowDown');
  await page.getByRole('option', {name: 'Overview'}).click();
  await page.evaluate(() => Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => {}))));
  await record('pointer-commit');
  await key('ArrowDown');
  await key('ArrowDown');
  await page.evaluate(() => window.fixture.replace(['a', 'b', 'c']));
  await record('replace-open');
  await page.evaluate(() => window.fixture.replace(['b', 'c', 'a']));
  await record('reorder-open');
  await key('ArrowDown');
  await record('arrow-after-reorder');
  await key('ArrowUp');
  await page.evaluate(() => window.fixture.disableHistory(true));
  await record('disable-focused-key');
  await key('ArrowDown');
  await record('arrow-after-disable');
  await page.evaluate(() => window.fixture.disableHistory(false));
  await key('Home');
  await page.evaluate(() => window.fixture.replace(['b', 'c', 'a'], 'c'));
  await record('disable-focused-row');
  await page.evaluate(() => window.fixture.replace(['b', 'c', 'a']));
  await key('Home');
  await page.evaluate(() => { window.fixture.replace(['a', 'c', 'b']); window.fixture.enableAll(); });
  await settle(page);
  await page.evaluate(() => window.fixture.replace(['b', 'a']));
  await record('remove-focused-row');
  await key('ArrowDown');
  await record('arrow-after-removal');
  await key('Escape');
  await page.getByRole('listbox').waitFor({state: 'hidden'});
  await page.evaluate(() => window.fixture.replace(['a', 'b', 'c']));
  await page.evaluate(() => window.fixture.disableAll(true));
  await page.locator('#before').focus();
  await key('Tab');
  await record('all-disabled');
  await page.evaluate(() => window.fixture.disable(true));
  await page.locator('#before').focus();
  await key('Tab');
  await record('control-disabled');
  return {steps, paint};
}

async function narrowParity(page) {
  const steps = {};
  const key = name => page.keyboard.press(name);
  async function capture(name) {
    await settle(page);
    const state = await sample(page);
    const strip = await page.getByRole('tab').evaluateAll(nodes => nodes.map(node => {
      const {x, width} = node.getBoundingClientRect();
      return [node.textContent.trim(), node.getAttribute('aria-disabled') === 'true', x, width];
    }));
    const panel = page.getByRole(state.mode === 'strip' ? 'tabpanel' : 'group');
    const panelTree = await panel.ariaSnapshot();
    steps[name] = {...state, strip, panelTree};
  }
  const fromBefore = async () => { await page.locator('#before').focus(); await key('Tab'); };
  await page.evaluate(() => window.fixture.replace(['a', 'b', 'c'], 'c'));
  await fromBefore();
  await key('ArrowRight');
  await capture('wide-disabled-row');
  await resize(page, 110);
  await fromBefore();
  await capture('narrow-trigger');
  await key('Tab');
  await capture('narrow-panel');
  await key('Tab');
  await capture('narrow-after');
  await key('Shift+Tab');
  await capture('narrow-panel-back');
  await key('Shift+Tab');
  await capture('narrow-trigger-back');
  await key('Space');
  await key('ArrowDown');
  await capture('narrow-row-option');
  await key('Tab');
  await capture('popup-tab');
  await page.locator('#before').focus();
  await key('Tab');
  if (!(await sample(page)).expanded) await key('ArrowDown');
  await key('Shift+Tab');
  await capture('popup-backtab');
  await page.locator('#before').focus();
  await key('Tab');
  if (!(await sample(page)).expanded) await key('ArrowDown');
  await key('End');
  await key('Escape');
  await page.getByRole('listbox').waitFor({state: 'hidden'});
  await capture('popup-escape');
  await page.evaluate(() => window.fixture.onlyOverviewEnabled());
  await key('ArrowDown');
  await key('End');
  await capture('key-overrides-row');
  await key('Enter');
  await page.getByRole('listbox').waitFor({state: 'hidden'});
  await capture('disabled-key-no-commit');
  await page.evaluate(() => window.fixture.disableAll(false));
  await settle(page);
  await fromBefore();
  await key('ArrowDown');
  await settle(page);
  await key('End');
  await settle(page);
  await key('Enter');
  await page.getByRole('listbox').waitFor({state: 'hidden'});
  await capture('narrow-row-commits');
  await page.evaluate(() => window.fixture.onlyOverviewEnabled());
  await fromBefore();
  await key('ArrowDown');
  await capture('selected-key-disabled-open');
  await key('Escape');
  await page.getByRole('listbox').waitFor({state: 'hidden'});
  await page.evaluate(() => window.fixture.disableAll(true));
  await fromBefore();
  await key('ArrowDown');
  await capture('all-keys-disabled-open');
  await key('Escape');
  await page.getByRole('listbox').waitFor({state: 'hidden'});
  await page.evaluate(() => window.fixture.disableAll(false));
  await resize(page, 320);
  await fromBefore();
  await capture('wide-selected-disabled-row');
  await page.evaluate(() => { window.fixture.select('a'); window.fixture.replace(['a', 'b', 'c']); });
  await page.evaluate(() => window.fixture.long(true));
  await capture('label-grows-at-fixed-width');
  await resize(page, 321);
  await capture('label-grows-after-resize');
  await page.evaluate(() => window.fixture.long(false));
  await capture('label-shrinks-at-fixed-width');
  await resize(page, 320);
  await capture('label-shrinks-after-resize');
  return steps;
}

async function capture(browser) {
  async function init(profile) {
    const page = await browser.newPage({viewport: {width: 640, height: 400}, deviceScaleFactor: 1, reducedMotion: 'reduce'});
    await page.goto(origin + profile);
    await page.locator('#tabs').waitFor();
    await settle(page);
    return page;
  }
  const result = {s2, browser: browser.version(), boundaries: {}, profiles: {}};
  for (const [name, query] of Object.entries({regular: '', compact: '?compact', rtl: '?rtl'})) {
    const page = await init(query);
    result.boundaries[name] = await boundary(page);
    await page.close();
  }
  const changed = await init('');
  result.contentChange = {before: await sample(changed)};
  await changed.evaluate(() => window.fixture.long(true));
  await settle(changed);
  result.contentChange.after = await sample(changed);
  result.boundaries.long = await boundary(changed);
  await changed.evaluate(() => window.fixture.count(1));
  result.boundaries.single = await boundary(changed);
  await changed.close();
  for (const [name, query] of Object.entries({automatic: '', manual: '?manual'})) {
    const page = await init(query);
    result.profiles[name] = await flow(page, name);
    await page.close();
  }
  const vertical = await init('?vertical');
  await resize(vertical, 110);
  result.profiles.vertical = await sample(vertical);
  const parity = await init('');
  result.profiles.parity = await narrowParity(parity);
  await writeFile(join(output, 'trace.json'), JSON.stringify(result, null, 2) + '\n');
}

let browser;
try {
  await mkdir(output, {recursive: true});
  browser = await chromium.launch({headless: !reader,
    args: ['--force-color-profile=srgb', ...(reader ? ['--force-renderer-accessibility=complete'] : [])]});
  if (reader) {
    const aria = await json('node_modules/react-aria/package.json');
    assert.equal(aria.version, packages['node_modules/react-aria'].version);
    await tabsReader(browser, origin, output, {
      s2: s2.version, commit: s2.commit, reactAria: aria.version, reactAriaCommit: aria.gitHead
    });
  } else {
    await capture(browser);
  }
} finally {
  await browser?.close();
  server.close();
}
