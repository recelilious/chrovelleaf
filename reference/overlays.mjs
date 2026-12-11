import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import pngjs from 'pngjs';
import {measureAnchors} from './anchor-reversal.mjs';
import {measureExitActions, measureExitLifecycle, measureGeneralExitHitTesting} from './overlay-exit-lifecycle.mjs';
import {measureModalProvider} from './modal-provider.mjs';
import {measureDelayKeys, measureModalDelay, measureMotionPreference} from './overlay-motion-preference.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
const output = process.argv[2] ?? join(dir, 'artifacts', 'overlays');
const read = async path => JSON.parse(await readFile(join(dir, path), 'utf8'));
const {s2} = await read('../research/upstreams.json');
const {packages} = await read('package-lock.json');
for (const [name, version, commit] of [
  [s2.name, s2.version, s2.commit],
  ['react-aria-components', '1.22.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria', '3.53.1', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-stately', '3.51.0', '1abc52dd5ad238143f168912963ff3ad932547a4']
]) {
  const path = 'node_modules/' + name;
  assert.equal(packages[path].version, version);
  const installed = await read(path + '/package.json');
  assert.equal(installed.version, version);
  assert.equal(installed.gitHead, commit);
}
assert.equal(packages['node_modules/' + s2.name].integrity, s2.integrity);
const assets = await build({
  absWorkingDir: dir, entryPoints: ['overlays-fixture.jsx'], bundle: true,
  outdir: output, write: false, format: 'esm', define: {'process.env.NODE_ENV': '"production"'}
});
const files = new Map(assets.outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const html = '<!doctype html><html lang="en-US"><meta charset="utf-8"><style>body{margin:0}</style><link rel="stylesheet" href="/overlays-fixture.css"><div id="app"></div><script type="module" src="/overlays-fixture.js"></script>';
const server = createServer((request, response) => {
  if (files.has(request.url)) {
    const type = request.url.endsWith('.css') ? 'text/css' : 'text/javascript';
    response.writeHead(200, {'Content-Type': type}).end(files.get(request.url));
  } else if (request.url.split('?')[0] === '/') {
    response.writeHead(200, {'Content-Type': 'text/html'}).end(html);
  } else {
    response.writeHead(404).end();
  }
});
await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
const viewport = {width: 640, height: 440};
const arrowsOnly = process.argv.includes('--arrows-only');
const arrowShadows = process.argv.includes('--arrow-shadows');
const handoverOnly = process.argv.includes('--tooltip-handover-only');
const exitPaintOnly = process.argv.includes('--exit-paint-only');
const exitLifecycleOnly = process.argv.includes('--exit-lifecycle-only');
const exitUiaOnly = process.argv.includes('--exit-lifecycle-uia-only');
const exitLatencyOnly = process.argv.includes('--exit-latency-only');
const generalExitOnly = process.argv.includes('--general-exit-hit-testing-only');
const modalProviderUia = process.argv.includes('--modal-provider-uia');
const modalProviderOnly = modalProviderUia || process.argv.includes('--modal-provider-only');
const motionPreferenceOnly = process.argv.includes('--motion-preference-only');
const modalDelayOnly = process.argv.includes('--modal-delay-only');
const anchorOnly = process.argv.includes('--anchor-reversal-only');
const exitOnly = anchorOnly || exitPaintOnly || exitLifecycleOnly || exitUiaOnly || exitLatencyOnly || generalExitOnly || modalProviderOnly || arrowShadows || motionPreferenceOnly || modalDelayOnly;
let browser;
const getSurface = page => page.locator('#surface, [role="dialog"], [role="alertdialog"], [role="tooltip"]').last();

async function inspect(page) {
  return page.evaluate(() => {
    const surface = [...document.querySelectorAll('#surface, [role="dialog"], [role="alertdialog"], [role="tooltip"]')].at(-1);
    const visual = surface?.closest('[data-placement]')
      ?? (surface?.parentElement?.hasAttribute('data-rac') ? surface.parentElement : surface);
    const anchor = document.querySelector('#origin, #anchor button');
    const geometry = element => {
      if (!element) return null;
      const {x, y, width, height} = element.getBoundingClientRect();
      return [x, y, width, height];
    };
    const computed = visual && getComputedStyle(visual);
    const arrow = visual?.querySelector('svg:has(> path[transform])');
    const arrowPath = arrow?.firstElementChild;
    const arrowTransform = arrowPath?.getScreenCTM();
    const active = document.activeElement;
    return {
      surface: geometry(visual), anchor: geometry(anchor), placement: visual?.getAttribute('data-placement'),
      arrow: arrow && {
        viewport: geometry(arrow),
        transform: [arrowTransform.a, arrowTransform.b, arrowTransform.c, arrowTransform.d, arrowTransform.e, arrowTransform.f],
        strokeWidth: getComputedStyle(arrowPath).strokeWidth
      },
      role: surface?.getAttribute('role'), label: surface?.getAttribute('aria-label'),
      labelled: surface?.hasAttribute('aria-labelledby'), described: anchor?.hasAttribute('aria-describedby'),
      focused: active.getAttribute('data-testid') ?? active.getAttribute('role')
        ?? (active.id && !active.id.startsWith('react-aria') ? active.id : active.textContent.trim().slice(0, 36)),
      style: computed && {
        fill: computed.backgroundColor, radius: computed.borderTopLeftRadius, opacity: computed.opacity,
        duration: computed.transitionDuration, delay: computed.transitionDelay, easing: computed.transitionTimingFunction,
        filter: computed.filter, boxShadow: computed.boxShadow,
        fontFamily: computed.fontFamily, fontSize: computed.fontSize
      },
      events: window.overlayTrace
    };
  });
}

async function shown(page) {
  await getSurface(page).waitFor();
  await page.locator('[data-entering]').first().waitFor({state: 'hidden'});
  await page.waitForFunction(() => {
    const surface = [...document.querySelectorAll('#surface, [role="dialog"], [role="alertdialog"], [role="tooltip"]')].at(-1);
    const visual = surface?.closest('[data-placement]')
      ?? (surface?.parentElement?.hasAttribute('data-rac') ? surface.parentElement : surface);
    if (!visual) return false;
    const {opacity, translate} = getComputedStyle(visual);
    return opacity === '1' && (translate === 'none' || /^0px(?: 0px)*$/.test(translate));
  });
  await getSurface(page).evaluate(async element => {
    await new Promise(requestAnimationFrame);
    const modal = element.closest('[data-entering]') ?? element.parentElement;
    const animations = (modal ?? element).getAnimations({subtree: true});
    await Promise.allSettled(animations.map(animation => animation.finished));
  });
}

const diagnostics = [];
async function openCase(context, options, keyboard = false) {
  const page = await context.newPage();
  page.on('pageerror', error => diagnostics.push(error.message));
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === base) return route.continue();
    return route.abort();
  });
  await page.goto(base + '/?' + new URLSearchParams(options));
  const trigger = page.locator('#anchor button').first();
  if (options.scenario === 'tooltip' || keyboard) {
    await page.locator('#before').focus();
    await page.keyboard.press('Tab');
    if (keyboard && options.scenario !== 'tooltip') await page.keyboard.press('Enter');
  } else {
    await trigger.click();
  }
  await shown(page);
  return page;
}

