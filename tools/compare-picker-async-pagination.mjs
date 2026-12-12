// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const initial = 'Loading…';
const more = 'Loading more…';
const names = records => records.map(row => row.name);
const fetches = events => events.filter(([kind]) => kind === 'fetch').map(([, id]) => id);
const progress = (stage, expected) => assert.deepEqual(names(stage.progress), expected);
const stableKey = (stage, key) => {
  assert.equal(stage.active, key);
  assert.equal(stage.selected, key);
};

function scroll(top, middle, samples, end, marginInset) {
  assert(top.viewport.scrollHeight > 2 * top.viewport.height);
  assert(middle.viewport.offset > top.viewport.offset);
  assert(samples.length > 1 && samples.at(-1).accepted);
  assert(samples.slice(0, -1).every(sample => !sample.accepted));
  const boundary = top.viewport.scrollHeight - 2 * top.viewport.height - marginInset;
  const below = samples.at(-2).offset;
  const above = samples.at(-1).offset;
  assert(below < boundary + 2 && above >= boundary - 2 && above <= boundary + 110,
    `viewport continuation boundary ${boundary}; observed ${below} → ${above}`);
  assert(end.viewport.offset > above);
  progress(end, [more]);
}

function browserShort(trace) {
  progress(trace.initial, [initial]);
  progress(trace.closed, []);
  for (const key of ['pending', 'reopenedPending', 'nextPage']) {
    const stage = trace[key];
    assert(stage.expanded);
    assert.equal(stage.active, 'Beta');
    assert.deepEqual(stage.selected, ['Beta']);
    assert.deepEqual(stage.ax, [{name: more, focusable: false}]);
    progress(stage, [more]);
    assert(stage.progress[0].row && stage.progress[0].tabIndex === -1);
    assert(stage.progress[0].activeAnimations > 0);
  }
  for (const key of ['closedPending', 'completedWhileClosed']) {
    assert.equal(trace[key].owner, 'trigger');
    progress(trace[key], []);
  }
  assert(trace.initial.progress[0].activeAnimations > 0);
  assert.deepEqual(trace.initial.ax, [{name: initial, focusable: false}]);
  assert.deepEqual(fetches(trace.reopenedPending.events), ['initial', 'two']);
  assert.deepEqual(fetches(trace.completedWhileClosed.events), ['initial', 'two']);
  assert.deepEqual(fetches(trace.finalPage.events), ['initial', 'two', 'three']);
  assert(trace.finalPage.events.filter(([kind]) => kind === 'intent').length > 2);
  assert.equal(trace.finalPage.active, 'Beta');
  progress(trace.finalPage, []);
  assert.deepEqual(trace.selected.events.filter(([kind]) => kind === 'selection'), [['selection', 'c']]);
}

