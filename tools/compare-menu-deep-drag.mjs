// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const plan = JSON.parse(await readFile(new URL('../examples/menus-consumer/src/menu-deep-drag-cases.json', import.meta.url)));
const {s2} = JSON.parse(await readFile(new URL('../research/upstreams.json', import.meta.url)));
const phases = ['prepared', 'ready', 'down', 'root', 'child', 'before-up', 'up', 'frame', 'settled'];
const split = levels => levels.split('').map(value => value === '1');
const hit = {
  leaf: 'Grand last', disabled: 'Grand disabled', branch: 'Inner', ancestor: 'Alpha',
  outside: null, 'reverse-ancestor': 'Alpha', 'reverse-outside': null,
  'root-to-leaf': 'Grand last', 'shield-grow': 'Grand last', 'opener-grow': 'Grand last'
};
const finitePoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const inside = ([x, y], [left, top, width, height]) =>
  x >= left && x < left + width && y >= top && y < top + height;

function expected(path) {
  const growth = path.endsWith('-grow');
  const opener = path === 'opener-grow';
  const ancestor = path.endsWith('ancestor');
  const stays = path === 'reverse-outside' || path === 'root-to-leaf' || path === 'branch';
  const up = stays ? (path === 'root-to-leaf' ? '100' : '111') : '000';
  const action = growth || path === 'leaf' ? 'grand-last' : ancestor ? 'alpha' : null;
  const movingFocus =
    ancestor ? 'Alpha' : path === 'leaf' || growth || path === 'reverse-outside' ? 'Grand last'
      : path === 'root-to-leaf' ? 'Branch' : 'Grand first';
  return {
    levels: [
      opener ? '000' : growth ? '100' : '111',
      opener ? '000' : growth ? '100' : '111',
      growth || path === 'root-to-leaf' ? '100' : '111',
      growth ? '110' : path === 'root-to-leaf' ? '100' : '111',
      path === 'root-to-leaf' ? '100' : '111',
      ancestor || path === 'root-to-leaf' ? '100' : '111',
      up, up, up
    ],
    movingFocus,
    stableFocus: stays ? movingFocus : growth ? 'body' : 'trigger',
    action,
    stays,
    target: hit[path],
    delivered: path === 'root-to-leaf' ? '' : hit[path] ?? ''
  };
}

const keys = (record, list) => assert.deepEqual(Object.keys(record).sort(), [...list].sort());
const events = (want, phase) => {
  const recorded = [['open', true]];
  if (phase < phases.indexOf('up')) return recorded;
  if (want.action) recorded.push(['action', want.action]);
  if (!want.stays) recorded.push(['open', false]);
  return recorded;
};

