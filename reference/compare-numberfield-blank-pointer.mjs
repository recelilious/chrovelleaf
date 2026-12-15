// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {checkXtestCapture} from './numberfield-blank-xtest-evidence.mjs';

const {values: {browser}, positionals: [profile, ...outputs]} =
  parseArgs({allowPositionals: true, options: {browser: {type: 'string'}}});
assert(['stock', 'baseline-extended', 'extended'].includes(profile) && outputs.length,
  'Usage: node reference/compare-numberfield-blank-pointer.mjs <stock|baseline-extended|extended> <capture directories> [--browser <Win32 capture>]');
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const themes = {light: {focused: 19, idle: 218}, dark: {focused: 242, idle: 57}};
const projectedPhases = ['entry', 'blur', 'hover', 'press', 'hold', 'release', 'escape', 'before', 'reentry'];
const windowsPhases = ['entry', 'blur', 'hover', 'press', 'hold', 'release', 'modified', 'keyboard',
  'second-click', 'escape', 'before', 'reentry', 'editor-click'];
const hiddenByPointer = ['press', 'hold', 'release', 'modified', 'second-click'];
const windowsInputs = {entry: 'SendInput Tab', hover: 'Win32 motion', press: 'SendInput mouse down',
  release: 'SendInput mouse up', modified: 'SendInput Ctrl+Left', keyboard: 'SendInput Left',
  'second-click': 'SendInput mouse', escape: 'SendInput Escape', reentry: 'SendInput Tab', 'editor-click': 'SendInput mouse'};
const projectedInputNames = {entry: 'Tab', hover: 'motion', press: 'mouse down', release: 'mouse up',
  escape: 'Escape', reentry: 'Tab'};
const transportNames = {'xwayland-xtest': 'XTEST pointer and RAIL keys', 'nested-weston': 'Weston XTEST'};

function expected(route, phase, currentProfile, theme) {
  const inEditor = ['entry', 'reentry', 'editor-click'].includes(phase);
  const focus = inEditor ? 'editor' : phase === 'before' ? 'before' : 'body';
  const retained = route === 'retained' && (focus === 'body' || currentProfile === 'stock' && focus === 'before');
  const oldNative = ['stock', 'baseline-extended'].includes(currentProfile);
  const ring = inEditor && phase !== 'editor-click' || retained && (oldNative || !hiddenByPointer.includes(phase)) ? 2 : 0;
  const channel = inEditor || retained ? themes[theme].focused : themes[theme].idle;
  return {focus, ring, border: [channel, channel, channel], draft: '3', value: 3, disabled: false, changes: []};
}

function checkBrowser(row, phase, label) {
  assert.equal(row.state.documentFocused, true, label + ' document is active');
  assert.equal(row.state.browserFocusVisible, row.state.ring === 2, label + ' group focus-visible state');
  const events = row.state.browserFocusEvents;
  assert(Array.isArray(events) && events.every(event => event.trusted === true), label + ' trusted events');
  if (phase === 'hover') assert(events.some(event => event.type === 'pointermove'), label + ' real hover');
  const pointerEdges = events.filter(event => event.type === 'pointerdown' || event.type === 'pointerup');
  const expectedEdges = {
    press: ['pointerdown'], release: ['pointerup'],
    'second-click': ['pointerdown', 'pointerup'], 'editor-click': ['pointerdown', 'pointerup'],
  };
  // The entry may also contain the driver click used to bring the owned window forward.
  if (phase !== 'entry') assert.deepEqual(pointerEdges.map(event => event.type), expectedEdges[phase] ?? [], label + ' pointer edges');
  for (const event of pointerEdges) {
    assert.equal(event.pointerType, 'mouse', label + ' mouse source');
    assert.equal(event.button, 0, label + ' left mouse button');
    assert.equal(event.buttons, event.type === 'pointerdown' ? 1 : 0, label + ' held mouse state');
    if (['press', 'release', 'second-click'].includes(phase)) {
      assert(['body', 'html', 'app', 'behavior'].includes(event.target), label + ' empty document surface');
    }
  }
  const expectedKeys = {entry: ['Tab'], modified: ['Control', 'ArrowLeft'], keyboard: ['ArrowLeft'],
    escape: ['Escape'], reentry: ['Tab']};
  if (expectedKeys[phase]) {
    assert.deepEqual(events.filter(event => event.type === 'keydown').map(event => event.key),
      expectedKeys[phase], label + ' key-down');
    assert.deepEqual(events.filter(event => event.type === 'keyup').map(event => event.key).sort(),
      [...expectedKeys[phase]].sort(), label + ' key-up');
  }
}

