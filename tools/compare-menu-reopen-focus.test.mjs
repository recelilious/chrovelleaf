// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkDeferredKeys, checkNativeOpening, checkStableObservation} from './compare-menu-reopen-focus.mjs';

const idle = {focus: 'menu', activeKey: null, open: true, actions: ['bravo']};

test('press and context reopen with real menu focus and no active row', () => {
  for (const mode of ['press', 'context']) {
    checkNativeOpening(idle, mode, ['bravo'], mode);
    assert.throws(() => checkNativeOpening({...idle, focus: 'window'}, mode, ['bravo'], mode), /actual focus/);
    assert.throws(() => checkNativeOpening({...idle, activeKey: 'alpha'}, mode, ['bravo'], mode), /semantic active row/);
  }
});

test('long press requires its first row and rejects an action on reopen', () => {
  const opened = {...idle, focus: 'Alpha', activeKey: 'alpha'};
  checkNativeOpening(opened, 'long-press', ['bravo'], 'hold');
  assert.throws(() => checkNativeOpening(idle, 'long-press', ['bravo'], 'hold'), /actual focus/);
  assert.throws(() => checkNativeOpening({...opened, actions: ['bravo', 'alpha']}, 'long-press', ['bravo'], 'hold'), /actions/);
});

test('requires sustained focus evidence and rejects a stale trigger restoration', () => {
  const host = {focus: 'after', open: false, actions: ['bravo']};
  const trace = {marks: {settled: {...host, at: 100}, stable: {...host, at: 205}},
    frames: [{...host, at: 124}, {...host, at: 173}]};
  checkStableObservation(trace, 'host');
  assert.throws(() => checkStableObservation({...trace, frames: [trace.frames[0]]}, 'host'), /sustained focus samples/);
  trace.frames[1].focus = 'trigger';
  assert.throws(() => checkStableObservation(trace, 'host'), /actual focus/);
});

test('an interrupted reopen keeps the popup open and consumes a host shortcut until recovery', () => {
  const trace = {
    marks: {reopened: {...idle, at: 20}, F2: {...idle, at: 23}, stable: {...idle, at: 160}},
    events: [],
  };
  checkDeferredKeys(trace, 'shortcut', false, 'resume');
  trace.events.push({type: 'host-keydown', at: 22, key: 'F2'});
  assert.throws(() => checkDeferredKeys(trace, 'shortcut', false, 'resume'), /no host shortcut dispatch/);
});
