import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isMain} from '../tools/is-main.mjs';

const profiles = {
  'range-room-below': {height: 650, y: 48, space: true, placement: 'bottom'},
  'range-room-above': {height: 650, y: 530, space: true, placement: 'top'},
  'range-no-flip': {height: 650, y: 530, space: false, placement: 'bottom'},
  'range-overflow-below': {height: 360, y: 145, space: false, placement: 'bottom'},
  'range-overflow-above': {height: 375, y: 210, space: false, placement: 'top'},
  'single-overflow': {height: 360, y: 145, space: false, placement: 'bottom'},
};
const coordinates = rect => [rect.x, rect.y, rect.width, rect.height];
const validRect = rect => rect && coordinates(rect).every(Number.isFinite) && rect.width > 0 && rect.height > 0;
const contained = (part, panel) => validRect(part) && part.x >= panel.x && part.y >= panel.y
  && part.x + part.width <= panel.x + panel.width && part.y + part.height <= panel.y + panel.height;

function keys(record, expected, label) {
  assert.deepEqual(Object.keys(record).sort(), [...expected].sort(), label);
}

function compareGeometry(reference, tested, label, profile, names) {
  const {height, y, placement} = profile;
  assert.deepEqual(reference.viewport, [720, height], label + ' reference viewport');
  assert.deepEqual(reference.anchor, [32, y, 360, 32], label + ' reference anchor');
  assert.deepEqual(reference.clocks.map(field => field.name), names, label + ' Chromium clock order');
  assert.deepEqual(tested.clocks.map(field => field.name), names, label + ' native clock order');
  assert.deepEqual(tested.viewport, reference.viewport, `${label} viewport`);
  assert.deepEqual(coordinates(tested.anchor), reference.anchor, `${label} field-group anchor`);
  assert.equal(tested.open, reference.open, `${label} open`);
  assert.deepEqual(tested.value, reference.value, `${label} controlled value`);
  assert.equal(tested.calendarError, reference.calendarError, `${label} calendar error`);
  if (!reference.open) return;
  assert(validRect(tested.panel), label + ' native panel');
  for (const field of tested.clocks) {
    assert(field.rect === null || validRect(field.rect), label + ' clock bounds');
    assert(Number.isSafeInteger(field.focusPixels) && field.focusPixels >= 0, label + ' focus pixel count');
    assert(Number.isSafeInteger(field.darkPixels) && field.darkPixels >= 0, label + ' text pixel count');
    assert.equal(field.visible, Boolean(contained(field.rect, tested.panel)), `${label} ${field.name} visible bounds`);
  }
  assert.equal(reference.placement, placement, `${label} Chromium placement`);
  assert.equal(tested.placement, placement, `${label} native placement`);
  for (const [i, observed] of coordinates(tested.panel).entries()) {
    assert(Math.abs(observed - reference.panel[i]) <= 2, `${label} surface coordinate ${i}`);
  }
  const limit = {x: 12, y: 12, width: tested.viewport[0] - 24, height: tested.viewport[1] - 24};
  assert(contained(tested.panel, limit), `${label} surface must stay inside the window inset`);
  const gap = placement === 'top' ? tested.anchor.y - tested.panel.y - tested.panel.height
    : tested.panel.y - tested.anchor.y - tested.anchor.height;
  assert.equal(gap, 8, `${label} field gap`);
}

function clocksVisible(tested, label, wholeField) {
  for (const field of tested.clocks) {
    if (wholeField) assert(field.visible, `${label} ${field.name} labeled field`);
    assert(contained(field.hour, tested.panel) && contained(field.minute, tested.panel), `${label} ${field.name} segments`);
    assert(field.darkPixels > 25, `${label} ${field.name} rendered text`);
  }
}

function compareFocus(reference, tested, index, label) {
  assert.equal(reference.clocks[index].hit, true, label + ' Chromium focused clock hit');
  for (const [i, clock] of tested.clocks.entries()) {
    assert.equal(reference.clocks[i].focus, i === index, label + ' Chromium focus owner');
    assert.equal(clock.focusPixels > 15, i === index, label + ' painted native focus');
  }
  clocksVisible(tested, label, true);
}

// The browser fixture edits the start hour by +1, then the end hour by -1.
function expectedValue(range, phase, index) {
  const edited = phase === 'pointer' || phase === 'wheelUp';
  const start = edited ? '2024-02-28T10:30:00' : phase === 'error' ? '2024-02-28T09:29:00' : '2024-02-28T09:30:00';
  if (!range) return start;
  const endEdited = phase === 'wheelUp' || index === 1;
  return [start, endEdited ? '2024-02-29T16:45:00' : '2024-02-29T17:45:00'];
}

