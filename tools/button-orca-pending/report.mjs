// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';

const schedule = [['cancel', 400], ['sustain', 2400], ['repeat-a', 1700], ['repeat-b', 1700]];
const allowanceMs = 70;
const revealMs = 1000;
const parse = path => JSON.parse(readFileSync(path, 'utf8'));
const lines = path => readFileSync(path, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
const spoken = text => text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const explicit = naming => naming !== 'contents';
const noun = naming => explicit(naming) ? 'command' : 'samples';
const label = (verb, naming) => verb + ' ' + noun(naming);
const pendingName = (verb, naming) => explicit(naming) ? label(verb, naming) + ' pending' : 'pending';
const isProgressEdge = edge => edge.event === 'pending-on' && edge.interval !== 'cancel';
const lower = text => text.toLowerCase();

export function classify(fixture, submissions) {
  return fixture.slice(0, -1).map(({event, interval, ms}, index) => ({
    event, interval, ms, spanMs: fixture[index + 1].ms - ms,
    speech: submissions.filter(row => ms <= row.acceptedMs && row.acceptedMs < fixture[index + 1].ms)
      .map(row => {
        const receipt = row.trigger?.receivedMs;
        const sourceIndex = Number.isInteger(receipt) && receipt >= fixture[0].ms
          ? fixture.findLastIndex(boundary => boundary.ms <= receipt) : index;
        return {text: spoken(row.text), offsetMs: row.acceptedMs - ms, trigger: row.trigger,
          sourceIndex, sourceOffsetMs: row.acceptedMs - fixture[sourceIndex].ms};
      }),
  }));
}

function phrases(text, naming) {
  const button = new RegExp('\\b(?:archive|updated|review|save) ' + noun(naming) + '(?: pending)?\\b', 'gi');
  const matches = Array.from(text.matchAll(button), match => lower(match[0]));
  const remaining = text.replace(button, '');
  if (/\bpending\b/i.test(remaining)) matches.push('pending');
  if (/\b(?:grayed|unavailable)\b/i.test(remaining)) matches.push('unavailable');
  return matches;
}

function grouped(edges, naming) {
  const rows = edges.flatMap((edge, acceptedIndex) => edge.speech.map(row => ({...row, acceptedIndex})));
  return {
    phases: edges.map(({event, interval, ms}, index) => ({
      event, interval, ms,
      phrases: rows.filter(row => row.sourceIndex === index).flatMap(row => phrases(row.text, naming)
        .map(text => ({text, offsetMs: row.sourceOffsetMs, trigger: row.trigger}))),
    })),
    crossedBoundaries: rows.filter(row => row.sourceIndex !== row.acceptedIndex),
  };
}

export function expectedNames(edge, naming) {
  if (edge.event === 'pending-on') {
    return edge.interval === 'cancel' && !explicit(naming) ? [] : [lower(pendingName('Archive', naming))];
  }
  if (edge.event === 'pending-off') {
    return edge.interval === 'cancel' && !explicit(naming) ? [] : [lower(label('Archive', naming))];
  }
  if (edge.interval === 'during-progress') return explicit(naming) ? [lower(pendingName('Updated', naming))] : [];
  if (edge.interval === 'restore-progress') return explicit(naming) ? [lower(pendingName('Archive', naming))] : [];
  return [lower(label(edge.interval === 'near-completion' ? 'Review' : 'Save', naming))];
}

export function compareSpeech(reference, native, naming = 'contents') {
  const browser = grouped(reference, naming);
  const consumer = grouped(native, naming);
  const issues = [];
  for (const [index, phase] of browser.phases.entries()) {
    const other = consumer.phases[index];
    assert.deepEqual([other.event, other.interval], [phase.event, phase.interval]);
    const expected = phase.phrases.map(row => row.text);
    const observed = other.phrases.map(row => row.text);
    for (const text of new Set([...expected, ...observed])) {
      const expectedCount = expected.filter(phrase => phrase === text).length;
      const observedCount = observed.filter(phrase => phrase === text).length;
      if (expectedCount !== observedCount) {
        issues.push({event: phase.event, interval: phase.interval, text,
          kind: observedCount < expectedCount ? 'missing' : 'extra', expected: expectedCount, observed: observedCount});
      }
      if (!expectedCount) continue;
      const bound = Math.max(...phase.phrases.filter(row => row.text === text).map(row => row.offsetMs)) + allowanceMs;
      for (const row of other.phrases.filter(row => row.text === text && row.offsetMs > bound)) {
        issues.push({event: phase.event, interval: phase.interval, text, kind: 'delayed', offsetMs: row.offsetMs, bound});
      }
    }
  }
  return {browser, native: consumer, issues};
}

export function verifyNative(edges, comparison, naming, focusPath) {
  for (const [index, edge] of edges.entries()) {
    const location = edge.interval + ' ' + edge.event;
    assert.equal(edge.announce.length, 0, location + ' fabricated a separate live announcement');
    const browser = comparison.browser.phases[index].phrases;
    const native = comparison.native.phases[index].phrases;
    const expected = expectedNames(edge, naming);
    const words = native.filter(row => row.text !== 'unavailable');
    assert.deepEqual(words.map(row => row.text), expected, location + ' accepted name/progress speech');
    if (expected.length === 0) assert.equal(native.length, 0, location + ' should remain silent');
    for (const word of words) {
      const reveal = !explicit(naming) && isProgressEdge(edge);
      // A final completion can be preempted by the rename in Chromium. Use the
      // same phase type as a timing witness when the reference has no submission here.
      const bounds = browser.filter(row => row.text === word.text).map(row => row.offsetMs);
      const similar = comparison.browser.phases.filter(row => row.event === edge.event && row.interval !== 'cancel')
        .flatMap(row => row.phrases.filter(phrase => phrase.text === word.text).map(phrase => phrase.offsetMs));
      const bound = Math.max(reveal ? revealMs : 0, ...(bounds.length ? bounds : similar)) + allowanceMs;
      assert(word.offsetMs >= (reveal ? revealMs : 0) && word.offsetMs <= bound,
        location + ' accepted speech outside its timing envelope');
      assert.equal(word.trigger?.type, 'object:property-change:accessible-name', location + ' speech source');
      assert.equal(lower(word.trigger.payload), word.text, location + ' name from source event');
      if (focusPath) assert.equal(word.trigger.sourcePath, focusPath, location + ' focused speech source');
    }
  }
}

function captures(folder, protocol) {
  const display = parse(join(folder, 'display.json'));
  const socket = protocol === 'wayland' ? '/mnt/wslg/runtime-dir/wayland-0' : '/mnt/wslg/.X11-unix/X0';
  assert.equal(display.projectedSocket, socket);
  assert(display.connect.endsWith(' = 0') && display.window, 'Projected display evidence missing');
  assert.match(display.executable.sha256, /^[0-9a-f]{64}$/);
  const naming = parse(join(folder, 'naming.json'));
  assert(['contents', 'explicit', 'external'].includes(naming));
  const fixture = lines(join(folder, 'fixture.jsonl'));
  const planned = schedule.flatMap(([interval]) => [
    ['pending-on', interval],
    ...(interval === 'sustain' ? [['rename', 'during-progress'], ['rename', 'restore-progress']] : []),
    ['pending-off', interval],
  ]);
  planned.push(['rename', 'near-completion'], ['rename', 'idle'], ['done', '']);
  assert.deepEqual(fixture.map(row => [row.event, row.interval]), planned, folder);
  assert(fixture.every((row, i) => row.focused && Number.isInteger(row.ms) && (!i || row.ms > fixture[i - 1].ms)),
    'Every ordered fixture boundary retains focus');
  const time = (event, interval) => fixture.find(row => row.event === event && row.interval === interval).ms;
  for (const [interval, requested] of schedule) {
    const hold = time('pending-off', interval) - time('pending-on', interval);
    assert(Math.abs(hold - requested) <= 200 && (hold < revealMs) === (requested < revealMs), 'Pending hold crossed wrong boundary');
  }
  const provider = lines(join(folder, 'provider.jsonl'));
  const submissions = lines(join(folder, 'speech.jsonl'));
  const tree = parse(join(folder, 'tree.json'));
  const ready = provider.find(row => row.type === 'ready');
  assert(ready?.ms < fixture[0].ms && ready.path === tree.initial.path);
  assert(submissions.every(row => row.code === 225 && row.acceptedMs >= row.ms && Array.isArray(row.message)),
    'Speech Dispatcher did not accept a submission');
  assert(submissions.some(row => row.acceptedMs <= ready.ms &&
    phrases(spoken(row.text), naming).includes(lower(label('Archive', naming)))),
    'The reader did not establish a focused Button speech baseline');

  const archive = label('Archive', naming);
  const early = explicit(naming) ? pendingName('Archive', naming) : archive;
  const shown = pendingName('Archive', naming);
  const snapshots = [
    ['initial', archive, false, false],
    ['early-cancel', early, true, false],
    ['early-cleared', archive, false, false],
    ['sustained-hidden', early, true, false],
    ['sustained-visible', shown, true, true],
    ['progress-edit', pendingName('Updated', naming), true, true],
    ['progress-restored', shown, true, true],
    ['sustained-cleared', archive, false, false],
    ['completion-edit', label('Review', naming), false, false],
    ['idle-edit', label('Save', naming), false, false],
  ];
  assert.equal(Object.keys(tree).length, snapshots.length);
  const start = time('pending-on', 'sustain');
  assert(tree['sustained-hidden'].ms - start < revealMs && tree['sustained-visible'].ms - start >= revealMs);
  for (const [key, name, pending, visible] of snapshots) {
    const row = tree[key];
    assert.equal(row.path, ready.path, key + ' accessible object');
    assert.equal(row.button.role, 'button', key + ' role');
    assert(row.button.states.includes('focused'), key + ' focus');
    assert.equal(row.button.name, name, key + ' focused name');
    for (const state of ['enabled', 'sensitive']) {
      assert.equal(row.button.states.includes(state), !pending, key + ' ' + state);
    }
    assert.equal(row.progress.length, Number(visible), key + ' progress visibility');
    if (visible) assert.equal(lower(row.progress[0].name), 'pending', key + ' progress name');
  }
  const edges = classify(fixture, submissions).map(edge => {
    const events = provider.filter(row => edge.ms <= row.ms && row.ms < edge.ms + edge.spanMs);
    assert(!events.some(row => row.type === 'object:state-changed:focused' && row.path === ready.path && row.detail === 0),
      edge.interval + ' lost provider focus');
    return {...edge,
      announce: events.filter(row => row.type === 'object:announcement'),
      nameChanges: events.filter(row => row.type === 'object:property-change:accessible-name' && row.path === ready.path),
    };
  });
  return {display, naming, focusPath: ready.path, edges, tree};
}

function main() {
  const [protocol, reference, native, flag] = process.argv.slice(2);
  assert(['wayland', 'x11'].includes(protocol) && reference && native && [undefined, '--strict', '--verify-native'].includes(flag),
    'Pass the protocol, browser capture, native capture, and optional --verify-native or --strict check.');
  const browser = captures(reference, protocol);
  const consumer = captures(native, protocol);
  assert.equal(explicit(browser.naming), explicit(consumer.naming), 'Compare equivalent accessible-name sources');
  const comparison = compareSpeech(browser.edges, consumer.edges, consumer.naming);
  console.log(JSON.stringify({protocol, browser, native: consumer, comparison}, null, 2));
  if (flag === '--verify-native' || flag === '--strict') verifyNative(consumer.edges, comparison, consumer.naming, consumer.focusPath);
  if (flag === '--strict') assert.deepEqual(comparison.issues, [], 'Reader output differs across the matched pending phases');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
