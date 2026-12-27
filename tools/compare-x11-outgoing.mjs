import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import {auditedArchivePath} from './distribution/package-identity.mjs';

const servers = ['xvfb', 'wslg'];
const outcomes = {
  standard: ['Dropped(Copy)', 'Rejected', 'Dropped(Copy)', 'Left', 'Cancelled', 'Dropped(Copy)'],
  move: ['Dropped(Move)'],
  'link-proxy': ['Dropped(Link)'],
  'destroy-target': ['Left'],
  'status-timeout': ['TimedOut'],
  'finish-timeout': ['TimedOut'],
  'file-manager': ['Dropped(Copy)'],
};
const modes = Object.keys(outcomes);
const media = ['UTF8_STRING', 'text/plain', 'text/plain;charset=utf-8', 'text/uri-list'];
const targets = [...media, 'TARGETS', 'TIMESTAMP', 'MULTIPLE'].sort();
const contents = {'Sample 文.txt': 'Chrovelleaf fixture\n', 'Second #100% 文.txt': 'Private X11 transfer fixture'};
const files = Object.keys(contents);
const text = 'Chrovelleaf XDND 文';
const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path).replace(/^\uFEFF/, ''));
const positive = value => Number.isSafeInteger(value) && value > 0;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function buildIdentity(root) {
  const build = json(join(root, 'fedora-build', 'build-evidence.json'));
  const audit = json(join(root, 'source-audit.json'));
  assert.equal(build.profile, 'x11-drag-source');
  assert.equal(build.backend, 'x11');
  assert.equal(build.application.binary, 'chrovelleaf-transfer');
  assert.equal(build.archive.sourceRevision, audit.sourceRevision);
  assert.match(audit.sourceRevision, /^[a-f0-9]{40}$/);
  assert.equal(build.archive.sha256, audit.sha256);
  assert.equal(sha256(readFileSync(auditedArchivePath(root, audit))), audit.sha256);
  const binary = createHash('sha256');
  for await (const chunk of createReadStream(join(root, 'fedora-build', build.application.binary))) binary.update(chunk);
  assert.equal(binary.digest('hex'), build.application.sha256);
  return {archive: build.archive, binary_sha256: build.application.sha256};
}

function checkServer(directory, host, mode, receipt) {
  assert.equal(receipt.server, host, 'receipt server does not match the selected host');
  assert.equal(receipt.mode, mode, 'receipt mode does not match the selected case');
  const info = read(join(directory, 'server.txt'));
  const display = /^name of display:\s*(:\d+)(?:\.0)?\s*$/m.exec(info)?.[1];
  const version = /^X.Org version:\s*([\d.]+)\s*$/m.exec(info)?.[1];
  assert(display && version && /^ +XTEST\s*$/m.test(info), 'missing X.Org display, version or XTEST');
  assert.equal(receipt.display, display);
  assert.equal(receipt.socket, `/tmp/.X11-unix/X${display.slice(1)}`);
  assert(positive(receipt.root));
  const projected = host === 'wslg';
  assert.equal(/^ +XWAYLAND\s*$/m.test(info), projected, 'XWayland extension does not match host');
  if (projected) {
    assert.equal(receipt.projected_socket, `/mnt/wslg/.X11-unix/X${display.slice(1)}`);
    assert.equal(receipt.server_pid, null);
    assert.match(receipt.input, /^XWarpPointer and XTEST(?: with guarded Win32 RAIL focus)?$/);
  } else {
    assert.equal(receipt.projected_socket, null);
    assert(positive(receipt.server_pid));
    assert(![receipt.peer_pid, receipt.source_pid].includes(receipt.server_pid));
    assert.equal(receipt.input, 'XTEST');
  }
  return {display, socket: receipt.projected_socket ?? receipt.socket, version, input: receipt.input,
    server_pid: receipt.server_pid};
}

