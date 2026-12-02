import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [referenceDirectory, nativeDirectory] = process.argv.slice(2);
assert(referenceDirectory && nativeDirectory,
  'Usage: node tools/compare-menus.mjs <browser-artifacts> <native-artifacts>');
const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
const reference = read(referenceDirectory);
const native = read(nativeDirectory);
const pins = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(reference.upstream, pins.s2);
assert.equal(native.input, 'Slint WindowEvent');

const geometry = ['x', 'y', 'width', 'height'];
const profiles = ['light-fine', 'light-coarse', 'dark-fine', 'dark-coarse'];
const scenarios = ['top-ltr', 'top-rtl', 'bottom-ltr', 'bottom-rtl'];
const dimensions = bounds => geometry.map(axis => bounds[axis]);
const result = {};
for (const profile of profiles) {
  const browser = reference.profiles[profile];
  const app = native.profiles[profile];
  assert(browser && app, profile);
  assert.equal(app.selectionCount, 2, profile);
  assert(browser.trace.some(([event, value]) => event === 'picker' && value === 'maple'), profile);
  assert(browser.trace.some(([event, value]) => event === 'combo' && value === 'maple'), profile);
  result[profile] = {};
  for (const control of ['menu', 'picker', 'combo']) {
    const expected = browser[control];
    const actual = app[control];
    assert(expected && actual, `${profile} ${control}`);
    assert.deepEqual(actual.bounds, dimensions(expected.bounds), `${profile} ${control} bounds`);
    assert.deepEqual(actual.pixel, expected.pixel, `${profile} ${control} surface`);
    assert.equal(actual.pixel[3], 255, `${profile} ${control}`);
    assert.equal(expected.pixel[3], 255, `${profile} ${control}`);
    result[profile][control] = {
      browser: expected,
      native: actual,
      geometryDelta: Object.fromEntries(geometry.map((axis, index) => [axis,
        Math.round((actual.bounds[index] - expected.bounds[axis]) * 100) / 100,
      ])),
      pixelDelta: actual.pixel.map((channel, index) => channel - expected.pixel[index]),
    };
  }
  assert.equal(app.geometry.scrollAfterDivider, true, `${profile} last focused row is visible`);
  assert.equal(app.geometry.reportedRowHitTests, 'passed', `${profile} reported row and submenu bounds`);
  result[profile].optionGeometry = {};
  for (const scenario of scenarios) {
    result[profile].optionGeometry[scenario] = {};
    for (const control of ['picker', 'combo']) {
      const expected = browser.geometry[scenario][control];
      const actual = app.geometry[scenario][control];
      const label = `${profile} ${scenario} ${control}`;
      assert.deepEqual(actual.bounds, dimensions(expected.bounds), `${label} bounds`);
      assert.deepEqual(actual.anchor, dimensions(expected.anchor), `${label} anchor`);
      assert.equal(actual.placement, scenario.startsWith('top') ? 'bottom' : 'top', `${label} flip`);
      for (const property of ['pixel', 'backdrop', 'divider', 'placement', 'focusRestored']) {
        assert.deepEqual(actual[property], expected[property], `${label} ${property}`);
      }
      result[profile].optionGeometry[scenario][control] = actual;
    }
  }
}
console.log(JSON.stringify({browser: reference.browser, platform: native.platform, backend: native.backend, profiles: result}, null, 2));
