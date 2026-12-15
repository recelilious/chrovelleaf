// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export function verifyOrcaFocus(raw, locus) {
  const [open, clip, reverse, action, removed] = raw.samples;
  const inFrame = (note, label) => {
    assert(note?.scope === 'fixture', label + ' requires a current Orca sample inside the fixture frame');
    assert.deepEqual(note.frame, raw.scope, label + ' must match the fixture frame, bus and process');
    assert(note.path && typeof note.name === 'string' && note.role, label + ' must identify the accessible object');
    return note;
  };
  const at = (sample, label) => {
    const start = raw.phases[sample.phase];
    assert(Number.isFinite(start) && start <= sample.ms, label + ' requires a phase boundary');
    return inFrame(locus.findLast(note => note.phase === sample.phase &&
      note.ms >= start && note.ms <= sample.ms), label);
  };
  const copy = open.copy.path;
  assert.equal(inFrame(raw.firstOrcaCopy, 'Initial focus').path, copy);
  assert.equal(at(open, 'Open').path, copy, 'Orca focuses Copy on entry');
  assert.equal(at(clip, 'Clipped').path, copy, 'Orca retains Copy during the first clipped exit');
  const afterReverse = at(reverse, 'Reversal');
  const beforeHeld = at(action, 'Held action before invocation');
  assert.equal(action.afterInvoke?.phase, 'held-after', 'Held action requires a separate post-invocation phase');
  assert(raw.phases['held-after'] > action.ms, 'Post-invocation phase must start after invoking Copy');
  const afterHeld = at(action.afterInvoke, 'Held action after invocation');
  if (raw.profile === 'browser') {
    assert.equal(afterReverse.path, copy, 'Browser Orca retains Copy through reversal');
    assert.equal(beforeHeld.path, copy, 'Browser Orca retains Copy before held invocation');
    assert.equal(afterHeld.path, copy, 'Browser Orca retains Copy after held invocation');
  }
  const origin = at(removed, 'Removal');
  assert.equal(origin.path, removed.origin.path, 'Orca returns to Select one in the fixture');
  return {
    copyReaderAtClip: true,
    copyReaderAtReversal: afterReverse.path === copy,
    readerAtReversal: afterReverse.name,
    readerAfterHeld: afterHeld.name,
    restored: origin.name,
  };
}
