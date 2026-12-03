import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const ref = fileURLToPath(new URL('.', import.meta.url));
const [mode, dependenciesArg, first, second, verify] = process.argv.slice(2);
assert(['capture', 'compare', 'capture-edges', 'compare-edges'].includes(mode) && dependenciesArg && first,
  'Usage: node reference/colorarea-gradients.mjs capture <dependencies> <browser>\n' +
  '   or: node reference/colorarea-gradients.mjs compare <dependencies> <browser> <native> [--verify]\n' +
  'Use capture-edges and compare-edges for repeated and alpha axes.');
const edges = mode.endsWith('-edges');
const dependencies = resolve(dependenciesArg);
const modules = createRequire(join(dependencies, 'package.json'));
const pairs = [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2], [2, 1]];
const repeated = [[0, 0], [1, 1], [2, 2], [3, 0], [0, 3], [3, 3]];
const otherAlpha = [[3, 1], [1, 3], [3, 2], [2, 3]];
const channels = {
  rgb: ['red', 'green', 'blue', 'alpha'], hsl: ['hue', 'saturation', 'lightness', 'alpha'],
  hsb: ['hue', 'saturation', 'brightness', 'alpha'],
};
const held = {rgb: [37, 101, 173], hsl: [217, 63, 37], hsb: [217, 63, 71]};
const maxima = {rgb: [255, 255, 255, 1], hsl: [360, 100, 100, 1], hsb: [360, 100, 100, 1]};
const poses = [[.19, .23, .41], [.79, .76, .73]];
const sizes = edges ? {repeat: [192, 176], alpha: [192, 176]} : {compact: [104, 84], large: [192, 176]};
const viewport = {width: 640, height: 400};
const edge = 3;
const thumb = 14;
const metadata = JSON.parse(await readFile(join(ref, '../research/upstreams.json'), 'utf8'));
const scenes = [];
for (const scale of [1, 2]) for (const direction of ['ltr', 'rtl']) {
  for (const [size, [width, height]] of Object.entries(sizes)) for (const space of Object.keys(channels)) {
    const name = `${space}-${direction}-${size}-${scale}x`;
    const variants = size === 'repeat' ? repeated : size === 'alpha' ? otherAlpha : pairs;
    const cells = variants.map(([x, y], index) => {
      const values = poses.map(([xFraction, yFraction, alpha]) => {
        const color = [...held[space], alpha];
        color[x] = axisAmount(space, x, xFraction);
        color[y] = axisAmount(space, y, yFraction);
        return color;
      });
      return {
        axes: [channels[space][x], channels[space][y]],
        box: [16 + index % 3 * (width + 16), 16 + Math.floor(index / 3) * (height + 16), width, height],
        positions: values.map(color => {
          const inline = color[x] / maxima[space][x];
          return [(direction === 'rtl' ? 1 - inline : inline) * width, (1 - color[y] / maxima[space][y]) * height];
        }),
        colors: values.map(([a, b, c, alpha]) => space === 'rgb' ? `rgba(${a}, ${b}, ${c}, ${alpha})`
          : `${space}a(${a}, ${b}%, ${c}%, ${alpha})`),
      };
    });
    scenes.push({name, space, direction, scale, cells});
  }
}

function axisAmount(space, index, position) {
  return index === 3 ? Math.round(position * 100) / 100 : Math.round(position * maxima[space][index]);
}

if (mode.startsWith('capture')) await capture(first);
else await compare(first, second);

