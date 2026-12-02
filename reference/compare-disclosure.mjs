import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const args = process.argv.slice(2);
const mode = args[0]?.startsWith('--') ? args.shift() : 'window';
assert(['window', '--metadata-only', '--legacy-only'].includes(mode), 'Unknown comparison mode');
const [browserDirectory, nativeTrace, nativeDirectory] = args;
assert(browserDirectory && nativeTrace && (mode !== 'window' || nativeDirectory),
  'Usage: node reference/compare-disclosure.mjs [--metadata-only|--legacy-only] BROWSER_DIR NATIVE_TSV NATIVE_PNG_DIR');
const scoped = mode !== '--legacy-only';
const withPaint = mode !== '--metadata-only' && !!nativeDirectory;
const themes = ['light', 'dark'];
const fullCheckpoints = [
  'initial', 'disclosure-mouse-down', 'disclosure-mouse-cancel', 'disclosure-mouse-release',
  'disclosure-open-settled', 'disclosure-open-child-focused', 'disclosure-host-collapse', 'disclosure-enter-down',
  'disclosure-enter-repeat', 'disclosure-enter-up', 'disclosure-space', 'disclosure-sibling',
  'accordion-arrow', 'accordion-first', 'accordion-tab-skips-disabled', 'accordion-third', 'accordion-disabled-pointer',
  'tabs-right-skips-disabled', 'tabs-right-wrap', 'tabs-end', 'tabs-panel-child', 'tabs-home', 'tabs-panel-stop',
  'tabs-mouse-down', 'tabs-mouse-cancel', 'tabs-host-selection', 'tabs-reorder'
];
const checkpoints = {
  light: fullCheckpoints, dark: fullCheckpoints,
  manual: ['move', 'space-down'], rtl: ['move', 'space-down'], vertical: ['move', 'space-down'],
  multiple: ['multiple']
};
const snapshots = ['idle', 'hover', 'pressed', 'expanded', 'focus', 'grown', 'indicator-settled'];
const motionSnapshots = ['indicator-moving', 'indicator-reversed'];
const styleKey = step => step === 'indicator-settled' ? 'indicatorSettled' : step;
const exactKeys = (record, names, label) => assert.deepEqual(Object.keys(record ?? {}).sort(), [...names].sort(), label);
const numericFields = (values, length, label) => {
  assert.ok(Array.isArray(values) && values.length === length && values.every(Number.isFinite), label);
};
const browser = JSON.parse(readFileSync(join(browserDirectory, 'browser.json'), 'utf8'));
const records = {state: {}, parts: {}, bounds: {}, scale: {}, panelMotion: {}};
const bool = value => {
  assert.ok(value === 'true' || value === 'false', `Invalid native boolean ${value}`);
  return value === 'true';
};
const keys = value => value.split('|').filter(Boolean);
function put(table, theme, step, entry) {
  const profile = table[theme] ??= {};
  assert.ok(!Object.hasOwn(profile, step), `Duplicate native checkpoint ${theme} ${step}`);
  profile[step] = entry;
}
for (const line of readFileSync(nativeTrace, 'utf8').split(/\r?\n/)) {
  const [type, theme, step, ...fields] = line.split('\t');
  if (type === 'scale') records.scale[theme] = Number(step);
  if (type === 'panel-motion') records.panelMotion[theme] = {opening: Number(step), reversing: Number(fields[0])};
  if (type === 'state') {
    assert.equal(fields.length, 5, `Native state fields ${theme} ${step}`);
    const [expanded, rows, selected, focus, events] = fields;
    put(records.state, theme, step, {
      expanded: bool(expanded), rows: rows ? rows.split(',') : [], selected, focus,
      events: events?.trim().split(/\s+/).filter(Boolean) ?? []
    });
  }
  if (type === 'bounds') {
    const numbers = fields.map(value => value === '' ? NaN : Number(value));
    numericFields(numbers, 11, `Invalid native bounds ${theme} ${step}`);
    const [x, y, width, height, panelHeight, tabsX, tabsY, markerX, markerY, markerWidth, markerHeight] =
      numbers;
    put(records.bounds, theme, step, {
      trigger: [x, y, width, height], panelHeight,
      indicator: [tabsX + markerX, tabsY + markerY, markerWidth, markerHeight]
    });
  }
  if (type === 'parts' && scoped) {
    assert.equal(fields.length, 15, `Native part fields ${theme} ${step}`);
    const [expanded, group, input, height, panelHeight, gap, center, expandedKeys, commits,
      accordion, children, orientation, count, selectedKey, tabs] = fields;
    const geometry = [height, panelHeight, gap, center].map(value => value === '' ? NaN : Number(value));
    numericFields(geometry, 4, `Invalid native part geometry ${theme} ${step}`);
    put(records.parts, theme, step, {
      disclosure: [expanded, group, input].map(bool),
      geometry,
      keys: keys(expandedKeys),
      commits: commits.split(';').filter(Boolean).map(keys),
      accordion: accordion.split(';').map(item => item.split(',').map(bool)),
      children: children.split(',').map(bool),
      orientation: orientation.toLowerCase(),
      count: Number(count),
      selectedKey,
      tabs: tabs.split(';').map(item => {
        const [enabled, selected, index, visible] = item.split(',');
        return [bool(enabled), bool(selected), Number(index), bool(visible)];
      })
    });
  }
}

