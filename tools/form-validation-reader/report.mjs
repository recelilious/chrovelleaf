import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const messages = {
  title: {help: 'Shown in your library.', error: 'Escribe un título.'},
  notes: {help: 'Shared with your team.', error: 'Enter notes.'},
};
const steps = [
  {step: 'initial-help', before: 'Reset', focus: 'Title', invalid: [false, false], attempts: [0, 0], requiredMessage: 'title'},
  {step: 'first-invalid', before: 'Submit', focus: 'Title', invalid: [true, true], attempts: [1, 1], requiredMessage: 'title'},
  {step: 'repeat-invalid', before: 'Title', focus: 'Title', invalid: [true, true], attempts: [2, 2]},
  {step: 'typing-title', before: 'Title', focus: 'Title', invalid: [true, true], attempts: [2, 2]},
  {step: 'corrected-title', before: 'Reset', focus: 'Title', invalid: [false, true], attempts: [2, 2], requiredMessage: 'title'},
  {step: 'next-invalid', before: 'Title', focus: 'Notes', invalid: [false, true], attempts: [2, 3], requiredMessage: 'notes'},
  {step: 'reset', before: 'Reset', focus: 'Reset', invalid: [false, false], attempts: [2, 3], reset: true},
  {step: 'reset-notes', before: 'Reset', focus: 'Notes', invalid: [false, false], attempts: [2, 3], reset: true, requiredMessage: 'notes'},
];
const allMessages = Object.values(messages).flatMap(({help, error}) => [help, error]);
const upstream = JSON.parse(readFileSync(new URL('../../research/upstreams.json', import.meta.url))).s2;
const textFor = (field, invalid) => invalid ? messages[field].error : messages[field].help;
const records = path => readFileSync(path, 'utf8').trim().split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
const receipt = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\ufeff/, ''));

export function speechDuring(events, target, {step, from, to}) {
  return events.filter(event => event.event === 'synth-submit' && event.phase === target &&
    event.step === step && Number.isInteger(event.ms) && event.ms >= from && event.ms < to);
}

const speechText = event => event.text.map(part => part.trim()).join(' ').normalize('NFC');

function sameFocus(event, provider) {
  return event.focus?.name?.trim() === provider.focus.trim() && Array.isArray(event.focus.runtimeId) &&
    event.focus.runtimeId.length === provider.focusRuntimeId.length &&
    event.focus.runtimeId.every((part, i) => part === provider.focusRuntimeId[i]);
}

export function requirePhaseMessage(events, target, phase, expected) {
  const submissions = speechDuring(events, target, phase);
  for (const event of submissions) {
    for (const message of allMessages) {
      if (speechText(event).includes(message)) {
        assert(message === expected && sameFocus(event, phase.provider),
          `Stale or wrong-field Form speech in ${phase.step}: ${message}`);
      }
    }
  }
  if (!expected) return null;
  const match = submissions.find(event => sameFocus(event, phase.provider) && speechText(event).includes(expected));
  assert(match, `No fresh submission for the focused Form editor in ${phase.step}: ${expected}`);
  return match.ms - phase.from;
}

function verifyApp(client, phase, expected) {
  const {app, provider} = phase;
  const browser = client === 'browser';
  const expectedTitle = ['typing-title', 'corrected-title', 'next-invalid'].includes(phase.step) ? 'Atlas' : '';
  assert.equal(provider.title.value, expectedTitle);
  assert.equal(provider.notes.value, '');
  assert.equal(provider.query.value, '');
  assert.equal(provider.query.required, false);
  assert.equal(provider.query.description, 'Search by place.');
  assert.equal(provider.query.describedBy, client === 'extended' ? 'Search by place.' : '');
  const formState = {};
  if (browser) {
    const focus = {Title: 'title', Notes: 'notes', Reset: 'Reset'};
    assert.equal(app.focus, focus[expected.focus]);
    const invalidEvents = app.events.filter(([type]) => type === 'invalid');
    assert.deepEqual(['title', 'notes'].map(field => invalidEvents.filter(([, name]) => name === field).length), expected.attempts);
    assert.equal(app.events.filter(([type]) => type === 'reset').length, expected.reset ? 1 : 0);
    assert(!app.events.some(([type]) => type === 'submit'));
    const query = app.fields.find(item => item.name === 'query');
    assert.equal(query.required, false);
    assert.equal(query.invalid, false);
    assert.deepEqual(query.visible, ['Search by place.']);
  } else {
    assert.equal(app.attempts, expected.attempts[1]);
    assert.equal(app.resets, expected.reset ? 1 : 0);
  }
  for (const [i, field] of ['title', 'notes'].entries()) {
    const invalid = expected.invalid[i];
    const text = textFor(field, invalid);
    const surface = provider[field];
    assert(surface.runtimeId.length > 0);
    if (browser) {
      const dom = app.fields.find(item => item.name === field);
      assert(dom && dom.required && dom.validates);
      assert.equal(dom.invalid, invalid);
      assert.equal(dom.value, surface.value);
      assert.deepEqual(dom.visible, [text]);
      assert.deepEqual(dom.describedBy, [text]);
      assert.equal(dom.errorMessage, null);
      assert.equal(surface.required, true);
      assert.equal(surface.valid, !invalid);
      assert.equal(surface.description, text);
      assert.equal(surface.describedBy, '');
    } else {
      assert.equal(app[field + 'Invalid'], invalid);
      const stock = client === 'stock';
      assert.equal(surface.required, !stock);
      assert.equal(surface.valid, stock ? null : !invalid);
      assert.equal(surface.description, stock ? (invalid ? 'Required. Invalid. ' : 'Required. ') + text : text);
      assert.equal(surface.describedBy, stock ? '' : text);
    }
    formState[field] = {invalid, message: text, required: surface.required, valid: surface.valid,
      description: surface.description, helpText: surface.helpText, describedBy: surface.describedBy};
  }
  return formState;
}

