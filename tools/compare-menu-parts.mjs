import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const [browserDirectory, nativeDirectory, mode] = process.argv.slice(2);
assert(browserDirectory && nativeDirectory && (!mode || mode === '--print'),
  'Usage: node tools/compare-menu-parts.mjs <browser-artifacts> <native-artifacts> [--print]');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const browser = read(join(browserDirectory, 'observed.json'));
const native = read(join(nativeDirectory, 'observed.json'));
const {s2} = read(new URL('../research/upstreams.json', import.meta.url));
assert.deepEqual(browser.upstream, s2);
assert.equal(native.input, 'Slint WindowEvent');
assert(['winit/software', 'minimal/software'].includes(native.backend));

const visuals = ['MenuItem', 'MenuSection', 'PickerItem', 'PickerSection', 'ComboBoxItem', 'ComboBoxSection',
  'SubmenuTrigger.anchor', 'UnavailableMenuItemTrigger.anchor'];
const routes = {
  MenuTrigger: {opened: true, initial: 'edit', restored: 'actions'},
  SubmenuTrigger: {first: 'folder', second: 'local', innerReturn: 'folder', outerReturn: 'more'},
  ActionMenu: {opened: true, action: 'edit', restored: true},
  Autocomplete: {editorFocused: true, active: 'granite', action: 'granite'},
};
const unavailable = {explained: true, committed: false, dismissed: true};
const result = {};
for (const profile of ['light-fine', 'light-coarse', 'dark-fine', 'dark-coarse']) {
  const web = browser.profiles[profile]?.parts;
  const app = native.profiles[profile]?.parts;
  assert(web && app, `Missing part captures for ${profile}`);
  for (const [part, expected] of Object.entries(routes)) {
    assert.deepEqual(web[part], expected, `${profile} ${part} browser trace`);
    assert.deepEqual(app[part], expected, `${profile} ${part} native trace`);
  }
  for (const {child, ...trace} of [web.UnavailableMenuItemTrigger, app.UnavailableMenuItemTrigger]) {
    assert.equal(typeof child, 'string', `${profile} unavailable command child presentation`);
    assert.deepEqual(trace, unavailable, `${profile} unavailable command trace`);
  }
  for (const parts of [web, app]) {
    assert.equal(parts.PickerItem.selected, true, `${profile} selected Picker option`);
    assert.equal(parts.PickerItem.committed, 'maple');
    assert.equal(parts.ComboBoxItem.active, true, `${profile} active ComboBox option`);
    assert.equal(parts.ComboBoxItem.committed, 'maple');
  }
  const measurements = Object.fromEntries(visuals.map(part => {
    const {bounds, pixel} = web[part];
    const {bounds: nativeBounds, pixel: nativePixel, scale} = app[part];
    assert.equal(scale, 1);
    assert(bounds.height > 0 && nativeBounds[3] > 0, `${profile} ${part} height`);
    assert.equal(pixel[3], 255);
    assert.equal(nativePixel[3], 255);
    if (part.endsWith('Section')) {
      assert(web[part].ink > 8 && app[part].ink > 8, `${profile} ${part} painted heading`);
    }
    return [part, {
      height: [bounds.height, nativeBounds[3]],
      rgba: [pixel, nativePixel],
    }];
  }));
  result[profile] = {
    ...measurements,
    unavailableChild: [web.UnavailableMenuItemTrigger.child, app.UnavailableMenuItemTrigger.child],
  };
}

if (mode === '--print') {
  console.log(JSON.stringify(result, null, 2));
} else {
  assert.deepEqual(result, read(new URL('../research/menu-parts-comparison.json', import.meta.url)),
    'Expected exact part heights and sRGB byte samples for this locked profile');
  console.log(`Menu part reference comparison passed on ${native.platform}/${native.backend}.`);
}
