import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  editorEvents, loadReceipt, locateCandidate, requireFirstReturn, requirePreedit,
  returnEvents, screenTransform, visibleCaret,
} from './compare-windows-ime-editor-reference.mjs';
import {courierNewAdvance, findPanel, paintedCaret, verifyInsertion} from './measure-windows-ime-editors.mjs';

const seed = 'Atlas seed';
const offset = 5;
const editor = 'query';
const upstream = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url))).s2.commit;
const insert = text => seed.slice(0, offset) + text + seed.slice(offset);
const movementOf = (after, before) => after.map((value, i) => value - before[i]);
const phases = [
  ['cancel-preedit', 'cancelPreedit', /^shi'?jie$/],
  ['selection-preedit', 'selectionPreedit', /^ni'?hao$/],
  ['return-preedit', 'returnPreedit', /^ni'?hao$/],
];

function browserState(state, value, position) {
  assert.equal(state.name, editor);
  assert(state.focused && state.value === value);
  assert.deepEqual(state.selection, [position, position]);
  assert.equal(Boolean(state.clearButton), value !== '');
}

function browserCallbacks(before, after, expected) {
  assert.deepEqual(after.callbacks.slice(0, before.callbacks.length), before.callbacks);
  const events = after.callbacks.slice(before.callbacks.length);
  assert.deepEqual(events.map(({type, value, editor}) => [type, value ?? null, editor]), expected);
}

export function browserImeAction(before, after, release, keyCode, text) {
  const events = editorEvents(before, after, editor, 'The IME action');
  const first = events[0];
  assert(first?.type === 'keydown' && first.key === 'Process' && first.keyCode === 229 &&
    first.isTrusted && first.isComposing, 'The IME action lacked a fresh Process keydown.');
  const input = events.findIndex(event => event.type === 'input' && event.inputType === 'insertCompositionText' &&
    event.isTrusted && event.isComposing && (event.data ?? '') === text);
  assert(input > 0 && events.slice(input + 1).some(event =>
    event.type === 'compositionend' && (event.data ?? '') === text), 'The IME action lacked its own input and composition end.');
  assert(events.slice(input + 1).some(event => event.type === 'keyup' && event.key === release &&
    event.keyCode === keyCode && event.isTrusted && !event.isComposing), 'The IME action lacked its own post-composition key release.');
}

function browserKey(before, after, key, keyCode) {
  const events = returnEvents(before, after, editor, {key, keyCode, composing: false, phase: 'Ordinary ' + key});
  assert(!events.some(event => event.type.startsWith('composition') || event.isComposing));
}

function pointInside(point, bounds) {
  assert(point[0] >= bounds[0] && point[1] >= bounds[1] && point[0] < bounds[2] && point[1] < bounds[3],
    'The pointer press missed the independently observed clear button.');
}

export function browserActions(sample, viewportOrigin) {
  const {baseline, cancelPreedit, canceled, selectionPreedit, selected, returnPreedit,
    firstReturn, plainReturn, escapeClear, emptyEscape, pointerStart, pointerPoint, pointerClear} = sample;
  const edits = [];
  for (const [, name, pattern] of phases) {
    requirePreedit(sample[name], baseline, pattern);
    const callbacks = sample[name].state.callbacks;
    assert(callbacks.length && callbacks.every(event => event.editor === editor && event.type === 'edit'));
    edits.push(callbacks.length);
  }
  browserState(canceled, seed, offset);
  browserImeAction(cancelPreedit.state, canceled, 'Process', 229, '');
  browserCallbacks(cancelPreedit.state, canceled, [['edit', seed, editor]]);
  browserState(selected, insert('你好'), offset + 2);
  browserImeAction(selectionPreedit.state, selected, '1', 49, '你好');
  browserCallbacks(selectionPreedit.state, selected, [['edit', insert('你好'), editor]]);
  assert.equal(sample.selectedUia?.value, selected.value);
  assert.equal(sample.selectedUia?.offset, offset + 2);

  const commit = requireFirstReturn(sample);
  const value = insert(commit);
  browserState(firstReturn, value, offset + commit.length);
  browserCallbacks(returnPreedit.state, firstReturn, [['edit', value, editor]]);
  browserState(plainReturn, value, offset + commit.length);
  browserKey(firstReturn, plainReturn, 'Enter', 13);
  browserCallbacks(firstReturn, plainReturn, [['search', value, editor]]);

  browserState(escapeClear, '', 0);
  browserKey(plainReturn, escapeClear, 'Escape', 27);
  browserCallbacks(plainReturn, escapeClear, [['edit', '', editor], ['clear', null, editor]]);
  browserState(emptyEscape, '', 0);
  browserKey(escapeClear, emptyEscape, 'Escape', 27);
  browserCallbacks(escapeClear, emptyEscape, []);

  browserState(pointerStart, seed, offset);
  assert.deepEqual(pointerStart.callbacks, []);
  assert.deepEqual(pointerStart.dom, []);
  browserState(pointerClear, '', 0);
  const pointer = editorEvents(pointerStart, pointerClear, editor, 'Pointer clear');
  const point = movementOf(pointerPoint, viewportOrigin);
  pointInside(point, pointerStart.clearButton);
  assert.deepEqual(pointer.map(event =>
    [event.type, event.isTrusted, event.target, event.pointerType, event.button, event.point]),
  [['pointerdown', true, 'clear', 'mouse', 0, point], ['pointerup', true, 'clear', 'mouse', 0, point]]);
  browserCallbacks(pointerStart, pointerClear, [['edit', '', editor], ['clear', null, editor]]);
  return {commit, value, preeditEdits: edits, canceled: seed, selected: selected.value,
    endTrusted: [canceled, selected, firstReturn].map(state => state.dom.findLast(event => event.type === 'compositionend').isTrusted)};
}

function nativePhase(events, range) {
  const [start, end] = range;
  assert(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= events.length && start < end);
  const phase = events.slice(start, end);
  assert(phase.every(event => event.editor === editor), 'Native IME evidence belongs to another editor.');
  return phase;
}

function nativeActionsIn(events, expected) {
  assert.deepEqual(events.filter(event => Object.hasOwn(event, 'action')).map(event => [event.action, event.value]), expected);
}

export function nativeImeAction(events, release, commit) {
  const keys = events.filter(event => event.key);
  assert.deepEqual(keys.map(event => [event.key, event.state]), [['Named(Process)', 'Pressed'], [release, 'Released']],
    'The native IME action lacked its own Process press and physical-key release.');
  assert(keys[0] === events[0] && keys[1] === events.at(-1));
  const index = events.findIndex(event => Object.hasOwn(event, 'commit'));
  assert(index > 1 && index < events.length - 1 && events[index].commit === commit && !events.slice(0, index).some(event => event.action) &&
    events.slice(1, index).some(event => event.preedit === ''), 'Native IME completion lacked fresh preedit reset and commit.');
}

export function nativeOrdinaryKey(events, key) {
  const keys = events.filter(event => event.key);
  assert.deepEqual(keys.map(event => [event.key, event.state]), [[key, 'Pressed'], [key, 'Released']],
    'The native key pair did not belong to its own action phase.');
  assert(keys[0] === events[0] && keys[1] === events.at(-1));
  assert(!events.some(event => Object.hasOwn(event, 'preedit') || Object.hasOwn(event, 'commit')));
}

function nativeState(phase, value, position, edits, searches) {
  assert.deepEqual(phase.state, {value, focused: true, edits, accepts: searches});
  assert.equal(phase.caret.offset, position);
  assert.equal(phase.clearVisible, value !== '');
}

function nativeActions(sample, events) {
  const {baseline, searchPhases: steps, firstReturn: ime, selected, pointerStart} = sample;
  assert(baseline.focused && baseline.value === seed);
  assert.equal(baseline.accepts, 0);
  for (const [, name, pattern] of phases) {
    const trace = nativePhase(events, steps[name]);
    assert.deepEqual(trace.findLast(event => Object.hasOwn(event, 'preedit')), sample[name]);
    assert.match(sample[name].preedit, pattern);
    nativeActionsIn(trace, []);
  }
  for (const [end, start] of [
    [steps.cancelPreedit, steps.cancel.range], [steps.cancel.range, steps.selectionPreedit],
    [steps.selectionPreedit, steps.selection.range], [steps.returnPreedit, steps.imeReturn.range],
    [steps.imeReturn.range, steps.ordinaryReturn.range], [steps.ordinaryReturn.range, steps.escapeClear.range],
    [steps.escapeClear.range, steps.emptyEscape.range],
  ]) assert.equal(end[1], start[0], 'A native action phase borrowed events outside its own boundary.');
  assert(steps.selection.range[1] < steps.returnPreedit[0] && steps.emptyEscape.range[1] < steps.pointerClear.range[0]);
  const value = insert(ime.commit);
  const position = offset + ime.commit.length;
  const commitEdits = baseline.edits + 3;
  // UIA SetValue reseeds the test between composition sequences.
  nativeActionsIn(events.slice(steps.selection.range[1], steps.returnPreedit[0]), [['edit', seed]]);
  nativeActionsIn(events.slice(steps.emptyEscape.range[1], steps.pointerClear.range[0]), [['edit', seed]]);
  assert.deepEqual([selected.commit, selected.value, selected.caret.offset], ['你好', insert('你好'), offset + 2]);
  assert.deepEqual([ime.value, ime.caret.offset], [value, position]);
  assert(sample.canceled && sample.emptyCommitOnCancel);
  nativeState(steps.cancel, seed, offset, baseline.edits, 0);
  nativeState(steps.selection, selected.value, offset + 2, baseline.edits + 1, 0);
  nativeState(steps.imeReturn, value, position, commitEdits, 0);
  nativeState(steps.ordinaryReturn, value, position, commitEdits, 1);
  nativeState(steps.escapeClear, '', 0, commitEdits + 1, 1);
  nativeState(steps.emptyEscape, '', 0, commitEdits + 1, 1);
  assert.deepEqual(pointerStart, {value: seed, focused: true, edits: commitEdits + 2, accepts: 1});
  nativeState(steps.pointerClear, '', 0, pointerStart.edits + 1, 1);
  for (const [step, release, commit, callbacks] of [
    [steps.cancel, 'Named(Escape)', '', []],
    [steps.selection, 'Character("1")', '你好', [['edit', selected.value]]],
    [steps.imeReturn, 'Named(Enter)', ime.commit, [['edit', value]]],
  ]) {
    const trace = nativePhase(events, step.range);
    nativeImeAction(trace, release, commit);
    nativeActionsIn(trace, callbacks);
  }
  for (const [step, key, callbacks] of [
    [steps.ordinaryReturn, 'Named(Enter)', [['search', value]]],
    [steps.escapeClear, 'Named(Escape)', [['edit', ''], ['clear', '']]],
    [steps.emptyEscape, 'Named(Escape)', []],
  ]) {
    const trace = nativePhase(events, step.range);
    nativeOrdinaryKey(trace, key);
    nativeActionsIn(trace, callbacks);
  }
  const pointer = nativePhase(events, steps.pointerClear.range);
  assert.deepEqual(pointer.map(event => event.button ? [event.button, event.state] : [event.action, event.value]),
    [['Left', 'Pressed'], ['Left', 'Released'], ['edit', ''], ['clear', '']]);
  pointInside(sample.pointerPoint, sample.pointerButton);
  return {commit: ime.commit, value, canceled: seed, selected: selected.value};
}

export function searchCaret(caret, first, witnesses) {
  const {expected, origin, viewport} = witnesses;
  visibleCaret(first, origin, viewport);
  visibleCaret(caret, expected, viewport);
  assert(Math.abs(caret[0] - first[0] - offset * courierNewAdvance) <= 2,
    'The painted SearchField caret did not match the selected prefix advance.');
}

function measure({probe, read}, type) {
  assert(!probe.failure && probe.foregroundRestored && probe.testLayoutRestored &&
    probe.originalLayoutUnchanged && probe.clipboardUnchanged);
  assert.deepEqual(probe.cases.map(sample => sample.name), ['search']);
  const [sample] = probe.cases;
  const {client, origin, baseline} = sample;
  const browser = type === 'browser';
  const image = read(sample, 'baseline', client);
  const current = paintedCaret(read, sample, 'baseline', client, image);
  const first = paintedCaret(read, sample, 'first', client, read(sample, 'first', client));
  const caret = current.bounds;
  let viewport, viewportOrigin, insertion;
  assert.deepEqual(browser ? sample.originClient : sample.firstClient, client);
  if (browser) {
    assert.equal(probe.browser, '141.0.7390.37');
    assert.equal(probe.upstream, upstream);
    browserState(origin, seed, 0);
    browserState(baseline, seed, offset);
    assert.equal(baseline.deviceScale, 1);
    assert.deepEqual(baseline.viewport, [1000, 400]);
    assert.deepEqual(baseline.scroll, [0, 0]);
    assert.match(baseline.font, /Courier New/);
    assert.equal(baseline.size, '14px');
    const transform = screenTransform(image, baseline, client);
    viewportOrigin = transform.origin;
    viewport = transform.screen(baseline.editor);
    insertion = {expected: transform.screen(baseline.caret), origin: transform.screen(origin.caret), viewport};
    assert(Math.abs(insertion.origin[0] - viewport[0]) <= 1);
    const uia = sample.baselineUia;
    assert(uia?.focused);
    assert.equal(uia.value, seed);
    assert.equal(uia.offset, offset);
    assert.deepEqual(uia.bounds, viewport);
    searchCaret(caret, first.bounds, insertion);
  } else {
    assert(probe.focusRestored && probe.slintScale === 1 && probe.winitScale === 1);
    assert.equal(sample.caret.offset, offset);
    viewport = sample.editor;
    insertion = verifyInsertion(sample, first, current, viewport, probe.slintScale);
    assert(Math.abs(caret[0] - first.bounds[0] - offset * courierNewAdvance) <= 2);
  }
  pointInside(caret.slice(0, 2), viewport);
  assert(caret[2] <= viewport[2] && caret[3] <= viewport[3]);
  const panels = {};
  const nativeClients = [sample.cancelClient, sample.selectionClient, sample.returnClient];
  for (const [i, [phase, name]] of phases.entries()) {
    const rect = browser ? sample[name].client : nativeClients[i];
    assert.deepEqual(rect, client);
    panels[name] = locateCandidate(findPanel(image, read(sample, phase, client)), caret, client);
  }
  assert.deepEqual(sample.postCancelClient, client);
  assert.equal(findPanel(image, read(sample, 'post-cancel', client)), null);
  const providers = browser ? {
    editor: sample.baselineUia,
    candidate: phases.map(([, name]) => sample[name].uiaCandidate ?? null),
    imm: phases.map(([, name]) => sample[name].immAnchor ?? null),
  } : {editor: sample.caret, candidate: sample.uiaCandidate ?? null, imm: sample.immAnchor ?? null};
  return {client, viewportOrigin, viewport, caret, first: first.bounds, insertion, panels, providers};
}

export function requireMatchingCandidateOffsets(browserPanels, nativePanels, origin) {
  for (const [phase, name] of phases) {
    assert.deepEqual(nativePanels[name].delta, browserPanels[name].delta,
      `Candidate-to-caret offsets differ between Chromium and native SearchField at the ${origin} origin (${phase}).`);
  }
}

function compare(browser, native, events) {
  assert.equal(browser.probe.layout, native.probe.layout);
  assert.equal(browser.probe.layout, '08040804');
  assert.equal(browser.probe.windowDpi, 96);
  assert.equal(native.probe.windowDpi, 96);
  const chromium = measure(browser, 'browser');
  const downstream = measure(native, 'native');
  requireMatchingCandidateOffsets(chromium.panels, downstream.panels, browser.probe.moved ? 'moved' : 'base');
  const browserResult = browserActions(browser.probe.cases[0], chromium.viewportOrigin);
  const nativeResult = nativeActions(native.probe.cases[0], events);
  assert.deepEqual(nativeResult, {
    commit: browserResult.commit, value: browserResult.value, canceled: browserResult.canceled, selected: browserResult.selected,
  });
  return {chromium: {...chromium, ...browserResult}, downstream: {...downstream, ...nativeResult}};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [browserBase, browserMoved, nativeBase, nativeMoved, deps] = process.argv.slice(2);
  assert(nativeMoved, 'Supply browser base/moved and native base/moved followed by the optional reference dependencies.');
  const {PNG} = createRequire(resolve(deps ?? fileURLToPath(new URL('.', import.meta.url)), 'package.json'))('pngjs');
  const profiles = [[browserBase, nativeBase], [browserMoved, nativeMoved]].map(([browserPath, nativePath], i) => {
    const browser = loadReceipt(browserPath, PNG);
    const native = loadReceipt(nativePath, PNG);
    assert.equal(browser.probe.moved, Boolean(i));
    assert.equal(native.probe.moved, Boolean(i));
    const events = readFileSync(nativePath.replace(/\.json$/, '.events.jsonl'), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
    return compare(browser, native, events);
  });
  const [base, moved] = profiles;
  const movement = [120, 70, 120, 70];
  for (const type of ['chromium', 'downstream']) {
    for (const key of ['client', 'viewport', 'caret', 'first']) {
      assert.deepEqual(movementOf(moved[type][key], base[type][key]), movement, 'Window motion did not translate ' + key);
    }
    for (const [, name] of phases) {
      assert.deepEqual(movementOf(moved[type].panels[name].bounds, base[type].panels[name].bounds), movement);
    }
  }
  console.log(JSON.stringify({movement: movement.slice(0, 2), profiles}, null, 2));
}
