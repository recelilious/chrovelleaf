import assert from 'node:assert/strict';
import test from 'node:test';
import {requirePhaseMessage, speechDuring} from './report.mjs';

const title = {name: 'Title', runtimeId: [42, 11, 1]};
const notes = {name: 'Notes', runtimeId: [42, 11, 2]};
const first = {step: 'first-invalid', from: 1_000, to: 2_000, provider: {focus: title.name, focusRuntimeId: title.runtimeId}};
const next = {step: 'next-invalid', from: 3_000, to: 4_000, provider: {focus: notes.name, focusRuntimeId: notes.runtimeId}};
const spanish = 'Escribe un título.';
const notesError = 'Enter notes.';
const speech = (phase, step, ms, focus, text) => ({event: 'synth-submit', phase, step, ms, focus, text: [text]});

test('accepts fresh localized speech from the current renderer editor', () => {
  for (const [client, name] of [['stock', 'native'], ['extended', 'native'], ['browser', 'browser']]) {
    const now = speech(name, first.step, 1_050, title, spanish);
    const after = speech(name, next.step, 3_048, notes, notesError);
    assert.equal(requirePhaseMessage([now, after], name, first, spanish), 50, client);
    assert.equal(requirePhaseMessage([now, after], name, next, notesError), 48, client);
  }
});

test('rejects an announcement moved before the action, to the next boundary or to another phase', () => {
  const now = speech('native', first.step, 1_050, title, spanish);
  for (const change of [{ms: first.from - 1}, {ms: first.to}, {step: 'initial-help'}, {phase: 'browser'}]) {
    const evidence = [{...now, ...change}];
    assert.deepEqual(speechDuring(evidence, 'native', first), []);
    assert.throws(() => requirePhaseMessage(evidence, 'native', first, spanish), /No fresh submission/);
  }
});

test('rejects previous-field speech and a stale editor identity', () => {
  const staleField = speech('native', next.step, 3_050, title, spanish);
  assert.throws(() => requirePhaseMessage([staleField], 'native', next, notesError), /Stale or wrong-field/);
  const staleId = speech('native', next.step, 3_050, {...notes, runtimeId: title.runtimeId}, notesError);
  assert.throws(() => requirePhaseMessage([staleId], 'native', next, notesError), /Stale or wrong-field/);
  const wrongText = speech('native', next.step, 3_050, notes, spanish);
  assert.throws(() => requirePhaseMessage([wrongText], 'native', next, notesError), /Stale or wrong-field/);
});
