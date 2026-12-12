// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {verify, verifyRetained} from './compare.mjs';

const plan = JSON.parse(readFileSync(new URL('../../examples/menus-consumer/src/menu-depth-reader-cases.json', import.meta.url)));

function stockRoute() {
  const speech = [{event:'ready', version:'2026.3.2', synth:'espeak', language:'en-us', volume:0}];
  let open = false;
  const events = [];
  const steps = plan.map(({id, key, name, focus, levels, action}, index) => {
    const trigger = focus === 'trigger';
    const expandedBranches = [...'ABCDE'].slice(0, Math.max(0, levels - 1));
    if (focus === 'reader-peer-leaf') expandedBranches[4] = 'F';
    if (action) events.push(['action', action]);
    if (open !== (levels > 0)) {
      open = !open;
      events.push(['open', open]);
    }
    const inputMs = index * 1000 + 100;
    const runtimeId = [45, focus.endsWith('leaf') ? 100 : index + 1];
    const reader = {event:'focus', phase:'native', step:id, ms:inputMs + 50, name,
      role:trigger ? 'BUTTON' : 'LISTITEM', runtimeId, adapter:'NVDAObjects.UIA'};
    speech.push({...reader}, {event:'synth-submit', phase:'native', step:id, ms:inputMs + 75,
      focus:{runtimeId}, text:[name]});
    return {
      step:id, key, inputMs, sampleMs:inputMs + 600, reader,
      app:{event:'sample', step:id, open, key:focus, triggerFocused:trigger, events:[...events]},
      uia:{focused:{name, role:trigger ? 'ControlType.Button' : 'ControlType.ListItem', runtimeId,
        enabled:true, expanded:focus.endsWith('leaf') ? null : 'Collapsed'},
      expandedBranches, offRows:Array.from({length:levels}, () => ({role:'ControlType.ListItem', enabled:false}))},
    };
  });
  return {steps, speech};
}

test('checks the full route, including distinct same-name activations', () => {
  const {steps, speech} = stockRoute();
  const result = verify('stock', steps, speech);
  assert.deepEqual(result.actions, [['action', 'deep-leaf'], ['action', 'reader-peer-leaf']]);
  assert.equal(result.providerIdentities, 1);
});

test('rejects missing steps and reversed action and close', () => {
  const {steps, speech} = stockRoute();
  assert.throws(() => verify('stock', steps.slice(0, -1), speech), /Incomplete or reordered route/);
  steps.find(step => step.step === 'commit-primary').app.events.splice(1, 2, ['open', false], ['action', 'deep-leaf']);
  assert.throws(() => verify('stock', steps, speech), /open and action order/);
});

test('rejects a false deep focus, expanded ancestor or disabled state', () => {
  const {steps, speech} = stockRoute();
  const row = steps.find(step => step.step === 'primary');
  row.reader.name = 'Off';
  assert.throws(() => verify('stock', steps, speech), /NVDA focus name/);
  row.reader.name = 'Done';
  row.uia.expandedBranches.pop();
  assert.throws(() => verify('stock', steps, speech), /UIA expanded ancestor names/);
  row.uia.expandedBranches.push('E');
  row.uia.offRows[4].enabled = true;
  assert.throws(() => verify('stock', steps, speech), /UIA disabled row state/);
});

test('rejects a missing speech submission for the independently identified focused row', () => {
  const {steps, speech} = stockRoute();
  const omitted = speech.filter(event => event.event !== 'synth-submit' || event.step !== 'alternate');
  assert.throws(() => verify('stock', steps, omitted), /name submitted to the synth/);
});

test('rejects a false intermediate unavailable announcement even when settled focus is correct', () => {
  const {steps, speech} = stockRoute();
  speech.push({event:'synth-submit', phase:'native', step:'commit-primary', text:['unavailable'], focus:{name:'Done'}});
  assert.throws(() => verify('stock', steps, speech), /unavailable submitted/);
});

test('rejects an old UIA reference that activates the sibling or suppresses a normal fresh invoke', () => {
  const trace = {retainedId:[1], freshId:[2], invokeError:'ElementNotAvailableException',
    before:{open:true, key:'reader-peer-leaf', events:[['open', true]]},
    after:{open:true, events:[['open', true]]},
    fresh:{events:[['open', true], ['action', 'reader-peer-leaf'], ['open', false]]}};
  assert.equal(verifyRetained('stock', trace).sameProviderId, false);
  const activated = {...trace, after:{open:false, events:trace.fresh.events}};
  assert.throws(() => verifyRetained('extended', activated), /stale UIA invocation closed/);
  assert.throws(() => verifyRetained('stock', {...trace, fresh:null}), /fresh Invoke/);
});
