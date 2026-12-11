// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));
const plan = readJSON(new URL('../examples/menus-consumer/src/menu-tab-cycle-cases.json', import.meta.url));
const {s2} = readJSON(new URL('../research/upstreams.json', import.meta.url));
const tabMarks = ['forward', 'reverse', 'repeat-forward', 'repeat-reverse'];
const action = ['bravo'];
const rowKeys = new Map([['Alpha', 'alpha'], ['Bravo', 'bravo'], ['Charlie', 'charlie'],
  ['Branch', 'branch'], ['Child first', 'child-first']]);

const exactKeys = (object, keys, label) =>
  assert.deepEqual(Object.keys(object ?? {}).sort(), [...keys].sort(), label);
const isInterrupted = path => plan.interruptedPaths.includes(path);
const firstFocus = (mode, path) =>
  ['keyboard', 'long-press'].includes(mode) && !['disabled', 'empty'].includes(path) ? 'Alpha' : 'menu';
const tabEvents = (shift, repeated) => [
  ['keydown', shift, false],
  ...(repeated ? [['keydown', shift, true]] : []),
  ['keyup', shift, false]
];

function checkInput(trace, path, browser, label) {
  const host = path === 'host';
  if (!browser) {
    assert.deepEqual(trace.hostEvents, host ? tabEvents(true, false) : [], `${label} host dispatch`);
    return;
  }
  const events = trace.keyEvents.filter(event => event[2] === 'Tab');
  const keys = host ? tabEvents(true, false)
    : isInterrupted(path) ? tabEvents(path === 'reverse', true)
    : [...tabEvents(false, false), ...tabEvents(true, false), ...tabEvents(false, true), ...tabEvents(true, true)];
  assert.deepEqual(events, keys.flatMap(([kind, shift, repeat]) => [
    ['capture', kind, 'Tab', shift, repeat],
    ['bubble', kind, 'Tab', shift, repeat, false]
  ]), `${label} Chromium Tab dispatch and repeat`);
  assert.deepEqual(trace.hostEvents, host ? [
    ['after', 'keydown', 'Shift', true, false],
    ['after', 'keydown', 'Tab', true, false]
  ] : [], `${label} Chromium host dispatch`);
}

export function checkTrace(trace, mode, path, browser, label) {
  const {states} = trace;
  const marks = [];
  function check(mark, {focus, open = true, child = false, actions = [], painted = open, exiting = false} = {}) {
    marks.push(mark);
    const sample = states[mark];
    const name = `${label} ${mark}`;
    assert.ok(sample, `${name} state`);
    assert.equal(sample.open, open, `${name} open`);
    assert.equal(sample.child, child, `${name} child`);
    assert.deepEqual(sample.actions, actions, `${name} actions`);
    if (focus !== undefined) assert.equal(sample.focus, focus, `${name} actual focus`);
    const opacity = sample.opacity;
    assert.ok(typeof opacity === 'number' && opacity >= 0 && opacity <= 1, `${name} opacity`);
    if (painted) assert.equal(sample.painted, true, `${name} painted`);
    if (exiting) {
      assert.equal(sample.exiting, true, `${name} exiting`);
      assert.ok(opacity > 0 && opacity < 1, `${name} intermediate opacity`);
    }
    if (mark === 'settled' || mark === 'settled-host') {
      assert.equal(sample.painted, false, `${name} paint finished`);
      assert.equal(sample.exiting, false, `${name} exit finished`);
      assert.equal(opacity, 0, `${name} hidden opacity`);
    }
    if (browser && (open || mark.startsWith('settled'))) {
      const panel = !open || focus === 'body' ? null : child ? 'Branch' : 'Commands';
      const row = rowKeys.has(focus) && !child ? focus : focus === 'body' ? 'Bravo' : null;
      assert.equal(sample.focusedPanel, panel, `${name} focused panel`);
      assert.equal(sample.tabStop, row, `${name} root row tab stop`);
    } else if (!browser && open) {
      assert.equal(sample.activeKey, rowKeys.get(focus) ?? null, `${name} active key`);
    }
  }

  const initial = firstFocus(mode, path);
  const nested = path === 'nested';
  const interrupted = isInterrupted(path);
  const host = path === 'host';
  const selected = host || interrupted;
  const closed = {open: false, actions: selected ? action : []};
  const focusedRow = nested ? 'Child first' : path === 'row' ? 'Bravo' : initial;
  function checkRootEscape(mark, lastFocus) {
    const visibleExit = states[mark]?.painted && states[mark].opacity > 0;
    if (visibleExit) assert.equal(states[mark].exiting, true, `${label} ${mark} exiting`);
    check(mark, {...closed, focus: visibleExit ? lastFocus : 'trigger',
      exiting: visibleExit && states[mark].opacity < 1});
  }
  check('open', {focus: initial});
  if (path === 'row' || nested || selected) check('row', {focus: nested ? 'Branch' : 'Bravo'});
  if (nested) check('child', {focus: 'Child first', child: true});
  if (selected) check('exit', {...closed, focus: 'Bravo', painted: true, exiting: true});
  if (host) {
    check('ready', {...closed, focus: 'after'});
    check('settled-host', {...closed, focus: 'after'});
    check('reverse', {...closed, focus: 'trigger'});
  } else if (interrupted) {
    check('ready', {focus: browser ? 'body' : 'menu', actions: action});
    check('recovery', {focus: 'Bravo', actions: action});
    check('navigation', {focus: 'Charlie', actions: action});
  } else {
    for (const mark of tabMarks) check(mark, {focus: focusedRow, child: nested});
  }
  if (nested) {
    check('escape', {focus: 'Branch'});
    checkRootEscape('root-escape', 'Branch');
  } else if (host) {
    check('escape', {...closed, focus: 'trigger'});
  } else {
    checkRootEscape('escape', interrupted ? 'Charlie' : focusedRow);
  }
  check('settled', {...closed, focus: 'trigger'});
  exactKeys(states, marks, `${label} recorded states`);
  checkInput(trace, path, browser, label);
}