async function captureArrowShadows(browser, cases) {
  for (const dpr of [1, 2]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({viewport, deviceScaleFactor: dpr, colorScheme: theme});
      for (const backdrop of ['neutral', 'application']) {
        for (const [name, placement, x, y] of [
          ['top', 'top', 282, 196], ['bottom', 'bottom', 282, 196],
          ['left', 'left', 490, 196], ['right', 'right', 80, 196],
          ['corner', 'bottom', 0, 196], ['flip', 'top', 282, 12], ['tooltip', 'top', 282, 196]
        ]) {
          for (const arrow of name === 'tooltip' ? ['control'] : ['shown', 'hidden']) {
            const page = await openCase(context, {scenario: name === 'tooltip' ? 'tooltip' : 'popover',
              theme, placement, x, y, alignShadow: '1',
              ...(backdrop === 'neutral' && {arrowCompare: '1'}), ...(arrow === 'hidden' && {noArrow: '1'})});
            const id = [theme, dpr, backdrop, name, arrow].join('-');
            cases[id] = await inspect(page);
            await page.screenshot({path: join(output, id + '.png'), animations: 'disabled'});
            await page.close();
          }
        }
      }
      await context.close();
    }
  }
}

async function captureHorizontal(browser) {
  const cases = [
    ['right', 282, true, 'right', 368, 272],
    ['left', 288, true, 'left', -64, 272],
    ['left', 282, true, 'right', 368, 272],
    ['right', 288, true, 'left', -64, 272],
    ['right', 282, false, 'right', 368, 272],
    ['left', 282, false, 'left', -70, 266],
    ['right', 541, false, 'right', 627, 13],
    ['left', 29, false, 'left', -323, 13],
    ['right', 542, false, 'right', 628, 12],
    ['left', 28, false, 'left', -324, 12],
    ['right', 553, false, 'right', 639, 1],
    ['left', 17, false, 'left', -335, 1],
    ['right', 568, false, 'right', 654, 0],
    ['left', 12, false, 'left', -340, 0],
  ];
  const context = await browser.newContext({viewport, colorScheme: 'dark', deviceScaleFactor: 1});
  const results = [];
  for (const [placement, x, flip, expectedPlacement, expectedX, expectedVisible] of cases) {
    const id = [placement, x, flip ? 'flip' : 'no-flip'].join('-');
    const page = await openCase(context, {
      scenario: 'popover', horizontal: '1', theme: 'dark', placement, x, ...(!flip && {noFlip: '1'})
    });
    const details = await inspect(page);
    assert.deepEqual(details.anchor, [x, 196, 70, 32], id);
    assert.equal(details.placement, expectedPlacement, id);
    assert.deepEqual(details.surface, [expectedX, 178, 336, 68], id);
    const visibleWidth = await page.evaluate(() => {
      const surface = document.querySelector('#surface');
      const y = surface.getBoundingClientRect().top + 12.5;
      let width = 0;
      for (let x = 0.5; x < innerWidth; x++) {
        if (surface.contains(document.elementFromPoint(x, y))) width++;
      }
      return width;
    });
    assert.equal(visibleWidth, expectedVisible, id);
    results.push({id, anchor: details.anchor, surface: details.surface, placement: details.placement, visibleWidth});
    await page.screenshot({path: join(output, 'horizontal-' + id + '.png'), animations: 'disabled'});
    await page.close();
  }
  await context.close();
  return results;
}

