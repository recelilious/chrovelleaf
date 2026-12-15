// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {classify, compareSpeech, differences, verifyNative} from './report.mjs';

const fixture = [
  {event: 'pending-on', interval: 'cancel', ms: 1000},
  {event: 'pending-off', interval: 'cancel', ms: 1400},
  {event: 'rename', interval: 'near-completion', ms: 1480},
  {event: 'done', interval: '', ms: 2900},
];
const message = acceptedMs => ({acceptedMs, text: '<speak>Archive samples</speak>'});
const capture = (...offsets) => classify(fixture, offsets.map(message));

test('attributes only accepted submissions in each edge, with open upper bounds', () => {
  assert.deepEqual(capture(999, 1015, 1400, 1480).map(edge => edge.nameOffsets), [[15], [0], [0]]);
});

test('accepts matching submissions inside the reference timing envelope', () => {
  assert.deepEqual(differences(capture(1015, 1420), capture(1030, 1440)), {limitMs: 90, issues: []});
});

test('detects dropped and duplicate submissions per edge', () => {
  assert.deepEqual(differences(capture(1015, 1420), capture(1420, 1435)).issues.map(issue => issue.kind),
    ['missing', 'extra']);
});

test('detects a late submission inside the same edge', () => {
  assert.deepEqual(differences(capture(1015), capture(1300)).issues.map(issue => issue.kind), ['delayed']);
});

test('requires a separate native provider and reader witness on each genuine edge', () => {
  const edges = Array.from({length: 10}, (_, i) => ({
    event: i < 8 ? i % 2 ? 'pending-off' : 'pending-on' : 'rename',
    interval: i < 8 ? String(i) : i === 8 ? 'near-completion' : 'idle',
    nameOffsets: i < 8 ? [29] : [],
    nameChanges: i < 8 ? [] : [{payload: i === 8 ? 'Review samples' : 'Save samples'}],
    announce: i < 8 ? [{payload: 'Archive samples', offsetMs: 4, detail: i % 2 ? 1 : 2}] : [],
  }));
  verifyNative(edges, 100);
  for (const [index, change] of [[2, {announce: []}], [5, {nameOffsets: [29, 45]}],
    [7, {nameOffsets: [1400]}], [8, {announce: [{payload: 'Review samples', offsetMs: 5}]}]]) {
    const mutated = edges.map((edge, i) => i === index ? {...edge, ...change} : edge);
    assert.throws(() => verifyNative(mutated, 100));
  }
});

test('reports a name accepted during the edit separately from the completion that triggered it', () => {
  const origin = {type: 'object:property-change:accessible-name', payload: 'Archive samples', receivedMs: 1412};
  const timely = classify(fixture, [{...message(1425), trigger: origin}]);
  const crossed = classify(fixture, [{...message(1550), trigger: origin}]);
  assert.deepEqual(crossed[1].nameOffsets, []);
  assert.deepEqual(crossed[2].nameOffsets, [70]);
  const compared = compareSpeech(crossed, timely);
  assert.deepEqual(compared.issues, []);
  assert.equal(compared.browser.edges[1].utterances.name, 1);
  assert.equal(compared.browser.crossedBoundaries[0].sourceEdge, 1);
});

test('detects missing progress and disabled-state speech with the same control-name count', () => {
  const reader = classify(fixture, [message(1020), {acceptedMs: 1080, text: 'pending'},
    {acceptedMs: 1081, text: 'grayed.'}]);
  const native = classify(fixture, [message(1020)]);
  assert.deepEqual(compareSpeech(reader, native).issues.map(row => row.utterance), ['progress', 'unavailable']);
});
