import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const [browserDir, nativeDir, output] = process.argv.slice(2);
assert(browserDir && nativeDir, 'Usage: node reference/compare-dates.mjs <browser-dir> <native-dir> [summary.json]');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const browser = await readJson(join(browserDir, 'browser.json'));
const native = await readJson(join(nativeDir, 'native.json'));
assert.equal(native.scale, 1, 'Capture at SLINT_SCALE_FACTOR=1 for the DPR 1 browser matrix.');
const commit = (trace, name) => browser.traces[trace].events.findLast(([event]) => event === name)?.[1];
const expected = {
  calendar: commit('calendar', 'calendar:changed'),
  rangeCommitted: commit('rangeCommitted', 'range-calendar:changed'),
  dateField: commit('dateField', 'date-field:changed'),
  timeField: commit('timeField', 'time-field:changed'),
  pickerCommitted: commit('pickerCommitted', 'date-picker:changed'),
  rangePicker: commit('rangePicker', 'date-range-picker:changed'),
  dst: commit('dst', 'date-picker:changed'),
};
assert.equal(commit('unavailable', 'calendar:changed'), undefined);
assert.equal(commit('rangeCanceled', 'range-calendar:changed'), undefined);
assert.equal(browser.traces.pickerEscape.dialog, false);
assert.equal(browser.traces.pickerEscape.focus, 'spinbutton');
assert.deepEqual(native.traces.pickerEscape, {open: false, focusRestoredToSegment: true});
assert.equal(native.traces.unavailable, '2024-02-29');
assert.equal(native.traces.rangeCanceled, null);
for (const [trace, value] of Object.entries(expected)) {
  assert.notEqual(value, undefined, trace);
  assert.deepEqual(native.traces[trace], value, trace);
}
assert(browser.traces.segmentRegression, 'Capture the browser segment regressions.');
assert.deepEqual(native.traces.segmentRegression, browser.traces.segmentRegression);

const round = value => Math.round(value * 1000) / 1000;
const images = {};
for (const name of (await readdir(browserDir)).filter(file => file.startsWith('browser-') && file.endsWith('.png')).sort()) {
  const id = name.slice('browser-'.length, -4);
  const reference = PNG.sync.read(await readFile(join(browserDir, name)));
  const actual = PNG.sync.read(await readFile(join(nativeDir, `native-${id}.png`)));
  const width = Math.min(reference.width, actual.width);
  const height = Math.min(reference.height, actual.height);
  let different = 0;
  let sum = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const source = (y * reference.width + x) * 4;
      const rendered = (y * actual.width + x) * 4;
      const delta = [0, 1, 2].map(channel => Math.abs(reference.data[source + channel] - actual.data[rendered + channel]));
      sum += delta.reduce((a, b) => a + b, 0);
      if (Math.max(...delta) > 10) different++;
    }
  }
  images[id] = {browser: [reference.width, reference.height], native: [actual.width, actual.height],
    overlap: [width, height], percentPixelsOver10: round(100 * different / (width * height)),
    meanAbsoluteRgb: round(sum / (width * height * 3))};
}
assert.equal(Object.keys(images).length, 17, 'All six idle controls in two themes and five interactive captures.');

const results = {browser: browser.browser, upstream: browser.upstream,
  font: browser.font, scale: native.scale, platform: native.platform, backend: native.backend,
  viewport: browser.viewport, timezoneId: browser.timezoneId, fixedTime: browser.fixedTime,
  commits: expected, focusRestoredToSegment: true, unavailableCommit: false, canceledRangeCommit: false,
  segmentRegression: native.traces.segmentRegression,
  nativeExtended: {calendarBounds: native.traces.calendarBounds, locale: native.traces.locale,
    nonContiguousRange: native.traces.nonContiguousRange},
  nativeBounds: native.cases, browserBounds: browser.cases, images};
const document = JSON.stringify(results, null, 2) + '\n';
if (output) await writeFile(output, document);
else process.stdout.write(document);
