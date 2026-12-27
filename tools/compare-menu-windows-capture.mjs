// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {join, relative} from 'node:path';
import {pathToFileURL} from 'node:url';

const json = path => JSON.parse(readFileSync(path, 'utf8'));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const plan = json(new URL('../examples/menus-consumer/src/menu-windows-capture-cases.json', import.meta.url));
const {s2} = json(new URL('../research/upstreams.json', import.meta.url));
const retained = [true, true, true];
const closed = [false, false, false];
const root = [true, false, false];
const open = ['open', true];
const close = ['open', false];
const browserTargets = {
  leaf: ['Inner', 'Grand last'],
  ancestor: ['Commands', 'Alpha'],
  disabled: ['Inner', 'Grand disabled'],
  branch: ['Branch', 'Inner'],
  padding: ['Inner', ''],
  outside: ['BODY', ''],
  'reverse-outside': ['BODY', '']
};
const intended = {leaf:'leaf', ancestor:'ancestor', disabled:'disabled', branch:'inner', 'lost-return':'leaf'};

function fixtureFiles(directory) {
  const files = readdirSync(directory, {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath, entry.name));
  return files.sort().map(path => [relative(directory, path), digest(path)]);
}

function expectation(name, bridged) {
  const action = name === 'leaf' || (name === 'lost-return' && !bridged) ? 'grand-last' :
    name === 'ancestor' ? 'alpha' : null;
  const stays = ['branch', 'reverse-outside', 'row-peer', 'transfer-peer'].includes(name)
    || (name === 'lost-return' && bridged);
  const beforeFocus = name === 'ancestor' ? 'Alpha'
    : ['leaf', 'reverse-outside', 'row-peer', 'lost-return'].includes(name) ? 'Grand last' : 'Grand first';
  return {
    events: [open, ...(action ? [['action', action]] : []), ...(stays ? [] : [close])],
    beforeFocus,
    beforeLevels: name === 'ancestor' ? root : retained,
    finalFocus: stays ? beforeFocus : 'trigger',
    levels: stays ? retained : closed,
  };
}

function exactValues(input, expected, label) {
  assert.deepEqual([...input].sort(), [...expected].sort(), label);
}

export function checkBrowser(report) {
  assert.deepEqual(report.upstream, s2, 'locked Spectrum source');
  assert.equal(report.browser, '141.0.7390.37', 'locked Chromium');
  exactValues(Object.keys(report.windowsCapture), plan.browser, 'browser paths');
  for (const name of plan.browser) {
    const {input, marks, end, host} = report.windowsCapture[name];
    const [release, ...other] = input.filter(event => event.type === 'pointerup');
    const want = expectation(name, false);
    assert.equal(other.length, 0, name + ' single browser release');
    assert.deepEqual(release.point, end, name + ' browser release point');
    assert.deepEqual([release.receiver, release.hit], browserTargets[name], name + ' real DOM receiver');
    assert.deepEqual(host, [], name + ' host clicks');
    assert.deepEqual(release.events, [open], name + ' browser callbacks before pointer-up propagation');
    assert.deepEqual(marks['before-up'].levels, want.beforeLevels, name + ' browser levels before release');
    assert.equal(marks.up.focus, want.beforeFocus, name + ' browser release focus');
    assert.equal(marks.settled.focus, want.finalFocus, name + ' browser settled focus');
    assert.deepEqual(marks.up.events, want.events, name + ' browser callback order at release');
    assert.deepEqual(marks.settled.events, want.events, name + ' browser settled callback order');
    assert.deepEqual(marks.settled.levels, want.levels, name + ' browser settled levels');
  }
}

// add_panels records the Enabled property of each mounted provider, including
// outgoing menus. The logical root and child close before their paint goes away.
function checkPanels(state, expected, label) {
  assert.deepEqual([state.open, state.child], expected.slice(0, 2), label + ' logical path');
  assert.equal(state.paint.length, expected.length, label + ' panel count');
  const mounted = state.paint.map(opacity => opacity !== null);
  assert.deepEqual(state.levels, mounted, label + ' enabled providers');
  for (const [i, active] of expected.entries()) {
    if (active) assert.ok(mounted[i], label + ' missing active panel ' + i);
  }
  assert.equal(state.exiting, !state.open && state.paint[0] > 0, label + ' exit phase');
}

