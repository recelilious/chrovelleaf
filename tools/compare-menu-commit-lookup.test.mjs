// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {compareMenuCommitLookup} from './compare-menu-commit-lookup.mjs';

function report(candidate) {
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
  const cases = selectionContracts.flatMap(({control, matcher}) => [2048, 16384].map(options => {
    const phaseNames = ['publish', 'open', 'navigate', 'filter', 'disable', 'edit', 'replace',
      'old-model-notification', 'select', matcher === 'default' ? 'locale' : 'custom-dependency'];
    if (control === 'combo') phaseNames.push('selected-label');
    const phases = Object.fromEntries(phaseNames.map(phase => [
      phase, {sampleMs: 0, sourceReads: 0, sourceLookupReads: 0, sourceFilterReads: 0,
        rowCountCalls: 0, hostMatcherCalls: 0},
    ]));
    const logical = options * 65 / 64;
    for (const phase of ['publish', 'filter']) {
      phases[phase].sourceReads = logical;
      phases[phase].sourceFilterReads = logical;
      phases[phase].hostMatcherCalls = Number(matcher === 'host');
    }
    phases.select.actionMs = 0;
    if (control === 'combo') {
      phases.select.sourceLookupReads = candidate && matcher === 'default' ? 0 : logical;
      phases.select.sourceFilterReads = logical;
      phases.select.sourceReads = phases.select.sourceLookupReads + logical + 1;
    }
    return {control, matcher, options, committedKey: 'replacement', phases};
  }));
  return {platform: 'windows', backend: 'winit/software', profile: 'release', cases, selectionContracts};
}

function rejectsBoth(mutate, message) {
  const before = report(false);
  const after = report(true);
  mutate(before);
  mutate(after);
  assert.throws(() => compareMenuCommitLookup(before, after), message);
}

test('accepts the full fixed matrix and zero-valued measurements', () => {
  const after = report(true);
  after.cases.reverse();
  assert.equal(compareMenuCommitLookup(report(false), after).cases.length, 8);
});

test('rejects an unknown control even when both reports use it', () => {
  rejectsBoth(trace => {
    for (const item of trace.cases) {
      if (item.control === 'combo') item.control = 'unknown';
    }
  }, /required case matrix/);
});

test('rejects missing or reordered events and an incorrect removed key', () => {
  rejectsBoth(trace => {
    for (const contract of trace.selectionContracts) contract.events = [];
  }, /callback sequence/);
  rejectsBoth(trace => trace.selectionContracts[0].events.reverse(), /callback sequence/);
  rejectsBoth(trace => { trace.selectionContracts[0].removedKey = 'second'; }, /removed key/);
});

test('rejects missing and invalid dispatch or snapshot measurements', () => {
  rejectsBoth(trace => {
    for (const item of trace.cases) delete item.phases.select.actionMs;
  }, /select\.actionMs/);
  for (const invalid of [null, NaN, Infinity, -1, '0']) {
    rejectsBoth(trace => { trace.cases[0].phases.select.actionMs = invalid; }, /select\.actionMs/);
    rejectsBoth(trace => { trace.cases[0].phases.replace.sampleMs = invalid; }, /replace\.sampleMs/);
  }
});

test('rejects a missing replacement phase even when both reports omit it', () => {
  rejectsBoth(trace => {
    for (const item of trace.cases) delete item.phases.replace;
  }, /required phases/);
});
