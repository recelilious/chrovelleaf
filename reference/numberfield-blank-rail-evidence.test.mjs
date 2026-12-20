// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkRailActions} from './numberfield-blank-rail-evidence.mjs';
import {checkBlankFrameOrder, checkChromiumFrames} from './numberfield-blank-xtest-evidence.mjs';
import {checkStockOutlineMarker, checkStockOutlineReceipt, checkStockWin32Input} from './numberfield-stock-outline-evidence.mjs';

const hwnd = 50;

function railActions() {
  const actions = [];
  const add = (operation, request, reply = 'ok') => {
    actions.push({operation, request, reply: typeof reply === 'string' ? reply : JSON.stringify(reply)});
  };
  const coordinates = (x, y) => ({hwnd, x, y, width: 760, height: 580});
  const inspect = (x, y) => add('inspect', coordinates(x, y), {
    hwnd, foreground: hwnd, hit: hwnd, hitClass: 'RAIL_WINDOW', screen: [x + 100, y + 200], client: [760, 580],
  });
  const move = (x, y) => add('move', coordinates(x, y), {
    hwnd, foreground: hwnd, requested: [x + 100, y + 200], after: [x + 100, y + 200], client: [760, 580],
  });
  const tab = () => {
    add('tab', {source: hwnd, down: true});
    add('tab', {source: hwnd, down: false});
  };
  add('begin-numeric', {});
  add('focus', {hwnd}, String(hwnd));
  add('describe', {hwnd}, {hwnd, bounds: [100, 200, 860, 780]});
  add('numeric-front', {hwnd});
  inspect(580, 225);
  inspect(620, 260);
  move(580, 225);
  for (const [x, y] of [[620, 260], [580, 225]]) {
    tab();
    move(x, y);
    const point = [x + 100, y + 200];
    const endpoint = {foreground: hwnd, hit: hwnd, point};
    add('numeric-press', {hwnd, x: point[0], y: point[1]}, {down: true, ...endpoint});
    add('button', {source: hwnd, down: false}, {down: false, ...endpoint});
    add('escape', {source: hwnd, peer: hwnd});
    tab();
  }
  return actions;
}

function nativeFrames(actions) {
  const targets = checkRailActions(actions, hwnd);
  const phases = ['entry', 'blur', 'hover', 'press', 'hold', 'release', 'escape', 'before', 'reentry'];
  const lines = [];
  const rows = [];
  const key = (name, state) => `KeyboardInput { physical_key: Code(${name}), logical_key: Named(${name}), state: ${state}, repeat: false, is_synthetic: false }`;
  for (const [route, [x, y]] of targets) {
    const input = {
      entry: [key('Tab', 'Pressed'), key('Tab', 'Released')],
      hover: [`CursorMoved { position: PhysicalPosition { x: ${x}, y: ${y} } }`],
      press: ['MouseInput { state: Pressed, button: Left }'],
      release: ['MouseInput { state: Released, button: Left }'],
      escape: [key('Escape', 'Pressed'), key('Escape', 'Released')],
    };
    input.reentry = input.entry;
    for (const phase of phases) {
      lines.push(...(input[phase] ?? []));
      rows.push({phase: `${route}/${phase}`, winit_lines: lines.length, state: {ring: 0}});
    }
  }
  return {lines, rows, targets};
}

test('RAIL requires movement, owned hits and exact guarded button and key commands', () => {
  assert.deepEqual([...checkRailActions(railActions(), hwnd)], [['retained', [620, 260]], ['direct', [580, 225]]]);

  const wrongX = railActions();
  wrongX.find(action => action.operation === 'numeric-press').request.x++;
  assert.throws(() => checkRailActions(wrongX, hwnd), /last physical move point/);

  const wrongHit = railActions();
  const press = wrongHit.find(action => action.operation === 'numeric-press');
  press.reply = JSON.stringify({...JSON.parse(press.reply), hit: hwnd + 1});
  assert.throws(() => checkRailActions(wrongHit, hwnd), /button edge at the guarded fixture point/);

  const wrongTarget = railActions();
  wrongTarget.find(action => action.operation === 'tab').request.source++;
  assert.throws(() => checkRailActions(wrongTarget, hwnd), /RAIL tab target/);

  const missingRelease = railActions();
  missingRelease.splice(missingRelease.findIndex(action => action.operation === 'button'), 1);
  assert.throws(() => checkRailActions(missingRelease, hwnd), /guarded move, button and key order/);

  const reordered = railActions();
  const firstPress = reordered.findIndex(action => action.operation === 'numeric-press');
  [reordered[firstPress], reordered[firstPress + 1]] = [reordered[firstPress + 1], reordered[firstPress]];
  assert.throws(() => checkRailActions(reordered, hwnd), /guarded move, button and key order/);
});

