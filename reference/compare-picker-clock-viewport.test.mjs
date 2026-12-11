// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {comparePickerViewport} from './compare-picker-clock-viewport.mjs';

// Synthetic observations test the comparator. Platform claims use the recorded clients.
function captures() {
  const browser = {browser: '141.0.7390.37', upstream: {commit: '064154814f6de5cd96968947b982431f8e6ff605'},
    fixedTime: '2024-02-28T17:00:00Z', timezoneId: 'America/New_York', traces: {}};
  const native = {scale: 1, backend: 'winit-software', platform: 'windows', traces: {}};
  for (const [profile, height, y, placement, limit] of [
    ['range-room-below', 650, 48, 'bottom', 434],
    ['range-room-above', 650, 530, 'top', 434],
    ['range-no-flip', 650, 530, 'bottom', 68],
    ['range-overflow-below', 360, 145, 'bottom', 163],
    ['range-overflow-above', 375, 210, 'top', 190],
    ['single-overflow', 360, 145, 'bottom', 163],
  ]) {
    const range = profile.startsWith('range-');
    const names = range ? ['Start time', 'End time'] : ['Time'];
    const ref = browser.traces[profile] = {};
    const actual = native.traces[profile] = {};
    const anchor = {x: 32, y, width: 360, height: 32};
    function phase(name, focus = -1) {
      const open = name !== 'closed';
      const calendarError = name === 'error' || name === 'focusedError';
      const contentHeight = calendarError ? 434 : 392;
      const h = Math.min(contentHeight, limit);
      const top = placement === 'top' ? y - 8 - h : y + 40;
      const panel = {x: 32, y: top, width: 304, height: h};
      const visible = h === contentHeight || name === 'wheel' || focus >= 0;
      const edited = name === 'pointer' || name === 'wheelUp';
      const start = '2024-02-28T' + (edited ? '10:30' : name === 'error' ? '09:29' : '09:30') + ':00';
      const endEdited = name === 'wheelUp' || (name === 'pointer' && focus === 1);
      const value = range ? [start, endEdited ? '2024-02-29T16:45:00' : '2024-02-29T17:45:00'] : start;
      const state = {open, viewport: [720, height], placement, calendarError, value};
      const clocks = open ? names.map((label, i) => ({name: label, focus: focus === i, hit: visible})) : [];
      const reference = {...state, anchor: Object.values(anchor), panel: Object.values(panel), clocks,
        scroll: {offset: visible ? contentHeight - h : 0}, focus: open ? 'button' : 'trigger'};
      const tested = {...structuredClone(state), anchor: {...anchor}, panel, contentHeight,
        clocks: clocks.map(({name, focus}, i) => {
          const x = 48 + i * 140;
          const hour = {x, y: top + 18, width: 20, height: 30};
          return {name, visible, hour, minute: {...hour, x: x + 24}, focusPixels: focus ? 200 : 0,
            rect: visible ? {x, y: top + 4, width: 120, height: 52} : null, darkPixels: visible ? 80 : 0};
        })};
      if (name === 'pointer') {
        (ref.pointer ??= []).push(reference);
        (actual.pointer ??= []).push(tested);
      } else {
        ref[name] = reference;
        actual[name] = tested;
      }
    }
    for (const name of ['opened', 'error', 'repair', 'closed', 'reopened', 'wheel', 'wheelUp']) phase(name);
    for (const name of ['firstTab', 'focusedError', 'focusedRepair']) phase(name, 0);
    if (range) {
      phase('secondTab', 1);
      phase('firstBacktab', 0);
    }
    names.forEach((_, i) => phase('pointer', i));
  }
  return {browser, native};
}

test('all six viewport profiles retain their pointer and keyboard evidence', () => {
  const {browser, native} = captures();
  const {profiles} = comparePickerViewport(browser, native);
  assert.equal(Object.keys(profiles).length, 6);
  assert.equal(profiles['range-no-flip'].wheelTargets, 2);
  assert.equal(profiles['single-overflow'].wheelTargets, 1);
});

for (const [name, damage, reason] of [
  ['missing phase', n => delete n.focusedRepair, /native phases/],
  ['false viewport on both clients', (n, b) => { n.opened.viewport[1] = b.opened.viewport[1] = 360; }, /reference viewport/],
  ['renamed clock', n => { n.firstTab.clocks[0].name = 'End time'; }, /native clock order/],
  ['duplicate focus', n => { n.firstTab.clocks[1].focusPixels = 400; }, /painted native focus/],
  ['lost reverse focus', n => { n.firstBacktab.clocks[0].focusPixels = 0; }, /painted native focus/],
  ['invalid wheel target', n => { n.wheel.clocks[1].hour.width = -1; }, /segments/],
  ['clipped minute', n => { n.secondTab.clocks[1].minute.y = -5; }, /segments/],
  ['wrong visibility', n => { n.reopened.clocks[1].visible = true; }, /visible bounds/],
  ['missing pointer clock', n => n.pointer[0].clocks.pop(), /native clock order/],
  ['extra browser hit', (_, b) => b.pointer.push(b.pointer[1]), /Chromium pointer count/],
  ['missing browser focus', (_, b) => { b.pointer[1].clocks[1].focus = false; }, /Chromium focus owner/],
  ['invisible pointer edit', n => { n.pointer[1].clocks[1].darkPixels = 0; }, /rendered text/],
  ['missing values on both clients', (n, b) => { delete n.opened.value; delete b.opened.value; }, /fixture value/],
  ['unchanged endpoint on both clients', (n, b) => {
    for (const t of [n, b]) t.pointer[1].value = t.pointer[0].value;
  }, /edited endpoint/],
]) {
  test('rejects ' + name, () => {
    const {browser, native} = captures();
    damage(native.traces['range-no-flip'], browser.traces['range-no-flip']);
    assert.throws(() => comparePickerViewport(browser, native), reason);
  });
}
