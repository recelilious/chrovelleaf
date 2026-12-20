// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkIntegratedChromium, checkTabOriginMarker, checkTabOriginReceipt, checkTabWinit,
  tabBlurFrames, tabEvidenceDigest} from './compare-numberfield-tab-after-blur.mjs';

test('independent browser runs preserve trusted targets, key order and paint', () => {
  const row = {phase: 'normal/forward/press', sampledAtMs: 123, input: 'SendInput Tab', foreground: true,
    provider: {name: 'After amount', role: 'ControlType.Button', enabled: true, focused: true, process: 8},
    state: {focus: 'after', documentFocused: true, browserFocusVisible: false, draft: '3', value: 3,
      disabled: false, changes: [], ring: 0, border: [218, 218, 218],
      browserFocusEvents: [{type: 'keydown', target: 'react-aria172-_r_0_', key: 'Tab', trusted: true},
        {type: 'focus', target: 'after-amount', key: null, trusted: true}]}};
  const next = structuredClone(row);
  next.sampledAtMs++;
  next.provider.process++;
  next.state.browserFocusEvents[0].target = 'react-aria875-_r_0_';
  const reference = tabEvidenceDigest([row]);
  assert.equal(tabEvidenceDigest([next]), reference);
  assert.throws(() => tabEvidenceDigest([row, next]), /consistent React Aria session/);
  for (const change of [state => state.ring++, state => state.browserFocusEvents.reverse(),
    state => state.browserFocusEvents[0].trusted = false, state => state.browserFocusEvents[0].target = 'react-aria172-_r_6_']) {
    const invalid = structuredClone(row);
    change(invalid.state);
    assert.notEqual(tabEvidenceDigest([invalid]), reference);
  }
});

test('stock-integrated requires a native opt-in bound to the observed process', () => {
  const windows = {profile: 'stock', windowInput: true, tabOrigin: true};
  const projected = {profile: 'stock', window_input: true, tab_origin: true};
  checkTabOriginReceipt('stock-integrated', windows, false);
  checkTabOriginReceipt('stock-integrated', projected, true);
  checkTabOriginMarker({pid: 42, enabled: true}, 42, 42);
  assert.throws(() => checkTabOriginReceipt('stock-integrated', {...windows, tabOrigin: undefined}, false), /opt-in/);
  assert.throws(() => checkTabOriginReceipt('stock-integrated', {...projected, profile: 'extended'}, true), /stock fixture/);
  assert.throws(() => checkTabOriginReceipt('stock', windows, false), /use stock-integrated/);
  assert.throws(() => checkTabOriginMarker(undefined, 42, 42), /marker and PID/);
  assert.throws(() => checkTabOriginMarker({pid: 43, enabled: true}, 42, 42), /marker and PID/);
  assert.throws(() => checkTabOriginMarker({pid: 42, enabled: 'true'}, 42, 42), /marker and PID/);
  assert.throws(() => checkTabOriginMarker({pid: 42, enabled: true}, 42, 43), /live fixture PID/);
});

function recordedTraversal() {
  const log = [];
  const rows = [];
  const deliver = (key, state) => log.push(`KeyboardInput { physical_key: Code(${key}), state: ${state}, repeat: false, is_synthetic: false }`);
  const down = reverse => {
    if (reverse) deliver('ShiftLeft', 'Pressed');
    deliver('Tab', 'Pressed');
  };
  const up = reverse => {
    deliver('Tab', 'Released');
    if (reverse) deliver('ShiftLeft', 'Released');
  };
  for (const {direction, phase, id} of tabBlurFrames(false)) {
    if (phase === 'entry') { down(false); up(false); }
    if (phase === 'return') { down(direction === 'forward'); up(direction === 'forward'); }
    if (phase === 'press') down(direction === 'reverse');
    if (phase === 'release') up(direction === 'reverse');
    rows.push({phase: id, winit_lines: log.length});
  }
  return {log, rows};
}

test('strict replay requires real held and released Tab edges within the sampled rows', () => {
  const {log, rows} = recordedTraversal();
  checkTabWinit(log.join('\n'), false, rows);

  const early = structuredClone(rows);
  const press = early.findIndex(row => row.phase === 'normal/reverse/press');
  early[press].winit_lines = early[press + 1].winit_lines;
  assert.throws(() => checkTabWinit(log.join('\n'), false, early), /normal\/reverse\/press native key edges before sample/);

  const missing = structuredClone(rows);
  missing[press].winit_lines = undefined;
  assert.throws(() => checkTabWinit(log.join('\n'), false, missing), /native trace offset/);

  const synthetic = [...log];
  synthetic[0] = synthetic[0].replace('is_synthetic: false', 'is_synthetic: true');
  assert.throws(() => checkTabWinit(synthetic.join('\n'), false, rows), /delivered native Tab and Shift key edges/);
});

test('only the four established host-clear frames may differ from Chromium', () => {
  const browser = [{phase: 'normal/forward/press', state: {focus: 'after', ring: 0, border: [218]}}];
  const native = structuredClone(browser);
  for (const phase of ['press', 'release']) {
    browser.push({phase: `host-clear/forward/${phase}`, state: {focus: 'last', ring: 0, border: [218]}});
    native.push({phase: `host-clear/forward/${phase}`, state: {focus: 'first', ring: 0, border: [218]}});
  }
  for (const phase of ['press', 'release']) {
    browser.push({phase: `host-clear/reverse/${phase}`, state: {focus: 'editor', ring: 2, border: [19]}});
    native.push({phase: `host-clear/reverse/${phase}`, state: {focus: 'last', ring: 0, border: [218]}});
  }
  checkIntegratedChromium(native, browser);
  const missing = native.slice(0, -1);
  assert.throws(() => checkIntegratedChromium(missing, browser), /four host-clear frames/);
  native[0].state.focus = 'last';
  assert.throws(() => checkIntegratedChromium(native, browser), /unexpected Chromium difference/);
});
