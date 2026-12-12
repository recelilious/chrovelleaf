// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {checkNative} from './compare-menu-windows-capture.mjs';

function interrupted() {
  const levels = [true, true, true];
  const screen = [486, 327];
  const leaf = [454, 272];
  const shield = [317, 25];
  const focus = 'Grand last';
  const state = {levels, focus, screen, callbacks: [['open', true]]};
  const up = {type:'after-up', window:'menu', state:structuredClone(state)};
  return {
    name: 'lost-return', geometricReceiver: 'menu', screen, start: shield,
    ready: {levels, foreground: 'menu', targets: {leaf, shield}, bounds: [[], [], [364,184]]},
    before: {...state, capture: 'none'},
    up,
    settled: structuredClone(state),
    interruption: {capture: 'none'},
    input: [
      {type:'down', window:'menu', point:shield},
      {type:'capture-changed', target:'none', normalRelease:false, interrupted:true},
      {type:'capture-cancelled'},
      {type:'up', window:'menu', point:leaf, state:structuredClone(state)},
      up
    ]
  };
}

test('requires an actual mid-press capture loss and a single forwarded cancellation', () => {
  const trace = interrupted();
  checkNative(trace, true);
  trace.input[1].normalRelease = true;
  assert.throws(() => checkNative(trace, true), /interrupted WM_CAPTURECHANGED/);
  trace.input[1].normalRelease = false;
  trace.input.splice(2, 1);
  assert.throws(() => checkNative(trace, true), /forwarded exactly once/);
});

test('rejects a spurious command or a substituted release recipient', () => {
  const trace = interrupted();
  trace.settled.callbacks.push(['action', 'grand-last']);
  assert.throws(() => checkNative(trace, true), /settled callback order/);
  trace.settled.callbacks.pop();
  trace.input.find(event => event.type === 'up').window = 'peer';
  assert.throws(() => checkNative(trace, true), /one queued release/);
});
