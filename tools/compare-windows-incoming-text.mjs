import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {auditedArchivePath} from './distribution/package-identity.mjs';

const textHex = Buffer.from('OLE 文 🧪 e\u0301\r\nsecond line').toString('hex');
const files = 'Sample 文.txt|Second.txt';
const positions = {
  left: {zone: 0, x: 60, y: 60, local: '40,35'},
  inner: {zone: 0, x: 80, y: 65, local: '60,40'},
  right: {zone: 1, x: 210, y: 70, local: '45,45'},
  outside: {zone: -1, x: 330, y: 80},
};
const baseline = [
  {name: 'text-file-only', offer: 'Text', points: ['left']},
  {name: 'empty-text-file-only', offer: 'EmptyText', points: ['left']},
];
const candidate = [
  {name: 'text-cross', offer: 'Text', points: ['left', 'inner', 'right'], payload: `Text:${textHex}`},
  {name: 'empty-text', offer: 'EmptyText', points: ['left'], payload: 'Text:'},
  {name: 'text-cancel', offer: 'Text', points: ['left'], cancel: true},
  {name: 'text-outside', offer: 'Text', points: ['left', 'outside']},
  {name: 'mixed-text', offer: 'Mixed', points: ['left'], payload: `Text:${textHex}`},
  {name: 'mixed-files', offer: 'Mixed', points: ['left', 'right'], payload: files},
  {name: 'text-disabled', offer: 'Text', points: ['left', 'right'], disabled: true},
  {name: 'files-in-text-mode', offer: 'Files', points: ['right', 'left', 'right'], payload: files},
];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const fixtureHashes = ['Chrovelleaf fixture\n', 'Second Chrovelleaf fixture\n'].map(sha256);
const read = path => readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
const json = path => JSON.parse(read(path));
const readLines = path => read(path).split(/\r?\n/).filter(Boolean);

function checkCase(directory, received, expected, stage) {
  const {name, offer, points, cancel = false, disabled = false, payload} = expected;
  const effect = payload ? 'Copy' : 'None';
  const scale = received.slint_scale;
  assert.ok([1, 2].includes(scale) && Number.isInteger(received.win32_dpi) && received.win32_dpi > 0, name);
  assert.equal(received.offer, offer, name);
  assert.equal(received.cancel, cancel, name);
  assert.equal(received.disabled, disabled, name);
  assert.equal(received.source_effect, effect, name);
  assert.deepEqual(received.source_files_before, fixtureHashes, name);
  assert.deepEqual(received.source_files_after, fixtureHashes, name);
  for (const key of ['source_pid', 'source_hwnd', 'target_pid', 'target_hwnd']) {
    assert.ok(Number.isSafeInteger(received[key]) && received[key] > 0, `${name}: ${key}`);
  }
  assert.notEqual(received.source_pid, received.target_pid, name);
  assert.notEqual(received.source_hwnd, received.target_hwnd, name);

  const source = readLines(join(directory, `${name}-source.log`));
  const target = readLines(join(directory, `${name}-target.log`));
  assert.deepEqual(source.filter(line => line.startsWith('ole-source-process:')),
    [`ole-source-process:${received.source_pid}:${offer}`], name);
  assert.deepEqual(source.filter(line => line.startsWith('ole-source-text:')),
    offer === 'Files' ? [] : [`ole-source-text:${offer === 'EmptyText' ? '' : textHex}`], name);
  assert.deepEqual(source.filter(line => line.startsWith('ole-source-format:')),
    offer === 'Files' ? [] : ['ole-source-format:UnicodeText'], name);
  assert.deepEqual(source.filter(line => /^ole-source-(?:mousedown|result:)/.test(line)),
    ['ole-source-mousedown', `ole-source-result:${effect}`], name);
  assert.deepEqual(target.filter(line => line.startsWith('target-ready:')), [`target-ready:scale=${scale}`], name);
  if (stage === 'Candidate') {
    assert.deepEqual(target.filter(line => line.startsWith('target-process:')),
      [`target-process:${received.target_pid}`], name);
  }

  const events = [];
  const sourceFeedback = [];
  const feedbackCounts = new Map();
  let hover = -1;
  let release;
  assert.deepEqual(received.route.map(step => step.location), points, name);
  for (const step of received.route) {
    const {zone, x, y, local} = positions[step.location];
    const eligible = stage === 'Candidate' && zone >= 0 && !(disabled && zone === 1)
      && !(offer === 'Files' && zone === 0);
    assert.equal(step.eligible, eligible, name);
    assert.equal(step.screen.length, 2, name);
    assert.ok(step.screen.every(Number.isInteger), name);
    const effect = step.source_feedback ?? (eligible ? 'Copy' : 'None');
    assert.ok((!eligible && offer === 'Files' ? ['None', 'Copy'] : [eligible ? 'Copy' : 'None']).includes(effect), name);
    sourceFeedback.push(effect);
    const feedback = `ole-source-feedback:${effect}:${step.screen.join(',')}`;
    const count = (feedbackCounts.get(feedback) ?? 0) + 1;
    feedbackCounts.set(feedback, count);
    assert.ok(source.filter(line => line === feedback).length >= count, name);
    if (hover >= 0 && (!eligible || zone !== hover)) {
      events.push(`target-exit:${hover}`);
      hover = -1;
    }
    if (eligible) {
      const where = `${zone}:${x * scale},${y * scale}:${x},${y}:${local}`;
      events.push(`target-${hover === zone ? 'motion' : 'enter'}:${where}`);
      hover = zone;
      release = `target-release:${where}`;
    }
  }
  if (payload) events.push(release, `target-drop:${hover}:Copy:${payload}`);
  if (hover >= 0) events.push(`target-exit:${hover}`);
  assert.deepEqual(target.filter(line => /^target-(?:enter|motion|exit|release|drop):/.test(line)), events, name);
  assert.deepEqual(received.target_events, events, name);
  return {name, effect, sourcePid: received.source_pid, targetPid: received.target_pid, scale, dpi: received.win32_dpi,
    sourceFeedback};
}

