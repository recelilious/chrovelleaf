// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const read = async path => JSON.parse(await readFile(path, 'utf8'));

export function checkStockOutlineReceipt(receipt, projected) {
  assert.equal(receipt.profile, 'stock', 'retained outline capture uses the stock fixture');
  const enabled = projected ? receipt.retained_outline : receipt.retainedOutline;
  const windowInput = projected ? receipt.window_input : receipt.windowInput;
  assert(enabled === true && windowInput === true, 'stock-integrated receipt records retained outline and window input opt-in');
  if (projected) assert(!receipt.transport, 'stock-integrated projected capture requires direct RAIL input');
}

export function checkStockOutlineMarker(marker, fixturePid, observedPid) {
  assert(Number.isSafeInteger(fixturePid) && fixturePid > 0 && fixturePid === observedPid, 'stock-integrated live fixture PID');
  assert(marker?.enabled === true && marker.pid === fixturePid, 'stock-integrated fixture retained outline marker and PID');
}

export async function checkStockOutlineFixture(directory, observedPid) {
  const ready = await read(join(directory, 'ready.json'));
  const marker = await read(join(directory, 'retained-outline.json')).catch(error => {
    if (error.code === 'ENOENT') throw new Error('Missing stock-integrated fixture retained outline marker');
    throw error;
  });
  checkStockOutlineMarker(marker, ready.pid, observedPid);
}

const keyEdges = key => [`${key}:Pressed`, `${key}:Released`];
const mouse = keyEdges('Left');
const tab = keyEdges('Tab');
const left = keyEdges('ArrowLeft');
const route = [...tab, ...mouse, 'Control:Pressed', ...left, 'Control:Released', ...left,
  ...mouse, ...keyEdges('Escape'), ...tab, ...mouse];

export function checkStockWin32Input(log, modifierRelease = false) {
  const edges = log.split(/\r?\n/).flatMap(line => {
    const click = line.match(/^MouseInput .*state: (Pressed|Released), button: Left/);
    if (click) return [`Left:${click[1]}`];
    const key = line.match(/^KeyboardInput .*logical_key: Named\((Tab|Control|ArrowLeft|Escape)\).*state: (Pressed|Released), repeat: false.*is_synthetic: false/);
    if (key) return [`${key[1]}:${key[2]}`];
    return /^MouseInput |^KeyboardInput .*is_synthetic: false/.test(line) ? ['unexpected input'] : [];
  });
  // The driver may click the owned fixture to bring it forward before the first scenario.
  const start = edges[0] === mouse[0] && edges[1] === mouse[1] ? 2 : 0;
  const chord = [...tab, ...mouse, 'Control:Pressed', 'ArrowLeft:Pressed'];
  const expected = modifierRelease
    ? [...chord, 'ArrowLeft:Released', 'Control:Released', ...chord, 'Control:Released', 'ArrowLeft:Released']
    : [...route, ...route];
  assert.deepEqual(edges.slice(start), expected, 'stock-integrated Win32 native mouse and keyboard order');
}
