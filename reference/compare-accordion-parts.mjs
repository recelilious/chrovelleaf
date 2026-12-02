import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir] = process.argv.slice(2);
assert.ok(browserDir && nativeDir, 'usage: node reference/compare-accordion-parts.mjs <browser-dir> <native-dir>');
const browser = JSON.parse(await readFile(join(browserDir, 'trace.json'), 'utf8'));
const native = {};
const parseBounds = value => value.split(',').map(Number);
for (const line of (await readFile(join(nativeDir, 'trace.tsv'), 'utf8')).trim().split(/\r?\n/)) {
  const [name, expanded, active, titleFocus, accessoryCount, bodyCount, scale, header, title, accessory, panel, body] = line.split('\t');
  native[name] = {
    expanded: expanded === 'true', active, titleFocus: titleFocus === 'true',
    counts: [Number(accessoryCount), Number(bodyCount)], scale: Number(scale),
    header: parseBounds(header), title: parseBounds(title), accessory: parseBounds(accessory),
    panel: parseBounds(panel), body: parseBounds(body)
  };
}
const checkpoints = [
  'closed', 'title-focus', 'opening', 'open', 'accessory-input', 'body-input', 'grow-start', 'grown',
  'closing', 'closing-hit', 'reopening', 'reopened', 'closing-focused', 'closing-outside', 'closing-tab',
  'closed-focus', 'closed-tab', 'disabled-tab', 'disabled-click', 'disabled-accessory', 'disabled-open-body',
  'reduced-pointer-open', 'reduced-pointer-closed', 'reduced-host-closed'
];
assert.deepEqual(Object.keys(browser), checkpoints, 'required reference checkpoints');
assert.deepEqual(Object.keys(native), checkpoints, 'required native checkpoints');

async function pixels(directory, name, row) {
  const png = PNG.sync.read(await readFile(join(directory, `${name}.png`)));
  assert.deepEqual([png.width, png.height], [Math.round(400 * row.scale), Math.round(230 * row.scale)], name);
  const [titleX, titleY, titleWidth, titleHeight] = row.title;
  const boxes = {accessory: [Infinity, Infinity, -1, -1], body: [Infinity, Infinity, -1, -1]};
  let focus = 0;
  let disabledInk = 0;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      const rgb = (png.data[i] << 16) | (png.data[i + 1] << 8) | png.data[i + 2];
      const box = rgb === 0xa62080 ? boxes.accessory : rgb === 0x166e43 ? boxes.body : null;
      if (box) {
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x);
        box[3] = Math.max(box[3], y);
      }
      if (x / row.scale >= titleX - 4 && x / row.scale < titleX + titleWidth + 4 &&
          y / row.scale >= titleY - 4 && y / row.scale < titleY + titleHeight + 4) {
        if (rgb === 0x4b75ff) focus++;
        if (rgb === 0xc6c6c6) disabledInk++;
      }
    }
  }
  const logical = ([left, top, right, bottom]) => right < 0 ? null :
    [left, top, right - left + 1, bottom - top + 1].map(value => value / row.scale);
  return {accessory: logical(boxes.accessory), body: logical(boxes.body), focus, disabledInk};
}

function near(actual, expected, tolerance, label) {
  assert.ok(actual, `${label}: missing geometry`);
  assert.equal(actual.length, expected.length, label);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance, `${label}: ${actual} vs ${expected}`);
  }
}

const motion = new Set(['opening', 'closing', 'closing-hit', 'reopening', 'closing-focused', 'closing-outside', 'closing-tab']);
const blankClickFocus = {'closing-outside': 'body', 'disabled-click': 'accessory'};
const comparisons = {};
for (const [name, expected] of Object.entries(browser)) {
  const actual = native[name];
  assert.equal(actual.expanded, expected.expanded, `${name} expansion`);
  assert.equal(actual.titleFocus, expected.titleFocus, `${name} keyboard focus indicator`);
  // Chromium clears focus on a blank click. Slint preserves focus outside a FocusScope.
  if (blankClickFocus[name]) assert.equal(expected.active, 'none', `${name} browser blank click focus`);
  assert.equal(actual.active, blankClickFocus[name] ?? expected.active, `${name} focused child`);
  assert.deepEqual(actual.counts, expected.counts, `${name} activations`);

  near(actual.header, expected.header, 0.05, `${name} header`);
  near(actual.title, expected.title, 0.05, `${name} title`);
  near(actual.accessory, expected.accessory, 0.05, `${name} accessory`);
  near(actual.panel.slice(0, 3), expected.panel.slice(0, 3), 0.05, `${name} panel origin and width`);
  if (!motion.has(name)) near(actual.panel, expected.panel, 0.05, `${name} settled panel`);

  const [s2Pixels, nativePixels] = await Promise.all([pixels(browserDir, name, expected), pixels(nativeDir, name, actual)]);
  comparisons[name] = {s2Pixels, nativePixels};
  near(s2Pixels.accessory, expected.accessory, 1, `${name} reference accessory pixels`);
  near(nativePixels.accessory, expected.accessory, 1, `${name} native accessory pixels`);
  if (expected.titleFocus) {
    assert.ok(s2Pixels.focus > 100 && nativePixels.focus > 100, `${name}: missing painted focus outline`);
  }
  if (!motion.has(name) && !expected.expanded) {
    assert.equal(s2Pixels.body, null, `${name} reference closed body must be invisible`);
    assert.equal(nativePixels.body, null, `${name} native closed body must be invisible`);
  }
  if (expected.expanded || motion.has(name)) near(actual.body, expected.body, 0.05, `${name} body anchor`);
  if (expected.expanded && !motion.has(name)) {
    near(s2Pixels.body, expected.body, 1, `${name} reference body pixels`);
    near(nativePixels.body, expected.body, 1, `${name} native body pixels`);
  }
}

