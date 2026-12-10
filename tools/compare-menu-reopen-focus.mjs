// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));
const plan = readJSON(new URL('../examples/menus-consumer/src/reopen-focus-cases.json', import.meta.url));
const {s2} = readJSON(new URL('../research/upstreams.json', import.meta.url));

const owns = (sample, focus, open, actions, label) => {
  assert.equal(sample.focus, focus, `${label} actual focus`);
  assert.equal(sample.open, open, `${label} open state`);
  assert.deepEqual(sample.actions, actions, `${label} actions`);
};

function matrix(report) {
  const data = report.reopenFocus;
  const exactly = (values, keys, label) => assert.deepEqual(Object.keys(values).sort(), [...keys].sort(), label);
  exactly(data, plan.modes, 'trigger mode matrix');
  for (const mode of plan.modes) {
    exactly(data[mode], [...plan.reopens, 'host'], `${mode} phase matrix`);
    for (const phase of plan.reopens) {
      exactly(data[mode][phase], Object.keys(plan.keys), `${mode} ${phase} key sequence matrix`);
      for (const [scenario, keys] of Object.entries(plan.keys)) {
        verifyTrace(data[mode][phase][scenario], ['before-reopen', 'reopen-down', 'reopen-up', 'reopened', ...keys],
          `${mode} ${phase} ${scenario}`);
      }
    }
    exactly(data[mode].host, plan.host, `${mode} host transfer matrix`);
    for (const host of plan.host) verifyTrace(data[mode].host[host], ['host-focus'], `${mode} host ${host}`);
  }
  return data;
}

function verifyTrace(trace, steps, label) {
  const sequence = ['first-down', 'first-up', 'initial', 'commit', ...steps, 'settled', 'stable'];
  assert.deepEqual(Object.keys(trace.marks).sort(), [...sequence].sort(), `${label} sample matrix`);
  let previous = -1;
  for (const step of sequence) {
    const value = trace.marks[step];
    assert.ok(Number.isFinite(value.at) && value.at >= previous, `${label} sample time ${step}`);
    previous = value.at;
    assert.equal(typeof value.open, 'boolean', `${label} open evidence ${step}`);
    assert.equal(typeof value.focus, 'string', `${label} focus evidence ${step}`);
    assert.ok(value.panel === null || Number.isInteger(value.panel) && value.panel > 0, `${label} panel ${step}`);
    assert.ok(Number.isFinite(value.opacity) && value.opacity >= 0 && value.opacity <= 1, `${label} opacity ${step}`);
    assert.ok(Array.isArray(value.actions), `${label} action evidence ${step}`);
  }
  previous = -1;
  for (const frame of trace.frames) {
    assert.ok(Number.isFinite(frame.at) && frame.at >= previous, `${label} frame time`);
    previous = frame.at;
  }
  const commits = trace.events.filter(event => event.type === 'action');
  const actions = trace.marks.stable.actions;
  assert.deepEqual(commits.map(event => event.key), actions, `${label} callback history`);
  assert.ok(commits.length > 0 && commits.length <= 2 && commits.every(event => Number.isFinite(event.at)),
    `${label} action time and count`);
  assert.ok(commits[0].at >= trace.marks.initial.at && commits[0].at <= trace.marks.commit.at, `${label} initial action order`);
  if (commits.length === 2) {
    const activation = trace.marks.Enter ?? trace.marks['Click Charlie'];
    assert.ok(activation && trace.marks.reopened && commits[1].at >= trace.marks.reopened.at
      && commits[1].at <= activation.at, `${label} next action order`);
  }
}

export function checkStableObservation(trace, label) {
  const {settled, stable} = trace.marks;
  const monitored = trace.frames.filter(frame => frame.at >= settled.at);
  assert.ok(stable.at - settled.at >= 100 && monitored.length >= 2, `${label} sustained focus samples`);
  for (const sample of [settled, ...monitored, stable]) owns(sample, stable.focus, stable.open, stable.actions, label);
}

export function checkNativeOpening(sample, mode, actions, label) {
  const hold = mode === 'long-press';
  owns(sample, hold ? 'Alpha' : 'menu', true, actions, label);
  assert.equal(sample.activeKey, hold ? 'alpha' : null, `${label} semantic active row`);
}

