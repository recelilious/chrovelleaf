import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {captureTransition} from './disclosure-transition.mjs';
import {captureFocus} from './disclosure-focus.mjs';
import {captureInterruption, validateProfile} from './disclosure-interruption.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv[2] ?? join(root, 'artifacts/accordion-parts'));
const [control, profile, mode] = process.argv.slice(3);
const focus = mode === "--focus";
const initialReduced = mode === "--transition-reduced";
const transition = mode === "--transition" || initialReduced;
assert.ok(mode === undefined || (focus && profile === "disabled-accessory") || (transition && profile === "dark-rtl") || (transition && profile === "disabled-accessory"));

const profiled = control !== undefined || profile !== undefined;
if (profiled) validateProfile(control, profile);
const readJson = async name => JSON.parse(await readFile(join(root, name), 'utf8'));
const {s2} = await readJson('../research/upstreams.json');
const {packages} = await readJson('package-lock.json');
const aria = await readJson("node_modules/react-aria/package.json");
assert.equal(aria.version, packages["node_modules/react-aria"].version);
assert.equal(aria.gitHead, "740c6c5c4a717ca8c82fc4d15d199f6166cd42dc");
const locked = packages['node_modules/' + s2.name];
assert.deepEqual([locked.version, locked.resolved, locked.integrity], [s2.version, s2.tarball, s2.integrity]);
assert.equal((await readJson('node_modules/' + s2.name + '/package.json')).gitHead, s2.commit);

