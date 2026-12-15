// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {classify, compareSpeech, expectedNames, verifyNative} from './report.mjs';

const fixture = [
  {event: 'pending-off', interval: 'sustain', ms: 1000},
  {event: 'rename', interval: 'near-completion', ms: 1080},
  {event: 'done', interval: '', ms: 2500},
];
const receipt = (acceptedMs, text, receivedMs, type = 'object:property-change:accessible-name') => ({
  acceptedMs, text: '<speak>' + text + '</speak>',
  trigger: {type, receivedMs},
});
const compare = (browser, native, naming = 'contents') => compareSpeech(
  classify(fixture, browser), classify(fixture, native), naming,
);

test('assigns a completion submitted after a rename to its original provider edge', () => {
  const source = receipt(1150, 'Archive samples.', 1015);
  const edges = classify(fixture, [source]);
  assert.equal(edges[0].speech.length, 0);
  assert.equal(edges[1].speech[0].offsetMs, 70);
  assert.equal(edges[1].speech[0].sourceIndex, 0);
  assert.equal(edges[1].speech[0].sourceOffsetMs, 150);
  assert.deepEqual(compare([source], [receipt(1040, 'Archive samples.', 1015)]).issues, []);
});

test('a missing completion and a duplicate completion fail the comparison', () => {
  const expected = receipt(1035, 'Archive samples.', 1015);
  assert.equal(compare([expected], []).issues[0].kind, 'missing');
  assert.equal(compare([expected], [expected, receipt(1050, 'Archive samples', 1015)]).issues[0].kind, 'extra');
});

test('a delayed completion fails even if its original provider edge is correct', () => {
  const observed = compare([receipt(1030, 'Archive samples', 1015)], [receipt(2400, 'Archive samples', 1015)]);
  assert.equal(observed.issues[0].kind, 'delayed');
  assert.equal(observed.issues[0].offsetMs, 1400);
});

test('a content name stays silent on both short edges and an explicit name follows its two reference changes', () => {
  const enter = {event: 'pending-on', interval: 'cancel'};
  const leave = {event: 'pending-off', interval: 'cancel'};
  assert.deepEqual(expectedNames(enter, 'contents'), []);
  assert.deepEqual(expectedNames(leave, 'contents'), []);
  assert.deepEqual(expectedNames(enter, 'explicit'), ['archive command pending']);
  assert.deepEqual(expectedNames(leave, 'explicit'), ['archive command']);
  assert.deepEqual(expectedNames({event: 'pending-on', interval: 'sustain'}, 'contents'), ['pending']);
});

test('an explicit pending name follows the edit while a content name keeps the progress name', () => {
  const edge = {event: 'rename', interval: 'during-progress'};
  assert.deepEqual(expectedNames(edge, 'contents'), []);
  assert.deepEqual(expectedNames(edge, 'explicit'), ['updated command pending']);
  assert.deepEqual(expectedNames(edge, 'external'), ['updated command pending']);
});

test('state speech stays separate from the progress word and the explicit compound name', () => {
  const samples = [
    ['contents', 'pending. grayed.', 'pending.'],
    ['explicit', 'Archive command pending. unavailable.', 'Archive command pending.'],
  ];
  for (const [naming, browser, native] of samples) {
    const result = compare([receipt(1020, browser, 1015)], [receipt(1020, native, 1015)], naming);
    assert.deepEqual(result.issues.map(issue => issue.text), ['unavailable']);
  }
});

test('native verification rejects extra cancellation speech and an announcement source on completion', () => {
  const plan = [
    {event: 'pending-on', interval: 'cancel', announce: []},
    {event: 'pending-off', interval: 'sustain', announce: []},
  ];
  const matching = {browser: {phases: [
    {...plan[0], phrases: []},
    {...plan[1], phrases: [{text: 'archive samples', offsetMs: 50}]},
  ]}, native: {phases: [
    {...plan[0], phrases: []},
    {...plan[1], phrases: [{text: 'archive samples', offsetMs: 40, trigger: {type: 'object:property-change:accessible-name', payload: 'Archive samples', sourcePath: 'subject'}}]},
  ]}};
  verifyNative(plan, matching, 'contents', 'subject');
  assert.throws(() => verifyNative(plan, matching, 'contents', 'other'), /focused speech source/);
  const extra = structuredClone(matching);
  extra.native.phases[0].phrases.push({text: 'archive samples', offsetMs: 20});
  assert.throws(() => verifyNative(plan, extra, 'contents'), /cancel/);
  const invented = structuredClone(matching);
  invented.native.phases[1].phrases[0].trigger.type = 'object:announcement';
  assert.throws(() => verifyNative(plan, invented, 'contents'), /speech source/);
});
