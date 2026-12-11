// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const readConfig = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const {profiles} = readConfig('../examples/menus-consumer/src/trajectory-cases.json');
const scenarios = readConfig('../examples/menus-consumer/src/motion-routing-cases.json');
const {s2} = readConfig('../research/upstreams.json');
const specificMarks = {
  'cross-commit': ['aim', 'cross', 'child', 'commit', 'restored'],
  'leave-reenter': ['leave', 'reenter'],
  'keyboard-takeover': ['aim', 'cross', 'keyboard', 'commit', 'restored'],
  'reopen-child': ['child', 'close', 'reopen'],
  'exit-hit': ['child', 'close', 'exit-click'],
  'reopen-root': ['aim', 'cross', 'keyboard', 'commit', 'reopen'],
};

const panel = (sample, role) => sample.panels.find(item => item.role === role);
const partial = item => Boolean(item && item.opacity > 0 && item.opacity < 1);
const childOpen = (sample, browser) => browser ? sample.branch.includes('Travel') : sample.childOpen;
const location = ({bounds}) => [bounds.x, bounds.y, bounds.width, bounds.height];

export function checkEntry(sample, side, label) {
  const root = panel(sample, 'root');
  const child = panel(sample, 'child');
  assert.ok(root && partial(child) && !child.exiting, `${label} partial mounted entry`);
  assert.equal(child.bounds.x > root.bounds.x ? 'right' : 'left', side, `${label} physical side`);
  return child;
}

export function checkStableFocus(trace, restored, label) {
  const beginning = trace.marks.settled.at;
  const states = trace.frames.filter(sample => sample.at >= beginning);
  assert.ok(states.length >= 2 && trace.final.at - beginning >= 100, `${label} continuous settled-focus record`);
  for (const sample of [trace.marks.settled, ...states, trace.final]) {
    assert.equal(sample.triggerFocused, restored, `${label} settled trigger focus`);
    if (restored) {
      assert.equal(sample.focus, 'trajectory-trigger', `${label} original trigger identity`);
      assert.deepEqual(sample.panels, [], `${label} panels must finish before focus restoration`);
    } else {
      assert.equal(sample.expanded, true, `${label} reopened root stays open`);
    }
  }
}

// A short child reversal leaves the root on screen. Check both sides
// of that boundary so a delayed return cannot overwrite a host transfer.
export function checkExitTransfer(trace, after, side, label) {
  const {marks, frames, events, final} = trace;
  const before = marks['before-transfer'];
  const {commit, transfer, settled} = marks;
  assert.equal(trace.side, side, label + ' placement');
  assert.deepEqual(events.map(event => [event.type, event.key]), [['action', 'target']], label + ' action');
  assert.ok(commit.at < before.at && before.at <= transfer.at && transfer.at < settled.at,
    label + ' transfer interval');
  assert.equal(commit.focus, 'Target', label + ' focused command');
  checkEntry(marks.entry, side, label);
  assert.equal(marks.child.hit, 'Target', label + ' pointer hit');
  assert.ok(marks.entry.at < marks.child.at && marks.child.at <= commit.at, label + ' entry interval');
  assert.ok(partial(panel(commit, 'child')) && panel(commit, 'child').exiting, label + ' child reversal');
  for (const sample of [before, transfer]) {
    assert.ok(partial(panel(sample, 'root')) && panel(sample, 'root').exiting, label + ' visible root');
    const child = panel(sample, 'child');
    assert.equal(Boolean(child), !after, label + ' child visibility');
    if (!after) assert.ok(partial(child) && child.exiting, label + ' child exiting');
  }
  assert.equal(before.hostFocused, false, label + ' premature transfer');
  const samples = frames.filter(sample => sample.at >= transfer.at);
  assert.ok(samples.filter(sample => sample.at >= settled.at && sample.at <= final.at).length >= 2
    && final.at - settled.at >= 100, label + ' sustained transfer');
  for (const sample of [commit, before, ...frames.filter(s => s.at >= commit.at), transfer, settled, final]) {
    assert.equal(sample.triggerFocused, false, label + ' unexpected trigger focus');
    assert.equal(sample.expanded, false, label + ' root reopened');
  }
  for (const sample of [transfer, ...samples, settled, final]) {
    assert.equal(sample.hostFocused, true, label + ' host lost focus');
    assert.equal(sample.focus, 'Next field', label + ' host identity');
    assert.deepEqual(sample.actions, ['target'], label + ' action order');
  }
  assert.deepEqual(settled.panels, [], label + ' settled surfaces');
  assert.deepEqual(final.panels, [], label + ' final surfaces');
}

