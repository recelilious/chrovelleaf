// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const deps = resolve(process.env.ACTIONS_REFERENCE_DIR ?? here);
const [destination] = process.argv.slice(2);
assert(destination, 'Usage: node reference/segment-indicator-geometry.mjs OUTPUT_DIRECTORY');
const out = resolve(destination);
const require = createRequire(join(deps, 'package.json'));
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const {s2} = await json(join(here, '../research/upstreams.json'));
const lock = (await json(join(here, 'package-lock.json'))).packages;
const aria = '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc';
for (const [name, commit] of [[s2.name, s2.commit], ['react-aria', aria], ['react-aria-components', aria]]) {
  const pkg = await json(join(deps, 'node_modules', name, 'package.json'));
  assert.equal(pkg.version, lock['node_modules/' + name].version);
  assert.equal(pkg.gitHead, commit);
}
assert.equal(lock['node_modules/' + s2.name].integrity, s2.integrity);
assert.equal(require('playwright/package.json').version, lock['node_modules/playwright'].version);

const {outputFiles} = await require('esbuild').build({
  stdin: {contents: await readFile(join(here, 'segment-indicator-geometry.jsx'), 'utf8'),
    sourcefile: 'segment-indicator-geometry.jsx', loader: 'jsx', resolveDir: deps},
  outfile: join(out, 'fixture.js'), bundle: true, write: false, format: 'esm',
  define: {'process.env.NODE_ENV': '"production"'},
});
const files = new Map(outputFiles.map(file => ['/' + basename(file.path), file.text]));
const origin = 'http://segments.test';
const html = `<!doctype html><html lang="en"><meta charset="utf-8">
  <link rel="stylesheet" href="/fixture.css"><link rel="icon" href="data:,">
  <style>body { margin: 0 } main { padding: 16px; } main, main * { font-family: Arial !important }
    #standalone { display: inline-flex; gap: 4px }</style>
  <div id="app"></div><script type="module" src="/fixture.js"></script>`;
const labels = ['A', 'Medium', 'Longest label present'];

function installSampling() {
  const rect = (node, left) => {
    const {x, width, height} = node.getBoundingClientRect();
    return {x: x - left, width, height};
  };
  window.readSegments = () => {
    const group = document.querySelector('#fixture > *');
    if (!group) throw Error(document.getElementById('app').innerHTML || 'Fixture failed to mount');
    const left = group.getBoundingClientRect().left;
    const nodes = [...group.querySelectorAll('button, [role="radio"]')];
    const marker = group.querySelector('[aria-checked="true"] > [aria-hidden="true"], [aria-checked="true"] > div');
    const style = getComputedStyle(nodes[0]);
    const sample = {
      time: performance.now(),
      tray: rect(group, left),
      media: ['(pointer: fine)', '(hover: hover)', '(pointer: coarse)'].map(q => matchMedia(q).matches),
      standards: document.compatMode,
      density: style.getPropertyValue('--s2-scale').trim(),
      focus: nodes.includes(document.activeElement) ? document.activeElement.textContent.trim() : '',
      selected: nodes.find(button => button.getAttribute('aria-checked') === 'true')?.textContent.trim() ?? '',
      commits: window.segmentCommits(),
      items: nodes.map(button => {
        const css = getComputedStyle(button);
        const text = button.querySelector('[data-rsp-slot="text"]');
        return {label: button.textContent.trim(), ...rect(button, left), font: css.font, min: css.minWidth,
          padding: css.padding, inlineStart: css.paddingInlineStart, inlineEnd: css.paddingInlineEnd,
          text: text && rect(text, left), disabled: button.disabled || button.getAttribute('aria-disabled') === 'true'};
      }),
      marker: null,
    };
    if (marker) {
      const css = getComputedStyle(marker);
      sample.marker = {...rect(marker, left), radius: css.borderTopLeftRadius, border: css.borderTopWidth,
        borderColor: css.borderTopColor,
        duration: css.transitionDuration, easing: css.transitionTimingFunction, properties: css.transitionProperty,
        entering: marker.hasAttribute('data-entering'),
        animations: marker.getAnimations().map(animation => ({property: animation.transitionProperty,
          time: animation.currentTime, ...animation.effect.getTiming()}))};
    }
    return sample;
  };
}

