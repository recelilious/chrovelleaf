// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {checkTrace} from './compare-menu-child-release.mjs';

function child(path = 'child') {
  const live = {open: true, child: true, focus: 'Child first', events: [['open', true]],
    painted: true, childPainted: true, childOpacity: 1, exiting: false, host: [], ms: 80};
  const closes = path !== 'branch';
  const up = {...live, open: !closes, child: !closes, exiting: closes, ms: 100,
    events: [...live.events, ...(path === 'child' ? [['action', 'child-last']] : []),
      ...(closes ? [['open', false]] : [])]};
  return {
    targets: {start: [40, 20], end: path === 'branch' ? [200, 150] : [390, 180],
      parent: [180, 90, 160, 128], child: [338, 135, 160, 96]},
    states: {ready: live, down: {...live, ms: 85}, move: {...live, ms: 92}, up, frame: {...up, ms: 120},
      settled: {...up, painted: !closes, childPainted: !closes, focus: closes ? 'trigger' : live.focus, ms: 440}}
  };
}

const check = (trace, path = 'child') => checkTrace(trace, path, false, path);

test('compares an enabled child, a disabled child and the already open branch', () => {
  for (const path of ['child', 'child-disabled', 'branch']) {
    assert.doesNotThrow(() => check(child(path), path));
  }
});

test('rejects a branch closing before the release', () => {
  const trace = child();
  trace.states.move.child = false;
  assert.throws(() => check(trace), /move child state/);
});

test('rejects a root action substituted for the released child', () => {
  const trace = child();
  trace.states.frame.events = [['open', true], ['action', 'alpha'], ['open', false]];
  assert.throws(() => check(trace), /frame callback order/);
});

test('rejects an action on a disabled child', () => {
  const trace = child('child-disabled');
  trace.states.up.events = [['open', true], ['action', 'child-disabled'], ['open', false]];
  assert.throws(() => check(trace, 'child-disabled'), /up callback order/);
});

test('rejects focus moving to the parent branch while the child still paints', () => {
  const trace = child();
  trace.states.frame.focus = 'Branch';
  assert.throws(() => check(trace), /first frame actual focus/);
});

test('rejects a leaked host click or an out-of-panel release', () => {
  const leaked = child();
  leaked.states.settled.host = ['before'];
  assert.throws(() => check(leaked), /settled consumed host click/);
  const invalid = child();
  invalid.targets.end = [85, 64];
  assert.throws(() => check(invalid), /destination in child/);
});
