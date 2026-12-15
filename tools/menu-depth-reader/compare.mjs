// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const plan = JSON.parse(readFileSync(new URL('../../examples/menus-consumer/src/menu-depth-reader-cases.json', import.meta.url)));
const roles = {
  browser: {reader: 'MENUITEM'},
  stock: {reader: 'LISTITEM', uia: 'ControlType.ListItem'},
  extended: {reader: 'MENUITEM', uia: 'ControlType.MenuItem'},
};

export function verify(mode, steps, speech) {
  const role = roles[mode];
  assert(role, 'Unknown reader profile');
  const client = role.uia ? 'native' : 'browser';
  const ready = speech.filter(event => event.event === 'ready');
  assert.equal(ready.length, 1, 'Expected one real reader startup');
  assert.equal(ready[0].version, '2026.3.2', 'NVDA version');
  assert.equal(ready[0].synth, 'espeak', 'Speech synthesizer');
  assert.equal(ready[0].language, 'en-us', 'Speech language');
  assert.equal(ready[0].volume, 0, 'Speech observer volume');
  const unavailable = speech.filter(event => event.event === 'synth-submit' && event.phase === client &&
    plan.some(step => step.id === event.step) && event.text.some(text => /\bunavailable\b/i.test(text)));
  assert.deepEqual(unavailable.map(event => [event.step, event.focus?.name]), [],
    mode + ': unavailable submitted while traversing enabled commands');
  assert.deepEqual(steps.map(entry => entry.step), plan.map(step => step.id), 'Incomplete or reordered route');
  const expectedEvents = [];
  const published = new Map();
  let open = false;
  let previous = null;
  for (const [index, step] of plan.entries()) {
    const {app, reader, uia, inputMs, sampleMs, key} = steps[index];
    const error = field => mode + '/' + step.id + ': ' + field;
    assert.equal(key, step.key, error('input key'));
    assert(Number.isFinite(inputMs) && Number.isFinite(sampleMs) && inputMs <= sampleMs, error('input interval'));
    assert.equal(app?.event, 'sample', error('actual app sample'));
    assert.equal(app?.step, step.id, error('app sample identity'));
    if (step.action) expectedEvents.push(['action', step.action]);
    if (open !== (step.levels > 0)) {
      open = step.levels > 0;
      expectedEvents.push(['open', open]);
    }
    assert.deepEqual(app.events, expectedEvents, error('open and action order'));

    const trigger = step.focus === 'trigger';
    const branch = !trigger && !step.focus.endsWith('leaf');
    const expandedNames = [...'ABCDE'].slice(0, Math.max(0, step.levels - 1));
    if (step.focus === 'reader-peer-leaf') expandedNames[4] = 'F';
    if (client === 'browser') {
      assert.equal(app.levels, step.levels, error('DOM menu depth'));
      assert.equal(app.key, step.focus, error('DOM focus identity'));
      assert.equal(app.name, step.name, error('DOM focus name'));
      assert.equal(app.role, trigger ? 'button' : 'menuitem', error('DOM focus role'));
      assert.equal(app.expanded, trigger || branch ? 'false' : null, error('DOM expanded state'));
      assert.equal(app.popup, trigger ? 'true' : branch ? 'menu' : null, error('DOM popup type'));
      assert.deepEqual([...app.expandedBranches].sort(), expandedNames.map(name =>
        name === 'F' ? 'reader-peer' : 'branch-' + ('ABCDE'.indexOf(name) + 1)).sort(), error('DOM expanded ancestor identities'));
      assert.equal(app.disabled.length, step.levels, error('DOM disabled rows'));
      for (const rows of app.disabled) {
        assert.equal(rows.length, 1, error('one disabled sibling in each menu'));
        assert.equal(rows[0][1], 'Off', error('DOM disabled row name'));
      }
    } else {
      assert.equal(app.open, open, error('native open state'));
      assert.equal(app.triggerFocused, trigger, error('native trigger focus'));
      if (open) assert.equal(app.key, step.focus, error('native focus identity'));
      assert.equal(uia?.focused?.name, step.name, error('UIA focus name'));
      assert.equal(uia.focused.role, trigger ? 'ControlType.Button' : role.uia, error('UIA focus role'));
      assert.equal(uia.focused.enabled, true, error('UIA enabled focus'));
      assert.equal(uia.focused.expanded, trigger || branch ? 'Collapsed' : null, error('UIA focused expanded state'));
      assert.deepEqual([...uia.expandedBranches].sort(), expandedNames, error('UIA expanded ancestor names'));
      assert.deepEqual(uia.focused.runtimeId, reader?.runtimeId, error('UIA and reader identity'));
      assert.equal(uia.offRows.length, step.levels, error('UIA disabled row count'));
      for (const row of uia.offRows) {
        assert.equal(row.role, role.uia, error('UIA disabled row role'));
        assert.equal(row.enabled, false, error('UIA disabled row state'));
      }
    }

    assert.equal(reader?.event, 'focus', error('NVDA focused object'));
    assert.equal(reader.step, step.id, error('NVDA step'));
    assert.equal(reader.phase, client, error('NVDA phase'));
    assert.equal(reader.name, step.name, error('NVDA focus name'));
    assert.equal(reader.role, trigger ? 'BUTTON' : role.reader, error('NVDA focus role'));
    assert.equal(reader.adapter, client === 'browser' ? 'NVDAObjects.UIA.chromium' : 'NVDAObjects.UIA', error('NVDA UIA route'));
    assert(Array.isArray(reader.runtimeId) && reader.runtimeId.length > 0, error('NVDA runtime identity'));
    assert(speech.some(event => event.event === 'focus' && event.step === step.id &&
      event.ms === reader.ms && event.name === reader.name && event.role === reader.role &&
      JSON.stringify(event.runtimeId) === JSON.stringify(reader.runtimeId)), error('focus corroborated by raw observer'));
    if (step.focus.endsWith('leaf')) published.set(step.focus, reader.runtimeId);
    if (previous !== step.focus) {
      assert(speech.some(event => event.event === 'synth-submit' && event.phase === client &&
        event.step === step.id && event.ms >= inputMs && event.ms <= sampleMs &&
        JSON.stringify(event.focus?.runtimeId) === JSON.stringify(reader.runtimeId) &&
        event.text.some(word => word.trim() === step.name)), error('name submitted to the synth on focus change'));
    }
    previous = step.focus;
  }
  assert.equal(published.size, 2, 'Both repeated-label identities must be visited');
  const providerIdentities = new Set([...published.values()].map(id => JSON.stringify(id))).size;
  if (client === 'browser') assert.equal(providerIdentities, 2, 'Repeated-label Chromium provider identity');
  return {mode, checks: steps.length, falseUnavailable: unavailable.length, providerIdentities,
    actions: expectedEvents.filter(([event]) => event === 'action')};
}

