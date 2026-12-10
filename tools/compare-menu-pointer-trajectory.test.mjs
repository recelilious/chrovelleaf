// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assertSettledBrowserFocus} from './compare-menu-pointer-trajectory.mjs';

const restored = {
  stableMs: 100,
  menuCount: 0,
  expanded: false,
  triggerId: 'trajectory-trigger',
  activeId: 'trajectory-trigger',
  activeTag: 'BUTTON',
  focus: 'Trajectory',
  triggerFocused: true,
};

test('accepts the same trigger after the last menu has closed and focus has settled', () => {
  assertSettledBrowserFocus(restored, 'keyboard activation');
});

test('rejects a missing settled sample and invalid focus stability measurements', () => {
  assert.throws(() => assertSettledBrowserFocus(undefined, 'keyboard activation'), /missing settled Chromium focus/);
  for (const stableMs of [undefined, 99, Infinity, '100']) {
    assert.throws(() => assertSettledBrowserFocus({...restored, stableMs}, 'keyboard activation'), /unstable Chromium focus/);
  }
});

test('rejects any remaining menu and an open trigger', () => {
  for (const open of [{menuCount: 1}, {expanded: true}]) {
    assert.throws(() => assertSettledBrowserFocus({...restored, ...open}, 'keyboard activation'), /settled Chromium focus/);
  }
});

test('rejects an exiting item or a different button with the same name', () => {
  for (const other of [
    {activeId: 'target', activeTag: 'DIV', focus: 'Target', triggerFocused: false},
    {activeId: 'other-trajectory', triggerFocused: false},
    {triggerFocused: false},
  ]) {
    assert.throws(() => assertSettledBrowserFocus({...restored, ...other}, 'pointer activation'), /settled Chromium focus/);
  }
});
