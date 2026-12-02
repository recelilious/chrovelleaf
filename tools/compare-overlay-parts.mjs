// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const profile = {width: 640, height: 440, dpr: 1, font: 'Arial', theme: 'light', reducedMotion: true, input: 'keyboard'};
const platforms = [['windows', 'Windows/winit'], ['wayland', 'WSLg Wayland'], ['x11', 'WSLg XWayland']];
const cases = {
  // Step, open and visible, focus, callback history, native owner changes (container only).
  'dialog-container': [
    ['before', false, 'before', '', ''],
    ['origin', false, 'origin', '', ''],
    ['child-presented', true, 'done', '', 'open'],
    ['child-dismissed', false, 'origin', 'dismiss', 'open,close'],
    ['child-presented-again', true, 'done', 'dismiss', 'open,close,open'],
    ['host-removed-child', false, 'origin', 'dismiss', 'open,close,open']
  ],
  'dialog-trigger': [
    ['before', false, 'before', ''],
    ['origin', false, 'origin', ''],
    ['activated', true, 'dialog', 'open'],
    ['escape', false, 'origin', 'open,close']
  ],
  'tooltip-trigger': [
    ['before', false, 'before', ''],
    ['keyboard-focus', true, 'origin', 'open'],
    ['escape', false, 'origin', 'open,close'],
    ['leave-after-escape', false, 'after', 'open,close'],
    ['keyboard-refocus', true, 'origin', 'open,close,open'],
    ['blur', false, 'after', 'open,close,open,close']
  ]
};
const list = text => text ? text.split(',') : [];
const expected = Object.entries(cases).flatMap(([part, steps]) =>
  steps.map(([step, open, focus, events]) => ({
    part, step, open, visible: open, focus, pressed: false, events: list(events)
  })));
const expectedContainerChanges = Object.values(cases).flat().map(row => list(row[4]));
const readJSON = async path => JSON.parse(await readFile(path, 'utf8'));

function verifyRows(label, rows, baseline) {
  assert.equal(rows.length, baseline.length, label + ' row count');
  for (const [index, row] of baseline.entries()) {
    assert.deepEqual(rows[index], row, `${label} ${row.part}/${row.step}`);
  }
}

function boolean(value) {
  assert.ok(value === 'true' || value === 'false', 'expected a literal boolean in native TSV');
  return value === 'true';
}

async function readNative(path, target) {
  const [header, ...lines] = (await readFile(path, 'utf8')).replace(/\r?\n$/, '').split(/\r?\n/);
  assert.equal(header, `overlay-parts-v1\t${target}\t640\t440\t1\tArial\tlight\treduce\tkeyboard`, path + ' target and profile');
  const changes = [];
  const rows = lines.map(line => {
    const fields = line.split('\t');
    assert.equal(fields.length, 8, path + ' malformed row');
    const [part, step, open, visible, focus, pressed, events, own] = fields;
    changes.push(list(own));
    return {part, step, open: boolean(open), visible: boolean(visible), focus, pressed: boolean(pressed), events: list(events)};
  });
  return {rows, changes};
}

function verifyNative(label, trace, browser) {
  verifyRows(label, trace.rows, browser);
  assert.deepEqual(trace.changes, expectedContainerChanges, label + ' native container open-changed history');
}

function rejectBadEvidence(trace, baseline) {
  const badDismissal = structuredClone(trace);
  badDismissal.rows.find(row => row.step === 'host-removed-child').events.push('dismiss');
  assert.throws(() => verifyNative('probe', badDismissal, baseline), /dialog-container\/host-removed-child/);

  const retainedPress = structuredClone(trace);
  retainedPress.rows.find(row => row.step === 'activated').pressed = true;
  assert.throws(() => verifyNative('probe', retainedPress, baseline), /dialog-trigger\/activated/);

  const missingBlur = structuredClone(trace);
  missingBlur.rows.find(row => row.step === 'blur').events.pop();
  assert.throws(() => verifyNative('probe', missingBlur, baseline), /tooltip-trigger\/blur/);

  const silentOwnerChange = structuredClone(trace);
  silentOwnerChange.changes[5].push('close');
  assert.throws(() => verifyNative('probe', silentOwnerChange, baseline), /native container open-changed history/);

  console.log('Rejection probes passed: extra dismiss, retained press, omitted blur callback, extra owner change.');
}

const [browserPath, ...nativePaths] = process.argv.slice(2);
assert.ok(browserPath && nativePaths.length === 3,
  'Usage: node tools/compare-overlay-parts.mjs <browser.json> <windows.tsv> <wayland.tsv> <x11.tsv>');
const browser = await readJSON(browserPath);
const {s2} = await readJSON(new URL('../research/upstreams.json', import.meta.url));
const {packages} = await readJSON(new URL('../reference/package-lock.json', import.meta.url));
assert.deepEqual(browser.profile, profile);
assert.deepEqual(browser.upstream[s2.name], {version: s2.version, commit: s2.commit});
assert.equal(browser.integrity, s2.integrity);
for (const [name, commit] of [
  ['react-aria-components', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-aria', '740c6c5c4a717ca8c82fc4d15d199f6166cd42dc'],
  ['react-stately', '1abc52dd5ad238143f168912963ff3ad932547a4']
]) {
  assert.deepEqual(browser.upstream[name], {version: packages['node_modules/' + name].version, commit});
}
assert.equal(browser.playwright, packages['node_modules/playwright-core'].version);
assert.match(browser.browser, /^\d+\.\d+\.\d+\.\d+$/);
verifyRows('Pinned browser', browser.rows, expected);
const traces = await Promise.all(nativePaths.map((path, index) => readNative(path, platforms[index][0])));
for (const [index, trace] of traces.entries()) {
  const [, platform] = platforms[index];
  verifyNative(platform, trace, browser.rows);
  console.log(`${platform}: ${trace.rows.length}/${expected.length} states match Chromium ${browser.browser}`);
}
rejectBadEvidence(traces[0], browser.rows);
