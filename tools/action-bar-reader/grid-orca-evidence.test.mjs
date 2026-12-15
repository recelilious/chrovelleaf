// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compareRepeated, verifyGridLocus} from './grid-orca-evidence.mjs';

const phase = 'reversed';
const phases = {copy: 1, reversed: 100, 'clip-start': 200};
const frame = {window: '/window', bus: ':1.3', pid: 123};
const copy = {phase, ms: 105, scope: 'fixture', frame, path: '/copy', role: 'button', name: 'Copy'};
const row = {phase, ms: 120, scope: 'fixture', frame, path: '/row', role: 'table-row', name: 'Item 1'};

test('binds the recorded reader object to the current raw sample', () => {
  const snapshot = {phase, ms: 112, orca: copy};
  assert.equal(verifyGridLocus([copy, row], snapshot, phases, frame), copy);
  assert.throws(() => verifyGridLocus([copy, row], {...snapshot, orca: row}, phases, frame), /disagrees/);
  assert.throws(() => verifyGridLocus([copy], {...snapshot, orca: {...copy, name: 'After'}}, phases, frame), /disagrees/);
});

test('accepts a first poll after the provider sample in the same phase', () => {
  assert.equal(verifyGridLocus([copy], {phase, ms: 102, orca: copy}, phases, frame), copy);
});

test('rejects missing, stale, and contradictory raw loci', () => {
  const snapshot = {phase, ms: 112, orca: copy};
  assert.throws(() => verifyGridLocus([], snapshot, phases, frame), /No raw Orca locus/);
  assert.throws(() => verifyGridLocus([{...copy, ms: 99}], snapshot, phases, frame), /No raw Orca locus/);
  assert.throws(() => verifyGridLocus([copy, {...row, ms: copy.ms}], snapshot, phases, frame), /Ambiguous raw Orca locus/);
  const foreign = {...copy, frame: {...frame, pid: 101}};
  assert.throws(() => verifyGridLocus([foreign], {...snapshot, orca: foreign}, phases, frame), /another frame/);
});

test('matches empty membership and identifies independent parent-event differences', () => {
  assert.equal(compareRepeated([[0, 0], [0, 0]], [[0, 0], [0, 0]]), 'matched');
  assert.equal(compareRepeated([[true, true]], [[false, false]]), 'different');
  assert.equal(compareRepeated([[true], [false]], [[false], [false]]), 'ambiguous');
  assert.equal(compareRepeated([[0, 0]], [null]), 'missing');
  assert.equal(compareRepeated([], [[0, 0]]), 'missing');
});
