import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDirectory, nativeTrace, nativeDirectory] = process.argv.slice(2);
assert(browserDirectory && nativeTrace, 'Usage: node reference/compare-disclosure.mjs BROWSER_DIR NATIVE_TSV [NATIVE_PNG_DIR]');
const browser = JSON.parse(readFileSync(join(browserDirectory, 'browser.json'), 'utf8'));
const records = {state: {}, bounds: {}, scale: {}};
for (const line of readFileSync(nativeTrace, 'utf8').split(/\r?\n/)) {
  const [type, theme, step, ...fields] = line.split('\t');
  if (type === 'scale') records.scale[theme] = Number(step);
  if (type === 'state') {
    const [expanded, rows, selected, focus, events] = fields;
    (records.state[theme] ??= {})[step] = {
      expanded: expanded === 'true', rows: rows ? rows.split(',') : [], selected, focus,
      events: events?.trim().split(/\s+/).filter(Boolean) ?? []
    };
  }
  if (type === 'bounds') {
    const [x, y, width, height, panelHeight, tabsX, tabsY, markerX, markerY, markerWidth, markerHeight] =
      fields.map(Number);
    (records.bounds[theme] ??= {})[step] = {
      trigger: [x, y, width, height], panelHeight,
      indicator: [tabsX + markerX, tabsY + markerY, markerWidth, markerHeight]
    };
  }
}

const result = {browser: browser.browser, nativeScale: records.scale, behavior: {}, geometry: {}};
const simplifyBrowser = events => events.map(([family, value]) =>
  family === 'disclosure' ? (value ? 'd+' : 'd-') : family === 'sibling' ? 'help' :
    family === 'accordion' ? 'accordion' : value);
for (const theme of ['light', 'dark', 'manual', 'rtl', 'vertical', 'multiple']) {
  const expected = browser[theme]?.trace ?? browser.cases[theme];
  const rows = records.state[theme];
  result.behavior[theme] = {};
  for (const [step, {events, ...state}] of Object.entries(expected)) {
    const actual = rows[step];
    assert(actual, theme + ' ' + step);
    let actualEvents = actual.events;
    // The native fixture separately invokes the accessibility action before the accordion phase.
    if (step.startsWith('accordion') || step.startsWith('tabs')) {
      actualEvents = actualEvents.filter((event, index) => !(index === 4 && event === 'd+'));
    }
    const matches = {
      expansion: state.expanded === actual.expanded && JSON.stringify(state.rows) === JSON.stringify(actual.rows),
      selection: state.selected === actual.selected,
      focus: state.focus === actual.focus,
      events: JSON.stringify(simplifyBrowser(events)) === JSON.stringify(actualEvents)
    };
    const label = theme + ' ' + step;
    assert(Object.values(matches).every(Boolean), label + ': ' + JSON.stringify({state, actual, events}));
    result.behavior[theme][step] = matches;
  }
}

function pixel(file, x, y, scale) {
  const image = PNG.sync.read(readFileSync(file));
  const offset = (Math.floor(y * scale) * image.width + Math.floor(x * scale)) * 4;
  return Array.from(image.data.subarray(offset, offset + 3));
}

for (const theme of ['light', 'dark']) {
  result.geometry[theme] = {};
  for (const [step, native] of Object.entries(records.bounds[theme])) {
    const reference = browser[theme].styles[step === 'indicator-settled' ? 'indicatorSettled' : step];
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
    if (nativeDirectory) {
      const browserFile = join(browserDirectory, theme + '-' + step + '.png');
      const nativeFile = join(nativeDirectory, theme + '-' + step + '.png');
      const nativeScale = records.scale[theme];
      item.pixels = {
        trigger: [pixel(browserFile, bx + 6, by + bh / 2, browser.dpr), pixel(nativeFile, nx + 6, ny + nh / 2, nativeScale)],
        divider: [pixel(browserFile, bx + 80, by - 0.5, browser.dpr), pixel(nativeFile, nx + 80, ny - 0.5, nativeScale)],
        indicator: [pixel(browserFile, bix + biw / 2, biy + bih / 2, browser.dpr), pixel(nativeFile, nix + niw / 2, niy + nih / 2, nativeScale)]
      };
    }
    result.geometry[theme][step] = item;
  }
}
result.browserMotion = browser.cases.motion;
result.nativeIndicatorMotion = Object.fromEntries(['indicator-moving', 'indicator-reversed', 'indicator-settled']
  .map(step => [step, records.bounds.light[step].indicator]));
console.log(JSON.stringify(result, null, 2));
