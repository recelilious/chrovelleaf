import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {disabledStepperPaths} from './numberfield-disabled-stepper.mjs';

const [, , browserPath, nativePath, departureBrowser, departureNative, ...extra] = process.argv;
assert(browserPath && nativePath && Boolean(departureBrowser) === Boolean(departureNative) && !extra.length,
  'Usage: node reference/compare-numberfield-disabled-stepper.mjs <browser JSON> <native TSV> [<departure browser JSON> <departure native TSV>]');
const browser = JSON.parse(readFileSync(browserPath, 'utf8'));
const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
assert.deepEqual(browser.reference, {version: s2.version, commit: s2.commit, chromium: '141.0.7390.37'});
const rows = readFileSync(nativePath, 'utf8').replace(/\r?\n$/, '').split(/\r?\n/).map(line => line.split('\t'));
const order = ['light', 'dark'].flatMap(theme => ['increment', 'decrement'].flatMap(slot =>
  disabledStepperPaths.map(path => [theme, slot, path])));
assert.deepEqual(browser.cases.map(({theme, slot, path}) => [theme, slot, path]), order, 'Chromium case order');

let index = 0;
for (const {theme, slot, path, rows: expectedRows} of browser.cases) {
  const label = `${theme}/${slot}/${path}`;
  const actions = ['entered', 'disabled'];
  if (path === 'hold') actions.push('held');
  actions.push('disabled-action', 'reenabled');
  if (path === 'tab' || path === 'back') actions.push('traversed');
  else if (!['outside', 'tab-disabled', 'back-disabled'].includes(path)) actions.push('activated');
  assert.deepEqual(expectedRows.map(row => row.action), actions, `${label} Chromium action order`);
  for (const {action, owner, disabled, tabIndex, value, changes} of expectedRows) {
    assert(changes.every(([control]) => control === 'number'), `${label}/${action} callback source`);
    const callbacks = changes.map(([, next]) => next).join(',');
    assert.deepEqual(rows[index++],
      [theme, slot, path, action, owner, String(disabled), String(tabIndex), String(value), callbacks],
      `${label}/${action}`);
  }
}
assert.equal(index, 152, 'Expected Chromium checkpoint count');
assert.equal(rows.length, index, 'Native checkpoint count');
console.log(`Compared ${order.length} NumberField disabled stepper paths and ${index} checkpoints`);

if (departureBrowser) {
  const departures = JSON.parse(readFileSync(departureBrowser, 'utf8'));
  const frames = readFileSync(departureNative, 'utf8').trimEnd().split(/\r?\n/).map(line => line.split('\t'));
  assert.deepEqual(departures.reference, browser.reference);
  const order = ['light', 'dark'].flatMap(theme => ['increment', 'decrement'].flatMap(slot =>
    ['hide', 'remove'].map(path => [theme, slot, path])));
  assert.deepEqual(departures.cases.map(({theme, slot, path}) => [theme, slot, path]), order, 'Chromium departure order');
  let index = 0;
  for (const {theme, slot, path, rows} of departures.cases) {
    assert.deepEqual(rows.map(row => row.action), ['entered', 'disabled-action', 'disappeared', 'restored', 'reenabled']);
    for (const {action, owner, value, changes} of rows) {
      assert.deepEqual(frames[index++], [theme, slot, path, action, owner, String(value), String(changes.length)],
        `${theme}/${slot}/${path}/${action}`);
    }
  }
  assert.equal(frames.length, index, 'Native departure checkpoint count');
  console.log(`Compared ${order.length} NumberField stepper hide and removal paths and ${index} checkpoints`);
}
