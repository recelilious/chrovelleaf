import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {captureProgressLifecycle} from './progress-lifecycle.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(process.argv[2] ?? join(root, 'artifacts', 'indicators'));
const font = process.argv[3] ?? 'Segoe UI';
await mkdir(output, {recursive: true});
const load = async file => JSON.parse(await readFile(join(root, file), 'utf8'));
const {s2} = await load('../research/upstreams.json');
const {packages} = await load('package-lock.json');
assert.equal(packages[`node_modules/${s2.name}`].integrity, s2.integrity);
assert.equal((await load(`node_modules/${s2.name}/package.json`)).gitHead, s2.commit);
const {outputFiles} = await build({
  absWorkingDir: root, entryPoints: ['indicators.jsx'], outdir: output, bundle: true,
  write: false, format: 'esm', define: {'process.env.NODE_ENV': '"production"'}
});
const bundle = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]));
const server = createServer((request, response) => {
  if (request.url === '/' || request.url === '/?lifecycle') {
    response.writeHead(200, {'Content-Type': 'text/html'}).end(`<!doctype html>
      <html lang="en-US"><meta charset="utf-8"><link rel="icon" href="data:,">
      <link rel="stylesheet" href="/indicators.css">
      <main id="app"></main><script type="module" src="/indicators.js"></script></html>`);
  } else if (bundle.has(request.url)) {
    response.writeHead(200, {'Content-Type': request.url.endsWith('.css') ? 'text/css' : 'text/javascript'})
      .end(bundle.get(request.url));
  } else {
    response.writeHead(404).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const profiles = {
  light: {colorScheme: 'light'}, dark: {colorScheme: 'dark'},
  coarse: {colorScheme: 'light', hasTouch: true}, reduced: {reducedMotion: 'reduce'}
};
const phases = [0, 150, 300, 500, 750, 999, 1000, 1300];
const viewport = {width: 500, height: 2304};
let browser;
try {
  browser = await chromium.launch({args: ['--force-color-profile=srgb', '--disable-gpu']});
  const evidence = {s2, chromium: browser.version(), viewport, dpr: 1, font, profiles: {}};
  for (const [profile, options] of Object.entries(profiles)) {
    const context = await browser.newContext({viewport, deviceScaleFactor: 1, locale: 'en-US', ...options});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(origin);
    await page.addStyleTag({content: `:root { --s2-font-family-sans: ${JSON.stringify(font)}; }`});
    await page.getByRole('meter').first().waitFor();
    const report = await page.evaluate(phases => {
      const cases = {};
      const glyphs = document.createElement('canvas').getContext('2d');
      for (const element of document.querySelectorAll('#app > div > [role]')) {
        const wrapper = element.parentElement;
        const bounds = element.getBoundingClientRect();
        if (bounds.top < 0 || bounds.bottom > innerHeight || bounds.left < 0 || bounds.right > innerWidth) {
          throw new Error(`Case ${wrapper.id} is outside the Chromium viewport`);
        }
        const rect = child => {
          const {x, y, width, height} = child.getBoundingClientRect();
          return [x - bounds.x, y - bounds.y, width, height].map(value => +value.toFixed(3));
        };
        const svg = element.querySelector('svg');
        const track = svg ? svg.children[1] : element.lastElementChild;
        const fill = svg ? svg.children[2] : track.firstElementChild;
        const animations = fill.getAnimations();
        for (const animation of animations) animation.pause();
        const capture = () => ({
          rect: rect(fill), transform: getComputedStyle(fill).transform,
          dashOffset: getComputedStyle(fill).strokeDashoffset,
        });
        const frames = Object.fromEntries((animations.length ? phases : [0]).map(time => {
          for (const animation of animations) animation.currentTime = time;
          return [time, capture()];
        }));
        for (const animation of animations) animation.currentTime = 300;
        const color = child => getComputedStyle(child)[svg ? 'stroke' : 'backgroundColor'];
        const labels = [...element.children].filter(child => !svg && child !== track);
        const textGeometry = label => {
          const text = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
          const rows = new Set();
          const boxes = [];
          let first;
          while (text.nextNode()) {
            first ??= text.currentNode;
            const range = document.createRange();
            range.selectNodeContents(text.currentNode);
            for (const box of range.getClientRects()) {
              if (box.width <= 0) continue;
              rows.add(box.y);
              boxes.push([box.x - bounds.x, box.y - bounds.y, box.width, box.height]);
            }
          }
          if (!first || !boxes.length) return {lines: 0, baseline: null, boxes};
          const marker = document.createElement('span');
          marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
          const before = [...label.getClientRects()].map(box => box.toJSON());
          first.parentNode.insertBefore(marker, first);
          const baseline = marker.getBoundingClientRect().y - bounds.y;
          const after = [...label.getClientRects()].map(box => box.toJSON());
          marker.remove();
          if (JSON.stringify(before) === JSON.stringify(after)) {
            return {lines: rows.size, baseline, baselineMethod: 'inline marker', boxes};
          }
          // An inline block can change the breaks in long unbroken text. Use the
          // untouched first text box and the same font's bounding-box ascent there.
          glyphs.font = getComputedStyle(first.parentElement).font;
          const ascent = glyphs.measureText(first.textContent).fontBoundingBoxAscent;
          return {lines: rows.size, baseline: boxes[0][1] + ascent, baselineMethod: 'font bounds', boxes};
        };
        (cases[wrapper.id] ??= []).push({
          role: element.getAttribute('role'), label: element.getAttribute('aria-label'),
          min: element.getAttribute('aria-valuemin'), max: element.getAttribute('aria-valuemax'),
          value: element.getAttribute('aria-valuenow'), valueText: element.getAttribute('aria-valuetext'),
          origin: [bounds.x, bounds.y], size: rect(element).slice(2),
          track: rect(track), trackColor: color(track), fillColor: color(fill),
          radius: svg ? getComputedStyle(track).r : null,
          stroke: svg ? getComputedStyle(fill).strokeWidth : null,
          labels: labels.map(label => ({text: label.textContent, rect: rect(label),
            ...textGeometry(label),
            font: getComputedStyle(label.firstElementChild ?? label).font,
            color: getComputedStyle(label.firstElementChild ?? label).color})),
          duration: animations.map(animation => animation.effect.getTiming().duration), frames
        });
      }
      return {pointerFine: matchMedia('(pointer: fine)').matches,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        deviceScaleFactor: devicePixelRatio, cases};
    }, phases);
    const {cases} = report;
    const first = name => cases[name][0];
    assert.equal(first('default').valueText, '0%');
    assert.equal(first('bar-top').value, '15');
    assert.equal(first('bar-top').valueText, '25%');
    assert(first('bar-top').track[1] > first('bar-top').labels[1].rect[1]);
    assert(first('bar-side').track[0] > first('bar-side').labels[0].rect[0]);
    assert(first('bar-side').track[0] < first('bar-side').labels[1].rect[0]);
    assert(first('bar-side-rtl').track[0] < first('bar-side-rtl').labels[0].rect[0]);
    assert(first('bar-side-rtl').track[0] > first('bar-side-rtl').labels[1].rect[0]);
    assert.equal(first('bar-below').value, '0');
    assert.equal(first('bar-above').value, '100');
    assert.equal(first('bar-equal').valueText, '0%');
    assert.deepEqual([first('bar-equal').min, first('bar-equal').max, first('bar-equal').value], ['8', '8', '8']);
    assert.deepEqual([first('bar-reversed').min, first('bar-reversed').max, first('bar-reversed').value,
      first('bar-reversed').valueText], ['8', '4', '4', '100%']);
    assert.equal(first('bar-moving').value, null);
    assert.equal(first('bar-moving').valueText, null);
    assert.equal(first('bar-moving').labels.length, 1);
    assert.deepEqual(first('bar-moving').duration, [1000]);
    assert.deepEqual(first('circle-moving').duration, [1000, 1000]);
    assert.deepEqual(first('bar-moving').frames[0], first('bar-moving').frames[1000]);
    assert.deepEqual(first('circle-moving').frames[300], first('circle-moving').frames[1300]);
    assert.equal(first('meter-positive').role, 'meter');
    assert.equal(first('meter-positive').valueText, '7 of 20 GB');
    assert(first('meter-narrow').labels[1].lines > 1);
    assert.equal(first('circle-M-50').frames[0].dashOffset, '50px');
    for (const caseId of ['bar-top', 'bar-equal', 'bar-reversed']) {
      assert.equal(await page.locator(`#${caseId}`).getByRole('progressbar', {name: 'Transfer'}).count(), 1);
    }
    assert.equal(await page.locator('#circle-M-50').getByRole('progressbar', {name: 'Indexing'}).count(), 1);
    assert.equal(await page.locator('#meter-narrow').getByRole('meter', {name: 'Capacity'}).count(), 1);
    if (profile !== 'coarse') {
      await page.locator('#before').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'after');
    }
    for (const phase of phases) {
      await page.evaluate(time => {
        for (const animation of document.getAnimations()) animation.currentTime = time;
      }, phase);
      await page.screenshot({path: join(output, `reference-${profile}-${phase}.png`)});
    }
    evidence.profiles[profile] = report;
    await context.close();
  }
  for (const name of ['bar-moving', 'bar-moving-side', 'bar-moving-rtl', 'circle-moving']) {
    assert.deepEqual(evidence.profiles.light.cases[name][0].frames, evidence.profiles.reduced.cases[name][0].frames,
      `${name} phase geometry under reduced motion`);
  }
  const lifecycle = await captureProgressLifecycle(browser, origin);
  await writeFile(join(output, 'reference-progress-lifecycle.json'), JSON.stringify({s2, chromium: browser.version(), ...lifecycle}, null, 2) + '\n');
  await writeFile(join(output, 'reference-indicators.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(`Verified ${Object.keys(profiles).length} Chromium profiles`);
} finally {
  await browser?.close();
  server.close();
}
