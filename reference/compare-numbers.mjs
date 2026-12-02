import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';

const [nativePath, browserPath, ...scales] = process.argv.slice(2);
assert(nativePath && browserPath, 'Usage: node reference/compare-numbers.mjs NATIVE BROWSER [DPR...]');
const native = resolve(nativePath);
const browser = resolve(browserPath);
const require = createRequire(join(resolve(process.env.NUMBERS_REFERENCE_DIR ?? 'reference'), 'package.json'));
const {PNG} = require('pngjs');
const reference = JSON.parse(readFileSync(join(browser, 'browser.json'), 'utf8'));
const observed = Object.fromEntries(readFileSync(join(native, 'native-events.tsv'), 'utf8').trimEnd()
  .split(/\r?\n/).map(line => {
    const [name, ...events] = line.split('\t');
    return [name, events.filter(Boolean)];
  }));
const behavior = {};
for (const [name, state] of Object.entries(reference.behavior)) {
  const expected = state.callbacks.map(([type, value]) => `${type}=${value != null && typeof value === 'object'
    ? `${value.start},${value.end}` : value}`);
  assert.deepEqual(observed[name], expected, name);
  behavior[name] = expected;
}

function pixel(image, x, y, scale) {
  const position = 4 * (Math.floor(y * scale) * image.width + Math.floor(x * scale));
  return '#' + image.data.subarray(position, position + 3).toString('hex');
}

function checkLabels(image, controls, scale, message) {
  for (const [index, {root}] of controls.entries()) {
    const background = pixel(image, root.x + 104, root.y + 1, scale);
    let ink = 0;
    for (let x = 0; x < 72; x++) {
      for (let y = 0; y < 16; y++) {
        if (pixel(image, root.x + x, root.y + y, scale) !== background) ink += 1;
      }
    }
    assert(ink > 12, `${message} control ${index + 1} has visible label ink above its input`);
  }
}

function interactiveChecks(theme, controls) {
  const result = {};
  for (const [index, kind, target] of [[0, 'number', 2], [1, 'slider', 3], [2, 'range', 3]]) {
    const {parts} = controls[index];
    const [body] = parts;
    const part = parts[target];
    for (const state of ['hover', 'focus', 'pressed']) {
      const filename = `${theme}-1-${kind}-${state}.png`;
      const upstream = PNG.sync.read(readFileSync(join(browser, filename)));
      const surface = PNG.sync.read(readFileSync(join(native, 'native-' + filename)));
      const x = state === 'focus' && kind === 'number' ? body.x + 72
        : kind === 'number' ? part.x + 4 : part.x + part.width / 2;
      const y = state === 'focus' ? (kind === 'number' ? body.y : part.y) - 3
        : kind === 'number' ? part.y + part.height / 2 : part.y + 1;
      const expected = pixel(upstream, x, y, 1);
      const actual = pixel(surface, x, y, 1);
      if (state !== 'pressed' || kind === 'number') {
        assert.equal(actual, expected, `${theme} ${kind} ${state} pixel`);
      }
      result[`${kind}-${state}`] = {x, y, browser: expected, native: actual, equal: expected === actual};
    }
  }
  return result;
}

function pixelChecks(controls) {
  const checks = [];
  for (const [index, {parts}] of controls.entries()) {
    if (index === 0) {
      const [body, ...buttons] = parts;
      checks.push(['field-border', body.x + 72, body.y + 1]);
      checks.push(['field-surface', body.x + 72, body.y + body.height / 2]);
      for (const [step, button] of buttons.entries()) {
        checks.push([step ? 'increment-face' : 'decrement-face', button.x + 3, button.y + button.height / 2]);
      }
    } else {
      const [, rail, fill, ...thumbs] = parts;
      const component = index === 1 ? 'slider' : 'range';
      checks.push([`${component}-rail`, rail.x + 203, rail.y + rail.height / 2]);
      checks.push([`${component}-fill`, fill.x + fill.width / 2, fill.y + fill.height / 2]);
      checks.push([`${component}-rail-above`, rail.x + 203, rail.y - 1]);
      for (const [thumbIndex, thumb] of thumbs.entries()) {
        const name = `${component}-thumb-${thumbIndex + 1}`;
        checks.push([`${name}-border`, thumb.x + thumb.width / 2, thumb.y + 1]);
        checks.push([`${name}-surface`, thumb.x + thumb.width / 2, thumb.y + thumb.height / 2]);
      }
    }
  }
  return checks;
}

const paint = {};
const interactive = {};
for (const scaleText of scales.length ? scales : ['1', '2']) {
  const scale = Number(scaleText);
  for (const theme of ['light', 'dark']) {
    const profile = `${theme}-${scale}`;
    paint[profile] = {};
    for (const [state, rows] of Object.entries(reference.matrix[profile])) {
      const filename = `${profile}-${state}.png`;
      const upstream = PNG.sync.read(readFileSync(join(browser, filename)));
      const surface = PNG.sync.read(readFileSync(join(native, 'native-' + filename)));
      assert.deepEqual([surface.width, surface.height], [upstream.width, upstream.height], filename);
      let equal = 0;
      let total = 0;
      const mismatches = [];
      for (const {size, controls} of rows) {
        checkLabels(upstream, controls, scale, `browser ${filename} ${size}`);
        checkLabels(surface, controls, scale, `native ${filename} ${size}`);
        for (const [part, x, y] of pixelChecks(controls)) {
          const expected = pixel(upstream, x, y, scale);
          const actual = pixel(surface, x, y, scale);
          total += 1;
          if (expected === actual) equal += 1;
          else mismatches.push({size, part, x, y, browser: expected, native: actual});
        }
      }
      assert.equal(equal, total, `${profile} ${state} sample agreement ${equal}/${total}\n${JSON.stringify(mismatches)}`);
      paint[profile][state] = {equal, total, mismatches};
    }
    if (scale === 1) interactive[theme] = interactiveChecks(theme, reference.matrix[profile].idle[1].controls);
  }
}

const result = {reference: reference.reference, comparedCallbackSequences: Object.keys(behavior).length,
  behavior, regressions: reference.regressions,
  nativeOnly: Object.fromEntries(Object.entries(observed).filter(([name]) => !(name in behavior))), paint, interactive};
writeFileSync(join(native, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
for (const [profile, states] of Object.entries(paint)) {
  console.log(profile, Object.entries(states).map(([name, {equal, total}]) => `${name} ${equal}/${total}`).join(', '));
}
for (const [theme, states] of Object.entries(interactive)) {
  console.log(`${theme}-1 interactions ${Object.values(states).filter(state => state.equal).length}/${Object.keys(states).length}`);
}
console.log(`Matched ${result.comparedCallbackSequences} browser callback sequences`);
