import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const args = process.argv.slice(2);
const automaticOutsideFocus = args.includes('--automatic-outside-focus');
const [nativeDirectory, browserDirectory, winitLog] = args.filter(arg => arg !== '--automatic-outside-focus');
assert(nativeDirectory && browserDirectory,
  'Usage: node reference/compare-numberfield-mixed-focus.mjs <native> <browser> [winit-log] [--automatic-outside-focus]');
const browser = JSON.parse(await readFile(join(browserDirectory, 'browser-mixed-focus.json'), 'utf8'));
const mixedScenarios = ['editor-entry', 'stepper-entry', 'editor-first', 'outside-reset',
  'explicit-blur', 'editor-draft', 'stepper-draft'];
const mixedStates = ['before-disable', 'disabled', 'focus-while-disabled', 'reenabled', 'outside-focus'];
const lifecycleSchedule = {
  'retained-reentry': ['increase', 'editor', 'disable', 'enable', 'editor', 'disable', 'enable',
    'editor', 'blur', 'editor', 'disable'],
  'peer-reset': ['increase', 'editor', 'disable', 'enable', 'peer', 'editor', 'disable', 'enable',
    'peer', 'peer-increase', 'peer', 'disable-peer', 'enable-peer', 'editor'],
  'pointer-transfer': ['pointer', 'increase', 'editor', 'disable', 'enable', 'outside'],
  'stepper-only': ['increase', 'disable', 'enable'],
  'disable-after-editor-stepper': ['editor', 'increase', 'disable', 'enable'],
  'outside-signal': ['increase', 'editor', 'disable', 'enable', 'outside-unreported', 'notify'],
  'outside-and-clear': ['increase', 'editor', 'disable', 'enable', 'outside-and-clear', 'notify']
};
if (automaticOutsideFocus) {
  assert(browser.paintLifecycle, 'Strict outside-focus comparison requires Chromium paintLifecycle evidence');
  assert.deepEqual(Object.keys(browser.paintLifecycle), ['light', 'dark'], 'Chromium paintLifecycle themes');
  for (const theme of ['light', 'dark']) {
    assert.deepEqual(Object.keys(browser[theme]), mixedScenarios, `${theme} Chromium mixed focus scenarios`);
    for (const scenario of mixedScenarios) {
      assert.deepEqual(Object.keys(browser[theme][scenario]), mixedStates, `${theme} ${scenario} Chromium mixed state order`);
    }
    const lifecycle = browser.paintLifecycle[theme];
    assert.deepEqual(Object.keys(lifecycle), Object.keys(lifecycleSchedule),
      `${theme} Chromium paint lifecycle scenarios`);
    for (const [scenario, actions] of Object.entries(lifecycleSchedule)) {
      assert.deepEqual(lifecycle[scenario].map(frame => frame.action), actions,
        `${theme} ${scenario} Chromium paint lifecycle action order`);
    }
  }
}

