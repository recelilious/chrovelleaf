import assert from 'node:assert/strict';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {basename, dirname, join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {listenLoopback} from './listen-loopback.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const readJson = path => JSON.parse(readFileSync(join(here, path), 'utf8'));
const {s2} = readJson('../research/upstreams.json');
const locked = readJson('package-lock.json').packages;
assert.equal(locked[`node_modules/${s2.name}`].integrity, s2.integrity);
for (const [name, version, revision] of [[s2.name, s2.version, s2.commit],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc']]) {
  const installed = readJson(`node_modules/${name}/package.json`);
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, revision);
}

const profile = process.argv[2];
const ozone = process.env.CHROVELLEAF_READER_OZONE;
const naming = process.env.CHROVELLEAF_READER_NAMING ?? 'contents';
assert(['contents', 'explicit', 'external'].includes(naming));
assert(ozone === undefined || ['wayland', 'x11'].includes(ozone));
const { CHROVELLEAF_READER_INTERVALS: intervals, CHROVELLEAF_READER_GAP_MS: gap } = process.env;
assert(profile && /^(?:[a-z-]+:\d+,)*[a-z-]+:\d+$/.test(intervals) && /^\d+$/.test(gap));
const {outputFiles} = await build({
  absWorkingDir: here, entryPoints: ['pending-reader.jsx'], bundle: true, outdir: profile,
  write: false, format: 'esm', target: 'chrome141', define: {'process.env.NODE_ENV': '"production"'}
});
if (ozone) console.error("Spectrum bundle built");
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US" data-intervals="${intervals}" data-gap="${gap}" data-rename="${Boolean(ozone)}" data-naming="${naming}">
<title>Pending Button Browser Fixture</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/pending-reader.css"><style>:root{--s2-font-family-sans:Arial}</style>
<div id="app" style="padding:24px"></div><script type="module" src="/pending-reader.js"></script>`;
const {promise: complete, resolve: finish} = Promise.withResolvers();
const server = createServer(async (request, response) => {
  if (request.method === 'POST' && request.url === '/event') {
    let body = '';
    for await (const bytes of request) {
      body += bytes;
      if (body.length > 512) { response.writeHead(413).end(); return; }
    }
    let event;
    try { event = JSON.parse(body); } catch {
      response.writeHead(400).end();
      return;
    }
    if (!event || !['pending-on', 'pending-off', 'done', ...(ozone ? ['rename'] : [])].includes(event.event) ||
        !Number.isInteger(event.ms) || typeof event.focused !== 'boolean' || typeof event.interval !== 'string') {
      response.writeHead(400).end();
      return;
    }
    response.end();
    process.stdout.write(JSON.stringify(event) + '\n');
    if (event.event === 'done') finish();
  } else if (request.url === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  } else if (files.has(request.url)) {
    const contentType = request.url.endsWith('.css') ? 'text/css' : 'text/javascript';
    response.writeHead(200, {'Content-Type': contentType}).end(files.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});
const origin = await listenLoopback(server);
let context;
let timeout;
try {
  context = await chromium.launchPersistentContext(profile, {
    headless: false, locale: 'en-US', serviceWorkers: 'block',
    args: ['--force-renderer-accessibility=complete', '--disable-gpu', ...(ozone ? ['--ozone-platform=' + ozone] : [])]
  });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = context.pages()[0] ?? await context.newPage();
  if (ozone) console.error("Chromium target prepared");
  await page.goto(origin);
  await page.locator('#subject').waitFor();
  const focusRequest = join(dirname(profile), 'browser-focus');
  const focusDeadline = Date.now() + 12000;
  while (!existsSync(focusRequest)) {
    assert(Date.now() < focusDeadline, 'The desktop runner did not request browser focus');
    await sleep(40);
  }
  await page.bringToFront();
  await page.locator('#subject').focus();
  writeFileSync(join(dirname(profile), 'browser-focus-ready'), '');
  await Promise.race([complete, new Promise((_, reject) => {
    timeout = setTimeout(() => reject(new Error('The foreground input sequence did not complete')), 35_000);
  })]);
} finally {
  clearTimeout(timeout);
  await context?.close();
  server.closeAllConnections();
  server.close();
}
