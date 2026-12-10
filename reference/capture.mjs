import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {arch, platform, release} from 'node:os';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {captureButton} from './button.mjs';
import {captureDividerCaps} from './divider-caps.mjs';
import {placementProfiles} from './divider-placement.mjs';
import {captureDividers} from './dividers.mjs';
import {capturePressScenarios} from './press.mjs';
import {browserOptions, themes, viewport} from './profiles.mjs';

const fixtureDir = fileURLToPath(new URL('.', import.meta.url));
const output = join(fixtureDir, 'artifacts');
const readJson = async relativePath => JSON.parse(await readFile(join(fixtureDir, relativePath), 'utf8'));
const writeJson = (name, data) =>
  writeFile(join(output, name + '.json'), JSON.stringify(data, null, 2) + '\n');

const upstreams = await readJson('../research/upstreams.json');
const dependencies = await readJson('package-lock.json');
const {s2} = upstreams;
const lockedPackage = dependencies.packages['node_modules/' + s2.name];
assert.equal(lockedPackage.version, s2.version);
assert.equal(lockedPackage.resolved, s2.tarball);
assert.equal(lockedPackage.integrity, s2.integrity);
const installedPackage = await readJson('node_modules/' + s2.name + '/package.json');
assert.equal(installedPackage.version, s2.version);
assert.equal(installedPackage.gitHead, s2.commit);
for (const [name, version] of [['react-aria', '3.53.1'], ['react-aria-components', '1.22.1']]) {
  assert.equal(dependencies.packages['node_modules/' + name].version, version);
  const installed = await readJson('node_modules/' + name + '/package.json');
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc');
}

const {outputFiles} = await build({
  absWorkingDir: fixtureDir,
  entryPoints: ['fixture.jsx'],
  outdir: output,
  bundle: true,
  write: false,
  format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
  target: 'chrome141'
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html>
<html lang="en-US">
<head>
  <meta charset="utf-8">
  <title>Spectrum 2 reference fixture</title>
  <link rel="icon" href="data:,">
  <link rel="stylesheet" href="/fixture.css">
</head>
<body>
  <div id="app"></div>
  <script type="module" src="/fixture.js"></script>
</body>
</html>`;
const server = createServer((request, response) => {
  if (request.url === '/' || request.url === '/button') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  } else if (files.has(request.url)) {
    const type = request.url.endsWith('.css') ? 'text/css' : 'text/javascript';
    response.writeHead(200, {'Content-Type': type}).end(files.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});
await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const browserArgs = ['--force-color-profile=srgb', '--disable-gpu'];
let browser;

try {
  browser = await chromium.launch({headless: true, args: browserArgs});
  const data = {};
  const manifest = {
    schemaVersion: 1,
    upstream: s2,
    runtime: {node: process.versions.node, os: platform(), arch: arch(), release: release(),
      browser: 'Playwright Chromium headless shell', browserVersion: browser.version(),
      playwright: dependencies.packages['node_modules/playwright'].version,
      colorProfile: 'sRGB', browserArgs},
    viewportCssPx: viewport,
    dpr: browserOptions.deviceScaleFactor,
    input: ['mouse', 'keyboard'],
    contexts: {},
    artifacts: {
      divider: ['divider-light.png', 'divider-dark.png', 'divider-light.json', 'divider-dark.json'],
      button: ['button.json', 'button-idle.png', 'button-mouse-down.png', 'button-interrupt-down-at-50ms.png',
        'button-interrupt-up.png', 'button-tab-focus.png'],
      baseline: 'observed.json'
    }
  };
  const errors = [];
  for (const theme of themes) {
    const context = await browser.newContext({...browserOptions, colorScheme: theme});
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push('Fixture attempted to reach an external origin');
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    const dividers = await captureDividers(page, origin, output, theme, browserOptions.deviceScaleFactor);
    const environment = await page.evaluate(() => ({
      locale: navigator.language,
      viewport: {width: innerWidth, height: innerHeight},
      dpr: devicePixelRatio,
      colorScheme: getComputedStyle(document.documentElement).colorScheme,
      pointer: matchMedia('(pointer: fine)').matches ? 'fine' : 'other',
      hover: matchMedia('(hover: hover)').matches,
      touchPoints: navigator.maxTouchPoints,
      forcedColors: matchMedia('(forced-colors: active)').matches,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      s2Scale: getComputedStyle(document.documentElement).getPropertyValue('--s2-scale').trim(),
      s2FontSizeBase: getComputedStyle(document.documentElement).getPropertyValue('--s2-font-size-base').trim()
    }));
    const {touchPoints, ...inputProfile} = environment;
    assert(Number.isInteger(touchPoints) && touchPoints >= 0);
    assert.deepEqual(inputProfile, {
      locale: browserOptions.locale, viewport, dpr: browserOptions.deviceScaleFactor,
      colorScheme: 'light dark', pointer: 'fine', hover: true, forcedColors: false,
      reducedMotion: false, s2Scale: '1', s2FontSizeBase: '14'
    });
    assert.equal(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches), theme === 'dark');
    manifest.contexts[theme] = {...environment, preferredColorScheme: theme};
    await writeJson('divider-' + theme, dividers);
    data[theme] = {geometry: dividers.geometry, colors: dividers.colors};

    if (theme === 'light') {
      const button = await captureButton(page, origin, output);
      assert.deepEqual(button.fonts.map(font => [font.familyName, font.postScriptName, font.isCustomFont]),
        [['Arial', 'Arial-BoldMT', false]], 'Install Arial Bold locally to reproduce this fixture');
      manifest.font = {familyOverride: 'Arial', buttonLabel: 'Reference button', rendered: button.fonts};
      data.button = button.baseline;
      await writeJson('button', {trace: button.trace, animation: button.animation});
      if (process.argv.includes('--press-trace')) {
        manifest.artifacts.press = 'press.json';
        await writeJson('press', await capturePressScenarios(page, origin));
      }
    }
    await context.close();
  }

  assert.deepEqual(errors, []);
  await writeJson('manifest', manifest);
  await writeJson('observed', data);
  if (process.argv.includes('--verify')) {
    assert.deepEqual(data, await readJson('expected.json'));
    console.log('Verified Divider pixels and geometry and Button behavior against expected.json.');
  }
  for (const [option, profiles] of [['--divider-caps', undefined], ['--divider-placement', placementProfiles]]) {
    const index = process.argv.indexOf(option);
    if (index < 0) continue;
    const destination = process.argv[index + 1];
    assert(destination && !destination.startsWith('--'), 'Pass an output directory after ' + option);
    await captureDividerCaps(browser, origin, destination, s2, profiles);
  }
  console.log('Reference captures written to reference/artifacts/.');
} finally {
  await browser?.close();
  server.close();
}
