import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {arch, platform, release} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const fixtureDir = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv.find(arg => arg.startsWith('--output='))?.slice(9)
  ?? join(fixtureDir, 'artifacts', 'selection'));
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
.matrix { display: grid; grid-template-columns: repeat(13, 112px); gap: 8px; padding: 8px; }
.cell { min-height: 60px; display: flex; align-items: center; padding-inline: 8px; }
</style><div id="app"></div><script src="/selection-fixture.js"></script>`;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') response.writeHead(200, {'Content-Type': 'text/html'}).end(html);
  else if (files.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css')
    ? 'text/css' : 'text/javascript'}).end(files.get(path));
  else response.writeHead(404).end();
});
await mkdir(output, {recursive: true});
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
  await page.evaluate(() => window.setReadOnly(true));
  await page.waitForFunction(() => document.querySelector('[role=radiogroup]')
    .getAttribute('aria-readonly') === 'true');
  await d.focus();
  await page.keyboard.press('ArrowDown');
  trace.readOnlyArrow = await focused();
  trace.changes = await changes();
  return trace;
}

async function matrix(page, theme, direction) {
  await page.goto(`${origin}/?matrix&theme=${theme}&dir=${direction}`);
  const cells = page.locator('.cell');
  await cells.last().waitFor();
  return cells.evaluateAll(items => items.map(cell => {
    const label = cell.querySelector('label');
    const input = label.querySelector('input');
    const baseline = [...label.children].find(child => !child.contains(input));
    const elements = [label, baseline, ...baseline.querySelectorAll('div, svg')];
    return {kind: cell.dataset.kind, size: cell.dataset.size, state: cell.dataset.state,
      candidates: elements.map(node => {
        const style = getComputedStyle(node);
        const {width, height} = node.getBoundingClientRect();
        return {tag: node.tagName, width, height, background: style.backgroundColor,
          borderColor: style.borderTopColor, borderWidth: style.borderTopWidth,
          radius: style.borderTopLeftRadius, fontSize: style.fontSize, gap: style.columnGap,
          duration: style.transitionDuration, easing: style.transitionTimingFunction};
      })};
  }));
}

try {
  const browserArgs = ['--force-color-profile=srgb', '--disable-gpu'];
  browser = await chromium.launch({headless: true, args: browserArgs});
  const context = await browser.newContext({
    viewport: {width: 1600, height: 1040}, deviceScaleFactor: 1, locale: 'en-US',
    forcedColors: 'none', reducedMotion: 'no-preference'
  });
  const errors = [];
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const observed = {behavior: {}, matrix: {}};
  for (const direction of ['ltr', 'rtl']) {
    for (const orientation of ['vertical', 'horizontal']) {
      observed.behavior[`${direction}-${orientation}`] = await behavior(page, direction, orientation);
    }
  }
  for (const theme of ['light', 'dark']) {
    for (const direction of ['ltr', 'rtl']) {
      await page.emulateMedia({colorScheme: theme});
      const key = `${theme}-${direction}`;
      observed.matrix[key] = await matrix(page, theme, direction);
      await page.screenshot({path: join(output, key + '.png'), fullPage: true});
    }
  }
  assert.deepEqual(errors, []);
  await writeFile(join(output, 'reference.json'), JSON.stringify(observed, null, 2) + '\n');
  await writeFile(join(output, 'environment.json'), JSON.stringify({lock,
    runtime: {node: process.versions.node, os: platform(), arch: arch(), release: release(),
      chromium: browser.version(), playwright: npmLock['node_modules/playwright'].version,
      browserArgs, dpr: 1, viewport: page.viewportSize(), font: 'Arial'}}, null, 2) + '\n');
} finally {
  await browser?.close();
  server.close();
}