function checkSource(directory, mode, receipt) {
  const lines = read(join(directory, 'source.log')).split(/\r?\n/);
  const expected = outcomes[mode].map(outcome => `xdnd-result:${outcome}`);
  assert(lines.some(line => /^Slint: Build config: .+; Backend: software$/.test(line)));
  assert.deepEqual(lines.filter(line => line.startsWith('xdnd-ready:')),
    [`xdnd-ready:pid=${receipt.source_pid}:xid=${receipt.source_window}`]);
  assert.equal(lines.filter(line => line === 'xdnd-start').length, expected.length);
  assert.deepEqual(lines.filter(line => line.startsWith('xdnd-result:')), expected);
  assert.deepEqual(receipt.outcomes, expected);
  assert.equal(receipt.cleanup.length, expected.length);
  for (const sample of receipt.cleanup) {
    assert.equal(sample.primary_button_released, true);
    assert.equal(sample.xdnd_selection_released, true);
    assert.equal(sample.clipboard_and_primary_unchanged, true);
  }
  const endpoints = receipt.endpoints;
  assert.equal(endpoints.length, expected.length);
  assert.equal(new Set(endpoints).size, endpoints.length);
  const identities = [receipt.root, receipt.source_window, ...Object.values(receipt.peer_windows), ...endpoints];
  if (receipt.proxy !== null) identities.push(receipt.proxy);
  assert(identities.every(positive), 'invalid or missing XID');
  assert.equal(new Set(identities).size, identities.length, 'source, recipient and endpoints must be separate windows');
  assert(positive(receipt.peer_windows.accept));
  assert(positive(receipt.source_pid) && positive(receipt.peer_pid) && receipt.source_pid !== receipt.peer_pid,
    'source and recipient must be independent processes');
  const fixtures = lines.filter(line => line.startsWith('xdnd-fixtures:'));
  assert.equal(fixtures.length, 1);
  const fixturePath = fixtures[0].slice('xdnd-fixtures:'.length);
  assert.match(posix.basename(fixturePath), new RegExp(`^chrovelleaf-transfer-${receipt.source_pid}-\\d+$`));
  assert(posix.isAbsolute(fixturePath));
  const fixtureDir = join(directory, posix.basename(fixturePath));
  if (mode === 'move') {
    assert.equal(lines.filter(line => line === 'xdnd-host-move:2').length, 1);
    for (const name of files) {
      assert(!existsSync(join(fixtureDir, name)));
      assert.equal(read(join(fixtureDir, 'moved-after-confirmation', name)), contents[name]);
    }
  }
  return {fixturePath, fixtureDir};
}

const uri = path => 'file://' + path.split('/').map(part => encodeURIComponent(part)
  .replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase())).join('/');