export function checkNative(trace, bridged) {
  const {name, input, ready, before, up, settled, screen, interruption} = trace;
  const want = expectation(name, bridged);
  const transferred = name === 'transfer-peer';
  const lost = name === 'lost-return';
  const outsideMenuWindow = ['shield-peer', 'row-peer', 'shield-desktop', 'transfer-peer'].includes(name);
  const expectedHit = name === 'shield-desktop' ? 'outside' : outsideMenuWindow ? 'peer' : 'menu';
  const expectedOwner = transferred ? 'peer' : 'menu';
  const capture = transferred ? 'peer' : lost ? 'none' : 'menu';
  const note = detail => name + ' ' + detail;
  assert.deepEqual(ready.levels, retained, note('initial open path'));
  assert.equal(ready.foreground, 'menu', note('main window owns foreground'));
  assert.equal(trace.geometricReceiver, expectedHit, note('geometric receiver'));
  assert.equal(before.capture, capture, note('Win32 capture before release'));
  assert.deepEqual(before.screen, screen, note('Win32 cursor at destination'));
  assert.deepEqual(before.callbacks, [open], note('callbacks while the button is held'));
  checkPanels(before, want.beforeLevels, note('before release'));
  assert.equal(before.focus, want.beforeFocus, note('focus before release'));
  assert.equal(up.window, expectedOwner, note('release recipient'));
  const presses = input.filter(event => event.type === 'down');
  const releases = input.filter(event => event.type === 'up');
  assert.deepEqual(presses.map(event => event.window), ['menu'], note('one press in main window'));
  assert.deepEqual(releases.map(event => event.window), [expectedOwner], note('one queued release'));
  assert.deepEqual(input.filter(event => event.type === 'after-up'), [up], note('actual post-dispatch sample'));
  assert.deepEqual(presses[0].point, trace.start.map(Math.round), note('winit press coordinates'));
  assert.deepEqual(releases[0].state.screen, screen, note('Win32 cursor at actual winit release'));
  assert.deepEqual(releases[0].state.callbacks, [open], note('no action before release dispatch'));

  const pad = [ready.targets.leaf[0], ready.bounds[2][1] + 3];
  const point = intended[name] ? ready.targets[intended[name]] : name === 'padding' ? pad : ready.targets.shield;
  if (transferred) assert.deepEqual(releases[0].point, [75,60], note('winit coordinates in peer'));
  else if (!outsideMenuWindow) assert.deepEqual(releases[0].point, point.map(Math.round), note('winit coordinates in menu'));
  else assert.ok(releases[0].point[0] >= 640, note('winit captured coordinate outside the 640 px menu window'));

  const captureChanges = input.filter(event => event.type === 'capture-changed');
  if (transferred || lost) {
    assert.equal(interruption.capture, capture, note('explicit host capture transition'));
    assert.deepEqual(captureChanges.map(({target, normalRelease, interrupted}) =>
      [target,normalRelease,interrupted]), [[capture,false,true]], note('actual interrupted WM_CAPTURECHANGED'));
    assert.ok(input.indexOf(captureChanges[0]) < input.indexOf(releases[0]), note('capture interrupted before release'));
  } else {
    assert.deepEqual(captureChanges.map(({target, normalRelease, interrupted}) =>
      [target,normalRelease,interrupted]), [['none',true,false]], note('capture closes normally inside button up'));
  }
  assert.equal(up.state.focus, want.beforeFocus, note('immediate native focus'));
  assert.deepEqual(up.state.callbacks, want.events, note('native callback order at release'));
  checkPanels(up.state, want.levels, note('immediate release'));
  assert.deepEqual(settled.callbacks, want.events, note('native settled callback order'));
  checkPanels(settled, want.levels, note('settled release'));
  assert.deepEqual(settled.levels, want.levels, note('native settled levels'));
  assert.equal(settled.focus, want.finalFocus, note('native settled focus'));
}

