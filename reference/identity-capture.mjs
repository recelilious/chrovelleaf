import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const readJson = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const {s2} = await readJson('../research/upstreams.json');
const lock = await readJson('./package-lock.json');
const installed = await readJson('./node_modules/@react-spectrum/s2/package.json');
assert.equal(installed.version, s2.version);
assert.equal(installed.gitHead, s2.commit);
assert.equal(lock.packages['node_modules/' + s2.name].integrity, s2.integrity);
const {outputFiles} = await build({
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)), entryPoints: ['identity-fixture.jsx'],
  bundle: true, write: false, format: 'esm', outdir: 'artifacts',
  define: {'process.env.NODE_ENV': '"production"'}
});
const files = new Map(outputFiles.map(file => [file.path.replaceAll('\\', '/').split('/').at(-1), file.contents]));
const svg = color => '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="' +
  color + '"/></svg>';
const red = svg('#bd4154');
const green = svg('#27a587');
const html = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/identity-fixture.css">' +
  '<style>body{margin:0}button{font:14px Arial}</style></head><body><div id="root"></div>' +
  '<script type="module" src="/identity-fixture.js"></script></body></html>';
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/') {
    response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(html);
  } else if (files.has(path.slice(1))) {
    response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(files.get(path.slice(1)));
  } else if (path.startsWith('/identity-image/')) {
    response.writeHead(200, {'Content-Type': 'image/svg+xml', 'Cache-Control': 'public,max-age=3600'})
      .end(path.endsWith('/red') ? red : green);
  } else {
    response.writeHead(404).end();
  }
});
const output = resolve(process.argv[2] ?? fileURLToPath(new URL('./artifacts/identity', import.meta.url)));
await mkdir(output, {recursive: true});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const viewport = {width: 740, height: 550};
const selector = name => '[data-case="' + name + '"]';
let browser;

async function collect(page) {
  return await page.locator('[data-case]').evaluateAll(cases => Object.fromEntries(cases.map(cell => {
    const part = element => {
      const {x, y, width, height} = element.getBoundingClientRect();
      const {backgroundColor, color, fill, fontSize, lineHeight, borderRadius, borderTopColor, opacity,
        outlineWidth, transitionDuration, backgroundImage, paddingInlineStart} = getComputedStyle(element);
      return {x, y, width, height, backgroundColor, color, fill, fontSize, lineHeight, borderRadius,
        borderTopColor, opacity, outlineWidth, transitionDuration, backgroundImage, paddingInlineStart,
        tag: element.tagName, role: element.getAttribute('role'), alt: element.getAttribute('alt'),
        ariaLabel: element.getAttribute('aria-label'), text: element.textContent};
    };
    const child = cell.firstElementChild;
    return [cell.dataset.case, {root: part(child), children: [...child.children].map(part)}];
  })));
}

