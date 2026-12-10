// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const selectionContracts = [
  {control: 'combo', matcher: 'default', removedKey: 'first',
    events: ['selection:first', 'action:first', 'edit:Ordered during action', 'accept:Ordered during action']},
  {control: 'autocomplete', matcher: 'default', removedKey: 'second',
    events: ['action:first', 'accept:ordered']},
  {control: 'combo', matcher: 'host', removedKey: 'second',
    events: ['selection:second', 'action:second', 'edit:Ordered during action', 'accept:Ordered during action']},
  {control: 'autocomplete', matcher: 'host', removedKey: 'first',
    events: ['action:second', 'accept:ordered']},
];
const commonPhases = ['publish', 'open', 'navigate', 'filter', 'disable', 'edit', 'replace',
  'old-model-notification', 'select'];
const options = [2048, 16384];
const contractName = ({control, matcher}) => `${control}/${matcher}`;
const caseName = result => `${contractName(result)}/${result.options}`;
const expectedCases = selectionContracts.flatMap(contract =>
  options.map(size => caseName({...contract, options: size})));

function measuredTime(value, label) {
  assert.ok(Number.isFinite(value) && value >= 0, `${label} must be a finite nonnegative time`);
}

function validate(report, side) {
  assert.equal(report.profile, 'release', side);
  assert.equal(report.backend, 'winit/software', side);
  assert.ok(['windows', 'linux'].includes(report.platform), `${side} platform`);
  const cases = new Map(report.cases.map(result => [caseName(result), result]));
  assert.equal(report.cases.length, expectedCases.length, `${side} must contain each scope exactly once`);
  assert.deepEqual([...cases.keys()].sort(), [...expectedCases].sort(), `${side} required case matrix`);
  const contracts = new Map(report.selectionContracts.map(contract => [contractName(contract), contract]));
  assert.equal(report.selectionContracts.length, selectionContracts.length, `${side} selection contracts`);
  assert.deepEqual([...contracts.keys()].sort(), selectionContracts.map(contractName).sort(),
    `${side} required selection matrix`);
  for (const expected of selectionContracts) {
    const label = `${side} ${contractName(expected)}`;
    const actual = contracts.get(contractName(expected));
    assert.deepEqual(actual.events, expected.events, `${label} callback sequence`);
    assert.equal(actual.removedKey, expected.removedKey, `${label} removed key`);
  }
  for (const [name, result] of cases) {
    const label = `${side} ${name}`;
    assert.ok(options.includes(result.options), `${label} option count`);
    const phases = [...commonPhases, result.matcher === 'host' ? 'custom-dependency' : 'locale'];
    if (result.control === 'combo') phases.push('selected-label');
    assert.deepEqual(Object.keys(result.phases).sort(), phases.sort(), `${label} required phases`);
    for (const phase of phases) {
      const sample = result.phases[phase];
      measuredTime(sample.sampleMs, `${label} ${phase}.sampleMs`);
      for (const field of ['sourceReads', 'sourceLookupReads', 'sourceFilterReads', 'rowCountCalls', 'hostMatcherCalls']) {
        assert.ok(Number.isSafeInteger(sample[field]) && sample[field] >= 0, `${label} ${phase}.${field}`);
      }
    }
    measuredTime(result.phases.select.actionMs, `${label} select.actionMs`);
  }
  return cases;
}

function compareCase(baseline, current) {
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
}

export function compareMenuCommitLookup(before, after) {
  const oldCases = validate(before, 'baseline');
  const newCases = validate(after, 'candidate');
  assert.equal(after.platform, before.platform);
  const cases = expectedCases.map(name => compareCase(oldCases.get(name), newCases.get(name)));
  return {platform: after.platform, cases, selectionContracts: after.selectionContracts};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [beforeDirectory, afterDirectory] = process.argv.slice(2);
  if (!beforeDirectory || !afterDirectory || process.argv.length !== 4) {
    throw new Error('Usage: node tools/compare-menu-commit-lookup.mjs BASELINE CANDIDATE');
  }
  const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
  console.log(JSON.stringify(compareMenuCommitLookup(read(beforeDirectory), read(afterDirectory)), null, 2));
}