const result = {mode, browser: browser.browser, nativeScale: records.scale, behavior: {}, geometry: {}, parts: {}};
const simplifyBrowser = events => events.map(([family, value]) =>
  family === 'disclosure' ? (value ? 'd+' : 'd-') : family === 'sibling' ? 'help' :
    family === 'accordion' ? 'accordion' : value);
for (const [theme, required] of Object.entries(checkpoints)) {
  const expected = browser[theme]?.trace ?? browser.cases[theme];
  const rows = records.state[theme];
  if (scoped) {
    exactKeys(expected, required, `${theme} browser checkpoint set`);
    exactKeys(rows, required, `${theme} native state checkpoint set`);
    exactKeys(records.parts[theme], required, `${theme} native part checkpoint set`);
  }
  result.behavior[theme] = {};
  result.parts[theme] = {};
  for (const [step, {events, parts, ...state}] of Object.entries(expected)) {
    const actual = rows[step];
    assert(actual, theme + ' ' + step);
    let actualEvents = actual.events;
    // The native fixture separately invokes the accessibility action before the accordion phase.
    if (step.startsWith('accordion') || step.startsWith('tabs')) {
      actualEvents = actualEvents.filter((event, index) => !(index === 4 && event === 'd+'));
    }
    const differentFocus = step === 'accordion-disabled-pointer';
    if (differentFocus) {
      assert.equal(state.focus, '', `${theme} Chromium focuses its document after the disabled click`);
      assert.equal(actual.focus, 'Row C', `${theme} native keeps Row C focus after the disabled click`);
    }
    const matches = {
      expansion: state.expanded === actual.expanded && JSON.stringify(state.rows) === JSON.stringify(actual.rows),
      selection: state.selected === actual.selected,
      focus: differentFocus || state.focus === actual.focus,
      events: JSON.stringify(simplifyBrowser(events)) === JSON.stringify(actualEvents)
    };
    const label = theme + ' ' + step;
    assert(Object.values(matches).every(Boolean), label + ': ' + JSON.stringify({state, actual, events}));
    result.behavior[theme][step] = differentFocus ? {...matches, focus: {browser: state.focus, native: actual.focus}} : matches;
    if (!scoped) continue;
    const native = records.parts[theme]?.[step];
    assert(parts && native, label + ' missing part observations');
    numericFields(parts.geometry, 4, `${label} invalid browser part geometry`);
    for (const [source, state] of [['browser', parts.disclosure], ['native', native.disclosure]]) {
      assert.ok(state?.length === 3 && state.every(value => typeof value === 'boolean'), `${label} invalid ${source} Disclosure state`);
    }
    for (const field of ['keys', 'commits', 'accordion', 'children', 'orientation', 'count', 'selectedKey', 'tabs']) {
      assert.deepEqual(native[field], parts[field], `${label} ${field}`);
    }
    assert.equal(native.disclosure[0], parts.disclosure[0], `${label} Disclosure accessible expanded state`);
    if (!state.expanded || ['disclosure-open-settled', 'disclosure-open-child-focused'].includes(step)) {
      // During opening, the browser can expose its panel and descendants below the current clip.
      assert.deepEqual(native.disclosure.slice(1), parts.disclosure.slice(1), `${label} disclosure panel and child exposure`);
    }
    result.parts[theme][step] = native;
  }
}

for (const theme of scoped ? themes : []) {
  assert.equal(records.parts[theme].initial.geometry[0], browser[theme].trace.initial.parts.geometry[0],
    `${theme} closed Disclosure height`);
  for (const step of ['initial', 'disclosure-open-settled', 'disclosure-host-collapse', 'disclosure-sibling']) {
    const [s2, native] = [browser[theme].trace[step].parts, records.parts[theme][step]];
    for (const [source, parts] of [['Chromium', s2], ['native', native]]) {
      const [height, panel, gap, center] = parts.geometry;
      assert.ok(Math.abs(gap - 4) <= 0.1 && Math.abs(center) <= 0.5, `${source} ${theme} ${step} header geometry ${gap},${center}`);
      const initial = source === 'Chromium' ? browser[theme].trace.initial.parts : records.parts[theme].initial;
      assert.ok(Math.abs(height - panel - initial.geometry[0]) <= 0.1, `${source} ${theme} ${step} panel contributes its height to Disclosure`);
      assert.equal(panel > 0, parts.disclosure[0], `${source} ${theme} ${step} settled visible panel`);
    }
  }
}

