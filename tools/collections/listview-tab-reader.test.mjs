// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkCheckboxSpeech, readerSteps} from './listview-tab-reader.mjs';

function receipt() {
  const frame = {pid: 42, bus: ':1.2', window: '/org/a11y/atspi/accessible/1'};
  const target = {path: frame.window + '/5', name: 'Select Charlie', role: 'check-box'};
  const event = {type: 'object:state-changed:focused', sourceBus: frame.bus,
    sourcePath: target.path, receivedMs: 12, processedMs: 13};
  return {
    pid: frame.pid,
    tabEntry: {steps: Array.from({length: 4}, () => ({key: 'shift-tab', after: {focus: [target]}}))},
    reader: {frame, times: {start: 0, 0: 10, 1: 20, 2: 30, 3: 40, end: 50},
      focus: Array.from({length: 4}, (_, i) => ({phase: String(i), ms: 14 + 10 * i,
        scope: 'fixture', frame: {...frame}, ...target})),
      speech: [{ms: 1, code: 225, trigger: null, text: 'Started'},
        {ms: 14, code: 225, trigger: event, text: '<speak>Select Charlie</speak>'},
        {ms: 15, code: 225, trigger: {...event, sourceBus: ':1.7'}, text: 'Other app'},
        {ms: 16, code: 225, trigger: {...event, sourcePath: frame.window}, text: 'Other object'},
        {ms: 20, code: 225, trigger: event, text: 'Late speech from the previous input'}]}
  };
}

test('report preserves a reader disagreement and separates unattributed speech', () => {
  const raw = receipt();
  raw.reader.focus[2].path += '/1';
  const report = readerSteps(raw);
  assert.deepEqual(report[0].phrases, ['Select Charlie']);
  assert.equal(report[0].otherSubmissions, 2);
  assert.deepEqual(report[1].phrases, []);
  assert.equal(report[1].otherSubmissions, 1);
  assert.deepEqual(report.map(s => s.sameObject), [true, true, false, true]);
});

test('checkbox profile requires the exact reader locus, name and checked state at the expected input', () => {
  const rows = ['Charlie', 'Alpha', 'Copy', 'Alpha'].map(target => ({target, sameObject: true, phrases: [target]}));
  checkCheckboxSpeech(rows, 'none');
  for (const [scenario, index, expected] of [['single', 3, 'check box not checked.'], ['multiple', 0, 'check box checked.']]) {
    const steps = structuredClone(rows);
    const checkbox = steps[index];
    checkbox.target = 'Select Charlie';
    checkbox.phrases = ['Items.', 'Select Charlie', expected, 'Focus mode'];
    checkCheckboxSpeech(steps, scenario);
    assert.throws(() => checkCheckboxSpeech(rows, scenario), /unexpected checkbox/);
    assert.throws(() => checkCheckboxSpeech(steps, 'none'), /unexpected checkbox/);
    for (const change of [
      s => s[index].sameObject = false,
      s => s[1].phrases = [],
      s => s[index].phrases.splice(1, 1),
      s => s[index].phrases.splice(2, 1),
      s => s[index].phrases[2] = index ? 'check box checked.' : 'check box not checked.',
      s => s[index].phrases.push(expected)
    ]) {
      const damaged = structuredClone(steps);
      change(damaged);
      assert.throws(() => checkCheckboxSpeech(damaged, scenario));
    }
  }
});

test('missing, stale or wrong-window samples cannot establish reader focus', () => {
  for (const change of [
    r => r.focus.pop(), r => r.focus[0].ms = 20, r => r.focus[0].scope = 'outside',
    r => r.focus[1].frame.pid++, r => r.frame.pid++, r => r.speech.shift()
  ]) {
    const raw = receipt();
    change(raw.reader);
    assert.throws(() => readerSteps(raw));
  }
});
