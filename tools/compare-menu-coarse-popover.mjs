// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const plan = JSON.parse(readFileSync(new URL('../examples/menus-consumer/src/menu-coarse-cases.json', import.meta.url)));
const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url)));
const stages = [
  {panels:1, open:true}, {panels:2}, {panels:2}, {panels:0, open:false, action:'pdf'},
  {panels:1, open:true}, {panels:0, open:false, action:'export'}, {panels:1, open:true},
  {panels:0, open:false},
];

const key = ({width, height, edge, control}) => width + 'x' + height + '/' + edge + '/' + control;
const near = (actual, expected, message) => assert(Math.abs(actual - expected) <= 1, message +
  ' (got ' + actual + ', expected ' + expected + ')');

export function verifyTouchInput(input, source, phase) {
  if (source === 'browser') {
    assert.deepEqual(input, [{type:'pointer' + phase, source:'touch'}], 'Chromium touch input');
  } else if (source === 'directed-touch') {
    assert.deepEqual(input, [{layer:'slint', type:phase, source:'directed-touch'}], 'Slint-directed touch input');
  } else {
    assert.equal(source, 'windows-touch', 'Expected a known input source');
    const winit = input.filter(event => event.layer === 'winit' && ['down', 'up', 'cancel'].includes(event.type));
    assert.equal(winit.length, 1, 'One winit contact edge and no promoted mouse edge');
    assert.equal(winit[0].source, 'touch', 'winit must receive touch');
    assert.equal(winit[0].type, phase);
    assert(Number.isInteger(winit[0].id), 'winit touch contact identity');
    assert(input.some(event => event.layer === 'win32' &&
      (event.type === 'pointer-' + phase || event.type === 'touch-message') &&
      event.device === 4 && event.origin === 2), 'Win32 injected touch delivery');
    return winit[0].id;
  }
}

function checkBounds(rect, width, height, description) {
  const {x, y, width:w, height:h} = rect;
  assert([x, y, w, h].every(Number.isFinite), description + ' has finite bounds');
  assert(x >= 0 && y >= 0 && x + w <= width && y + h <= height, description + ' stays inside the viewport');
  assert(w > 0 && w < width - 20 && h > 0 && h < height / 2, description + ' is a compact popover');
}

function checkPanels(up, profile, openingAnchor) {
  const {anchor, panels, rows} = up;
  const {width, height, edge} = profile;
  if (panels.length === 0) return;
  const root = panels[0].bounds;
  checkBounds(root, width, height, 'root panel');
  near(root.x, anchor.x, 'root starts at its trigger');
  near(root.width, 114, 'reference-sized root width');
  near(root.height, 96, 'two coarse rows and panel padding');
  near(edge === 'top' ? root.y - anchor.y - anchor.height : anchor.y - root.y - root.height,
    8, 'root flips above the bottom trigger with an 8 px gap');
  if (panels.length === 1) return;
  const child = panels[1].bounds;
  checkBounds(child, width, height, 'child panel');
  const branch = rows.find(row => row.name === 'More');
  assert.equal(branch?.enabled, true, 'submenu branch is enabled');
  // The browser positions from the pressed branch frame before its scale feedback clears.
  const more = openingAnchor ?? branch.bounds;
  near(child.x, more.x + more.width - 2, 'submenu opens at the trailing edge of its branch');
  near(child.y, more.y - 8, 'submenu cross offset');
  near(child.height, 96, 'submenu coarse height');
  assert.equal(rows.find(row => row.name === 'SVG')?.enabled, false, 'disabled child remains exposed and disabled');
  assert.equal(rows.find(row => row.name === 'PDF')?.enabled, true, 'enabled child remains exposed and enabled');
}