function checkMatrix(report) {
  const data = report.motionRouting;
  assert.deepEqual(Object.keys(data).sort(), profiles.map(profile => profile.name).sort(), 'placement matrix');
  for (const {name, side} of profiles) {
    assert.deepEqual(Object.keys(data[name]).sort(), [...scenarios].sort(), `${name} scenario matrix`);
    for (const [scenario, trace] of Object.entries(data[name])) {
      const label = `${name} ${scenario}`;
      assert.equal(trace.side, side, label);
      const marks = ['entry', ...specificMarks[scenario], 'settled'];
      assert.deepEqual(Object.keys(trace.marks).sort(), [...marks].sort(), `${label} step matrix`);
      let previous = -1;
      for (const sample of trace.frames) {
        assert.ok(Number.isFinite(sample.at) && sample.at > previous, `${label} frame clock`);
        previous = sample.at;
      }
      assert.ok(trace.frames.length >= 3 && trace.final.at >= previous, `${label} frame coverage`);
      previous = -1;
      for (const step of [...marks, 'final']) {
        const sample = step === 'final' ? trace.final : trace.marks[step];
        assert.ok(Number.isFinite(sample.at) && sample.at >= previous, `${label} ${step} step clock`);
        previous = sample.at;
        assert.equal(typeof sample.triggerFocused, 'boolean', `${label} ${step} focus evidence`);
        assert.equal(typeof sample.hit, 'string', `${label} ${step} hit evidence`);
        assert.equal(new Set(sample.panels.map(item => item.role)).size, sample.panels.length, `${label} panel identity`);
        for (const item of sample.panels) {
          assert.ok(Number.isInteger(item.id) && item.id > 0 && Number.isFinite(item.opacity)
            && item.opacity >= 0 && item.opacity <= 1, `${label} panel sample`);
          assert.ok(location(item).every(Number.isFinite) && item.bounds.width > 0 && item.bounds.height > 0,
            `${label} panel geometry`);
        }
      }
    }
  }
  return data;
}

function checkTrajectory(trace, scenario, side, browser, label) {
  const {marks, frames, final, events} = trace;
  const entering = checkEntry(marks.entry, side, label);
  assert.equal(childOpen(marks.entry, browser), true, `${label} live entry`);

  const action = scenario === 'cross-commit' ? 'target'
    : ['keyboard-takeover', 'reopen-root'].includes(scenario) ? 'adjacent' : null;
  const callbacks = events.filter(event => event.type === 'action');
  assert.deepEqual(callbacks.map(event => event.key), action ? [action] : [], `${label} callback chronology`);
  assert.deepEqual(final.actions, action ? [action] : [], `${label} final callback state`);

  if (marks.cross) {
    const {cross, aim} = marks;
    assert.ok(cross.at - aim.at >= 50, `${label} pointer sample spacing`);
    assert.ok(partial(panel(cross, 'child')) && childOpen(cross, browser), `${label} moving across while entering`);
    assert.equal(cross.hit, '', `${label} protected parent hit`);
    assert.equal(cross.focus, 'Travel', `${label} protected branch focus`);
    assert.deepEqual(cross.actions, [], `${label} crossing does not activate`);
  }
  if (marks.child) {
    assert.equal(marks.child.hit, 'Target', `${label} child hit`);
    assert.ok(partial(panel(marks.child, 'child')), `${label} child is hit before entry completes`);
  }
  if (marks.reenter) {
    assert.equal(marks.leave.hit, '', `${label} leave hit`);
    assert.equal(marks.reenter.hit, 'Target', `${label} reentry hit`);
    assert.equal(final.focus, 'Target', `${label} reentry focus`);
    const child = panel(marks.reenter, 'child');
    assert.ok(partial(child), `${label} reentry before entry completes`);
    assert.equal(child.id, entering.id, `${label} same child on reentry`);
    assert.deepEqual(location(child), location(entering), `${label} entry geometry holds`);
  }
  if (marks.keyboard) {
    assert.equal(marks.keyboard.focus, 'Adjacent', `${label} keyboard takeover`);
    assert.equal(childOpen(marks.keyboard, browser), false, `${label} keyboard closes the branch`);
    const child = panel(marks.keyboard, 'child');
    assert.ok(partial(child) && child.exiting, `${label} keyboard cancels during entry`);
  }
  if (marks.close) {
    assert.equal(marks.close.focus, 'Travel', `${label} logical back focus`);
    assert.equal(marks.close.hit, '', `${label} exiting child has no hit`);
    assert.equal(childOpen(marks.close, browser), false, `${label} logical child close`);
    const child = panel(marks.close, 'child');
    assert.ok(partial(child) && child.exiting && child.id === entering.id, `${label} old child still painted`);
    if (scenario === 'reopen-child') {
      const resumed = panel(marks.reopen, 'child');
      assert.ok(partial(resumed) && !resumed.exiting, `${label} reversal before exit completes`);
      assert.equal(resumed.id, entering.id, `${label} same surface reverses`);
      assert.deepEqual(location(resumed), location(entering), `${label} reversal geometry holds`);
      assert.equal(final.focus, 'Target', `${label} resumes focused row`);
    } else {
      assert.equal(marks['exit-click'].hit, '', `${label} click passes the exiting row`);
      assert.equal(panel(marks['exit-click'], 'child')?.exiting, true, `${label} click while child still paints`);
      assert.equal(final.triggerFocused, true, `${label} eventual trigger after outside click`);
    }
  }
  if (action) {
    const {commit, restored, reopen} = marks;
    assert.ok(Number.isFinite(callbacks[0].at) && callbacks[0].at > marks.cross.at && callbacks[0].at <= commit.at,
      `${label} action timestamp`);
    assert.equal(commit.expanded, false, `${label} commit closes logically`);
    assert.deepEqual(commit.actions, [action], `${label} commit action`);
    assert.equal(commit.triggerFocused, false, `${label} trigger cannot take focus while the menu exits`);
    assert.equal(commit.focus, action === 'target' ? 'Target' : 'Adjacent', `${label} first focus after commit`);
    assert.equal(panel(commit, 'root')?.exiting, true, `${label} commit begins root exit`);
    if (restored) {
      assert.ok(frames.some(sample => sample.at > commit.at && sample.at < restored.at
        && partial(panel(sample, 'root')) && panel(sample, 'root').exiting && !sample.triggerFocused),
      `${label} painted exit before focus restoration`);
      const closing = frames.filter(sample => sample.at > commit.at && sample.at < restored.at);
      assert.ok(closing.every(sample => !sample.panels.length || !sample.triggerFocused), `${label} premature trigger focus`);
      if (scenario === 'cross-commit') {
        assert.ok(closing.some(sample => partial(panel(sample, 'root')) && !panel(sample, 'child')),
          `${label} child disappears before root`);
      }
      assert.equal(restored.triggerFocused, true, `${label} first trigger restoration`);
      assert.deepEqual(restored.panels, [], `${label} no panels at first restoration`);
    } else {
      assert.ok(reopen.at > commit.at && reopen.expanded, `${label} reopen interrupts root exit`);
      assert.equal(panel(reopen, 'root')?.id, panel(commit, 'root').id, `${label} same root reverses`);
      const reopenedFocus = frames.find(sample => sample.at > reopen.at && sample.expanded && !sample.triggerFocused);
      assert.ok(reopenedFocus, `${label} reopening releases trigger focus`);
      assert.ok(frames.filter(sample => sample.at >= reopenedFocus.at).every(sample => !sample.triggerFocused),
        `${label} canceled restoration must not take focus from the reopened menu`);
    }
    checkStableFocus(trace, Boolean(restored), label);
  }
}

