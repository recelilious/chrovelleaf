// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, rename, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {listenLoopback} from './listen-loopback.mjs';

const [protocol, directory, rowFocus, entry] = process.argv.slice(2);
assert(['wayland', 'x11'].includes(protocol) && directory);
assert(!rowFocus || ['none', 'single', 'multiple'].includes(rowFocus));
assert(!entry || (rowFocus && entry === '--tab-entry'));
const title = rowFocus ? 'ListView Row Focus' : 'ListView Table Queries';
const source = fileURLToPath(new URL('./', import.meta.url));
const dependencies = resolve(process.env.LISTVIEW_REFERENCE_DIR ?? source);
const requireReference = createRequire(join(dependencies, 'package.json'));
const {build} = requireReference('esbuild');
const {chromium} = requireReference('playwright');
const {s2} = JSON.parse(await readFile(join(source, '../research/upstreams.json'), 'utf8'));
const installed = requireReference(s2.name + '/package.json');
assert.equal(installed.version, s2.version);
assert.equal(installed.gitHead, s2.commit);
assert.equal(requireReference('playwright/package.json').version, '1.56.1');

const {outputFiles} = await build({
  stdin: {contents: await readFile(join(source, 'collections.jsx'), 'utf8'), resolveDir: dependencies,
    sourcefile: 'listview-reference.jsx', loader: 'jsx'},
  outdir: directory, entryNames: 'listview-reference', bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'}, target: 'chrome141'
});
const files = new Map(outputFiles.map(file => [basename(file.path), file.contents]));
const server = createServer((request, response) => {
  const name = new URL(request.url, 'http://localhost').pathname.slice(1);
  if (!name) {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
      '<!doctype html><html lang="en-US"><meta charset="utf-8"><title>' + title + '</title>' +
      '<link rel="stylesheet" href="/listview-reference.css"><div id="app"></div>' +
      '<script type="module" src="/listview-reference.js"></script>');
  } else if (files.has(name)) {
    response.writeHead(200, {'Content-Type': name.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(files.get(name));
  } else response.writeHead(404).end();
});
let host;
try {
  const origin = await listenLoopback(server);
  host = await chromium.launchServer({
    channel: 'chromium', headless: false,
    args: ['--disable-gpu', '--disable-renderer-backgrounding', '--force-renderer-accessibility=complete',
      '--ozone-platform=' + protocol]
  });
  const browser = await chromium.connect(host.wsEndpoint());
  assert.equal(browser.version(), '141.0.7390.37');
  const page = await browser.newPage({viewport: {width: 640, height: 400}, locale: 'en-US', deviceScaleFactor: 1});
  page.on('pageerror', error => console.error(error.message));
  await page.goto(origin + '/?grid-semantics&' + (rowFocus ? 'row-focus=' + rowFocus : 'table-queries')
    + (entry ? '&tab-entry' : ''));
  await page.getByRole('grid', {name: 'Items'}).waitFor();
  await page.bringToFront();
  await page.getByRole('button', {name: 'Copy'}).focus();
  const ready = {pid: host.process().pid, browser: browser.version(), spectrum: installed.version};
  const receipt = join(directory, 'receipt.json');
  async function reply(data) {
    const staging = receipt + '.new';
    await writeFile(staging, JSON.stringify(data));
    await rename(staging, receipt);
  }
  await reply({serial: 'ready', ...ready});
  let previous = '';
  for (;;) {
    const command = await readFile(join(directory, 'command'), 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    if (command && command !== previous) {
      previous = command;
      const [serial, operation] = command.trim().split('\t');
      if (operation === 'quit') break;
      const model = await page.evaluate(async operation => {
        const grid = document.querySelector('[role=grid]');
        switch (operation) {
          case 'copy': document.getElementById('copy').focus(); break;
          case 'sample': break;
          case 'select': window.setFixtureSelection(['0', '2']); break;
          case 'clear': window.setFixtureSelection([]); break;
          case 'reorder': window.reorderGridItems(); break;
          case 'remove': window.removeFirstGridItem(); break;
          case 'empty': window.emptyGridItems(); break;
          case 'end': grid.scrollTop = grid.scrollHeight; break;
          case 'home': grid.scrollTop = 0; break;
          default: throw new Error('Unknown operation ' + operation);
        }
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return {focus: document.activeElement.textContent, scroll: grid.scrollTop,
          ...(location.search.includes('tab-entry') ? {userChanges: window.gridUserChanges,
            ownerKey: document.activeElement.closest('[role=row]')?.dataset.key ?? ''} : {}),
          ...(location.search.includes('row-focus=') ? {documentFocused: document.hasFocus(),
            focusedKey: document.activeElement.dataset.key ?? '',
            selected: [...grid.querySelectorAll('[aria-selected=true]')].map(row => row.dataset.key)} : {}),
          rows: [...grid.querySelectorAll('[role=row]')].map(row => row.dataset.key)};
      }, operation);
      await reply({serial, ...model});
    }
    await setTimeout(25);
  }
} finally {
  await host?.close();
  server.close();
}