export function verifyRetained(mode, trace) {
  assert(['stock', 'extended'].includes(mode), 'Unknown retained UIA profile');
  assert(Array.isArray(trace.retainedId) && trace.retainedId.length > 0, 'Missing old UIA identity');
  assert(Array.isArray(trace.freshId) && trace.freshId.length > 0, 'Missing new UIA identity');
  assert.deepEqual(trace.before.events, [['open', true]], 'Sibling should be open before the stale invocation');
  assert.equal(trace.before.key, 'reader-peer-leaf', 'The sibling command should be focused');
  assert.equal(trace.after.open, true, mode + ': the stale UIA invocation closed the replacement');
  assert.deepEqual(trace.after.events, trace.before.events, mode + ': the stale UIA invocation emitted an action');
  assert.deepEqual(trace.fresh?.events, [['open', true], ['action', 'reader-peer-leaf'], ['open', false]],
    mode + ': fresh Invoke must activate the second command exactly once');
  return {mode, staleError: trace.invokeError, sameProviderId: JSON.stringify(trace.retainedId) === JSON.stringify(trace.freshId)};
}

function records(directory, name) {
  return readFileSync(join(directory, name), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 7,
    'Pass the Chromium, stock and extended reader directories followed by both retained UIA directories');
  const results = Object.keys(roles).map((mode, index) => {
    const directory = process.argv[index + 2];
    return verify(mode, records(directory, 'steps.jsonl'), records(directory, 'nvda-speech.jsonl'));
  });
  const retained = process.argv.slice(5).map((directory, index) => verifyRetained(index ? 'extended' : 'stock',
    JSON.parse(readFileSync(join(directory, 'retained-uia.json'), 'utf8'))));
  console.log(JSON.stringify({results, retained}));
}
