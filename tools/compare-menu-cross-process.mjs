// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {auditedArchivePath} from './distribution/package-identity.mjs';

const plan = JSON.parse(readFileSync(new URL('../examples/menus-consumer/src/menu-cross-process-cases.json', import.meta.url)));
const open = ['open', true];
const close = ['open', false];
const action = key => ['action', key];
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const releases = events => events.filter(event => event.type === 'native-up');

function fixtureFiles(root) {
  return readdirSync(root, {recursive:true, withFileTypes:true}).filter(file => file.isFile()).map(file => {
    const path = join(file.parentPath, file.name);
    return [relative(root, path), digest(path)];
  }).sort(([a], [b]) => a.localeCompare(b));
}

function falseCapture(desktop) {
  assert.equal(desktop.menu.capture, 'none', 'menu queue no longer owns capture');
  assert.equal(desktop.peer.capture, 'none', 'peer queue did not acquire capture');
}

function expected(item, installed) {
  const key = item.origin === 'trigger' ? 'alpha' : 'grand-last';
  const foreground = item.interruption === 'foreground-peer' ? 'peer' : 'menu';
  const interrupted = item.interruption !== 'none';
  const committed = item.destination === 'menu' && (!interrupted || !installed);
  const gesture = committed ? [open, action(key), close] : [open];
  const recovery = committed ? [open, action('alpha'), close] : [action(key), close];
  const levels = committed ? [false, false, false] : [true, item.origin === 'row', item.origin === 'row'];
  const focus = foreground === 'peer' ? committed ? 'window' : 'Inner menu'
    : committed ? 'trigger' : item.origin === 'row' ? 'Grand last' : 'menu';
  return {foreground, interrupted, committed, gesture, recovery, levels, focus};
}

export function verifyNative(trace, item, installed) {
  const {foreground, interrupted, committed, gesture, recovery, levels, focus} = expected(item, installed);
  assert.equal(trace.startDesktop.geometric, 'menu');
  assert.equal(trace.startDesktop.leftDown, false);
  assert.equal(trace.startDesktop.foreground, 'menu');
  assert.equal(trace.crossed.geometric, 'peer');
  assert.equal(trace.crossed.leftDown, true);
  assert.equal(trace.crossed.menu.capture, 'menu');
  assert.equal(trace.crossed.peer.capture, 'none');
  assert.equal(trace.interrupted.foreground, foreground);
  assert.equal(trace.before.geometric, item.destination);
  assert.equal(trace.before.foreground, foreground);
  assert.equal(trace.before.menu.capture, interrupted ? 'none' : 'menu');
  assert.equal(trace.before.peer.capture, 'none');
  assert.equal(trace.before.leftDown, true);
  assert.equal(trace.released.leftDown, false);
  assert.equal(trace.released.foreground, foreground);
  falseCapture(trace.released);
  assert.equal(trace.menuInput.filter(event => event.type === 'native-down').length, 1);
  assert.equal(trace.peerInput.filter(event => event.type === 'native-down').length, 0);

  const recipient = interrupted && item.destination === 'peer' ? 'none' : 'menu';
  assert.equal(trace.up.recipient, recipient);
  assert.equal(releases(trace.peerInput).length, 0);
  assert.equal(releases(trace.menuInput).length, Number(recipient === 'menu'));
  if (recipient === 'menu') {
    assert.equal(trace.up.native.window, 'menu');
    assert.equal(trace.up.native.client, true);
    assert.equal(trace.up.event.window, 'menu');
    assert.equal(trace.up.event.type, 'after-up');
    const [x, y] = trace.up.native.point;
    const inside = x >= 0 && x < 640 && y >= 0 && y < 420;
    assert.equal(inside, item.destination === 'menu', 'captured message position agrees with geometric destination');
    const nativeDown = trace.menuInput.findIndex(event => event.type === 'native-down');
    const nativeUp = trace.menuInput.findIndex(event => event.type === 'native-up');
    const appUp = trace.menuInput.findIndex(event => event.type === 'after-up');
    assert(nativeDown < nativeUp && nativeUp < appUp);
  } else {
    assert.equal(trace.up.native, null);
    assert.equal(trace.up.event, null);
    assert(![...trace.menuInput, ...trace.peerInput].some(event => event.type === 'up'));
  }
  const lost = trace.menuInput.filter(event => event.type === 'capture-changed');
  assert.equal(lost.length, 1);
  assert.equal(lost[0].target, 'none');
  assert.equal(lost[0].interrupted, interrupted);
  assert.equal(lost[0].normalRelease, !interrupted);
  if (foreground === 'peer') {
    assert(trace.menuInput.some(event => event.type === 'focus' && !event.focused));
    assert(trace.peerInput.some(event => event.type === 'focus' && event.focused));
    assert.equal(trace.before.menu.focus, 'none');
    assert.equal(trace.before.peer.focus, 'peer');
  }

  assert.deepEqual(trace.settled.callbacks, gesture);
  assert.deepEqual(trace.settled.levels, levels);
  assert.equal(trace.settled.open, !committed);
  assert.equal(trace.settled.focus, focus);
  assert.equal(trace.recovery.start.foreground, 'menu');
  assert.equal(Boolean(trace.recovery.trigger), committed);
  for (const click of [trace.recovery.trigger, trace.recovery.choice].filter(Boolean)) {
    assert.deepEqual(click.input.filter(event => event.type === 'native-down' || event.type === 'native-up')
      .map(event => [event.type, event.window]), [['native-down', 'menu'], ['native-up', 'menu']]);
    assert.equal(click.after.window, 'menu');
    assert.equal(click.after.type, 'after-up');
  }
  assert.equal(trace.recovery.end.open, false);
  assert.equal(trace.recovery.end.focus, 'trigger');
  assert.deepEqual(trace.recovery.end.callbacks, [...gesture, ...recovery]);
  for (const stage of [trace.ready, trace.settled, trace.recovery.end]) {
    assert.equal(stage.selectedKey, '');
    assert.deepEqual(stage.selectedKeys, []);
  }
  assert.equal(trace.recovery.desktop.leftDown, false);
  falseCapture(trace.recovery.desktop);
}

