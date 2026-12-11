// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {checkMatrix, checkTrace} from './compare-menu-tab-cycle.mjs';

function fresh(browser) {
  const open = {
    open: true, child: false, painted: true, exiting: false, opacity: 1,
    focus: 'menu', activeKey: null, focusedPanel: 'Commands', tabStop: null, actions: []
  };
  const closed = {
    ...open, open: false, painted: false, opacity: 0, focus: 'trigger', focusedPanel: null
  };
  const states = Object.fromEntries(['open', 'forward', 'reverse', 'repeat-forward', 'repeat-reverse']
    .map(mark => [mark, structuredClone(open)]));
  states.escape = structuredClone(closed);
  states.settled = closed;
  const keys = [
    ['keydown', false, false], ['keyup', false, false],
    ['keydown', true, false], ['keyup', true, false],
    ['keydown', false, false], ['keydown', false, true], ['keyup', false, false],
    ['keydown', true, false], ['keydown', true, true], ['keyup', true, false]
  ];
  const keyEvents = keys.flatMap(([kind, shift, repeat]) => [
    ['capture', kind, 'Tab', shift, repeat], ['bubble', kind, 'Tab', shift, repeat, false]
  ]);
  return {states, hostEvents: [], ...(browser ? {keyEvents} : {})};
}

const run = (trace, browser = false) => checkTrace(trace, 'press', 'fresh', browser, 'press fresh');

test('checks a complete fresh path on both clients', () => {
  assert.doesNotThrow(() => run(fresh(false)));
  assert.doesNotThrow(() => run(fresh(true), true));
});

test('rejects a focus jump even if the popup remains open', () => {
  const trace = fresh(false);
  trace.states.reverse.focus = 'after';
  assert.throws(() => run(trace), /reverse actual focus/);
});

test('rejects an extra action after repeated Tab', () => {
  const trace = fresh(false);
  trace.states['repeat-forward'].actions = ['alpha'];
  assert.throws(() => run(trace), /repeat-forward actions/);
});

test('rejects a host dispatch while the popup keeps focus', () => {
  const trace = fresh(false);
  trace.hostEvents.push(['keydown', false, false]);
  assert.throws(() => run(trace), /host dispatch/);
});

test('rejects a missing browser key repeat', () => {
  const trace = fresh(true);
  trace.keyEvents = trace.keyEvents.filter(event => !event[4]);
  assert.throws(() => run(trace, true), /Tab dispatch and repeat/);
});

test('checks focus on both clients while Escape is still visibly exiting', () => {
  for (const browser of [false, true]) {
    const trace = fresh(browser);
    Object.assign(trace.states.escape, {painted: true, exiting: true, opacity: 0.9, focus: 'menu'});
    assert.doesNotThrow(() => run(trace, browser));
    trace.states.escape.focus = 'trigger';
    assert.throws(() => run(trace, browser), /escape actual focus/);
  }
});

test('rejects a missing state and an unknown trigger mode', () => {
  const trace = fresh(true);
  delete trace.states.settled;
  assert.throws(() => run(trace, true), /settled state/);
  assert.throws(() => checkMatrix({tabCycle: {unknown: {}}}, true, 'bad'), /trigger modes/);
});
