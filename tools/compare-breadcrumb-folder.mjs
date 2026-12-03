import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const [referencePath, ...nativePaths] = process.argv.slice(2);
assert(referencePath && nativePaths.length, 'Provide folder-keys.json and at least one native.json');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(referencePath);
assert.deepEqual(browser.upstream, read(new URL('../research/upstreams.json', import.meta.url)).s2);
const profiles = ['L-ltr', 'L-rtl', 'M-ltr', 'M-rtl'];
assert.deepEqual(Object.keys(browser.profiles).sort(), profiles, 'browser folder profiles');

const rows = (...disabled) => ['k1', 'k2', 'k3', 'k4'].map(key => [key, disabled.includes(key)]);
const endRows = rows('k1', 'k4');
const wideRows = endRows.slice(0, -1);
const middleRows = rows('k2');
const disabledRows = rows('k1', 'k2', 'k3', 'k4');
const activation = [{kind: 'action', value: 'k2'}, {kind: 'route', value: '#k2'}];

for (const [profile, trace] of Object.entries(browser.profiles)) {
  function verify(state, focus, menu = [], events = []) {
    assert.equal(state.focus, focus, profile);
    assert.deepEqual(state.menu.map(row => [row.key, row.disabled]), menu, profile);
    assert.deepEqual(state.events, events, profile);
  }
  verify(trace.down, 'k2', endRows);
  verify(trace.skipped, 'k3', endRows);
  verify(trace.disabledRow, 'k3', endRows);
  verify(trace.escaped, 'folder');
  verify(trace.up, 'k3', endRows);
  verify(trace.resized, 'k3', wideRows);
  verify(trace.restored, 'folder');
  verify(trace.reopened, 'k2', wideRows);
  verify(trace.activated, 'folder', [], activation);
  verify(trace.activatedFocus, 'folder', [], activation);
  verify(trace.pointerActivation, 'folder', [], [...activation, ...activation]);
  assert.equal(trace.middle.length, 3, profile);
  for (const [index, focus] of ['k1', 'k3', 'k1'].entries()) {
    verify(trace.middle[index], focus, middleRows);
  }
  for (const states of [trace.allDisabledDown, trace.allDisabledUp]) {
    assert.equal(states.length, 2, profile);
    for (const state of states) verify(state, 'k1', disabledRows);
  }
  verify(trace.disabledTab, 'After breadcrumbs');
  assert.equal(trace.disabledArrows.length, 2, profile);
  for (const state of [trace.disabledClick, ...trace.disabledArrows, trace.disabledResize]) verify(state, 'body');
  for (const state of [trace.disabledTab, trace.disabledClick, trace.disabledResize]) {
    const controls = state.inline.filter(row => row.kind !== 'current');
    assert(controls.some(row => row.kind === 'folder'), profile);
    assert(controls.some(row => row.kind === 'ancestor'), profile);
    assert(controls.every(row => row.disabled), profile);
  }
}

for (const path of nativePaths) {
  const {platform, folderKeyboard} = read(path);
  assert.deepEqual(Object.keys(folderKeyboard).sort(), profiles, 'native folder profiles');
  for (const [profile, trace] of Object.entries(browser.profiles)) {
    assert.deepEqual(folderKeyboard[profile], {
      first: trace.down.focus, last: trace.up.focus, resized: trace.resized.focus,
      reopened: trace.reopened.focus, pointer: [activation[0].value],
      skippedDown: trace.middle[1].focus, skippedUp: trace.middle[2].focus,
      disabledOptionIgnored: true, allDisabledIgnored: true, disabledGroupIgnored: true,
    }, profile);
  }
  console.log(JSON.stringify({path, platform, profiles: profiles.length}));
}