function checkRows(rows, currentProfile, theme, endpoint) {
  assert(Object.hasOwn(themes, theme), 'known theme');
  const win32 = endpoint === 'win32';
  const phases = win32 ? windowsPhases : projectedPhases;
  const inputSource = transportNames[endpoint] ?? 'RAIL';
  const label = [currentProfile, endpoint, theme].join('/');
  assert.deepEqual(rows.map(row => row.phase), ['retained', 'direct'].flatMap(route => phases.map(phase => route + '/' + phase)),
    label + ' frame order');
  const differences = [];
  for (const row of rows) {
    const [route, phase] = row.phase.split('/');
    const point = label + '/' + row.phase;
    const input = win32 ? windowsInputs[phase] : projectedInputNames[phase] && inputSource + ' ' + projectedInputNames[phase];
    assert.equal(row.input, input ?? 'host', point + ' input route');
    const {focus, ring, border, draft, value, disabled, changes} = row.state;
    assert.deepEqual({focus, ring, border, draft, value, disabled, changes},
      expected(route, phase, currentProfile, theme), point + ' focus owner, outline, border and value');
    if (win32) {
      const chromium = currentProfile === 'chromium';
      const name = focus === 'editor' ? 'Amount' : focus === 'before' ? 'Before' :
        chromium ? 'Chrovelleaf pinned NumberField desktop' : 'Chrovelleaf numeric behavior fixture';
      const role = focus === 'editor' ? 'Edit' : focus === 'before' ? 'Button' : chromium ? 'Document' : 'Window';
      const process = rows[0].provider?.process;
      assert.equal(row.foreground, true, point + ' foreground');
      if (['hover', 'press', 'hold', 'release', 'second-click', 'editor-click'].includes(phase)) {
        assert.equal(row.cursorOverFixture, true, point + ' pointer hit the owned window');
      }
      assert(Number.isInteger(process) && process > 0, point + ' real UIA process');
      assert.deepEqual(row.provider, {name, role: 'ControlType.' + role, process, focused: true, enabled: true},
        point + ' external UIA owner');
      if (chromium) checkBrowser(row, phase, point);
    }
    const ref = expected(route, phase, 'chromium', theme);
    if (ring !== ref.ring || border[0] !== ref.border[0]) differences.push(row.phase);
  }
  return {route: label, frames: rows.length, differences};
}

async function checkMouseTrace(directory, clicks) {
  const log = await readFile(join(directory, 'winit.log'), 'utf8');
  const edges = [...log.matchAll(/MouseInput .*state: (Pressed|Released), button: Left/g)].map(m => m[1]);
  assert.deepEqual(edges.slice(-2 * clicks), Array.from({length: clicks}, () => ['Pressed', 'Released']).flat(),
    directory + ' native mouse button delivery');
  return log;
}

