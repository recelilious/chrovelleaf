// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const cases = ['normal', 'direct-disabled', 'direct-reenabled', 'retained-disabled',
  'retained-reenabled', 'draft-reenabled', 'host-focus', 'host-clear'];
const themes = ['light', 'dark'];
const names = {first: 'First', before: 'Before', editor: 'Amount', after: 'After amount', last: 'Last'};
const borders = {light: {focused: [19, 19, 19], idle: [218, 218, 218]},
  dark: {focused: [242, 242, 242], idle: [57, 57, 57]}};
const keyName = reverse => reverse ? 'Shift+Tab' : 'Tab';
const read = async path => JSON.parse(await readFile(path, 'utf8'));

export function tabBlurFrames(includeDraft = true) {
  return cases.filter(route => includeDraft || route !== 'draft-reenabled').flatMap(route =>
    ['forward', 'reverse'].flatMap(direction => {
      const phases = ['entry'];
      if (route === 'draft-reenabled') phases.push('draft');
      if (route !== 'normal') phases.push('blur');
      if (route !== 'normal' && !route.endsWith('-disabled')) phases.push('enable');
      if (route.startsWith('host-')) phases.push('host');
      phases.push('press', 'release');
      if (route.endsWith('-reenabled')) phases.push('return');
      return phases.map(phase => ({route, direction, phase, id: [route, direction, phase].join('/')}));
    }));
}

function expected(frame, profile, theme) {
  const {route, direction, phase} = frame;
  const disabled = phase === 'blur' || route.endsWith('-disabled') && ['press', 'release'].includes(phase);
  const reverse = direction === 'reverse';
  const sibling = reverse ? 'before' : 'after';
  const boundary = reverse ? 'last' : 'first';
  const earlier = profile === 'baseline-extended' || profile === 'stock';
  const held = ['press', 'release'].includes(phase);
  let focus = 'editor';
  if (phase === 'blur' || phase === 'enable') focus = 'body';
  if (phase === 'host') focus = route === 'host-clear' ? 'body' : reverse ? 'after' : 'before';
  if (held && route !== 'host-focus') {
    focus = earlier ? boundary : sibling;
    if (route === 'normal') focus = sibling;
    if (route === 'host-clear') focus = profile === 'chromium' ? reverse ? 'editor' : 'last' : boundary;
  }
  if (phase === 'return' && earlier) focus = reverse ? 'first' : 'last';
  const retained = route.startsWith('retained-') && (['blur', 'enable'].includes(phase) ||
    profile === 'stock' && (held || phase === 'return'));
  const ring = focus === 'editor' || retained ? 2 : 0;
  const border = borders[theme][focus === 'editor' || retained && !disabled ? 'focused' : 'idle'];
  const key = held ? keyName(reverse) : phase === 'entry' ? 'Tab' : phase === 'return' ? keyName(!reverse) : null;
  return {focus, ring, border, key, draft: phase === 'draft' ? '6' : '3', disabled};
}

function checkBrowserKeys(events, frame, key, label) {
  assert(Array.isArray(events) && events.every(event => event.trusted === true), label + ' trusted DOM events');
  if (!key) return;
  const down = key === 'Tab' ? ['keydown:Tab'] : ['keydown:Shift', 'keydown:Tab'];
  const up = key === 'Tab' ? ['keyup:Tab'] : ['keyup:Tab', 'keyup:Shift'];
  const actual = events.filter(event => event.type === 'keydown' || event.type === 'keyup')
    .map(event => event.type + ':' + event.key);
  const expectedKeys = frame.phase === 'press' ? down : frame.phase === 'release' ? up : [...down, ...up];
  assert.deepEqual(actual, expectedKeys, label + ' DOM key edges');
}