function checkPeer(directory, mode, receipt, fixturePath) {
  const events = read(join(directory, 'peer.jsonl')).trim().split(/\r?\n/).map(line => JSON.parse(line));
  const by = event => events.filter(row => row.event === event);
  assert.deepEqual(by('ready'), [{event: 'ready', pid: receipt.peer_pid, windows: receipt.peer_windows, proxy: receipt.proxy}]);
  assert.equal(events[0].event, 'ready');
  assert.equal(receipt.proxy !== null, mode === 'link-proxy');
  const requested = mode === 'link-proxy' ? 'Link' : 'Move';
  const accepted = {move: 'Move', 'link-proxy': 'Link', 'status-timeout': null}[mode];
  const action = accepted === undefined ? 'Copy' : accepted;
  const zones = mode === 'standard' ? [['accept'], ['reject'], ['accept', 'reject', 'accept'], ['accept'], ['accept'], ['accept']]
    : [['accept']];
  const numbered = receipt.endpoints;
  assert.deepEqual(by('enter').map(row => [row.source, row.zone]), zones.flatMap((row, index) => row.map(zone => [numbered[index], zone])));
  for (const row of by('enter')) {
    assert.equal(row.recipient, receipt.peer_windows[row.zone]);
    assert.equal(row.version, 5);
    assert.deepEqual(row.media, media);
    assert.deepEqual(row.operations, [`XdndAction${requested}`, 'XdndActionCopy', `XdndAction${requested === 'Link' ? 'Move' : 'Link'}`]);
  }
  for (const row of by('position')) {
    assert(numbered.includes(row.source));
    assert.equal(row.requested, `XdndAction${requested}`);
    assert.equal(row.accepted, row.zone === 'accept' && !row.deferred && action ? `XdndAction${action}` : null);
    assert(positive(row.timestamp));
  }
  assert.deepEqual(by('position').map(row => [row.source, row.zone]), by('enter').map(row => [row.source, row.zone]));
  if (mode === 'standard') {
    const reentry = events.filter(row => row.source === numbered[2]).map(row => row.event);
    assert.deepEqual(reentry, ['enter', 'position', 'leave', 'enter', 'position', 'leave', 'enter', 'stale-status', 'position', 'drop', 'delivery']);
    assert.deepEqual(by('position').filter(row => row.deferred).map(row => row.source), [numbered[2]]);
    for (const index of [1, 3, 4]) assert.equal(by('leave').filter(row => row.source === numbered[index]).length, 1);
  }
  if (mode === 'move') {
    const destroyed = by('requestor-destroyed');
    assert.equal(destroyed.length, 1);
    assert(positive(destroyed[0].requestor) && !Object.values(receipt.peer_windows).includes(destroyed[0].requestor));
    assert.equal(destroyed[0].zone, 'accept');
  }
  if (mode === 'destroy-target') {
    assert.deepEqual(by('target-destroyed'), [{event: 'target-destroyed', zone: 'accept', recipient: receipt.peer_windows.accept}]);
  }
  const deliveries = mode === 'standard' ? [numbered[0], numbered[2], numbered[5]]
    : ['move', 'link-proxy', 'finish-timeout'].includes(mode) ? [numbered[0]] : [];
  assert.deepEqual(by('drop').map(row => row.source), deliveries);
  assert.deepEqual(by('delivery').map(row => row.source), deliveries);
  for (const row of by('delivery')) {
    assert.equal(row.zone, 'accept');
    assert.equal(row.action, action);
    assert.equal(row.timestamp, by('position').find(position => position.source === row.source && position.accepted)?.timestamp);
    assert.deepEqual(row.targets, targets);
    assert.equal(row.UTF8_STRING, text);
    assert.equal(row.multiple_text, text);
    assert.equal(row.delete, 'refused');
    assert.equal(row['text/uri-list'], files.map(name => uri(posix.join(fixturePath, name)) + '\r\n').join(''));
  }
  if (mode === 'status-timeout') assert(receipt.timeout_seconds >= 0.9 && receipt.timeout_seconds < 4);
  if (mode === 'finish-timeout') assert(receipt.timeout_seconds >= 4.8 && receipt.timeout_seconds < 6);
  return {requested, accepted: action, deliveries: deliveries.length, timeout_seconds: receipt.timeout_seconds ?? null};
}

function checkFileManager(directory, receipt, fixtureDir) {
  const manager = receipt.file_manager;
  assert.equal(receipt.proxy, null);
  assert.deepEqual(Object.keys(receipt.peer_windows), ['accept']);
  assert.equal(manager.executable, 'thunar');
  assert.deepEqual(manager.wm_class, ['thunar', 'Thunar']);
  assert.equal(manager.requested, 'Copy');
  assert.equal(manager.xdnd_version, 5);
  assert(Number.isInteger(manager.source_device) && Number.isInteger(manager.destination_device));
  assert.notEqual(manager.source_device, manager.destination_device);
  const managerLog = read(join(directory, 'file-manager.log'));
  const identityPath = join(directory, 'file-manager-identity.json');
  if (existsSync(identityPath)) {
    assert.deepEqual(json(identityPath), {pid: receipt.peer_pid, window: receipt.peer_windows.accept,
      executable: manager.executable, wm_class: manager.wm_class});
  } else {
    assert.match(managerLog, new RegExp(`\\(thunar:${receipt.peer_pid}\\)`), 'Thunar log does not corroborate the recipient PID');
  }
  assert.deepEqual(readdirSync(join(directory, 'copied-files')).sort(), [...files].sort());
  const hashes = {};
  for (const name of files) {
    const original = readFileSync(join(fixtureDir, name));
    const copy = readFileSync(join(directory, 'copied-files', name));
    assert.deepEqual(original, Buffer.from(contents[name]));
    assert.deepEqual(copy, original, `copied bytes differ for ${name}`);
    hashes[name] = sha256(copy);
  }
  assert.deepEqual(manager.copied_sha256, hashes);
  return {name: manager.executable, requested: 'Copy', accepted: 'Copy', copied_sha256: hashes};
}

