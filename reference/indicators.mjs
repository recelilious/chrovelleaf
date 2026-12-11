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
const forced = process.argv[4] === '--forced';
const valueOverflow = process.argv[4] === '--values';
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
  if (['/', '/?lifecycle', '/?values'].includes(request.url)) {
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
const profiles = forced ? {
  forced: {colorScheme: 'light', forcedColors: 'active'},
  'forced-coarse': {colorScheme: 'light', forcedColors: 'active', hasTouch: true}
} : valueOverflow ? {
  values: {colorScheme: 'light'}, 'values-coarse': {colorScheme: 'light', hasTouch: true}
} : {
  light: {colorScheme: 'light'}, dark: {colorScheme: 'dark'},
  coarse: {colorScheme: 'light', hasTouch: true}, reduced: {reducedMotion: 'reduce'}
};
const phases = [0, 150, 300, 500, 750, 999, 1000, 1300];
const viewport = {width: 500, height: 2680};
let browser;
try {
  browser = await chromium.launch({args: ['--force-color-profile=srgb', '--disable-gpu']});
  const evidence = {s2, chromium: browser.version(), viewport, dpr: 1, font, profiles: {}};
  for (const [profile, options] of Object.entries(profiles)) {
    const context = await browser.newContext({viewport, deviceScaleFactor: 1, locale: 'en-US', ...options});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(origin + (valueOverflow ? '/?values' : ''));
    await page.addStyleTag({content: `:root { --s2-font-family-sans: ${JSON.stringify(font)}; }`});
    if (forced || valueOverflow) {
      await page.addStyleTag({content: '#app > div { margin-block: 4px; }'});
    }
    if (valueOverflow) {
      await page.addStyleTag({content: '#app > div { margin-inline-start: 136px; }'});
    }
    await page.getByRole('meter').first().waitFor();
    await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.id = 'indicator-ambient-font';
      probe.style.cssText = 'position:fixed;left:0;top:0;white-space:nowrap;width:max-content';
      probe.textContent = 'M';
      document.body.append(probe);
    });
    await page.evaluate(() => document.fonts.ready.then(() => document.getElementById('indicator-ambient-font').offsetHeight));
    const inspector = await context.newCDPSession(page);
    await inspector.send('DOM.enable');
    await inspector.send('CSS.enable');
    const {root: documentNode} = await inspector.send('DOM.getDocument');
    const {nodeId} = await inspector.send('DOM.querySelector', {nodeId: documentNode.nodeId, selector: '#indicator-ambient-font'});
    const {fonts: ambientFonts} = await inspector.send('CSS.getPlatformFontsForNode', {nodeId});
    await inspector.detach();
    const report = await page.evaluate(({phases, valueOverflow}) => {
      const forced = matchMedia('(forced-colors: active)').matches;
      const palette = {};
      if (forced) {
        const probe = document.createElement('span');
        probe.style.forcedColorAdjust = 'none';
        document.body.append(probe);
        for (const role of ['Canvas', 'CanvasText', 'ButtonFace', 'ButtonText', 'ButtonBorder', 'Background', 'Highlight', 'GrayText']) {
          probe.style.color = role;
          palette[role] = getComputedStyle(probe).color;
        }
        probe.remove();
      }
      const glyphs = document.createElement('canvas').getContext('2d');
      const fontBox = element => {
        const style = getComputedStyle(element);
        glyphs.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const metrics = glyphs.measureText('M');
        return {font: style.font, fontSize: Number.parseFloat(style.fontSize), lineHeight: style.lineHeight,
          ascent: metrics.fontBoundingBoxAscent, descent: metrics.fontBoundingBoxDescent};
      };
      const ambientProbe = document.getElementById('indicator-ambient-font');
      const marker = document.createElement('span');
      marker.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      ambientProbe.append(marker);
      const ambientRect = ambientProbe.getBoundingClientRect();
      const ambient = {...fontBox(ambientProbe), height: ambientRect.height,
        baseline: marker.getBoundingClientRect().top - ambientRect.top};
      ambientProbe.remove();
      const measureCases = () => {
        const cases = {};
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
            ...(valueOverflow && {grid: getComputedStyle(element).gridTemplateColumns,
              scrollWidth: element.scrollWidth, gap: getComputedStyle(element).columnGap,
              trackMin: getComputedStyle(track).minWidth}),
            ...(forced && {backdrop: getComputedStyle(wrapper).backgroundColor,
              outline: svg
                ? {color: color(svg.firstElementChild), width: getComputedStyle(svg.firstElementChild).strokeWidth,
                  trackStroke: getComputedStyle(track).strokeWidth}
                : {color: getComputedStyle(track).outlineColor, width: getComputedStyle(track).outlineWidth,
                  style: getComputedStyle(track).outlineStyle, offset: getComputedStyle(track).outlineOffset}}),
            radius: svg ? getComputedStyle(track).r : null,
            stroke: svg ? getComputedStyle(fill).strokeWidth : null,
            labels: labels.map(label => ({text: label.textContent, rect: rect(label),
              ...textGeometry(label),
              font: getComputedStyle(label.firstElementChild ?? label).font,
              fontBox: fontBox(label.firstElementChild ?? label),
              containerFont: fontBox(label), paddingBottom: getComputedStyle(label).paddingBottom,
              color: getComputedStyle(label.firstElementChild ?? label).color,
              ...(valueOverflow && {whiteSpace: getComputedStyle(label).whiteSpace,
                align: getComputedStyle(label).textAlign, overflow: getComputedStyle(label).overflow,
                tag: label.tagName})})),
            duration: animations.map(animation => animation.effect.getTiming().duration), frames
          });
        }
        return cases;
      };
      const initial = measureCases();
      let reflow;
      if (valueOverflow) {
        const wrappers = [...document.querySelectorAll('#app > div')];
        const widths = wrappers.map(wrapper => wrapper.style.width);
        for (const [i, wrapper] of wrappers.entries()) {
          wrapper.style.width = widths[i] === '132px' ? '208px' : '132px';
        }
        reflow = measureCases();
        for (const [i, wrapper] of wrappers.entries()) {
          wrapper.style.width = widths[i];
        }
      }
      return {ambient, ...(forced && {palette}), pointerFine: matchMedia('(pointer: fine)').matches,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        deviceScaleFactor: devicePixelRatio, cases: initial, ...(valueOverflow && {reflow})};
    }, {phases, valueOverflow});
    report.ambient.platformFonts = ambientFonts;
    const {cases} = report;
    if (valueOverflow) {
      for (const [id, [control]] of Object.entries(cases)) {
        const role = id.startsWith('meter') ? 'meter' : 'progressbar';
        const valueText = id.includes('-long-') ? '123456789012345GB' : '7 of 20 GB';
        const node = page.locator(`#${id}`).getByRole(role, {name: 'Job', exact: true});
        assert.equal(await node.getAttribute('aria-valuetext'), valueText, id);
        assert.equal(await node.getAttribute('aria-valuenow'), '35', id);
        assert.equal(control.labels[1].text, valueText, id);
        const paired = id.replace(/(132|208)$/, width => width === '132' ? '208' : '132');
        const geometry = ({size, track, labels, grid}) => ({size, track, labels, grid});
        assert.deepEqual(geometry(report.reflow[id][0]), geometry(cases[paired][0]), `${id} live reflow`);
      }
      await page.screenshot({path: join(output, `reference-${profile}-0.png`)});
      evidence.profiles[profile] = report;
      await context.close();
      continue;
    }
    if (forced) {
      const {palette} = report;
      report.paletteArgument = ['Canvas', 'CanvasText', 'ButtonFace', 'ButtonText'].map(role => {
        const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(palette[role]);
        assert(rgb, `Expected an sRGB system color for ${role}`);
        return rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
      }).join(',');
      assert.equal(palette.Background, palette.Canvas);
      for (const [id, controls] of Object.entries(cases)) {
        for (const control of controls) {
          const circle = Boolean(control.stroke);
          assert.equal(control.trackColor, circle ? palette.Background : palette.ButtonFace, `${id} track`);
          assert.equal(control.fillColor, palette.ButtonText, `${id} fill`);
          assert.equal(control.outline.color, palette.ButtonText, `${id} outline`);
          if (circle) {
            assert.equal(control.outline.width, control.stroke, `${id} backing stroke`);
            assert.equal(parseFloat(control.outline.trackStroke) + 1, parseFloat(control.stroke), `${id} inset stroke`);
          } else {
            assert.equal(control.outline.width, '1px', `${id} outline width`);
            assert.equal(control.outline.offset, '0px', `${id} outline offset`);
            assert.equal(control.outline.style, 'solid', `${id} outline style`);
          }
          for (const label of control.labels) {
            assert.equal(label.color, palette.CanvasText, `${id} text: ${label.text}`);
          }
        }
      }
    }
    const first = name => cases[name][0];
    for (const [id, name, lines] of [
      ['bar-single-rtl', 'Ready', 1],
      ['bar-narrow-top', 'Downloading archive files', 2],
      ['bar-wrap2-rtl', 'Downloading archive files', 2],
      ['bar-wrap3-top', 'Archive backup Archive backup Archive backup', 3],
      ['bar-wrap3-rtl', 'Archive backup Archive backup Archive backup', 3],
      ['bar-long-token', 'SynchronizingArchiveFiles', 1],
    ]) {
      assert.equal(first(id).labels[0].lines, lines, `${id} reference label lines`);
      const element = page.locator(`#${id}`).getByRole('progressbar', {name, exact: true});
      assert.equal(await element.count(), 1, `${id} complete accessible name`);
      assert.equal(await element.getAttribute('aria-valuenow'), '35');
      assert.equal(await element.getAttribute('aria-valuetext'), '35%');
    }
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
    if (report.pointerFine) {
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
  if (!forced && !valueOverflow) {
    for (const name of ['bar-moving', 'bar-moving-side', 'bar-moving-rtl', 'circle-moving']) {
      assert.deepEqual(evidence.profiles.light.cases[name][0].frames, evidence.profiles.reduced.cases[name][0].frames,
        `${name} phase geometry under reduced motion`);
    }
    const lifecycle = await captureProgressLifecycle(browser, origin);
    await writeFile(join(output, 'reference-progress-lifecycle.json'), JSON.stringify({s2, chromium: browser.version(), ...lifecycle}, null, 2) + '\n');
  }
  await writeFile(join(output, 'reference-indicators.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(`Verified ${Object.keys(profiles).length} Chromium profiles`);
} finally {
  await browser?.close();
  server.close();
}