export function comparePickerViewport(browser, native) {
  assert.equal(browser.browser, '141.0.7390.37');
  assert.equal(browser.upstream.commit, '064154814f6de5cd96968947b982431f8e6ff605');
  assert.equal(native.scale, 1);
  assert.equal(browser.fixedTime, '2024-02-28T17:00:00Z');
  assert.equal(browser.timezoneId, 'America/New_York');
  assert.equal(native.backend, 'winit-software');
  keys(browser.traces, Object.keys(profiles), 'Chromium profiles');
  keys(native.traces, Object.keys(profiles), 'native profiles');
  const results = {};
  for (const [name, {space, placement}] of Object.entries(profiles)) {
    const ref = browser.traces[name];
    const actual = native.traces[name];
    const range = name.startsWith('range-');
    const names = range ? ['Start time', 'End time'] : ['Time'];
    const focusPhases = {firstTab: 0, ...(range ? {secondTab: 1, firstBacktab: 0} : {}), focusedError: 0, focusedRepair: 0};
    const pairPhases = ['opened', 'error', 'repair', ...Object.keys(focusPhases), 'closed', 'reopened', 'wheel', 'wheelUp'];
    for (const [side, profile] of [['native', actual], ['Chromium', ref]]) keys(profile, [...pairPhases, 'pointer'], `${name} ${side} phases`);
    for (const phase of pairPhases) {
      const label = `${name}.${phase}`;
      assert(actual[phase] && ref[phase], `${label} missing observation`);
      assert.equal(ref[phase].open, phase !== 'closed', label + ' Chromium visibility');
      assert.equal(ref[phase].calendarError, phase === 'error' || phase === 'focusedError', label + ' error state');
      compareGeometry(ref[phase], actual[phase], label, profiles[name], phase === 'closed' ? [] : names);
      assert.deepEqual(ref[phase].value, expectedValue(range, phase), label + ' fixture value');
      if (Object.hasOwn(focusPhases, phase)) {
        const i = focusPhases[phase];
        compareFocus(ref[phase], actual[phase], i, label);
      }
    }
    assert.equal(ref.closed.focus, 'trigger', `${name} browser focus restored`);
    assert(!actual.closed.open && actual.reopened.open, `${name} Return reopened the restored trigger`);
    for (const phase of ['opened', 'error', 'reopened']) {
      const view = actual[phase];
      if (space) clocksVisible(view, `${name}.${phase}`, true);
      else {
        assert(view.contentHeight > view.panel.height, `${name}.${phase} genuinely overflowed`);
        assert(view.clocks.every(clock => clock.rect === null), `${name}.${phase} clocks stayed below the viewport`);
        assert.equal(ref[phase].scroll.offset, 0, `${name}.${phase} Chromium top scroll`);
      }
    }
    assert(actual.error.contentHeight > actual.opened.contentHeight + 20, `${name} error reflow`);
    assert(Math.abs(actual.focusedRepair.contentHeight - actual.opened.contentHeight) <= 1, `${name} repaired height`);
    clocksVisible(actual.wheel, `${name} wheel down`, false);
    assert(ref.wheel.clocks.every(clock => clock.hit), `${name} Chromium wheel pointer targets`);
    if (!space) {
      assert(ref.wheel.scroll.offset > 0 && ref.wheelUp.scroll.offset === 0, `${name} Chromium wheel both directions`);
      assert(actual.wheelUp.clocks.every(clock => !clock.visible), `${name} native wheel can scroll away from focused clocks`);
    }
    assert.equal(ref.pointer.length, names.length, name + ' Chromium pointer count');
    assert.equal(actual.pointer.length, names.length, `${name} pointer count`);
    for (const [index, hit] of actual.pointer.entries()) {
      assert(hit, `${name} native pointer could not reach clock ${index}`);
      const label = name + '.pointer.' + index;
      const target = ref.pointer[index];
      assert.equal(target.open, true, label + ' stays open');
      compareGeometry(target, hit, label, profiles[name], names);
      compareFocus(target, hit, index, label);
      assert.deepEqual(hit.value, expectedValue(range, 'pointer', index), label + ' edited endpoint');
    }
    results[name] = {anchor: ref.opened.anchor, viewport: ref.opened.viewport, placement,
      heights: {browser: [ref.opened.panel[3], ref.error.panel[3]], native: [actual.opened.panel.height, actual.error.panel.height]},
      keyboard: Object.keys(focusPhases), wheelTargets: actual.pointer.length};
  }
  return {browser: browser.browser, platform: native.platform, backend: native.backend, profiles: results};
}

if (isMain(import.meta)) {
  const [browserDir, nativeDir, output, ...additionalNativeDirs] = process.argv.slice(2);
  assert(browserDir && nativeDir, 'Pass Chromium and native viewport captures and an optional report path.');
  const read = async dir => JSON.parse(await readFile(join(dir, 'picker-clock-viewport.json'), 'utf8'));
  const [browser, native] = await Promise.all([read(browserDir), read(nativeDir)]);
  for (const directory of additionalNativeDirs) {
    const part = await read(directory);
    assert.deepEqual([part.platform, part.backend, part.scale], [native.platform, native.backend, native.scale], directory);
    for (const [name, trace] of Object.entries(part.traces)) {
      assert.ok(!(name in native.traces), `Duplicate viewport profile ${name}`);
      native.traces[name] = trace;
    }
  }
  const report = JSON.stringify(comparePickerViewport(browser, native), null, 2) + '\n';
  if (output) await writeFile(output, report);
  else process.stdout.write(report);
}
