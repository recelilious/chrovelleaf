import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

const [session, ...args] = process.argv.slice(2);
assert(session, 'Usage: node tools/button-pending-reader/report.mjs <private session> [--verify-native] [browser|native ...]');
const verifyNative = args.includes('--verify-native');
const phases = args.filter(value => value !== '--verify-native');
const lines = file => readFileSync(join(session, file), 'utf8').trim().split(/\r?\n/).filter(Boolean);
const records = file => lines(file).map(line => JSON.parse(line));
const speech = records('nvda-speech.jsonl');
const ready = speech.find(entry => entry.event === 'ready');
assert(ready?.synth === 'espeak' && ready?.volume === 0 && ready?.language.replace('_', '-').toLowerCase() === 'en-us');
const uiaReady = speech.find(entry => entry.event === 'uia-ready');
const fixtureName = 'Archive samples';
const schedule = [['cancel', 400], ['sustain', 2400], ['repeat-a', 1700], ['repeat-b', 1700]];

for (const phase of phases.length ? phases : ['browser', 'native']) {
  assert(['browser', 'native'].includes(phase));
  const states = records(phase + '.jsonl');
  const observed = speech.filter(entry => entry.phase === phase);
  assert.equal(states.length, 2 * schedule.length + 1, `${phase} capture did not complete`);
  assert(uiaReady && uiaReady.ms < states[0].ms, `${phase} was recorded before NVDA registered its UIA handlers`);
  assert(states.every(boundary => boundary.focused), `${phase} lost the fixture's focus`);
  assert.deepEqual(states.slice(0, -1).map(({event, interval}) => [event, interval]),
    schedule.flatMap(([name]) => [['pending-on', name], ['pending-off', name]]));
  assert.equal(states.at(-1).event, 'done');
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
      const [ms, role] = line.split(',');
      return {ms: Number(ms), role};
    }) : [];
  const report = states.slice(0, -1).map((boundary, i) => {
    const window = entry => entry.ms >= boundary.ms && entry.ms < states[i + 1].ms;
    return {
      event: boundary.event, interval: boundary.interval,
      elapsedMs: states[i + 1].ms - boundary.ms,
      submissions: spoken.filter(window)
        .map(entry => ({offsetMs: entry.ms - boundary.ms, text: entry.text.join(' ').replace(/\s+/g, ' ').trim()})),
      liveRegionEvents: hasProviderLog ? provider.filter(window)
        .map(entry => ({offsetMs: entry.ms - boundary.ms, role: entry.role})) : undefined
    };
  });
  if (verifyNative && phase === 'native') {
    assert(hasProviderLog, 'Use -ObserveUia for native verification');
    for (const {event, interval, submissions, liveRegionEvents} of report) {
      assert.equal(liveRegionEvents.filter(value => value.role === 'ControlType.Button').length, 1,
        `Expected one Button provider event at ${interval}/${event}`);
      if (interval !== 'cancel' || event !== 'pending-off') {
        assert(submissions.some(value => value.text === fixtureName), `NVDA omitted the name at ${interval}/${event}`);
      }
    }
  }
  // These summaries still contain the fixture utterances and belong with the private session.
  console.log(JSON.stringify({phase, reader: ready.version, adapter: focus.adapter, report}, null, 2));
}
