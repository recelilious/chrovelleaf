// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {verifyOrcaFocus} from './verify-orca-focus.mjs';

function session(profile) {
  const frame = {window: '/window', bus: ':1.10', pid: 101};
  const phases = {copy: 10, clipped: 20, reversed: 30, 'held-action': 40, 'held-after': 46, removed: 50};
  const samples = Object.entries(phases).filter(([phase]) => phase !== 'held-after')
    .map(([phase, ms]) => ({phase, ms: ms + 5}));
  samples[0].copy = {path: '/copy'};
  samples[3].afterInvoke = {phase: 'held-after', ms: 48};
  samples[4].origin = {path: '/origin'};
  const trace = samples.map(({phase, ms}) => {
    const item = profile === 'extended' && ['reversed', 'held-action'].includes(phase);
    const name = item ? 'Item 1' : phase === 'removed' ? 'Select one' : 'Copy';
    const path = item ? '/item' : phase === 'removed' ? '/origin' : '/copy';
    return {phase, ms: ms - 1, scope: 'fixture', frame: {...frame}, name, path, role: item ? 'list-item' : 'button'};
  });
  trace.splice(4, 0, {...trace[3], phase: 'held-after', ms: 47});
  return {raw: {profile, scope: frame, phases, samples, firstOrcaCopy: trace[0]}, trace};
}

test('rejects missing focus evidence for every claimed phase', () => {
  const {raw, trace} = session('extended');
  for (const phase of Object.keys(raw.phases)) {
    assert.throws(() => verifyOrcaFocus(raw, trace.filter(note => note.phase !== phase)), /current Orca sample/);
  }
  assert.throws(() => verifyOrcaFocus(raw, trace.filter(note => ['copy', 'removed'].includes(note.phase))),
    /Clipped requires a current Orca sample/);
});

test('rejects samples from the wrong frame, bus or process', () => {
  for (const [field, value] of [['window', '/sibling'], ['bus', ':1.11'], ['pid', 102]]) {
    const {raw, trace} = session('extended');
    trace[2].frame[field] = value;
    assert.throws(() => verifyOrcaFocus(raw, trace), /match the fixture frame, bus and process/);
  }
});

test('rejects a late sample and a transition out of the frame after held activation', () => {
  const late = session('extended');
  late.trace[1].ms = 27;
  assert.throws(() => verifyOrcaFocus(late.raw, late.trace), /Clipped requires a current Orca sample/);

  const {raw, trace} = session('extended');
  trace[4] = {phase: 'held-after', ms: 47, scope: 'same-app'};
  assert.throws(() => verifyOrcaFocus(raw, trace), /after invocation requires a current Orca sample/);
});

test('rejects inferring post-invocation focus from a pre-invocation-only trace', () => {
  const {raw, trace} = session('extended');
  assert.throws(() => verifyOrcaFocus(raw, trace.filter(note => note.phase !== 'held-after')),
    /after invocation requires a current Orca sample/);
  trace[4].ms = raw.samples[3].ms;
  assert.throws(() => verifyOrcaFocus(raw, trace), /after invocation requires a current Orca sample/);
});

test('requires Copy while first clipped and throughout the retained browser action', () => {
  for (const profile of ['browser', 'extended']) {
    const {raw, trace} = session(profile);
    trace[1].path = '/other';
    assert.throws(() => verifyOrcaFocus(raw, trace), /first clipped exit/);
  }
  const reversal = session('browser');
  reversal.trace[2].path = '/other';
  assert.throws(() => verifyOrcaFocus(reversal.raw, reversal.trace), /through reversal/);
  const {raw, trace} = session('browser');
  trace[4].path = '/other';
  assert.throws(() => verifyOrcaFocus(raw, trace), /after held invocation/);
});

test('accepts actual native Item 1 and a native capture that retains Copy', () => {
  const {raw, trace} = session('extended');
  assert.equal(verifyOrcaFocus(raw, trace).readerAfterHeld, 'Item 1');
  const copy = session('browser');
  copy.raw.profile = 'extended';
  const retained = verifyOrcaFocus(copy.raw, copy.trace);
  assert.equal(retained.copyReaderAtReversal, true);
  assert.equal(retained.readerAfterHeld, 'Copy');
});
