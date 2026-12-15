// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const routes = ['outside', 'outside-clear', 'outside-click'];
const phases = [
  'editor-click', 'label-click', 'increase-click', 'decrease-click',
  'tab-out', 'shift-tab-in', 'tab-in', 'window-blur', 'window-restore',
  ...routes.flatMap(route => [route + '-retained', route, route + '-notify'])
];
const sampleInput = phase => ['editor-click', 'label-click', 'increase-click', 'decrease-click', 'outside-click'].includes(phase)
  ? 'SendInput mouse' : ({
    'tab-out': 'SendInput Tab', 'shift-tab-in': 'SendInput Shift+Tab', 'tab-in': 'SendInput Tab',
    'window-blur': 'Win32 minimize', 'window-restore': 'Win32 restore'
  })[phase] ?? 'host';

function expectedFocus(phase) {
  if (!phase.startsWith('outside')) return phase === 'tab-out' ? 'after' : 'editor';
  if (phase.endsWith('-retained') || phase.startsWith('outside-clear')) return 'body';
  return 'after';
}

function checkBrowserEvents(phase, state, foreground, label) {
  assert.equal(state.documentFocused, foreground, label + ' document focus');
  const events = state.browserFocusEvents;
  assert(Array.isArray(events) && events.every(event => event.trusted === true), label + ' trusted DOM events');
  const seen = (type, key) => events.some(event => event.type === type && (key === undefined || event.key === key));
  const input = sampleInput(phase);
  if (input === 'SendInput mouse') assert(seen('pointerdown'), label + ' DOM pointer delivery');
  if (input.endsWith('Tab')) assert(seen('keydown', 'Tab') && seen('keyup', 'Tab'), label + ' DOM Tab delivery');
  if (input === 'SendInput Shift+Tab') assert(seen('keydown', 'Shift') && seen('keyup', 'Shift'), label + ' DOM Shift delivery');
  if (phase === 'window-blur' || phase === 'window-restore') {
    const type = phase === 'window-blur' ? 'blur' : 'focus';
    assert(events.some(event => event.type === type && event.target === 'window'), label + ' browser window ' + type);
    assert(!seen('keydown') && !seen('pointerdown'), label + ' window transition without fresh input');
  }
  if (phase === 'window-restore') assert.equal(state.browserFocusVisible, false, label + ' restored DOM focus-visible state');
}

const read = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
for (const out of process.argv.slice(2)) {
  const receipt = await read(join(out, 'receipt.json'));
  assert(receipt.completed && receipt.foregroundRestored && /^[0-9a-f]{64}$/.test(receipt.nativeSha256), 'Incomplete desktop receipt');
  assert(['stock', 'extended'].includes(receipt.profile), 'Unknown native runtime profile');
  const known = [];
  for (const theme of ['light', 'dark']) {
    const focusedBorder = theme === 'light' ? [19, 19, 19] : [242, 242, 242];
    const idleBorder = theme === 'light' ? [218, 218, 218] : [57, 57, 57];
    for (const endpoint of ['chromium', 'native']) {
      const rows = await read(join(out, endpoint + '-' + theme, 'rows.json'));
      assert.deepEqual(rows.map(row => row.phase), phases, endpoint + '/' + theme + ' sequence');
      for (const {phase, input, foreground, state, provider} of rows) {
        const label = [endpoint, theme, phase].join('/');
        const isBlur = phase === 'window-blur';
        const focus = expectedFocus(phase);
        assert.equal(input, sampleInput(phase), label + ' input route');
        assert.equal(foreground, !isBlur, label + ' foreground');
        if (endpoint === 'chromium') checkBrowserEvents(phase, state, foreground, label);
        assert.equal(state.focus, focus, label + ' local focus');
        const value = phase === 'increase-click' ? 5 : 3;
        assert.equal(state.draft, String(value), label + ' draft');
        if (endpoint === 'native') assert.equal(state.value, value, label + ' value');
        assert.deepEqual(state.changes,
          phase === 'increase-click' ? [5] : phase === 'decrease-click' ? [3] : [], label + ' callbacks');
        if (isBlur) {
          assert.equal(provider, null, label + ' foreground provider');
          assert.equal(state.ring, null, label + ' minimized frame');
          assert.equal(state.border, null, label + ' minimized border');
          continue;
        }
        const providerRole = focus === 'editor' ? 'Edit' : focus === 'after' ? 'Button' :
          endpoint === 'chromium' ? 'Document' : 'Window';
        assert.equal(provider?.role, 'ControlType.' + providerRole, label + ' provider role');
        assert.equal(provider?.focused, true, label + ' UIA focus');
        if (focus !== 'body') assert.equal(provider.name, focus === 'editor' ? 'Amount' : 'After amount', label + ' UIA name');
        const stale = endpoint === 'native' && receipt.profile === 'stock' && routes.includes(phase);
        const restored = endpoint === 'native' && phase === 'window-restore';
        const visible = phase === 'tab-in' || phase === 'shift-tab-in' || phase.endsWith('-retained') || stale || restored;
        assert.equal(state.ring, visible ? 2 : 0, label + ' outline width');
        assert.deepEqual(state.border, focus === 'editor' || phase.endsWith('-retained') || stale
          ? focusedBorder : idleBorder, label + ' painted border');
        if (stale || restored) known.push(theme + '/' + phase);
      }
    }
  }
  console.log(JSON.stringify({profile: receipt.profile, checkpoints: phases.length * 2, knownPaintDifferences: known}, null, 2));
}
assert(process.argv.length > 2, 'Pass a Windows focus evidence directory.');