export function verifyProfile(profile, source) {
  const {width, height, edge, control, environment, steps} = profile;
  assert.deepEqual(environment.viewport, [width, height], 'actual viewport size');
  assert.equal(environment.coarse, true, 'coarse viewport');
  assert.equal(environment.dpr, 1, 'scale factor');
  if (source === 'browser') assert(environment.touchPoints > 0, 'Chromium touch context');
  assert.deepEqual(steps.map(step => step.tap), plan.taps, 'complete touch route');
  const events = [];
  let panels = 0;
  let promotedMouse = 0;
  let openingAnchor;
  for (const [index, {tap, holdMs, down, up}] of steps.entries()) {
    const stage = stages[index];
    try {
      const rootFocus = source === 'browser' && control === 'action-menu' ? 'menu:null' : 'menu:Actions';
      assert(Number.isFinite(holdMs) && holdMs >= 0, 'measured touch duration');
      if (tap === 'more') assert(holdMs >= plan.branchHoldMs - 1, 'branch contact outlasts pointer hover delay');
      const contact = verifyTouchInput(down.input, source, 'down');
      assert.equal(verifyTouchInput(up.input, source, 'up'), contact, 'touch release belongs to its contact');
      promotedMouse += [...down.input, ...up.input].filter(event => event.promotedTouch).length;
      assert.equal(down.open, panels > 0, 'touch down does not toggle the menu');
      assert.equal(down.panels.length, panels, 'touch down leaves previous panel depth intact');
      assert.deepEqual(down.events, events, 'no command or close on touch down');
      if (panels > 0) assert.equal(down.focus, rootFocus, 'touch contact preserves menu focus until release');
      if (stage.action) events.push(['action', stage.action]);
      if (stage.open !== undefined) events.push(['open', stage.open]);
      if (tap === 'more') {
        openingAnchor = down.rows.find(row => row.name === 'More')?.bounds;
        assert(openingAnchor, 'measured pressed branch anchor');
      }
      panels = stage.panels;
      assert.equal(up.open, panels > 0, 'settled root state');
      assert.equal(up.panels.length, panels, 'settled panel depth');
      assert.deepEqual(up.events, events, 'command identity, order and close count');
      assert.equal(up.focus, panels > 0 ? rootFocus : 'trigger', 'settled focus owner');
      checkPanels(up, profile, openingAnchor);
    } catch (error) {
      throw new Error(key(profile) + ' step ' + (index + 1) + ' (' + tap + '): ' + error.message, {cause:error});
    }
  }
  return {promotedMouse};
}

export function verifyReport(report, source, protocol) {
  const expected = plan.sizes.flatMap(([width, height]) => plan.edges.flatMap(edge =>
    plan.controls.map(control => key({width, height, edge, control}))));
  const profiles = report.menuCoarsePopover;
  assert.deepEqual(profiles.map(key).sort(), expected.sort(), 'exact 12-profile matrix');
  if (source === 'browser') {
    assert.equal(report.browser, '141.0.7390.37');
    assert.equal(report.upstream?.commit, s2.commit, 'pinned Spectrum source');
  } else {
    assert.equal(report.backend, 'winit/software');
    assert.equal(report.input, source);
    if (source === 'windows-touch') assert.equal(report.platform, 'windows');
    if (protocol === 'wayland' || protocol === 'x11') {
      assert.equal(report.platform, 'linux');
      const actual = report.display ?? {};
      assert(protocol === 'wayland' ? actual.wayland && !actual.x11 : actual.x11 && !actual.wayland,
        'Only the requested display server is available to the client');
    }
  }
  const issues = [];
  let promotedMouse = 0;
  for (const profile of profiles) {
    try {
      if (protocol) {
        const handle = profile.environment.protocol;
        assert(protocol === 'x11' ? ['xlib', 'xcb'].includes(handle) : handle === protocol, 'native window protocol');
      }
      promotedMouse += verifyProfile(profile, source).promotedMouse;
    }
    catch (error) { issues.push(error.message); }
  }
  assert.equal(issues.length, 0, issues.join('\n'));
  return {profiles:profiles.length, taps:profiles.length * plan.taps.length, promotedMouse};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , ...directories] = process.argv;
  assert.equal(directories.length, 4, 'Pass the Chromium, Windows touch, WSLg Wayland and WSLg XWayland directories');
  const reports = directories.map(directory => JSON.parse(readFileSync(join(directory, 'observed.json'), 'utf8')));
  const inputs = [['browser'], ['windows-touch', 'win32'], ['directed-touch', 'wayland'], ['directed-touch', 'x11']];
  const results = reports.map((report, index) => ({
    path:directories[index], input:inputs[index][0], protocol:inputs[index][1],
    ...verifyReport(report, ...inputs[index]),
  }));
  console.log(JSON.stringify(results));
}
