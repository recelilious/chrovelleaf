import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

assert(process.argv[2], 'Pass the private capture directory.');
const output = resolve(process.argv[2]);
const here = fileURLToPath(new URL('.', import.meta.url));
const read = async name => JSON.parse(await readFile(join(here, name), 'utf8'));
const {s2} = await read('../research/upstreams.json');
const {packages} = await read('package-lock.json');
assert.equal(packages[`node_modules/${s2.name}`].integrity, s2.integrity);
for (const [name, version, commit] of [[s2.name, s2.version, s2.commit],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc']]) {
  const installed = await read(`node_modules/${name}/package.json`);
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, commit);
}

const {outputFiles} = await build({absWorkingDir: here, entryPoints: ['pending-arc.jsx'], bundle: true,
  outdir: output, write: false, format: 'esm', target: 'chrome141', define: {'process.env.NODE_ENV': '"production"'}});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8">
<link rel="stylesheet" href="/pending-arc.css"><style>body{margin:0;font-family:Arial}
:root{--s2-font-family-sans:Arial}</style><div id="app"></div><script type="module" src="/pending-arc.js"></script>`;
const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  } else if (files.has(request.url)) {
    response.writeHead(200, {'Content-Type': request.url.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(files.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

function readFrame(time) {
  const rect = node => {
    const {x, y, width, height} = node.getBoundingClientRect();
    return {x, y, width, height};
  };
  const colors = document.createElement('span');
  colors.style.cssText = 'position:absolute;color:ButtonText;background:Canvas';
  document.body.append(colors);
  const system = {buttonText: getComputedStyle(colors).color, canvas: getComputedStyle(colors).backgroundColor};
  colors.remove();
  return {
    coarse: matchMedia('(pointer: coarse)').matches,
    forced: matchMedia('(forced-colors: active)').matches,
    focus: document.activeElement.id,
    counts: {...window.pendingArcCounts},
    system,
    controls: [...document.querySelectorAll('.sample button')].map(button => {
      const svg = button.querySelector('svg');
      const arc = svg?.querySelector('circle:last-child');
      const animations = (arc?.getAnimations() ?? []);
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = time;
      }
      const circles = svg && [...svg.querySelectorAll('circle')].map(circle => {
        const css = getComputedStyle(circle);
        const geometry = circle.getBBox();
        const center = new DOMPoint(geometry.x + geometry.width / 2, geometry.y + geometry.height / 2)
          .matrixTransform(circle.getScreenCTM());
        return {radius: css.r, strokeWidth: parseFloat(css.strokeWidth), stroke: css.stroke,
          transform: css.transform, dashOffset: parseFloat(css.strokeDashoffset), length: circle.getTotalLength(),
          cap: css.strokeLinecap, geometryRadius: geometry.width / 2, screenCenter: [center.x, center.y]};
      });
      return {id: button.id, box: rect(button), disabled: button.getAttribute('aria-disabled') === 'true',
        visible: !!svg && getComputedStyle(svg).visibility === 'visible',
        name: svg?.closest('[role=progressbar]')?.getAttribute('aria-label'),
        svg: svg && rect(svg), circles, durations: animations.map(animation => animation.effect.getTiming().duration)};
    })
  };
}

let browser;
try {
  await mkdir(output, {recursive: true});
  browser = await chromium.launch({args: ['--force-color-profile=srgb', '--disable-gpu']});
  for (const [density, hasTouch] of [['fine', false], ['coarse', true]]) {
    const page = await browser.newPage({viewport: {width: 720, height: 228}, deviceScaleFactor: 2, hasTouch, locale: 'en-US'});
    await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.emulateMedia({colorScheme: 'light', forcedColors: 'none'});
    await page.goto(origin);
    await page.locator('#regular-button-s').waitFor();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    const frames = {};
    const capture = async (label, time, visible) => {
      const frame = await page.evaluate(readFrame, time);
      assert.equal(frame.coarse, hasTouch);
      assert.equal(frame.controls.length, 27);
      assert(frame.controls.every(control => control.visible === visible), `${density}/${label} visibility`);
      if (visible) assert(frame.controls.every(control => control.disabled && control.name === 'pending'));
      assert.equal(frame.focus, label === 'cleared' ? 'regular-action-xs' : 'regular-button-s');
      assert.equal(frame.counts['regular-button-s'], 1);
      assert.equal(frame.counts['regular-action-xs'] ?? 0, label === 'cleared' ? 1 : 0);
      frames[label] = frame;
      await page.screenshot({path: join(output, `browser-${density}-${label}.png`)});
    };
    const pending = value => page.evaluate(value => window.pendingArcSet(value), value);
    await pending(true);
    await page.clock.runFor(400);
    await capture('early', 400, false);
    await pending(false);
    await page.clock.runFor(650);
    await capture('canceled', 0, false);
    await pending(true);
    await page.keyboard.press('Enter');
    await page.clock.runFor(999);
    await capture('hidden', 999, false);
    await page.clock.runFor(1);
    // Flush the React timeout update without advancing the CSS animations.
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#regular-button-s svg')).visibility === 'visible',
      undefined, {polling: 10, timeout: 3000});
    await capture('reveal', 1000, true);
    for (const time of [1150, 1300, 1500, 1750, 1999, 2000]) await capture(`phase-${time}`, time, true);
    await page.emulateMedia({colorScheme: 'dark'});
    await capture('dark', 1300, true);
    await capture('dark-still', 1000, true);
    await page.emulateMedia({forcedColors: 'active'});
    await capture('forced-dark', 1300, true);
    await capture('forced-dark-still', 1000, true);
    await page.emulateMedia({colorScheme: 'light'});
    await capture('forced-light', 1300, true);
    await capture('forced-light-still', 1000, true);
    await page.emulateMedia({forcedColors: 'none', reducedMotion: 'reduce'});
    await capture('motion-pref', 1500, true);
    await page.emulateMedia({reducedMotion: 'no-preference'});
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'regular-action-xs');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => window.pendingArcCounts['regular-action-xs'] ?? 0), 0);
    await pending(false);
    await page.clock.runFor(100);
    await page.keyboard.press('Enter');
    await capture('cleared', 0, false);
    await pending(true);
    await page.clock.runFor(1000);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#regular-button-s svg')).visibility === 'visible',
      undefined, {polling: 10, timeout: 3000});
    const restart = await page.evaluate(readFrame, 1000);
    assert(restart.controls.every(control => control.visible && control.durations.every(duration => duration === 1000)));
    assert.equal(restart.focus, 'regular-action-xs');
    frames.restart = restart;
    await page.screenshot({path: join(output, `browser-${density}-restart.png`)});
    await writeFile(join(output, `browser-${density}.json`), JSON.stringify({browser: browser.version(), frames}, null, 2));
    await page.close();
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