async function capture(theme, {locale = 'en-US', reducedMotion = 'no-preference'} = {}) {
  const context = await browser.newContext({viewport, deviceScaleFactor: 2, colorScheme: theme, reducedMotion, locale});
  const page = await context.newPage();
  page.setDefaultTimeout(4500);
  const routes = new Map();
  const held = new Set(['first', 'second', 'error', 'cancelled', 'timed-ready', 'timed-late', 'masked']);
  await page.route('**/identity-image/*', route => {
    const name = route.request().url().split('/').at(-1);
    if (!held.has(name)) return route.continue();
    return new Promise(resolve => routes.set(name, async () => {
      try {
        if (name === 'error') await route.fulfill({status: 404});
        else await route.fulfill({contentType: 'image/svg+xml', body: green});
      } finally {
        resolve();
      }
    }));
  });
  async function respond(name) {
    await expectPoll(() => routes.has(name));
    await routes.get(name)();
  }
  async function expectPoll(predicate) {
    for (let i = 0; i < 300; i++) {
      if (await predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('Expected browser state did not settle');
  }
  const img = name => page.locator(selector(name) + ' img').first();
  const opacity = name => img(name).evaluate(el => Number(getComputedStyle(el).opacity));
  const loaded = name => img(name).evaluate(el => el.complete && el.naturalWidth > 0);
  const decoded = name => expectPoll(() => loaded(name));
  const fade = name => img(name).evaluate(el => getComputedStyle(el).transitionProperty);
  const fadeSamples = (name, times, finish = true) => img(name).evaluate(async (el, options) => {
    let animation;
    for (let i = 0; i < 30 && !animation; i++) {
      await new Promise(requestAnimationFrame);
      animation = el.getAnimations().find(item => item.transitionProperty === 'opacity');
    }
    if (!animation) return [];
    animation.pause();
    await animation.ready;
    const values = [];
    for (const time of options.times) {
      animation.currentTime = time;
      values.push(Number(getComputedStyle(el).opacity));
    }
    if (options.finish) animation.finish();
    return values;
  }, {times, finish});
  const motion = () => page.evaluate(() => [...document.querySelectorAll('[data-case="skeleton-first"] > span, [data-case="skeleton-second"] > span')].map(
    el => el.getAnimations().map(a => ({duration: a.effect.getTiming().duration, phase: a.startTime, inert: el.inert}))));
  let trace;
  try {
    await page.goto(origin + '/?theme=' + theme + '&locale=' + locale);
    await page.locator(selector('notice-zero')).getByText('Value cannot be negative or zero').waitFor();
    await expectPoll(() => opacity('image-fast').then(value => value === 1));
    assert.equal(await fade('image-fast'), 'none');
    assert.equal(await opacity('image-first'), 0);
    const initialMotion = await motion();
    await page.locator(selector('skeleton-collection') + ' [inert]').first().waitFor({state: 'attached'});
    const collectionRenders = await page.evaluate(() => window.identityCollectionRenders);
    assert(collectionRenders > 0);
    if (reducedMotion === 'reduce') {
      assert.deepEqual(initialMotion, [[], []]);
    } else {
      assert.deepEqual(initialMotion, [[{duration: 2000, phase: 0, inert: true}],
        [{duration: 2000, phase: 0, inert: true}]]);
    }
    await respond('first');
    await decoded('image-first');
    assert.equal(await opacity('image-first'), 0);
    await page.evaluate(() => window.identityFixture.setShowCancelled(false));
    await respond('error');
    await page.locator('[data-fallback]').waitFor();
    assert.equal(await opacity('image-first'), 0);
    await page.waitForTimeout(240);
    await respond('second');
    const offsets = [0, 125, 250, 375, 500];
    const first = await fadeSamples('image-first', offsets);
    assert(first.length === 5 && first[0] === 0 && first[4] === 1 && first[2] > .5 && first[2] < 1,
      'Expected the pinned CSS opacity transition, including under reduced motion');
    await expectPoll(() => opacity('image-second').then(value => value === 1));
    await page.evaluate(() => window.identityFixture.setTimedBatch(true));
    await respond('timed-ready');
    await expectPoll(() => opacity('image-timeout').then(value => value > 0));
    const lateOpacity = await page.locator(selector('image-timeout') + ' img').nth(1)
      .evaluate(el => Number(getComputedStyle(el).opacity));
    assert.equal(lateOpacity, 0);
    await respond('timed-late');
    await expectPoll(() => page.locator(selector('image-timeout') + ' img').nth(1)
      .evaluate(el => Number(getComputedStyle(el).opacity) === 1));
    await page.evaluate(() => window.identityFixture.setShowMaskedImage(true));
    await expectPoll(() => routes.has('masked'));
    await page.waitForTimeout(240);
    await respond('masked');
    await decoded('image-masked');
    await page.waitForTimeout(525);
    assert.equal(await opacity('image-masked'), 0);
    assert.equal(await fade('image-masked'), 'none');

    await page.evaluate(() => window.identityFixture.setMaskImage(false));
    const firstMaskFade = await fadeSamples('image-masked', [0, 125], false);
    assert.deepEqual(firstMaskFade, first.slice(0, 2), 'clearing a long-lived mask starts the fade');

    await page.evaluate(() => window.identityFixture.setMaskImage(true));
    await expectPoll(() => opacity('image-masked').then(value => value === 0));
    assert.equal(await fade('image-masked'), 'none', 'reapplying the mask cancels opacity animation');
    await page.evaluate(() => window.identityFixture.setMaskImage(false));
    const restartedMaskFade = await fadeSamples('image-masked', offsets);
    assert.deepEqual(restartedMaskFade, first, 'reopening restarts the full fade');
    await page.evaluate(() => window.identityFixture.setShowMaskedImage(false));
    await page.locator(selector('image-masked')).waitFor({state: 'detached'});
    await page.evaluate(() => window.identityFixture.setLoading(false));
    await expectPoll(() => page.locator(selector('skeleton-first') + ' [inert]').count().then(n => n === 0));
    const settledMotion = await motion();
    assert.equal(await page.evaluate(() => window.identityCollectionRenders), collectionRenders);
    await page.evaluate(() => window.identityFixture.setLoading(true));
    await page.locator(selector('skeleton-first') + ' [inert]').waitFor({state: 'attached'});
    assert.deepEqual(await motion(), initialMotion);
    await page.locator('#before').focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'after');
    await page.locator('#after').blur();
    trace = {allReady: true, failedFallback: true, cancelledUnblocks: true, lateOpacity,
      fadeSamples: first, firstMaskFade, restartedMaskFade, initialMotion, settledMotion, collectionRenders, tabSkipsPassiveControls: true};
    const cases = await collect(page);
    assert.equal(cases.avatar.root.width, 24);
    assert.equal(cases['avatar-large'].root.outlineWidth, '2px');
    assert.equal(cases.group.children[1].x - cases.group.children[0].x, 18);
    assert.equal(cases['group-rtl'].children[1].x - cases['group-rtl'].children[0].x, -18);
    assert.equal(cases['notice-dot'].root.ariaLabel !== null, true);
    assert.equal(cases['notice-one'].root.text, locale === 'ar-EG' ? '١' : '1');
    assert(cases['notice-100'].root.text.includes(locale === 'ar-EG' ? '٩٩' : '99'));
    assert.equal(cases['status-M'].root.role, 'status');
    const tag = theme + (locale === 'en-US' ? '' : '-' + locale);
    const accessibility = await page.locator('#root').ariaSnapshot();
    await page.screenshot({path: resolve(output, tag + '.png')});
    return {trace, reducedMotion, locale, cases, accessibility};
  } finally {
    await context.close();
  }
}

async function captureCollection() {
  const page = await browser.newPage({viewport, deviceScaleFactor: 2, locale: 'en-US',
    colorScheme: 'light', reducedMotion: 'reduce'});
  try {
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + '/?collection-only');
    await page.locator(selector('skeleton-collection') + ' [inert]').first().waitFor({state: 'attached'});
    const action = page.getByRole('button', {name: 'Loaded action', exact: true});
    const tabFromBefore = async () => {
      await page.locator('#before').focus();
      await page.keyboard.press('Tab');
    };
    await tabFromBefore();
    const focusedDuringPending = await page.evaluate(() =>
      document.activeElement.getAttribute('role') ?? document.activeElement.id);
    const skipped = await action.count() === 0;
    await page.mouse.click(440, 475);
    const pendingActivations = await page.evaluate(() => window.identityCollectionActivations);
    await page.screenshot({path: resolve(output, 'collection-pending.png')});
    await page.evaluate(() => window.readyIdentityCollection());
    await action.waitFor();
    await tabFromBefore();
    const readyFocus = await action.evaluate(element => element === document.activeElement);
    await action.click();
    const readyActivations = await page.evaluate(() => window.identityCollectionActivations);
    await page.screenshot({path: resolve(output, 'collection-ready.png')});
    await writeFile(resolve(output, 'skeleton-collection.json'), JSON.stringify({
      s2, browser: browser.version(), viewport, dpr: 2, focusedDuringPending,
      collection: {skipped, pendingActivations, readyFocus, readyActivations},
    }, null, 2) + '\n');
  } finally {
    await page.close();
  }
}

try {
  browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  if (process.argv.includes('--collection-only')) {
    await captureCollection();
  } else {
    const report = {s2, browser: browser.version(), dpr: 2, viewport, results: {}};
    report.results.light = await capture('light');
    report.results.dark = await capture('dark', {reducedMotion: 'reduce'});
    report.results.arabic = await capture('light', {locale: 'ar-EG', reducedMotion: 'reduce'});
    await writeFile(resolve(output, 'identity-reference.json'), JSON.stringify(report, null, 2) + '\n');
    console.log('Pinned reference identity cases verified in three browser profiles');
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