export function reportFormReader(directory) {
  const run = receipt(join(directory, 'form-phases.json'));
  assert(['browser', 'stock', 'extended'].includes(run.client));
  assert.deepEqual(run.phases.map(({step}) => step), steps.map(({step}) => step));
  const speech = records(join(directory, 'nvda-speech.jsonl'));
  const startup = speech.find(event => event.event === 'ready');
  assert(startup);
  assert.equal(startup.version, '2026.3.2');
  assert.equal(startup.synth, 'espeak');
  assert.equal(startup.language.replace('_', '-').toLowerCase(), 'en-us');
  assert.equal(startup.volume, 0);
  assert(speech.some(event => event.event === 'uia-ready' && event.ms < run.phases[0].from));
  const target = run.client === 'browser' ? 'browser' : 'native';
  const cleanup = receipt(join(directory, 'cleanup.json'));
  assert(!cleanup.originalWindowAvailable || cleanup.foregroundRestored);
  if (target === 'browser') {
    const metadata = records(join(directory, 'browser.jsonl')).find(event => event.event === 'browser-ready');
    assert(metadata);
    assert.equal(metadata.browserVersion, '141.0.7390.37');
    assert.equal(metadata.upstream, upstream.commit);
    assert.equal(metadata.versions[upstream.name], upstream.version);
    assert.equal(metadata.processId, run.process);
  }
  const baselineProvider = run.phases[0].provider;
  const result = [];
  for (const [i, phase] of run.phases.entries()) {
    const {step, from, to, before, provider} = phase;
    const expected = steps[i];
    assert(Number.isInteger(from) && Number.isInteger(to) && to > from && to - from < 3000);
    if (i) assert(from > run.phases[i - 1].to);
    assert.equal(before.focus.trim(), expected.before);
    const label = provider.focus.trim();
    assert.equal(label, expected.focus);
    const field = label.toLowerCase();
    if (messages[field]) assert.deepEqual(provider.focusRuntimeId, provider[field].runtimeId);
    for (const editor of ['title', 'notes', 'query']) {
      assert.deepEqual(provider[editor].runtimeId, baselineProvider[editor].runtimeId, `The ${editor} provider node changed in ${step}.`);
    }
    const nvdaFocus = speech.find(event => event.event === 'focus' && event.phase === target &&
      event.step === step && event.ms >= from && event.ms < to && sameFocus({focus: event}, provider));
    assert(nvdaFocus, `NVDA did not witness the focus for ${step}.`);
    const state = verifyApp(run.client, phase, expected);
    const message = expected.requiredMessage ? state[expected.requiredMessage].message : null;
    const latency = requirePhaseMessage(speech, target, phase, message);
    const submissions = speechDuring(speech, target, phase);
    let spokeInvalid = null;
    if (latency !== null) {
      const announcement = submissions.find(event => event.ms - from === latency && speechText(event).includes(message));
      const parts = announcement.text.map(part => part.trim());
      const invalid = state[expected.requiredMessage].invalid;
      if (run.client === 'stock') {
        assert(parts.includes(`${invalid ? 'Required. Invalid.' : 'Required.'} ${message}`));
        spokeInvalid = invalid;
      } else {
        assert(parts.includes('required'));
        spokeInvalid = parts.includes('invalid entry');
        assert(invalid || !spokeInvalid, `NVDA submitted an invalid state for corrected or reset ${label}.`);
      }
    }
    result.push({step, focus: label, adapter: nvdaFocus.adapter, state, latency, spokeInvalid,
      speech: submissions.map(event => ({afterMs: event.ms - from, focus: event.focus?.name, text: speechText(event)}))});
  }
  return {client: run.client, phases: result};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const directories = process.argv.slice(2);
  assert(directories.length === 3, 'Supply browser, stock and extended reader sessions.');
  const reports = directories.map(reportFormReader);
  assert.deepEqual(reports.map(({client}) => client), ['browser', 'stock', 'extended']);
  console.log(JSON.stringify(reports, null, 2));
}
