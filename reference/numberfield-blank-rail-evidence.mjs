// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {checkBlankFrameOrder, checkBlankRawSamples, checkChromiumFrames, checkRailWaylandEdges,
  inBlankSurface} from './numberfield-blank-xtest-evidence.mjs';

const read = (directory, name) => readFile(join(directory, name), 'utf8');
const tab = ['tab:true', 'tab:false'];
const routeActions = [...tab, 'move', 'numeric-press', 'button:false', 'escape', ...tab];
const setupActions = ['begin-numeric', 'focus', 'describe', 'numeric-front'];
const isPoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isSafeInteger);
const near = (point, expected) => isPoint(point) && isPoint(expected) &&
  point.every((coordinate, axis) => Math.abs(coordinate - expected[axis]) <= 2);
const pointId = ({x, y}) => `${x},${y}`;

export function checkRailActions(actions, hwnd) {
  assert(Number.isSafeInteger(hwnd) && hwnd > 0, 'projected numeric window handle');
  const operations = actions.map(({operation}) => operation).filter(operation => operation !== 'list');
  assert.deepEqual(operations.slice(0, setupActions.length), setupActions, 'RAIL setup order');
  assert.deepEqual(operations.filter(operation => setupActions.includes(operation)), setupActions, 'RAIL setup occurs once');
  const inspections = new Map();
  const moves = [];
  const pattern = [];
  let bounds;
  let lastMove;
  for (const {operation, request, reply} of actions) {
    assert(typeof reply === 'string' && !reply.startsWith('error '), 'successful RAIL ' + operation);
    if (operation === 'list') continue;
    if (operation === 'begin-numeric' || operation === 'numeric-front') {
      assert.equal(reply, 'ok', 'RAIL ' + operation + ' reply');
      assert.deepEqual(request, operation === 'begin-numeric' ? {} : {hwnd}, 'RAIL ' + operation + ' target');
    } else if (operation === 'focus') {
      assert.deepEqual(request, {hwnd}, 'RAIL focus target');
      assert.equal(reply, String(hwnd), 'RAIL focus reply');
    } else if (operation === 'describe') {
      const state = JSON.parse(reply);
      assert(request.hwnd === hwnd && state.hwnd === hwnd, 'RAIL bounds target');
      bounds = state.bounds;
      assert(Array.isArray(bounds) && bounds.length === 4 && bounds.every(Number.isSafeInteger) &&
        bounds[0] < bounds[2] && bounds[1] < bounds[3], 'RAIL fixture outer bounds');
    } else if (operation === 'inspect' || operation === 'move') {
      const state = JSON.parse(reply);
      assert(request.hwnd === hwnd && state.hwnd === hwnd && state.foreground === hwnd, 'RAIL ' + operation + ' target');
      assert(request.width === 760 && request.height === 580 && isPoint([request.x, request.y]) &&
        inBlankSurface(request.x, request.y), 'RAIL requested point in the blank host');
      if (operation === 'inspect') {
        if (state.hit === hwnd) {
          assert(state.hitClass === 'RAIL_WINDOW' && isPoint(state.screen) &&
            isPoint(state.client) && state.client.every(size => size > 0), 'RAIL inspected fixture hit');
          inspections.set(pointId(request), state);
        } else {
          inspections.delete(pointId(request));
        }
      } else {
        const inspected = inspections.get(pointId(request));
        assert(inspected && isPoint(state.requested) && near(state.after, state.requested), 'RAIL move reached the inspected point');
        assert.deepEqual(state.requested, inspected.screen, 'RAIL move screen coordinates versus inspected hit');
        assert.deepEqual(state.client, inspected.client, 'RAIL move client size versus inspected hit');
        assert(state.after[0] >= bounds[0] && state.after[0] < bounds[2] &&
          state.after[1] >= bounds[1] && state.after[1] < bounds[3], 'RAIL moved point within the fixture bounds');
        lastMove = state.after;
        moves.push([request.x, request.y]);
        pattern.push('move');
      }
    } else if (operation === 'numeric-press' || operation === 'button') {
      const down = operation === 'numeric-press';
      if (down) {
        assert.equal(request.hwnd, hwnd, 'RAIL guarded press target');
        assert(lastMove, 'RAIL guarded press requires a move');
        assert.deepEqual([request.x, request.y], lastMove, 'RAIL guarded press uses the last physical move point');
      } else {
        assert.deepEqual(request, {source: hwnd, down: false}, 'RAIL guarded press release target');
      }
      const hit = JSON.parse(reply);
      assert(hit.down === down && hit.foreground === hwnd && hit.hit === hwnd && near(hit.point, lastMove),
        'RAIL button edge at the guarded fixture point');
      pattern.push(down ? 'numeric-press' : 'button:false');
    } else {
      assert(operation === 'tab' || operation === 'escape', 'unexpected RAIL operation ' + operation);
      assert(reply === 'ok' && request.source === hwnd, 'RAIL ' + operation + ' target');
      if (operation === 'escape') assert.equal(request.peer, hwnd, 'RAIL Escape peer');
      else assert.equal(typeof request.down, 'boolean', 'RAIL Tab edge');
      pattern.push(operation === 'tab' ? `tab:${request.down}` : operation);
    }
  }
  assert.deepEqual(pattern, ['move', ...routeActions, ...routeActions], 'RAIL guarded move, button and key order');
  assert.notDeepEqual(moves[0], moves[1], 'retained hover changes the cursor point');
  assert.notDeepEqual(moves[1], moves[2], 'direct hover changes the cursor point');
  return new Map([['retained', moves[1]], ['direct', moves[2]]]);
}

export async function checkRailCapture(directory, receipt, rows, chromium, differences) {
  assert.equal(receipt.blank_pointer_edges, true, 'RAIL blank-pointer input receipt');
  assert.equal(receipt.input_endpoint, 'Windows RAIL input through the projected WSLg server');
  assert.match(receipt.projected_title, /^(?:\[WARN:COPY MODE\] )?Chrovelleaf numeric behavior fixture/);
  assert(Number.isSafeInteger(receipt.client_pid) && receipt.client_pid > 0, 'projected client PID');
  const [actionLog, winitLog, protocol] = await Promise.all([
    read(directory, 'rail-actions.jsonl'), read(directory, 'winit.log'), read(directory, 'protocol.txt'),
    checkBlankRawSamples(directory, rows),
  ]);
  const targets = checkRailActions(actionLog.trim().split(/\r?\n/).map(line => JSON.parse(line)), receipt.projected_hwnd);
  checkBlankFrameOrder(winitLog, 0, rows, targets);
  if (receipt.protocol === 'wayland') {
    assert.match(receipt.socket, /^\/mnt\/wslg\/runtime-dir\/wayland-\d+$/);
    assert.equal(protocol.trim(), 'wayland', 'native Wayland client handle');
    assert.equal(receipt.wayland_pointer_tab_and_escape, true, 'RAIL Wayland input receipt');
    checkRailWaylandEdges(await read(directory, 'native-wire.log'));
  } else {
    assert(receipt.protocol === 'x11' && receipt.xwayland === true && /^0x[0-9a-f]+$/i.test(receipt.xid),
      'XWayland window identity');
    assert.match(receipt.socket, /^\/mnt\/wslg\/\.X11-unix\/X\d+$/);
    assert.equal(protocol.trim(), 'x11 ' + receipt.xid, 'native XWayland client handle');
    const owner = await read(directory, 'xwayland-window.txt');
    assert.equal(Number(owner.split('=').at(-1)), receipt.client_pid, 'XWayland window owner');
  }
  checkChromiumFrames(rows, chromium, differences);
}