export function checkTrace(trace, layout, path, {browser, hostFocus = false, reduced = false}) {
  const want = expected(path);
  const {marks, input} = trace;
  keys(marks, phases);
  assert.deepEqual(trace.host, [], 'host clicks');
  assert.equal(trace.targetLabel, want.target, 'intended release row');
  assert.ok(finitePoint(trace.start) && finitePoint(trace.end), 'gesture geometry');
  const before = marks['before-up'];
  const presses = input.filter(event => event.type === 'pointerdown');
  const [press] = presses;
  assert.deepEqual(presses.map(event => event.point), [trace.start], 'one real press at the initial point');
  assert.ok(press.ms >= marks.ready.ms && press.ms <= marks.down.ms, 'press between captured states');
  const releases = input.filter(event => event.type === 'pointerup');
  const [release] = releases;
  assert.deepEqual(releases.map(event => event.point), [trace.end], 'one real release at the destination');
  assert.ok(release.ms >= before.ms && release.ms <= marks.up.ms, 'release between captured states');
  if (browser) {
    assert.equal(press.hit, path.startsWith('reverse') ? 'Grand last' : path === 'root-to-leaf' ? 'Alpha' : '',
      'actual Chromium press receiver');
    assert.equal(release.hit, want.delivered, 'actual Chromium release receiver');
    assert.equal(release.buttons, 0);
    assert.ok(input.some(event => event.type === 'pointermove' && event.buttons === 1 && finitePoint(event.point)),
      'Chromium moved with primary held');
  }
  const full = path.endsWith('-grow') ? before : marks.prepared;
  const bounds = full.bounds.map(box => browser && box ? [box.x,box.y,box.width,box.height] : box);
  for (const rect of bounds) {
    assert.ok(rect?.length === 4 && rect.every(Number.isFinite) && rect[2] > 0 && rect[3] > 0, 'measured pane');
  }
  const x = bounds.map(rect => rect[0]);
  assert.ok(layout === 'right' ? x[0] < x[1] && x[1] < x[2]
    : layout === 'left' ? x[0] > x[1] && x[1] > x[2]
      : x[0] > x[1] && x[1] < x[2], 'three-pane direction / collision flip');
  if (path.startsWith('reverse')) assert.ok(inside(trace.start, bounds[2]), 'press starts in the grandchild');
  else if (path === 'root-to-leaf') assert.ok(inside(trace.start, bounds[0]), 'press starts in the root');
  else if (path === 'opener-grow') {
    const {x} = plan.layouts.find(entry => entry.id === layout);
    assert.ok(inside(trace.start, [x, 48, 120, 32]), 'press starts on the trigger');
  } else assert.ok(bounds.every(rect => !inside(trace.start, rect)), 'press starts on the underlay');
  const pane = want.target === 'Alpha' ? 0 : want.target === 'Inner' ? 1 : want.target === null ? -1 : 2;
  if (pane < 0) assert.ok(bounds.every(rect => !inside(trace.end, rect)), 'release ends outside the stack');
  else assert.ok(inside(trace.end, bounds[pane]), 'release ends at the intended pane');
  const windows = path.startsWith('reverse') ? [2, 1, 0] : [0, 1, 2];
  for (const event of input) {
    assert.ok(Number.isFinite(event.ms) && event.ms >= 0 && finitePoint(event.point), 'pointer event sample');
  }
  const movement = input.filter(event => event.type === 'pointermove' || event.type === 'pointerdown');
  let previous = -1;
  for (const level of windows) {
    const next = movement.findIndex((event, index) => index > previous && inside(event.point, bounds[level]));
    assert.notEqual(next, -1, `pointer traversed pane ${level} in order`);
    previous = next;
  }
  let previousMark = -1;
  const sequence = path.startsWith('reverse')
    ? phases.map(phase => phase === 'root' ? 'child' : phase === 'child' ? 'root' : phase) : phases;
  for (const [index, phase] of sequence.entries()) {
    const mark = marks[phase];
    // A native pointer move to Alpha transfers keyboard focus before down.
    const levels = !browser && path === 'root-to-leaf' && phase === 'ready' ? '100' : want.levels[index];
    assert.ok(Number.isFinite(mark.ms) && mark.ms >= previousMark, `${phase} trace time`);
    previousMark = mark.ms;
    assert.deepEqual(mark.levels, split(levels), `${phase} open levels`);
    assert.deepEqual(mark.events, path === 'opener-grow' && index < 2 ? [] : events(want, index),
      `${phase} ordered callbacks`);
    assert.equal(mark.open, levels.startsWith('1'), `${phase} root state`);
  }
  const stableFocus = hostFocus ? 'after' : want.stableFocus === 'body' && !browser ? 'window' : want.stableFocus;
  if (path.endsWith('-grow')) {
    assert.equal(marks.root.focus, 'Branch', 'held focus on the root branch');
    assert.equal(marks.child.focus, 'Inner', 'held focus on the child branch');
  }
  assert.equal(before.focus, want.movingFocus, 'focus before release');
  const immediateFocus = hostFocus || (reduced && !browser && !want.stays) ? stableFocus : want.movingFocus;
  assert.equal(marks.up.focus, immediateFocus, 'focus immediately after release');
  assert.equal(marks.settled.focus, stableFocus, 'focus after settled exit');
  if (hostFocus) assert.equal(marks.frame.focus, 'after', 'host keeps focus during exit');
  if (reduced && !browser) {
    for (const mark of [marks.up, marks.frame]) {
      assert.deepEqual(mark.paint, mark.levels.map(open => open ? 1 : null), 'native reduced motion snaps paint');
      assert.equal(mark.focus, immediateFocus, 'focus after native snap');
    }
  }
  if (reduced && browser && !want.stays) {
    for (const mark of [marks.up, marks.frame]) {
      assert.ok(mark.paint[0] > 0 && mark.paint[0] <= 1, 'pinned Chromium still paints its exit');
      assert.equal(mark.focus, want.movingFocus, 'pinned Chromium retains exit focus');
    }
  }
  assert.deepEqual(marks.settled.paint, marks.settled.levels.map(open => open ? 1 : null),
    'settled panes agree with actual paint');
}

export function verify(report, browser, reduced) {
  if (reduced || Object.hasOwn(report, 'deepDragMotion')) {
    assert.equal(report.deepDragMotion, reduced ? 'reduce' : 'no-preference', 'recorded motion setting');
  }
  if (browser) {
    assert.deepEqual(report.upstream, s2, 'locked Spectrum release');
    assert.equal(report.browser, '141.0.7390.37', 'locked Chromium');
  } else {
    assert.ok(['windows', 'linux'].includes(report.platform), 'native platform');
    assert.equal(report.backend, 'winit/software', 'native renderer');
    assert.equal(report.input, 'in-window directed Slint WindowEvent', 'native input scope');
    if (Object.hasOwn(report, 'windowActive')) {
      assert.equal(report.windowActive, true, 'active native window before input');
    }
  }
  const matrix = report.deepDrag;
  keys(matrix, plan.layouts.map(layout => layout.id));
  const differences = [];
  for (const {id} of plan.layouts) {
    keys(matrix[id], plan.paths);
    for (const path of plan.paths) {
      try {
        checkTrace(matrix[id][path], id, path, {browser, reduced});
      } catch (error) {
        differences.push(`${id}/${path}: ${error.message}`);
      }
    }
  }
  if (!browser && !differences.length) {
    checkTrace(report.hostTransfer, 'right', 'shield-grow', {browser: false, reduced, hostFocus: true});
  }
  return differences;
}

async function main(args) {
  const reduced = args[0] === '--reduced-motion';
  const [ref, ...native] = reduced ? args.slice(1) : args;
  assert.ok(ref, 'usage: compare-menu-deep-drag.mjs [--reduced-motion] CHROMIUM [NATIVE ...]');
  for (const [index, directory] of [ref, ...native].entries()) {
    const report = JSON.parse(await readFile(join(directory, 'observed.json')));
    const differences = verify(report, index === 0, reduced);
    if (differences.length) {
      console.error(`${directory}: ${differences.length} mismatched paths\n${differences.join('\n')}`);
      process.exitCode = 1;
    } else {
      console.log(`${directory}: ${plan.layouts.length * plan.paths.length} held-drag paths passed${index ? ', plus one native host transfer' : ''}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
