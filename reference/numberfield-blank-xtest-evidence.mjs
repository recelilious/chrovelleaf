// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

const read = (directory, name) => readFile(join(directory, name), 'utf8');
const jsonLines = async (directory, name) =>
  (await read(directory, name)).trim().split(/\r?\n/).map(line => JSON.parse(line));
const mouse = ['Left:Pressed', 'Left:Released'];
const tab = ['Tab:Pressed', 'Tab:Released'];
const escape = ['Escape:Pressed', 'Escape:Released'];
const caseEdges = [...tab, ...mouse, ...escape, ...tab];
const expectedEdges = [...caseEdges, ...caseEdges];
const frameEdges = {entry: tab, press: [mouse[0]], release: [mouse[1]], escape, reentry: tab};
const stateKeys = ['focus', 'ring', 'border', 'draft', 'value', 'disabled', 'changes'];

function winitEdges(lines) {
  return lines.flatMap(line => {
    const mouse = line.match(/^MouseInput .*state: (Pressed|Released), button: Left/);
    if (mouse) return [`Left:${mouse[1]}`];
    const key = line.match(/^KeyboardInput .*logical_key: Named\((Tab|Escape)\).*state: (Pressed|Released), repeat: false.*is_synthetic: false/);
    return key ? [`${key[1]}:${key[2]}`] : [];
  });
}

async function checkFrameOrder(directory, receipt, rows) {
  const lines = (await read(directory, 'winit.log')).trimEnd().split(/\r?\n/);
  let start = receipt.winit_start;
  assert(Number.isInteger(start) && start >= 0 && start < lines.length, 'winit starting line');
  assert.deepEqual(winitEdges(lines.slice(start)), expectedEdges, 'native button and key order');
  for (const row of rows) {
    const phase = row.phase.split('/')[1];
    const end = row.winit_lines;
    assert(Number.isInteger(end) && end >= start && end <= lines.length, row.phase + ' sampled trace offset');
    const slice = lines.slice(start, end);
    assert.deepEqual(winitEdges(slice), frameEdges[phase] ?? [], row.phase + ' input before the sampled frame');
    if (phase === 'hover') {
      assert(slice.some(line => {
        const position = line.match(/^CursorMoved .*position: PhysicalPosition \{ x: ([\d.]+), y: ([\d.]+) \}/);
        if (!position) return false;
        const x = Number(position[1]), y = Number(position[2]);
        return x > 300 && x < 680 && y > 211 && y < 355 && !(x > 510 && x < 540 && y > 230 && y < 260);
      }), row.phase + ' motion within the blank host');
    }
    start = end;
  }
}

async function checkRawSamples(directory, rows) {
  const ids = (await readdir(directory)).flatMap(file => {
    const match = file.match(/^(\d+)\.req$/);
    return match ? [Number(match[1])] : [];
  }).sort((a, b) => a - b);
  const steps = retained => ['reset', 'sample', ...(retained ? ['setup-stepper', 'setup-editor'] : []),
    'disable', 'enable', ...Array(6).fill('sample'), 'host-before', 'sample', 'sample'];
  const commands = await Promise.all(ids.map(async id => (await read(directory, id + '.req')).trim()));
  assert.deepEqual(ids, ids.map((_, index) => index), 'complete fixture request numbering');
  assert.deepEqual(commands, [...steps(true), ...steps(false), 'quit'], 'raw fixture request order');
  const samples = await Promise.all(ids.filter(id => commands[id] === 'sample')
    .map(async id => JSON.parse(await read(directory, id + '.json'))));
  assert.deepEqual(rows.map(row => row.state), samples, 'recorded frames versus the raw fixture samples');
}