function main() {
  const [referenceDir, baselineDir, ...candidateDirs] = process.argv.slice(2);
  assert.ok(referenceDir && baselineDir && candidateDirs.length,
    'Usage: node tools/compare-menu-motion-routing.mjs CHROMIUM BASELINE CANDIDATE [CANDIDATE...]');
  const read = directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8'));
  const browser = read(referenceDir);
  const baseline = read(baselineDir);
  assert.equal(browser.upstream.commit, s2.commit);
  assert.ok(browser.browser);
  assert.equal(baseline.platform, 'windows');
  const reference = checkMatrix(browser);
  const earlier = checkMatrix(baseline);
  for (const {name, side} of profiles) {
    const cold = earlier[name]['cross-commit'];
    assert.equal(panel(cold.marks.entry, 'child')?.opacity, 1, `${name} baseline snaps on cold entry`);
    assert.equal(cold.marks.commit.triggerFocused, true, `${name} baseline focuses while still painted`);
    assert.equal(earlier[name]['reopen-child'].final.focus, 'Entry', `${name} baseline resets interrupted focus`);
    for (const scenario of scenarios) checkTrajectory(reference[name][scenario], scenario, side, true, `Chromium ${name} ${scenario}`);
  }
  for (const directory of candidateDirs) {
    const candidate = read(directory);
    assert.ok(['windows', 'linux'].includes(candidate.platform));
    assert.equal(candidate.backend, 'winit/software');
    const native = checkMatrix(candidate);
    assert.deepEqual(Object.keys(candidate.exitTransfers ?? {}).sort(), Object.keys(native).sort(), 'transfer placements');
    for (const {name, side} of profiles) {
      for (const phase of ['before', 'after']) {
        const key = 'host-' + phase + '-child-exit';
        checkExitTransfer(candidate.exitTransfers[name][key], phase === 'after', side, name + ' ' + key);
      }
      for (const scenario of scenarios) checkTrajectory(native[name][scenario], scenario, side, false, `native ${name} ${scenario}`);
    }
    console.log(`${directory}: ${profiles.length} placements × ${scenarios.length} animated paths compared with Chromium ${browser.browser}, ${profiles.length * 2} native focus transfers verified`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
