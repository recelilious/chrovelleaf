import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const [dependencyPath, outputPath] = process.argv.slice(2);
assert(dependencyPath && outputPath, 'Provide the pinned reference directory and an output directory');
const dependencies = resolve(dependencyPath);
const output = resolve(outputPath);
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const {s2} = JSON.parse(await readFile(join(reference, '../research/upstreams.json'), 'utf8'));
const lock = load('./package-lock.json');
const installed = load(`./node_modules/${s2.name}/package.json`);
assert.equal(installed.gitHead, s2.commit);
assert.equal(installed.version, s2.version);
assert.equal(lock.packages[`node_modules/${s2.name}`].integrity, s2.integrity);
const {outputFiles} = await build({
  absWorkingDir: reference, entryPoints: ['navigation-printable-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', nodePaths: [join(dependencies, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141',
});
const assets = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8"><link rel="stylesheet" href="/navigation-printable-fixture.css"><div id="app"></div><script type="module" src="/navigation-printable-fixture.js"></script>';
const server = createServer((request, response) => {
  const {pathname} = new URL(request.url, 'http://localhost');
  if (pathname === '/') response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  else if (assets.has(pathname)) response.writeHead(200, {
    'Content-Type': pathname.endsWith('.js') ? 'text/javascript' : 'text/css',
  }).end(assets.get(pathname));
  else response.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({headless: true});
  const context = await browser.newContext({reducedMotion: 'reduce', locale: 'en-US'});
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const cases = {};
  const pairs = [['side-link', 'Tab'], ['side-link', 'pointer'], ['side-row', 'Tab'],
    ['side-child', 'child'], ['tag', 'Tab'], ['tag', 'pointer'], ['tag-link', 'Tab'],
    ['tag-removable', 'Tab'], ['tag-removable', 'child']];
  const locales = ['en-US', 'sv-SE', 'de-DE'];
  for (const [kind, entry, locale] of [...pairs,
    ...locales.flatMap(locale => ['side-row', 'side-link', 'tag'].map(kind => [kind, 'Tab', locale]))]) {
    const page = await context.newPage();
    const scenarios = locale ? [[`locale-${locale}`, ['a', 'Enter']]] : [
      ['printable', ['q', 'e', 'Enter']],
      ['arrow', [kind.startsWith('side') ? 'ArrowDown' : 'ArrowRight', 'Enter']],
      ['disabled', [kind.startsWith('side') ? 'ArrowDown' : 'ArrowRight', 'Enter']],
      ['disabled-printable', ['e', 'Enter']],
    ];
    for (const [name, steps] of scenarios) {
      await page.goto(`${origin}/?kind=${kind}${name.startsWith('disabled') ? '&disabled' : ''}${locale ? '&locale=' + locale : ''}`);
      const row = page.locator('[role=row][data-key=a]');
      await row.waitFor();
      const snapshot = () => page.evaluate(() => {
        const element = document.activeElement;
        const focusedRow = element.closest('[role=row]');
        const visible = [...document.querySelectorAll('[role=row][data-key]')].filter(row => row.getClientRects().length);
        return {focus: focusedRow?.dataset.key ?? null, node: element === focusedRow ? 'row' : element.tagName,
          visible: visible.map(row => row.dataset.key),
          current: document.querySelector('[aria-current=page]')?.closest('[role=row]')?.dataset.key ?? null,
          selected: [...document.querySelectorAll('[role=row][aria-selected=true]')].map(row => row.dataset.key),
          events: window.printableProbe.events, hostKeys: window.printableProbe.keys};
      });
      if (entry === 'pointer') {
        await page.getByText('Alpha', {exact: true}).click();
      } else if (entry === 'child') {
        await row.getByRole('button', {name: kind === 'side-child' ? 'Edit Alpha' : /remove/i}).focus();
      } else {
        await page.keyboard.press('Tab');
        await page.waitForFunction(() => document.activeElement.closest('[role=row]')?.dataset.key === 'a');
      }
      const before = await snapshot();
      assert.equal(before.focus, 'a', `${kind}/${entry} entry`);
      await page.evaluate(() => { window.printableProbe.events.length = window.printableProbe.keys.length = 0; });
      const after = [];
      for (const key of steps) {
        await page.keyboard.press(key);
        await page.evaluate(async () => { for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame); });
        after.push({key, ...await snapshot()});
      }
      cases[`${kind}/${entry}/${name}`] = {before, after};
    }
    await page.close();
  }
  await mkdir(output, {recursive: true});
  await writeFile(join(output, 'browser.json'), JSON.stringify({s2, chromium: browser.version(), cases}, null, 2) + '\n');
  console.log(`Captured ${Object.keys(cases).length} printable-key and arrow scenarios.`);
} finally {
  await browser?.close();
  server.close();
}
