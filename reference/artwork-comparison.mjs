import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {controlTiers} from '../tools/generate-artwork.mjs';

const sizes = ['s', 'm', 'l', 'xl'];
const backdrop = '808080ff';
const columns = 12;
const cell = 36;
const margin = 4;
const paint = {
  tick: ['ffffffff', '111111ff'],
  search: ['292929ff', 'dbdbdbff'],
  disabled: ['c6c6c6ff', '444444ff'],
  label: ['505050ff', 'afafafff'],
  inputError: ['f03823ff', 'fc432eff'],
  helpError: ['d73220ff', 'fc432eff'],
  fallback: ['222222ff', '222222ff']
};
const states = {
  'checkbox-empty': [],
  'checkbox-checked': [['checkmark', 'tick']],
  'checkbox-mixed': [['dash', 'tick']],
  'checkbox-disabled': [['checkmark', 'tick']],
  'checkbox-invalid': [['checkmark', 'tick'], ['alert-triangle', 'helpError', [16, 20, 22, 26]]],
  'search-empty': [['search', 'search']],
  'search-filled': [['search', 'search'], ['cross', 'search']],
  'search-readonly': [['search', 'search']],
  'search-disabled': [['search', 'disabled'], ['cross', 'disabled']],
  'search-invalid': [['search', 'search']],
  'field-optional': [],
  'field-required': [['asterisk', 'label']],
  'field-disabled': [['asterisk', 'disabled']],
  'field-invalid': [['alert-triangle', 'inputError']],
  'textarea-invalid': [['alert-triangle', 'inputError']]
};

export function makeSamples(observed, artwork, theme) {
  const {assets, fieldExtents} = artwork;
  const themeIndex = Number(theme === 'dark');
  const result = [];
  const ids = new Set();

  function expectCase(id, state) {
    ids.add(id);
    assert(Array.isArray(observed[id]), `Missing ${id}`);
    assert.equal(observed[id].length, state.length, `${theme} ${id} glyph count`);
    state.forEach(({asset, size, tier, extent, width, fill}, i) => {
      const {kind, viewBox, paths: sourcePaths} = asset;
      const {paths, ...metrics} = observed[id][i];
      assert.deepEqual(metrics, {width, height: width, viewBox, fill}, `${theme} ${id} ${kind} viewport or fill`);
      assert.deepEqual(paths, observed[`exact-${kind}-${asset.tier.toUpperCase()}`][0].paths,
        `${theme} ${id} ${kind} selected the wrong source tier`);
      result.push({id: `${id}/${kind}`, kind, size, tier, extent, width, fill, viewBox, paths, sourcePaths});
    });
  }

  sizes.forEach((size, index) => {
    for (const [prefix, state] of Object.entries(states)) {
      expectCase(`${prefix}-${size.toUpperCase()}`, state.map(([kind, ink, override]) => {
        const sourceTier = controlTiers[kind]?.[index] ?? 'control';
        const asset = assets.find(entry => entry.kind === kind && entry.tier === sourceTier);
        const extent = override?.[index] ?? 0;
        const width = extent || asset.extent || fieldExtents[index];
        return {asset, size, tier: 'control', extent, width, fill: paint[ink][themeIndex]};
      }));
    }
  });

  for (const asset of assets) {
    const extent = asset.tier === 'control' ? asset.viewExtent : 0;
    const fill = (extent ? paint.search : paint.fallback)[themeIndex];
    expectCase(`exact-${asset.kind}-${asset.tier.toUpperCase()}`, [{asset, size: 'm', tier: asset.tier,
      extent, width: extent || asset.extent, fill}]);
  }
  assert.deepEqual(Object.keys(observed).sort(), [...ids].sort());

  const find = (kind, tier) => assets.find(entry => entry.kind === kind && entry.tier === tier);
  for (const [id, asset, size, tier, extent, width, fill] of [
    ['unsupported-ui-tier', find('asterisk', 'm'), 's', 'xxxl', 0, 8, '1a56b7ff'],
    ['workflow-tier-and-extent', find('search', 'control'), 'm', 'xl', 25, 25, 'a130eab0'],
    ['workflow-tier-fallback', find('alert-triangle', 'control'), 'xl', 's', 0, 22, '38b161ff'],
    ['transparent-foreground', find('cross', 'xl'), 'm', 'xl', 0, 12, '73220000']
  ]) {
    result.push({id, kind: asset.kind, size, tier, extent, width, fill, viewBox: asset.viewBox,
      paths: observed[`exact-${asset.kind}-${asset.tier.toUpperCase()}`][0].paths, sourcePaths: asset.paths});
  }

  const samples = result.map((sample, i) => ({...sample,
    left: (i % columns) * cell + margin, top: Math.floor(i / columns) * cell + margin}));
  return {samples, controlsAndTiers: ids.size, width: columns * cell,
    height: Math.ceil(samples.length / columns) * cell};
}

