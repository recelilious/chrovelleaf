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

export function checkTrace(trace, layout, path, browser, hostFocus = false) {
  const want = expected(path);
  const {marks, input} = trace;
  keys(marks, phases);
  assert.deepEqual(trace.host, [], 'host clicks');
  assert.equal(trace.targetLabel, want.target, 'intended release row');
  assert.ok(finitePoint(trace.start) && finitePoint(trace.end), 'gesture geometry');
  const before = marks['before-up'];
  assert.deepEqual(input.filter(event => event.type === 'pointerdown').map(event => event.point),
    [trace.start], 'one real press at the initial point');
  const releases = input.filter(event => event.type === 'pointerup');
  const [release] = releases;
  assert.deepEqual(releases.map(event => event.point), [trace.end], 'one real release at the destination');
  assert.ok(release.ms >= before.ms && release.ms <= marks.up.ms, 'release between captured states');
  if (browser) {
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
  assert.equal(marks.up.focus, hostFocus ? 'after' : want.movingFocus, 'focus immediately after release');
  assert.equal(marks.settled.focus, stableFocus, 'focus after settled exit');
  if (hostFocus) assert.equal(marks.frame.focus, 'after', 'host keeps focus during exit');
  assert.deepEqual(marks.settled.paint, marks.settled.levels.map(open => open ? 1 : null),
    'settled panes agree with actual paint');
}

export function verify(report, browser) {
  if (browser) {
    assert.deepEqual(report.upstream, s2, 'locked Spectrum release');
    assert.equal(report.browser, '141.0.7390.37', 'locked Chromium');
  } else {
    assert.ok(['windows', 'linux'].includes(report.platform), 'native platform');
    assert.equal(report.backend, 'winit/software', 'native renderer');
    assert.equal(report.input, 'in-window directed Slint WindowEvent', 'native input scope');
  }
  const matrix = report.deepDrag;
  keys(matrix, plan.layouts.map(layout => layout.id));
  const differences = [];
  for (const {id} of plan.layouts) {
    keys(matrix[id], plan.paths);
    for (const path of plan.paths) {
      try {
        checkTrace(matrix[id][path], id, path, browser);
      } catch (error) {
        differences.push(`${id}/${path}: ${error.message}`);
      }
    }
  }
  if (!browser && !differences.length) {
    checkTrace(report.hostTransfer, 'right', 'shield-grow', false, true);
  }
  return differences;
}

async function main([ref, ...native]) {
  assert.ok(ref, 'usage: compare-menu-deep-drag.mjs CHROMIUM [NATIVE ...]');
  for (const [index, directory] of [ref, ...native].entries()) {
    const report = JSON.parse(await readFile(join(directory, 'observed.json')));
    const differences = verify(report, index === 0);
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
