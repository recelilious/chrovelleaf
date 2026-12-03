import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {platform, release} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const reference = fileURLToPath(new URL('.', import.meta.url));
const [mode, dependencies, first, second, flag] = process.argv.slice(2);
assert((mode === 'capture' || mode === 'compare') && dependencies && first,
  'Usage: node reference/colorwheel-ramp.mjs capture <dependencies> <browser directory>\n' +
  '   or: node reference/colorwheel-ramp.mjs compare <dependencies> <browser directory> <native directory> [--verify]');
const modules = createRequire(join(resolve(dependencies), 'package.json'));
const wheels = [
  {x: 16, size: 160}, {x: 223, size: 192}, {x: 447, size: 240}, {x: 725, size: 192, disabled: true},
];
const themes = ['light', 'dark'];
const scales = [1, 2];
const hues = [90, 240];
const top = 40;
const viewport = {width: 940, height: 300};
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));

if (mode === 'capture') await capture(first);
else await compare(first, second);

async function capture(destination) {
  const pins = await readJson(join(reference, '../research/upstreams.json'));
  const lock = await readJson(join(reference, 'package-lock.json'));
  for (const name of [pins.s2.name, 'react-aria-components', 'react-aria', 'react-stately']) {
    const installed = await readJson(join(dependencies, 'node_modules', name, 'package.json'));
    const pkg = lock.packages['node_modules/' + name];
    assert.equal(installed.version, pkg.version);
    if (name === pins.s2.name) {
      assert.equal(pkg.integrity, pins.s2.integrity);
      assert.equal(installed.gitHead, pins.s2.commit);
    }
  }
  const {build} = modules('esbuild');
  const {chromium} = modules('playwright');
  const bundle = await build({
    stdin: {
      loader: 'jsx', resolveDir: reference,
      contents: `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {Provider, ColorWheel} from '@react-spectrum/s2';
        import '@react-spectrum/s2/page.css';
        const parameters = new URLSearchParams(location.search);
        const theme = parameters.get('theme');
        const dark = theme === 'dark';
        const color = 'hsla(' + Number(parameters.get('hue')) + ', 83%, 40%, 0.7)';
        createRoot(document.getElementById('app')).render(
          <Provider colorScheme={theme} locale="en-US">
            <div style={{position:'relative', height:300, background:dark ? '#111' : '#fff'}}>
              <div style={{position:'absolute', top:120, width:'100%', height:24, background:dark ? '#263249' : '#e0ecff'}} />
              {${JSON.stringify(wheels)}.map(({x,size,disabled}, index) =>
                <div className="wheel" key={x} style={{position:'absolute', left:x, top:${top}}}>
                  <ColorWheel size={size} defaultValue={color} isDisabled={disabled} aria-label={'Wheel '+index}/>
                </div>)}
            </div>
          </Provider>
        );
      `,
    },
    outfile: join(destination, 'wheel.js'), bundle: true, write: false, format: 'esm',
    nodePaths: [join(resolve(dependencies), 'node_modules')], define: {'process.env.NODE_ENV': '"production"'},
  });
  const resources = new Map(bundle.outputFiles.map(file => [file.path.split(/[/\\]/).at(-1), file.contents]));
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><style>body { margin: 0; }</style><link rel="stylesheet" href="/wheel.css"><div id="app"></div><script type="module" src="/wheel.js"></script>';
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname.slice(1);
    if (!path) response.writeHead(200, {'Content-Type': 'text/html'}).end(html);
    else if (resources.has(path)) response.writeHead(200, {'Content-Type': path.endsWith('.css') ? 'text/css' : 'text/javascript'}).end(resources.get(path));
    else response.writeHead(404).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    await mkdir(destination, {recursive: true});
    browser = await chromium.launch({headless: true, args: ['--force-color-profile=srgb', '--disable-gpu']});
    for (const scale of scales) for (const theme of themes) {
      const page = await browser.newPage({viewport, deviceScaleFactor: scale, colorScheme: theme, reducedMotion: 'reduce'});
      try {
        await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        for (const hue of hues) {
          await page.goto(origin + '/?theme=' + theme + '&hue=' + hue, {waitUntil: 'networkidle'});
          const boxes = await page.locator('.wheel').evaluateAll(elements => elements.map(el => {
            const {x,y,width,height} = el.getBoundingClientRect();
            return [x,y,width,height];
          }));
          assert.deepEqual(boxes, wheels.map(({x,size}) => [x,top,Math.max(175,size),Math.max(175,size)]));
          const gradient = await page.locator('.wheel').first().evaluate(el => {
            return Array.from(el.querySelectorAll('div'), item => getComputedStyle(item).backgroundImage)
              .find(value => value.includes('conic-gradient'));
          });
          assert.match(gradient, /^conic-gradient\(from 90deg/);
          await page.screenshot({path: join(destination, theme + '-' + scale + 'x-' + hue + '.png'), animations: 'disabled'});
        }
      } finally {
        await page.close();
      }
    }
    await writeFile(join(destination, 'browser.json'), JSON.stringify({
      browser: browser.version(), platform: platform(), release: release(), pins: pins.s2,
    }, null, 2) + '\n');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

function stats(values) {
  const sorted = values.sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    count: values.length, max: sorted.at(-1),
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    p50: sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle],
    p95: sorted[Math.floor(values.length * .95)],
  };
}

