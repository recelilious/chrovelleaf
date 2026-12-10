import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [browserDir, nativeDir, output] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Pass Chromium and native viewport captures and an optional report path.');
const read = async dir => JSON.parse(await readFile(join(dir, 'picker-clock-viewport.json'), 'utf8'));
const [browser, native] = await Promise.all([read(browserDir), read(nativeDir)]);
assert.equal(browser.browser, '141.0.7390.37');
assert.equal(browser.upstream.commit, '064154814f6de5cd96968947b982431f8e6ff605');
assert.equal(native.scale, 1);

const profiles = {
  'range-room-below': {space: true, placement: 'bottom'},
  'range-room-above': {space: true, placement: 'top'},
  'range-no-flip': {space: false, placement: 'bottom'},
  'range-overflow-below': {space: false, placement: 'bottom'},
  'range-overflow-above': {space: false, placement: 'top'},
  'single-overflow': {space: false, placement: 'bottom'},
};
const coordinates = rect => [rect.x, rect.y, rect.width, rect.height];
const contained = (part, panel) => part && part.x >= panel.x && part.y >= panel.y
  && part.x + part.width <= panel.x + panel.width && part.y + part.height <= panel.y + panel.height;

function keys(record, expected, label) {
  assert.deepEqual(Object.keys(record).sort(), [...expected].sort(), label);
}

function compareGeometry(reference, tested, label, placement) {
  assert.deepEqual(tested.viewport, reference.viewport, `${label} viewport`);
  assert.deepEqual(coordinates(tested.anchor), reference.anchor, `${label} field-group anchor`);
  assert.equal(tested.open, reference.open, `${label} open`);
  assert.deepEqual(tested.value, reference.value, `${label} controlled value`);
  assert.equal(tested.calendarError, reference.calendarError, `${label} calendar error`);
  if (!reference.open) return;
  for (const field of tested.clocks) {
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

keys(browser.traces, Object.keys(profiles), 'Chromium profiles');
keys(native.traces, Object.keys(profiles), 'native profiles');
const results = {};
for (const [name, {space, placement}] of Object.entries(profiles)) {
  const ref = browser.traces[name];
  const actual = native.traces[name];
  const range = name.startsWith('range-');
  const focusPhases = {firstTab: 0, ...(range ? {secondTab: 1, firstBacktab: 0} : {}), focusedError: 0, focusedRepair: 0};
  const pairPhases = ['opened', 'error', 'repair', ...Object.keys(focusPhases), 'closed', 'reopened', 'wheel', 'wheelUp'];
  for (const [side, profile] of [['native', actual], ['Chromium', ref]]) keys(profile, [...pairPhases, 'pointer'], `${name} ${side} phases`);
  for (const phase of pairPhases) {
    const label = `${name}.${phase}`;
    assert(actual[phase] && ref[phase], `${label} missing observation`);
    compareGeometry(ref[phase], actual[phase], label, placement);
    assert.equal(actual[phase].clocks.length, ref[phase].open ? range ? 2 : 1 : 0, `${label} clock count`);
    if (Object.hasOwn(focusPhases, phase)) {
      const i = focusPhases[phase];
      assert(ref[phase].clocks[i].focus && ref[phase].clocks[i].hit, `${label} Chromium focused clock hit`);
      assert(actual[phase].clocks[i].focusPixels > 15, `${label} painted native focus`);
      clocksVisible(actual[phase], label, true);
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
  assert.equal(actual.opened.calendarError, false, `${name} initial calendar`);
  assert.equal(actual.error.calendarError, true, `${name} added calendar error`);
  assert.equal(actual.focusedError.calendarError, true, `${name} added error with clock focused`);
  assert.equal(actual.focusedRepair.calendarError, false, `${name} cleared error with clock focused`);
  assert(actual.error.contentHeight > actual.opened.contentHeight + 20, `${name} error reflow`);
  assert(Math.abs(actual.focusedRepair.contentHeight - actual.opened.contentHeight) <= 1, `${name} repaired height`);
  clocksVisible(actual.wheel, `${name} wheel down`, false);
  assert(ref.wheel.clocks.every(clock => clock.hit), `${name} Chromium wheel pointer targets`);
  if (!space) {
    assert(ref.wheel.scroll.offset > 0 && ref.wheelUp.scroll.offset === 0, `${name} Chromium wheel both directions`);
    assert(actual.wheelUp.clocks.every(clock => !clock.visible), `${name} native wheel can scroll away from focused clocks`);
  }
  assert.equal(actual.pointer.length, range ? 2 : 1, `${name} pointer count`);
  for (const [index, hit] of actual.pointer.entries()) {
    assert(hit, `${name} native pointer could not reach clock ${index}`);
    compareGeometry(ref.pointer[index], hit, `${name}.pointer.${index}`, placement);
    assert(hit.clocks[index].focusPixels > 15, `${name} pointer paints focus on clock ${index}`);
  }
  results[name] = {anchor: ref.opened.anchor, viewport: ref.opened.viewport, placement,
    heights: {browser: [ref.opened.panel[3], ref.error.panel[3]], native: [actual.opened.panel.height, actual.error.panel.height]},
    keyboard: Object.keys(focusPhases), wheelTargets: actual.pointer.length};
}

const report = JSON.stringify({browser: browser.browser, platform: native.platform, backend: native.backend, profiles: results}, null, 2) + '\n';
if (output) await writeFile(output, report);
else process.stdout.write(report);
