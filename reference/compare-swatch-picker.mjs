import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual as equal, parseArgs} from 'node:util';

const [, , browserDir, nativeDir, ...options] = process.argv;
const {values} = parseArgs({args: options, options: {verify: {type: 'boolean'}, plan: {type: 'string'}}});
assert(browserDir && nativeDir, 'Usage: node reference/compare-swatch-picker.mjs <browser> <native> [--verify] [--plan <path>]');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const plan = await json(values.plan ?? new URL('./swatch-picker-cases.json', import.meta.url));
const pins = await json(new URL('../research/upstreams.json', import.meta.url));
const browser = await json(join(browserDir, 'browser.json'));
const native = await json(join(nativeDir, 'native.json'));
assert.deepEqual(browser.upstream, pins.s2);
assert.equal(native.scale, 1);

const comparable = ({action, focus, selected, requests}) => ({action, focus, selected, requests: requests.map(({key}) => key)});
const differences = [];
const callbackObservations = [];
const coverage = {};
for (const spec of plan.cases) for (const direction of ['ltr', 'rtl']) {
  if (spec.direction && direction !== spec.direction) continue;
  const name = spec.name + '-' + direction;
  const upstream = browser.profiles[name];
  const actual = native.profiles[name];
  assert(upstream && actual, 'Missing profile ' + name);
  assert.deepEqual(upstream.steps.map(step => step.action), spec.actions, name + ' browser actions');
  assert.deepEqual(actual.steps.map(step => step.action), spec.actions, name + ' native actions');
  for (const step of actual.steps) {
    const item = step.pickerOwnsFocus && step.focus !== 'list' ? step.focus : '';
    assert.equal(step.focusedItem, item, name + ' public focused key and measured focus ownership');
    if (values.verify && spec.name.startsWith('entry-')) assert.equal(step.hostKey, spec.selected, name + ' host key');
  }
  coverage[name] = {source: upstream.source, steps: spec.actions.length};
  if (spec.duplicate) {
    assert.deepEqual(upstream.items.map(item => item.authored), [spec.duplicate], name + ' S2 color-key collision');
    assert(upstream.steps.every(step => equal(step.selected, ['a']) && step.requests.length === 0), name);
    const selected = ['a', 'a', 'e', 'e', 'e', 'a', 'a', 'a', 'a'];
    const focus = ['a', 'e', 'e', 'e', 'a', 'a', 'a', 'after', 'a'];
    const requests = [[], [], ['e'], [], [], ['a'], [], [], []];
    if (values.verify) {
      assert.deepEqual(actual.steps.map(comparable),
        spec.actions.map((action, i) => ({action, focus: focus[i], selected: [selected[i]], requests: requests[i]})), name);
    }
    continue;
  }
  assert.equal(upstream.source, spec.disabled ? 'React Aria' : 'S2');
  assert.deepEqual(upstream.items.map(({authored, x, y, disabled, width, height}, i) => [authored, x, y, disabled, width, height]),
    [...spec.items].map((key, i) => [key, 36 * (direction === 'rtl' ? spec.columns - 1 - i % spec.columns : i % spec.columns),
      36 * Math.floor(i / spec.columns), Boolean(spec.disabled?.includes(key)), 32, 32]), name + ' browser geometry');
  if (spec.defaultColor && spec.items.includes('k')) {
    assert.deepEqual(upstream.steps.map(step => [step.focus, step.selected]), [['k', ['k']], ['after', ['k']], ['k', ['k']]], name);
    if (values.verify) {
      assert.deepEqual(actual.steps.map(step => [step.focus, step.selected]), [['e', []], ['after', []], ['e', []]], name);
      assert(actual.steps.every(step => step.hostKey === '' && step.requests.length === 0), name);
    }
    continue;
  }
  for (const [i, step] of upstream.steps.entries()) {
    const nativeStep = actual.steps[i];
    if (!equal(comparable(step), comparable(nativeStep))) {
      differences.push({profile: name, index: i, browser: comparable(step), native: comparable(nativeStep)});
    }
    if (step.requests.length || nativeStep.requests.length) {
      callbackObservations.push({profile: name, action: step.action, browser: step.requests, native: nativeStep.requests});
      if (values.verify) {
        for (const event of nativeStep.requests) assert.deepEqual(event.observed, [event.key], name + ' native callback sees assigned key');
        for (const event of step.requests) assert.deepEqual(event.observed, upstream.steps[i - 1].selected, name + ' browser callback sees host key');
      }
    }
  }
}
await writeFile(join(nativeDir, 'comparison.json'), JSON.stringify({coverage, differences, callbackObservations}, null, 2) + '\n');
console.log(`Compared ${Object.keys(coverage).length} profiles with ${differences.length} comparable transition differences`);
if (values.verify) assert.deepEqual(differences, []);