function loadNative(dir, bridged, hostProbe = false) {
  const ready = json(join(dir, 'ready.json'));
  const restore = json(join(dir, 'restoration.json'));
  const build = json(join(dir, 'build-receipt.json'));
  const audit = json(join(dir, 'archive-audit.json'));
  if (hostProbe) {
    assert.equal(build.windowsHost, true, 'combined host required');
    const manifest = readFileSync(join(dir, 'fixture', 'Cargo.toml'), 'utf8');
    assert.match(manifest, /\[dependencies\]\s+chrovelleaf = .*features = \["windows-host"\]/);
  }
  assert.notEqual(ready.menu, ready.peer, 'distinct Win32 windows');
  assert.equal(ready.scale, 1, 'scale-1 desktop');
  assert.equal(ready.captureLossBridge, bridged);
  assert.equal(build.captureLossBridge, bridged);
  assert.match(audit.archive, /^chrovelleaf-[0-9A-Za-z.-]+\.crate$/, 'audited archive file');
  assert.equal(build.archiveSha256, audit.sha256, 'built archive matches audit');
  assert.equal(build.archiveSha256, digest(join(dir, audit.archive)), 'retained archive hash');
  assert.equal(build.executableSha256, digest(join(dir, 'menus.exe')), 'retained executable hash');
  assert.equal(build.cargoLockSha256, digest(join(dir, 'fixture', 'Cargo.lock')), 'retained lockfile hash');
  assert.equal(build.sourceRevision, audit.sourceRevision, 'audited source revision');
  assert.match(build.fixtureRevision, /^[0-9a-f]{40}$/, 'fixture checkout revision');
  for (const field of ['cursorRestored', 'foregroundRestored', 'dpiContextRestored', 'inputsReleased']) {
    assert.equal(restore[field], true, field);
  }
  assert.deepEqual(restore.cleanupErrors, [], 'desktop cleanup errors');
  assert.equal(restore.fixtureExit, 0, 'fixture exit status');
  assert.equal(restore.failure, null, 'driver error');
  if (bridged) {
    const lifecycle = json(join(dir, 'lifecycle.json'));
    assert.deepEqual(lifecycle, {
      registration: {duplicateRejected:true, reinstalled:true},
      destruction: {destroyedDuringDispatch:true}
    }, 'shipped registration lifecycle');
  }
  const rows = readFileSync(join(dir, 'cases.jsonl'), 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
  const paths = [...plan.browser, ...plan.native];
  const repeats = rows.length / paths.length;
  assert.ok(Number.isInteger(repeats) && repeats >= (hostProbe ? 1 : 2) && repeats <= 5, 'complete Windows paths');
  for (let trial = 1; trial <= repeats; trial++) {
    exactValues(rows.filter(row => row.trial === trial).map(row => row.name), paths, 'native paths for trial ' + trial);
  }
  for (const row of rows) checkNative(row, bridged);
  return {hash: build.archiveSha256, fixture: fixtureFiles(join(dir, 'fixture')), count: rows.length};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [first, repeat, stock, bridged] = process.argv.slice(2);
  if (first === '--windows-host' && repeat && !stock) {
    const host = loadNative(repeat, true, true);
    console.log(`Verified ${host.count} Windows host queue paths against the existing capture contract.`);
    process.exit(0);
  }
  assert.ok(bridged, 'usage: compare-menu-windows-capture.mjs BROWSER REPEAT STOCK BRIDGED');
  checkBrowser(json(join(first, 'observed.json')));
  checkBrowser(json(join(repeat, 'observed.json')));
  const baseline = loadNative(stock, false);
  const observed = loadNative(bridged, true);
  assert.equal(observed.hash, baseline.hash, 'identical audited source archive in both consumer modes');
  assert.deepEqual(observed.fixture, baseline.fixture, 'identical staged fixture files in both consumer modes');
  console.log(`7 pinned Chromium paths in two runs and ${baseline.count + observed.count} Windows queue paths verified`);
}
