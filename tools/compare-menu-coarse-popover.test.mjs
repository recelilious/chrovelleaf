// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyProfile, verifyReport, verifyTouchInput} from './compare-menu-coarse-popover.mjs';

const rect = (x, y, width, height) => ({x, y, width, height});
const input = phase => [{layer:'slint', type:phase, source:'directed-touch'}];

function profile() {
  const taps = ['trigger', 'more', 'disabled', 'pdf', 'trigger', 'export', 'trigger', 'outside'];
  const callbacks = [
    [['open', true]], [], [], [['action', 'pdf'], ['open', false]],
    [['open', true]], [['action', 'export'], ['open', false]], [['open', true]], [['open', false]],
  ];
  const anchor = rect(24, 24, 90.5, 40);
  const root = [{bounds:rect(24, 72, 114, 96)}];
  const child = [...root, {bounds:rect(128, 112, 114, 96)}];
  const branch = [{name:'More', bounds:rect(32, 120, 98, 40), enabled:true}];
  const rows = [...branch, {name:'SVG', enabled:false}, {name:'PDF', enabled:true}];
  const expanded = [root, child, child, [], root, [], root, []];
  const events = [];
  const sample = (phase, panels) => ({events:[...events], anchor, panels, input:input(phase),
    open:panels.length > 0, rows:panels.length > 1 ? rows : branch,
    focus:panels.length > 0 ? 'menu:Actions' : 'trigger'});
  let before = [];
  const steps = taps.map((tap, index) => {
    const down = sample('down', before);
    before = expanded[index];
    events.push(...callbacks[index]);
    return {tap, holdMs:tap === 'more' ? 300 : 35, down, up:sample('up', before)};
  });
  return {width:320, height:480, edge:'top', control:'menu-trigger',
    environment:{viewport:[320, 480], dpr:1, coarse:true}, steps};
}

test('accepts one complete touch route and rejects an incomplete matrix', () => {
  const fixture = profile();
  assert.deepEqual(verifyProfile(fixture, 'directed-touch'), {promotedMouse:0});
  assert.throws(() => verifyReport({menuCoarsePopover:[fixture]}, 'directed-touch'), /12-profile matrix/);
});

test('rejects opening a submenu during the held contact or transferring focus on touch down', () => {
  const early = profile();
  early.steps[1].down.panels = early.steps[1].up.panels;
  assert.throws(() => verifyProfile(early, 'directed-touch'), /previous panel depth/);
  const stolen = profile();
  stolen.steps[3].down.focus = 'menu:More';
  assert.throws(() => verifyProfile(stolen, 'directed-touch'), /preserves menu focus until release/);
});

test('rejects enabled disabled commands and repeated activation', () => {
  const fixture = profile();
  fixture.steps[1].up.rows.find(row => row.name === 'SVG').enabled = true;
  assert.throws(() => verifyProfile(fixture, 'directed-touch'), /disabled child remains/);
  const duplicate = profile();
  duplicate.steps[3].up.events.splice(2, 0, ['action', 'pdf']);
  assert.throws(() => verifyProfile(duplicate, 'directed-touch'), /command identity, order and close count/);
});

test('distinguishes the winit touch contact from Win32 mouse promotion', () => {
  const win32 = {layer:'win32', type:'pointer-down', device:4, origin:2};
  const promoted = {layer:'win32', type:'mouse-down', promotedTouch:true};
  const touch = {layer:'winit', type:'down', source:'touch', id:11};
  assert.equal(verifyTouchInput([win32, promoted, touch], 'windows-touch', 'down'), 11);
  assert.throws(() => verifyTouchInput([win32, promoted], 'windows-touch', 'down'), /One winit contact edge/);
  assert.throws(() => verifyTouchInput([win32, touch, {layer:'winit', type:'down', source:'mouse'}],
    'windows-touch', 'down'), /One winit contact edge/);
});