function browserEvidence(report) {
  const applicable = plan.filter(item => item.interruption !== 'foreground-peer');
  assert.deepEqual(Object.keys(report).sort(), applicable.map(item => item.id).sort());
  for (const item of applicable) {
    const trace = report[item.id];
    const evidence = expected(item, true);
    const down = trace.input.find(event => event.type === 'pointerdown');
    const up = trace.input.find(event => event.type === 'pointerup');
    assert(down?.trusted && up?.trusted);
    assert.equal(down.hit, item.origin === 'trigger' ? '' : 'Grand last');
    assert.equal(up.hit, item.destination === 'peer' ? '' : item.origin === 'trigger' ? 'Alpha' : 'Grand last');
    const cancel = trace.input.filter(event => event.type === 'pointercancel');
    if (item.interruption === 'release-capture') {
      assert.deepEqual(cancel.map(({trusted, pointerId}) => [trusted, pointerId]), [[false, down.pointerId]]);
      if (item.destination === 'menu') {
        // A synthetic DOM cancellation followed by Chromium's real pointer-up
        // still runs press-up selection. This trace cannot model Win32 capture loss.
        assert.equal(trace.marks.settled.events.filter(([kind]) => kind === 'action').length, 2);
        continue;
      }
    } else {
      assert.deepEqual(cancel, []);
    }
    assert.deepEqual(trace.marks.settled.events, evidence.gesture);
    assert.deepEqual(trace.marks.settled.levels, evidence.levels);
    assert.equal(trace.marks.settled.focus, evidence.focus);
    assert.deepEqual(trace.recovery.end.events, [...evidence.gesture, ...evidence.recovery]);
    assert.equal(trace.recovery.end.focus, 'trigger');
  }
}

function verifyArchive(directory, installed) {
  const evidence = read(join(directory, 'build-receipt.json'));
  assert.equal(evidence.captureLossBridge, installed);
  assert.equal(evidence.crossProcess, true);
  const audit = read(join(directory, 'archive-audit.json'));
  assert.equal(digest(auditedArchivePath(directory, audit)), evidence.archiveSha256);
  assert.equal(digest(join(directory, 'menus.exe')), evidence.executableSha256);
  assert.equal(digest(join(directory, 'fixture', 'Cargo.lock')), evidence.cargoLockSha256);
  assert.equal(audit.sourceRevision, evidence.sourceRevision);
  assert.equal(audit.sha256, evidence.archiveSha256);
  assert.match(evidence.fixtureRevision, /^[a-f0-9]{40}$/);

  const identity = read(join(directory, 'identity.json'));
  for (const key of ['menuPid', 'peerPid', 'menuThread', 'peerThread']) {
    assert(Number.isInteger(identity[key]) && identity[key] > 0, key);
  }
  assert.notEqual(identity.menuPid, identity.peerPid);
  assert.notEqual(identity.menuThread, identity.peerThread);
  assert.equal(identity.menuPid, read(join(directory, 'ready.json')).pid);
  assert.equal(identity.peerPid, read(join(directory, 'peer', 'ready.json')).pid);
  const restored = read(join(directory, 'restoration.json'));
  for (const key of ['cursorRestored', 'foregroundRestored', 'inputsReleased', 'dpiContextRestored']) {
    assert.equal(restored[key], true, key);
  }
  assert.deepEqual(restored.cleanupErrors, []);
  assert.equal(restored.failure, null);
  assert.equal(restored.fixtureExit, 0);
  assert.equal(restored.peerExit, 0);
  return evidence;
}

function verifyCases(traces, installed) {
  assert.equal(traces.length, plan.length * 2);
  for (const item of plan) {
    const attempts = traces.filter(trace => trace.name === item.id);
    assert.deepEqual(attempts.map(trace => trace.trial).sort(), [1, 2], item.id);
    for (const trace of attempts) verifyNative(trace, item, installed);
  }
}

function main() {
  const [browser, repeat, stock, installed] = process.argv.slice(2);
  assert(installed, 'usage: compare-menu-cross-process.mjs BROWSER REPEAT STOCK INSTALLED');
  for (const path of [browser, repeat]) {
    const report = read(join(path, 'observed.json'));
    assert.equal(report.browser, '141.0.7390.37');
    browserEvidence(report.windowsCrossProcess);
  }
  const first = verifyArchive(stock, false);
  const second = verifyArchive(installed, true);
  assert.equal(first.archiveSha256, second.archiveSha256);
  assert.deepEqual(fixtureFiles(join(stock, 'fixture')), fixtureFiles(join(installed, 'fixture')));
  for (const [directory, policy] of [[stock, false], [installed, true]]) {
    const traces = readFileSync(join(directory, 'cases.jsonl'), 'utf8').trim().split(/\r?\n/).map(JSON.parse);
    verifyCases(traces, policy);
    for (const mutate of [
      trace => { trace.crossed.geometric = 'menu'; },
      trace => { trace.up.recipient = 'peer'; },
      trace => { trace.settled.callbacks.push(action('wrong')); },
      trace => { trace.recovery.end.focus = 'window'; },
    ]) {
      const negative = structuredClone(traces);
      mutate(negative[0]);
      assert.throws(() => verifyCases(negative, policy), assert.AssertionError);
    }
  }
  console.log('Six Chromium paths in two runs and 32 queued Windows cases across two processes verified.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
