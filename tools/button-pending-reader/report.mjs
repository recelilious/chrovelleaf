import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

const [session, ...args] = process.argv.slice(2);
assert(session, 'Usage: node tools/button-pending-reader/report.mjs <private session> [--verify-native] [browser|native ...]');
const verifyNative = args.includes('--verify-native');
const phases = args.filter(value => value !== '--verify-native');
assert(!verifyNative || !phases.length || phases.includes('native'), '--verify-native requires the native phase');
const lines = file => readFileSync(join(session, file), 'utf8').trim().split(/\r?\n/).filter(Boolean);
const records = file => lines(file).map(line => JSON.parse(line));
const speech = records('nvda-speech.jsonl');
const ready = speech.find(entry => entry.event === 'ready');
assert(ready?.synth === 'espeak' && ready?.volume === 0 && ready?.language.replace('_', '-').toLowerCase() === 'en-us');
const uiaReady = speech.find(entry => entry.event === 'uia-ready');
const fixtureName = 'Archive samples';
const schedule = [['cancel', 400], ['sustain', 2400], ['repeat-a', 1700], ['repeat-b', 1700]];
const renames = [['near-completion', 80, 'Review samples'], ['idle', 650, 'Save samples']];
const referenceCompletionMs = 30;
const submissionToleranceMs = 70;
const sameEdgeDeadlineMs = referenceCompletionMs + submissionToleranceMs;

for (const phase of phases.length ? phases : ['browser', 'native']) {
  assert(['browser', 'native'].includes(phase));
  const states = records(phase + '.jsonl');
  const observed = speech.filter(entry => entry.phase === phase);
  const hasRenames = phase === 'native' && states.some(entry => entry.event === 'rename');
  const planned = schedule.flatMap(([name]) => [['pending-on', name], ['pending-off', name]]);
  if (hasRenames) planned.push(...renames.map(([interval]) => ['rename', interval]));
  assert.deepEqual(states.slice(0, -1).map(({event, interval}) => [event, interval]), planned,
    `${phase} capture did not complete the planned sequence`);
  assert.equal(states.at(-1).event, 'done');
  assert(uiaReady && uiaReady.ms < states[0].ms, `${phase} was recorded before NVDA registered its UIA handlers`);
  assert(states.every(boundary => boundary.focused), `${phase} lost the fixture's focus`);
  for (const [index, [, requested]] of schedule.entries()) {
    const elapsed = states[2 * index + 1].ms - states[2 * index].ms;
    assert(Math.abs(elapsed - requested) <= 200, `${phase} interval lasted ${elapsed} ms, expected ${requested}`);
    assert.equal(elapsed < 1000, requested < 1000, `${phase} crossed the wrong side of the visual threshold`);
  }
  const focus = observed.find(entry => entry.event === 'focus' && entry.name === fixtureName && entry.role === 'BUTTON');
  assert(focus && focus.ms < states[0].ms, `${phase} lacks an NVDA Button focus baseline`);
  const changedFocus = entry => entry.event === 'focus-left' ||
    (entry.event === 'focus' && (entry.role !== 'BUTTON' ||
      (focus.runtimeId && JSON.stringify(entry.runtimeId) !== JSON.stringify(focus.runtimeId))));
  assert(!observed.some(entry => entry.ms >= states[0].ms && entry.ms < states.at(-1).ms && changedFocus(entry)),
    `${phase} lost NVDA Button focus during the bounded sequence`);
  const spoken = observed.filter(entry => entry.event === 'synth-submit');
  assert(spoken.some(entry => entry.ms < states[0].ms && entry.text.join(' ').includes(fixtureName)),
    `${phase} lacks an NVDA speech baseline`);

  const hasProviderLog = phase === 'native' && existsSync(join(session, 'native-uia-ready'));
  const provider = hasProviderLog && existsSync(join(session, 'native-uia.csv'))
    ? lines('native-uia.csv').map(line => {
      const [ms, role, name] = line.split(',');
      return {ms: Number(ms), role, name};
    }) : [];
  const report = states.slice(0, -1).map((boundary, i) => {
    const window = entry => entry.ms >= boundary.ms && entry.ms < states[i + 1].ms;
    return {
      event: boundary.event, interval: boundary.interval,
      elapsedMs: states[i + 1].ms - boundary.ms,
      submissions: spoken.filter(window)
        .map(entry => ({offsetMs: entry.ms - boundary.ms, text: entry.text.join(' ').replace(/\s+/g, ' ').trim()})),
      liveRegionEvents: hasProviderLog ? provider.filter(window)
        .map(entry => ({offsetMs: entry.ms - boundary.ms, role: entry.role, name: entry.name})) : undefined
    };
  });
  if (hasRenames) {
    const finalCompletion = states[2 * schedule.length - 1].ms;
    for (const [index, [interval, requested, name]] of renames.entries()) {
      const boundary = 2 * schedule.length + index;
      const elapsed = states[boundary].ms - finalCompletion;
      assert(Math.abs(elapsed - requested) <= 40, `${interval} edit occurred ${elapsed} ms after completion`);
      const nameChange = observed.find(entry => entry.event === 'focus' && entry.name === name &&
        entry.ms >= states[boundary].ms && entry.ms < states[boundary + 1].ms);
      assert(nameChange, `NVDA did not observe the focused Button name change to ${name}`);
    }
  }
  if (verifyNative && phase === 'native') {
    assert(hasProviderLog, 'Use -ObserveUia for native verification');
    assert(hasRenames, 'Use the native fixture with both post-completion edits');
    for (const {event, interval, submissions, liveRegionEvents} of report) {
      if (event === 'rename') {
        assert.equal(liveRegionEvents.length, 0, `Unexpected Button live event for ${interval} rename`);
        assert(!submissions.some(value => value.text === fixtureName), `Late pending submission during ${interval} rename`);
        continue;
      }
      assert.equal(liveRegionEvents.length, 1, `Expected one Button provider event at ${interval}/${event}`);
      assert(liveRegionEvents[0].name === fixtureName && liveRegionEvents[0].offsetMs <= sameEdgeDeadlineMs,
        `Expected the named Button provider event within ${sameEdgeDeadlineMs} ms at ${interval}/${event}`);
      const nameSubmissions = submissions.filter(value => value.text === fixtureName);
      const canSuppress = interval === 'cancel' && event === 'pending-off';
      if (canSuppress && !nameSubmissions.length) continue;
      assert(nameSubmissions.length === 1 && nameSubmissions[0].offsetMs <= sameEdgeDeadlineMs,
        `NVDA did not submit the name once within ${sameEdgeDeadlineMs} ms at ${interval}/${event}`);
    }
  }
  // These summaries still contain the fixture utterances and belong with the private session.
  console.log(JSON.stringify({phase, reader: ready.version, adapter: focus.adapter, report}, null, 2));
}
