// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkEntry, checkExitTransfer, checkStableFocus} from './compare-menu-motion-routing.mjs';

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

test('host focus stays on the field before and after an interrupted child disappears', () => {
  const exiting = {...root, exiting: true, opacity: 0.7};
  const both = [exiting, {...child, exiting: true}];
  const closed = {expanded: false, triggerFocused: false, actions: ['target'], hostFocused: false, panels: both};
  const commit = {...closed, at: 10, focus: 'Target'};
  const transfer = {...closed, at: 25, hostFocused: true, focus: 'Next field', panels: [exiting]};
  const settled = {...transfer, at: 100, panels: []};
  const trace = {side: 'right', events: [{type: 'action', key: 'target'}],
    marks: {entry: {at: 2, panels: [root, child]}, child: {at: 8, hit: 'Target'},
      commit, 'before-transfer': {...closed, at: 24, panels: [exiting]}, transfer, settled},
    frames: [transfer, settled, {...settled, at: 150}], final: {...settled, at: 201}};
  const check = (value, after = true) => checkExitTransfer(value, after, 'right', 'exit');
  check(trace);
  assert.throws(() => check(trace, false), /child visibility/);
  const early = structuredClone(trace);
  early.marks['before-transfer'].panels = both;
  early.marks.transfer.panels = both;
  check(early, false);
  for (const mutate of [
    t => { t.frames[1].hostFocused = false; },
    t => { t.frames[2].focus = 'Another field'; },
    t => { t.frames.pop(); },
    t => { t.marks.child.hit = 'Adjacent'; },
    t => { t.marks.entry.at = 9; },
    t => { t.frames[1].triggerFocused = true; },
    t => { t.marks['before-transfer'].panels = []; },
    t => { t.marks.transfer.at = 5; },
    t => { t.marks.transfer.panels = []; },
    t => { t.marks.transfer.panels = both; },
    t => { t.final.at = 150; },
    t => { t.events.push(t.events[0]); },
    t => { t.marks.commit.panels = [exiting]; },
    t => { t.final.panels = [exiting]; }
  ]) {
    const damaged = structuredClone(trace);
    mutate(damaged);
    assert.throws(() => check(damaged), assert.AssertionError);
  }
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