const {closed, 'title-focus': focused, 'disabled-tab': disabled} = comparisons;
assert.equal(closed.s2Pixels.focus + closed.nativePixels.focus, 0, 'unfocused title outline');
assert.ok(disabled.s2Pixels.disabledInk > 0 && disabled.nativePixels.disabledInk > 0, 'painted disabled ink');
assert.ok(disabled.s2Pixels.disabledInk > closed.s2Pixels.disabledInk &&
  disabled.nativePixels.disabledInk > closed.nativePixels.disabledInk, 'disabled ink appears on disable');
assert.equal(disabled.s2Pixels.focus + disabled.nativePixels.focus, 0, 'disabled title has no focus outline');
assert.deepEqual(browser['closing-hit'].counts, [1, 2], 'exposed body receives the closing click');
assert.deepEqual(browser['closing-outside'].counts, browser['closing-focused'].counts, 'clipped body point rejects a click');
assert.equal(browser['closing-focused'].active, 'body', 'host collapse preserves focus while the body is visible');
assert.equal(browser['closing-tab'].active, 'body', 'Tab reaches the exposed body during host collapse');
assert.equal(browser['closed-focus'].active, 'none', 'focus leaves the hidden body');
assert.equal(browser['closed-tab'].active, 'after', 'Tab skips the fully collapsed body');
assert.equal(browser['reduced-host-closed'].active, 'after', 'the first Tab traversal skips the reduced-motion host close');
assert.equal(browser.closing.bodyHidden, true, 'browser panel is aria-hidden during exit');
assert.equal(browser.opening.duration, 150, 'reference full transition duration');
assert.ok(browser.reopening.duration > 33 && browser.reopening.duration < 150, 'reference shortened reversal');
for (const [trace, prefix] of [[browser, 's2'], [native, 'native']]) {
  const height = name => trace[name].panel[3];
  assert.ok(height('opening') > 8 && height('opening') < 48, `${prefix} opening intermediate height`);
  assert.ok(height('closing') > 8 && height('closing') < height('grown'), `${prefix} closing intermediate height`);
  assert.ok(height('reopening') > height('closing-hit') && height('reopening') < height('reopened'), `${prefix} reversal direction`);
  for (const step of motion) {
    const body = comparisons[step][`${prefix}Pixels`].body;
    const paintedHeight = Math.min(trace[step].body[3], height(step) - 8);
    assert.ok(body && paintedHeight > 0, `${prefix} ${step} paints the exposed body`);
    near(body.slice(0, 3), trace[step].body.slice(0, 3), 1, `${prefix} ${step} painted body anchor and width`);
    assert.ok(Math.abs(body[3] - paintedHeight) <= 2, `${prefix} ${step} body pixels follow the panel clip`);
  }
  assert.equal(height('reduced-host-closed'), 0, `${prefix} reduced-motion host close has no intermediate height`);
}

console.log(JSON.stringify({
  checkpoints: Object.keys(native).length,
  focusedOutlinePixels: [focused.s2Pixels.focus, focused.nativePixels.focus],
  disabledInkPixels: [disabled.s2Pixels.disabledInk, disabled.nativePixels.disabledInk],
  panelHeight: Object.fromEntries(['opening', 'open', 'grow-start', 'closing', 'closing-hit', 'reopening', 'reopened']
    .map(name => [name, [browser[name].panel[3], native[name].panel[3]]])),
  referenceReversalMs: browser.reopening.duration
}, null, 2));
