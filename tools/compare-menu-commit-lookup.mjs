// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [beforeDirectory, afterDirectory] = process.argv.slice(2);
if (!beforeDirectory || !afterDirectory || process.argv.length !== 4) {
  throw new Error('Usage: node tools/compare-menu-commit-lookup.mjs BASELINE CANDIDATE');
}

const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
const before = read(beforeDirectory);
const after = read(afterDirectory);
assert.equal(before.profile, 'release');
assert.equal(after.profile, 'release');
assert.equal(before.backend, 'winit/software');
assert.equal(after.backend, before.backend);
assert.equal(after.platform, before.platform);

const caseName = ({control, matcher, options}) => [control, matcher, options].join('/');
assert.equal(before.cases.length, 8);
assert.deepEqual(after.cases.map(caseName), before.cases.map(caseName));
assert.equal(new Set(after.cases.map(caseName)).size, 8);
assert.deepEqual([...new Set(after.cases.map(result => result.options))], [2048, 16384]);
assert.equal(before.selectionContracts.length, 4);
assert.deepEqual(after.selectionContracts, before.selectionContracts);

const cases = after.cases.map((current, index) => {
  const baseline = before.cases[index];
  const label = caseName(current);
  const logical = current.options * 65 / 64;
  assert.equal(current.committedKey, 'replacement', label);
  assert.equal(current.committedKey, baseline.committedKey, label);
  for (const phase of ['publish', 'filter']) {
    assert.equal(baseline.phases[phase].sourceReads, logical, label);
    assert.equal(current.phases[phase].sourceReads, logical, label);
    assert.equal(current.phases[phase].sourceFilterReads, logical, label);
    assert.equal(current.phases[phase].sourceLookupReads, 0, label);
    assert.equal(current.phases[phase].hostMatcherCalls, current.matcher === 'host' ? 1 : 0, label);
  }
  assert.equal(current.phases['old-model-notification'].sourceReads, 0, label);
  const old = baseline.phases.select;
  const next = current.phases.select;
  if (current.control === 'autocomplete') {
    for (const sample of [old, next]) {
      assert.equal(sample.sourceReads, 0, label);
      assert.equal(sample.sourceFilterReads, 0, label);
      assert.equal(sample.sourceLookupReads, 0, label);
    }
  } else {
    assert.equal(old.sourceLookupReads, logical, label);
    assert.equal(next.sourceLookupReads, current.matcher === 'default' ? 0 : logical, label);
    for (const sample of [old, next]) {
      assert.equal(sample.sourceFilterReads, logical, label);
      assert.equal(sample.sourceReads - sample.sourceFilterReads - sample.sourceLookupReads, 1, label);
    }
  }
  const phases = Object.fromEntries(['publish', 'filter', 'select'].map(phase => {
    const first = baseline.phases[phase];
    const last = current.phases[phase];
    return [phase, {
      sourceReads: [first.sourceReads, last.sourceReads],
      lookupReads: [first.sourceLookupReads, last.sourceLookupReads],
      filterReads: [first.sourceFilterReads, last.sourceFilterReads],
      snapshotMs: [first.sampleMs, last.sampleMs],
      ...(phase === 'select' ? {dispatchMs: [first.actionMs, last.actionMs]} : {}),
    }];
  }));
  return {control: current.control, matcher: current.matcher, options: current.options, phases};
});

console.log(JSON.stringify({platform: after.platform, cases, selectionContracts: after.selectionContracts}, null, 2));
