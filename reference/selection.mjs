import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {arch, platform, release} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {PNG} from 'pngjs';
import {captureSelectionSystemPalette} from './selection-system-browser.mjs';

const fixtureDir = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv.find(arg => arg.startsWith('--output='))?.slice(9)
  ?? join(fixtureDir, 'artifacts', 'selection'));
const behaviorOnly = process.argv.includes('--behavior-only');
assert(!behaviorOnly || (!process.argv.includes('--motion-only') && !process.argv.includes('--verify')),
  'Use --behavior-only without motion options');
const readJson = async name => JSON.parse(await readFile(join(fixtureDir, name), 'utf8'));
const lock = (await readJson('../research/upstreams.json')).s2;
const npmLock = (await readJson('package-lock.json')).packages;
const expectedDependency = npmLock['node_modules/' + lock.name];
assert.equal(expectedDependency.version, lock.version);
assert.equal(expectedDependency.resolved, lock.tarball);
assert.equal(expectedDependency.integrity, lock.integrity);
const installed = await readJson('node_modules/' + lock.name + '/package.json');
assert.equal(installed.gitHead, lock.commit);
for (const name of ['react-aria', 'react-aria-components', 'react-stately']) {
  assert.equal((await readJson(`node_modules/${name}/package.json`)).version,
    npmLock[`node_modules/${name}`].version);
}

