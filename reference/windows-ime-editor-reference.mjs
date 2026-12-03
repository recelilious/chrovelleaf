import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const [dependencies, readyFile] = process.argv.slice(2, 4).map(arg => resolve(arg));
const search = process.argv[4] === '--search';
assert(dependencies && readyFile, 'Expected the pinned dependency directory and private ready file path.');
const output = await realpath(dirname(readyFile));
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const pins = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url)));
const lock = JSON.parse(await readFile(join(dependencies, 'package-lock.json')));
const expected = JSON.parse(await readFile(new URL('package-lock.json', import.meta.url)));
for (const name of [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately', 'playwright']) {
  const key = 'node_modules/' + name;
  const pkg = JSON.parse(await readFile(join(dependencies, key, 'package.json')));
  assert.equal(pkg.version, expected.packages[key].version);
  assert.equal(lock.packages[key].integrity, expected.packages[key].integrity);
  if (name === pins.s2.name) {
    assert.equal(expected.packages[key].integrity, pins.s2.integrity);
    assert.equal(pkg.gitHead, pins.s2.commit);
  }
}

const {outputFiles} = await build({
  absWorkingDir: here, entryPoints: ['windows-ime-editor-reference-fixture.jsx'], outdir: output,
  nodePaths: [join(dependencies, 'node_modules')], bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const resources = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const css = `
html, body { margin: 0; overflow: hidden; background: #fafafa; }
.reference-title, .reference-notes, .reference-query { position: absolute; left: 32px; width: 318px; }
.reference-title, .reference-query { top: 36px; }
.reference-notes { top: 132px; }
.reference-query input[name=query] {
  padding: 0 !important; border: 0;
  font: 14px/18px "Courier New", monospace !important; caret-color: #111;
}
.reference-title input[name=title], .reference-notes textarea[name=notes] {
  box-sizing: border-box; display: block; flex: none !important;
  width: 290px !important; padding: 0 !important; border: 0;
  font: 14px/18px "Courier New", monospace !important; caret-color: #111;
}
.reference-title input[name=title] { height: 28px !important; }
.reference-notes textarea[name=notes] {
  height: 59px !important; min-height: 59px !important; max-height: 59px !important;
  overflow: hidden !important;
}
#reference-origin, #reference-scale { position: fixed; width: 8px; height: 8px; pointer-events: none; }
#reference-origin { left: 8px; top: 8px; background: rgb(37, 139, 151); }
#reference-scale { left: 800px; top: 300px; background: rgb(176, 43, 115); }
`;
const token = randomBytes(18).toString('hex');
const title = 'Chrovelleaf IME browser ' + token.slice(0, 8);
const tall = Array.from({length: 12}, (_, i) => 'Line ' + String(i).padStart(2, '0') + ' atlas row').join('\n');
const cases = {
  single: {name: 'title', seed: 'Atlas seed', offset: 5},
  newline: {name: 'notes', seed: 'first line\nsecond row\nthird line', offset: 17},
  wrapped: {name: 'notes', seed: 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima', offset: 47},
  scrolled: {name: 'notes', seed: tall, offset: tall.lastIndexOf(' atlas') + 6},
};
const fixtureCases = search ? {search: {name: 'query', seed: 'Atlas seed', offset: 5}} : cases;
let page;
let active;
let finish;
const closed = new Promise(resolve => { finish = resolve; });
const json = (response, data) => response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(data));

async function command(path, query, response) {
  if (path === '/close') {
    response.writeHead(204).end();
    finish();
    return;
  }
  if (path === '/prepare') {
    const id = query.get('case');
    assert(Object.hasOwn(fixtureCases, id), 'Unknown fixture case.');
    active = fixtureCases[id];
    const editor = page.locator('[name=' + active.name + ']');
    const offset = query.get('position') === 'origin' ? 0 : active.offset;
    await editor.evaluate((element, {seed, offset, scrolled}) => {
      element.focus();
      if (element.value !== seed) {
        const prototype = Object.getPrototypeOf(element);
        Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, seed);
        element.dispatchEvent(new Event('input', {bubbles: true}));
      }
      element.setSelectionRange(offset, offset);
      element.scrollTop = scrolled ? element.scrollHeight : 0;
      window.imeReference.reset();
    }, {seed: active.seed, offset, scrolled: id === 'scrolled' && offset !== 0});
    json(response, active);
    return;
  }
  if (path === '/snapshot' && active) {
    json(response, await page.evaluate(name => window.imeReference.snapshot(name), active.name));
    return;
  }
  if (path === '/viewport') {
    json(response, await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]));
    return;
  }
  response.writeHead(404).end();
}

const server = createServer(async (request, response) => {
  const {pathname, searchParams} = new URL(request.url, 'http://127.0.0.1');
  try {
    if (request.method === 'POST' && request.headers.authorization === 'Bearer ' + token) {
      await command(pathname, searchParams, response);
    } else if (request.method !== 'GET') {
      response.writeHead(404).end();
    } else if (pathname === '/') {
      const entry = '/windows-ime-editor-reference-fixture';
      response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(
        '<!doctype html><html lang="en-US"><meta charset="utf-8"><title>' + title + '</title>' +
        '<link rel="stylesheet" href="' + entry + '.css"><style>' + css + '</style>' +
        '<div id="app"' + (search ? ' data-search' : '') + '></div><script type="module" src="' + entry + '.js"></script>');
    } else if (resources.has(pathname)) {
      response.writeHead(200, {'Content-Type': pathname.endsWith('.css') ? 'text/css' : 'text/javascript'})
        .end(resources.get(pathname));
    } else {
      response.writeHead(404).end();
    }
  } catch (error) {
    response.writeHead(500, {'Content-Type': 'text/plain'}).end(error.message);
  }
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(output, 'chromium-ime-profile-'));
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    headless: false, viewport: null, locale: 'en-US', colorScheme: 'light', serviceWorkers: 'block', chromiumSandbox: true,
    args: ['--app=' + origin, '--window-size=1016,438', '--disable-background-networking', '--force-renderer-accessibility'],
  });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  page = context.pages().find(candidate => candidate.url().startsWith(origin)) ?? context.pages()[0];
  assert(page, 'Chromium did not create a visible page.');
  if (!page.url().startsWith(origin)) await page.goto(origin);
  await page.locator(search ? '[name=query]' : '[name=title]').waitFor();
  await page.bringToFront();
  const browser = context.browser();
  const cdp = await browser.newBrowserCDPSession();
  const {processInfo} = await cdp.send('SystemInfo.getProcessInfo');
  const processId = processInfo.find(info => info.type === 'browser')?.id;
  assert(processId, 'Chromium did not report its browser process.');
  await writeFile(readyFile + '.pending', JSON.stringify({origin, token, title, processId, browser: browser.version(), upstream: pins.s2.commit}));
  await rename(readyFile + '.pending', readyFile);
  await closed;
} finally {
  await context?.close();
  server.close();
  const checked = await realpath(profile);
  assert(dirname(checked) === output && basename(checked).startsWith('chromium-ime-profile-'));
  await rm(checked, {recursive: true});
}