async function tooltipHandover(browser) {
  const context = await browser.newContext({viewport});
  const result = [];
  async function start() {
    const page = await context.newPage();
    await page.goto(base + '/?scenario=tooltip-handover');
    await page.locator('#b').waitFor();
    return page;
  }
  async function sample(page, step, expected, paint) {
    const snapshot = await page.evaluate(() => ({
      open: ['a', 'b'].filter(id => document.getElementById(id).hasAttribute('aria-describedby')).join(''),
      surfaces: [...document.querySelectorAll('[role=tooltip]')].map(tip => ({
        label: tip.textContent.trim()[0].toLowerCase(),
        opacity: Number(getComputedStyle(tip).opacity)
      }))
    }));
    assert.equal(snapshot.open, expected, step);
    if (paint === 'instant') assert.deepEqual(snapshot.surfaces, [{label: expected, opacity: 1}], step);
    if (paint === 'enter') {
      assert.ok(snapshot.surfaces.some(surface => surface.label === expected && surface.opacity < 1), step);
    }
    if (paint === 'exit' || paint === 'exit-b') {
      const label = paint === 'exit' ? 'a' : 'b';
      assert.ok(snapshot.surfaces.some(surface => surface.label === label && surface.opacity > 0), step);
    }
    result.push({step, open: expected, ...(paint && {paint})});
  }
  const a = page => page.mouse.move(64, 114);
  const b = page => page.mouse.move(144, 114);
  const out = page => page.mouse.move(5, 64);
  const page = await start();
  await a(page);
  await page.waitForTimeout(150);
  await sample(page, 'cold-wait', '');
  await b(page);
  await page.waitForTimeout(235);
  await sample(page, 'replace-pending', '');
  await page.waitForTimeout(150);
  await sample(page, 'cold-open', 'b', 'enter');
  await a(page);
  await page.waitForTimeout(33);
  await sample(page, 'pointer-handover', 'a', 'instant');
  await out(page);
  await page.waitForTimeout(85);
  await sample(page, 'delayed-leave', 'a');
  await a(page);
  await page.waitForTimeout(125);
  await sample(page, 'reenter', 'a', 'instant');
  await out(page);
  await page.waitForTimeout(185);
  await sample(page, 'ordinary-exit', '', 'exit');
  await a(page);
  await page.waitForTimeout(34);
  await sample(page, 'reverse-exit', 'a', 'instant');
  await b(page);
  await page.waitForTimeout(34);
  await sample(page, 'warm-replacement', 'b', 'instant');
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(35);
  await sample(page, 'press-dismiss', '', 'exit-b');
  await out(page);
  await page.waitForTimeout(525);
  await a(page);
  await page.waitForTimeout(70);
  await sample(page, 'cooldown-expired', '');
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(380);
  await sample(page, 'pending-press', '');
  await page.close();

  const keyboard = await start();
  await keyboard.locator('#before').focus();
  await keyboard.keyboard.press('Tab');
  await keyboard.waitForTimeout(33);
  await sample(keyboard, 'cold-focus', 'a', 'enter');
  await keyboard.keyboard.press('Tab');
  await keyboard.waitForTimeout(33);
  await sample(keyboard, 'focus-handover', 'b', 'instant');
  await keyboard.keyboard.press('Escape');
  await keyboard.waitForTimeout(33);
  await sample(keyboard, 'escape-dismiss', '');
  await context.close();
  return result;
}

