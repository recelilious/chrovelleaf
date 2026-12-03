import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserPath, nativePath] = process.argv.slice(2);
assert(browserPath && nativePath, 'Usage: node reference/tables-resize-compare.mjs <browser-resize.json> <native.json>');
const browser = JSON.parse(readFileSync(browserPath, 'utf8'));
const native = JSON.parse(readFileSync(nativePath, 'utf8'));

for (const direction of ['ltr', 'rtl']) {
  const reference = browser.traces[direction];
  const actual = native.columnResize.directions[direction];
  const compareCount = reference.steps.length;
  assert.deepEqual(actual.steps.slice(0, compareCount),
    reference.steps.map(({step, width}) => [step, width]), direction + ' widths');
  const boundary = trace => trace.filter(([event]) => event !== 'resize-change');
  const browserBoundaries = boundary(reference.events);
  assert.deepEqual(boundary(actual.events).slice(0, browserBoundaries.length).map(event => event.slice(0, 3)),
    browserBoundaries, direction + ' ordered resize starts and ends');
  console.log(direction.toUpperCase() + ' matched ' + compareCount + ' widths and ' + browserBoundaries.length + ' resize boundaries');

  if (browser.traces.dynamic) {
    const steps = [
      'grow to narrow upper bound',
      'grow after widening upper bound',
      'shrink to new lower bound',
      'shrink after lowering bound',
    ];
    assert.deepEqual(native.columnResizeModelUpdates[direction].bounds.slice(1, 5),
      steps.map(step => browser.traces.dynamic[step].last), direction + ' live bounds');
    console.log(direction.toUpperCase() + ' matched all four live-bound resize changes');
  }
}
