// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkEntryTiming, checkTrace} from './compare-menu-escape-focus.mjs';

const phases = ['startup press', 'startup escape', 'startup hidden',
  'mapped press', 'mapped escape', 'mapped hidden', 'complete'];

// The diagnostic markers and libwayland client messages share stderr. Only
// compare order here. The measured intervals use the consumer's Instant clock.
export function firstFrameOrder(log, evidence) {
  const lines = log.split(/\r?\n/);
  const markers = lines.filter(line => line.startsWith('menu-startup '));
  assert.deepEqual(markers, phases.map(phase => 'menu-startup ' + phase), 'input marker order');
  const [press, escape, hidden, mapped] = markers.map(line => lines.indexOf(line));
  const match = /^configured xdg_toplevel (wl_surface[#@]\d+) committed wl_shm buffer (wl_buffer[#@]\d+); compositor frame callback (wl_callback[#@]\d+) done$/.exec(evidence);
  assert.ok(match, 'top-level callback evidence');
  const [, surface, buffer, callback] = match;
  function find(fragment, start = 0) {
    const index = lines.findIndex((line, i) => i >= start && line.includes(fragment));
    assert.ok(index >= 0, 'missing ' + fragment);
    return index;
  }
  const created = find('.create_surface(new id ' + surface + ')');
  const role = lines.findIndex(line => line.includes('.get_xdg_surface(') && line.endsWith(', ' + surface + ')'));
  assert.ok(role > created, 'top-level surface role');
  const xdg = lines[role].match(/new id (xdg_surface[#@]\d+),/)[1];
  const toplevel = find(xdg + '.get_toplevel(', role);
  const ack = find(xdg + '.ack_configure(', toplevel);
  const attach = find(surface + '.attach(wl_buffer', created);
  assert.ok(attach > ack && lines[attach].includes('.attach(' + buffer + ','), 'first configured attachment');
  assert.ok(find('.create_buffer(new id ' + buffer + ',', created) < attach, 'shared memory before attach');
  const commit = find(surface + '.commit(', attach);
  const frame = find(surface + '.frame(new id ' + callback + ')', ack);
  assert.ok(lines.slice(attach + 1, commit).every(line => !line.includes(surface + '.attach(')),
    'first attachment replaced before commit');
  assert.equal(find(surface + '.commit(', frame), commit, 'frame belongs to first buffer commit');
  const done = find(callback + '.done(', commit);
  const reused = lines.findIndex((line, i) => i > commit && line.includes('new id ' + callback + ')'));
  assert.ok(reused === -1 || done < reused, 'callback ID reused before completion');
  assert.ok(press < done && mapped > done, 'presses must straddle the first callback');
  const phase = index => index < created ? 'before-surface'
    : index < commit ? 'before-buffer' : index < done ? 'before-callback' : 'after-callback';
  return {press: phase(press), escape: phase(escape), hidden: phase(hidden)};
}

export function comparePress(trace, startup) {
  const label = startup ? 'startup' : 'mapped';
  checkTrace(trace, 'press', startup ? 'first-focused' : 'entering', false, label);
  if (!startup) checkEntryTiming(trace, label);
  const key = trace.keys[0];
  assert.ok(Number.isFinite(key.ms) && key.ms >= trace.states.ready.ms
    && key.ms <= trace.states.first.ms, label + ' keydown order');
  const exit = trace.frames.filter(f => f.ms >= key.ms);
  const hidden = exit.at(-1);
  assert.ok(hidden && hidden.painted === false && hidden.focus === 'trigger'
    && hidden.opacity === 0 && hidden.ms <= trace.states.settled.ms,
    label + ' hidden with focus restored');
  assert.ok(exit.slice(0, -1).every(f => f.painted && f.focus === 'menu'), label + ' continuous focus');
  const times = [key.ms, ...exit.map(f => f.ms)];
  const gap = Math.max(...times.slice(1).map((ms, index) => ms - times[index]));
  return {opacity: key.opacity, hiddenMs: hidden.ms - key.ms, maxSampleGapMs: gap};
}

function verify(directory, digest) {
  const read = name => readFileSync(join(directory, name), 'utf8');
  const report = JSON.parse(read('observed.json'));
  const receipt = JSON.parse(read('trace/wayland.receipt.json'));
  assert.equal(report.platform, 'linux');
  assert.equal(report.backend, 'winit/software');
  assert.equal(typeof report.frameless, 'boolean');
  assert.equal(receipt.protocol, 'wayland');
  assert.equal(receipt.executable.sha256, digest);
  assert.equal(receipt.completion.mode, 'require-exit');
  assert.equal(receipt.completion.verified_exit_code, 0);
  assert.equal(receipt.logs.client, 'wayland.log');
  assert.equal(receipt.logs.connection, 'wayland.connect.' + receipt.client_pid);
  const log = read('trace/wayland.log');
  const {window, frame, connection, renderer} = receipt.evidence;
  assert.ok(read('trace/' + receipt.logs.connection).includes(connection));
  assert.ok(connection.includes('"' + receipt.display.connected_socket + '"') && connection.endsWith('= 0'));
  if (receipt.server === 'WSLg') {
    assert.ok(receipt.display.projected_socket.startsWith('/mnt/wslg/'));
  } else {
    assert.match(receipt.server, /^Weston [\d.]+ headless\/Pixman$/);
    assert.match(read('trace/server.log'), /headless-backend\.so/);
  }
  assert.match(renderer, /Backend: software$/);
  assert.match(frame, /^average frames per second: [1-9]\d*\b/);
  assert.ok(log.includes(renderer) && log.includes(frame));
  return {directory, server: receipt.server, frameless: report.frameless,
    order: firstFrameOrder(log, window),
    startup: comparePress(report.startupPress, true), mapped: comparePress(report.mappedPress, false)};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [binary, ...directories] = process.argv.slice(2);
  assert.ok(directories.length, 'Usage: node tools/compare-menu-startup.mjs BINARY RUN [RUN...]');
  const digest = createHash('sha256').update(readFileSync(binary)).digest('hex');
  for (const directory of directories) console.log(JSON.stringify(verify(directory, digest)));
}
