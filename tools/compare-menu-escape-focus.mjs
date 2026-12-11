// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const json = name => JSON.parse(readFileSync(name, 'utf8'));
const {s2} = json(new URL('../research/upstreams.json', import.meta.url));
const {modes, paths, extra} = json(new URL('../examples/menus-consumer/src/menu-escape-focus-cases.json', import.meta.url));
const open = ['open', true];
const close = ['open', false];
const keyDown = ['keydown', false];
const keyRepeat = ['keydown', true];
const keyUp = ['keyup', false];
const partial = sample => sample.opacity > 0 && sample.opacity < 1;
const exact = (object, names, label) => assert.deepEqual(Object.keys(object ?? {}).sort(), [...names].sort(), label);

function checkSample(sample, focus, events, label) {
  assert.ok(sample, `${label} sample`);
  assert.equal(sample.focus, focus, `${label} actual focus`);
  assert.deepEqual(sample.events, events, `${label} callback order`);
  assert.equal(sample.open, events.at(-1)[1], `${label} open state`);
  assert.ok(Number.isFinite(sample.ms) && sample.ms >= 0, `${label} time`);
  assert.ok(Number.isFinite(sample.opacity) && sample.opacity >= 0 && sample.opacity <= 1, `${label} opacity`);
}

export function checkTrace(trace, mode, path, browser, label) {
  const {states, frames, keys} = trace;
  const marks = [];
  function mark(name, focus, events) {
    marks.push(name);
    const sample = states[name];
    checkSample(sample, focus, events, `${label} ${name}`);
    if (name !== 'ready' && name !== 'reopen-dispatch') {
      assert.equal(sample.child, false, `${label} ${name} no active child`);
    }
    return sample;
  }
  const nested = path === 'nested-repeat';
  const interrupted = path.startsWith('reopen');
  const hostCallback = path === 'host-callback';
  const hostExit = path === 'host-exit' || path === 'reopen-host';
  const noMotion = path === 'reduced' && !browser;
  const initial = nested ? 'Child first'
    : ['empty', 'reduced'].includes(path) ? 'menu'
    : path === 'first-focused' ? 'menu'
    : path === 'entering' ? (['press', 'context'].includes(mode) ? 'menu' : 'Alpha')
    : 'Bravo';
  const ready = mark('ready', initial, [open]);
  assert.equal(ready.child, nested, `${label} initial child`);
  assert.equal(ready.painted, true, `${label} initial paint`);
  const expectedKeys = [keyDown];
  const firstFocus = nested ? 'Branch' : noMotion ? 'trigger' : hostCallback && !browser ? 'after' : initial;
  const first = mark('first', firstFocus, nested ? [open] : [open, close]);
  if (!nested && !noMotion) {
    assert.equal(first.painted, true, `${label} first close still painted`);
    assert.equal(first.exiting, true, `${label} first close exiting`);
    assert.ok(first.opacity > 0, `${label} first close positive opacity`);
  }
  if (path === 'repeat' || nested) {
    expectedKeys.push(keyRepeat);
    mark('repeat', firstFocus, nested ? [open] : [open, close]);
  }
  expectedKeys.push(keyUp);
  if (nested) {
    expectedKeys.push(keyDown, keyUp);
    mark('second-press', 'Branch', [open, close]);
  }
  if (hostCallback) {
    assert.equal(first.callbackFocus, browser ? 'Bravo' : 'after', `${label} callback attempted focus`);
    if (!browser) assert.equal(first.callbackBefore, 'Bravo', `${label} focus when close callback began`);
  }
  if (hostExit || interrupted || path === 'repeat') {
    const exiting = mark('exit', initial, [open, close]);
    assert.ok(exiting.exiting && partial(exiting), `${label} witnessed partial exit`);
  }
  if (hostExit) mark('host', 'after', [open, close]);
  if (interrupted) {
    const reopens = [open, close, open];
    const gated = browser ? 'body' : 'menu';
    if (browser) {
      const observed = states['reopen-dispatch']?.focus;
      assert.ok(['body', 'trigger'].includes(observed), `${label} opener dispatch focus`);
      mark('reopen-dispatch', observed, reopens);
    }
    mark('reopened', gated, reopens);
    mark('gated', gated, reopens);
    mark('recovered', 'Bravo', reopens);
    const reclosed = mark('reclosed', 'Bravo', [...reopens, close]);
    assert.ok(reclosed.exiting && reclosed.opacity > 0, `${label} second Escape has its own exit`);
    expectedKeys.push(keyDown, keyUp, keyDown, keyUp);
  }
  const done = mark('settled', path === 'host-exit' || hostCallback && !browser ? 'after' : 'trigger',
    interrupted ? [open, close, open, close] : [open, close]);
  assert.equal(done.painted, false, `${label} settled paint`);
  assert.equal(done.opacity, 0, `${label} settled opacity`);
  exact(states, marks, `${label} states`);
  assert.deepEqual(keys.map(sample => [sample.type, sample.repeat]), expectedKeys, `${label} key sequence`);
  assert.equal(keys[0].focus, initial, `${label} Escape input owner`);
  assert.equal(keys[0].open, true, `${label} Escape input while open`);
  if (path === 'first-focused') {
    assert.ok(partial(keys[0]) || keys[0].opacity === 1, `${label} first visible focus`);
  } else if (path === 'entering') {
    assert.ok(partial(keys[0]), `${label} input during partial entry`);
  } else {
    assert.equal(keys[0].opacity, 1, `${label} input after entry`);
  }
  if (path === 'repeat' && !browser) {
    assert.deepEqual(trace.hostEvents, [], `${label} no host Escape dispatch during held exit`);
  }
  if (path === 'repeat' || nested) {
    assert.equal(keys[1].focus, firstFocus, `${label} repeated Escape input owner`);
    assert.equal(keys[1].open, nested, `${label} repeated Escape open state`);
  }
  assert.ok(frames.length && frames.every((sample, index) => Number.isFinite(sample.ms) && sample.ms >= 0
    && (index === 0 || sample.ms >= frames[index - 1].ms)), `${label} ordered samples`);
  if (['first-focused', 'entering', 'settled', 'repeat', 'empty', 'reduced', 'host-callback'].includes(path) && !noMotion) {
    const exitFrames = frames.filter(sample => sample.ms >= keys[0].ms && sample.exiting && partial(sample));
    // The initial Escape sample can be the only visible frame of a short browser reversal.
    if (!browser || path !== 'entering') assert.ok(exitFrames.length > 0, `${label} painted exit samples`);
    assert.ok(exitFrames.every(sample => sample.focus === firstFocus), `${label} focus until hidden`);
  }
  if (path === 'host-exit') {
    const afterTransfer = frames.filter(sample => sample.ms >= states.host.ms);
    assert.ok(afterTransfer.length && afterTransfer.every(sample => sample.focus === 'after'),
      `${label} focus after host transfer`);
  }
  if (noMotion) assert.equal(first.painted, false, `${label} reduced-motion exit snaps`);
}

