// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {access, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

const cases = ['normal', 'direct-disabled', 'direct-reenabled', 'retained-disabled',
  'retained-reenabled', 'draft-reenabled', 'host-focus', 'host-clear'];
const themes = ['light', 'dark'];
const profiles = ['stock', 'baseline-extended', 'extended', 'stock-integrated'];
const browserDigests = {
  light: '850e9e589cb1d8ab87974880dd655104f72953c9f374680b762cc63e51b2a34e',
  dark: 'e4afc24fb3f997b03b64ad759daad88beb76825d059e29a70a811f66de631bef',
};
const comparedState = ['focus', 'ring', 'border', 'disabled', 'draft', 'value', 'changes'];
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

const scopeFrames = () => tabBlurFrames().filter(({route}) =>
  ['direct-reenabled','host-focus','host-clear'].includes(route));

export function checkTabBlurRows(rows, profile, theme, endpoint = 'win32', scopeOnly = false) {
  assert(profile === 'chromium' || profiles.includes(profile), 'unknown profile');
  assert(themes.includes(theme), 'unknown theme');
  const frames = scopeOnly ? scopeFrames() : tabBlurFrames(endpoint === 'win32');
  const routeLabel = profile + '/' + endpoint + '/' + theme + (scopeOnly ? '/explicit-scope' : '');
  assert.deepEqual(rows.map(row => row.phase), frames.map(frame => frame.id), routeLabel + ' frame sequence');
  const differences = [];
  const process = rows[0].provider?.process;
  for (const [index, frame] of frames.entries()) {
    const {state, foreground, provider, input} = rows[index];
    const label = routeLabel + '/' + frame.id;
    const {focus, ring, border, disabled, key, draft} = expected(frame, scopeOnly ? 'chromium' : profile, theme);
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

function frameEdges({direction, phase}) {
  const reverse = phase === 'return' ? direction === 'forward' : phase !== 'entry' && direction === 'reverse';
  const down = [...(reverse ? ['Pressed:ShiftLeft'] : []), 'Pressed:Tab'];
  const up = ['Released:Tab', ...(reverse ? ['Released:ShiftLeft'] : [])];
  if (phase === 'entry' || phase === 'return') return [...down, ...up];
  if (phase === 'press') return down;
  if (phase === 'release') return up;
  return [];
}

const navigationEdges = includeDraft => tabBlurFrames(includeDraft).flatMap(frameEdges);

function winitNavigationEdges(lines) {
  return lines.flatMap(line => {
    const event = line.match(/physical_key: Code\((Tab|ShiftLeft)\).*state: (Pressed|Released), repeat: false.*is_synthetic: false/);
    return event ? [event[2] + ':' + event[1]] : [];
  });
}

export function checkTabWinit(log, includeDraft, rows, scopeOnly = false) {
  const lines = log.trimEnd().split(/\r?\n/);
  const frames = scopeOnly ? scopeFrames() : tabBlurFrames(includeDraft);
  assert.deepEqual(winitNavigationEdges(lines), frames.flatMap(frameEdges), 'delivered native Tab and Shift key edges');
  if (!rows) return;
  let start = 0;
  for (const [index, frame] of frames.entries()) {
    const end = rows[index]?.winit_lines;
    assert(Number.isInteger(end) && end >= start && end <= lines.length, frame.id + ' native trace offset');
    assert.deepEqual(winitNavigationEdges(lines.slice(start, end)), frameEdges(frame), frame.id + ' native key edges before sample');
    start = end;
  }
}

async function verifyWinit(directory, includeDraft, rows) {
  checkTabWinit(await readFile(join(directory, 'winit.log'), 'utf8'), includeDraft, rows);
}

async function verifyProjectedInput(directory, receipt, rows) {
  await verifyWinit(directory, false, rows);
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
    if (rows) {
      const unique = new Set();
      const edges = [...wire.matchAll(/wl_keyboard[#@]\d+\.key\((\d+),\s*(\d+),\s*(15|42),\s*(0|1)\)/g)]
        .flatMap(([, serial, time, code, state]) => {
          const identity = `${serial}/${time}/${code}/${state}`;
          if (unique.has(identity)) return [];
          unique.add(identity);
          return [`${state === '1' ? 'Pressed' : 'Released'}:${code === '15' ? 'Tab' : 'ShiftLeft'}`];
        });
      assert.deepEqual(edges, navigationEdges(false), 'ordered Wayland Tab and Shift edges');
      return;
    }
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

export function checkTabOriginReceipt(profile, receipt, projected) {
  const optIn = projected ? receipt.tab_origin : receipt.tabOrigin;
  if (profile === 'stock-integrated') {
    assert.equal(receipt.profile, 'stock', 'Tab-origin receipt identifies the stock fixture');
    assert(optIn === true && (projected ? receipt.window_input : receipt.windowInput) === true,
      'stock-integrated receipt records Tab-origin and window input opt-in');
  } else {
    assert(optIn !== true, 'use stock-integrated for an opted-in Tab-origin capture');
  }
}

export function checkTabOriginMarker(marker, fixturePid, observedPid) {
  assert(Number.isSafeInteger(fixturePid) && fixturePid > 0 && fixturePid === observedPid, 'stock-integrated live fixture PID');
  assert(marker?.enabled === true && marker.pid === fixturePid, 'stock-integrated fixture Tab-origin marker and PID');
}

async function verifyTabOriginFixture(directory, observedPid) {
  const {pid} = await read(join(directory, 'ready.json'));
  const marker = await read(join(directory, 'tab-origin.json')).catch(error => {
    if (error.code === 'ENOENT') throw new Error('Missing stock-integrated fixture Tab-origin marker');
    throw error;
  });
  checkTabOriginMarker(marker, pid, observedPid);
}

function checkChromiumReceipt(receipt) {
  assert(receipt.completed === true && receipt.foregroundRestored === true && receipt.tabBlurOnly === true,
    'complete archived Chromium Tab-after-blur capture');
}

// Independent runs change PID, timestamps and the generated React Aria ID
// prefix. Pin all keyboard, focus and paint observations for fresh runs too.
const evidenceDigests = {
  light: '344b9a7d53773b278b2b108254d6d882f5c23b4dc07f44eac17a9459fdb7d9cc',
  dark: 'b1c0ea89108bbc6cbf4d12ca2810bc02e39d65c0658dc5b6b4520b8a18570c8e',
};

export function tabEvidenceDigest(rows) {
  let prefix;
  const content = rows.map(({phase, input, foreground, provider, state}) => {
    const events = state.browserFocusEvents.map(({type, target, key, trusted}) => {
      const name = target.replace(/^react-aria\d+-/, id => {
        prefix ??= id;
        assert.equal(id, prefix, 'consistent React Aria session across Chromium events');
        return 'react-aria-';
      });
      return [type, name, key, trusted];
    });
    return [phase, input, foreground, provider.name, provider.role, provider.enabled, provider.focused,
      state.focus, state.documentFocused, state.browserFocusVisible, state.draft, state.value, state.disabled,
      state.changes, state.ring, state.border, events];
  });
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

async function readTabChromium(directory, theme, pinned) {
  const contents = await readFile(join(directory, 'chromium-' + theme, 'rows.json'));
  const rows = JSON.parse(contents);
  if (pinned && createHash('sha256').update(contents).digest('hex') !== browserDigests[theme]) {
    assert.equal(tabEvidenceDigest(rows), evidenceDigests[theme], 'vetted Chromium ' + theme + ' observations');
  }
  return rows;
}

export function checkIntegratedChromium(nativeRows, browserRows) {
  const browserStates = new Map(browserRows.map(row => [row.phase, row.state]));
  const different = [];
  for (const row of nativeRows) {
    const browser = browserStates.get(row.phase);
    assert(browser, row.phase + ' archived Chromium frame');
    const properties = comparedState.filter(key => JSON.stringify(row.state[key]) !== JSON.stringify(browser[key]));
    if (!properties.length) continue;
    assert.match(row.phase, /^host-clear\/(forward|reverse)\/(press|release)$/, 'unexpected Chromium difference');
    assert.deepEqual(properties, row.phase.includes('/forward/') ? ['focus'] : ['focus', 'ring', 'border'],
      row.phase + ' established host-clear differences');
    different.push(row.phase);
  }
  assert.deepEqual(different, ['host-clear/forward/press', 'host-clear/forward/release',
    'host-clear/reverse/press', 'host-clear/reverse/release'], 'four host-clear frames differ from Chromium');
}

export async function compareTabBlur(profile, output) {
  const receipt = await read(join(output, 'receipt.json'));
  assert(receipt.completed === true && receipt.foregroundRestored === true && receipt.tabBlurOnly === true &&
    receipt.windowInput === true, 'complete foreground lease and winit capture required');
  assert.match(receipt.nativeSha256, /^[0-9a-f]{64}$/, 'native executable hash');
  const integrated = profile === 'stock-integrated';
  checkTabOriginReceipt(profile, receipt, false);
  assert.equal(receipt.profile, profile === 'stock' || integrated ? 'stock' : 'extended');
  if (integrated || receipt.reusedChromium) {
    assert.equal(receipt.reusedChromium, true, 'stock-integrated Win32 capture reuses both archived Chromium themes');
    checkChromiumReceipt(await read(join(output, 'chromium-receipt.json')));
  }
  const reports = [];
  for (const theme of themes) {
    const native = join(output, 'native-' + theme);
    const browserRows = await readTabChromium(output, theme, integrated);
    reports.push(checkTabBlurRows(browserRows, 'chromium', theme));
    const nativeRows = await read(join(native, 'rows.json'));
    if (integrated) await verifyTabOriginFixture(native, nativeRows[0]?.provider?.process);
    if (receipt.tabScopeOnly === true) {
      assert(integrated, 'explicit sibling clear requires stock host integration');
      reports.push(checkTabBlurRows(nativeRows, profile, theme, 'win32', true));
      checkTabWinit(await readFile(join(native, 'winit.log'), 'utf8'), true, nativeRows, true);
      const states = new Map(browserRows.map(row => [row.phase, row.state]));
      for (const {phase, state} of nativeRows) {
        for (const key of comparedState) assert.deepEqual(state[key], states.get(phase)[key], phase + ' ' + key);
      }
      continue;
    }
    reports.push(checkTabBlurRows(nativeRows, profile, theme));
    await verifyWinit(native, true, integrated ? nativeRows : undefined);
    if (integrated) checkIntegratedChromium(nativeRows, browserRows);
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

async function main(args) {
  const {values: {browser}, positionals: [profile, ...paths]} = parseArgs({args, allowPositionals: true,
    options: {browser: {type: 'string'}}});
  assert(profiles.includes(profile) && paths.length,
    'Usage: node reference/compare-numberfield-tab-after-blur.mjs <stock|baseline-extended|extended|stock-integrated> <capture directory>... [--browser <Win32 capture>]');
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
      const integrated = profile === 'stock-integrated';
      checkTabOriginReceipt(profile, receipt, true);
      const rows = await read(join(path, 'rows.json'));
      const report = checkTabBlurRows(rows, profile, receipt.theme, receipt.protocol);
      if (integrated) {
        assert(browser, 'Pass --browser with a full archived Win32 Tab-after-blur capture');
        assert.match(receipt.archive.source_revision, /^[0-9a-f]{40}$/, 'native archive source revision');
        assert.equal(receipt.input_endpoint, 'Windows RAIL input through the projected WSLg server');
        assert.match(receipt.socket, receipt.protocol === 'wayland' ? /^\/mnt\/wslg\/runtime-dir\/wayland-\d+$/ :
          /^\/mnt\/wslg\/\.X11-unix\/X\d+$/);
        const protocol = (await readFile(join(path, 'protocol.txt'), 'utf8')).trim();
        assert.equal(protocol, receipt.protocol === 'wayland' ? 'wayland' : 'x11 ' + receipt.xid, 'projected fixture protocol');
        checkChromiumReceipt(await read(join(browser, 'receipt.json')));
        const chromium = await readTabChromium(browser, receipt.theme, true);
        checkTabBlurRows(chromium, 'chromium', receipt.theme);
        await verifyTabOriginFixture(path, receipt.client_pid);
        checkIntegratedChromium(rows, chromium);
      }
      await verifyProjectedInput(path, receipt, integrated ? rows : undefined);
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
