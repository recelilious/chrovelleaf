import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [browserDirectory, nativeDirectory] = process.argv.slice(2);
assert(browserDirectory && nativeDirectory,
  'Usage: node tools/compare-menu-locale-filter.mjs <browser-artifacts> <native-artifacts>');
const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json')));
const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));
const browser = read(browserDirectory);
const native = read(nativeDirectory);
assert.deepEqual(browser.upstream, s2);
assert.equal(native.backend, 'winit/software');
assert.equal(browser.localizedOptions.ignorePunctuation['th-TH'], false);
for (const widget of ['combo', 'autocomplete']) {
  assert.deepEqual(native.localizedOptions[widget], browser.localizedOptions[widget], widget);
}
assert.deepEqual(native.localeChangedInPlace, ['combo', 'autocomplete']);
assert.equal(browser.localizedOptions.unfiltered.unrelated.visible, true);
console.log(JSON.stringify({browser: browser.browser, native: native.platform,
  casesPerControl: Object.keys(native.localizedOptions.combo).length,
  localeChangedInPlace: native.localeChangedInPlace}, null, 2));
