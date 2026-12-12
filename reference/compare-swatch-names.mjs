import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [, , browserDir, nativeDir, flag] = process.argv;
assert(browserDir && nativeDir && (!flag || flag === '--verify'),
  'Usage: node reference/compare-swatch-names.mjs <browser directory> <native directory> [--verify]');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const browser = await json(join(browserDir, 'browser.json'));
const native = await json(join(nativeDir, 'native.json'));
const pins = await json(new URL('../research/upstreams.json', import.meta.url));
const plan = await json(new URL('./swatch-names-cases.json', import.meta.url));
assert.deepEqual(browser.upstream, pins.s2);
const roles = {
  browser: {swatch: 'image', option: 'option', list: 'listbox'},
  'UI Automation': {swatch: 'ControlType.Image', option: 'ControlType.ListItem', list: 'ControlType.List'},
  'AT-SPI': {swatch: 'image', option: 'list-item', list: 'list-box'},
};
assert(Object.hasOwn(roles, native.provider));
const differences = [];
const states = [...plan.locales, 'live-locale', 'live-label'];
assert.deepEqual(Object.keys(browser.names), states);
assert.deepEqual(Object.keys(native.names), states);
for (const state of states) {
  for (const spec of plan.cases) {
    const actual = native.names[state][spec.id];
    const expected = browser.names[state][spec.id];
    assert.equal(actual.selected, true, `${state}/${spec.id} retained selection`);
    for (const part of ['swatch', 'option', 'list']) {
      assert.equal(actual[part].role, roles[native.provider][part], `${state}/${spec.id} native role`);
      assert.equal(expected[part].role, roles.browser[part], `${state}/${spec.id} browser role`);
      if (actual[part].name !== expected[part].name) {
        differences.push({state, case: spec.id, part, expected: expected[part].name, actual: actual[part].name});
      }
    }
  }
}
const summary = {
  provider: native.provider, protocol: native.protocol, states: states.length,
  pairs: states.length * plan.cases.length * 3, differences: differences.length,
};
await writeFile(join(nativeDir, 'comparison.json'), JSON.stringify({summary, differences}, null, 2) + '\n');
console.log(JSON.stringify(summary));
if (flag === '--verify' && differences.length) {
  console.error(JSON.stringify(differences.slice(0, 10), null, 2));
  process.exitCode = 1;
}
