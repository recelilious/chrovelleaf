import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const [browserDir, nativeDir] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Usage: node tools/compare-identity.mjs BROWSER_OUTPUT NATIVE_OUTPUT');
const {PNG} = createRequire(new URL('../reference/package.json', import.meta.url))('pngjs');
const browser = JSON.parse(readFileSync(join(browserDir, 'identity-reference.json'), 'utf8'));
const pins = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(browser.s2, pins.s2);
assert.equal(browser.dpr, 2);
const width = browser.viewport.width * browser.dpr;
const height = browser.viewport.height * browser.dpr;

const pixel = (data, x, y) => {
  const start = (Math.floor(y * browser.dpr) * width + Math.floor(x * browser.dpr)) * 4;
  return data.subarray(start, start + 3).toString('hex');
};
const nativeFile = name => {
  const data = readFileSync(join(nativeDir, name + '.rgba'));
  assert.equal(data.length, width * height * 4, name);
  return data;
};
const reports = {};
const mismatches = [];
for (const [stem, key] of [['light', 'light'], ['dark', 'dark'], ['light-ar-EG', 'arabic']]) {
  const source = PNG.sync.read(readFileSync(join(browserDir, stem + '.png')));
  assert.equal(source.width, width);
  assert.equal(source.height, height);
  const native = nativeFile(stem);
  const cases = browser.results[key].cases;
  const result = {};
  const check = (name, x, y, condition = 'equal', nativeX = x) => {
    const reference = pixel(source.data, x, y);
    const actual = pixel(native, nativeX, y);
    result[name] = {x, y, nativeX, reference, native: actual, condition};
    if (condition === 'equal' && reference !== actual) mismatches.push(stem + '/' + name + ': ' + reference + ' != ' + actual);
  };
  const checkLocal = (name, x, y) => {
    const box = cases[name].root;
    check(name, box.x + x, box.y + y);
  };
  for (const name of ['avatar', 'avatar-empty', 'avatar-large']) {
    const box = cases[name].root;
    checkLocal(name, box.width / 2, box.height / 2);
    check(name + ' clip corner', box.x + 0.5, box.y + 0.5);
  }
  for (const name of ['group', 'group-rtl']) {
    // Normalize RTL at its right edge because locale-specific caption width shifts the whole stack.
    let translation = 0;
    if (name === 'group-rtl') {
      const rightRedPixel = data => {
        for (let x = 520; x >= 400; x -= 0.5) {
          if (pixel(data, x, 32) === 'bd4154') return x;
        }
        throw new Error('No rightmost avatar paint for ' + stem);
      };
      translation = rightRedPixel(native) - rightRedPixel(source.data);
      result['group-rtl caption shift'] = {translation};
    }
    for (const [i, box] of cases[name].children.slice(0, 3).entries()) {
      check(name + ' member ' + (i + 1), box.x + box.width / 2, box.y + box.height / 2,
        'equal', box.x + box.width / 2 + translation);
    }
  }
  for (const size of ['S', 'M', 'L', 'XL']) {
    checkLocal('badge-' + size, 6, cases['badge-' + size].root.height / 2);
    const dot = cases['status-' + size].children[0];
    check('status-' + size, dot.x + dot.width / 2, dot.y + dot.height / 2);
  }
  const neutral = cases['status-default'].children[0];
  check('status-default', neutral.x + neutral.width / 2, neutral.y + neutral.height / 2);
  checkLocal('badge-wrap', 12, 0.5);
  checkLocal('badge-truncate', 7, 11);
  checkLocal('badge-outline-named', 7, 11);
  for (const name of ['notice-dot', 'notice-one', 'notice-99', 'notice-100', 'notice-xl']) {
    const {height} = cases[name].root;
    checkLocal(name, name === 'notice-dot' ? height / 2 : 2, height / 2);
  }
  for (const name of ['image-ready', 'image-fast', 'image-first', 'image-second', 'image-error', 'image-timeout']) {
    checkLocal(name, 25, 16);
  }
  for (const name of ['message-default', 'message-horizontal']) {
    const graphic = cases[name].children[0];
    check(name, graphic.x + 24, graphic.y + 15);
  }
  for (const name of ['skeleton-first', 'skeleton-second']) {
    const box = cases[name].root;
    check(name, box.x + 22, box.y + 12, key === 'light' ? 'record browser phase' : 'equal');
  }
  const expectedBase = key === 'dark' ? '2c2c2c' : 'e9e9e9';
  for (const [name, x, y] of [['collection row 1', 440, 469], ['collection row 2', 440, 485],
    ['shared text skeleton', 580, 471]]) {
    const actual = pixel(native, x, y);
    result[name] = {x, y, native: actual, expected: expectedBase};
    if (actual !== expectedBase) mismatches.push(stem + '/' + name + ': ' + actual + ' != ' + expectedBase);
  }
  const backdrop = key === 'dark' ? '111111' : 'ffffff';
  for (const [name, x, y] of [['invalid count is empty', 290, 274], ['disabled badge is empty', 554, 269]]) {
    const actual = pixel(native, x, y);
    result[name] = {x, y, native: actual, expected: backdrop};
    if (actual !== backdrop) mismatches.push(stem + '/' + name + ': ' + actual + ' != ' + backdrop);
  }
  reports[stem] = result;
}

function shimmer(data, x) {
  return Array.from({length: 100}, (_, i) => pixel(data, x + 5 + i / 2, 432));
}
const first = nativeFile('motion-0');
const second = nativeFile('motion-1');
const phase1 = shimmer(first, 416);
const phase2 = shimmer(second, 416);
assert.deepEqual(phase1, shimmer(first, 555), 'first frame uses the same phase in both peers');
assert.deepEqual(phase2, shimmer(second, 555), 'second frame uses the same phase in both peers');
assert.notDeepEqual(phase1, phase2, 'normal motion advances the shared gradient');
writeFileSync(join(nativeDir, 'identity-pixels.json'),
  JSON.stringify({s2: pins.s2, browser: browser.browser, dpr: browser.dpr, reports, mismatches}, null, 2) + '\n');
assert.deepEqual(mismatches, [], 'Browser/native identity pixel probes');
console.log('Identity pixel probes passed across 3 profiles, including shared shimmer phase');
