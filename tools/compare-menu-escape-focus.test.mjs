// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {checkEntryTiming, checkTrace} from './compare-menu-escape-focus.mjs';

test('checks reversal duration from early opacity and a post-key hidden frame', () => {
  const trace = {keys: [{ms: 100, opacity: 0.2}], frames: [
    {ms: 5, painted: false}, {ms: 112, painted: true}, {ms: 145, painted: false}
  ]};
  const check = () => checkEntryTiming(trace, 'press');
  assert.doesNotThrow(check);
  trace.frames[2].ms = 300;
  assert.throws(check, /reversal took/);
  trace.frames.pop();
  assert.throws(check, /missing hidden/);
  trace.keys[0].opacity = 0.99;
  assert.throws(check, /early keydown/);
});

function rootTrace() {
  const ready = {focus: 'Bravo', open: true, child: false, painted: true, exiting: false,
    opacity: 1, events: [['open', true]], ms: 50};
  const first = {...ready, open: false, exiting: true, events: [['open', true], ['open', false]], ms: 51};
  const settled = {...first, focus: 'trigger', painted: false, exiting: false, opacity: 0, ms: 300};
  const frames = [{...first, opacity: 0.5, ms: 150}, {...settled}];
  const keys = [{...ready, type: 'keydown', repeat: false}, {...first, type: 'keyup', repeat: false}];
  return {states: {ready, first, settled}, frames, keys, hostEvents: []};
}

const check = (trace, path = 'settled', browser = false) => checkTrace(trace, 'press', path, browser, path);

test('accepts animated Escape with focus held until the root hides', () => {
  assert.doesNotThrow(() => check(rootTrace()));
  assert.doesNotThrow(() => check(rootTrace(), 'settled', true));
});

test('rejects early restoration before the popup disappears', () => {
  const trace = rootTrace();
  trace.states.first.focus = 'trigger';
  assert.throws(() => check(trace), /first actual focus/);
});

test('rejects an intermediate focus jump despite correct start and end', () => {
  const trace = rootTrace();
  trace.frames[0].focus = 'after';
  assert.throws(() => check(trace), /focus until hidden/);
});

test('rejects a duplicate close callback or an action on Escape', () => {
  for (const extra of [['open', false], ['action', 'bravo']]) {
    const trace = rootTrace();
    trace.states.first.events = [...trace.states.first.events, extra];
    assert.throws(() => check(trace), /first callback order/);
  }
});

test('rejects a missing visual exit sample', () => {
  const trace = rootTrace();
  trace.frames.shift();
  assert.throws(() => check(trace), /painted exit samples/);
});

test('rejects stale restoration after a host transfer', () => {
  const trace = rootTrace();
  trace.states.first = {...trace.states.first, focus: 'after', callbackFocus: 'after', callbackBefore: 'Bravo'};
  assert.throws(() => check(trace, 'host-callback'), /settled actual focus/);
});

test('rejects a transient focus change away from the host during exit', () => {
  const trace = rootTrace();
  trace.states.exit = {...trace.frames[0]};
  trace.states.host = {...trace.states.exit, focus: 'after', ms: 151};
  trace.states.settled.focus = 'after';
  trace.frames[1].focus = 'after';
  assert.doesNotThrow(() => check(trace, 'host-exit'));
  trace.frames.splice(1, 0, {...trace.states.host, ms: 152, focus: 'trigger'});
  assert.throws(() => check(trace, 'host-exit'), /focus after host transfer/);
});

test('rejects missing repeat evidence and dispatch into the host while exiting', () => {
  const trace = rootTrace();
  trace.states.repeat = {...trace.states.first};
  trace.states.exit = {...trace.frames[0]};
  assert.throws(() => check(trace, 'repeat'), /key sequence/);
  trace.keys.splice(1, 0, {...trace.keys[0], open: false, repeat: true});
  trace.hostEvents.push(['keydown', true]);
  assert.throws(() => check(trace, 'repeat'), /no host Escape dispatch/);
});
