// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {reportFormReader} from './report.mjs';

const fields = [
  ['initial-help', 'title'],
  ['first-invalid', 'title'],
  ['corrected-title', 'title'],
  ['next-invalid', 'notes'],
  ['reset-notes', 'notes'],
];

const sameId = (first, second) => first.length === second.length && first.every((part, i) => part === second[i]);

function actionEvents(events, phase) {
  return events.filter(event => event.ms >= phase.from && event.ms < phase.to);
}

export function focusForEditor(events, phase, editor) {
  const arrivals = actionEvents(events, phase).filter(event => event.event === 'focus' &&
    event.name.trim() === phase.provider.focus.trim());
  assert.equal(arrivals.length, 1, `Expected one fresh editor focus in ${phase.step}.`);
  const [focus] = arrivals;
  assert(sameId(focus.runtimeId, phase.provider[editor].runtimeId),
    `The UIA event in ${phase.step} belongs to a different editor runtime ID.`);
  assert(focus.sampledMs >= focus.ms && focus.sampledMs < phase.to,
    `The live UIA getters fell outside ${phase.step}.`);
  return focus;
}

export function requireCurrentFocus(focus, settled, step) {
  assert.deepEqual(
    [focus.cachedValid, focus.cachedDescription],
    [settled.valid, settled.description],
    `The cached UIA focus still has earlier validity or description in ${step}.`,
  );
  assert.deepEqual(
    [focus.currentValid, focus.currentDescription],
    [settled.valid, settled.description],
    `The live UIA focus has different validity or description in ${step}.`,
  );
}

export function reportFocusEvents(directory, requireAtomic = false) {
  const {client, phases: reader} = reportFormReader(directory);
  const run = JSON.parse(readFileSync(join(directory, 'form-phases.json'), 'utf8').replace(/^\ufeff/, ''));
  const records = readFileSync(join(directory, 'form-uia-events.jsonl'), 'utf8').trim()
    .split(/\r?\n/).map(line => JSON.parse(line));
  const done = records.pop();
  assert.equal(records.filter(record => record.event === 'ready').length, 1);
  assert.equal(done.event, 'done');
  const events = records.filter(record => record.event !== 'ready').sort((first, second) => first.sequence - second.sequence);
  assert.deepEqual(events.map(({sequence}) => sequence), Array.from({length: done.matching}, (_, i) => i + 1));
  assert(done.callbacks >= done.matching);
  const observed = fields.map(([step, editor]) => {
    const phase = run.phases.find(item => item.step === step);
    const focus = focusForEditor(events, phase, editor);
    const settled = phase.provider[editor];
    if (requireAtomic) requireCurrentFocus(focus, settled, step);
    const propertyChanges = actionEvents(events, phase).filter(event => event.event === 'property' &&
      sameId(event.runtimeId, settled.runtimeId)).map(event => ({
      afterMs: event.ms - phase.from, sequence: event.sequence, property: event.property, value: event.value,
    }));
    const {latency, spokeInvalid} = reader.find(item => item.step === step);
    return {step, editor, focus: {...focus, afterMs: focus.ms - phase.from}, propertyChanges,
      settled: {valid: settled.valid, description: settled.description}, speech: {afterMs: latency, spokeInvalid}};
  });
  if (requireAtomic) {
    assert.equal(client, 'extended');
    const step = name => run.phases.find(item => item.step === name);
    const repeat = step('repeat-invalid');
    assert(!actionEvents(events, repeat).some(event => sameId(event.runtimeId, repeat.provider.title.runtimeId) &&
      (event.event === 'focus' || event.property === 30103)), 'Repeated validation reissued Title focus or validity.');
    // The correction commits when the setup step moves focus to Reset before reading back Title.
    const correction = {from: step('typing-title').to, to: step('corrected-title').from};
    for (const [phase, editor, value] of [
      [step('first-invalid'), 'title', false], [correction, 'title', true], [step('reset'), 'notes', true],
    ]) {
      const id = step('initial-help').provider[editor].runtimeId;
      assert(actionEvents(events, phase).some(event => event.property === 30103 && event.value === value &&
        sameId(event.runtimeId, id)), `Missing ${editor} validity transition to ${value}.`);
    }
  }
  return {client, events: observed};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const requireAtomic = args[0] === '--require-atomic';
  const directories = requireAtomic ? args.slice(1) : args;
  assert(directories.length, 'Supply one or more Form reader captures.');
  console.log(JSON.stringify(directories.map(directory => reportFocusEvents(directory, requireAtomic)), null, 2));
}