function pixel(image, x, y, scale) {
  const px = Math.floor(x * scale);
  const py = Math.floor(y * scale);
  assert.ok(px >= 0 && py >= 0 && px < image.width && py < image.height, `Pixel probe outside snapshot at ${x},${y} (${scale}x)`);
  const offset = (py * image.width + px) * 4;
  return Array.from(image.data.subarray(offset, offset + 3));
}

function readSnapshot(directory, name) {
  const path = join(directory, name);
  assert.ok(existsSync(path), `Missing required snapshot ${path}`);
  return PNG.sync.read(readFileSync(path));
}

function glyphOrientation(image, x, y, scale, background) {
  const points = [];
  for (let row = 0; row < 10; row++) {
    for (let column = 0; column < 10; column++) {
      if (Math.abs(pixel(image, x + column, y + row, scale)[0] - background) > 64) {
        points.push([column, row]);
      }
    }
  }
  assert(points.length > 0, 'No disclosure chevron ink at the measured title position');
  const span = axis => Math.max(...points.map(point => point[axis])) - Math.min(...points.map(point => point[axis]));
  return span(0) > span(1) ? 'horizontal' : 'vertical';
}

let samples = 0;
for (const theme of themes) {
  const nativeBounds = records.bounds[theme];
  const styles = browser[theme].styles;
  if (scoped) {
    exactKeys(nativeBounds, [...snapshots, ...motionSnapshots], `${theme} native bounds checkpoint set`);
    exactKeys(styles, snapshots.map(styleKey), `${theme} browser styles checkpoint set`);
  }
  result.geometry[theme] = {};
  for (const step of scoped ? snapshots : Object.keys(nativeBounds)) {
    const native = nativeBounds[step];
    const reference = styles[styleKey(step)];
    if (scoped) {
      for (const element of ['trigger', 'panel', 'indicator', 'chevron']) {
        numericFields(reference?.[element]?.bounds, 4, `${theme} ${step} invalid browser ${element} bounds`);
      }
    }
    if (!reference) continue;
    const [bx, by, , bh] = reference.trigger.bounds;
    const [nx, ny, , nh] = native.trigger;
    const [bix, biy, biw, bih] = reference.indicator.bounds;
    const [nix, niy, niw, nih] = native.indicator;
    assert.equal(nh, bh, theme + ' ' + step + ' title height');
    assert.equal(nih, bih, theme + ' ' + step + ' indicator thickness');
    const item = {
      browser: {trigger: reference.trigger.bounds, panelHeight: reference.panel.bounds[3], indicator: reference.indicator.bounds},
      native,
    };
    if (withPaint) {
      const name = theme + '-' + step + '.png';
      const browserImage = readSnapshot(browserDirectory, name);
      const nativeImage = readSnapshot(nativeDirectory, name);
      const nativeScale = records.scale[theme];
      assert.ok(nativeScale > 0 && browser.dpr > 0, `${theme} missing snapshot scale`);
      item.pixels = {
        trigger: [pixel(browserImage, bx + 6, by + bh / 2, browser.dpr), pixel(nativeImage, nx + 6, ny + nh / 2, nativeScale)],
        divider: [pixel(browserImage, bx + 80, by - 0.5, browser.dpr), pixel(nativeImage, nx + 80, ny - 0.5, nativeScale)],
        indicator: [pixel(browserImage, bix + biw / 2, biy + bih / 2, browser.dpr), pixel(nativeImage, nix + niw / 2, niy + nih / 2, nativeScale)]
      };
      for (const [element, [expected, actual]] of Object.entries(item.pixels)) {
        assert.deepEqual(actual, expected, `${theme} ${step} ${element} sampled RGB`);
        samples++;
      }
      const [gx, gy] = reference.chevron.bounds;
      item.chevronOrientation = [
        glyphOrientation(browserImage, gx, gy, browser.dpr, item.pixels.trigger[0][0]),
        glyphOrientation(nativeImage, nx + gx - bx, ny + gy - by, nativeScale, item.pixels.trigger[1][0])
      ];
      assert.equal(item.chevronOrientation[0], item.chevronOrientation[1], theme + ' ' + step + ' chevron orientation');
    }
    result.geometry[theme][step] = item;
  }
}
if (scoped && withPaint) assert.equal(samples, 42, 'Window comparison RGB sample count');
result.rgbSamples = samples;
result.browserMotion = browser.cases.motion;
result.nativePanelMotion = records.panelMotion;
result.nativeIndicatorMotion = Object.fromEntries(['indicator-moving', 'indicator-reversed', 'indicator-settled']
  .map(step => [step, records.bounds.light[step].indicator]));
console.log(JSON.stringify(result, null, 2));