export function checkTabBlurRows(rows, profile, theme, endpoint = 'win32') {
  assert(['chromium', 'stock', 'baseline-extended', 'extended'].includes(profile), 'unknown profile');
  assert(themes.includes(theme), 'unknown theme');
  const frames = tabBlurFrames(endpoint === 'win32');
  const routeLabel = profile + '/' + endpoint + '/' + theme;
  assert.deepEqual(rows.map(row => row.phase), frames.map(frame => frame.id), routeLabel + ' frame sequence');
  const differences = [];
  const process = rows[0].provider?.process;
  for (const [index, frame] of frames.entries()) {
    const {state, foreground, provider, input} = rows[index];
    const label = routeLabel + '/' + frame.id;
    const {focus, ring, border, disabled, key, draft} = expected(frame, profile, theme);
    assert.deepEqual({focus: state.focus, ring: state.ring, border: state.border,
      disabled: state.disabled, draft: state.draft, value: state.value, changes: state.changes},
    {focus, ring, border, disabled, draft, value: 3, changes: []}, label + ' focused item, paint and value');
    if (endpoint === 'win32') {
      assert.equal(foreground, true, label + ' foreground');
      assert.equal(input, key ? 'SendInput ' + key : frame.phase === 'draft' ? 'SendInput edit' : 'host', label + ' input');
      assert(Number.isInteger(process) && process > 0, label + ' UIA process');
      const browser = profile === 'chromium';
      const role = focus === 'editor' ? 'Edit' : focus !== 'body' ? 'Button' : browser ? 'Document' : 'Window';
      const name = focus === 'body'
        ? browser ? 'Chrovelleaf pinned NumberField desktop' : 'Chrovelleaf numeric behavior fixture'
        : names[focus];
      assert.deepEqual(provider, {name, role: 'ControlType.' + role, focused: true, enabled: true, process},
        label + ' external UIA focus owner');
      if (browser) {
        assert.equal(state.documentFocused, true, label + ' document focus');
        checkBrowserKeys(state.browserFocusEvents, frame, key, label);
      }
    } else if (key) {
      assert.equal(input, 'RAIL ' + key, label + ' projected input');
    } else {
      assert.equal(input, 'host', label + ' host phase');
    }
    const browser = expected(frame, 'chromium', theme);
    for (const [property, value] of Object.entries({focus, ring, border})) {
      if (JSON.stringify(browser[property]) !== JSON.stringify(value)) {
        differences.push({phase: frame.id, property, chromium: browser[property], native: value});
      }
    }
  }
  return {route: routeLabel, frames: frames.length, differences};
}

function navigationEdges(includeDraft) {
  const combo = reverse => [...(reverse ? ['Pressed:ShiftLeft'] : []),
    'Pressed:Tab', 'Released:Tab', ...(reverse ? ['Released:ShiftLeft'] : [])];
  return tabBlurFrames(includeDraft).flatMap(({direction, phase}) => {
    if (phase === 'entry') return combo(false);
    if (phase === 'press') return combo(direction === 'reverse');
    if (phase === 'return') return combo(direction === 'forward');
    return [];
  });
}

async function verifyWinit(directory, includeDraft) {
  const actual = (await readFile(join(directory, 'winit.log'), 'utf8')).split(/\r?\n/)
    .flatMap(line => {
      const event = line.match(/physical_key: Code\((Tab|ShiftLeft)\).*state: (Pressed|Released), repeat: false.*is_synthetic: false/);
      return event ? [event[2] + ':' + event[1]] : [];
    });
  assert.deepEqual(actual, navigationEdges(includeDraft), directory + ' delivered native key edges');
}

async function verifyProjectedInput(directory, receipt) {
  await verifyWinit(directory, false);
  const actions = (await readFile(join(directory, 'rail-actions.jsonl'), 'utf8')).trim().split(/\r?\n/)
    .map(line => JSON.parse(line)).filter(action => action.operation === 'tab' || action.operation === 'shift');
  assert(Number.isInteger(receipt.projected_hwnd) && receipt.projected_hwnd > 0, 'projected window handle');
  assert(actions.every(action => action.reply === 'ok' && action.request.source === receipt.projected_hwnd &&
    typeof action.request.down === 'boolean'), 'all projected edges reached the owned window');
  assert.deepEqual(actions.map(action =>
    (action.request.down ? 'Pressed:' : 'Released:') + (action.operation === 'tab' ? 'Tab' : 'ShiftLeft')),
  navigationEdges(false), 'projected key edges');
  if (receipt.protocol === 'wayland') {
    const wire = await readFile(join(directory, 'native-wire.log'), 'utf8');
    for (const code of [15, 42]) {
      for (const state of [0, 1]) {
        assert.match(wire, new RegExp(String.raw`wl_keyboard[#@]\d+\.key\(\d+,\s*\d+,\s*${code},\s*${state}\)`));
      }
    }
  } else {
    const owner = await readFile(join(directory, 'xwayland-window.txt'), 'utf8');
    assert.match(receipt.xid, /^0x[0-9a-f]+$/);
    assert.equal(Number(owner.split('=').at(-1)), receipt.client_pid, 'XWayland window owner');
  }
}