const browser = await require('playwright').chromium.launch();
try {
  assert.equal(browser.version(), '141.0.7390.37');
  const profiles = [];
  const comparison = [];
  for (const touch of [false, true]) {
    for (const reduced of [false, true]) {
      const context = await browser.newContext({viewport: {width: 640, height: 180}, deviceScaleFactor: 1,
        hasTouch: touch, reducedMotion: reduced ? 'reduce' : 'no-preference'});
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({contentType: 'text/html',
          body: url.searchParams.has('quirks') ? html.replace('<!doctype html>', '') : html});
        if (!files.has(url.pathname)) return route.fulfill({status: 404, body: ''});
        return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'application/javascript',
          body: files.get(url.pathname)});
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin);
      await page.waitForFunction(() => !!window.mountSegments);
      await page.evaluate(installSampling);
      if (!touch && !reduced) {
        for (const mode of ['', '?quirks']) {
          await page.goto(origin + mode);
          await page.waitForFunction(() => !!window.mountSegments);
          await page.evaluate(installSampling);
          for (const family of ['segment', 'action', 'single', 'multiple']) {
            for (const explicitText of [false, true]) {
              const sample = await page.evaluate(async options => {
                window.mountSegments(options);
                await document.fonts.ready;
                return window.readSegments();
              }, {family, explicitText, initial: labels[0]});
              comparison.push({family, explicitText, sample});
            }
          }
        }
        await page.goto(origin);
        await page.waitForFunction(() => !!window.mountSegments);
        await page.evaluate(installSampling);
      }
      for (const rtl of [false, true]) {
        for (const [layout, width] of [['fit', 0], ['justified', 336], ['narrow', 116], ['standalone', 0]]) {
          const settings = {rtl, width, standalone: layout === 'standalone', justified: width > 0, disabled: layout === 'narrow',
            initial: labels[0]};
          if (settings.standalone) {
            const failure = page.waitForEvent('pageerror');
            await page.evaluate(options => window.mountSegments(options), settings);
            const {message} = await failure;
            assert.equal(message, '<SharedElement> must be rendered inside a <SharedElementTransition>');
            assert.equal(errors.pop(), message);
            profiles.push({rtl, touch, reduced, layout, upstreamError: message});
            continue;
          }
          const still = await page.evaluate(async options => {
            await document.fonts.ready;
            window.mountSegments(options);
            const mount = window.readSegments();
            await new Promise(requestAnimationFrame);
            const firstFrame = window.readSegments();
            await new Promise(requestAnimationFrame);
            const settled = window.readSegments();
            window.mountSegments({...options, initial: 'Longest label present'});
            const mountLong = window.readSegments();
            await new Promise(requestAnimationFrame);
            const firstLong = window.readSegments();
            window.mountSegments(options);
            await new Promise(requestAnimationFrame);
            return {mount, firstFrame, settled, mountLong, firstLong};
          }, settings);
          assert.deepEqual(still.settled.items.map(item => item.label), labels);
          assert.equal(still.settled.standards, 'CSS1Compat');
          assert.deepEqual(still.settled.media, touch ? [false, false, true] : [true, true, false]);
          const motion = {};
          motion.rest = await page.evaluate(async labels => {
              const samples = [];
              for (const key of [...labels.slice(1), labels[0]]) {
                window.selectSegment(key);
                await new Promise(resolve => setTimeout(resolve, 255));
                samples.push(window.readSegments());
              }
              return samples;
          }, labels);
          if (layout === 'narrow') {
            const box = await page.getByRole('radio', {name: labels[2]}).boundingBox();
            await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
            motion.disabledActivation = await page.evaluate(() => window.readSegments());
            assert.deepEqual(motion.disabledActivation.commits, []);
            assert.equal(motion.disabledActivation.selected, labels[0]);
          } else {
            for (const returnKey of labels.slice(0, 2)) {
              motion[returnKey] = await page.evaluate(async ({a, c, returnKey}) => {
                const marker = () => document.querySelector('[aria-checked="true"] > div');
                const raf = () => new Promise(requestAnimationFrame);
                window.selectSegment(a);
                const start = window.readSegments();
                window.selectSegment(c);
                const forward = [window.readSegments()];
                while (performance.now() - forward[0].time < 75) {
                  await raf();
                  forward.push(window.readSegments());
                }
                const active = marker().getAnimations();
                for (const animation of active) {
                  animation.pause();
                  animation.currentTime = 60;
                }
                const interrupted = window.readSegments();
                window.selectSegment(returnKey);
                const after = [window.readSegments()];
                while (performance.now() - after[0].time < 245) {
                  await raf();
                  after.push(window.readSegments());
                }
                return {start, forward, interrupted, after};
              }, {a: labels[0], c: labels[2], returnKey});
            }
            const target = page.getByRole('radio', {name: labels[2]});
            if (touch) await target.tap();
            else await target.click();
            motion.activation = await page.evaluate(() => window.readSegments());
            assert.equal(motion.activation.selected, labels[2]);
            assert.deepEqual(motion.activation.commits, [labels[2]]);
            if (!reduced) {
              await page.evaluate(key => window.selectSegment(key), labels[0]);
              await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 245)));
              await page.evaluate(key => window.selectSegment(key), labels[2]);
              await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 62)));
              motion.beforeOptOut = await page.evaluate(() => window.readSegments());
              await page.emulateMedia({reducedMotion: 'reduce'});
              motion.optOut = await page.evaluate(() => window.readSegments());
              await page.emulateMedia({reducedMotion: 'no-preference'});
            }
          }
          profiles.push({rtl, touch, reduced, layout, still, motion});
        }
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  await mkdir(out, {recursive: true});
  await writeFile(join(out, 'browser.json'),
    JSON.stringify({chromium: browser.version(), spectrum: s2.commit, aria, comparison, profiles}, null, 2) + '\n');
  console.log('Recorded ' + profiles.length + ' browser profiles.');
} finally {
  await browser.close();
}