const {outputFiles} = await build({
  absWorkingDir: fixtureDir, entryPoints: ['selection-fixture.jsx'], outdir: output,
  bundle: true, write: false, define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141'
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,"><link rel="stylesheet" href="/selection-fixture.css">
<style>
body { margin: 0; }
* { font-family: Arial, sans-serif !important; }
.matrix { display: grid; grid-template-columns: repeat(13, 112px); gap: 8px; padding: 24px; }
.cell { min-height: 60px; display: flex; align-items: center; padding-inline: 8px; }
.palette-matrix { display:grid; grid-template-columns:repeat(8,156px); gap:4px; padding:8px; }
.palette-cell { min-height:128px; padding:4px; }
</style><div id="app"></div><script src="/selection-fixture.js"></script>`;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') response.writeHead(200, {'Content-Type': 'text/html'}).end(html);
  else if (files.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css')
    ? 'text/css' : 'text/javascript'}).end(files.get(path));
  else response.writeHead(404).end();
});
await mkdir(output, {recursive: true});
await mkdir(join(output, 'crops'), {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;

async function behavior(page, direction, orientation) {
  await page.goto(`${origin}/?dir=${direction}&orientation=${orientation}`);
  const before = page.getByRole('button', {name: 'Before'});
  const after = page.getByRole('button', {name: 'After'});
  const checkbox = page.getByRole('checkbox', {name: 'Checkbox', exact: true});
  const a = page.getByRole('radio', {name: 'Radio A'});
  const d = page.getByRole('radio', {name: 'Radio D'});
  const trace = {};
  const focused = () => page.locator('input:focus').evaluateAll(items => items[0]?.value ?? null);
  const state = () => checkbox.evaluate(input => [input.checked, input.indeterminate,
    input.getAttribute('aria-checked')]);
  const changes = () => page.evaluate(() => window.selectionChanges.slice());

  await before.focus();
  await page.keyboard.press('Tab');
  trace.mixedAccessible = await checkbox.ariaSnapshot();
  trace.mixedInitial = await state();
  await page.keyboard.press('Enter');
  trace.mixedAfterEnter = await state();
  await page.keyboard.down('Space');
  trace.mixedSpaceDown = await state();
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  trace.mixedSpaceUp = await state();
  await page.locator('label').filter({has: checkbox}).click();
  trace.mixedLabelClick = await state();
  await page.evaluate(() => window.setMixed(false));
  await page.waitForFunction(() => !document.querySelector('input[type=checkbox]').indeterminate);
  trace.mixedClearedByHost = await state();

  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  const toggle = page.getByRole('switch', {name: 'Switch'});
  trace.switchSpace = await toggle.isChecked();
  const label = page.locator('label').filter({has: toggle});
  await label.hover();
  await page.mouse.down();
  await after.hover();
  await page.mouse.up();
  trace.switchReleaseOutside = await toggle.isChecked();
  await page.evaluate(() => window.setReadOnly(true));
  await toggle.focus();
  await page.keyboard.press('Space');
  trace.readOnlySpace = await toggle.isChecked();
  await label.click();
  trace.readOnlyLabelClick = await toggle.isChecked();
  await page.evaluate(() => window.setReadOnly(false));

  const checkboxTab = [];
  await toggle.focus();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Tab');
    checkboxTab.push(await focused());
    await page.keyboard.press('ArrowRight');
    checkboxTab.push(await focused());
    await page.keyboard.press('Space');
  }
  trace.checkboxTabAndArrow = checkboxTab;
  await page.keyboard.press('Tab');
  trace.forwardEntry = await focused();
  await page.keyboard.press('Enter');
  trace.radioEnter = await a.isChecked();
  await page.keyboard.press('Space');
  trace.radioSpace = await a.isChecked();
  trace.arrows = [];
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowUp']) {
    await page.keyboard.press(key);
    trace.arrows.push(await focused());
  }
  await page.keyboard.press('Home');
  trace.radioHome = await focused();
  await page.keyboard.press('Tab');
  trace.exit = await after.evaluate(node => node === document.activeElement);
  await page.keyboard.press('Shift+Tab');
  trace.selectedEntry = await focused();
  await after.focus();
  await page.evaluate(() => window.setRadio(null));
  await page.waitForFunction(() => !document.querySelector('input[type=radio]:checked'));
  await page.keyboard.press('Shift+Tab');
  trace.reverseEntry = await focused();
  await page.evaluate(() => window.setRadio('d'));
  await page.waitForFunction(() => document.querySelector('input[type=radio]:checked')?.value === 'd');
  await page.evaluate(() => window.setReadOnly(true));
  await page.waitForFunction(() => document.querySelector('[role=radiogroup]')
    .getAttribute('aria-readonly') === 'true');
  const checkedRadio = () => page.evaluate(() => document.querySelector('input[type=radio]:checked')?.value);
  await d.focus();
  trace.readOnlyBefore = await checkedRadio();
  trace.readOnlyStartFocus = await focused();
  await page.keyboard.press('ArrowDown');
  trace.readOnlyArrow = await focused();
  trace.readOnlyAfter = await checkedRadio();
  trace.changes = await changes();
  trace.accessibility = await page.locator('#app').ariaSnapshot();
  assert.deepEqual(trace.mixedInitial.slice(0, 2), [false, true]);
  assert.deepEqual(trace.mixedAfterEnter, trace.mixedInitial);
  assert.deepEqual(trace.mixedSpaceDown, trace.mixedInitial);
  assert.deepEqual(trace.mixedSpaceUp.slice(0, 2), [true, true]);
  assert.deepEqual(trace.mixedLabelClick, trace.mixedInitial);
  assert.deepEqual(trace.mixedClearedByHost.slice(0, 2), [false, false]);
  assert.match(trace.mixedAccessible, /checked=mixed/);
  assert(trace.switchSpace && trace.switchReleaseOutside && trace.readOnlySpace && trace.readOnlyLabelClick);
  assert.deepEqual(trace.checkboxTabAndArrow, ['a', 'a', 'c', 'c']);
  assert.equal(trace.forwardEntry, 'a');
  assert(trace.radioEnter && trace.radioSpace && trace.exit);
  assert.deepEqual(trace.arrows, direction === 'rtl' && orientation === 'horizontal'
    ? ['d', 'a', 'd', 'a', 'd'] : ['c', 'd', 'c', 'a', 'd']);
  assert.equal(trace.selectedEntry, 'd');
  assert.equal(trace.reverseEntry, 'd');
  assert.deepEqual([trace.readOnlyBefore, trace.readOnlyStartFocus, trace.readOnlyArrow, trace.readOnlyAfter],
    ['d', 'd', 'a', 'd']);
  assert.equal(trace.changes.length, 11);
  return trace;
}

async function geometry(cell) {
  return cell.evaluate(node => {
    const label = node.querySelector('label');
    const input = label.querySelector('input');
    const baseline = [...label.children].find(child => !child.contains(input));
    const mark = baseline.firstElementChild;
    const markBounds = mark.getBoundingClientRect();
    const baselineBounds = baseline.getBoundingClientRect();
    const style = getComputedStyle(mark);
    const thumb = node.dataset.kind === 'switch' ? mark.firstElementChild : null;
    const thumbBounds = thumb?.getBoundingClientRect();
    const centerX = Math.round(scrollX + baselineBounds.x + baselineBounds.width / 2);
    const centerY = Math.round(scrollY + markBounds.y + markBounds.height / 2);
    return {
      kind: node.dataset.kind, size: node.dataset.size, state: node.dataset.state,
      clip: {x: centerX - 24, y: centerY - 18, width: 48, height: 36},
      mark: {width: markBounds.width, height: markBounds.height, background: style.backgroundColor,
        borderColor: style.borderTopColor, borderWidth: style.borderTopWidth,
        radius: style.borderTopLeftRadius, outlineColor: style.outlineColor,
        outlineWidth: style.outlineWidth, outlineOffset: style.outlineOffset,
        duration: style.transitionDuration, easing: style.transitionTimingFunction},
      thumb: thumbBounds && {width: thumbBounds.width, height: thumbBounds.height,
        x: thumbBounds.x - markBounds.x}
    };
  });
}

async function motion(page, theme, direction, reducedMotion) {
  await page.emulateMedia({colorScheme: theme, reducedMotion});
  await page.goto(`${origin}/?motion&theme=${theme}&dir=${direction}`);
  const cell = page.locator('[data-kind=switch]');
  await cell.waitFor();
  return cell.evaluate(async node => {
    const thumb = node.querySelector('label > div:last-of-type > div > div');
    if (!thumb) throw new Error('Missing Switch handle');
    const track = thumb.parentElement;
    const read = () => {
      const bounds = thumb.getBoundingClientRect();
      const center = bounds.x + bounds.width / 2 - track.getBoundingClientRect().x;
      return {center, width: bounds.width};
    };
    const settle = () => {
      read();
      for (const element of [track, thumb]) {
        for (const animation of element.getAnimations()) animation.finish();
      }
    };
    const transition = async (checked, time) => {
      window.setMotion(checked);
      read();
      const transform = thumb.getAnimations().find(animation => animation.transitionProperty === 'transform');
      if (!transform) throw new Error('Expected a Switch transform transition');
      transform.pause();
      transform.currentTime = time;
      await transform.ready;
      return transform;
    };
    const cases = [];
    for (const initial of [false, true]) {
      for (const at of [50, 100]) {
        window.setMotion(initial);
        settle();
        const start = read();
        const forward = await transition(!initial, at);
        const interrupted = read();
        const reverse = await transition(initial, 0);
        const duration = reverse.effect.getTiming().duration;
        const handoff = read();
        reverse.currentTime = duration / 2;
        const midpoint = read();
        reverse.currentTime = duration;
        const end = read();
        if (forward.effect?.getTiming().duration !== 150 || duration <= 0 || duration >= 150
            || Math.abs(interrupted.center - handoff.center) >= 0.02
            || Math.abs(interrupted.width - handoff.width) >= 0.02
            || Math.abs(start.center - end.center) >= 0.02
            || Math.abs(start.width - end.width) >= 0.02) {
          throw new Error('Unexpected Switch transition at ' + at + ' ms');
        }
        cases.push({initial, at, duration, start, interrupted, handoff, midpoint, end});
      }
    }
    return cases;
  });
}

function cropFrom(image, {x, y, width, height}) {
  const crop = new PNG({width, height});
  PNG.bitblt(image, crop, x, y, width, height, 0, 0);
  return PNG.sync.write(crop);
}

function motionTable(observed) {
  const lines = ['direction\tinitial\tinterrupt-ms\treverse-ms\tstart-center\tstart-width\tinterrupt-center\tinterrupt-width\thandoff-center\thandoff-width\tmidpoint-center\tmidpoint-width\tend-center\tend-width'];
  for (const direction of ['ltr', 'rtl']) {
    const cases = observed[direction + '-no-preference'];
    assert.deepEqual(observed[direction + '-reduce'], cases,
      'The pinned Switch uses the same transition with the browser reduced-motion preference');
    for (const row of cases) {
      const points = [row.start, row.interrupted, row.handoff, row.midpoint, row.end];
      lines.push([direction, row.initial, row.at, row.duration.toFixed(3),
        ...points.flatMap(point => [point.center.toFixed(3), point.width.toFixed(3)])].join('\t'));
    }
  }
  return lines.join('\n') + '\n';
}

async function matrix(page, theme, direction) {
  await page.goto(`${origin}/?matrix&theme=${theme}&dir=${direction}`);
  const cells = page.locator('.cell');
  await cells.last().waitFor();
  await page.mouse.move(0, 0);
  const resting = PNG.sync.read(await page.screenshot({
    path: join(output, theme + '-' + direction + '.png'), fullPage: true
  }));
  const records = [];
  for (const cell of await cells.all()) {
    let record = await geometry(cell);
    const {kind, size, state} = record;
    const label = cell.locator('label');
    const active = /(?:focus|hover|pressed)$/.test(state);
    if (state === 'focus') {
      await page.keyboard.press('Tab');
      await cell.locator('input').focus();
    } else if (active) {
      await label.hover();
      if (state.endsWith('pressed')) await page.mouse.down();
    }
    if (active) {
      await page.waitForTimeout(175);
      record = await geometry(cell);
    }
    const image = active ? PNG.sync.read(await page.screenshot({fullPage: true})) : resting;
    const file = `${theme}-${direction}-${kind}-${size}-${state}.png`;
    await writeFile(join(output, 'crops', file), cropFrom(image, record.clip));
    if (state.endsWith('pressed')) {
      await page.mouse.move(0, 0);
      await page.mouse.up();
    } else if (active) {
      await cell.locator('input').blur();
      await page.mouse.move(0, 0);
    }
    records.push(record);
  }
  return records;
}

try {
  const browserArgs = ['--force-color-profile=srgb', '--disable-gpu'];
  browser = await chromium.launch({headless: true, args: browserArgs});
  if (process.argv.includes('--system-palette')) {
    await captureSelectionSystemPalette(browser, origin, output, lock);
  } else {
    await captureOrdinary(browserArgs);
  }
} finally {
  await browser?.close();
  server.close();
}

async function captureOrdinary(browserArgs) {
  const context = await browser.newContext({
    viewport: {width: 1600, height: 1040}, deviceScaleFactor: 1, locale: 'en-US',
    forcedColors: 'none', reducedMotion: 'no-preference'
  });
  const errors = [];
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const observed = {behavior: {}, matrix: {}, motion: {}};
  if (!process.argv.includes('--motion-only')) {
    for (const direction of ['ltr', 'rtl']) {
      for (const orientation of ['vertical', 'horizontal']) {
        observed.behavior[`${direction}-${orientation}`] = await behavior(page, direction, orientation);
      }
    }
  }
  if (!behaviorOnly && !process.argv.includes('--motion-only')) {
    for (const theme of ['light', 'dark']) {
      for (const direction of ['ltr', 'rtl']) {
        await page.emulateMedia({colorScheme: theme});
        const key = `${theme}-${direction}`;
        observed.matrix[key] = await matrix(page, theme, direction);
      }
    }
  }
  if (!behaviorOnly) {
    for (const direction of ['ltr', 'rtl']) {
      for (const preference of ['no-preference', 'reduce']) {
        observed.motion[`${direction}-${preference}`] = await motion(page, 'light', direction, preference);
      }
    }
    const observedMotion = motionTable(observed.motion);
    await writeFile(join(output, 'motion.tsv'), observedMotion);
    if (process.argv.includes('--verify')) {
      const expectedMotion = (await readFile(join(fixtureDir, 'selection-motion.tsv'), 'utf8')).replaceAll('\r\n', '\n');
      assert.equal(observedMotion, expectedMotion, 'Chromium Switch motion changed');
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(join(output, 'reference.json'), JSON.stringify(observed, null, 2) + '\n');
  await writeFile(join(output, 'environment.json'), JSON.stringify({lock,
    runtime: {node: process.versions.node, os: platform(), arch: arch(), release: release(),
      chromium: browser.version(), playwright: npmLock['node_modules/playwright'].version,
      browserArgs, dpr: 1, viewport: page.viewportSize(), font: 'Arial'}}, null, 2) + '\n');
}