export async function compareTabBlur(profile, output) {
  const receipt = await read(join(output, 'receipt.json'));
  assert(receipt.completed === true && receipt.foregroundRestored === true && receipt.tabBlurOnly === true &&
    receipt.windowInput === true, 'complete foreground lease and winit capture required');
  assert.match(receipt.nativeSha256, /^[0-9a-f]{64}$/, 'native executable hash');
  assert.equal(receipt.profile, profile === 'stock' ? 'stock' : 'extended');
  const reports = [];
  for (const theme of themes) {
    const browser = join(output, 'chromium-' + theme);
    const native = join(output, 'native-' + theme);
    const browserRows = await read(join(browser, 'rows.json'));
    reports.push(checkTabBlurRows(browserRows, 'chromium', theme));
    await verifyWinit(native, true);
    const nativeRows = await read(join(native, 'rows.json'));
    reports.push(checkTabBlurRows(nativeRows, profile, theme));
    if (profile === 'extended') {
      const index = nativeRows.findIndex(row => row.phase === 'retained-reenabled/reverse/press');
      const missingFrame = nativeRows.filter((_, sample) => index !== sample);
      assert.throws(() => checkTabBlurRows(missingFrame, profile, theme), /frame sequence/);
      const wrongOwner = structuredClone(nativeRows);
      wrongOwner[index].provider.name = 'Last';
      assert.throws(() => checkTabBlurRows(wrongOwner, profile, theme), /external UIA focus owner/);
      const earlyKeyUp = structuredClone(browserRows);
      earlyKeyUp[index].state.browserFocusEvents.push({type: 'keyup', key: 'Tab', trusted: true});
      assert.throws(() => checkTabBlurRows(earlyKeyUp, 'chromium', theme), /DOM key edges/);
    }
  }
  return {receipt, reports};
}

async function main([profile, ...paths]) {
  assert(['stock', 'baseline-extended', 'extended'].includes(profile) && paths.length,
    'Usage: node reference/compare-numberfield-tab-after-blur.mjs <stock|baseline-extended|extended> <capture directory>...');
  const checks = [];
  for (const path of paths) {
    const projected = await access(join(path, 'protocol-input.json')).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    if (projected) {
      const receipt = await read(join(path, 'protocol-input.json'));
      assert(receipt.completed === true && receipt.exit_code === 0 && receipt.tab_shift_edges === true,
        'complete projected input capture required');
      assert.equal(receipt.settle_ms, 210, 'projected border settle interval');
      assert(['wayland', 'x11'].includes(receipt.protocol) && receipt.archive?.source_revision);
      assert.match(receipt.archive.sha256, /^[0-9a-f]{64}$/);
      assert.match(receipt.executable.sha256, /^[0-9a-f]{64}$/);
      assert(receipt.protocol === 'wayland' ? receipt.wayland_tab_and_shift : receipt.xwayland && receipt.xid);
      await verifyProjectedInput(path, receipt);
      const report = checkTabBlurRows(await read(join(path, 'rows.json')), profile, receipt.theme, receipt.protocol);
      assert.equal(receipt.frames, report.frames, 'projected software frame count');
      checks.push({receipt, reports: [report]});
    } else {
      checks.push(await compareTabBlur(profile, path));
    }
  }
  console.log(JSON.stringify({profile, checks}, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
