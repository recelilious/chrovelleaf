// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';

const schedule = [['cancel', 400], ['sustain', 2400], ['repeat-a', 1700], ['repeat-b', 1700]];
const acceptanceAllowanceMs = 70;
const subject = /(?:^|\W)Archive samples(?=$|\W)/gi;
const names = new Map([['completion-edit', 'Review samples'], ['idle-edit', 'Save samples']]);
const parse = path => JSON.parse(readFileSync(path, 'utf8'));
const lines = path => readFileSync(path, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
const spoken = text => text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function classify(edges, submissions) {
  return edges.slice(0, -1).map((edge, index) => {
    const next = edges[index + 1].ms;
    const speech = submissions.filter(row => edge.ms <= row.acceptedMs && row.acceptedMs < next)
      .map(row => ({
        text: spoken(row.text),
        offsetMs: row.acceptedMs - edge.ms,
        trigger: row.trigger,
        sourceEdge: Number.isInteger(row.trigger?.receivedMs) && row.trigger.receivedMs >= edges[0].ms
          ? edges.findLastIndex(boundary => boundary.ms <= row.trigger.receivedMs) : index,
      }));
    const nameOffsets = speech.flatMap(row => Array.from(row.text.matchAll(subject), () => row.offsetMs));
    return {event: edge.event, interval: edge.interval, speech, nameOffsets};
  });
}

export function differences(reference, native) {
  const referenceMaximum = Math.max(0, ...reference.slice(0, 8).flatMap(edge => edge.nameOffsets));
  const limitMs = referenceMaximum + acceptanceAllowanceMs;
  const issues = [];
  for (const [index, edge] of reference.slice(0, 8).entries()) {
    const actual = native[index];
    assert.deepEqual([actual.event, actual.interval], [edge.event, edge.interval]);
    const details = {event: edge.event, interval: edge.interval};
    if (actual.nameOffsets.length !== edge.nameOffsets.length) {
      issues.push({...details, kind: actual.nameOffsets.length < edge.nameOffsets.length ? 'missing' : 'extra',
        expected: edge.nameOffsets.length, observed: actual.nameOffsets.length});
    }
    for (const offsetMs of actual.nameOffsets) {
      if (offsetMs > limitMs) issues.push({...details, kind: 'delayed', offsetMs, limitMs});
    }
  }
  return {limitMs, issues};
}

export function compareSpeech(browser, native) {
  const categories = {
    name: /\bArchive samples\b/i,
    progress: /^pending[.!]?$/i,
    unavailable: /^grayed[.!]?$|^unavailable[.!]?$/i,
  };
  function summarize(edges) {
    const rows = edges.flatMap((edge, submittedEdge) =>
      edge.speech.map(row => ({...row, submittedEdge})));
    return {
      edges: edges.map((edge, index) => ({
        event: edge.event,
        interval: edge.interval,
        utterances: Object.fromEntries(Object.entries(categories).map(([key, pattern]) =>
          [key, rows.filter(row => row.sourceEdge === index && pattern.test(row.text)).length])),
      })),
      crossedBoundaries: rows.filter(row => row.sourceEdge !== row.submittedEdge),
    };
  }
  const reference = summarize(browser);
  const consumer = summarize(native);
  const issues = reference.edges.slice(0, 8).flatMap((edge, index) =>
    Object.entries(edge.utterances)
      .filter(([kind, expected]) => consumer.edges[index].utterances[kind] !== expected)
      .map(([kind, expected]) => ({
        interval: edge.interval, event: edge.event, utterance: kind,
        expected, observed: consumer.edges[index].utterances[kind],
      })));
  return {browser: reference, native: consumer, issues};
}

export function verifyNative(edges, limitMs) {
  assert.equal(edges.length, 10);
  for (const edge of edges.slice(0, 8)) {
    const label = edge.interval + ' ' + edge.event;
    assert.equal(edge.announce.length, 1, label + ' AT-SPI Announcement count');
    assert.equal(edge.announce[0].payload, 'Archive samples', label + ' AT-SPI announcement name');
    assert.equal(edge.announce[0].detail, edge.event === 'pending-on' ? 2 : 1, label + ' AT-SPI urgency');
    assert(edge.announce[0].offsetMs <= limitMs, label + ' AT-SPI delivery exceeded the bound');
    assert.equal(edge.nameOffsets.length, 1, label + ' accepted name submission count');
    assert(edge.nameOffsets[0] <= limitMs, label + ' SSIP acceptance exceeded the bound');
  }
  for (const edge of edges.slice(8)) {
    assert.equal(edge.announce.length, 0, edge.interval + ' emitted an unrelated live announcement');
    assert.equal(edge.nameOffsets.length, 0, edge.interval + ' received an earlier pending name');
    const expected = edge.interval === 'near-completion' ? 'Review samples' : 'Save samples';
    assert(edge.nameChanges.some(row => row.payload === expected),
      edge.interval + ' missing the ordinary provider name change');
  }
}

function captures(folder, protocol, native = false) {
  const display = parse(join(folder, 'display.json'));
  const socket = protocol === 'wayland' ? '/mnt/wslg/runtime-dir/wayland-0' : '/mnt/wslg/.X11-unix/X0';
  assert.equal(display.projectedSocket, socket);
  assert(display.connect.endsWith(' = 0') && display.window, 'Projected display runtime evidence missing');
  const fixture = lines(join(folder, 'fixture.jsonl'));
  const provider = lines(join(folder, 'provider.jsonl'));
  const submissions = lines(join(folder, 'speech.jsonl'));
  const tree = parse(join(folder, 'tree.json'));
  const planned = schedule.flatMap(([interval]) => [['pending-on', interval], ['pending-off', interval]]);
  planned.push(['rename', 'near-completion'], ['rename', 'idle'], ['done', '']);
  assert.deepEqual(fixture.map(row => [row.event, row.interval]), planned, folder);
  assert(fixture.every((row, i) => row.focused && Number.isInteger(row.ms) && (!i || row.ms > fixture[i - 1].ms)),
    'Every ordered fixture boundary retains focus');
  for (const [index, [, requested]] of schedule.entries()) {
    const hold = fixture[2 * index + 1].ms - fixture[2 * index].ms;
    assert(Math.abs(hold - requested) <= 200 && (hold < 1000) === (requested < 1000), 'Pending hold crossed wrong boundary');
  }
  const readiness = provider.find(entry => entry.type === 'ready');
  assert(readiness?.ms < fixture[0].ms && readiness.path === tree.initial.path);
  assert(submissions.every(row => row.code === 225 && row.acceptedMs >= row.ms && Array.isArray(row.message)),
    'Speech Driver did not accept a submission');
  assert(submissions.some(row => row.acceptedMs <= readiness.ms && [...spoken(row.text).matchAll(subject)].length),
    'The reader did not establish its spoken Button baseline');
  assert.equal(tree.initial.button.name, 'Archive samples');
  for (const [label, boundary] of [['sustained-hidden', 2], ['sustained-visible', 2]]) {
    const elapsed = tree[label].ms - fixture[boundary].ms;
    assert((elapsed < 1000) === (label === 'sustained-hidden'), label + ' sampled the wrong side of 1000 ms');
  }
  for (const [label, reading] of Object.entries(tree)) {
    assert.equal(reading.path, readiness.path, label + ' accessible object');
    assert.equal(reading.button.role, tree.initial.button.role, label + ' accessible role');
    assert(reading.button.states.includes('focused'), label + ' retains AT-SPI focus');
    if (names.has(label)) assert.equal(reading.button.name, names.get(label), label + ' accessible name');
    else if (native) assert.equal(reading.button.name, 'Archive samples', label + ' kept the Button name');
    const pending = ['early-cancel', 'sustained-hidden', 'sustained-visible'].includes(label);
    for (const property of ['enabled', 'sensitive']) {
      assert.equal(reading.button.states.includes(property), !pending, label + ' ' + property + ' state');
    }
    if (label === 'sustained-visible') {
      assert.equal(reading.progress.length, 1);
      assert.match(reading.progress[0].name, /^pending$/i);
    } else {
      assert.equal(reading.progress.length, 0, label + ' exposes an unexpected progress child');
    }
  }
  const edges = classify(fixture, submissions).map((edge, index) => {
    const start = fixture[index].ms;
    const finish = fixture[index + 1].ms;
    const events = provider.filter(row => start <= row.ms && row.ms < finish);
    assert(!events.some(row => row.type === 'object:state-changed:focused'
      && row.path === readiness.path && row.detail === 0), edge.interval + ' lost provider focus');
    const announce = events.filter(row => row.type === 'object:announcement')
      .map(row => ({offsetMs: row.ms - start, payload: row.payload, name: row.name, detail: row.detail}));
    const nameChanges = events.filter(row => row.type === 'object:property-change:accessible-name' && row.path === readiness.path)
      .map(row => ({offsetMs: row.ms - start, name: row.name, payload: row.payload}));
    if (edge.event === 'rename') assert.equal(announce.length, 0, edge.interval + ' caused a live announcement');
    return {...edge, spanMs: finish - start, announce, nameChanges};
  });
  return {display, edges, tree};
}

function main() {
  const [protocol, reference, native, flag] = process.argv.slice(2);
  assert(['wayland', 'x11'].includes(protocol) && reference && native && [undefined, '--strict', '--verify-native'].includes(flag),
    'Pass the protocol, browser capture, native capture, and optional --verify-native or --strict check.');
  const browser = captures(reference, protocol);
  const consumer = captures(native, protocol, true);
  const comparison = differences(browser.edges, consumer.edges);
  const sourceSpeech = compareSpeech(browser.edges, consumer.edges);
  const progressFocusName = {
    browser: browser.tree['sustained-visible'].button.name,
    native: consumer.tree['sustained-visible'].button.name,
  };
  console.log(JSON.stringify({protocol, browser, native: consumer, comparison, sourceSpeech, progressFocusName}, null, 2));
  if (flag === '--strict') {
    assert.deepEqual(sourceSpeech.issues, [], 'Reader output diverges across the matched pending phases');
    assert.equal(progressFocusName.native, progressFocusName.browser);
    assert.deepEqual(comparison.issues, [], 'Accepted submission timing or counts diverge');
  }
  if (flag === '--verify-native') verifyNative(consumer.edges, comparison.limitMs);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