async function capture(output) {
  const lock = JSON.parse(await readFile(join(ref, 'package-lock.json'), 'utf8'));
  for (const name of [metadata.s2.name, 'react-aria-components', 'react-aria', 'react-stately']) {
    const installed = JSON.parse(await readFile(join(dependencies, 'node_modules', name, 'package.json'), 'utf8'));
    const pin = lock.packages['node_modules/' + name];
    assert.equal(installed.version, pin.version);
    if (name === metadata.s2.name) {
      assert.equal(pin.integrity, metadata.s2.integrity);
      assert.equal(installed.gitHead, metadata.s2.commit);
    }
  }
  const {build} = modules('esbuild');
  const {chromium} = modules('playwright');
  const bundle = await build({
    stdin: {loader: 'jsx', resolveDir: ref, contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {Provider, ColorArea} from '@react-spectrum/s2';
      import '@react-spectrum/s2/page.css';
      const p = new URLSearchParams(location.search);
      const scene = ${JSON.stringify(scenes)}.find(scene => scene.name === p.get('scene'));
      const pose = Number(p.get('pose'));
      const record = (index, type) => color => window.areaEvents.push({index, type,
        channels: [...color.getColorChannels(), 'alpha'].map(channel => color.getChannelValue(channel))});
      window.areaEvents = [];
      createRoot(document.getElementById('app')).render(
        <Provider colorScheme="light" locale={scene.direction === 'rtl' ? 'ar' : 'en-US'}>
          {scene.cells.map(({axes: [x, y], box: [left, top, width, height], colors}, index) => (
            <div className="area" key={x + y} style={{position:'absolute', left, top}}>
              <ColorArea colorSpace={scene.space}
                xChannel={index === 0 && p.get('side') === 'x' ? p.get('bad') : x}
                yChannel={index === 0 && p.get('side') === 'y' ? p.get('bad') : y}
                defaultValue={index === 1 && p.has('saturation') ? 'hsla(217, ' + p.get('saturation') + '%, 37%, 0.73)' : colors[pose]}
                onChange={record(index, 'change')} onChangeEnd={record(index, 'end')}
                UNSAFE_style={{width, height}} aria-label={x + ' and ' + y}/>
            </div>
          ))}
        </Provider>
      );
    `},
    outfile: join(resolve(output), 'area.js'), bundle: true, write: false, format: 'esm',
    nodePaths: [join(dependencies, 'node_modules')], define: {'process.env.NODE_ENV': '"production"'},
  });
  const files = new Map(bundle.outputFiles.map(file => ['/' + basename(file.path), file.contents]));
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><style>body{margin:0}</style>' +
    '<link rel="stylesheet" href="/area.css"><div id="app"></div><script type="module" src="/area.js"></script>';
  await mkdir(output, {recursive: true});
  const browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
  const styles = {};
  const inputTraces = {};
  const incompatible = {};
  try {
    for (const scale of [1, 2]) {
      const page = await browser.newPage({viewport, deviceScaleFactor: scale, reducedMotion: 'reduce'});
      try {
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.hostname !== 'colorarea.test') return route.abort();
          if (url.pathname === '/') return route.fulfill({contentType: 'text/html', body: html});
          if (!files.has(url.pathname)) return route.abort();
          return route.fulfill({contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
            body: Buffer.from(files.get(url.pathname))});
        });
        for (const scene of scenes.filter(scene => scene.scale === scale)) for (const pose of [0, 1]) {
          await page.goto(`http://colorarea.test/?scene=${scene.name}&pose=${pose}`);
          const areas = page.locator('.area > div');
          await areas.nth(scene.cells.length - 1).waitFor();
          const details = await areas.evaluateAll(nodes => nodes.map(node => {
            const {x, y, width, height} = node.getBoundingClientRect();
            const info = getComputedStyle(node);
            return {box: [x, y, width, height], gradient: info.backgroundImage, blend: info.backgroundBlendMode};
          }));
          assert.deepEqual(details.map(detail => detail.box), scene.cells.map(cell => cell.box), scene.name);
          for (const detail of details) {
            assert.equal([...detail.gradient.matchAll(/linear-gradient\(/g)].length, 2, scene.name);
            const expectedBlend = scene.space === 'rgb' ? 'screen' : 'normal';
            const layers = detail.gradient.endsWith(', none') ? 3 : 2;
            assert.deepEqual(detail.blend.split(', '), Array(layers).fill(expectedBlend), scene.name);
          }
          if (pose === 0) styles[scene.name] = details;
          else assert.deepEqual(details, styles[scene.name], scene.name + ' moved handle and alpha');
          await page.screenshot({path: join(output, `${scene.name}-${pose}.png`), animations: 'disabled'});
          if (edges && scale === 1 && pose === 1) inputTraces[scene.name] = await exerciseAxes(page, scene);
          assert.deepEqual(errors, []);
        }
        if (edges && scale === 1) {
          for (const [space, bad] of Object.entries({rgb: 'hue', hsl: 'red', hsb: 'lightness'})) {
            for (const side of ['x', 'y']) {
              const error = page.waitForEvent('pageerror');
              await page.goto(`http://colorarea.test/?scene=${space}-ltr-repeat-1x&pose=0&side=${side}&bad=${bad}`);
              const {message} = await error;
              assert.equal(message, 'Unknown color channel: ' + bad);
              assert.equal(await page.locator('.area').count(), 0);
              incompatible[space + '-' + side] = message;
            }
          }
          for (const [seed, result] of [[62.5, 25], [63, 63]]) {
            await page.goto(`http://colorarea.test/?scene=hsl-ltr-repeat-1x&pose=1&saturation=${seed}`);
            const panel = page.locator('.area').nth(1);
            await panel.waitFor();
            await page.mouse.click(272, 82);
            const trace = await readInput(page, panel);
            assert.deepEqual(trace.values, [result, result]);
            assert.deepEqual(trace.events.map(event => [event.type, event.channels[1]]),
              [['change', result], ['end', result]]);
            inputTraces['saturation-seed-' + seed] = trace;
          }
        }
      } finally {
        await page.close();
      }
    }
    await writeFile(join(output, 'browser.json'), JSON.stringify({browser: browser.version(), upstream: metadata.s2,
      scenes, styles, inputTraces, incompatible}, null, 2) + '\n');
    console.log(`Captured ${scenes.length} pinned Spectrum ColorArea scenes`);
  } finally {
    await browser.close();
  }
}

