// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [protocol, reference, candidate, ...extra] = process.argv.slice(2);
const diagnostic = extra.length === 1 && extra[0] === '--diagnose-directed-focus';
assert(['wayland', 'x11'].includes(protocol) && reference && candidate && (!extra.length || diagnostic),
  'Usage: node tools/action-bar-reader/compare-orca.mjs wayland|x11 BROWSER_SESSION EXTENDED_SESSION [--diagnose-directed-focus]');
const read = (dir, name) => readFileSync(join(dir, name), 'utf8').trim();
const json = (dir, name) => JSON.parse(read(dir, name));
const lines = (dir, name) => read(dir, name).split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
const states = ['copy', 'clipped', 'reversed', 'held-action', 'removed'];
const expectedSocket = protocol === 'wayland' ? '/mnt/wslg/runtime-dir/wayland-0' : '/mnt/wslg/.X11-unix/X0';
const spoken = value => value.replace(/<[^>]+>/g, '').replaceAll('\uFFFC', '').trim();

function readSession(dir, browser) {
  const raw = json(dir, 'actionbar.json');
  const display = json(dir, 'display.json');
  const locus = lines(dir, 'orca-focus.jsonl');
  const submissions = lines(dir, 'speech.jsonl');
  const provider = lines(dir, 'provider.jsonl');
  assert.equal(raw.profile, browser ? 'browser' : 'extended');
  assert.equal(raw.protocol, protocol);
  assert.equal(raw.focusSetup, browser ? 'browser DOM' : diagnostic ? 'directed pointer' : 'AT-SPI GrabFocus');
  assert.equal(display.projectedSocket, expectedSocket);
  assert(display.pid > 0 && display.connect.endsWith(' = 0') && display.window);
  assert.equal(raw.scope.pid, display.pid);
  assert.match(display.executable.sha256, /^[0-9a-f]{64}$/i);
  assert.deepEqual(raw.samples.map(sample => sample.phase), states);
  if (browser) {
    const metadata = lines(dir, 'fixture.jsonl').find(record => record.event === 'browser-ready');
    assert.equal(metadata.version, '141.0.7390.37');
    assert.equal(metadata.processId, display.pid);
  }
  const [open, clip, reverse, action, removed] = raw.samples;
  assert.equal(raw.firstOrcaCopy.scope, 'fixture');
  assert.equal(raw.firstOrcaCopy.path, open.copy.path);
  const attributedCopy = submissions.find(note => note.code === 225 &&
    note.trigger?.sourceBus === raw.scope.bus && note.trigger?.sourcePath === open.copy.path &&
    /Copy/i.test(spoken(note.text)));
  assert(attributedCopy, 'The fixture Copy name reached the muted Speech Dispatcher queue');
  assert(submissions.some(note => note.code === 225 && note.trigger?.sourceBus === raw.scope.bus));
  assert(provider.some(event => event.type === 'object:state-changed:focused' && event.detail === 1 &&
    event.path === open.copy.path), 'The external AT-SPI subscriber observed Copy focus');

  for (const sample of [...raw.samples, action.afterInvoke]) {
    assert(sample.active, 'The fixture frame must be active at ' + sample.phase);
    if (protocol === 'x11') {
      assert.match(open.activeXid, /^\d+$/);
      assert.equal(sample.activeXid, open.activeXid, 'The same PID-owned frame is focused');
    }
    if (sample === removed) continue;
    for (const role of ['copy', 'clear', 'count']) {
      assert.equal(sample[role]?.path, open[role]?.path, role + ' identity through ' + sample.phase);
      assert(sample[role]?.states.includes('visible'));
      assert(sample[role]?.bounds.height > 0);
    }
    assert(sample.copy.states.includes('focused'), 'Actual provider focus through ' + sample.phase);
    assert(sample.copy.action, 'Copy retains the accessible activation action');
  }
  for (const sample of [clip, action]) {
    for (const control of ['copy', 'clear']) assert(!sample[control].states.includes('showing'), control + ' is fully clipped');
    if (browser) {
      assert(sample.app.clip.copyTopFromHostBottom > 0 && sample.app.clip.hit === null);
      assert.equal(sample.app.clip.motion[0].duration, 200);
    } else {
      assert(raw.slowdown > 0 && sample.app.exitMs / raw.slowdown >= 145 &&
        sample.app.exitMs / raw.slowdown < 185, 'Measure near 150 ms of the live exit');
      assert(sample.copy.bounds.y >= 282, 'Copy lies below the known native clip boundary');
    }
  }
  assert(reverse.copy.states.includes('showing'));
  assert.equal(action.heldAction, true);
  assert.equal(action.afterInvoke.app.copies - action.app.copies, 1);
  if (!browser) assert.equal(action.afterInvoke.app.exitingCopies - action.app.exitingCopies, 1);
  assert.equal(removed.app.presented, false);
  assert(removed.copy == null && removed.clear == null && removed.count == null);
  assert.equal(removed.origin.name, 'Select one');
  assert(removed.origin.states.includes('focused'));
  assert.equal(removed.afterStale.copies, removed.app.copies, 'Stale action must not reach the app');
  const at = (phase, ms) => locus.filter(note => note.phase === phase && note.ms <= ms).at(-1);
  const originFocus = at('removed', removed.ms);
  assert.equal(originFocus?.scope, 'fixture');
  assert.equal(originFocus?.path, removed.origin.path, 'Orca returns to Select one in the fixture');

  const cuts = Object.entries(raw.phases);
  const availabilityWithoutLinkedEventMs = submissions.filter(note =>
    note.code === 225 && note.trigger == null && /^Actions available\.?$/.test(spoken(note.text)) &&
    note.acceptedMs >= raw.phases.copy && note.acceptedMs < raw.phases.clipped)
    .map(note => note.acceptedMs - raw.phases.copy);
  const words = submissions.flatMap(note => {
    if (note.code !== 225 || note.trigger?.sourceBus !== raw.scope.bus || !note.trigger.receivedMs) return [];
    const phase = cuts.findLast(([, ms]) => ms <= note.trigger.receivedMs)?.[0];
    const path = note.trigger.sourcePath;
    const subject = path === open.copy.path ? 'copy' : path === removed.origin.path ? 'origin' : 'other-in-app';
    return [{phase, subject, source: note.trigger.type, text: spoken(note.text)}];
  });
  const sameCopy = (phase, ms) => {
    const focus = at(phase, ms);
    return focus?.scope === 'fixture' && focus.path === open.copy.path;
  };
  const afterHeld = at('held-action', action.afterInvoke.ms);
  return {
    profile: raw.profile,
    executableSha256: display.executable.sha256,
    protocol, projectedSocket: display.projectedSocket,
    focusSetup: raw.focusSetup,
    phaseCount: raw.samples.length,
    lateAnimationMs: browser ? 150 : Number((clip.app.exitMs / raw.slowdown).toFixed(2)),
    copyReaderAtClip: sameCopy('clipped', clip.ms),
    copyReaderAtReversal: sameCopy('reversed', reverse.ms),
    readerAtReversal: at('reversed', reverse.ms)?.name ?? null,
    readerAfterHeld: afterHeld?.scope === 'fixture' ? afterHeld.name : null,
    providerFocusAfterHeld: action.afterInvoke.copy?.states.includes('focused') ?? false,
    callbackCount: removed.app.copies,
    restored: originFocus.name,
    staleAction: removed.staleAction,
    availabilityWithoutLinkedEventMs,
    submissionsBySourcePhase: words.filter(record => record.phase && record.phase !== 'origin' && record.text),
  };
}

const records = [readSession(reference, true), readSession(candidate, false)];
console.log(JSON.stringify(records, null, 2));