function nativeShort(reference, trace, reduced) {
  assert(trace['initial-delay-ms'] >= 0 && trace['initial-delay-ms'] < 150);
  assert(!trace.initial.expanded && trace.initial.fieldLoading);
  progress(trace.initial, [initial]);
  assert.equal(trace.initial.progress[0].insideList, false);
  const [x, y, width, height] = trace.initial.progress[0].bounds;
  const browserSpinner = reference.initial.progress[0].bounds;
  for (const [observed, expected] of [[x, browserSpinner.x], [y, browserSpinner.y], [width, browserSpinner.width], [height, browserSpinner.height]]) {
    assert(Math.abs(observed - expected) <= 3, `trigger spinner bounds: ${observed} versus ${expected}`);
  }
  assert.equal(trace['initial-motion'].intervalMs, 115);
  assert(reduced ? trace['initial-motion'].changedPixels === 0 : trace['initial-motion'].changedPixels > 0);
  for (const key of ['pending', 'reopened-pending', 'next-page']) {
    const stage = trace[key];
    assert(stage.expanded && !stage.fieldLoading);
    stableKey(stage, 'b');
    progress(stage, [more]);
    const indicator = stage.progress[0];
    assert(indicator.insideList);
    assert.deepEqual(indicator.bounds.slice(2), [18, 18]);
    assert(Math.abs(indicator.bounds[0] + indicator.bounds[2] / 2 - (stage.popup[0] + stage.popup[2] / 2)) <= 1);
    assert(stage.viewport.offset === 0);
  }
  for (const key of ['closed', 'closed-pending', 'completed-while-closed']) {
    const stage = trace[key];
    assert(!stage.expanded);
    if (key !== "closed") assert(stage.triggerFocused);
    progress(stage, []);
  }
  assert(trace['next-page'].visibleOptions.includes('Delta'));
  assert(trace['final-page'].visibleOptions.includes('Echo'));
  stableKey(trace['final-page'], 'b');
  progress(trace['final-page'], []);
  assert.deepEqual(fetches(trace['closed-pending'].events), ['initial', 'two']);
  assert.deepEqual(fetches(trace['reopened-pending'].events), ['initial', 'two']);
  assert.deepEqual(fetches(trace['completed-while-closed'].events), ['initial', 'two']);
  assert.deepEqual(fetches(trace.selected.events), ['initial', 'two', 'three']);
  assert.deepEqual(trace.selected.events.filter(([kind]) => kind === 'intent'), [['intent', 'two'], ['intent', 'three']]);
  for (const key of ['actions', 'selections']) {
    assert.deepEqual(trace['final-page'][key], []);
    assert.deepEqual(trace.selected[key], ['c']);
  }
  assert(!trace.selected.expanded && trace.selected.triggerFocused);
}

export function compare(reference, native) {
  const ref = reference.pickerAsyncPagination;
  assert(Number.isFinite(ref.raw.initialDelayMs) && ref.raw.initialDelayMs < 150);
  assert(!ref.raw.emptyInitialAttempt.expanded && ref.raw.openInitial.expanded);
  progress(ref.raw.openInitial, []);
  assert.equal(ref.raw.disabled.events.length, ref.raw.hidden.events.length);
  for (const mode of ['normal', 'reduced']) {
    browserShort(ref[mode]);
    nativeShort(ref[mode], native[mode], mode === 'reduced');
  }
  for (const trace of [ref.long, native.long]) {
    scroll(trace.top, trace.middle, trace.samples, trace.end, 8);
    assert.deepEqual(fetches(trace.top.events), ['initial']);
    assert.deepEqual(fetches(trace.middle.events), ['initial']);
    assert.deepEqual(fetches(trace.end.events), ['initial', 'long-next']);
  }
  assert.deepEqual(native.long.fresh.events.at(-1), ['discard', 'long-next']);
  assert.equal(native.long.fresh.selected, 'b');
  assert(native.long.fresh.visibleOptions.includes('Alpha') && !native.long.fresh.visibleOptions.includes('Stale'));
  for (const key of ['hidden', 'ancestor']) {
    assert(native.availability[key].expanded);
    assert.deepEqual(native.availability[key].events, []);
  }
  for (const key of ['restored', 'disabled', 'reopened']) {
    assert.deepEqual(native.availability[key].events, [['intent', '']]);
  }
  assert.deepEqual(native.availability.retry.events, [['intent', ''], ['intent', '']]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [reference, ...natives] = process.argv.slice(2);
  assert(reference && natives.length, 'usage: compare-picker-async-pagination.mjs BROWSER_REPORT NATIVE_REPORT...');
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const browser = read(reference);
  for (const path of natives) {
    const native = read(path);
    compare(browser, native);
    for (const mutate of [
      report => { report.reduced.pending.progress = []; },
      report => { report.normal['reopened-pending'].active = 'stale'; },
      report => { report.long.samples[0].accepted = true; },
      report => { report.availability.hidden.events.push(['intent', '']); },
      report => { report.reduced.selected.events.push(['intent', 'three']); },
    ]) {
      const negative = structuredClone(native);
      mutate(negative);
      assert.throws(() => compare(browser, negative), assert.AssertionError);
    }
  }
  console.log(`Verified Picker loading and pagination for ${natives.length} native client(s).`);
}
