import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const [nativeDirectory, browserDirectory, winitLog] = process.argv.slice(2);
assert(nativeDirectory && browserDirectory, 'Usage: node reference/compare-numberfield-mixed-focus.mjs <native> <browser> [winit-log]');
const browser = JSON.parse(await readFile(join(browserDirectory, 'browser-mixed-focus.json'), 'utf8'));
let matched = 0;
for (const [theme, outline] of [['light', '75,117,255'], ['dark', '64,105,253']]) {
  const text = await readFile(join(nativeDirectory, `native-mixed-${theme}.tsv`), 'utf8');
  const native = new Map(text.replace(/\r?\n$/, '').split(/\r?\n/).map(line => {
    const [scenario, state, active, ring, border, draft, changes] = line.split('\t');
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
}
console.log(`NumberField mixed focus: ${matched} matching states and two native forward-focus witnesses.`);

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
