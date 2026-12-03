import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {switchScheduleTsv, validateSwitchSchedule} from './selection-live-schedule.mjs';

const [directory, option] = process.argv.slice(2);
assert(directory && (option === undefined || option === '--verify'),
  'Usage: node reference/selection-live-comparison.mjs TRACE_DIRECTORY [--verify]');
const json = async file => JSON.parse(await readFile(join(directory, file), 'utf8'));
const schedule = await json('schedule.json');
validateSwitchSchedule(schedule);
const {steps, cases} = schedule;
const nativeSchedule = (await readFile(join(directory, 'native/schedule.tsv'), 'utf8')).replace(/\r\n/g, '\n');
assert(nativeSchedule === switchScheduleTsv(steps), 'The native replay schedule does not match schedule.json');
const {PNG} = await import('pngjs');
const browser = await json('browser.json');
const frames = await json('browser-frames.json');
const native = await json('native/native.json');
const raw = await readFile(join(directory, 'native/native-frames.bgra'));
const dispatches = (await readFile(join(directory, 'native/native-events.tsv'), 'utf8')).trim().split(/\r?\n/).slice(1);
const nativeEvents = dispatches.map(row => {
  const [step, elapsed, checked, activations] = row.split('\t');
  return {step: +step, elapsedMs: +elapsed, checked: checked === 'true', activations: +activations};
});
const [x, y, width, height] = native.rect;
assert.deepEqual(native.rect, [128, 32, 64, 52]);
const bytesPerFrame = width * height * 4;
assert.equal(raw.length, native.frames.length * bytesPerFrame);
assert(native.frames.length > 0, 'The fixture window was not captured by Desktop Duplication');
assert.equal(frames.length, browser.stamps.length);
assert.equal(nativeEvents.length, steps.length);
assert.equal(browser.events.length, steps.length);
assert(nativeEvents.every((event, index) => event.step === index + 1));
assert(browser.events.every((event, index) => event.step === index + 1));

function measureThumb(read, checked, rtl) {
  const expectedCenter = checked !== rtl ? 165 : 155;
  const profile = Array.from({length: 21}, (_, i) => (read(150 + i, 47)[1] + read(150 + i, 48)[1]) / 2);
  const dark = Math.min(...profile);
  const light = Math.max(...profile);
  if (light - dark < 110) return null;
  const coverage = profile.map(channel => (checked ? channel - dark : light - channel) / (light - dark));
  const diameter = coverage.reduce((sum, value) => sum + value, 0);
  const center = coverage.reduce((sum, value, index) => sum + (150.5 + index) * value, 0) / diameter;
  return diameter > 3 && diameter < 13 && Math.abs(center - expectedCenter) < 3
    ? {center, diameter} : null;
}

function collect(images, events, load) {
  let last;
  return images.flatMap((_, index) => {
    const {read, time, bytes} = load(index);
    const sample = read(142, 75);
    const channels = sample.map(channel => Math.floor(channel / 16));
    if (!sample.every((value, i) => Math.abs(value - (12 + 16 * channels[i])) <= 2)) return [];
    const step = channels[0] | (channels[1] << 4) | (channels[2] << 8);
    if (step === 0 || step > steps.length || last?.equals(bytes)) return [];
    last = bytes;
    const {checked} = events[step - 1];
    return [{step, time, thumb: measureThumb(read, checked, steps[step - 1].rtl)}];
  });
}

const web = collect(frames, browser.events, index => {
  const png = PNG.sync.read(Buffer.from(frames[index], 'base64'));
  assert.deepEqual([png.width, png.height], [320, 120]);
  const pixels = Buffer.alloc(bytesPerFrame);
  for (let row = 0; row < height; row++) {
    const offset = ((y + row) * png.width + x) * 4;
    png.data.copy(pixels, row * width * 4, offset, offset + width * 4);
  }
  return {bytes: pixels, time: browser.stamps[index] * 1000,
    read: (px, py) => [...pixels.subarray(((py - y) * width + px - x) * 4, ((py - y) * width + px - x) * 4 + 3)]};
});
const desktop = collect(native.frames, nativeEvents, index => {
  const pixels = raw.subarray(index * bytesPerFrame, (index + 1) * bytesPerFrame);
  return {bytes: pixels, time: native.frames[index][0] * 1000 / native.frequency,
    read: (px, py) => {
      const offset = ((py - y) * width + px - x) * 4;
      return [pixels[offset + 2], pixels[offset + 1], pixels[offset]];
    }};
});

function phase(rows, step, target) {
  const frames = rows.filter(row => row.step === step && row.thumb);
  const first = frames[0];
  const last = frames.at(-1);
  if (!first) return null;
  // Rasters can reach the final painted width before the fractional geometry
  // settles. Report the first sampled frame in that endpoint's final run.
  const lastDifferent = frames.findLastIndex(row => Math.abs(row.thumb.diameter - target.diameter) >= 0.20);
  const settled = frames[lastDifferent + 1];
  return {samples: frames.length, first: first.thumb, last: last.thumb,
    settledAfterFirstFrameMs: settled ? +(settled.time - first.time).toFixed(3) : null};
}