async function readInput(page, area) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const values = await area.locator('input').evaluateAll(elements => elements.map(el => Number(el.value)));
  return {values, events: await page.evaluate(() => window.areaEvents.splice(0))};
}

async function exerciseAxes(page, scene) {
  const results = [];
  for (const [index, {axes, box: [left, top, width, height]}] of scene.cells.entries()) {
    const panel = page.locator('.area').nth(index);
    const x = channels[scene.space].indexOf(axes[0]);
    const y = channels[scene.space].indexOf(axes[1]);
    const rtl = scene.direction === 'rtl';
    const amounts = [axisAmount(scene.space, x, rtl ? .75 : .25), y === 3 ? .62 : axisAmount(scene.space, y, .625)];
    if (x === y) amounts[0] = amounts[1];
    const expected = [amounts.slice()];
    amounts[0] = +(amounts[0] + (x === 3 ? .01 : 1) * (rtl ? -1 : 1)).toFixed(2);
    if (x === y) amounts[1] = amounts[0];
    expected.push(amounts.slice());
    amounts[1] = +(amounts[1] + (y === 3 ? .01 : 1)).toFixed(2);
    if (x === y) amounts[0] = amounts[1];
    expected.push(amounts);
    await page.mouse.click(left + width / 4, top + 3 * height / 8);
    const pointer = await readInput(page, panel);
    await page.keyboard.press('ArrowRight');
    const right = await readInput(page, panel);
    await page.keyboard.press('ArrowUp');
    const up = await readInput(page, panel);
    const trace = [pointer, right, up];
    assert.deepEqual(trace.map(step => step.values), expected, scene.name + ' ' + axes.join('/'));
    for (const step of trace) {
      assert.deepEqual(step.events.map(event => [event.index, event.type]), [[index, 'change'], [index, 'end']]);
    }
    results.push(trace);
  }
  return results;
}

function histogram(maximum = 255) {
  return new Uint32Array(maximum + 1);
}

function stats(counts) {
  const count = counts.reduce((total, n) => total + n, 0);
  if (!count) return null;
  const quantile = p => {
    const rank = Math.ceil(p * count);
    let seen = 0;
    return counts.findIndex(n => (seen += n) >= rank);
  };
  return {count, p50: quantile(.50), p95: quantile(.95), p99: quantile(.99), max: quantile(1),
    mean: counts.reduce((total, n, index) => total + n * index, 0) / count,
    counts: Object.fromEntries(Array.from(counts.entries()).filter(([, amount]) => amount))};
}