export function checkMatrix(report, browser, label) {
  const matrix = report.tabCycle;
  exactKeys(matrix, plan.modes, `${label} trigger modes`);
  let count = 0;
  for (const mode of plan.modes) {
    const paths = plan.interruptedModes.includes(mode) ? [...plan.paths, ...plan.interruptedPaths] : plan.paths;
    exactKeys(matrix[mode], paths, `${label} ${mode} paths`);
    for (const path of paths) {
      checkTrace(matrix[mode][path], mode, path, browser, `${label} ${mode} ${path}`);
      count++;
    }
  }
  return count;
}

function main() {
  const [referenceDir, baselineDir, ...candidateDirs] = process.argv.slice(2);
  assert.ok(referenceDir && baselineDir && candidateDirs.length,
    'Usage: node tools/compare-menu-tab-cycle.mjs CHROMIUM BASELINE CANDIDATE [CANDIDATE...]');
  const read = directory => readJSON(join(directory, 'observed.json'));
  const browser = read(referenceDir);
  assert.deepEqual(browser.upstream, s2, 'locked Spectrum release');
  assert.equal(browser.browser, '141.0.7390.37', 'locked Chromium release');
  checkMatrix(browser, true, 'Chromium');
  const baseline = read(baselineDir);
  assert.equal(baseline.platform, 'windows');
  assert.equal(baseline.backend, 'winit/software');
  for (const mode of plan.modes) {
    const fresh = baseline.tabCycle[mode].fresh;
    assert.equal(fresh.states.open.focus, firstFocus(mode, 'fresh'), `baseline ${mode} opened`);
    assert.equal(fresh.states.forward.open, false, `baseline ${mode} Tab closes`);
    assert.equal(fresh.states.forward.focus, 'after', `baseline ${mode} focus leaves the menu`);
    assert.deepEqual(fresh.hostEvents[0], ['keydown', false, false], `baseline ${mode} host dispatch`);
  }
  for (const mode of plan.interruptedModes) {
    const reverse = baseline.tabCycle[mode].reverse;
    assert.equal(reverse.states.recovery.focus, 'menu', `baseline ${mode} reverse Tab misses recovery`);
    assert.equal(reverse.states.navigation.focus, 'menu', `baseline ${mode} navigation remains gated`);
  }
  for (const directory of candidateDirs) {
    const native = read(directory);
    assert.ok(['windows', 'linux'].includes(native.platform));
    assert.equal(native.backend, 'winit/software');
    const count = checkMatrix(native, false, directory);
    console.log(`${directory}: ${count} command menu Tab paths checked against Chromium ${browser.browser}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
