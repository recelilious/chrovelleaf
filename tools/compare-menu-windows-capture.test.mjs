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
  const state = {levels, focus, screen, callbacks: [['open', true]],
    open: true, child: true, exiting: false, paint: [1, 1, 1]};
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
      {type:'up', window:'menu', point:leaf, state:structuredClone(state)},
      up
    ]
  };
}

test('requires an actual mid-press capture loss before release', () => {
  const trace = interrupted();
  checkNative(trace, true);
  trace.input[1].normalRelease = true;
  assert.throws(() => checkNative(trace, true), /interrupted WM_CAPTURECHANGED/);
  trace.input[1].normalRelease = false;
  const [transition] = trace.input.splice(1, 1);
  trace.input.push(transition);
  assert.throws(() => checkNative(trace, true), /capture interrupted before release/);
});

test('rejects a spurious command or a substituted release recipient', () => {
  const trace = interrupted();
  trace.settled.callbacks.push(['action', 'grand-last']);
  assert.throws(() => checkNative(trace, true), /settled callback order/);
  trace.settled.callbacks.pop();
  trace.input.find(event => event.type === 'up').window = 'peer';
  assert.throws(() => checkNative(trace, true), /one queued release/);
});

test('a command closes logically during retained paint and releases its providers on settle', () => {
  const trace = interrupted();
  const callbacks = [['open', true], ['action', 'grand-last'], ['open', false]];
  Object.assign(trace.up.state, {open:false, child:false, exiting:true, paint:[0.9, 0.9, 0.9], callbacks});
  Object.assign(trace.settled, {open:false, child:false, paint:[null, null, null],
    levels:[false, false, false], focus:'trigger', callbacks});
  checkNative(trace, false);
  trace.up.state.open = true;
  assert.throws(() => checkNative(trace, false), /immediate release logical path/);
  trace.up.state.open = false;
  trace.up.state.levels[1] = false;
  assert.throws(() => checkNative(trace, false), /enabled providers/);
  trace.up.state.levels[1] = true;
  trace.settled.levels[0] = true;
  trace.settled.paint[0] = 0;
  assert.throws(() => checkNative(trace, false), /native settled levels/);
});