let matched = 0;
let lifecycleStates = 0;
let standaloneOutsideWitnesses = 0;
let nativeStepperFocusDifferences = 0;
for (const [theme, outline, focusedBorder, idleBorder] of [
  ['light', '75,117,255', '19,19,19', '218,218,218'],
  ['dark', '64,105,253', '242,242,242', '57,57,57']
]) {
  const text = await readFile(join(nativeDirectory, `native-mixed-${theme}.tsv`), 'utf8');
  const mixedRows = text.replace(/\r?\n$/, '').split(/\r?\n/).map(line => line.split('\t'));
  if (automaticOutsideFocus) {
    const order = mixedScenarios.flatMap(scenario => mixedStates.map(state => [scenario, state]));
    order.push(['slint-forward-focus', 'focus-while-disabled']);
    assert.deepEqual(mixedRows.map(row => row.slice(0, 2)), order, `${theme} native mixed row order`);
  }
  const native = new Map(mixedRows.map(([scenario, state, active, ring, border, draft, changes]) => {
    return [`${scenario}/${state}`, {active, ring: Number(ring), border, draft, changes: Number(changes)}];
  }));
  for (const [scenario, states] of Object.entries(browser[theme])) {
    for (const [state, expected] of Object.entries(states)) {
      const key = `${scenario}/${state}`;
      const label = `${theme} ${key}`;
      const actual = native.get(key);
      assert(actual, label);
      native.delete(key);
      assert.deepEqual([actual.active, actual.draft, actual.changes],
        [expected.active, expected.draft, expected.changes.length], label);
      const browserStroke = expected.pixels.flatMap((pixel, index) => pixel.join() === outline ? [index] : []);
      assert.deepEqual(browserStroke, expected.outline ? [1, 2] : [], `${label} Chromium pixels`);
      assert.equal(expected.border, `rgb(${expected.pixels[5].join(', ')})`, `${label} Chromium border pixel`);
      assert.equal(actual.ring, browserStroke.length, `${label} native outline width`);
      assert.equal(actual.border, expected.pixels[5].join(), `${label} native border`);
      matched++;
    }
  }
  assert.deepEqual([...native.keys()], ['slint-forward-focus/focus-while-disabled']);
  const forwardFocus = native.get('slint-forward-focus/focus-while-disabled');
  assert.deepEqual([forwardFocus.active, forwardFocus.ring, forwardFocus.draft, forwardFocus.changes],
    ['other-editor', 0, '3', 0], `${theme} Slint forwarded focus limitation`);

  if (!browser.paintLifecycle) continue;
  const lifecycleText = await readFile(join(nativeDirectory, `native-paint-lifecycle-${theme}.tsv`), 'utf8');
  const lifecycle = lifecycleText.trimEnd().split(/\r?\n/).map(line => line.split('\t'));
  if (automaticOutsideFocus) {
    assert.equal(lifecycle.length, 50, `${theme} native paint lifecycle must contain 50 frames`);
  }
  let index = 0;
  for (const [scenario, states] of Object.entries(browser.paintLifecycle[theme])) {
    let previousPaint;
    for (const expected of states) {
      const label = `${theme} ${scenario}/${expected.action} at row ${index}`;
      const [nativeScenario, action, active, mainRing, mainBorder, peerRing, peerBorder] = lifecycle[index++];
      assert.deepEqual([nativeScenario, action], [scenario, expected.action], label);
      const nativePaint = [Number(mainRing), mainBorder, Number(peerRing), peerBorder];
      const expectedPaint = [expected.amount, expected.peer].flatMap(field => {
        const stroke = field.pixels.flatMap((pixel, column) => pixel.join() === outline ? [column] : []);
        assert.deepEqual(stroke, stroke.length ? [1, 2] : [], `${label} Chromium outline`);
        return [stroke.length, field.pixels[5].join()];
      });
      const owners = {
        input: expected.amount.focused ? 'editor' : 'peer',
        div: expected.amount.focused ? 'increase' : 'peer-increase',
        button: 'after',
        before: 'before',
        body: 'body'
      };
      if (automaticOutsideFocus && ['outside-signal', 'outside-and-clear'].includes(scenario)
          && ['enable', 'outside-unreported', 'outside-and-clear', 'notify'].includes(action)) {
        const retained = action === 'enable';
        const expectedOwner = !retained && scenario === 'outside-signal' ? 'after' : 'body';
        assert.deepEqual([owners[expected.active], expected.amount.focused, expected.peer.focused, expected.amount.armed],
          [expectedOwner, false, false, retained], `${label} Chromium outside-focus witness`);
        assert.deepEqual(expectedPaint, [retained ? 2 : 0, retained ? focusedBorder : idleBorder, 0, idleBorder],
          `${label} Chromium retained paint transition`);
      }
      const nativeClearsStepper = ['stepper-only', 'disable-after-editor-stepper'].includes(scenario)
        && ['disable', 'enable'].includes(action);
      if (nativeClearsStepper) {
        assert.deepEqual([owners[expected.active], active], ['increase', 'body'], `${label} disabled stepper focus`);
        nativeStepperFocusDifferences++;
      } else {
        assert.equal(active, owners[expected.active], `${label} focus owner`);
      }
      if (!automaticOutsideFocus && ['outside-unreported', 'outside-and-clear'].includes(action)) {
        assert.equal(expectedPaint[0], 0, `${label} Chromium clears on outside focus`);
        assert.equal(nativePaint[0], 2, `${label} standalone paint remains`);
        assert.deepEqual(nativePaint, previousPaint, `${label} no local focus signal on an unrelated sibling`);
        standaloneOutsideWitnesses++;
      } else {
        assert.deepEqual(nativePaint, expectedPaint, `${label} NumberField and peer paint`);
        lifecycleStates++;
      }
      previousPaint = nativePaint;
    }
  }
  assert.equal(index, lifecycle.length, `${theme} lifecycle row count`);
}
if (automaticOutsideFocus) {
  assert.deepEqual([matched, lifecycleStates, standaloneOutsideWitnesses, nativeStepperFocusDifferences],
    [70, 100, 0, 8], 'Strict outside-focus comparison totals');
}
console.log(`NumberField mixed focus: ${matched} matching states and two native forward-focus witnesses.`);
if (browser.paintLifecycle) {
  console.log(`NumberField paint lifecycle: ${lifecycleStates} matching frames, ${standaloneOutsideWitnesses} standalone outside-focus witnesses, ${nativeStepperFocusDifferences} native stepper focus differences.`);
}

if (winitLog) {
  const native = (await readFile(winitLog, 'utf8')).split(/\r?\n/);
  const outline = ['rgb(75, 117, 255)', '2px', '2px'];
  const observations = [
    ['keyboardEntry', 3, 'Keyboard', outline],
    ['pointerWhileFocused', 4, 'Pointer', outline],
    ['pointerEntry', 6, 'Pointer', null],
    ['keyboardReturn', 9, 'Keyboard', outline]
  ];
  for (const [state, id, modality, expected] of observations) {
    const [editor, sibling, stroke] = browser.sibling[state];
    assert.deepEqual(stroke, expected, `Chromium outline for ${state}`);
    const actual = native.find(line => line.startsWith(`sample ${id} `));
    assert.equal(actual, `sample ${id} ${modality} ${editor} ${sibling} ${stroke ? 2 : 0}`, state);
  }
  console.log('NumberField winit: four plain-sibling states match Chromium focus and outline.');
}