export async function captureMatrix(page, matrix, output, theme) {
  const {samples, width, height} = matrix;
  const body = samples.map(({kind, size, tier, fill, extent, left, top}) =>
    [kind, size, tier, fill, extent, left, top].join(' '));
  const input = join(output, `${theme}.tsv`);
  await writeFile(input, [`${width} ${height} ${backdrop}`, ...body].join('\n') + '\n');

  const prefix = '<!doctype html><html lang="en-US"><meta charset="utf-8"><title>Glyph matrix</title>';
  await page.setViewportSize({width, height});
  const draw = async (field, file) => {
    await page.setContent(`${prefix}<body style="margin:0;background:#${backdrop}"></body></html>`);
    await page.evaluate(({samples, field}) => {
      const ns = 'http://www.w3.org/2000/svg';
      for (const {width, fill, viewBox, [field]: paths, left, top} of samples) {
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('width', width);
        svg.setAttribute('height', width);
        svg.setAttribute('viewBox', viewBox);
        svg.style.cssText = `position:absolute;left:${left}px;top:${top}px`;
        for (const commands of paths) {
          const path = document.createElementNS(ns, 'path');
          path.setAttribute('d', commands);
          path.setAttribute('fill', `#${fill}`);
          svg.append(path);
        }
        document.body.append(svg);
      }
    }, {samples, field});
    return page.screenshot({path: join(output, `${file}-${theme}.png`)});
  };
  const browser = await draw('paths', 'browser');
  const source = await draw('sourcePaths', 'source');
  return {input, browser, source};
}

function coverage(data, offset, channel, contrast) {
  return Math.max(0, Math.min(1, (data[offset + channel] - 128) / contrast));
}

function compareSample(sample, browser, native, scale, minimumOverlap, label) {
  const {id, fill, left, top} = sample;
  const [r, g, b, a] = fill.match(/../g).map(byte => Number.parseInt(byte, 16));
  const contrast = [r, g, b].map(component => (component - 128) * a / 255);
  const channel = contrast.map(Math.abs).indexOf(Math.max(...contrast.map(Math.abs)));
  let intersection = 0;
  let union = 0;
  let coreError = 0;
  let changedPixels = 0;
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const nativeBounds = [...bounds];
  const extend = (box, x, y) => {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  };

  for (let y = (top - margin) * scale; y < (top - margin + cell) * scale; y++) {
    for (let x = (left - margin) * scale; x < (left - margin + cell) * scale; x++) {
      const offset = (y * browser.width + x) * 4;
      if (!a) {
        for (const data of [browser.data, native.data]) {
          assert(data[offset] === 128 && data[offset + 1] === 128 && data[offset + 2] === 128 &&
            data[offset + 3] === 255, `${id} must leave the background intact`);
        }
        continue;
      }
      const original = coverage(browser.data, offset, channel, contrast[channel]);
      const rendered = coverage(native.data, offset, channel, contrast[channel]);
      intersection += Math.min(original, rendered);
      union += Math.max(original, rendered);
      if (original > 0.12) extend(bounds, x, y);
      if (rendered > 0.12) extend(nativeBounds, x, y);
      const error = Math.max(...[0, 1, 2, 3].map(i => Math.abs(browser.data[offset + i] - native.data[offset + i])));
      changedPixels += Number(error > 2);
      if (original > 0.98 && rendered > 0.98) coreError = Math.max(error, coreError);
    }
  }
  if (!a) return {fill, coverageOverlap: 1, boundsDifference: 0, changedPixels: 0, coreError: 0};
  assert(union > 0 && Number.isFinite(bounds[0]) && Number.isFinite(nativeBounds[0]), `${id} is blank`);
  const overlap = intersection / union;
  const boundsDifference = Math.max(...bounds.map((value, i) => Math.abs(value - nativeBounds[i])));
  assert(overlap >= minimumOverlap, `${label} ${id} coverage overlap ${overlap.toFixed(3)}`);
  assert(boundsDifference <= 1, `${label} ${id} bounds differ by ${boundsDifference} device pixels`);
  assert(coreError <= 3, `${label} ${id} solid fill differs by ${coreError} channel values`);
  return {fill, coverageOverlap: Number(overlap.toFixed(5)), boundsDifference, changedPixels, coreError};
}

export async function compareMatrix(PNG, browserBytes, sourceBytes, nativeFile, matrix, output, theme, scale) {
  const raw = await readFile(nativeFile);
  const newline = raw.indexOf(10);
  assert(newline > 0, 'Missing native capture dimensions');
  const [width, height] = raw.subarray(0, newline).toString().split(' ').map(Number);
  const browser = PNG.sync.read(browserBytes);
  const source = PNG.sync.read(sourceBytes);
  assert.deepEqual([width, height], [matrix.width * scale, matrix.height * scale]);
  assert.deepEqual([width, height], [browser.width, browser.height]);
  const data = raw.subarray(newline + 1);
  assert.equal(data.length, width * height * 4);
  const native = {width, height, data};
  const stats = Object.fromEntries(matrix.samples.map(sample => {
    const rendered = compareSample(sample, browser, native, scale, 0.92, 'Slint');
    const original = compareSample(sample, browser, source, scale, 0.97, 'Locked SVG');
    return [sample.id, {rendered, original}];
  }));
  await writeFile(join(output, `native-${theme}.png`), PNG.sync.write(native));
  return stats;
}