function difference(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

function expectedSrgb(hue) {
  const stops = [[255,0,0],[255,255,0],[0,255,0],[0,255,255],[0,0,255],[255,0,255],[255,0,0]];
  const index = Math.floor(hue / 60);
  return stops[index].map((value, channel) => value + (stops[index + 1][channel] - value) * (hue / 60 - index));
}

async function compare(browser, native) {
  assert(native, 'Pass a native capture directory.');
  const {PNG} = modules('pngjs');
  const images = async (directory, name) => Promise.all(hues.map(async hue => {
    return PNG.sync.read(await readFile(join(directory, name + '-' + hue + '.png')));
  }));
  const profiles = {};
  for (const scale of scales) for (const theme of themes) {
    const name = theme + '-' + scale + 'x';
    const [expected, actual] = await Promise.all([images(browser, name), images(native, name)]);
    for (const image of [...expected, ...actual]) {
      assert.deepEqual([image.width, image.height], [viewport.width * scale, viewport.height * scale]);
    }
    const metrics = await readJson(join(native, name + '.json'));
    assert.equal(metrics.scale, scale);
    profiles[name] = {snapshotMs: stats(metrics.snapshotsMilliseconds), wheels: {}};
    for (const wheel of wheels) {
      const radius = Math.max(175, wheel.size) / 2;
      const centerX = wheel.x + radius;
      const centerY = top + radius;
      const errors = {
        interior: [], seam: [], innerRim: [], outerRim: [], hole: [], outside: [],
        referenceSrgb: [], paintInvariant: [],
      };
      for (let y = (top - 3) * scale; y < (top + radius * 2 + 3) * scale; y++) {
        for (let x = (wheel.x - 3) * scale; x < (wheel.x + radius * 2 + 3) * scale; x++) {
          const dx = (x + .5) / scale - centerX;
          const dy = (y + .5) / scale - centerY;
          const r = Math.hypot(dx, dy);
          const inner = radius - 24;
          const d90 = Math.hypot(dx, dy - (radius - 12));
          const d240 = Math.hypot(dx + (radius - 12) / 2, dy + (radius - 12) * Math.sqrt(3) / 2);
          const image = d90 > d240 ? 0 : 1;
          if (Math.max(d90, d240) < 20) continue;
          const offset = (y * expected[image].width + x) * 4;
          const fromBrowser = expected[image].data.subarray(offset, offset + 3);
          const fromNative = actual[image].data.subarray(offset, offset + 3);
          const delta = difference(fromBrowser, fromNative);
          if (r < inner - 2) errors.hole.push(delta);
          else if (r <= inner + 2) errors.innerRim.push(delta);
          else if (r >= radius + 2) errors.outside.push(delta);
          else if (r >= radius - 2) errors.outerRim.push(delta);
          else {
            errors.interior.push(delta);
            const hue = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
            if (hue <= 3 || hue >= 357) errors.seam.push(delta);
            if (!wheel.disabled) {
              errors.referenceSrgb.push(difference(fromBrowser, expectedSrgb(hue)));
              if (Math.min(d90, d240) >= 20) {
                errors.paintInvariant.push(difference(actual[0].data.subarray(offset, offset + 3),
                  actual[1].data.subarray(offset, offset + 3)));
              }
            }
          }
        }
      }
      const result = Object.fromEntries(Object.entries(errors).filter(([, values]) => values.length)
        .map(([key, values]) => [key, stats(values)]));
      profiles[name].wheels[wheel.disabled ? 'disabled' : radius * 2] = result;
      if (flag === '--verify') {
        assert(result.hole.max <= 1 && result.outside.max <= 1, name + ' backdrop');
        assert(result.interior.p95 <= 2 && result.interior.max <= 4 && result.seam.max <= 3,
          name + ' ' + radius * 2 + ': ' + JSON.stringify(result));
        assert(result.innerRim.p95 <= 36 && result.outerRim.p95 <= 60,
          name + ' ' + radius * 2 + ' rim: ' + JSON.stringify(result));
        if (!wheel.disabled) {
          assert(result.referenceSrgb.max <= 1.25, name + ' reference interpolation');
          assert.equal(result.paintInvariant.max, 0, name + ' changing hue repainted the ramp');
        }
      }
    }
  }
  await writeFile(join(native, 'wheel-comparison.json'), JSON.stringify(profiles, null, 2) + '\n');
  for (const [name, profile] of Object.entries(profiles)) {
    const values = Object.entries(profile.wheels).map(([key, m]) => key + '=' + m.interior.p95 + '/' + m.seam.p95);
    console.log(name, 'interior/seam p95:', values.join(' '), 'snapshot median ms:', profile.snapshotMs.p50.toFixed(2));
  }
}