function checkReopenPhase(marks, mode, phase, browser, label) {
  const before = marks['before-reopen'];
  const after = marks.reopened;
  assert.equal(before.open, false, `${label} initial logical close`);
  if (phase === 'exiting') {
    assert.ok(before.exiting && before.panel && before.opacity > 0 && before.opacity < 1, `${label} shown exiting panel`);
  } else {
    assert.equal(before.panel, null, `${label} fully closed before reopen`);
    assert.equal(before.focus, 'trigger', `${label} restored trigger before reopen`);
  }
  if (mode === 'long-press') {
    assert.equal(marks['reopen-down'].open, false, `${label} hold starts closed`);
    assert.ok(marks['reopen-up'].at - marks['reopen-down'].at >= 475, `${label} hold elapsed`);
  }
  if (browser) {
    if (phase === 'exiting' && mode !== 'long-press') {
      assert.equal(after.panel, before.panel, `${label} retained popover`);
    } else {
      assert.notEqual(after.panel, marks.initial.panel, `${label} new popover after exit`);
    }
  }
}

function checkRow(sample, row, browser, label) {
  owns(sample, row, true, ['bravo'], label);
  assert.equal(browser ? sample.activeRow : sample.activeKey, browser ? row : row.toLowerCase(), `${label} semantic row`);
}

function checkKeys(marks, mode, scenario, browser, label) {
  const hold = mode === 'long-press';
  const down = hold || marks['Hover Alpha'] ? 'Bravo' : 'Alpha';
  if (marks['Hover Alpha']) checkRow(marks['Hover Alpha'], 'Alpha', browser, `${label} hover`);
  if (marks.Tab && !browser) {
    owns(marks.Tab, 'after', false, ['bravo'], `${label} Tab`);
    owns(marks.stable, 'after', false, ['bravo'], label);
    return;
  }
  if (marks.ArrowDown) checkRow(marks.ArrowDown, down, browser, `${label} ArrowDown`);
  if (marks.ArrowUp) checkRow(marks.ArrowUp, 'Charlie', browser, `${label} ArrowUp`);
  if (scenario.endsWith('-enter')) {
    owns(marks.stable, 'trigger', false, ['bravo', down.toLowerCase()], label);
  } else if (scenario === 'enter') {
    owns(marks.stable, hold ? 'trigger' : 'menu', !hold, hold ? ['bravo', 'alpha'] : ['bravo'], label);
  } else if (scenario === 'click') {
    owns(marks.stable, 'trigger', false, ['bravo', 'charlie'], label);
  } else if (scenario === 'tab' || scenario === 'tab-escape') {
    owns(marks.Tab, hold ? 'Alpha' : 'menu', true, ['bravo'], `${label} Tab`);
    const stays = scenario === 'tab';
    const destination = stays ? hold ? 'Alpha' : 'menu' : 'trigger';
    owns(marks.stable, destination, stays, ['bravo'], label);
  } else if (scenario === 'shortcut') {
    owns(marks.stable, hold ? 'Alpha' : 'menu', true, ['bravo'], label);
  } else {
    owns(marks.stable, 'trigger', false, ['bravo'], label);
  }
}

export function checkDeferredKeys(trace, scenario, browser, label) {
  const {marks} = trace;
  const idle = browser ? 'body' : 'menu';
  if (marks.Tab) checkRow(marks.Tab, 'Bravo', browser, `${label} Tab recovers the previous row`);
  if (marks['Hover Alpha']) checkRow(marks['Hover Alpha'], 'Alpha', browser, `${label} hover recovers a row`);
  if (scenario === 'tab-down-enter') {
    checkRow(marks.ArrowDown, 'Charlie', browser, `${label} ArrowDown after Tab`);
    owns(marks.stable, 'trigger', false, ['bravo', 'charlie'], label);
  } else if (scenario === 'hover-down-enter') {
    checkRow(marks.ArrowDown, 'Bravo', browser, `${label} ArrowDown after hover`);
    owns(marks.stable, 'trigger', false, ['bravo', 'bravo'], label);
  } else if (scenario === 'tab') {
    owns(marks.stable, 'Bravo', true, ['bravo'], label);
  } else if (scenario === 'tab-escape') {
    owns(marks.stable, 'trigger', false, ['bravo'], label);
  } else if (scenario === 'click') {
    owns(marks.stable, 'trigger', false, ['bravo', 'charlie'], label);
  } else {
    for (const key of plan.keys[scenario]) owns(marks[key], idle, true, ['bravo'], `${label} gated ${key}`);
    owns(marks.stable, idle, true, ['bravo'], label);
  }
  if (!browser) {
    const recovered = marks.Tab ?? marks['Hover Alpha'] ?? marks['Click Charlie'] ?? marks.stable;
    const leaked = trace.events.filter(event => ['host-keydown', 'host-keyup'].includes(event.type)
      && event.at >= marks.reopened.at && event.at <= recovered.at);
    assert.deepEqual(leaked, [], `${label} no host shortcut dispatch before recovery`);
  }
}

