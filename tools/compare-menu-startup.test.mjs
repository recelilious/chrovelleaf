// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {comparePress, firstFrameOrder} from './compare-menu-startup.mjs';

const window = 'configured xdg_toplevel wl_surface#3 committed wl_shm buffer wl_buffer#5; compositor frame callback wl_callback#7 done';
const log = `menu-startup startup press
menu-startup startup escape
wl_compositor#1.create_surface(new id wl_surface#3)
xdg_wm_base#2.get_xdg_surface(new id xdg_surface#4, wl_surface#3)
xdg_surface#4.get_toplevel(new id xdg_toplevel#6)
wl_surface#3.commit()
xdg_surface#4.ack_configure(10)
wl_shm_pool#8.create_buffer(new id wl_buffer#5, 0, 640, 420, 2560, 1)
wl_surface#3.frame(new id wl_callback#7)
wl_surface#3.attach(wl_buffer#5, 0, 0)
wl_surface#3.commit()
menu-startup startup hidden
wl_callback#7.done(42)
menu-startup mapped press
menu-startup mapped escape
menu-startup mapped hidden
menu-startup complete`;

test('ignores the empty initial commit and distinguishes a later callback', () => {
  assert.deepEqual(firstFrameOrder(log, window), {
    press: 'before-surface', escape: 'before-surface', hidden: 'before-callback'
  });
  const late = log.replace('menu-startup startup escape\n', '')
    .replace('menu-startup startup hidden', 'menu-startup startup escape\nmenu-startup startup hidden');
  assert.equal(firstFrameOrder(late, window).escape, 'before-callback');
});

test('rejects an unrelated surface, attachment, callback or missing marker', () => {
  for (const [before, after] of [
    ['wl_surface#3.attach', 'wl_surface#9.attach'],
    ['wl_buffer#5, 0, 0', 'wl_buffer#9, 0, 0'],
    ['wl_callback#7.done', 'wl_callback#8.done'],
    ['menu-startup startup escape', ''],
    ['menu-startup startup hidden', 'menu-startup startup escape'],
    ['xdg_surface#4.ack_configure', 'xdg_surface#8.ack_configure']
  ]) assert.throws(() => firstFrameOrder(log.replace(before, after), window));
});

test('rejects a callback for a later commit and a second press before mapping', () => {
  const reused = log.replace('wl_callback#7.done', 'wl_surface#3.frame(new id wl_callback#7)\nwl_callback#7.done');
  assert.throws(() => firstFrameOrder(reused, window), /reused/);
  const premature = log.replace('wl_callback#7.done(42)\nmenu-startup mapped press',
    'menu-startup mapped press\nwl_callback#7.done(42)');
  assert.throws(() => firstFrameOrder(premature, window), /straddle/);
});

function trace(opacity) {
  const ready = {ms: 10, focus: 'menu', open: true, child: false, events: [['open', true]],
    painted: true, exiting: false, opacity};
  const first = {...ready, ms: 11, open: false, exiting: true, events: [...ready.events, ['open', false]]};
  const settled = {...first, ms: 215, painted: false, exiting: false, focus: 'trigger', opacity: 0};
  return {states: {ready, first, settled}, keys: [
    {...ready, type: 'keydown', repeat: false}, {...first, type: 'keyup', repeat: false}
  ], frames: [{...first, ms: 12, opacity: opacity / 2}, {...settled}]};
}

test('keeps full entry and sampling gaps confined to the startup diagnostic', () => {
  assert.equal(comparePress(trace(1), true).opacity, 1);
  assert.throws(() => comparePress(trace(1), false), /partial entry/);
  const early = trace(0.1);
  assert.equal(comparePress(early, true).maxSampleGapMs, 203);
  assert.throws(() => comparePress(early, false), /reversal took/);
  early.frames[1].ms = 32;
  assert.equal(comparePress(early, false).hiddenMs, 22);
  early.frames[1].focus = 'menu';
  assert.throws(() => comparePress(early, true), /focus restored/);
});