test('RAIL requires native motion and a distinct held frame before the release', () => {
  const {lines, rows, targets} = nativeFrames(railActions());
  checkBlankFrameOrder(lines.join('\n'), 0, rows, targets);

  const wrongMotion = lines.map(line => line.replace('x: 620, y: 260', 'x: 520, y: 240'));
  assert.throws(() => checkBlankFrameOrder(wrongMotion.join('\n'), 0, rows, targets), /motion within the blank host/);

  const badKey = lines.map(line => line.replace('physical_key: Code(Escape)', 'physical_key: Code(Tab)'));
  assert.throws(() => checkBlankFrameOrder(badKey.join('\n'), 0, rows, targets), /native button and key order/);

  const earlyRelease = structuredClone(rows);
  earlyRelease.find(row => row.phase === 'retained/hold').winit_lines =
    rows.find(row => row.phase === 'retained/release').winit_lines;
  assert.throws(() => checkBlankFrameOrder(lines.join('\n'), 0, earlyRelease, targets), /retained\/hold input before the sampled frame/);

  const chromium = structuredClone(rows);
  chromium.find(row => row.phase === 'retained/press').state.ring = 2;
  assert.throws(() => checkChromiumFrames(rows, chromium, []), /archived Chromium frames/);
});

test('stock-integrated replay requires an explicit opt-in receipt and a marker from the observed native PID', () => {
  const windows = {profile: 'stock', windowInput: true, retainedOutline: true};
  const projected = {profile: 'stock', window_input: true, retained_outline: true};
  checkStockOutlineReceipt(windows, false);
  checkStockOutlineReceipt(projected, true);
  checkStockOutlineMarker({enabled: true, pid: hwnd}, hwnd, hwnd);

  assert.throws(() => checkStockOutlineReceipt({...windows, retainedOutline: undefined}, false), /receipt records/);
  assert.throws(() => checkStockOutlineReceipt({...projected, profile: 'extended'}, true), /stock fixture/);
  assert.throws(() => checkStockOutlineReceipt({...projected, transport: 'xwayland-xtest'}, true), /direct RAIL/);
  assert.throws(() => checkStockOutlineMarker(undefined, hwnd, hwnd), /fixture retained outline marker/);
  assert.throws(() => checkStockOutlineMarker({enabled: 'true', pid: hwnd}, hwnd, hwnd), /fixture retained outline marker/);
  assert.throws(() => checkStockOutlineMarker({enabled: true, pid: hwnd + 1}, hwnd, hwnd), /fixture retained outline marker/);
  assert.throws(() => checkStockOutlineMarker({enabled: true, pid: hwnd}, hwnd, hwnd + 1), /live fixture PID/);
});

test('stock-integrated Win32 replay requires the modified and unmodified native key edges', () => {
  const key = (name, state) => `KeyboardInput { logical_key: Named(${name}), state: ${state}, repeat: false, is_synthetic: false }`;
  const stroke = name => [key(name, 'Pressed'), key(name, 'Released')];
  const click = ['MouseInput { state: Pressed, button: Left }', 'MouseInput { state: Released, button: Left }'];
  const sequence = [...stroke('Tab'), ...click, key('Control', 'Pressed'), ...stroke('ArrowLeft'),
    key('Control', 'Released'), ...stroke('ArrowLeft'), ...click, ...stroke('Escape'), ...stroke('Tab'), ...click];
  checkStockWin32Input([...sequence, ...sequence].join('\n'));
  checkStockWin32Input([...click, ...sequence, ...sequence].join('\n'));
  const held = [...stroke('Tab'), ...click, key('Control', 'Pressed'), key('ArrowLeft', 'Pressed')];
  const arrowFirst = [...held, key('ArrowLeft', 'Released'), key('Control', 'Released')];
  const controlFirst = [...held, key('Control', 'Released'), key('ArrowLeft', 'Released')];
  checkStockWin32Input([...arrowFirst, ...controlFirst].join('\n'), true);
  for (const other of [arrowFirst, controlFirst.slice(0, -1)]) {
    assert.throws(() => checkStockWin32Input([...arrowFirst, ...other].join('\n'), true),
      /native mouse and keyboard order/);
  }
  const wrong = [...sequence, ...sequence];
  const index = wrong.indexOf(key('Control', 'Released'));
  wrong[index] = wrong[index].replace('is_synthetic: false', 'is_synthetic: true');
  assert.throws(() => checkStockWin32Input(wrong.join('\n')), /native mouse and keyboard order/);
});
