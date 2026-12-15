// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [matrixPath, browserWayland, browserX11, ...directories] = process.argv.slice(2);
assert(matrixPath && browserWayland && browserX11 && directories.length === 4,
  'Pass the ActionBar matrix JSON, the Wayland and XWayland Chromium table reports, and four collection receipt directories');
const load = file => JSON.parse(readFileSync(file, 'utf8'));
const lines = file => readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
const endpoint = {wayland: '/mnt/wslg/runtime-dir/wayland-0', x11: '/mnt/wslg/.X11-unix/X0'};
const phases = [
  {phase: 'select', keys: ['a', 'c'], rows: ['First', 'Third']},
  {phase: 'unchanged', keys: ['a', 'c'], rows: ['First', 'Third'], explicitNoop: true},
  {phase: 'reorder', keys: ['a', 'c'], rows: ['First', 'Third'], stock: 1},
  {phase: 'end', keys: ['a', 'c'], rows: []},
  {phase: 'home', keys: ['a', 'c'], rows: ['First', 'Third']},
  {phase: 'remove', keys: ['c'], rows: ['Third']},
  {phase: 'clear', keys: [], rows: []},
  {phase: 'clear-unchanged', keys: [], rows: [], explicitNoop: true},
];
const browser = {};
for (const [protocol, file] of [['wayland', browserWayland], ['x11', browserX11]]) {
  const report = load(file);
  assert(report.mode === 'browser' && report.browser === '141.0.7390.37' && report.spectrum === '1.8.2');
  assert.equal(report.protocol, protocol);
  assert.equal(report.endpoint, endpoint[protocol]);
  browser[protocol] = Object.fromEntries(phases.filter(phase => !phase.explicitNoop).map(({phase}) => {
    const stage = report.stages[phase];
    assert(stage.grid.path && stage.grid.name === 'Items');
    const parents = stage.events.filter(event => event.type === 'object:selection-changed' &&
      event.source.path === stage.grid.path);
    return [phase, parents.length];
  }));
}
const problems = [];
function check(condition, context, detail) {
  if (!condition) problems.push({context, detail});
}
const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
const cases = new Set();

function inspect(directory) {
  const run = load(join(directory, 'probe.json'));
  const {protocol, mode} = run;
  const label = `${protocol}/${mode}`;
  assert(['wayland', 'x11'].includes(protocol) && ['extended', 'stock'].includes(mode) && !cases.has(label), label);
  cases.add(label);
  assert.equal(run.projectedSocket, endpoint[protocol]);
  assert(run.connect.startsWith(`${run.pid} `) && run.connect.endsWith(' = 0') && run.frame && run.copy);
  assert(run.items && run.inventory && run.items !== run.inventory);
  check(!run.parentErrors?.length, label, 'Failed to identify an Items or Inventory provider event');
  assert.deepEqual(run.stages.map(stage => stage.phase), phases.map(expected => expected.phase));
  const trace = lines(join(directory, 'events.jsonl'));
  assert(trace.every((event, i) => i === 0 || event.ns >= trace[i - 1].ns), 'Out-of-order provider trace');

  const stages = run.stages.map((stage, i) => {
    const expected = phases[i];
    const context = `${label}/${stage.phase}`;
    const [start, end] = stage.eventRange;
    assert(start >= 0 && end >= start && end <= trace.length, 'Invalid provider event range');
    if (i) assert.equal(start, run.stages[i - 1].eventRange[1], 'Missing events between phases');
    const events = trace.slice(start, end);
    assert(events.every(event => event.ns >= stage.beginNs && event.ns <= stage.endNs), 'Provider event outside phase');
    const parents = events.filter(event => event.type === 'object:selection-changed');
    check(parents.every(event => event.path === run.items), context, 'Parent event escaped the Items collection');
    const baseline = expected.explicitNoop ? 0 : browser[protocol][stage.phase];
    const parentCount = mode === 'stock' ? expected.stock ?? baseline : baseline;
    check(parents.length === parentCount, context, `Observed ${parents.length} parent notifications, expected ${parentCount}`);
    check(stage.active && stage.copyFocused, context, 'Provider focus left the active fixture Copy');
    check(stage.model.userChanges === 0 && same(stage.model.keys, expected.keys), context, 'Unexpected host selection');
    check(same(stage.selectedRows.slice().sort(), expected.rows), context, 'Unexpected selected row states');
    check(stage.members === (mode === 'stock' ? expected.rows.length : 0), context, 'Unexpected Selection member count');
    if (stage.phase === 'select' || stage.phase === 'clear') {
      for (const type of ['object:state-changed:selected', 'object:state-changed:checked']) {
        const expectedDetail = stage.phase === 'select' ? 1 : 0;
        check(events.some(event => event.type === type && event.detail === expectedDetail), context, `Missing ${type}`);
      }
    }
    return {phase: stage.phase, keys: stage.model.keys, selectedRows: stage.selectedRows, members: stage.members,
      parent: parents.length, order: events.map(({type, name, detail}) => ({type, name, detail}))};
  });
  check(run.million.focus === 'row-999999' && run.million.delegates > 0 && run.million.delegates <= 7 &&
    run.million.modelReads < 100, label, 'Million-row viewport exceeded bounded realization or model reads');
  return {protocol, mode, executableSha256: run.image.sha256, stages, million: run.million};
}

