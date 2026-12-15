// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [matrixPath, ...directories] = process.argv.slice(2);
assert(matrixPath && directories.length === 4,
  'Pass the ActionBar grid comparison JSON and four stock/extended collection receipt directories');
const load = file => JSON.parse(readFileSync(file, 'utf8'));
const lines = file => readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
const phases = [
  {phase: 'select', keys: ['a', 'c'], rows: ['First', 'Third'], parent: 1},
  {phase: 'unchanged', keys: ['a', 'c'], rows: ['First', 'Third'], parent: 0},
  {phase: 'reorder', keys: ['a', 'c'], rows: ['First', 'Third'], parent: 0, stock: 1},
  {phase: 'end', keys: ['a', 'c'], rows: [], parent: 1},
  {phase: 'home', keys: ['a', 'c'], rows: ['First', 'Third'], parent: 1},
  {phase: 'remove', keys: ['c'], rows: ['Third'], parent: 1},
  {phase: 'clear', keys: [], rows: [], parent: 1},
  {phase: 'clear-unchanged', keys: [], rows: [], parent: 0},
];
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
  assert.equal(run.projectedSocket, protocol === 'wayland' ? '/mnt/wslg/runtime-dir/wayland-0' : '/mnt/wslg/.X11-unix/X0');
  assert(run.connect.startsWith(`${run.pid} `) && run.connect.endsWith(' = 0') && run.frame && run.copy);
  assert(run.items && run.inventory && run.items !== run.inventory);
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
    check(parents.length === (mode === 'stock' ? expected.stock ?? expected.parent : expected.parent), context,
      `Observed ${parents.length} parent notifications`);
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
for (const run of matrix.runs.filter(run => run.topology === 'grid')) {
  const context = `reader/${run.protocol}/${run.removedOrigin ? 'fallback' : 'origin'}`;
  for (const phase of ['copy', 'first-clipped', 'reversed', 'clipped', 'held-after']) {
    check(run.stages[phase].reader.originalCopy, context, `Orca moved off Copy at ${phase}`);
  }
  const edge = load(join(run.directory, 'edge.json'));
  const raw = lines(join(run.directory, 'orca-focus.jsonl'));
  const between = raw.filter(locus => locus.ms >= edge.phases.reverse && locus.ms < edge.phases.removed);
  check(between.length > 0 && between.every(locus => locus.scope === 'fixture' &&
    locus.frame.window === edge.scope.window && locus.frame.bus === edge.scope.bus && locus.frame.pid === edge.scope.pid &&
    locus.path === edge.opened.copy.path), context, 'Raw Orca trace left Copy during reversal or the held action');
  const parents = run.selectionEvents.filter(event => event.subject === 'collection' &&
    event.type === 'object:selection-changed');
  check(parents.length === 4, context, `Observed ${parents.length} parent notifications in the ActionBar sequence`);
}
for (const compare of matrix.selectionComparison) {
  check(compare.membership.verdict === 'matched' && compare.parentSignals.verdict === 'matched', compare.protocol,
    'AT-SPI membership or parent event comparison differs from Chromium');
}

console.log(JSON.stringify({collections, selectionComparison: matrix.selectionComparison, problems}, null, 2));
if (problems.length) process.exitCode = 1;
