import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {headingId} from './component-index.mjs';
import {buildReleaseAcceptance, checkOpenIssues, renderReleaseAcceptance, verifyReference} from './release-acceptance.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const json = path => JSON.parse(read(path));
const plan = json('research/release-acceptance.json');
const index = buildReleaseAcceptance(root);
const records = index.families.flatMap(family => family.records);

test('the optional GitHub audit distinguishes closed issues, missing work and open PRs', () => {
  const sample = {openIssues: {9: 'Divider'}};
  const tasks = [{issue: 9}, {issue: 10}];
  const divider = {number: 9, state: 'open'};
  const other = {number: 10, state: 'open'};
  checkOpenIssues(sample, tasks, [divider, {...other, pull_request: {}}, {number: 12, state: 'open'}]);
  assert.throws(() => checkOpenIssues(sample, tasks, [{...divider, state: 'closed'}, other]),
    /No longer open: 9.*Missing scheduled issues: 10/);
  assert.throws(() => checkOpenIssues(sample, tasks, [{...divider, pull_request: {}}]), /No longer open: 9/);
  const orphan = structuredClone(plan);
  orphan.openIssues[99999] = 'Unreferenced task';
  assert.throws(() => buildReleaseAcceptance(root, orphan), /No acceptance check references issue #99999/);
});

test('control-specific issues only apply to the control that reproduced them', () => {
  const checks = index.families.flatMap(family => family.gaps);
  for (const [issue, name] of [
    [220, 'ActionBar'], [340, 'Switch'],
  ]) {
    assert.deepEqual(checks.filter(check => check.issues.includes(issue)).flatMap(check => check.entries), [name]);
  }
});

test('NumberField scopes held keys, editor restoration and projected blank presses to WSLg', () => {
  const checks = index.families.flatMap(family => family.gaps).filter(check => check.issues.includes(221));
  assert.deepEqual(checks.map(check => check.id), [
    'numberfield-provider-focus', 'numberfield-wslg-hold', 'numberfield-wslg-restore',
    'numberfield-wslg-blank-press', 'numberfield-stock-tab',
  ]);
  for (const check of checks) assert.deepEqual(check.entries, ['NumberField']);
  assert.deepEqual(checks[0].targets, plan.availableTargets);
  assert.deepEqual(checks[4].targets, plan.availableTargets);
  assert.equal(checks[4].source, 'docs/numberfield-stock-tab.md');
  for (const check of checks.slice(1, 4)) {
    assert.deepEqual(check.targets, ['linux-wslg-wayland', 'linux-wslg-xwayland']);
  }
  assert.equal(checks[2].source, 'docs/numberfield-wslg-restore.md');
  assert.equal(checks[3].source, 'docs/numberfield-stock-outline.md#wslg-results');
});

test('wrap follow-up stays scoped to DragPreview after the height correction', () => {
  const gap = index.families.flatMap(family => family.gaps).find(item => item.id === 'dragpreview-wrapped-height');
  assert.deepEqual(gap.entries, ['DragPreview']);
  assert.deepEqual(gap.issues, [39]);
  assert.deepEqual(gap.targets, plan.availableTargets);
});

test('ListView input and provider checks only cover the measured transports', () => {
  const checks = index.families.flatMap(family => family.gaps);
  const linux = ['listview-atspi-requests', 'listview-linux-row-focus', 'listview-atspi-tab-entry'];
  const native = ['listview-typeahead', 'listview-tab-entry', 'listview-checkbox-entry'];
  for (const id of [...linux, 'listview-windows-row-focus', ...native]) {
    assert.deepEqual(checks.find(gap => gap.id === id).entries, ['ListView']);
  }
  for (const id of linux) {
    assert.deepEqual(checks.find(gap => gap.id === id).targets, ['linux-wslg-wayland', 'linux-wslg-xwayland']);
  }
  assert.deepEqual(checks.find(gap => gap.id === 'listview-windows-row-focus').targets, ['windows-winit']);
  for (const id of native) {
    assert.deepEqual(checks.find(gap => gap.id === id).targets,
      ['windows-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland']);
  }
});

test('every scoped Slint import keeps the original verification and inherited research', () => {
  const matrix = new Map(json('research/coverage.json').records.map(record => [record.name, record]));
  const expected = json('research/exports.json').filter(entry => entry.kind === 'component-or-part').map(entry => entry.name).sort();
  assert.deepEqual(records.map(record => record.name).sort(), expected);
  for (const record of records) {
    const upstream = matrix.get(record.name);
    assert.deepEqual(record.verification, upstream.verification, record.name);
    assert.deepEqual(record.inheritedBehavior, upstream.inheritedBehavior, record.name);
    assert.ok(record.gaps.length, record.name);
  }
  const table = index.families.find(family => family.id === 'tables');
  const resize = table.gaps.find(gap => gap.id === 'table-resize');
  assert.deepEqual(resize.issues, [10]);
  assert.match(resize.observed, /tightened bounds/);
  const navigation = table.gaps.find(gap => gap.id === 'table-native-navigation');
  assert.deepEqual(navigation.issues, [10]);
  assert.equal(navigation.source, 'docs/table-cell-accessibility.md#verification');
  assert.deepEqual(resize.entries, ['TableView', 'TableHeader', 'Column']);
  assert.ok(!table.records.find(record => record.name === 'TreeView').gaps.includes(resize.id));
});

test('available-host checks stay separate from physical desktop work', () => {
  assert.deepEqual(index.availableTargets, ['windows-winit', 'linux-wslg-wayland', 'linux-wslg-xwayland']);
  assert.deepEqual(index.physicalTargets, ['macos-winit', 'linux-native-wayland', 'linux-native-x11']);
  for (const family of index.families) {
    for (const gap of family.gaps) assert.ok(gap.targets.every(target => index.availableTargets.includes(target)), gap.id);
  }
  for (const record of records) {
    const physicalTargets = index.physicalGaps.filter(gap => record.sharedGaps.includes(gap.id)).flatMap(gap => gap.targets);
    assert.deepEqual(physicalTargets.sort(), [...index.physicalTargets].sort(), record.name);
  }
});

test('generation is deterministic and every rendered evidence or gap link resolves', () => {
  const markdown = renderReleaseAcceptance(index);
  assert.equal(markdown, renderReleaseAcceptance(buildReleaseAcceptance(root)));
  assert.equal(markdown, read('docs/release-acceptance.md').replace(/\r\n/g, '\n'));
  const familyChecks = index.families.reduce((total, family) => total + family.gaps.length, 0);
  assert.ok(markdown.includes(index.count + ' pinned import names across ' + index.families.length + ' families'));
  assert.ok(markdown.includes(familyChecks + ' family checks and ' +
    (index.availableGaps.length + index.physicalGaps.length) + ' shared checks are reused'));
  const transfer = index.families.find(family => family.id === 'transfer');
  const x11 = transfer.gaps.find(gap => gap.id === 'x11-drag-source');
  assert.ok(markdown.includes('**Recorded evidence** ' + x11.observed + '\n\n' + x11.remaining));
  const headings = new Set([...markdown.matchAll(/^#{1,6} (.+)$/gm)].map(([, title]) => headingId(title)));
  for (const [, anchor] of markdown.matchAll(/\]\(#([\w-]+)\)/g)) assert.ok(headings.has(anchor), anchor);
  const references = new Set([...markdown.matchAll(/^\[(evidence-\d+)\]: (.+)$/gm)].map(([, key, path]) => {
    verifyReference(root, path.startsWith('../') ? path.slice(3) : 'docs/' + path);
    return key;
  }));
  for (const [, key] of markdown.matchAll(/\]\[(evidence-\d+)\]/g)) assert.ok(references.has(key), key);
});

test('rejects missing family work, out-of-family names and dead headings', () => {
  const noWork = structuredClone(plan);
  noWork.families.divider = [];
  assert.throws(() => buildReleaseAcceptance(root, noWork), /No remaining family check recorded for Divider/);

  const wrongName = structuredClone(plan);
  wrongName.families.divider[0].entries = ['Calendar'];
  assert.throws(() => buildReleaseAcceptance(root, wrongName), /Invalid public entries for acceptance gap/);

  const mixedHosts = structuredClone(plan);
  mixedHosts.shared[0].targets.push('macos-winit');
  assert.throws(() => buildReleaseAcceptance(root, mixedHosts), /available-host gaps and physical-host gaps distinct/);

  assert.throws(() => verifyReference(root, 'docs/divider.md#unknown-heading'), /Missing acceptance heading/);
});