const collections = directories.map(inspect);
const matrix = load(matrixPath);
assert.equal(matrix.runs.length, 18, 'Expected the complete ActionBar reader comparison');
assert.equal(matrix.selectionComparison.length, 4, 'Expected both protocols and both restoration paths');
check(!matrix.incomplete.length && !matrix.ambiguous.length, 'reader matrix', 'Missing or ambiguous reader evidence');
const readerWindows = [];
for (const run of matrix.runs.filter(run => run.topology === 'grid')) {
  const context = `reader/${run.protocol}/${run.removedOrigin ? 'fallback' : 'origin'}`;
  for (const phase of ['copy', 'first-clipped', 'reversed', 'clipped', 'held-after']) {
    check(run.stages[phase].reader.originalCopy, context, `Orca moved off Copy at ${phase}`);
  }
  const edge = load(join(run.directory, 'edge.json'));
  const raw = lines(join(run.directory, 'orca-focus.jsonl'));
  const provider = lines(join(run.directory, 'provider.jsonl'));
  const receiver = (edge.removedOrigin ? edge.removed.fallbackProvider : edge.removed.origin).path;
  // The native animation may finish before the driver sends the explicit finish command.
  const closed = provider.find(event => event.ms >= edge.phases['held-after'] &&
    event.type === 'object:property-change:accessible-name' && event.payload === 'Collection bar closed');
  const restore = provider.find(event => event.ms >= edge.phases['held-after'] &&
    event.type === 'object:state-changed:focused' && event.detail === 1 && event.path === receiver);
  check(closed && restore, context, 'Missing occurrence of actual native close or focus restoration');
  const removal = Math.min(edge.phases.removed, closed?.ms ?? Infinity, restore?.ms ?? Infinity);
  const between = raw.filter(locus => locus.ms >= edge.phases.reverse && locus.ms < removal);
  check(['reverse', 'reversed', 'held-after'].every(phase => between.some(locus => locus.phase === phase)), context,
    'Missing Orca samples during actual retained focus');
  check(between.every(locus => locus.scope === 'fixture' &&
    locus.frame.window === edge.scope.window && locus.frame.bus === edge.scope.bus && locus.frame.pid === edge.scope.pid &&
    locus.path === edge.opened.copy.path), context, 'Raw Orca trace left Copy during reversal or the held action');
  check(!provider.some(event => event.ms >= edge.phases.reverse && event.ms < removal &&
    event.type === 'object:state-changed:focused' && event.detail === 0 && event.path === edge.opened.copy.path), context,
    'Provider Copy lost focus before removal');
  readerWindows.push({protocol: run.protocol, removedOrigin: run.removedOrigin, samples: between.length,
    restorationBeforeFinishCommand: removal < edge.phases.removed});
  const parents = run.selectionEvents.filter(event => event.subject === 'collection' &&
    event.type === 'object:selection-changed');
  check(parents.length === 4, context, `Observed ${parents.length} parent notifications in the ActionBar sequence`);
}
for (const compare of matrix.selectionComparison) {
  check(compare.membership.verdict === 'matched' && compare.parentSignals.verdict === 'matched', compare.protocol,
    'AT-SPI membership or parent event comparison differs from Chromium');
}

console.log(JSON.stringify({browser, collections, readerWindows, selectionComparison: matrix.selectionComparison, problems}, null, 2));
if (problems.length) process.exitCode = 1;