const checks = [];
for (const output of outputs) {
  const projected = await access(join(output, 'protocol-input.json')).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  if (projected) {
    const receipt = await read(join(output, 'protocol-input.json'));
    assert(receipt.completed && receipt.exit_code === 0 && receipt.settle_ms === 210, 'completed native receipt');
    assert.match(receipt.archive.sha256, /^[0-9a-f]{64}$/);
    assert.match(receipt.archive.source_revision, /^[0-9a-f]{40}$/);
    assert.match(receipt.executable.sha256, /^[0-9a-f]{64}$/);
    const rows = await read(join(output, 'rows.json'));
    if (receipt.transport) {
      assert(browser, 'Pass --browser with a full Win32 Chromium blank-pointer capture for XTEST replay');
      assert(Object.hasOwn(transportNames, receipt.transport), 'known projected input transport');
      const browserReceipt = await read(join(browser, 'receipt.json'));
      assert(browserReceipt.completed && browserReceipt.blankPointerOnly && browserReceipt.foregroundRestored,
        'complete Chromium foreground capture');
      const chromium = await read(join(browser, 'chromium-' + receipt.theme, 'rows.json'));
      checkRows(chromium, 'chromium', receipt.theme, 'win32');
      const result = checkRows(rows, profile, receipt.theme, receipt.transport);
      await checkXtestCapture(output, receipt, rows, chromium, result.differences);
      assert.equal(result.frames, receipt.frames, 'sampled frames');
      checks.push({receipt, comparisons: [result]});
      continue;
    }
    assert.equal(receipt.blank_pointer_edges, true, 'RAIL blank-pointer input receipt');
    const log = await checkMouseTrace(output, 2);
    assert.equal([...log.matchAll(/MouseInput .*state: (?:Pressed|Released), button: Left/g)].length, 4,
      'exact projected mouse sequence');
    for (const key of ['Tab', 'Escape']) {
      assert.equal([...log.matchAll(new RegExp('logical_key: Named\\(' + key + '\\).*state: (?:Pressed|Released), repeat: false.*is_synthetic: false', 'g'))].length,
        key === 'Tab' ? 8 : 4, 'projected key delivery for ' + key);
    }
    const rail = (await readFile(join(output, 'rail-actions.jsonl'), 'utf8')).trim().split(/\r?\n/).map(JSON.parse);
    const buttonActions = rail.filter(action => action.operation === 'button');
    assert.deepEqual(buttonActions.map(action => action.request.down), [true, false, true, false], 'projected held edges');
    assert(buttonActions.every(action => {
      const hit = JSON.parse(action.reply);
      return hit.foreground === receipt.projected_hwnd && hit.hit === receipt.projected_hwnd;
    }), 'projected pointer endpoint');
    if (receipt.protocol === 'wayland') {
      assert.equal(receipt.wayland_pointer_tab_and_escape, true);
      const wire = await readFile(join(output, 'native-wire.log'), 'utf8');
      for (const state of [0, 1]) assert.match(wire, new RegExp(String.raw`wl_pointer[#@]\d+\.button\(\d+,\s*\d+,\s*272,\s*${state}\)`));
    } else {
      assert(receipt.protocol === 'x11' && receipt.xwayland && /^0x[0-9a-f]+$/.test(receipt.xid));
      const owner = await readFile(join(output, 'xwayland-window.txt'), 'utf8');
      assert.equal(Number(owner.split('=').at(-1)), receipt.client_pid, 'XWayland window owner');
    }
    const result = checkRows(rows, profile, receipt.theme, receipt.protocol);
    assert.equal(result.frames, receipt.frames, 'projected sampled frames');
    checks.push({receipt, comparisons: [result]});
  } else {
    const receipt = await read(join(output, 'receipt.json'));
    assert(receipt.completed && receipt.foregroundRestored && receipt.blankPointerOnly);
    assert.equal(receipt.profile, profile === 'stock' ? 'stock' : 'extended');
    assert.match(receipt.nativeSha256, /^[0-9a-f]{64}$/);
    const comparisons = [];
    for (const theme of Object.keys(themes)) {
      const browserRows = await read(join(output, 'chromium-' + theme, 'rows.json'));
      const native = join(output, 'native-' + theme);
      const nativeRows = await read(join(native, 'rows.json'));
      comparisons.push(checkRows(browserRows, 'chromium', theme, 'win32'), checkRows(nativeRows, profile, theme, 'win32'));
      if (receipt.windowInput) await checkMouseTrace(native, 6);
      if (profile === 'extended') {
        const index = nativeRows.findIndex(row => row.phase === 'retained/press');
        assert.throws(() => checkRows(nativeRows.filter((_, row) => row !== index), profile, theme, 'win32'), /frame order/);
        const wrongRing = structuredClone(nativeRows);
        wrongRing[index].state.ring = 2;
        assert.throws(() => checkRows(wrongRing, profile, theme, 'win32'), /retained\/press focus owner, outline/);
        const earlyRelease = structuredClone(browserRows);
        earlyRelease[index].state.browserFocusEvents.push({type: 'pointerup', trusted: true});
        assert.throws(() => checkRows(earlyRelease, 'chromium', theme, 'win32'), /retained\/press pointer edges/);
      }
    }
    checks.push({receipt, comparisons});
  }
}
console.log(JSON.stringify({profile, checks}, null, 2));
