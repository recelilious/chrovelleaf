// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {checkStockOutlineFixture, checkStockOutlineReceipt, checkStockWin32Input}
  from './numberfield-stock-outline-evidence.mjs';

const [, , root, ...extra] = process.argv;
assert(root && !extra.length, 'Pass one -ModifierReleaseOnly capture directory');
const read = async (...parts) => JSON.parse(await readFile(join(root, ...parts), 'utf8'));
const receipt = await read('receipt.json');
checkStockOutlineReceipt(receipt, false);
assert(receipt.completed && receipt.foregroundRestored && receipt.modifierReleaseOnly &&
  receipt.blankPointerOnly && receipt.reusedChromium === false);
assert.match(receipt.nativeSha256, /^[0-9a-f]{64}$/);

for (const [theme, channel] of [['light', 19], ['dark', 242]]) {
  const dir = 'native-' + theme;
  const browser = await read('chromium-' + theme, 'rows.json');
  const native = await read(dir, 'rows.json');
  for (const rows of [browser, native]) assert.equal(rows.length, 10);
  await checkStockOutlineFixture(join(root, dir), native[0].provider.process);
  checkStockWin32Input(await readFile(join(root, dir, 'winit.log'), 'utf8'), true);
  let index = 0;
  for (const [route, first, last] of [['arrow-first', 'ArrowLeft', 'Control'], ['control-first', 'Control', 'ArrowLeft']]) {
    const steps = [
      ['blur', 2, ['keydown:Tab', 'keyup:Tab']],
      ['click', 0, []],
      ['down', 0, ['keydown:Control', 'keydown:ArrowLeft']],
      ['first-up', 0, ['keyup:' + first]],
      ['last-up', last === 'ArrowLeft' ? 2 : 0, ['keyup:' + last]],
    ];
    for (const [phase, width, keys] of steps) {
      const label = route + '/' + phase;
      const expected = {focus: 'body', ring: width, border: [channel, channel, channel],
        draft: '3', value: 3, disabled: false, changes: []};
      for (const rows of [browser, native]) {
        const {state, provider, foreground, cursorOverFixture} = rows[index];
        assert.equal(rows[index].phase, label);
        assert(foreground && provider.enabled && provider.focused, label);
        assert.equal(provider.process, rows[0].provider.process, label);
        assert.equal(provider.role, rows === browser ? 'ControlType.Document' : 'ControlType.Window', label);
        if (phase === 'click') assert.equal(cursorOverFixture, true);
        for (const [key, value] of Object.entries(expected)) assert.deepEqual(state[key], value, label + ' ' + key);
      }
      const state = browser[index++].state;
      assert(state.documentFocused && state.browserFocusVisible === (width === 2));
      const events = state.browserFocusEvents;
      assert(events.every(event => event.trusted), label);
      assert.deepEqual(events.filter(e => e.type.startsWith('key')).map(e => e.type + ':' + e.key), keys, label);
      const mouse = events.filter(e => ['pointerdown', 'pointerup'].includes(e.type));
      assert.deepEqual(mouse.map(e => e.type), phase === 'click' ? ['pointerdown', 'pointerup'] : [], label);
      assert(mouse.every(e => e.pointerType === 'mouse' && e.button === 0 &&
        ['body', 'html', 'app', 'behavior'].includes(e.target)), label);
    }
  }
  console.log(theme, index, 'matched Ctrl+Left release observations');
}