function checkBrowser(data) {
  for (const mode of plan.modes) {
    for (const phase of plan.reopens) {
      for (const scenario of Object.keys(plan.keys)) {
        const label = `Chromium ${mode} ${phase} ${scenario}`;
        const trace = data[mode][phase][scenario];
        const {marks} = trace;
        checkReopenPhase(marks, mode, phase, true, label);
        if (phase === 'exiting' && mode !== 'long-press') {
          owns(marks.reopened, 'body', true, ['bravo'], label);
          assert.equal(marks.reopened.activeRow, null, `${label} DOM active row`);
          assert.equal(marks.reopened.tabStopRow, 'Bravo', `${label} retained row tab stop`);
          checkDeferredKeys(trace, scenario, true, label);
        } else {
          const hold = mode === 'long-press';
          owns(marks.reopened, hold ? 'Alpha' : 'menu', true, ['bravo'], label);
          assert.equal(marks.reopened.activeRow, hold ? 'Alpha' : null, `${label} active row`);
          checkKeys(marks, mode, scenario, true, label);
        }
        checkStableObservation(trace, label);
      }
    }
    owns(data[mode].host.action.marks.stable, 'trigger', false, ['bravo'], `Chromium ${mode} attempted action focus transfer`);
    owns(data[mode].host.exit.marks.stable, 'after', false, ['bravo'], `Chromium ${mode} successful exit focus transfer`);
  }
}

function checkNative(data) {
  for (const mode of plan.modes) {
    for (const phase of plan.reopens) {
      for (const scenario of Object.keys(plan.keys)) {
        const label = `native ${mode} ${phase} ${scenario}`;
        const trace = data[mode][phase][scenario];
        const {marks} = trace;
        checkReopenPhase(marks, mode, phase, false, label);
        checkNativeOpening(marks.initial, mode, [], `${label} initial open`);
        checkNativeOpening(marks.reopened, mode, ['bravo'], label);
        owns(marks.commit, 'Bravo', false, ['bravo'], `${label} focus stays during first action sample`);
        assert.ok(marks.commit.exiting && marks.commit.opacity > 0, `${label} first action remains painted`);
        if (phase === 'exiting' && mode !== 'long-press') checkDeferredKeys(trace, scenario, false, label);
        else checkKeys(marks, mode, scenario, false, label);
        checkStableObservation(trace, label);
      }
    }
    for (const host of plan.host) {
      const label = `native ${mode} host focus during ${host}`;
      const trace = data[mode].host[host];
      owns(trace.marks['host-focus'], 'after', false, ['bravo'], label);
      owns(trace.marks.stable, 'after', false, ['bravo'], label);
      checkStableObservation(trace, label);
    }
  }
}

function main() {
  const [referenceDir, baselineDir, ...candidateDirs] = process.argv.slice(2);
  assert.ok(referenceDir && baselineDir && candidateDirs.length,
    'Usage: node tools/compare-menu-reopen-focus.mjs CHROMIUM BASELINE CANDIDATE [CANDIDATE...]');
  const read = directory => readJSON(join(directory, 'observed.json'));
  const browser = read(referenceDir);
  assert.equal(browser.upstream.commit, s2.commit);
  assert.ok(browser.browser);
  checkBrowser(matrix(browser));
  const baseline = read(baselineDir);
  assert.equal(baseline.platform, 'windows');
  const older = matrix(baseline);
  owns(older.press.closed.enter.marks.reopened, 'Alpha', true, ['bravo'], 'baseline begins with an active row');
  owns(older.press.closed.enter.marks.stable, 'trigger', false, ['bravo', 'alpha'], 'baseline direct Enter commits');
  for (const mode of ['context', 'long-press']) {
    owns(older[mode].closed.enter.marks.commit, 'trigger', false, ['bravo'], `baseline ${mode} early trigger focus`);
    owns(older[mode].host.action.marks.stable, 'trigger', false, ['bravo'], `baseline ${mode} overrides host focus`);
  }
  for (const directory of candidateDirs) {
    const native = read(directory);
    assert.ok(['windows', 'linux'].includes(native.platform));
    assert.equal(native.backend, 'winit/software');
    checkNative(matrix(native));
    const count = plan.modes.length * (plan.reopens.length * Object.keys(plan.keys).length + plan.host.length);
    console.log(`${directory}: ${count} reopen, recovery and host-focus traces checked against Chromium ${browser.browser}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
