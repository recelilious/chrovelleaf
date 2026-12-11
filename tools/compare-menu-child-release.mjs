// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const {s2} = read(new URL('../research/upstreams.json', import.meta.url));
const plan = read(new URL('../examples/menus-consumer/src/menu-child-release-cases.json', import.meta.url));
const policies = ['keep-child', 'multiple-parent', 'transfer-parent'];
const opens = [['open', true]];
const close = ['open', false];
const exact = (object, names, label) => assert.deepEqual(Object.keys(object ?? {}).sort(), [...names].sort(), label);
const expectedHit = {child: 'Child last', 'child-disabled': 'Child disabled', 'child-padding': 'Branch',
  parent: 'Alpha', 'parent-disabled': 'Blocked', 'parent-padding': 'Commands', branch: 'Branch',
  gap: '', reverse: '', outside: '', 'outside-move': ''};

function checkState(state, open, focus, events, label) {
  assert.ok(state, `${label} state`);
  assert.equal(state.open, open, `${label} root state`);
  assert.equal(state.child, open, `${label} child state`);
  assert.equal(state.focus, focus, `${label} actual focus`);
  assert.deepEqual(state.events, events, `${label} callback order`);
  assert.deepEqual(state.host, [], `${label} consumed host click`);
  assert.ok(Number.isFinite(state.ms) && state.ms >= 0, `${label} time`);
}

function pointIn(point, bounds) {
  const [x, y] = point;
  const [left, top, width, height] = Array.isArray(bounds)
    ? bounds : [bounds.x, bounds.y, bounds.width, bounds.height];
  return x >= left && x < left + width && y >= top && y < top + height;
}

function checkTargets(trace, path, browser, label) {
  const {start, end, parent, child, hit} = trace.targets;
  assert.ok(start.length === 2 && end.length === 2 && [...start, ...end].every(Number.isFinite), `${label} points`);
  const reverse = path.startsWith('reverse');
  assert.equal(pointIn(start, child), reverse, `${label} origin in child`);
  if (!reverse) assert.equal(pointIn(start, parent), false, `${label} origin outside parent`);
  const childDestination = path.startsWith('child') || path === 'keep-child';
  const parentDestination = path.startsWith('parent') || ['branch', 'multiple-parent', 'transfer-parent'].includes(path);
  if (childDestination) assert.equal(pointIn(end, child), true, `${label} destination in child`);
  else if (parentDestination) assert.equal(pointIn(end, parent), true, `${label} destination in parent`);
  else {
    assert.equal(pointIn(end, child), false, `${label} destination outside child`);
    assert.equal(pointIn(end, parent), false, `${label} destination outside parent`);
  }
  if (browser) {
    assert.equal(hit, expectedHit[path.replace(/-held$/, '')], `${label} browser target`);
    const physical = trace.input.filter(event => event.ms >= trace.states.ready.ms
      && ['pointerdown', 'pointerup'].includes(event.type));
    assert.deepEqual(physical.map(e => [e.type, e.buttons, e.x, e.y]), [
      ['pointerdown', 1, ...start], ['pointerup', 0, ...end]
    ], `${label} pointer capture sequence`);
    assert.ok(physical.every(e => e.child && e.childPainted), `${label} child receives the actual release phase`);
    assert.equal(physical[1].focus, reverse ? 'Child last' : path === 'outside' ? 'body' : 'Child first',
      `${label} pointerup focus`);
  }
}