const {outputFiles} = await build({
  absWorkingDir: root, entryPoints: ['accordion-parts-fixture.jsx'], outdir: output,
  bundle: true, write: false, format: 'esm', define: {'process.env.NODE_ENV': '"production"'}
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = `<!doctype html><html lang="en-US"><meta charset="utf-8">
  <link rel="stylesheet" href="/accordion-parts-fixture.css">
  <style>
    :root { --s2-font-family-sans: Arial; font-family: Arial, sans-serif; }
    body { margin: 0; background: ${profile === 'dark-rtl' ? '#111111' : 'white'}; }
    ${profiled ? '#subject .header [aria-expanded] { font-family: Arial, sans-serif; }' : ''}
    #subject { position: absolute; left: 24px; top: 32px; width: 320px; }
    .sentinel { position: absolute; left: 24px; }
    #before { top: 5px; } #after { top: 195px; }
    #neighbor { position: absolute; width: 40px; height: 20px; }
    .marker { display: block; border: 0; padding: 0; font-size: 0; outline-offset: 1px; }
    #accessory { width: 40px; height: 20px; background: #a62080; }
    #body { width: 56px; background: #166e43; }
  </style><div id="app"></div><script type="module" src="/accordion-parts-fixture.js"></script></html>`;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') return response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  const content = files.get(path);
  if (!content) return response.writeHead(404).end();
  response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(content);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');

let browser;
async function capture() {
  await mkdir(output, {recursive: true});
  browser = await chromium.launch({args: ['--force-color-profile=srgb']});
  const page = await browser.newPage({
    viewport: {width: 400, height: 230}, deviceScaleFactor: 1, hasTouch: profile === 'coarse',
    colorScheme: profile === 'dark-rtl' ? 'dark' : 'light',
    reducedMotion: profile === 'reduced-motion' || initialReduced ? 'reduce' : 'no-preference'
  });
  const url = new URL('http://127.0.0.1:' + server.address().port);
  if (profiled) url.search = new URLSearchParams({control, profile});
  if (focus) url.searchParams.set("focus", "");
  if (transition) url.searchParams.set("transition", "");
  await page.goto(url.href);
  const title = page.getByRole('button', {name: 'Details'});
  const key = name => page.keyboard.press(name);
  const before = () => page.locator('#before').focus();
  async function tabFromBefore(stops) {
    await before();
    for (let i = 0; i < stops; i++) await key('Tab');
  }
  const settle = () => page.evaluate(() => Promise.all(document.getAnimations().map(animation =>
    animation.finished.catch(() => {}))));
  const steps = {};
  async function record(name) {
    steps[name] = await page.evaluate(() => {
      const element = selector => document.querySelector(selector);
      const trigger = element('.header [aria-expanded]');
      const panel = element('#panel');
      const bounds = node => {
        const rect = node.getBoundingClientRect();
        return [rect.x, rect.y, rect.width, rect.height];
      };
      const heightTransition = panel.getAnimations().find(animation => animation.transitionProperty === 'height');
      const active = document.activeElement;
      return {
        expanded: trigger.getAttribute('aria-expanded') === 'true',
        active: active === trigger ? 'title' : active.id || 'none',
        titleFocus: trigger.matches(':focus-visible'),
        counts: window.fixture.counts,
        scale: devicePixelRatio,
        header: bounds(element('.header')),
        title: bounds(trigger),
        accessory: bounds(element('#accessory')),
        panel: bounds(panel),
        body: bounds(element('#body')),
        duration: heightTransition?.effect.getTiming().duration ?? 0,
        bodyHidden: panel.getAttribute('aria-hidden') === 'true',
        hidden: panel.getAttribute('hidden') !== null
      };
    });
    await page.screenshot({path: join(output, `${name}.png`)});
  }
  async function freezeAt(time) {
    await page.evaluate(async time => {
      const panel = document.querySelector('#panel');
      // Force the updated CSS target to register, then seek only the height transition.
      panel.getBoundingClientRect();
      const animation = panel.getAnimations().find(animation => animation.transitionProperty === 'height');
      if (!animation) throw new Error('expected a panel height transition');
      animation.pause();
      await animation.ready;
      animation.currentTime = time;
    }, time);
  }
  async function unfreeze() {
    await page.evaluate(() => document.querySelector('#panel').getAnimations().forEach(animation => animation.play()));
  }

  await title.waitFor();
  if (transition) {
    const samples = await captureTransition(page, initialReduced);
    await writeFile(join(output, 'transition.json'), JSON.stringify({
      control, profile, initialReduced, chromium: browser.version(), s2: s2.version, commit: s2.commit,
      reactAria: aria.version, reactAriaCommit: aria.gitHead, samples
    }, null, 2) + '\n');
    return;
  }
  if (focus) {
    const cases = await captureFocus({page, freezeAt, unfreeze, settle, tabFromBefore});
    await writeFile(join(output, 'focus.json'), JSON.stringify({
      control, chromium: browser.version(), s2: s2.version, commit: s2.commit,
      reactAria: aria.version, reactAriaCommit: aria.gitHead, cases
    }, null, 2) + '\n');
    return;
  }
  if (profiled) {
    await captureInterruption({page, steps, record, freezeAt, unfreeze, settle, tabFromBefore, profile});
    await writeFile(join(output, 'profile.json'), JSON.stringify({
      control, profile, chromium: browser.version(), s2: s2.version, commit: s2.commit,
      ...await page.evaluate(() => ({
        coarse: matchMedia('(pointer: coarse)').matches,
        dark: matchMedia('(prefers-color-scheme: dark)').matches,
        rtl: getComputedStyle(document.querySelector('.header')).direction === 'rtl',
        reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
        accessoryDisabled: document.querySelector('#accessory').disabled,
        font: getComputedStyle(document.querySelector('.header button')).fontFamily,
        pointerEvents: window.fixturePointerEvents
      }))
    }, null, 2) + '\n');
    await writeFile(join(output, 'trace.json'), JSON.stringify(steps, null, 2) + '\n');
    return;
  }

  await before();
  await record('closed');
  await key('Tab');
  await record('title-focus');
  await key('Enter');
  await freezeAt(65);
  await record('opening');
  await unfreeze();
  await settle();
  await record('open');
  await key('Tab');
  await key('Space');
  await record('accessory-input');
  await key('Tab');
  await key('Space');
  await record('body-input');
  await page.evaluate(() => window.fixture.grow());
  await record('grow-start');
  await settle();
  await record('grown');
  await before();
  await key('Tab');
  await key('Space');
  await freezeAt(65);
  await record('closing');
  const {body: [bx, by]} = steps.closing;
  await page.mouse.click(bx + 5, by + 5);
  await page.mouse.move(380, 210);
  await record('closing-hit');
  await before();
  await key('Tab');
  await key('Space');
  await freezeAt(33);
  await record('reopening');
  await unfreeze();
  await settle();
  await record('reopened');
  await tabFromBefore(3);
  await page.evaluate(() => window.fixture.open(false));
  await freezeAt(55);
  await record('closing-focused');
  const {body: [cx, cy, , ch]} = steps['closing-focused'];
  await page.mouse.click(cx + 5, cy + ch - 2);
  await page.mouse.move(380, 210);
  await record('closing-outside');
  await tabFromBefore(3);
  await record('closing-tab');
  await unfreeze();
  await settle();
  await record('closed-focus');
  await tabFromBefore(3);
  await record('closed-tab');
  await page.evaluate(() => window.fixture.disable(true));
  await before();
  await key('Tab');
  await settle();
  await record('disabled-tab');
  const {title: [x, y], panel: [px, py]} = steps['disabled-tab'];
  await page.mouse.click(x + 80, y + 14);
  await page.mouse.click(px + 14, py + 13);
  await page.mouse.move(380, 210);
  await record('disabled-click');
  await page.locator('#accessory').click();
  await page.mouse.move(380, 210);
  await record('disabled-accessory');
  await page.evaluate(() => window.fixture.open(true));
  await settle();
  await page.locator('#body').click();
  await page.mouse.move(380, 210);
  await record('disabled-open-body');
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.evaluate(() => { window.fixture.disable(false); window.fixture.open(false); });
  await page.mouse.click(x + 80, y + 14);
  await page.mouse.move(380, 210);
  await record('reduced-pointer-open');
  await page.mouse.click(x + 80, y + 14);
  await page.mouse.move(380, 210);
  await record('reduced-pointer-closed');
  await page.evaluate(() => window.fixture.open(true));
  await tabFromBefore(3);
  assert.equal(await page.locator('#body').evaluate(node => node === document.activeElement), true);
  await page.evaluate(() => window.fixture.open(false));
  await tabFromBefore(3);
  await record('reduced-host-closed');
  await writeFile(join(output, 'trace.json'), JSON.stringify(steps, null, 2) + '\n');
}

try {
  await capture();
} finally {
  await browser?.close();
  server.close();
}