async function compare(reference, native) {
  assert(native, 'Pass a native capture directory');
  const pinned = JSON.parse(await readFile(join(reference, 'browser.json'), 'utf8'));
  assert.deepEqual(pinned.upstream, metadata.s2);
  assert.deepEqual(pinned.scenes, scenes);
  const {PNG} = modules('pngjs');
  const load = async (dir, scene) => Promise.all([0, 1].map(async pose => {
    const image = PNG.sync.read(await readFile(join(dir, `${scene.name}-${pose}.png`)));
    assert.deepEqual([image.width, image.height], [viewport.width * scene.scale, viewport.height * scene.scale]);
    return image.data;
  }));
  const profiles = {};
  const worst = {rgb: 0, hsl: 0, hsb: 0};
  for (const scene of scenes) {
    const [browser, actual] = await Promise.all([load(reference, scene), load(native, scene)]);
    const stride = viewport.width * scene.scale * 4;
    profiles[scene.name] = Object.fromEntries(scene.cells.map(({axes, box: [left, top, width, height], positions}) => {
      const perChannel = [histogram(), histogram(), histogram()];
      const worstChannel = histogram();
      const hueEndpoints = histogram();
      const hueSectors = histogram();
      const paintInvariant = histogram();
      const verticalStep = histogram(510);
      const h = axes.indexOf('hue');
      const dimension = h === 0 ? width : height;
      for (let py = edge * scene.scale; py < (height - edge) * scene.scale; py++) {
        for (let px = edge * scene.scale; px < (width - edge) * scene.scale; px++) {
          const x = (px + .5) / scene.scale;
          const y = (py + .5) / scene.scale;
          const distances = positions.map(([cx, cy]) => Math.hypot(x - cx, y - cy));
          const pose = distances[0] >= distances[1] ? 0 : 1;
          if (distances[pose] < thumb) continue;
          const offset = (top * scene.scale + py) * stride + (left * scene.scale + px) * 4;
          assert.equal(actual[pose][offset + 3], 255);
          const delta = [0, 1, 2].map(c => actual[pose][offset + c] - browser[pose][offset + c]);
          const max = Math.max(...delta.map(Math.abs));
          worstChannel[max]++;
          for (let c = 0; c < 3; c++) perChannel[c][Math.abs(delta[c])]++;
          if (Math.min(...distances) >= thumb) {
            paintInvariant[Math.max(...[0, 1, 2].map(c => Math.abs(actual[0][offset + c] - actual[1][offset + c])))]++;
          }
          if (py > edge * scene.scale && distances[pose] >= thumb + 1) {
            verticalStep[Math.max(...delta.map((value, c) => {
              const previous = offset - stride + c;
              return Math.abs(value - (actual[pose][previous] - browser[pose][previous]));
            }))]++;
          }
          if (h >= 0) {
            const position = h === 0 ? x : y;
            if (position < edge + 4 || position > dimension - edge - 4) hueEndpoints[max]++;
            if (Math.abs(position - Math.round(position * 6 / dimension) * dimension / 6) < 1.5) hueSectors[max]++;
          }
        }
      }
      const result = {perChannel: perChannel.map(stats), pixel: stats(worstChannel), verticalStep: stats(verticalStep),
        hueEndpoints: stats(hueEndpoints), hueSectors: stats(hueSectors), paintInvariant: stats(paintInvariant)};
      assert(result.pixel.count >= (width - 2 * edge) * (height - 2 * edge) * scene.scale ** 2 * .98);
      worst[scene.space] = Math.max(worst[scene.space], result.pixel.p95);
      if (verify === '--verify') {
        assert(result.pixel.p95 <= 3 && result.pixel.max <= 7, JSON.stringify([scene.name, axes, result.pixel]));
        assert(result.verticalStep.p99 <= 4, JSON.stringify([scene.name, axes, result.verticalStep]));
        assert(result.paintInvariant.max === 0, JSON.stringify([scene.name, axes, result.paintInvariant]));
      }
      return [axes.join('/'), result];
    }));
  }
  await writeFile(join(native, 'gradient-comparison.json'), JSON.stringify({mask: {edge, thumb}, profiles}, null, 2) + '\n');
  const cells = scenes.reduce((count, scene) => count + scene.cells.length, 0);
  console.log(`Compared ${scenes.length} scenes with ${cells} cells. Worst pixel p95 ${JSON.stringify(worst)}`);
}
