import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {platform, release} from 'node:os';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const dependencies = resolve(process.argv[2] ?? reference);
const output = resolve(process.argv[3] ?? join(reference, 'artifacts/colors'));
const load = createRequire(join(dependencies, 'package.json'));
const {build} = load('esbuild');
const {chromium} = load('playwright');
const pins = JSON.parse(await readFile(join(reference, '../research/upstreams.json'), 'utf8'));
const lock = JSON.parse(await readFile(join(reference, 'package-lock.json'), 'utf8'));
const deps = [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately'];
for (const name of deps) {
  const installed = JSON.parse(await readFile(join(dependencies, 'node_modules', name, 'package.json'), 'utf8'));
  const pin = lock.packages['node_modules/' + name];
  assert.equal(installed.version, pin.version);
  if (name === pins.s2.name) {
    assert.equal(pin.integrity, pins.s2.integrity);
    assert.equal(installed.gitHead, pins.s2.commit);
  }
}

const {outputFiles} = await build({
  absWorkingDir: reference, entryPoints: ['colors-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', nodePaths: [join(dependencies, 'node_modules')],
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8"><link rel="stylesheet" href="/colors-fixture.css"><div id="app"></div><script type="module" src="/colors-fixture.js"></script></html>';
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  else if (files.has(path)) response.writeHead(200, {
    'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript',
  }).end(files.get(path));
  else response.writeHead(404).end();
});

await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const result = {upstream: pins.s2, os: platform(), release: release(), browser: browser.version(), profiles: {}};
  for (const profile of ['light', 'dark', 'rtl', 'disabled']) {
    const page = await browser.newPage({
      viewport: {width: 624, height: 470}, deviceScaleFactor: 1, locale: 'en-US',
      colorScheme: profile === 'dark' ? 'dark' : 'light', reducedMotion: 'reduce',
    });
    try {
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/?' + profile, {waitUntil: 'networkidle'});
      const area = page.locator('#area input');
      const alpha = page.locator('#slider input');
      const wheel = page.locator('#wheel input');
      const hex = page.locator('#hex input');
      const channel = page.locator('#channel input');
      const sliderTrack = await alpha.boundingBox();
      assert.equal(await area.count(), 2);
      await page.screenshot({path: join(output, profile + '.png')});
      const values = async source => (await source.evaluateAll(nodes => nodes.map(el => +el.value)));
      const events = async () => page.evaluate(() => window.events.splice(0));
      const rows = {values: {}, events: {}};
      const mark = async (id, source) => {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        rows.values[id] = await values(source);
        rows.events[id] = await events();
      };
      await page.mouse.move(72, 80);
      await page.mouse.down();
      if (profile !== 'disabled') {
        await page.screenshot({path: join(output, profile + '-drag.png'), animations: 'disabled'});
      }
      await page.mouse.move(245, 240);
      await page.mouse.up();
      await mark('area-outside', area);
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('PageUp');
      await mark('area-keys', area);
      await page.evaluate(() => window.updateArea('rgba(10, 20, 30, 0.6)'));
      await mark('area-host', area);
      await page.mouse.click(350, 212);
      await mark('wheel-bottom', wheel);
      await page.mouse.click(350, 128);
      await mark('wheel-center', wheel);
      await page.mouse.click(434, 128);
      await page.keyboard.press('ArrowLeft');
      await mark('wheel-wrap', wheel);
      await page.mouse.click(304, 199);
      await mark('wheel-prepare-home', wheel);
      await page.keyboard.press('Home');
      await mark('wheel-home', wheel);
      await page.mouse.click(304, 199);
      await mark('wheel-prepare-end', wheel);
      await page.keyboard.press('End');
      await mark('wheel-end', wheel);
      await page.keyboard.press('Home');
      await page.keyboard.press('End');
      await mark('wheel-at-zero', wheel);
      await page.mouse.click(304, 199);
      await mark('wheel-prepare-edge', wheel);
      await page.mouse.click(422, 128);
      await mark('wheel-inner-edge', wheel);
      await page.mouse.click(254, 128);
      await mark('wheel-outer-edge', wheel);
      await page.mouse.click(423, 128);
      await mark('wheel-inside-track', wheel);
      await page.evaluate(() => window.updateWheel('hsba(360, 55%, 90%, 0.7)'));
      await mark('wheel-host-maximum', wheel);
      await page.keyboard.press('End');
      await mark('wheel-end-at-maximum', wheel);
      await page.keyboard.press('Home');
      await mark('wheel-home-at-maximum', wheel);
      await page.mouse.click(72, sliderTrack.y + sliderTrack.height / 2);
      await mark('slider-quarter', alpha);
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('End');
      await mark('slider-keys', alpha);
      if (profile !== 'disabled') {
        await page.screenshot({path: join(output, profile + '-keyboard.png'), animations: 'disabled'});
        await hex.focus();
        await page.keyboard.press('ArrowUp');
        rows.values['hex-carry'] = await hex.inputValue();
        await hex.selectText();
        await page.keyboard.type('a3f');
        await page.keyboard.press('Enter');
        rows.values['hex-shorthand'] = await hex.inputValue();
        await hex.selectText();
        await page.keyboard.type('12');
        await page.keyboard.press('Tab');
        rows.values['hex-incomplete'] = await hex.inputValue();
        await channel.selectText();
        await page.keyboard.type('72');
        await page.keyboard.press('Enter');
        rows.values['channel-commit'] = await channel.inputValue();
        const picker = page.locator('#picker [role=option]');
        await picker.nth(0).click();
        await page.keyboard.press(profile === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
        await page.keyboard.press('Space');
        rows.values['picker-selected'] = await picker.evaluateAll(items => items.findIndex(item => item.getAttribute('aria-selected') === 'true'));
        rows.events.fields = await events();
      }
      assert.deepEqual(errors, []);
      result.profiles[profile] = rows;
    } finally {
      await page.close();
    }
  }
  assert.equal(result.profiles.light.values['hex-carry'], '#000100');
  assert.equal(result.profiles.light.values['hex-shorthand'], '#AA33FF');
  assert.equal(result.profiles.light.values['hex-incomplete'], '#AA33FF');
  assert.deepEqual(result.profiles.light.values['wheel-bottom'], [90]);
  assert.deepEqual(result.profiles.light.values['wheel-center'], [90]);
  assert.deepEqual(result.profiles.light.values['wheel-wrap'], [359]);
  const light = result.profiles.light;
  for (const action of ['home', 'end', 'edge']) {
    assert.deepEqual(light.values['wheel-prepare-' + action], [123]);
  }
  for (const action of ['home', 'end']) {
    assert.deepEqual(light.values['wheel-' + action], [0]);
    assert.deepEqual(light.events['wheel-' + action].map(({type, channels}) => [type, channels]),
      [['change', [0, 55, 90, 0.7]]]);
  }
  for (const edge of ['inner', 'outer']) {
    assert.deepEqual(light.values['wheel-' + edge + '-edge'], [123]);
    assert.deepEqual(light.events['wheel-' + edge + '-edge'], []);
  }
  assert.deepEqual(light.values['wheel-at-zero'], [0]);
  assert.deepEqual(light.events['wheel-at-zero'], []);
  assert.deepEqual(light.values['wheel-inside-track'], [0]);
  assert.deepEqual(light.values['wheel-host-maximum'], [360]);
  assert.deepEqual(light.events['wheel-host-maximum'], []);
  assert.deepEqual(light.values['wheel-end-at-maximum'], [360]);
  assert.deepEqual(light.events['wheel-end-at-maximum'], []);
  assert.deepEqual(light.values['wheel-home-at-maximum'], [0]);
  assert.deepEqual(light.events['wheel-home-at-maximum'].map(({type, channels}) => [type, channels]),
    [['change', [0, 55, 90, 0.7]]]);
  assert.deepEqual(result.profiles.disabled.values['wheel-bottom'], [30]);
  await writeFile(join(output, 'browser.json'), JSON.stringify(result, null, 2) + '\n');
  console.log('Captured pinned Spectrum color profiles in ' + output);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
