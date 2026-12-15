// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export function verifyGridLocus(trace, sample, phases, frame) {
  const marks = Object.entries(phases);
  const index = marks.findIndex(([phase]) => phase === sample.phase);
  assert(index >= 0, 'Missing Orca phase boundary for ' + sample.phase);
  const start = marks[index][1];
  const end = marks[index + 1]?.[1] ?? Infinity;
  assert(sample.ms >= start && sample.ms < end, 'Provider sample outside phase ' + sample.phase);
  const rows = trace.filter(row => row.phase === sample.phase && row.ms >= start && row.ms < end);
  // The driver queries the provider first and may wait for that phase's first reader poll.
  const observed = rows.findLast(row => row.ms <= sample.ms) ?? rows[0];
  assert(observed, 'No raw Orca locus for ' + sample.phase);
  assert.equal(rows.filter(row => row.ms === observed.ms).length, 1, 'Ambiguous raw Orca locus for ' + sample.phase);
  assert.deepEqual(sample.orca, observed, 'Summary disagrees with raw Orca locus for ' + sample.phase);
  assert.equal(observed.scope, 'fixture', 'Non-fixture Orca locus for ' + sample.phase);
  assert.deepEqual(observed.frame, frame, 'Orca focus belongs to another frame');
  assert(observed.path && typeof observed.name === 'string' && observed.role, 'Incomplete Orca locus identity');
  return observed;
}

export function compareRepeated(reference, candidate) {
  if (!reference.length || !candidate.length || [...reference, ...candidate].includes(null)) return 'missing';
  const referenceValues = new Set(reference.map(value => JSON.stringify(value)));
  const candidateValues = new Set(candidate.map(value => JSON.stringify(value)));
  if (referenceValues.size !== 1 || candidateValues.size !== 1) return 'ambiguous';
  return referenceValues.has(candidateValues.values().next().value) ? 'matched' : 'different';
}
