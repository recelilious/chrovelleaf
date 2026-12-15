// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compareRepeated, verifyGridLocus} from './grid-orca-evidence.mjs';

const profiles = ['browser', 'list', 'grid'];
const protocols = ['wayland', 'x11'];
const selectionEdges = [['copy'], ['first-clip-start', 'first-clipped'], ['reverse', 'reversed'], ['clip-start', 'clipped']];
const directories = process.argv.slice(2);
assert(directories.length, 'Usage: node tools/action-bar-reader/compare-orca-grid.mjs SESSION_DIR ...');
const json = (dir, name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const lines = (dir, name) => readFileSync(join(dir, name), 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
const words = value => value.replace(/<[^>]+>/g, '').replaceAll('\uFFFC', '').trim();
const seen = new Set();

function compareSession(dir) {
  const run = json(dir, 'edge.json');
  const display = json(dir, 'display.json');
  const {topology, protocol, removedOrigin, phases, scope} = run;
  const identity = JSON.stringify([scope, phases.copy]);
  assert(!seen.has(identity), 'The same capture cannot count as a repeat: ' + dir);
  seen.add(identity);
  assert(profiles.includes(topology) && protocols.includes(protocol), dir);
  const expectedSocket = protocol === 'wayland' ? '/mnt/wslg/runtime-dir/wayland-0' : '/mnt/wslg/.X11-unix/X0';
  assert.equal(display.pid, scope.pid);
  assert.equal(display.projectedSocket, expectedSocket);
  assert(display.window && display.connect.endsWith(' = 0'));
  if (topology === 'browser') {
    const browser = lines(dir, 'fixture.jsonl').find(event => event.event === 'browser-ready');
    assert.equal(browser.version, '141.0.7390.37');
    assert.equal(browser.processId, scope.pid);
  }

  const {opened, firstClipped, reversed, clipped, afterInvoke, removed} = run;
  const stageSamples = [opened, firstClipped, reversed, clipped, afterInvoke, removed];
  assert.deepEqual(stageSamples.map(sample => sample.phase),
    ['copy', 'first-clipped', 'reversed', 'clipped', 'held-after', 'restored'],
    'Each receipt must supply a distinct reader sample for every required phase');
  const original = opened.copy.path;
  const trace = lines(dir, 'orca-focus.jsonl');
  const first = trace.find(note => note.phase === opened.phase && note.scope === 'fixture' &&
    note.path === original && note.ms >= phases.copy && note.ms < phases['first-clip-start']);
  assert(first, 'Missing the raw initial Copy locus at ' + dir);
  assert.deepEqual(first, run.firstOrcaCopy, 'Initial Copy summary disagrees with the raw locus');
  assert.deepEqual(first.frame, scope);
  const starts = Object.entries(phases);
  const phaseOf = ms => starts.findLast(([, start]) => start <= ms)?.[0];
  const subjects = new Map([[opened.selection.containerPath, 'collection'], [opened.selection.row.path, 'row'],
    [opened.selection.checkbox.path, 'checkbox'], [original, 'copy'], [opened.origin.path, 'origin']]);
  const provider = lines(dir, 'provider.jsonl');
  const openings = provider.filter(event =>
    event.type === 'object:state-changed:focused' && event.detail === 1 && event.path === original);
  assert(openings.length, 'Expected provider focus on Copy at ' + dir);

  const stages = {};
  for (const sample of stageSamples) {
    const phase = sample.phase;
    assert(sample.active, 'Missing active frame at ' + phase);
    const reader = verifyGridLocus(trace, sample, phases, scope);
    assert.equal(sample.selection.containerPath, opened.selection.containerPath);
    assert.equal(sample.selection.row.path, opened.selection.row.path);
    assert.equal(sample.selection.checkbox.path, opened.selection.checkbox.path);
    if (sample.selection.cell) assert.equal(sample.selection.cell.path, opened.selection.cell.path);
    if (sample !== removed) {
      assert.equal(sample.copy.path, original);
      assert(sample.copy.states.includes('focused'), 'Provider moved off Copy at ' + phase);
    }
    const selected = sample.selection.row.states.includes('selected');
    const checked = sample.selection.checkbox.states.includes('checked');
    assert.equal(selected, checked);
    assert.equal(selected, sample === opened || sample === reversed);
    stages[phase] = {
      reader: {name: reader.name, role: reader.role,
        originalCopy: reader.path === original, sampleMs: reader.ms - phases[phase]},
      selected, checked,
      providerSelectedCount: sample.selection.selectedProviderPaths?.length ?? null,
    };
  }
  for (const sample of [firstClipped, clipped, afterInvoke]) {
    assert(sample.copy.states.includes('visible') && !sample.copy.states.includes('showing'));
  }
  for (const sample of [firstClipped, clipped]) {
    if (topology === 'browser') {
      assert(sample.app.clip.copyTopFromHostBottom > 0 && sample.app.clip.hit === null);
      assert.equal(sample.app.clip.motion[0].duration, 200);
    } else {
      assert(sample.app.exitMs / 36 >= 145 && sample.app.exitMs / 36 < 185);
      assert(sample.copy.bounds.y >= 282);
    }
  }
  assert.equal(removed.copy, null);
  assert.equal(afterInvoke.app.copies - clipped.app.copies, 1);
  assert.equal(run.afterStale.copies, afterInvoke.app.copies, 'A stale handle delivered another callback');
  assert.equal(run.heldAction, true);
  if (removedOrigin) {
    assert.equal(removed.origin, null);
    if (topology === 'browser') {
      assert.equal(removed.app.active, 'BODY');
    } else {
      assert.equal(removed.app.restoreCollection, 1);
      assert.equal(removed.app.restoreOrigin, 0);
      assert(removed.fallbackProvider.states.includes('focused'));
    }
  } else {
    assert.equal(removed.origin.path, opened.origin.path);
    assert(removed.origin.states.includes('focused'));
    assert.equal(removed.orca.path, removed.origin.path);
  }

  const selectionEvents = provider.flatMap(event => {
    const subject = subjects.get(event.path);
    if (!['collection', 'row', 'checkbox'].includes(subject) ||
        !['object:selection-changed', 'object:state-changed:selected', 'object:state-changed:checked'].includes(event.type)) return [];
    const phase = phaseOf(event.ms);
    return phase ? [{phase, subject, type: event.type, detail: event.detail, ms: event.ms - phases[phase]}] : [];
  });
  if (topology !== 'browser') {
    for (const edge of selectionEdges) {
      assert(selectionEvents.some(event => edge.includes(event.phase)),
        'No genuine native selection signal in ' + edge[0] + ' at ' + dir);
    }
  }
  const speech = lines(dir, 'speech.jsonl').flatMap(note => {
    if (note.code !== 225) return [];
    const text = words(note.text);
    if (!note.trigger && /^Actions available\.?$/.test(text)) {
      const phase = phaseOf(note.acceptedMs);
      return phase ? [{phase, subject: 'availability', type: 'without-linked-event', text,
        acceptedMs: note.acceptedMs - phases[phase]}] : [];
    }
    if (note.trigger?.sourceBus !== scope.bus || !note.trigger.receivedMs) return [];
    const subject = subjects.get(note.trigger.sourcePath);
    const phase = phaseOf(note.trigger.receivedMs);
    if (!subject || !phase) return [];
    return [{phase, subject, type: note.trigger.type, text,
      receivedMs: note.trigger.receivedMs - phases[phase],
      processedMs: note.trigger.processedMs - phases[phase],
      acceptedMs: note.acceptedMs - phases[phase]}];
  });
  const fallback = removedOrigin ? removed.fallbackProvider : removed.origin;
  return {directory: dir, topology, protocol, removedOrigin,
    executableSha256: display.executable.sha256,
    container: opened.items.role, row: opened.selection.row.role,
    cell: opened.selection.cell?.role ?? null, checkbox: opened.selection.checkbox.name,
    fallbackProvider: fallback ? {name: fallback.name, role: fallback.role} : {dom: removed.app.active},
    containerInterfaces: opened.selection.interfaces,
    selectionSignals: {
      parent: selectionEvents.filter(event => event.subject === 'collection' && event.type === 'object:selection-changed').length,
      row: selectionEvents.filter(event => event.subject === 'row' && event.type === 'object:state-changed:selected').length,
      checkbox: selectionEvents.filter(event => event.subject === 'checkbox' && event.type === 'object:state-changed:checked').length,
    },
    callbackCount: removed.app.copies, staleAction: run.staleAction, stages, selectionEvents, speech};
}

function observations(records, phases, description) {
  if (!records.length) return [];
  return phases.map(phase => {
    const values = records.map(row => row.stages[phase].reader);
    const identities = [...new Set(values.map(value => value.originalCopy ? 'original Copy' :
      [value.role, value.name].filter(Boolean).join(': ')))];
    const verdict = records.length < 2 ? 'single-observation' : identities.length === 1 ? 'repeated' : 'ambiguous';
    return {phase, description, verdict, identities};
  });
}

const runs = directories.map(compareSession);
const groups = [];
const incomplete = [];
for (const protocol of protocols) {
  for (const topology of profiles) {
    const records = runs.filter(run => run.protocol === protocol && run.topology === topology);
    const fallback = records.filter(run => run.removedOrigin);
    const origin = records.filter(run => !run.removedOrigin);
    if (fallback.length < 2 || !origin.length) {
      incomplete.push({protocol, topology, repeatedFallbacks: fallback.length, intactOriginControls: origin.length});
    }
    assert(new Set(records.map(run => run.executableSha256)).size <= 1, 'Do not mix archived executables within a profile');
    groups.push({protocol, topology, results: [
      ...observations(records, ['first-clipped', 'reversed'], 'before any origin removal'),
      ...observations(fallback, ['clipped', 'held-after', 'restored'], 'removed origin'),
      ...observations(origin, ['clipped', 'held-after', 'restored'], 'live origin'),
    ]});
  }
}
const ambiguous = groups.filter(group => group.results.some(result => result.verdict === 'ambiguous'))
  .map(({protocol, topology}) => ({protocol, topology}));
const selectionComparison = [];
for (const protocol of protocols) {
  for (const removedOrigin of [false, true]) {
    const records = runs.filter(run => run.protocol === protocol && run.removedOrigin === removedOrigin);
    const read = (topology, operation) => records.filter(run => run.topology === topology).map(operation);
    const operation = fn => {
      const browser = read('browser', fn);
      const grid = read('grid', fn);
      return {verdict: compareRepeated(browser, grid), browser, grid};
    };
    const membership = operation(run => {
      if (!run.containerInterfaces.includes('Selection')) return null;
      const counts = ['copy', 'first-clipped', 'reversed', 'clipped'].map(phase => run.stages[phase].providerSelectedCount);
      return counts.includes(null) ? null : counts;
    });
    const parentSignals = operation(run => selectionEdges.map(edge => run.selectionEvents.some(event =>
      edge.includes(event.phase) && event.subject === 'collection' && event.type === 'object:selection-changed')));
    selectionComparison.push({protocol, removedOrigin, membership, parentSignals});
  }
}
const selectionDifferences = selectionComparison.filter(compare =>
  compare.membership.verdict !== 'matched' || compare.parentSignals.verdict !== 'matched');
console.log(JSON.stringify({groups, runs, incomplete, ambiguous, selectionComparison}, null, 2));
if (incomplete.length || ambiguous.length || selectionDifferences.length) process.exitCode = 1;
if (incomplete.length) {
  console.error('Repeated fallback or live-origin captures are missing. Available cases remain in the report.');
}
if (ambiguous.length) {
  console.error('Repeated captures disagreed on Orca locus. The report retains each observation.');
}
for (const {protocol, removedOrigin, membership, parentSignals} of selectionDifferences) {
  console.error(`${protocol} ${removedOrigin ? 'fallback' : 'live origin'}: grid membership ${membership.verdict}; parent signals ${parentSignals.verdict} compared with Chromium.`);
}