function summarize(frames, events) {
  return cases.map(({first, last, rtl, checked, kind}) => {
    const rows = frames.filter(frame => frame.step >= first && frame.step <= last);
    const actions = steps.slice(first - 1, last);
    const step = action => first + actions.findIndex(({action: name}) => name === action);
    const reset = events[first - 1];
    const observed = events[step('observe') - 1];
    const down = step('down');
    const endInput = kind === 'commit' ? step('up-inside') : kind === 'reduced' ? step('reduce') : step('exit');
    const expected = kind === 'commit' ? !checked : checked;
    assert.equal(observed.checked, expected, `wrong checked value for ${rtl}/${checked}/${kind}`);
    assert.equal(observed.activations - reset.activations, Number(kind === 'commit'));
    const resting = rows.filter(row => row.step < down && row.thumb).at(-1)?.thumb;
    const endpoint = rows.filter(row => row.step >= step('observe') && row.thumb).at(-1)?.thumb;
    const downFrames = rows.filter(row => row.step === down && row.thumb);
    assert(resting && endpoint && downFrames.length, `Missing a visible phase for ${rtl}/${checked}/${kind}`);
    const travel = endpoint.center - resting.center;
    assert(Math.abs(travel - (kind === 'commit' ? (checked === rtl ? 10 : -10) : 0)) < 1.4);
    assert(Math.abs(endpoint.diameter - (expected ? 10 : 8)) < 1.25);
    const origin = rows[0].time;
    const reversing = kind === 'fast' || kind === 'slow';
    const secondExit = reversing ? first + actions.findIndex(({action}, index) =>
      action === 'exit' && first + index > endInput) : null;
    const held = reversing ? rows.findLast(row => row.step < secondExit && row.step > endInput && row.thumb)?.thumb : null;
    const afterExit = reversing ? phase(rows, secondExit, resting) : null;
    const reduced = kind === 'reduced' ? phase(rows, step('reduce'), resting) : null;
    const reducedExit = kind === 'reduced' ? phase(rows, step('exit'), resting) : null;
    return {
      rtl, checked, kind, resting, endpoint,
      measuredHoldMs: +(events[endInput - 1].elapsedMs - events[down - 1].elapsedMs).toFixed(3),
      minimumBeforeFirstReversal: Math.min(...downFrames.map(frame => frame.thumb.diameter)),
      firstExit: reversing ? phase(rows, endInput, resting) : null,
      held, afterExit, reduced, reducedExit,
      intervalsMs: rows.slice(1).map((row, index) => +(row.time - rows[index].time).toFixed(3)),
      frames: rows.map(({step, time, thumb}) => ({step, ms: +(time - origin).toFixed(3), thumb}))
    };
  });
}

const reference = summarize(web, browser.events);
const packaged = summarize(desktop, nativeEvents);
for (const [i, row] of packaged.entries()) {
  assert(Math.abs(row.endpoint.center - reference[i].endpoint.center) < 1);
  assert(Math.abs(row.endpoint.diameter - reference[i].endpoint.diameter) < 1.1);
}
const result = {
  reference: {source: browser.source, input: browser.input, version: browser.version, cases: reference},
  packaged: {source: native.source, input: native.input, mode: native.mode, dpi: native.dpi,
    windowClass: native.window_class, clientSize: native.client_size, viewportOrigin: native.viewport_origin,
    cases: packaged,
    desktopFrames: native.frames.length, occludedOrMoved: native.occluded_or_moved,
    pointerOnly: native.pointer_only, extraAccumulatedFrames: native.frames.reduce((sum, row) => sum + row[1] - 1, 0)}
};
await writeFile(join(directory, 'comparison.json'), JSON.stringify(result, null, 2) + '\n');
if (option === '--verify') {
  for (const [i, row] of packaged.entries()) {
    const label = `${row.rtl ? 'RTL' : 'LTR'}, checked=${row.checked}, ${row.kind}`;
    if (row.kind === 'reduced') {
      assert(row.reduced && Math.abs(row.reduced.first.diameter - (row.checked ? 8.5714 : 6.4)) < 1,
        `${label}: the first observed reduced-motion frame should be fully pressed`);
      assert(row.reducedExit && Math.abs(row.reducedExit.first.diameter - row.resting.diameter) < 0.3,
        `${label}: the first observed drag-exit frame should be at rest with reduced motion`);
      continue;
    }
    if (row.kind === 'commit') continue;
    assert(row.held && reference[i].held && Math.abs(row.held.diameter - reference[i].held.diameter) < 1.1,
      `${label}: press did not settle to the reference width after re-entry`);
    assert(row.afterExit && row.afterExit.settledAfterFirstFrameMs !== null
        && row.afterExit.settledAfterFirstFrameMs <= 165,
      `${label}: the thumb did not return to rest during drag exit while the pointer was still held`);
  }
}
console.log(`Compared ${cases.length} live cases using ${web.length} changed browser crops and ${desktop.length} changed desktop crops.`);