function compare(root, chosen, build) {
  const used = new Set();
  const checked = {};
  for (const host of servers) {
    assert.deepEqual(Object.keys(chosen[host]).sort(), [...modes].sort(), `${host} must supply all required modes`);
    checked[host] = {};
    for (const mode of modes) {
      const directory = resolve(root, chosen[host][mode]);
      const name = relative(root, directory);
      assert(name && name !== '..' && !name.startsWith(`..${sep}`) && !isAbsolute(name) && !used.has(directory),
        'select a different evidence directory inside the root for each case');
      used.add(directory);
      try {
        const receipt = json(join(directory, 'receipt.json'));
        const server = checkServer(directory, host, mode, receipt);
        assert.equal(receipt.binary_sha256, build.binary_sha256);
        const {fixturePath, fixtureDir} = checkSource(directory, mode, receipt);
        const result = mode === 'file-manager' ? checkFileManager(directory, receipt, fixtureDir)
          : checkPeer(directory, mode, receipt, fixturePath);
        checked[host][mode] = {directory: name.split(sep).join('/'), server, process_ids: {source: receipt.source_pid,
          recipient: receipt.peer_pid}, windows: {source: receipt.source_window, recipients: receipt.peer_windows,
          proxy: receipt.proxy, endpoints: receipt.endpoints}, outcomes: receipt.outcomes, cleanup: receipt.cleanup, ...result};
      } catch (error) {
        throw new Error(`${host}/${mode}: ${error.message}`, {cause: error});
      }
    }
  }
  assert.deepEqual(checked.xvfb['file-manager'].copied_sha256, checked.wslg['file-manager'].copied_sha256,
    'file managers did not copy the same bytes across the two displays');
  return {...build, required_modes: modes, ...checked};
}

const {positionals, values} = parseArgs({allowPositionals: true, options: {
  runs: {type: 'string'}, 'self-test': {type: 'boolean'},
}});
assert.equal(positionals.length, 2, 'Usage: node tools/compare-x11-outgoing.mjs EVIDENCE_ROOT OUTPUT.json [--runs RUN_DIRECTORIES.json] [--self-test]');
const [root, output] = positionals.map(path => resolve(path));
const overrides = values.runs ? json(values.runs) : {};
for (const host of Object.keys(overrides)) assert(servers.includes(host), `unknown server ${host}`);
const chosen = Object.fromEntries(servers.map(host => [host,
  {...Object.fromEntries(modes.map(mode => [mode, `${host}-${mode}`])), ...overrides[host]}]));
const build = await buildIdentity(root);
const report = compare(root, chosen, build);
if (values['self-test']) {
  const missing = structuredClone(chosen);
  delete missing.xvfb.move;
  delete missing.wslg.move;
  assert.throws(() => compare(root, missing, build), /must supply all required modes/);
  const absent = structuredClone(chosen);
  absent.xvfb.move = join(absent.xvfb.move, 'missing-receipt');
  absent.wslg.move = join(absent.wslg.move, 'missing-receipt');
  assert.throws(() => compare(root, absent, build), /xvfb\/move: ENOENT/);
  const swapped = structuredClone(chosen);
  [swapped.xvfb.standard, swapped.wslg.standard] = [swapped.wslg.standard, swapped.xvfb.standard];
  assert.throws(() => compare(root, swapped, build), /receipt server does not match the selected host/);
  const privateRun = join(root, chosen.xvfb.standard);
  const projectedRun = join(root, chosen.wslg.standard);
  assert.throws(() => checkServer(privateRun, 'xvfb', 'standard', json(join(projectedRun, 'receipt.json'))),
    /receipt server does not match the selected host/);
  assert.throws(() => checkServer(projectedRun, 'wslg', 'standard', json(join(privateRun, 'receipt.json'))),
    /receipt server does not match the selected host/);
  report.negative_cases = ['same required mode omitted from both selections', 'raw receipts missing for the same mode',
    'same case swapped between hosts', 'only the two server receipts exchanged'];
}
writeFileSync(output, JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
console.log(`Compared ${modes.length} required XDND modes on private Xvfb and projected XWayland.`);
