import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [nativeDirectory, browserDirectory] = process.argv.slice(2);
assert(nativeDirectory && browserDirectory,
  'Usage: node reference/compare-numberfield-stepper-repeat.mjs <native output> <browser output>');
const browser = JSON.parse(await readFile(join(browserDirectory, 'browser-stepper-repeat.json'), 'utf8'));
const text = await readFile(join(nativeDirectory, 'native-stepper-repeat.tsv'), 'utf8');
const native = new Map(text.trimEnd().split(/\r?\n/).map(line => {
  const [state, active, values, ...callbacks] = line.split('\t');
  const changes = callbacks.filter(Boolean).map(callback => {
    const [field, value] = callback.split('=');
    return [field, Number(value)];
  });
  return [state, {active, values: values.split(',').map(Number), changes}];
}));

let matched = 0;
let differences = 0;
for (const theme of ['light', 'dark']) {
  const {windowBlur, ...trace} = browser[theme];
  assert.deepEqual(windowBlur, {hadFocus: true, focused: false,
    events: [{trusted: true, documentFocused: false}]}, 'Run the headed window deactivation probe.');
  assert.deepEqual([...native.keys()], [...Object.keys(trace), 'release-and-repress', 'stock-focus-loss']);
  for (const [name, {active, values, changes}] of Object.entries(trace)) {
    const state = `${theme}: ${name}`;
    if (name === 'after-window-deactivation' || name === 'after-window-reactivation') {
      const inactive = name === 'after-window-deactivation';
      assert.deepEqual({active, values, changes},
        {active: 'outside', values: [7, 2], changes: inactive ? [['first', 7]] : []}, state);
      assert.deepEqual(native.get(name), {active: inactive ? 'inactive' : 'outside',
        values: [6, 2], changes: []}, state);
      differences++;
    } else {
      assert.deepEqual(native.get(name), {active, values, changes}, state);
      matched++;
    }
  }
}
console.log(`NumberField repeat: ${matched} matching states and ${differences} deactivation differences across both Chromium themes.`);