export function checkTrace(trace, path, browser, label) {
  const {states} = trace;
  const held = path.endsWith('-held');
  exact(states, ['ready', 'down', 'move', 'up', 'frame', 'settled', ...(held ? ['held'] : [])], `${label} states`);
  checkTargets(trace, path, browser, label);
  const reverse = path.startsWith('reverse');
  const readyFocus = reverse && !browser ? 'Child last' : 'Child first';
  checkState(states.ready, true, readyFocus, opens, `${label} ready`);
  checkState(states.down, true, reverse ? 'Child last' : browser ? 'body' : 'Child first', opens, `${label} down`);
  const movedFocus = reverse ? 'Child last'
    : browser && ['outside', 'outside-held'].includes(path) ? 'body' : 'Child first';
  checkState(states.move, true, movedFocus, opens, `${label} move`);
  if (held) {
    checkState(states.held, true, reverse ? 'Child last' : 'Child first', opens, `${label} held`);
    assert.ok(states.held.ms - states.move.ms >= 280, `${label} held duration`);
  }
  for (const name of ['ready', 'down', 'move', ...(held ? ['held'] : [])]) {
    assert.equal(states[name].childPainted, true, `${label} ${name} child paint`);
    assert.equal(states[name].childOpacity, 1, `${label} ${name} settled child opacity`);
  }
  const keepsOpen = reverse || ['branch', 'keep-child', 'multiple-parent'].includes(path);
  const target = path.startsWith('child') && !['child-padding', 'child-disabled'].includes(path) || path === 'keep-child'
    ? 'child-last'
    : ['parent', 'parent-held', 'multiple-parent', 'transfer-parent'].includes(path) ? 'alpha' : null;
  const events = [...opens];
  if (path === 'multiple-parent') events.push(['select', ['alpha']]);
  if (target) events.push(['action', target]);
  if (!keepsOpen) events.push(close);
  const earlyFocus = reverse ? 'Child last' : path === 'outside' ? (browser ? 'body' : 'Branch')
    : path === 'transfer-parent' ? 'after' : 'Child first';
  const laterFocus = keepsOpen || path === 'transfer-parent' ? earlyFocus
    : browser && path === 'outside' ? 'body' : 'trigger';
  checkState(states.up, keepsOpen, earlyFocus, events, `${label} up`);
  checkState(states.frame, keepsOpen, earlyFocus, events, `${label} first frame`);
  assert.equal(states.frame.painted, true, `${label} visible root after release`);
  assert.equal(states.frame.childPainted, true, `${label} visible child after release`);
  assert.equal(states.frame.exiting, !keepsOpen, `${label} root exit phase`);
  checkState(states.settled, keepsOpen, laterFocus, events, `${label} settled`);
  assert.equal(states.settled.painted, keepsOpen, `${label} settled root paint`);
  assert.equal(states.settled.childPainted, keepsOpen, `${label} settled child paint`);
}

export function checkMatrix(report, browser, label) {
  const matrix = report.childRelease;
  exact(matrix, plan.modes, `${label} trigger modes`);
  let count = 0;
  for (const mode of plan.modes) {
    const paths = [...plan.paths];
    if (mode === 'press') paths.push(...plan.timed, ...(browser ? [] : policies));
    exact(matrix[mode], paths, `${label} ${mode} paths`);
    for (const path of paths) {
      checkTrace(matrix[mode][path], path, browser, `${label} ${mode} ${path}`);
      count++;
    }
  }
  return count;
}

function main() {
  const [referenceDir, baselineDir, ...candidates] = process.argv.slice(2);
  assert.ok(referenceDir && baselineDir && candidates.length,
    'Usage: node tools/compare-menu-child-release.mjs CHROMIUM BASELINE CANDIDATE [CANDIDATE...]');
  const report = dir => read(join(dir, 'observed.json'));
  const browser = report(referenceDir);
  assert.deepEqual(browser.upstream, s2);
  assert.equal(browser.browser, '141.0.7390.37');
  const compared = checkMatrix(browser, true, 'Chromium');
  const baseline = report(baselineDir);
  assert.equal(baseline.platform, 'windows');
  assert.equal(baseline.backend, 'winit/software');
  for (const mode of plan.modes) {
    for (const path of ['child', 'parent', 'branch']) {
      const base = baseline.childRelease[mode][path].states;
      checkState(base.down, true, 'Child first', opens, `baseline ${mode} ${path} down`);
      checkState(base.frame, false, 'Branch', [...opens, close], `baseline ${mode} ${path} release`);
    }
  }
  for (const directory of candidates) {
    const native = report(directory);
    assert.ok(['windows', 'linux'].includes(native.platform));
    assert.equal(native.backend, 'winit/software');
    const count = checkMatrix(native, false, directory);
    console.log(`${directory}: ${compared} paths compared with Chromium and ${count - compared} native policy paths`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
