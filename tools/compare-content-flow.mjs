import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [reference, capture] = process.argv.slice(2);
assert(reference && capture, 'Usage: node tools/compare-content-flow.mjs <browser-captures> <native-flow.json>');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const {upstream, profiles} = read(join(reference, 'observed.json'));
assert.deepEqual(upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);
assert.deepEqual(Object.keys(profiles).sort(), ['dark-coarse', 'dark-fine', 'light-coarse', 'light-fine']);
const native = read(capture);
assert.deepEqual(native.map(({size}) => size), [14, 17]);

function close(actual, expected, tolerance, label) {
  assert(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
}
const lineCounts = new Map([['single', 1], ['inline', 1], ['wrap', 2], ['word', 2], ['rtl', 1], ['block', 2]]);
const result = {};
for (const [profile, browser] of Object.entries(profiles)) {
  const size = browser.fine ? 14 : 17;
  const recorded = native.find(sample => sample.size === size);
  assert.equal(recorded.font, 'Arial', profile);
  assert.equal(recorded.scale, browser.dpr, profile);
  assert.deepEqual(recorded.cases.map(({name}) => name).sort(), [...lineCounts.keys()].sort());
  const web = new Map(browser.flow.map(sample => [sample.name, sample]));
  const browserLine = web.get('single').box.height;
  const nativeLine = recorded.cases.find(({name}) => name === 'single').box.height;
  assert(browserLine > 0 && nativeLine > 0, profile);
  close(nativeLine, browserLine, 1, profile + '/single-line height');

  const heights = {};
  for (const sample of recorded.cases) {
    const {name} = sample;
    const expected = web.get(name);
    const label = profile + '/' + name;
    assert.equal(expected.font.size, size, label);
    assert.equal(expected.font.weight, 400, label);
    assert.equal(sample.box.width, expected.box.width, label);
    assert.equal(sample.children.length, expected.children.length, label);
    close(expected.box.height, browserLine * lineCounts.get(name), 1, label + '/browser rows');
    close(sample.box.height, nativeLine * lineCounts.get(name), 1, label + '/native rows');
    for (const [i, child] of sample.children.entries()) {
      const other = expected.children[i];
      close(child.x, other.x, 1, label + '/child x');
      close(child.width, other.width, 1, label + '/child width');
      close(child.y / nativeLine, other.y / browserLine, 0.07, label + '/child row');
    }
    if (name === 'word') {
      close(sample.children[0].height, nativeLine * 2, 1, label + '/wrapped child');
    }
    heights[name] = {browser: expected.box.height, native: sample.box.height};
  }
  const fragmented = web.get('raw-wrap');
  assert(fragmented.fragments.some(rects => rects.length > 1), profile + '/fragmented browser spans');
  result[profile] = {font: recorded.font, size, browserLine, nativeLine, heights,
    browserRawSpanHeight: fragmented.box.height};
}
console.log(JSON.stringify(result, null, 2));
