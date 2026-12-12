import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const [, , dependencyDirectory, output] = process.argv;
assert(dependencyDirectory && output, 'Usage: node reference/swatch-names.mjs <locked dependencies> <output>');
const dependencies = resolve(dependencyDirectory);
const require = createRequire(join(dependencies, 'package.json'));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const lock = await json(join(here, 'package-lock.json'));
const pins = await json(join(here, '../research/upstreams.json'));
const plan = await json(join(here, 'swatch-names-cases.json'));
const versions = {};
for (const name of [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately', '@internationalized/string']) {
  const installed = await json(join(dependencies, 'node_modules', name, 'package.json'));
  assert.equal(installed.version, lock.packages['node_modules/' + name].version);
  if (name === pins.s2.name) assert.equal(installed.gitHead, pins.s2.commit);
  versions[name] = installed.version;
}
const dictionaryPath = join(dependencies, 'node_modules/react-stately/dist/private/color/intlStrings.mjs');
const dictionary = (await import(pathToFileURL(dictionaryPath))).default;
assert.deepEqual(plan.locales.slice(0, Object.keys(dictionary).length), Object.keys(dictionary));
const build = await require('esbuild').build({
  absWorkingDir: here, entryPoints: ['swatch-names-fixture.jsx'], bundle: true, write: false,
  outdir: resolve(output), nodePaths: [join(dependencies, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'},
});
const script = build.outputFiles.find(file => file.path.endsWith('.js'));
const css = build.outputFiles.find(file => file.path.endsWith('.css'));
const html = '<!doctype html><meta charset="utf-8"><div id="app"></div><link rel="stylesheet" href="/app.css"><script src="/app.js"></script>';
const browser = await require('playwright').chromium.launch({headless: true});
try {
  assert.equal(browser.version(), '141.0.7390.37');
  const page = await browser.newPage({locale: 'en-US', viewport: {width: 920, height: 4096}, deviceScaleFactor: 1});
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'swatches.test') return route.abort();
    if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
    if (url.pathname === '/app.js') return route.fulfill({contentType: 'text/javascript', body: Buffer.from(script.contents)});
    if (url.pathname === '/app.css') return route.fulfill({contentType: 'text/css', body: css?.text ?? ''});
    return route.abort();
  });
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  await page.goto('http://swatches.test');
  await page.waitForFunction(() => window.showSwatches);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('Accessibility.enable');
  const {root: {nodeId}} = await cdp.send('DOM.getDocument');
  const names = {};
  const states = [...plan.locales.map(locale => ({id: locale, locale})),
    {id: 'live-locale', locale: 'ar-AE'},
    {id: 'live-label', locale: 'ar-AE', renamed: true}];
  for (const {id, locale, renamed} of states) {
    await page.evaluate(input => window.showSwatches(input), {locale, renamed, cases: plan.cases});
    await page.getByRole('option').last().waitFor();
    const {nodes} = await cdp.send('Accessibility.getFullAXTree');
    const byDom = new Map(nodes.filter(node => !node.ignored).map(node => [node.backendDOMNodeId, node]));
    const get = async selector => {
      const match = await cdp.send('DOM.querySelector', {nodeId, selector});
      assert(match.nodeId, selector);
      const {node} = await cdp.send('DOM.describeNode', {nodeId: match.nodeId});
      const ax = byDom.get(node.backendNodeId);
      assert(ax, selector);
      return {name: ax.name?.value ?? '', role: ax.role?.value};
    };
    names[id] = Object.fromEntries(await Promise.all(plan.cases.map(async spec => {
      const row = `[data-case="${spec.id}"]`;
      const [swatch, option, list] = await Promise.all([
        get(row + ' > [role=img]:not([data-fixture])'),
        get(row + ' [role=option]'), get(row + ' [role=listbox]'),
      ]);
      const combined = spec.description ? await get(row + ' [data-fixture=combined]') : undefined;
      return [spec.id, {swatch, option, list, ...(combined && {combined})}];
    })));
  }
  assert.deepEqual(failures, []);
  await mkdir(output, {recursive: true});
  await writeFile(join(output, 'browser.json'), JSON.stringify({
    browser: browser.version(), upstream: pins.s2, versions, names,
  }, null, 2) + '\n');
  console.log(`Captured ${states.length} Chromium accessibility states`);
} finally {
  await browser.close();
}
