// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [browserPath, profile, ...captures] = process.argv.slice(2);
assert(browserPath && ['baseline', 'stock', 'baseline-extended', 'extended'].includes(profile) && captures.length,
  'Usage: compare-numberfield-retained-siblings.mjs <browser JSON> <baseline|stock|baseline-extended|extended> <capture directories>');
const read = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
const browser = await read(browserPath);
assert.equal(browser.reference.chromium, '141.0.7390.37');
assert.equal(browser.reference.commit, '064154814f6de5cd96968947b982431f8e6ff605');

const pointerPhases = ['retained', 'hover', 'press', 'release'];
const focusPhases = ['retained', 'accepted'];
const scenarios = {
  'plain-focus': {owner: 'sibling', phases: focusPhases, notify: true},
  'plain-click': {owner: 'sibling', phases: pointerPhases, notify: true},
  'plain-tab': {owner: 'sibling', phases: ['retained', 'press', 'release'], notify: true},
  'blank-click': {owner: 'body', phases: pointerPhases},
  'slider-focus': {owner: 'slider', phases: focusPhases},
  'slider-click': {owner: 'slider', phases: pointerPhases},
  'range-focus': {owner: 'lower', phases: focusPhases},
  'range-click': {owner: 'lower', phases: pointerPhases},
  redirect: {owner: 'editor', phases: focusPhases},
  clear: {owner: 'body', phases: focusPhases, notify: true},
};

const label = row => row.case + '/' + row.phase;
const expectedBrowser = Object.entries(scenarios).flatMap(([name, scenario]) =>
  scenario.phases.map(phase => ({case: name, phase, owner: scenario.owner})));
const expectedNative = Object.entries(scenarios).flatMap(([name, scenario]) =>
  [...scenario.phases, ...(scenario.notify ? ['notified'] : [])].map(phase => name + '/' + phase));
const comparisons = [];
const verified = new Set();
let archive;

for (const capture of captures) {
  const receipt = await read(join(capture, 'protocol-input.json'));
  const {protocol, theme} = receipt;
  const key = protocol + '/' + theme;
  assert(['wayland', 'x11'].includes(protocol) && ['light', 'dark'].includes(theme), key + ' receipt');
  assert(receipt.completed && receipt.exit_code === 0 && !verified.has(key), key + ' completed, unique capture');
  assert.equal(receipt.input_endpoint, 'Windows RAIL input through the projected WSLg server');
  assert(/^[0-9a-f]{64}$/.test(receipt.executable?.sha256), key + ' executable');
  assert(/^[0-9a-f]{64}$/.test(receipt.archive?.sha256) &&
    /^[0-9a-f]{40}$/.test(receipt.archive?.source_revision), key + ' archive');
  if (protocol === 'wayland') assert.equal(receipt.wayland_button_and_tab, true, key + ' delivery');
  else assert(receipt.xwayland && /^0x[0-9a-f]+$/.test(receipt.xid), key + ' drawable');
  if (archive) assert.deepEqual(archive, receipt.archive, key + ' package identity');
  else archive = receipt.archive;
  verified.add(key);

  const rows = await read(join(capture, 'retained-siblings.json'));
  const references = browser.rows.filter(row => row.theme === theme);
  assert.deepEqual(references.map(label), expectedBrowser.map(label), theme + ' browser order');
  assert.deepEqual(rows.map(label), expectedNative, key + ' native order');
  const focused = theme === 'light' ? [19, 19, 19] : [242, 242, 242];
  const idle = theme === 'light' ? [218, 218, 218] : [57, 57, 57];
  const known = [];
  const byPhase = new Map(references.map(row => [label(row), row]));
  for (const [index, reference] of references.entries()) {
    const context = theme + '/' + label(reference);
    const phase = reference.phase;
    const preFocus = phase === 'retained' || phase === 'hover';
    const blank = reference.case === 'blank-click';
    const redirect = reference.case === 'redirect';
    assert.equal(reference.owner, preFocus ? 'body' : expectedBrowser[index].owner, context + ' DOM owner');
    assert.equal(reference.ring, preFocus || redirect ? 2 : 0, context + ' browser outline');
    assert.deepEqual(reference.border, preFocus || blank || redirect ? focused : idle, context + ' browser border');
    assert.equal(reference.value, 3, context + ' browser value');
    assert.equal(reference.draft, '3', context + ' browser text');
    assert.deepEqual(reference.changes, [], context + ' browser callbacks');
    assert(reference.events.every(event => event.trusted === true), context + ' trusted DOM events');
    if (phase === 'press' || phase === 'release') {
      const tab = reference.case === 'plain-tab';
      const actual = tab ? (phase === 'press' ? 'keydown' : 'keyup') : 'pointer' + (phase === 'press' ? 'down' : 'up');
      assert(reference.events.some(event => event.type === actual && (!tab || event.key === 'Tab')),
        context + ' DOM input delivery');
    }
    if (reference.case === 'clear' || redirect) {
      if (phase === 'accepted') {
        assert.equal(reference.events.find(event => event.type === 'focus')?.owner, 'sibling',
          context + ' synchronous accepted focus');
      }
    }
  }

  for (const [index, row] of rows.entries()) {
    const context = key + '/' + label(row);
    assert.equal(row.theme, theme, context + ' native theme');
    assert.equal(row.value, 3, context + ' native value');
    assert.equal(row.draft, '3', context + ' native text');
    assert.equal(row.changes, 0, context + ' native callbacks');
    assert.equal(row.accepted, ['redirect', 'clear'].includes(row.case) && row.phase !== 'retained' ? 1 : 0,
      context + ' synchronous sibling callback count');
    if (row.phase === 'notified') {
      assert.equal(row.owner, rows[index - 1].owner, context + ' host reset preserves focus');
      assert.equal(row.ring, 0, context + ' host reset outline');
      assert.deepEqual(row.border, idle, context + ' host reset border');
      continue;
    }
    const reference = byPhase.get(label(row));
    const active = row.phase !== 'retained' && row.phase !== 'hover';
    const tabOwner = active && row.case === 'plain-tab' && profile !== 'extended';
    const blank = active && row.case === 'blank-click';
    const plain = active && (profile === 'baseline' || profile === 'stock') &&
      (row.case.startsWith('plain-') || row.case === 'clear');
    const numeric = active && profile === 'baseline' && /^(slider|range)-/.test(row.case);
    const expectsRetainedPaint = blank || plain || numeric;
    assert.equal(row.owner, tabOwner ? 'before' : reference.owner, context + ' native owner');
    assert.equal(row.ring, expectsRetainedPaint ? 2 : reference.ring, context + ' native outline');
    assert.deepEqual(row.border, expectsRetainedPaint ? focused : reference.border, context + ' native border');
    if (tabOwner || expectsRetainedPaint) {
      known.push({checkpoint: label(row), ...(row.owner !== reference.owner ? {owner: row.owner} : {}),
        ...(row.ring !== reference.ring ? {outline: row.ring} : {}),
        ...(row.border.some((value, channel) => value !== reference.border[channel]) ? {border: row.border} : {})});
    }
  }
  comparisons.push({route: key, checks: rows.length, browserCheckpoints: references.length,
    executable: receipt.executable, known});
}

console.log(JSON.stringify({profile, archive, comparisons}, null, 2));