export function checkEntryTiming(trace, label) {
  const key = trace.keys[0];
  assert.ok(Number.isFinite(key.ms) && key.ms >= 0 && key.opacity > 0 && key.opacity < 0.7,
    `${label} early keydown`);
  const hidden = trace.frames.find(frame => frame.ms >= key.ms && frame.painted === false);
  assert.ok(hidden, `${label} missing hidden sample after Escape`);
  // The controlled clock checks the curve. Allow for dispatch and sampling on a live window.
  const elapsed = hidden.ms - key.ms;
  assert.ok(Math.abs(elapsed - 200 * key.opacity) <= 50,
    `${label} reversal took ${elapsed} ms at opacity ${key.opacity}`);
}

export function checkMatrix(report, browser, label) {
  // The first press also covers focus during initial window configuration.
  // Avoid interpreting a blocked event loop as a measurement of animation duration.
  if (!browser) checkTrace(report.startupPress, 'press', 'first-focused', false, `${label} startup`);
  const traces = report.escapeFocus;
  exact(traces, modes, `${label} activation modes`);
  let count = 0;
  for (const mode of modes) {
    const cases = [...paths, ...(extra[mode] ?? [])];
    exact(traces[mode], cases, `${label} ${mode} paths`);
    for (const path of cases) {
      checkTrace(traces[mode][path], mode, path, browser, `${label} ${mode} ${path}`);
      if (path === 'entering') checkEntryTiming(traces[mode][path], `${label} ${mode}`);
      count++;
    }
  }
  return count;
}

function main() {
  const [referenceDir, baselineDir, ...candidates] = process.argv.slice(2);
  assert.ok(referenceDir && baselineDir && candidates.length,
    'Usage: node tools/compare-menu-escape-focus.mjs CHROMIUM BASELINE CANDIDATE [CANDIDATE...]');
  const read = directory => json(join(directory, 'observed.json'));
  const browser = read(referenceDir);
  assert.deepEqual(browser.upstream, s2, 'locked Spectrum release');
  assert.equal(browser.browser, '141.0.7390.37', 'locked Chromium release');
  checkMatrix(browser, true, 'Chromium');
  const baseline = read(baselineDir);
  assert.equal(baseline.platform, 'windows');
  assert.equal(baseline.backend, 'winit/software');
  for (const mode of modes) {
    for (const path of ['entering', 'settled']) {
      const {states} = baseline.escapeFocus[mode][path];
      checkSample(states.first, 'trigger', [open, close], `baseline ${mode} ${path}`);
      assert.ok(states.first.painted && states.first.opacity > 0, `baseline ${mode} ${path} still visible`);
    }
    assert.equal(baseline.escapeFocus[mode]['host-callback'].states.first.callbackBefore, 'trigger',
      `baseline ${mode} moves focus before host callback`);
  }
  for (const directory of candidates) {
    const native = read(directory);
    assert.ok(['windows', 'linux'].includes(native.platform));
    assert.equal(native.backend, 'winit/software');
    const count = checkMatrix(native, false, directory);
    console.log(`${directory}: ${count} Escape focus paths checked against Chromium ${browser.browser}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
