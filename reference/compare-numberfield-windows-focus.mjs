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

function restorePhases() {
  return [
    {route: 'keyboard-inside', point: 'inside', entry: 'Tab', restoredRing: 0, after: 'after'},
    {route: 'keyboard-outside', point: 'outside', entry: 'Tab', restoredRing: 2, after: 'before'},
    {route: 'pointer', point: 'inside', entry: 'mouse', restoredRing: 0, after: 'after'},
    {route: 'pointer-then-keyboard-outside', point: 'outside', entry: 'mouse', restoredRing: 2, after: 'after', caret: true},
  ].flatMap(({route, point, entry, restoredRing, after, caret}) => {
    const key = name => 'SendInput ' + name;
    const out = after === 'before' ? 'Shift+Tab' : 'Tab';
    const back = after === 'before' ? 'Tab' : 'Shift+Tab';
    return [
      {phase: 'entry', input: key(entry), ring: entry === 'Tab' ? 2 : 0},
      ...(caret ? [{phase: 'keyboard', input: key('Left'), ring: 0}] : []),
      {phase: 'blur', input: 'Win32 minimize', ring: null},
      {phase: 'restore', input: 'Win32 restore', ring: restoredRing},
      {phase: 'left', input: key('Left'), ring: restoredRing},
      {phase: 'tab-out', input: key(out), ring: 0, focus: after},
      {phase: 'tab-back', input: key(back), ring: 2},
      {phase: 'click', input: key('mouse'), ring: 0},
      {phase: 'escape', input: key('Escape'), ring: 2},
      {phase: 'step', input: key('Up'), ring: 2, value: 5},
    ].map(frame => ({route, point, ...frame, phase: route + '/' + frame.phase}));
  });
}

async function compareRestore(out, receipt) {
  const expected = restorePhases();
  const remaining = [];
  for (const theme of ['light', 'dark']) {
    if (receipt.windowInput) {
      const trace = await readFile(join(out, 'native-' + theme, 'winit.log'), 'utf8');
      const activations = trace.match(/^Focused\((?:false|true)\) \w+$/gm) ?? [];
      const restores = activations.slice(activations.findIndex(line => line.startsWith('Focused(false)')));
      assert.deepEqual(restores, ['Pointer', 'Keyboard', 'Pointer', 'Keyboard'].flatMap((modality, index) => [
        'Focused(false) ' + (index === 2 ? 'Pointer' : 'Keyboard'),
        'Focused(true) ' + modality,
      ]), theme + ' winit deactivation and restore modality');
    }
    const focusedBorder = theme === 'light' ? [19, 19, 19] : [242, 242, 242];
    const idleBorder = theme === 'light' ? [218, 218, 218] : [57, 57, 57];
    for (const endpoint of ['chromium', 'native']) {
      const rows = await read(join(out, endpoint + '-' + theme, 'rows.json'));
      assert.deepEqual(rows.map(row => row.phase), expected.map(frame => frame.phase.replace('/', '-')), `${endpoint}/${theme} restore sequence`);
      for (const [index, frame] of expected.entries()) {
        const {input, foreground, cursorOverFixture, state, provider} = rows[index];
        const label = `${endpoint}/${theme}/${frame.phase}`;
        const focus = frame.focus ?? 'editor';
        const value = frame.value ?? 3;
        const inactive = frame.ring === null;
        const restoring = frame.phase.endsWith('/restore');
        assert.equal(input, frame.input, label + ' input route');
        assert.equal(foreground, !inactive, label + ' foreground');
        assert.equal(state.focus, focus, label + ' local focus');
        assert.equal(state.draft, String(value), label + ' draft');
        assert.deepEqual(state.changes, frame.value ? [value] : [], label + ' callbacks');
        if (endpoint === 'native') assert.equal(state.value, value, label + ' value');
        if (restoring) assert.equal(cursorOverFixture, frame.point === 'inside', label + ' mouse hit window');
        if (endpoint === 'chromium') {
          assert.equal(state.documentFocused, foreground, label + ' document focus');
          const events = state.browserFocusEvents;
          assert(Array.isArray(events) && events.every(event => event.trusted), label + ' trusted DOM events');
          if (restoring || inactive) {
            const type = inactive ? 'blur' : 'focus';
            assert(events.some(event => event.type === type && event.target === 'window'), label + ' window ' + type);
            assert(!events.some(event => event.type === 'keydown' || event.type === 'pointerdown'), label + ' window transition without fresh input');
          }
          if (restoring) {
            assert.equal(events.some(event => event.type === 'pointermove'), frame.point === 'inside', label + ' pointer delivery');
            assert.equal(state.browserFocusVisible, frame.ring === 2, label + ' DOM focus-visible state');
          }
          if (input === 'SendInput mouse') {
            assert(events.some(event => event.type === 'pointerdown'), label + ' DOM mouse delivery');
          } else if (input.startsWith('SendInput')) {
            const key = input.replace('SendInput ', '').replace('Shift+', '');
            const browserKey = key === 'Left' || key === 'Up' ? 'Arrow' + key : key;
            for (const type of ['keydown', 'keyup']) {
              assert(events.some(event => event.type === type && event.key === browserKey), label + ' DOM ' + type);
              if (input.includes('Shift')) assert(events.some(event => event.type === type && event.key === 'Shift'), label + ' DOM Shift ' + type);
            }
          }
        }
        if (inactive) {
          assert.equal(provider, null, label + ' inactive provider');
          assert.equal(state.ring, null, label + ' minimized frame');
          assert.equal(state.border, null, label + ' minimized border');
          continue;
        }
        assert.equal(provider?.role, 'ControlType.' + (focus === 'editor' ? 'Edit' : 'Button'), label + ' UIA role');
        assert.equal(provider?.name, {editor: 'Amount', before: 'Before', after: 'After amount'}[focus], label + ' UIA name');
        assert.equal(provider?.focused && provider?.enabled, true, label + ' UIA focus and enabled state');
        const noHost = endpoint === 'native' && !receipt.windowInput && frame.route === 'keyboard-inside'
          && (restoring || frame.phase.endsWith('/left'));
        assert.equal(state.ring, noHost ? 2 : frame.ring, label + ' outline width');
        assert.deepEqual(state.border, focus === 'editor' ? focusedBorder : idleBorder, label + ' painted border');
        if (noHost) remaining.push(theme + '/' + frame.phase);
      }
    }
  }
  return {profile: receipt.profile, windowInput: receipt.windowInput, checkpoints: expected.length * 2, knownPaintDifferences: remaining};
}

const read = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
for (const out of process.argv.slice(2)) {
  const receipt = await read(join(out, 'receipt.json'));
  assert(receipt.completed && receipt.foregroundRestored && /^[0-9a-f]{64}$/.test(receipt.nativeSha256), 'Incomplete desktop receipt');
  assert(['stock', 'extended'].includes(receipt.profile), 'Unknown native runtime profile');
  if (receipt.restoreOnly) {
    assert.equal(typeof receipt.windowInput, 'boolean', 'Missing window input profile');
    console.log(JSON.stringify(await compareRestore(out, receipt), null, 2));
    continue;
  }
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
        const restored = endpoint === 'native' && phase === 'window-restore' && !receipt.windowInput;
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
