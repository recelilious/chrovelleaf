import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [browserPath, ...nativePaths] = process.argv.slice(2);
assert(browserPath && nativePaths.length, 'Provide rtl-fonts.json and at least one native report');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(browserPath);
assert.deepEqual(browser.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);

const sizes = {M: {range: [214, 230], count: 4}, L: {range: [244, 270], count: 6}};
const families = {ar: 'Microsoft YaHei UI', 'en-US': 'Arial'};
const keys = ['L-ar', 'L-en-US', 'M-ar', 'M-en-US'];
const expectedEdges = {'M-ar': 224, 'M-en-US': 217, 'L-ar': 262, 'L-en-US': 251};
const tabKeys = frame => frame.keys.slice(0, -1);

function verifyProfiles(profiles, source) {
  assert.deepEqual(Object.keys(profiles).sort(), keys, `${source} RTL profiles`);
  for (const [key, {frames}] of Object.entries(profiles)) {
    const {range: [first, last]} = sizes[key[0]];
    assert.deepEqual(frames.map(frame => frame.width), Array.from({length: last - first + 1}, (_, n) => first + n),
      `${source} ${key} width sequence`);
  }
}

verifyProfiles(browser.profiles, 'Chromium');
for (const [key, profile] of Object.entries(browser.profiles)) {
  const {count} = sizes[key[0]];
  const family = families[key.slice(2)];
  assert.equal(profile.direction, 'rtl', key);
  assert.equal(profile.fonts.length, count, key);
  for (const fonts of profile.fonts) {
    assert.deepEqual(fonts.map(font => font.familyName), [family], `${key} resolved font`);
  }
  assert.deepEqual(profile.rows.map(row => row.key), Array.from({length: count}, (_, n) => `k${n}`), key);
  assert.equal(profile.frames.find(frame => frame.keys.length === 4)?.width, expectedEdges[key], key);
}

for (const path of nativePaths) {
  const native = read(path);
  verifyProfiles(native.profiles, 'native');
  let samples = 0;
  for (const [key, profile] of Object.entries(browser.profiles)) {
    const actual = native.profiles[key];
    const {count} = sizes[key[0]];
    assert.equal(actual.family, families[key.slice(2)], key);
    assert.equal(actual.captions['32'].length, count, key);
    // The standalone measurement fixture takes its separator allowance from the public Breadcrumb.
    const set = actual.widths.map((width, i) => Math.round(width - actual.captions['1'][i] + actual.captions['32'][i]));
    assert.deepEqual(set, profile.rows.map(row => row.offset), `${key} rounded caption and separator widths`);
    for (const [index, frame] of profile.frames.entries()) {
      const label = `${key} at ${frame.width}px`;
      const target = actual.frames[index];
      assert.deepEqual(target.keys, tabKeys(frame), label);
      const visible = frame.keys.filter(key => key !== 'folder').length;
      assert.equal(target.visible, visible, label);
      assert.equal(target.overflow, count - visible, label);
      samples++;
    }
  }
  assert.deepEqual(Object.keys(native.bindings).sort(), ['L', 'M']);
  for (const [size, {width, before, after}] of Object.entries(native.bindings)) {
    assert.equal(width, size === 'M' ? 220 : 260);
    const atWidth = locale => browser.profiles[`${size}-${locale}`].frames.find(frame => frame.width === width);
    assert.deepEqual(before, tabKeys(atWidth('en-US')), size);
    assert.deepEqual(after, tabKeys(atWidth('ar')), size);
    assert.notDeepEqual(before, after, `${size} same-width font binding changes the projection`);
  }
  console.log(JSON.stringify({path, platform: native.platform, samples, boundaries: expectedEdges}));
}
