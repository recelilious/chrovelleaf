// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {checkTrace, verify} from './compare-menu-deep-drag.mjs';

const chromium = {browser: true};

function enabledLeaf() {
  const expected = [['open', true], ['action', 'grand-last'], ['open', false]];
  const bounds = [
    {x: 24, y: 88, width: 180, height: 144}, {x: 194, y: 152, width: 180, height: 112},
    {x: 364, y: 184, width: 180, height: 112}
  ];
  const names = ['prepared', 'ready', 'down', 'root', 'child', 'before-up', 'up', 'frame', 'settled'];
  const marks = Object.fromEntries(names.map((name, index) => {
    const open = index < 6;
    return [name, {
      ms: index, open, levels: [open,open,open], events: structuredClone(open ? [expected[0]] : expected),
      paint: index === 8 ? [null,null,null] : [1,1,1], bounds: structuredClone(bounds),
      focus: index === 8 ? 'trigger' : index >= 5 ? 'Grand last' : 'Grand first'
    }];
  }));
  return {
    marks, start: [317,25], end: [454,272], targetLabel: 'Grand last', host: [],
    input: [
      {type:'pointerdown', buttons:1, point:[317,25], hit:'', ms:2},
      {type:'pointermove', buttons:1, point:[114,176], ms:3},
      {type:'pointermove', buttons:1, point:[284,208], ms:4},
      {type:'pointermove', buttons:1, point:[454,272], ms:5},
      {type:'pointerup', buttons:0, point:[454,272], hit:'Grand last', ms:6}
    ]
  };
}

test('rejects a retargeted, missing, duplicated or reordered command', () => {
  checkTrace(enabledLeaf(), 'right', 'leaf', chromium);
  for (const callbacks of [
    [['open', true], ['action', 'alpha'], ['open', false]],
    [['open', true], ['open', false]],
    [['open', true], ['action', 'grand-last'], ['action', 'grand-last'], ['open', false]],
    [['open', true], ['open', false], ['action', 'grand-last']]
  ]) {
    const trace = enabledLeaf();
    trace.marks.up.events = callbacks;
    assert.throws(() => checkTrace(trace, 'right', 'leaf', chromium), /ordered callbacks/);
  }
});

test('rejects substituted focus, a blocked release and a skipped pane', () => {
  const trace = enabledLeaf();
  trace.marks.settled.focus = 'Grand last';
  assert.throws(() => checkTrace(trace, 'right', 'leaf', chromium), /settled exit/);
  trace.marks.settled.focus = 'trigger';
  trace.marks.settled.paint[1] = 0.25;
  assert.throws(() => checkTrace(trace, 'right', 'leaf', chromium), /actual paint/);
  trace.marks.settled.paint[1] = null;
  trace.input.at(-1).hit = '';
  assert.throws(() => checkTrace(trace, 'right', 'leaf', chromium), /release receiver/);
  trace.input.at(-1).hit = 'Grand last';
  trace.input.splice(2, 1);
  assert.throws(() => checkTrace(trace, 'right', 'leaf', chromium), /traversed pane/);
});

test('reduced motion records the settings and checks distinct browser and native exit timing', () => {
  assert.throws(() => verify({}, true, true), /recorded motion setting/);
  assert.throws(() => verify({deepDragMotion: 'reduce'}, false, false), /recorded motion setting/);
  assert.throws(() => verify({
    platform: 'windows', backend: 'winit/software', input: 'in-window directed Slint WindowEvent',
    deepDragMotion: 'reduce', windowActive: false
  }, false, true), /active native window/);
  const browser = enabledLeaf();
  checkTrace(browser, 'right', 'leaf', {browser: true, reduced: true});
  browser.marks.frame.paint = [null,null,null];
  assert.throws(() => checkTrace(browser, 'right', 'leaf', {browser: true, reduced: true}),
    /still paints its exit/);

  const native = enabledLeaf();
  for (const mark of Object.values(native.marks)) {
    mark.bounds = mark.bounds.map(box => [box.x,box.y,box.width,box.height]);
  }
  for (const mark of [native.marks.up, native.marks.frame]) {
    mark.focus = 'trigger';
    mark.paint = [null,null,null];
  }
  checkTrace(native, 'right', 'leaf', {browser: false, reduced: true});
  assert.throws(() => checkTrace(native, 'right', 'leaf', {browser: false}),
    /focus immediately after release/);
  native.marks.frame.paint[0] = 0.9;
  assert.throws(() => checkTrace(native, 'right', 'leaf', {browser: false, reduced: true}),
    /reduced motion snaps paint/);
});
