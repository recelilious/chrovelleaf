// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const plan = JSON.parse(readFileSync(new URL('../examples/menus-consumer/src/trajectory-cases.json', import.meta.url), 'utf8'));

const travel = ['travel', 'Travel'];
const target = ['travel', 'Target'];
const adjacent = ['', 'Adjacent'];
const alternate = ['alternate', 'Alternate'];
const expected = {
  'cross-and-activate': [travel, travel, travel, target, ['', null, 'target']],
  'direct-sibling': [adjacent, alternate],
  'enter-then-switch': [travel, travel, travel, target, alternate, ['', null, 'alternate-leaf']],
  reverse: [travel, travel, travel, travel, adjacent],
  'leave-and-return': [travel, travel, travel, travel, adjacent],
  expiry: [travel, travel, travel, travel, adjacent],
  disabled: [travel],
  keyboard: [travel, travel, travel, adjacent, ['', null, 'adjacent']],
};

function profiles(report) {
  const data = report.pointerTrajectory;
  assert.deepEqual(Object.keys(data).sort(), plan.profiles.map(profile => profile.name).sort());
  for (const {name, side} of plan.profiles) {
    const scenarios = data[name];
    assert.deepEqual(Object.keys(scenarios).sort(), Object.keys(plan.scenarios).sort(), name);
    for (const [scenario, steps] of Object.entries(plan.scenarios)) {
      const {parent, child, trace, side: actualSide} = scenarios[scenario];
      assert.equal(actualSide, side, `${name} ${scenario}`);
      for (const bounds of [parent, child]) {
        assert.ok(Number.isFinite(bounds.x) && Number.isFinite(bounds.y));
        assert.ok(Number.isFinite(bounds.width) && bounds.width > 0);
        assert.ok(Number.isFinite(bounds.height) && bounds.height > 0);
      }
      assert.equal(child.x > parent.x ? 'right' : 'left', side);
      assert.deepEqual(trace.map(sample => sample.step), steps);
    }
  }
  return data;
}

export function assertSettledBrowserFocus(sample, label) {
  assert.ok(sample, `missing settled Chromium focus ${label}`);
  const {stableMs, ...focus} = sample;
  assert.ok(Number.isFinite(stableMs) && stableMs >= 100, `unstable Chromium focus ${label}`);
  assert.deepEqual(focus, {
    menuCount: 0,
    expanded: false,
    triggerId: 'trajectory-trigger',
    activeId: 'trajectory-trigger',
    activeTag: 'BUTTON',
    focus: 'Trajectory',
    triggerFocused: true,
  }, `settled Chromium focus ${label}`);
}

function main() {
  const [referenceDir, baselineDir, ...candidateDirs] = process.argv.slice(2);
  if (!referenceDir || !baselineDir || !candidateDirs.length) {
    throw new Error('Usage: node tools/compare-menu-pointer-trajectory.mjs CHROMIUM BASELINE CANDIDATE [CANDIDATE...]');
  }

  const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
  const reference = read(referenceDir);
  const baseline = read(baselineDir);
  const pins = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
  assert.ok(reference.browser);
  assert.equal(reference.upstream.commit, pins.s2.commit);
  assert.equal(baseline.platform, 'windows');
  assert.equal(baseline.backend, 'winit/software');

  const upstream = profiles(reference);
  const previous = profiles(baseline);
  for (const {name} of plan.profiles) {
    const diagonal = previous[name]['cross-and-activate'].trace;
    assert.equal(diagonal.find(sample => sample.step === 'cross').branch, '', `${name} baseline early close`);
    assert.deepEqual(diagonal.at(-1).actions, [], `${name} baseline loses target activation`);
  }

  for (const directory of candidateDirs) {
    const candidate = read(directory);
    assert.equal(candidate.backend, 'winit/software');
    assert.ok(['windows', 'linux'].includes(candidate.platform));
    const native = profiles(candidate);
    for (const {name} of plan.profiles) {
      for (const [scenario, events] of Object.entries(expected)) {
        const browser = upstream[name][scenario].trace;
        const current = native[name][scenario].trace;
        for (const [index, [branch, focus, action]] of events.entries()) {
          const label = `${name} ${scenario} ${browser[index].step}`;
          assert.equal(browser[index].branch, branch, `Chromium ${label}`);
          assert.equal(current[index].branch, branch, `native ${label}`);
          assert.deepEqual(browser[index].actions, action ? [action] : [], `Chromium action ${label}`);
          assert.deepEqual(current[index].actions, action ? [action] : [], `native action ${label}`);
          if (focus) {
            assert.equal(browser[index].focus, focus, `Chromium focus ${label}`);
            assert.equal(current[index].focusedLabel, focus, `native focus ${label}`);
          }
          if (action) {
            assertSettledBrowserFocus(browser[index].settledActivation, label);
            assert.equal(current[index].triggerFocused, true, `native restoration ${label}`);
          }
        }
      }
    }
    console.log(`${directory}: ${plan.profiles.length} placements × ${Object.keys(expected).length} scenarios matched Chromium ${reference.browser}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