async function captureExitPaint(browser) {
  const page = await browser.newPage({viewport, deviceScaleFactor: 1, reducedMotion: 'no-preference'});
  await page.goto(base + '/?scenario=exit-paint&x=282&y=100');
  await page.locator('#origin').waitFor();
  const setOpen = open => page.evaluate(value => window.overlaySetOpen(value), open);
  const surface = page.locator('#surface');
  await setOpen(true);
  await shown(page);
  async function measure(stage) {
    const opacity = await surface.evaluate(el => Number(getComputedStyle(el).opacity));
    const {x, y, width, height} = await page.locator('#exit-marker').boundingBox();
    const {data, width: imageWidth} = pngjs.PNG.sync.read(await page.screenshot({path: join(output, stage + '.png')}));
    let redPixels = 0;
    for (let row = Math.round(y); row < Math.round(y) + height; row++) {
      for (let column = Math.round(x); column < Math.round(x) + width; column++) {
        const i = (row * imageWidth + column) * 4;
        if (data[i] > 200 && data[i + 1] < 150 && data[i + 2] < 150) redPixels++;
      }
    }
    assert.equal(redPixels, 120 * 36, stage);
    return {stage, opacity, redPixels};
  }
  const records = [await measure('open')];
  await setOpen(false);
  await page.waitForFunction(() => document.querySelector('#surface')?.getAnimations()
    .some(animation => animation.transitionProperty === 'opacity'));
  await surface.evaluate(el => {
    const opacity = el.getAnimations().find(animation => animation.transitionProperty === 'opacity');
    opacity.pause();
    opacity.currentTime = 20;
  });
  records.push(await measure('exit20'));
  assert.ok(records[1].opacity > 0.9 && records[1].opacity < 1);
  await setOpen(true);
  await shown(page);
  records.push(await measure('reopen'));
  await page.close();
  return records;
}

async function measureExitLatency(browser) {
  const records = [];
  for (const deviceScaleFactor of [1, 2]) {
    const page = await browser.newPage({viewport, deviceScaleFactor, reducedMotion: 'no-preference'});
    for (let trial = 1; trial <= 9; trial++) {
      await page.goto(base + '/?scenario=exit-paint&x=282&y=100');
      await page.locator('#origin').waitFor();
      await page.evaluate(() => window.overlaySetOpen(true));
      await page.waitForFunction(() => {
        const surface = document.querySelector('#surface');
        return surface && !surface.hasAttribute('data-entering') && Number(getComputedStyle(surface).opacity) === 1;
      });
      await page.waitForTimeout(240);
      const result = await page.evaluate(() => new Promise(resolve => {
        const start = performance.now();
        window.overlaySetOpen(false);
        const sample = () => {
          const surface = document.querySelector('#surface');
          const opacity = surface ? Number(getComputedStyle(surface).opacity) : 0;
          const elapsedMs = performance.now() - start;
          if (opacity < 1 - 10 / 255 || elapsedMs > 500) {
            resolve({elapsedMs, opacity});
          } else {
            requestAnimationFrame(sample);
          }
        };
        requestAnimationFrame(sample);
      }));
      assert.ok(result.opacity > 0 && result.opacity < 1 - 10 / 255,
        `expected an intermediate S2 frame at ${deviceScaleFactor}× in trial ${trial}: ${JSON.stringify(result)}`);
      records.push({deviceScaleFactor, trial, ...result});
    }
    await page.close();
  }
  return records;
}

