import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const [, , dependencyDir, output, planPath = join(reference, 'swatch-picker-cases.json')] = process.argv;
assert(dependencyDir && output, 'Usage: node reference/swatch-picker.mjs <locked dependencies> <output> [plan]');
const dependencies = resolve(dependencyDir);
const load = createRequire(join(dependencies, 'package.json'));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const plan = await json(resolve(planPath));
const pins = await json(join(reference, '../research/upstreams.json'));
const lock = await json(join(reference, 'package-lock.json'));
const versions = {};
for (const name of [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately']) {
  const installed = await json(join(dependencies, 'node_modules', name, 'package.json'));
  const pinned = lock.packages['node_modules/' + name];
  assert.equal(installed.version, pinned.version);
  versions[name] = installed.version;
  if (name === pins.s2.name) {
    assert.equal(installed.gitHead, pins.s2.commit);
    assert.equal(pinned.integrity, pins.s2.integrity);
  }
}
const keys = Object.fromEntries(Object.entries(plan.colors).map(([key, channels]) =>
  ['#' + [...channels.slice(0, 3), Math.round((channels[3] ?? 1) * 255)]
    .map(byte => byte.toString(16).padStart(2, '0')).join(''), key]));
const logicalKey = key => keys[key?.toLowerCase()] ?? key;
const {outputFiles} = await load('esbuild').build({
  absWorkingDir: reference, entryPoints: ['swatch-picker-fixture.jsx'], outdir: resolve(output),
  bundle: true, write: false, format: 'esm', nodePaths: [join(dependencies, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"', SWATCH_PICKER_PLAN: JSON.stringify(plan)},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/swatch-picker-fixture.css">' +
  '<div id="app"></div><script type="module" src="/swatch-picker-fixture.js"></script>';
const browser = await load('playwright').chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
await mkdir(output, {recursive: true});
const profiles = {};
try {
  assert.equal(browser.version(), '141.0.7390.37');
  const page = await browser.newPage({viewport: {width: 420, height: 290}, deviceScaleFactor: 1, reducedMotion: 'reduce'});
  const cdp = await page.context().newCDPSession(page);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'swatches.test') return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
    if (!files.has(url.pathname)) return route.abort();
    return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
      body: Buffer.from(files.get(url.pathname))});
  });
  for (const direction of ['ltr', 'rtl']) for (const spec of plan.cases) {
    if (spec.direction && direction !== spec.direction) continue;
    const errors = [];
    const receiveError = error => errors.push(error.message);
    page.on('pageerror', receiveError);
    await page.goto(`http://swatches.test/?case=${spec.name}&direction=${direction}`);
    const list = page.getByRole('listbox');
    await list.waitFor();
    await page.locator('#' + (spec.entry ?? 'before')).focus();
    const items = await list.evaluate(el => {
      const bounds = el.parentElement.getBoundingClientRect();
      return [...el.querySelectorAll('[role=option]')].map(option => {
        const box = option.getBoundingClientRect();
        return {authored: option.dataset.probe ?? option.querySelector('[data-probe]')?.dataset.probe,
          key: option.dataset.key, disabled: option.getAttribute('aria-disabled') === 'true',
          x: box.x - bounds.x, y: box.y - bounds.y, width: box.width, height: box.height};
      });
    });
    const steps = [];
    for (const action of spec.actions) {
      const [kind, argument] = action.split(':');
      if (kind === 'Set') await page.evaluate(key => window.setSelection(key), argument);
      else if (kind === 'Locale') await page.evaluate(locale => window.setLocale(locale), argument);
      else if (kind === 'Wait') await page.waitForTimeout(Number(argument));
      else if (kind === 'Type' || kind === 'Ctrl') {
        const key = argument;
        const modifiers = kind === 'Ctrl' ? 2 : 0;
        await cdp.send('Input.dispatchKeyEvent', {type: 'keyDown', key, text: modifiers ? '' : key, modifiers});
        await cdp.send('Input.dispatchKeyEvent', {type: 'keyUp', key, modifiers});
      }
      else if (kind === 'Accept' || kind === 'Reject') await page.evaluate(accept => { window.accept = accept; }, kind === 'Accept');
      else if (kind === 'Down' || kind === 'Up') await page.keyboard[kind.toLowerCase()](argument);
      else {
        const forward = direction === 'ltr' ? 'ArrowRight' : 'ArrowLeft';
        const back = direction === 'ltr' ? 'ArrowLeft' : 'ArrowRight';
        await page.keyboard.press(({Forward: forward, Back: back, ReverseTab: 'Shift+Tab'})[kind] ?? kind);
      }
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const state = await list.evaluate(el => {
        const owner = document.activeElement;
        const focus = owner.closest('[role=option]')?.dataset.key ?? (el.contains(owner) ? 'list' : owner.id || 'unfocused');
        const selected = [...el.querySelectorAll('[aria-selected=true]')].map(item => item.dataset.key);
        return {focus, selected, requests: window.requests.splice(0)};
      });
      steps.push({action, focus: logicalKey(state.focus), selected: state.selected.map(logicalKey),
        requests: state.requests.map(event => ({key: event.key, observed: event.observed.map(logicalKey)}))});
    }
    assert.deepEqual(errors, []);
    profiles[spec.name + '-' + direction] = {source: spec.disabled ? 'React Aria' : 'S2', items, steps};
    page.off('pageerror', receiveError);
  }
  await writeFile(join(output, 'browser.json'), JSON.stringify({browser: browser.version(), upstream: pins.s2,
    versions, profiles}, null, 2) + '\n');
  console.log(`Captured ${Object.keys(profiles).length} pinned ColorSwatchPicker profiles`);
} finally {
  await browser.close();
}
