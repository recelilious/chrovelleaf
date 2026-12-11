// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {checkTrace, checkMatrix} from './compare-menu-outside.mjs';

function trace(path = 'outside', {secondary = false, stays = false} = {}) {
  const marks = ['ready', 'down', 'up', ...(path === 'exit-host' ? ['second'] : []), 'during', 'settled'];
  return Object.fromEntries(marks.map((mark, index) => {
    const open = stays || index < (secondary ? 1 : 2);
    const painted = open || mark !== 'settled';
    const host = path === 'exit-host' && index >= 3;
    const events = [['open', true]];
    if (!open && path === 'enter-row') events.push(['action', 'alpha']);
    if (!open) events.push(['open', false]);
    let focus = painted ? 'Bravo' : 'trigger';
    if (path === 'nested' && painted) focus = open ? 'Child first' : 'Branch';
    if (path === 'leave-row' && index > 0) focus = 'Alpha';
    if (host || path === 'host-focused' || (path === 'callback' && !open)) focus = 'after';
    return [mark, {
      ms: 10 * index, open, painted, exiting: !open && painted, focus, events,
      opacity: open ? 1 : painted ? 0.4 : 0, host: host ? ['after'] : [],
      child: path === 'nested' && open,
      callbackBefore: path === 'callback' && !open ? 'Bravo' : null,
      callbackFocus: path === 'callback' && !open ? 'after' : null
    }];
  }));
}

const mutations = [
  ['early trigger focus', 'outside', s => { s.up.focus = 'trigger'; }],
  ['premature dismissal', 'outside', s => { s.down.open = false; }],
  ['partial paint lost', 'outside', s => { s.during.opacity = 0; }],
  ['missing action', 'enter-row', s => { s.up.events.splice(1, 1); }],
  ['duplicate action', 'enter-row', s => { s.up.events.splice(1, 0, ['action', 'alpha']); }],
  ['action after close', 'enter-row', s => { s.up.events.reverse(); }],
  ['disabled activation', 'enter-disabled', s => { s.up.events.splice(1, 0, ['action', 'blocked']); }],
  ['hit inside padding', 'enter-padding', s => { s.up.events.splice(1, 0, ['action', 'alpha']); }],
  ['press leaks through shield', 'outside', s => { s.up.host = ['before']; }],
  ['second click lost', 'exit-host', s => { s.second.host = []; }],
  ['retained child', 'nested', s => { s.during.child = true; }],
  ['callback override lost', 'callback', s => { s.settled.focus = 'trigger'; }],
  ['focus stolen before callback', 'callback', s => { s.up.callbackBefore = 'trigger'; }],
  ['prior host transfer lost', 'host-focused', s => { s.up.focus = 'trigger'; }],
  ['reversed time', 'outside', s => { s.up.ms = 0; }],
  ['missing mark', 'outside', s => { delete s.down; }]
];
for (const [name, path, mutate] of mutations) {
  test('reject ' + name, () => {
    const states = trace(path);
    checkTrace(states, 'press', path);
    mutate(states);
    assert.throws(() => checkTrace(states, 'press', path), assert.AssertionError);
  });
}

test('only context secondary down closes the popup', () => {
  const states = trace('secondary', {secondary: true});
  checkTrace(states, 'context', 'secondary');
  assert.throws(() => checkTrace(states, 'press', 'secondary'), assert.AssertionError);
  checkTrace(trace('secondary', {stays: true}), 'keyboard', 'secondary');
});

test('dragging out and pressing a disabled row leave the menu open', () => {
  for (const path of ['leave-row', 'disabled']) {
    const states = trace(path, {stays: true});
    checkTrace(states, 'press', path);
    states.up.events.push(['open', false]);
    assert.throws(() => checkTrace(states, 'press', path), assert.AssertionError);
  }
});

test('the reference may transfer focus to body without giving the host a click', () => {
  const states = trace();
  for (const mark of ['down', 'up', 'during']) states[mark].focus = 'body';
  checkTrace(states, 'press', 'outside', true);
  assert.throws(() => checkTrace(states, 'press', 'outside'), assert.AssertionError);
  states.down.host.push('before');
  assert.throws(() => checkTrace(states, 'press', 'outside', true), assert.AssertionError);
});

test('reject incomplete or unpinned reports', () => {
  assert.throws(() => checkMatrix({platform: 'linux', backend: 'winit/software', outside: {}}, false), /trigger modes/);
  assert.throws(() => checkMatrix({upstream: {}}, true), /locked Spectrum/);
});
