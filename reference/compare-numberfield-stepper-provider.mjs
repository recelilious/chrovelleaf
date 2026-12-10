import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {checkProviderModal, checkProviderRoute} from './numberfield-provider-check.mjs';

const [, , browserFile, nativeFile, ...flags] = process.argv;
const check = flags.includes('--check');
const requireDirectFocus = flags.includes('--require-direct-focus');
assert(browserFile && nativeFile && flags.length === Number(check) + Number(requireDirectFocus)
  && (!requireDirectFocus || check),
  'Usage: node reference/compare-numberfield-stepper-provider.mjs <browser JSON> <provider JSON> [--check [--require-direct-focus]]');
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const browser = read(browserFile);
const native = read(nativeFile);
const {s2} = read(new URL('../research/upstreams.json', import.meta.url));
assert.deepEqual(browser.reference, {version: s2.version, commit: s2.commit, chromium: '141.0.7390.37'});
assert(['UI Automation', 'AT-SPI'].includes(native.provider));
assert(['stock', 'extended'].includes(native.profile));
assert.equal(native.exit, 0, 'Fixture must exit successfully');

const order = ['increment', 'decrement'].flatMap(slot =>
  ['retain', 'depart'].flatMap(path => [
    'enabled', 'focus-request', 'focused-by-action', 'focused', 'disabled', 'disabled-action',
    ...(path === 'depart' ? ['departed', 'reenabled'] : ['reenabled', 'activated'])
  ].map(phase => [slot, path, phase])));
const keys = rows => rows.map(({slot, path, phase}) => [slot, path, phase]);
assert.deepEqual(keys(browser.rows), order, 'Chromium checkpoint order');
assert.deepEqual(keys(native.rows), order, 'Native checkpoint order');

const uia = native.provider === 'UI Automation';
const owner = name => ({
  'After provider amount': 'after-amount',
  'Increase Provider amount': 'increment',
  'Decrease Provider amount': 'decrement',
  'Provider amount': 'editor'
})[name] ?? name;
const normalize = stepper => uia ? {
  role: stepper.role === 'ControlType.Button' ? 'button' : stepper.role,
  disabled: !stepper.enabled, focusable: stepper.focusable, focused: stepper.focused
} : {
  role: stepper.role, disabled: !stepper.states.includes('enabled'),
  focusable: stepper.states.includes('focusable'), focused: stepper.states.includes('focused')
};
const differences = [];
const rows = [];
let cumulativeChanges = 0;
for (const [index, capture] of native.rows.entries()) {
  const ref = browser.rows[index];
  const key = [capture.slot, capture.path, capture.phase].join('/');
  assert(!ref.ax.stepper.ignored, `${key} Chromium AX node must be exposed`);
  assert.equal(capture.providerSamples.length, 2, `${key} expected two live provider samples`);
  if (capture.phase === 'enabled' || capture.phase === 'focused') cumulativeChanges = 0;
  cumulativeChanges += ref.dom.changes.length;
  const expectedInternal = {owner: ref.dom.owner, disabled: ref.dom.disabled,
    value: ref.dom.value, changes: cumulativeChanges, editorFocused: ref.dom.owner === 'editor'};
  const internal = {...capture.internal, owner: owner(capture.internal.owner)};
  const expectedProvider = {role: ref.ax.stepper.role, disabled: ref.ax.stepper.disabled ?? false,
    focusable: ref.ax.stepper.focusable ?? false, focused: ref.ax.stepper.focused ?? false,
    reportedOwners: [ref.dom.owner]};
  const provider = capture.providerSamples.map(sample => ({
    ...normalize(sample.stepper),
    reportedOwners: (uia ? [sample.focusedElement] : sample.focusedElements).map(owner).sort()
  }));
  const compare = (layer, observed, expected) => {
    for (const [property, value] of Object.entries(expected)) {
      if (JSON.stringify(observed[property]) !== JSON.stringify(value)) {
        differences.push({key, layer, property, expected: value, observed: observed[property]});
      }
    }
  };
  compare('fixture focus and value vs Chromium DOM', internal, expectedInternal);
  compare('provider settled samples', provider[1], provider[0]);
  compare('native provider vs Chromium AX and DOM', provider[1], expectedProvider);
  rows.push({key, chromiumDOM: ref.dom, chromiumAX: ref.ax, internal, provider, attempt: capture.attempt});
}

if (check) checkProviderRoute({provider: native.provider, differences, rows, requireDirectFocus});
if (requireDirectFocus) checkProviderModal(native);
console.log(JSON.stringify({reference: browser.reference, provider: native.provider,
  profile: native.profile, protocol: native.protocol ?? 'Win32', differences, rows, modal: native.modal}, null, 2));
