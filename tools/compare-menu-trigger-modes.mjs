import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [referenceDirectory, nativeDirectory] = process.argv.slice(2);
assert(referenceDirectory && nativeDirectory,
  'Usage: node tools/compare-menu-trigger-modes.mjs <browser-artifacts> <native-artifacts>');
const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
const browser = read(referenceDirectory);
const native = read(nativeDirectory);
const pins = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(browser.upstream, pins.s2);
assert.equal(native.backend, 'winit/software');

const exact = ['right', 'enteredRight', 'shiftF10', 'menuKey', 'edge', 'disabledRight', 'disabledHold',
  'altDown', 'altUp', 'altEnter', 'altSpace'];
const result = {};
for (const density of ['fine', 'coarse']) {
  const upstream = browser.triggerModes[density];
  const app = native.triggerModes[density];
  assert.equal(upstream.disabledPressOpens, false);
  assert.equal(app.disabledPressOpens, false);
  assert.equal(upstream.cancellation, 'passed');
  assert.equal(app.cancellation, 'passed');
  const deltas = result[density] = {};
  const holds = ['hold', 'mixedHold', 'reenter', ...(density === 'coarse' ? ['touchHold'] : [])];
  for (const name of [...exact, ...holds, ...(density === 'coarse' ? ['disabledTouchHold'] : [])]) {
    const expected = upstream[name];
    const actual = app[name];
    assert.equal(actual.focus, expected.focus, `${density} ${name} focus`);
    assert.equal(actual.restored, expected.restored, `${density} ${name} restored focus`);
    const difference = Object.fromEntries(['x', 'y', 'width', 'height']
      .map(axis => [axis, actual.bounds[axis] - expected.bounds[axis]]));
    for (const [axis, delta] of Object.entries(difference)) {
      const tolerance = holds.includes(name) && (axis === 'x' || axis === 'y') ? 1 : 0;
      assert(Math.abs(delta) <= tolerance, `${density} ${name} ${axis} delta ${delta}`);
    }
    deltas[name] = difference;
  }
  if (density === 'coarse') {
    assert.equal(upstream.desktopTouchContextOpens, false);
    assert.deepEqual(app.touchContext, app.right);
  }
}
console.log(JSON.stringify({platform: native.platform, browser: browser.browser, deltas: result}, null, 2));
