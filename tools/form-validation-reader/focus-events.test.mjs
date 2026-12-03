// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import test from 'node:test';
import {focusForEditor, requireCurrentFocus} from './focus-events.mjs';

const title = [42, 1, 5];
const notes = [42, 1, 6];
const phase = {from: 1000, to: 2100, step: 'first-invalid', provider: {focus: 'Title', title: {runtimeId: title}}};
const settled = {valid: false, description: 'Escribe un título.'};
const focus = {
  event: 'focus', ms: 1025, sampledMs: 1027, name: 'Title', runtimeId: title,
  cachedValid: false, cachedDescription: settled.description, currentValid: false, currentDescription: settled.description,
};

test('uses fresh event state and the same editor identity', () => {
  assert.equal(focusForEditor([focus], phase, 'title'), focus);
  requireCurrentFocus(focus, settled, phase.step);
});

test('rejects a stale focus cache even with correct live getters and settled validity', () => {
  for (const stale of [{cachedValid: true}, {cachedDescription: 'Shown in your library.'}]) {
    assert.throws(() => requireCurrentFocus({...focus, ...stale}, settled, phase.step), /cached UIA focus/);
  }
});

test('rejects a wrong editor, recycled name, prior action or late getter', () => {
  const recycledName = {...focus, runtimeId: notes};
  assert.throws(() => focusForEditor([recycledName], phase, 'title'), /different editor runtime ID/);
  for (const bad of [{name: 'Notes'}, {ms: phase.from - 1}, {ms: phase.to}]) {
    assert.throws(() => focusForEditor([{...focus, ...bad}], phase, 'title'), /one fresh editor focus/);
  }
  assert.throws(() => focusForEditor([{...focus, sampledMs: phase.to}], phase, 'title'), /live UIA getters fell outside/);
});