async function checkXwayland(directory, receipt) {
  assert.equal(receipt.protocol, 'x11');
  assert.match(receipt.socket, /^\/mnt\/wslg\/\.X11-unix\/X\d+$/);
  assert.match(await read(directory, '../xwayland-server.txt'), /^\s+XWAYLAND\s+\(opcode:/m);
  assert.match(receipt.xid, /^0x[0-9a-f]+$/i);
  const xid = Number(receipt.xid);
  const owner = await read(directory, 'xwayland-window.txt');
  assert.equal(Number(owner.split('=').at(-1)), receipt.client_pid, 'XWayland window owner');
  const actions = await jsonLines(directory, 'x11-input.jsonl');
  const buttons = actions.filter(action => action.operation === 'button');
  assert.deepEqual(buttons.map(action => action.request.down), [true, false, true, false], 'XTEST button commands');
  assert(buttons.every(action => action.request.source === xid && action.foreground === xid && action.hit === xid),
    'XTEST button target and focus');
  const rail = await jsonLines(directory, 'rail-actions.jsonl');
  const keys = rail.filter(action => action.operation === 'tab' || action.operation === 'escape');
  assert(Number.isInteger(receipt.projected_hwnd) && receipt.projected_hwnd > 0, 'projected key target');
  assert(keys.every(action => action.request.source === receipt.projected_hwnd && action.reply === 'ok'),
    'RAIL key delivery to the projected target');
  const keyPattern = ['tab:true', 'tab:false', 'escape', 'tab:true', 'tab:false'];
  assert.deepEqual(keys.map(action => action.operation === 'escape' ? 'escape' : 'tab:' + action.request.down),
    [...keyPattern, ...keyPattern], 'RAIL keyboard commands');
}

async function checkWeston(directory, receipt) {
  assert.equal(receipt.protocol, 'wayland');
  assert.match(receipt.socket, /^\/tmp\/chrovelleaf-numbers-[\w-]+\/wayland-typed$/);
  const compositor = await read(directory, '../weston.log');
  assert.match(compositor, /Loading module '[^']+\/x11-backend\.so'/);
  assert.match(compositor, /Using Pixman renderer/);
  const actions = await jsonLines(directory, 'nested-actions.jsonl');
  const pattern = [['keydown', 'Tab'], ['keyup', 'Tab'], ['mousedown', 1], ['mouseup', 1],
    ['key', 'Escape'], ['keydown', 'Tab'], ['keyup', 'Tab']];
  assert.deepEqual(actions.map(action => action.input).filter(input => input[0] !== 'mousemove'),
    [['click', 1], ...pattern, ...pattern], 'private Weston XTEST commands');

  const wire = await read(directory, 'native-wire.log');
  const unique = new Set();
  const keys = {272: 'Left', 15: 'Tab', 1: 'Escape'};
  const edges = [...wire.matchAll(/wl_(?:pointer|keyboard)[@#]\d+\.(?:button|key)\((\d+),\s*(\d+),\s*(272|15|1),\s*(0|1)\)/g)]
    .flatMap(([, serial, time, key, state]) => {
      // Each seat binding can report the same edge with the same serial.
      const id = [serial, time, key, state].join('/');
      if (unique.has(id)) return [];
      unique.add(id);
      return [keys[key] + (state === '1' ? ':Pressed' : ':Released')];
    });
  assert.deepEqual(edges, [...mouse, ...expectedEdges], 'nested Wayland pointer and key wire order');
  const frame = receipt.wayland_frame?.match(/^configured xdg_toplevel (wl_surface[@#]\d+) committed wl_shm buffer (wl_buffer[@#]\d+); compositor frame callback (wl_callback[@#]\d+) done$/);
  assert(frame, 'configured private Wayland software frame');
  const [, surface, buffer, callback] = frame;
  const xdg = [...wire.matchAll(/\.get_xdg_surface\(new id (xdg_surface[@#]\d+), (wl_surface[@#]\d+)\)/g)]
    .find(match => match[2] === surface)?.[1];
  assert(xdg && wire.includes(xdg + '.get_toplevel(') && wire.includes(xdg + '.ack_configure('), 'private toplevel configuration');
  assert(wire.includes('.create_buffer(new id ' + buffer + ',') && wire.includes(surface + '.attach(' + buffer + ',') &&
    wire.includes(surface + '.commit(') && wire.includes(surface + '.frame(new id ' + callback + ')') &&
    wire.includes(callback + '.done('), 'private software buffer and frame callback on the wire');
}

export async function checkXtestCapture(directory, receipt, rows, chromium, expectedDifferences) {
  assert(['xwayland-xtest', 'nested-weston'].includes(receipt.transport), 'known XTEST transport');
  await Promise.all([checkRawSamples(directory, rows), checkFrameOrder(directory, receipt, rows)]);
  if (receipt.transport === 'xwayland-xtest') await checkXwayland(directory, receipt);
  else await checkWeston(directory, receipt);
  const byPhase = new Map(chromium.map(row => [row.phase, row.state]));
  const differences = rows.filter(row => {
    const browser = byPhase.get(row.phase);
    return stateKeys.some(key => !isDeepStrictEqual(row.state[key], browser[key]));
  }).map(row => row.phase);
  assert.deepEqual(differences, expectedDifferences, 'native frames versus the archived Chromium frames');
}