function checkRun(directory, runName, stage, expected, executableSha256, scale) {
  const run = join(directory, runName);
  const receipt = json(join(run, 'text-target-receipt.json'));
  assert.equal(receipt.stage, stage);
  assert.equal(receipt.binary_sha256, executableSha256);
  assert.deepEqual(receipt.cases.map(item => item.name), expected.map(item => item.name));
  assert.ok(receipt.cases.every(item => item.slint_scale === scale), run);
  return expected.map((item, index) => checkCase(run, receipt.cases[index], item, stage));
}

function checkPackage(directory, stage, expected) {
  const audit = json(join(directory, 'archive-audit.json'));
  assert.match(audit.sourceRevision, /^[\da-f]{40}$/);
  assert.equal(sha256(readFileSync(auditedArchivePath(directory, audit))), audit.sha256);
  const executableSha256 = sha256(readFileSync(join(directory, 'chrovelleaf-transfer.exe')));
  return {revision: audit.sourceRevision, archiveSha256: audit.sha256, executableSha256,
    cases: checkRun(directory, 'text-run', stage, expected, executableSha256, 1)};
}

function checkLegacy(directory) {
  const lines = (mode, role) => readLines(join(directory, 'legacy-run', `${mode}-${role}.log`));
  const outcomes = mode => lines(mode, 'source').filter(line => line.startsWith('ole-source-result:'));
  const drops = mode => lines(mode, 'target').filter(line => line.startsWith('target-drop:'));
  const enabled = outcomes('enabled');
  const disabled = outcomes('disabled');
  assert.deepEqual(enabled.slice(0, 2), ['ole-source-result:Copy', 'ole-source-result:Copy']);
  assert.equal(enabled.length, 3);
  assert.equal(disabled.length, 1);
  const rejectedSourceFeedback = [enabled[2], disabled[0]];
  assert.ok(rejectedSourceFeedback.every(line => ['ole-source-result:None', 'ole-source-result:Copy'].includes(line)));
  assert.deepEqual(drops('enabled'), [`target-drop:1:Copy:${files}`, `target-drop:0:Copy:${files}`]);
  assert.deepEqual(drops('disabled'), []);
  return {status: 'passed', rejectedSourceFeedback};
}

const [beforePath, afterPath, scaleOption, ...extra] = process.argv.slice(2);
assert.ok(beforePath && afterPath && (!scaleOption || scaleOption === '--scale2') && extra.length === 0,
  'Usage: node tools/compare-windows-incoming-text.mjs BASELINE CANDIDATE [--scale2]');
const before = resolve(beforePath);
const after = resolve(afterPath);
const result = {baseline: checkPackage(before, 'Baseline', baseline), candidate: checkPackage(after, 'Candidate', candidate)};
assert.notEqual(result.baseline.revision, result.candidate.revision);
assert.notEqual(result.baseline.executableSha256, result.candidate.executableSha256);
const legacyFileDrop = {baseline: checkLegacy(before), candidate: checkLegacy(after)};
assert.deepEqual(legacyFileDrop.baseline, legacyFileDrop.candidate);
if (scaleOption) {
  result.candidate.scale2 = checkRun(after, 'text-run-scale2', 'Candidate', candidate, result.candidate.executableSha256, 2);
}
console.log(JSON.stringify({...result, legacyFileDrop}, null, 2));
