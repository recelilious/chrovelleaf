// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const {PNG} = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const root = fileURLToPath(new URL('../', import.meta.url));
const {s2} = JSON.parse(readFileSync(join(root, 'research/upstreams.json'), 'utf8'));
const args = process.argv.slice(2);
const check = args[0] === '--check';
if (check) args.shift();
assert(args.length <= 1, 'Usage: node tools/generate-popover-arrow-shadow.mjs [--check] [upstreams-directory]');
const registry = resolve(args[0] ?? join(root, '.project-local'));
const archive = readFileSync(join(registry, 's2', new URL(s2.tarball).pathname.split('/').at(-1)));
assert.equal('sha512-' + createHash('sha512').update(archive).digest('base64'), s2.integrity);
const readS2 = path => execFileSync('tar', ['-xzOf', '-', 'package/' + path], {
  input: archive, encoding: 'utf8', windowsHide: true
});
const source = readS2('src/Popover.tsx');
const css = readS2('dist/private/Popover.css');
const path = /<path\s+transform="translate\(0 -1\)"\s+d="([MLC.\d ]+)"/.exec(source)?.[1];
const viewBox = /<svg viewBox="0 0 (\d+) (\d+)"/.exec(source)?.slice(1).map(Number);
const viewport = /width: (\d+),\s*height: (\d+),\s*rotate:/.exec(source)?.slice(1).map(Number);
assert(path && viewBox && viewport, 'Missing pinned arrow geometry');
const scale = Math.min(viewport[0] / viewBox[0], viewport[1] / viewBox[1]);
const stroke = /strokeWidth: (\d+),/.exec(source)?.[1];
const outlineWidth = Number(/outline-width: (\d+)px;/.exec(css)?.[1]);
const outline = /outline-color: light-dark\((#[\da-f]+), (#[\da-f]+)\);/.exec(css)?.slice(1);
assert(stroke && outlineWidth && outline, 'Missing pinned outline geometry');
const alpha = hex => hex.length === 9 ? parseInt(hex.slice(-2), 16) / 255
  : hex.length === 5 ? parseInt(hex.at(-1), 16) / 15 : 1;
const filter = /filter: (drop-shadow[^;]+);/.exec(css)?.[1] ?? '';
const passes = [...filter.matchAll(/drop-shadow\(0 (\d+)(?:px)? (\d+)px light-dark\((#000000[\da-f]{2}), (#000000[\da-f]{2})\)\)/g)]
  .map(([, y, sigma, light, dark]) => ({y: Number(y), sigma: Number(sigma), colors: [alpha(light), alpha(dark)]}));
assert.equal(passes.length, 3, 'Missing pinned elevated filter');

const density = 2;
const halfWidth = 20 * density;
const reach = 24 * density;
// An 8-bit alpha sample has at most half a code of rounding error. Slint's
// source-over adds up to a full channel code of truncation. Reserve the next
// whole code above that combined bound so faint tails do not paint a halo.
const blendAllowance = Math.ceil(0.5 + 1);
const padding = passes.reduce((sum, pass) => sum + Math.ceil(3 * pass.sigma * density) + pass.y * density, 0) + 2;
const width = 2 * (halfWidth + padding);
const height = reach + 2 * padding;
const crossOrigin = halfWidth + padding;
const depthOrigin = padding;

const points = [];
const transform = ([x, y]) => [(x - viewBox[0] / 2) * scale, (y - 1) * scale];
for (const [verb, coordinates] of [...path.matchAll(/([MLC])([.\d ]+)/g)].map(([, verb, coordinates]) =>
  [verb, coordinates.trim().split(/\s+/).map(Number)])) {
  if (verb === 'C') {
    const start = points.at(-1);
    const c1 = transform(coordinates.slice(0, 2));
    const c2 = transform(coordinates.slice(2, 4));
    const end = transform(coordinates.slice(4, 6));
    for (let step = 1; step <= 16; step++) {
      const t = step / 16;
      const s = 1 - t;
      points.push(start.map((value, i) => s ** 3 * value + 3 * s * s * t * c1[i] + 3 * s * t * t * c2[i] + t ** 3 * end[i]));
    }
  } else {
    points.push(transform(coordinates));
  }
}
assert.equal(points.length, 67);

function arrowAt(x, y, outlineAlpha) {
  if (Math.abs(x) >= viewport[0] / 2 || y < 0 || y >= viewport[1]) return 0;
  let inside = false;
  let outlined = false;
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
    if (!outlineAlpha || i === points.length - 1) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    outlined ||= (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= (Number(stroke) * scale / 2) ** 2;
  }
  return inside ? 1 : outlined ? outlineAlpha : 0;
}

function sourceCoverage(outlineAlpha, arrow, mirror) {
  const mask = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    const depth = (y - depthOrigin) / density;
    const panel = depth < 0 ? 1 : depth < outlineWidth ? outlineAlpha : 0;
    mask.fill(panel, y * width, (y + 1) * width);
    if (!arrow || depth < 0 || depth >= viewport[1] || panel === 1) continue;
    for (let x = crossOrigin - viewport[0] * density / 2; x < crossOrigin + viewport[0] * density / 2; x++) {
      let samples = 0;
      for (const sy of [0.125, 0.375, 0.625, 0.875]) {
        for (const sx of [0.125, 0.375, 0.625, 0.875]) {
          samples += arrowAt((x - crossOrigin + sx) * mirror / density,
            depth + sy / density, outlineAlpha);
        }
      }
      mask[y * width + x] += (1 - panel) * samples / 16;
    }
  }
  return mask;
}

function gaussian(input, sigma) {
  const radius = Math.ceil(3 * sigma);
  const weights = Array.from({length: 2 * radius + 1}, (_, i) => Math.exp(-0.5 * ((i - radius) / sigma) ** 2));
  const sum = weights.reduce((a, b) => a + b);
  const kernel = Float64Array.from(weights, weight => weight / sum);
  const horizontal = new Float64Array(input.length);
  const blurred = new Float64Array(input.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let result = 0;
      for (let i = Math.max(0, radius - x); i < Math.min(kernel.length, radius + width - x); i++) {
        result += kernel[i] * input[y * width + x + i - radius];
      }
      horizontal[y * width + x] = result;
    }
  }
  for (let y = 0; y < height; y++) {
    const first = Math.max(0, radius - y);
    const last = Math.min(kernel.length, radius + height - y);
    for (let x = 0; x < width; x++) {
      let result = 0;
      for (let i = first; i < last; i++) result += kernel[i] * horizontal[(y + i - radius) * width + x];
      blurred[y * width + x] = result;
    }
  }
  return blurred;
}

function shadow(source, theme, crossOffset, depthOffset) {
  const filtered = source.slice();
  const behind = new Float64Array(source.length);
  for (const {y: offset, sigma, colors} of passes) {
    const blurred = gaussian(filtered, sigma * density);
    const dx = crossOffset * offset * density;
    const dy = depthOffset * offset * density;
    for (let y = Math.max(0, dy); y < Math.min(height, height + dy); y++) {
      for (let x = Math.max(0, dx); x < Math.min(width, width + dx); x++) {
        const i = y * width + x;
        const cast = colors[theme] * blurred[(y - dy) * width + x - dx];
        behind[i] += (1 - behind[i]) * cast;
        filtered[i] = source[i] + (1 - source[i]) * behind[i];
      }
    }
  }
  return behind;
}

const destination = join(root, 'ui', 'generated', 'popover-arrow-shadow');
if (!check) mkdirSync(destination, {recursive: true});
for (const [theme, name] of ['light', 'dark'].entries()) {
  const panel = sourceCoverage(alpha(outline[theme]), false, 1);
  for (const side of ['top', 'bottom', 'left', 'right']) {
    // The position names describe the panel relative to the trigger.
    const vertical = side === 'top' || side === 'bottom';
    const reverse = side === 'bottom' || side === 'right';
    const mirror = side === 'top' || side === 'right' ? 1 : -1;
    const panelAndArrow = sourceCoverage(alpha(outline[theme]), true, mirror);
    const offset = vertical ? [0, reverse ? -1 : 1] : [1, 0];
    const base = shadow(panel, theme, ...offset);
    const whole = shadow(panelAndArrow, theme, ...offset);
    const image = new PNG({width: vertical ? 2 * halfWidth : reach, height: vertical ? reach : 2 * halfWidth});
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        const cross = padding + (vertical ? x : y);
        const depthIndex = vertical ? y : x;
        const depth = depthOrigin + (reverse ? reach - 1 - depthIndex : depthIndex);
        const i = depth * width + cross;
        // Only add the shadow created by the arrow. Compositing this over the
        // panel-only shadow recovers the modeled combined transmittance.
        const contribution = Math.max(0, (whole[i] - base[i]) / (1 - base[i]));
        const coverage = Math.max(0, Math.round(255 * contribution) - blendAllowance);
        if (cross === padding || cross === padding + 2 * halfWidth - 1 || depth === depthOrigin + reach - 1) {
          assert.equal(coverage, 0, `${side}-${name} nonzero at the mask's outside edge`);
        }
        image.data[(y * image.width + x) * 4 + 3] = coverage;
      }
    }
    const file = join(destination, `${side}-${name}.png`);
    const bytes = PNG.sync.write(image, {colorType: 4, filterType: 0});
    if (check) assert.deepEqual(readFileSync(file), bytes, 'Stale ' + file);
    else writeFileSync(file, bytes);
  }
}