try {
  const args = ['--force-color-profile=srgb', '--disable-gpu'];
  if (exitUiaOnly || modalProviderUia) args.push('--force-renderer-accessibility', '--enable-features=UiaProvider');
  browser = await chromium.launch({headless: !exitUiaOnly && !modalProviderUia, args});
  const result = {browser: browser.version(), viewport, locale: 'en-US', cases: {}, traces: {}};
  if (motionPreferenceOnly) result.traces.motionPreference = await measureMotionPreference(browser, base, viewport);
  if (anchorOnly) result.traces.anchorReversal = await measureAnchors(browser, base, viewport);
  if (modalDelayOnly) {
    result.traces.modalDelayKeys = await measureDelayKeys(browser, base, viewport);
    result.traces.modalDelay = await measureModalDelay(browser, base, viewport);
  }
  if (arrowShadows) await captureArrowShadows(browser, result.cases);
  if (handoverOnly) result.traces.tooltipHandover = await tooltipHandover(browser);
  if (exitPaintOnly) result.traces.exitPaint = await captureExitPaint(browser);
  if (exitLifecycleOnly) result.traces.exitLifecycle = await measureExitLifecycle(browser, base, viewport, output);
  if (exitUiaOnly) result.traces.exitActions = await measureExitActions(browser, base, viewport);
  if (exitLatencyOnly) result.traces.exitLatency = await measureExitLatency(browser);
  if (generalExitOnly) result.traces.generalExitHitTesting = await measureGeneralExitHitTesting(browser, base, viewport);
  if (modalProviderOnly) result.traces.modalProvider = await measureModalProvider(browser, base, viewport, modalProviderUia);
  if (!exitOnly && !handoverOnly && !arrowsOnly && !process.argv.includes('--traces-only')) {
    result.horizontal = await captureHorizontal(browser);
    await writeFile(join(output, 'horizontal.json'), JSON.stringify(result.horizontal, null, 2) + '\n');
  }
  if (!exitOnly && !handoverOnly && !process.argv.includes('--horizontal-only')) {
    for (const dpr of process.argv.includes("--traces-only") ? [] : [1, 2]) {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({viewport, deviceScaleFactor: dpr, colorScheme: theme});
        for (const options of [
          ...['dialog', 'alert', 'custom', 'container', 'popover', 'help', 'help-popover', 'tooltip', 'fullscreen'].map(scenario => ({scenario})),
          {scenario: 'fullscreen', variant: 'fullscreenTakeover'},
          {scenario: 'popover', placement: 'top', y: 12},
          {scenario: 'popover', placement: 'bottom', y: 395},
          {scenario: 'popover', placement: 'left', x: 12},
          {scenario: 'popover', placement: 'right', x: 568},
          {scenario: 'popover', placement: 'bottom start', rtl: '1', noArrow: '1'}
        ]) {
          if (arrowsOnly && options.scenario !== 'popover') continue;
          const page = await openCase(context, {...options, theme, ...(arrowsOnly && {arrowCompare: '1'})});
          const details = Object.values(options).join('-').replaceAll(' ', '-');
          const id = [theme, dpr, details].join('-');
          result.cases[id] = await inspect(page);
          await page.screenshot({path: join(output, id + '.png'), animations: 'disabled'});
          await page.close();
        }
        await context.close();
      }
    }
  }
  if (!exitOnly && !handoverOnly && !arrowsOnly && !process.argv.includes('--horizontal-only')) {
    const context = await browser.newContext({viewport, reducedMotion: 'reduce'});
    const dialog = await openCase(context, {scenario: 'dialog'}, true);
    result.traces.dialog = [await inspect(dialog)];
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Escape']) {
      await dialog.keyboard.press(key);
      result.traces.dialog.push(await inspect(dialog));
    }
    assert.equal(result.traces.dialog[1].focused, 'first');
    assert.equal(result.traces.dialog[3].focused, 'first');
    assert.equal(result.traces.dialog[4].focused, 'last');
    await getSurface(dialog).waitFor({state: 'hidden'});
    result.traces.dialog.push(await inspect(dialog));
    const lostFocus = await openCase(context, {scenario: 'dialog'}, true);
    await lostFocus.locator('#first').focus();
    await lostFocus.locator('#last').evaluate(button => button.remove());
    await lostFocus.locator('#first').evaluate(button => { button.disabled = true; });
    result.traces.disabledOnlyAction = [];
    for (const key of [null, 'Tab', 'Escape']) {
      if (key) await lostFocus.keyboard.press(key);
      result.traces.disabledOnlyAction.push(await lostFocus.evaluate(() => ({
        target: document.activeElement.tagName,
        open: document.querySelector('[role="dialog"]') !== null,
        events: window.overlayTrace
      })));
    }
    assert.deepEqual(result.traces.disabledOnlyAction, Array.from({length: 3}, () => ({
      target: 'BODY', open: true, events: [['open', true]]
    })));
    await lostFocus.close();
    const alert = await openCase(context, {scenario: 'alert', variant: 'destructive'});
    await alert.keyboard.press('Enter');
    result.traces.alertAction = await inspect(alert);
    assert.deepEqual(result.traces.alertAction.events, [['open', true], ['open', false], ['action', 'primary']]);
    const nested = await openCase(context, {scenario: 'nested'});
    await nested.locator('#nested-origin').click();
    await shown(nested);
    result.traces.nested = [await inspect(nested)];
    for (let level = 0; level < 2; ++level) {
      await nested.keyboard.press('Escape');
      await nested.getByRole('dialog', {name: level === 0 ? 'Nested' : 'Overlay'}).waitFor({state: 'hidden'});
      if (level === 0) await nested.waitForFunction(() => document.activeElement.id === 'nested-origin');
      result.traces.nested.push(await inspect(nested));
    }
    assert.deepEqual(result.traces.nested[2].events, [['open', true], ['nested', true], ['nested', false], ['open', false]]);
    const outside = await openCase(context, {scenario: 'dialog', dismissible: '1'});
    result.traces.outside = [await inspect(outside)];
    await outside.mouse.move(4, 4);
    await outside.mouse.down();
    result.traces.outside.push(await inspect(outside));
    await outside.mouse.up();
    result.traces.outside.push(await inspect(outside));
    assert.deepEqual(result.traces.outside[1].events, [['open', true]]);
    assert.deepEqual(result.traces.outside[2].events, [['open', true], ['open', false]]);
    for (const origin of ['disabled', 'removed']) {
      const page = await openCase(context, {scenario: 'dialog'});
      await page.evaluate(mode => window.overlaySetOrigin(mode), origin);
      await page.keyboard.press('Escape');
      await getSurface(page).waitFor({state: 'hidden'});
      result.traces[origin] = await inspect(page);
      await page.close();
    }
    const hover = await context.newPage();
    await hover.goto(base + '/?scenario=tooltip');
    await hover.mouse.move(5, 5);
    await hover.locator('#origin').hover();
    await hover.mouse.move(290, 206);
    await hover.waitForTimeout(700);
    result.traces.hover = [await inspect(hover)];
    assert.equal(result.traces.hover[0].surface, null);
    await shown(hover);
    result.traces.hover.push(await inspect(hover));
    await hover.mouse.move(5, 5);
    await hover.waitForTimeout(200);
    result.traces.hover.push(await inspect(hover));
    assert.ok(result.traces.hover[2].surface);
    await getSurface(hover).waitFor({state: 'hidden'});
    result.traces.hover.push(await inspect(hover));
    await context.close();
  }
  assert.deepEqual(diagnostics, []);
  await writeFile(join(output, 'browser.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({output, cases: Object.keys(result.cases).length, horizontal: result.horizontal?.length ?? 0, traces: Object.keys(result.traces)}));
} finally {
  await browser?.close();
  server.close();
}
