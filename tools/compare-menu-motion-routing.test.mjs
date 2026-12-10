// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkEntry, checkStableFocus} from './compare-menu-motion-routing.mjs';

const root = {role: 'root', opacity: 1, exiting: false, bounds: {x: 30, y: 60, width: 180, height: 120}};
const child = {role: 'child', opacity: 0.4, exiting: false, bounds: {x: 204, y: 60, width: 180, height: 120}};

test('requires real partial opacity in the entering child on the resolved side', () => {
  assert.equal(checkEntry({panels: [root, child]}, 'right', 'entry'), child);
  for (const panels of [[root], [root, {...child, opacity: 1}], [root, {...child, opacity: 0}],
    [root, {...child, exiting: true}]]) {
    assert.throws(() => checkEntry({panels}, 'right', 'entry'), /partial mounted entry/);
  }
  assert.throws(() => checkEntry({panels: [root, child]}, 'left', 'entry'), /physical side/);
});

const held = {at: 200, triggerFocused: true, focus: 'trajectory-trigger', panels: [], expanded: false};
const watching = sample => ({marks: {settled: sample}, frames: [{...sample, at: 224}, {...sample, at: 277}],
  final: {...sample, at: 301}});

test('requires multiple samples across the whole settled-focus observation', () => {
  checkStableFocus(watching(held), true, 'restore');
  const trace = watching(held);
  trace.frames.pop();
  assert.throws(() => checkStableFocus(trace, true, 'restore'), /continuous settled-focus record/);
  const short = watching(held);
  short.final.at = 299;
  assert.throws(() => checkStableFocus(short, true, 'restore'), /continuous settled-focus record/);
});

test('rejects focus on a closing panel or on a different trigger during the settled window', () => {
  const trace = watching(held);
  trace.frames[0].panels = [root];
  assert.throws(() => checkStableFocus(trace, true, 'restore'), /panels must finish/);
  const wrong = watching(held);
  wrong.frames[0].focus = 'other-trigger';
  assert.throws(() => checkStableFocus(wrong, true, 'restore'), /original trigger identity/);
});

test('rejects delayed restoration that takes focus from a reopened menu', () => {
  const reopened = watching({...held, expanded: true, triggerFocused: false, panels: [root], focus: 'Travel'});
  checkStableFocus(reopened, false, 'reopen');
  reopened.frames[1].triggerFocused = true;
  assert.throws(() => checkStableFocus(reopened, false, 'reopen'), /settled trigger focus/);
});
