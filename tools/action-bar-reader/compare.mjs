// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const profiles = ['browser', 'stock', 'extended'];
const phases = ['open-copy', 'clipped-exit', 'reversal', 'removed-origin', 'reopened-copy',
  'removed-fallback', 'action-copy', 'late-action', 'removed-action'];
const [browserSession, stockSession, extendedSession, option, ...extra] = process.argv.slice(2);
const directories = [browserSession, stockSession, extendedSession];
const legacyExtended = option === '--legacy-extended';
assert(directories.every(Boolean) && !extra.length && (!option || legacyExtended),
  'Usage: node tools/action-bar-reader/compare.mjs BROWSER STOCK EXTENDED [--legacy-extended]');
const text = (path, file) => readFileSync(join(path, file), 'utf8').trim();
const data = (path, file) => JSON.parse(text(path, file).replace(/^\uFEFF/, ''));
const safeName = name => name?.replace(/^Chrovelleaf Action *Bar no-preference \d+$/, 'ActionBar document') ?? null;
const safeFocus = detail => detail && ({name: safeName(detail.name), role: detail.role, adapter: detail.adapter});
const hasId = id => Array.isArray(id) && id.length && id.every(Number.isInteger);
const sameId = (a, b) => hasId(a) && hasId(b) && JSON.stringify(a) === JSON.stringify(b);

function compare(profile, path) {
  const browser = profile === 'browser';
  const stock = profile === 'stock';
  const report = data(path, 'actionbar-provider.json');
  const target = data(path, 'target.json');
  const notes = text(path, 'nvda-speech.jsonl').split(/\r?\n/).map(line => JSON.parse(line));
  const ready = notes.find(note => note.event === 'ready');
  assert(/^2026\.2(?:\.|$)/.test(ready?.version), 'Requires instrumented NVDA 2026.2');
  assert.equal(ready.synth, 'espeak');
  assert.equal(ready.volume, 0);
  assert.equal(ready.language.toLowerCase().replace('_', '-'), 'en-us');
  assert(notes.some(note => note.event === 'uia-ready' && note.ms >= ready.ms), 'NVDA UIA registered');
  assert.equal(report.fixture, browser ? 'browser' : 'native');
  assert(report.window > 0 && report.owner > 0);
  assert(target.strictWindow && target.window === report.window && target.process === report.owner);
  assert.deepEqual(report.samples.map(row => row.phase), phases);
  if (browser) {
    const receipt = data(path, 'browser.jsonl');
    assert.equal(receipt.version, '141.0.7390.37');
    assert.equal(receipt.s2, '064154814f6de5cd96968947b982431f8e6ff605');
    assert.equal(receipt.processId, report.owner);
  } else {
    assert.equal(report.slowdown, 36);
  }
  const focus = notes.filter(note => note.event === 'focus' && note.step);
  const speech = notes.filter(note => note.event === 'synth-submit' && note.step);
  for (const note of [...focus, ...speech]) {
    assert.equal(note.phase, report.fixture);
    assert.equal(note.window, report.window, 'Record has the fixture HWND');
    assert.equal(note.focusRoot, report.window, 'NVDA focus belongs to the fixture HWND');
  }
  const byPhase = Object.fromEntries(report.samples.map(row => [row.phase, row]));
  const openFocus = focus.find(note => note.step === 'open-copy' && note.name === 'Copy' && note.role === 'BUTTON');
  assert(hasId(openFocus?.runtimeId), 'Initial Copy focus was observed by NVDA');
  assert(speech.some(note => note.step === 'open-copy' && note.focus?.name === 'Copy' &&
    note.text.some(value => value.trim() === 'Copy')), 'Name reached the muted synth on initial Copy focus');

  for (const row of report.samples) {
    assert.equal(row.window, report.window);
    assert.equal(row.owner, report.owner);
    if (row.phase.startsWith('removed-')) {
      assert.equal(row.app.presented, false);
      assert(row.copy == null && row.clear == null && row.count == null, 'Final removal invalidates fresh nodes');
    } else {
      assert.equal(row.app.presented, true);
      assert.equal(row.count.name, '1 selected');
    }
  }
  const open = byPhase['open-copy'];
  const clipped = byPhase['clipped-exit'];
  const reversal = byPhase.reversal;
  const actionOpen = byPhase['action-copy'];
  const lateAction = byPhase['late-action'];
  assert(hasId(open.copy?.id));
  assert.equal(open.copy.focused, true);
  assert(sameId(reversal.copy.id, open.copy.id), 'Copy was not replaced during reversal');
  assert.equal(reversal.copy.offscreen, false);
  const focusAt = (phase, ms) => focus.filter(note => note.step === phase && note.ms <= ms).at(-1);
  for (const row of [clipped, reversal]) {
    assert.equal(row.focus?.name, 'Copy');
    assert(sameId(openFocus.runtimeId, focusAt(row.phase, row.ms)?.runtimeId), 'NVDA retained Copy through ' + row.phase);
  }
  for (const [rest, late] of [[open, clipped], [actionOpen, lateAction]]) {
    if (stock) {
      assert(late.copy == null && late.clear == null, 'Stock omits the two fully clipped buttons');
    } else {
      for (const name of ['copy', 'clear', 'count']) {
        assert(sameId(late[name]?.id, rest[name]?.id), 'UIA identity across clipping for ' + name);
        assert.equal(late[name].offscreen, true);
        assert(late[name].height > 0);
      }
      assert(late.copy.enabled && late.copy.invoke);
    }
    if (browser) {
      assert.equal(late.app.clip.motion[0].duration, 200);
      assert(late.app.clip.copyTopFromHostBottom > 0 && late.app.clip.hit === null);
    } else {
      assert.equal(late.app.shown, false);
      const animationMs = late.app.exitMs / report.slowdown;
      assert(animationMs >= 145 && animationMs < 186, 'Sampled late in an active native exit');
    }
  }
  assert.equal(lateAction.heldAction, 'returned');
  assert.equal(lateAction.afterInvoke.app.copies - lateAction.app.copies, 1);
  const preservesFocus = browser || (profile === 'extended' && !legacyExtended);
  assert.equal(lateAction.afterInvoke.focus?.name, preservesFocus ? 'Copy' : 'After',
    'Keyboard focus after retained Invoke');
  if (!browser) {
    const readerAfterInvoke = focusAt(lateAction.phase, lateAction.afterInvoke.ms);
    assert.equal(readerAfterInvoke?.name, preservesFocus ? 'Copy' : 'After', 'NVDA focus after retained Invoke');
    if (preservesFocus) {
      assert(sameId(readerAfterInvoke.runtimeId, focusAt(lateAction.phase, lateAction.ms)?.runtimeId),
        'Retained Copy keeps the same NVDA identity after the Invoke');
    }
  }
  const afterAction = byPhase['removed-action'];
  if (browser) assert.equal(afterAction.app.active, 'BODY');
  else if (preservesFocus) {
    assert.equal(afterAction.focus?.name, 'Items');
    assert.equal(afterAction.app.collection, true);
  } else assert.equal(afterAction.focus?.name, 'After');
  for (const row of [byPhase['removed-origin'], byPhase['removed-fallback']]) {
    assert.equal(row.staleAction, browser ? 'ElementNotAvailableException' : 'ElementNotEnabledException');
    assert.equal(row.afterInvoke.copies, row.app.copies, 'Stale Invoke cannot reach the application');
  }
  assert.equal(byPhase['removed-origin'].focus?.name, 'Select one');
  assert.equal(focusAt('removed-origin', byPhase['removed-origin'].ms)?.name, 'Select one');
  const fallback = byPhase['removed-fallback'];
  assert.equal(focusAt(fallback.phase, fallback.ms)?.role, browser ? 'DOCUMENT' : 'LIST');
  if (!browser) {
    assert.equal(fallback.focus?.name, 'Items');
    assert.equal(fallback.app.collection, true);
  }
  if (browser) {
    assert.equal(byPhase['removed-origin'].app.active, 'origin');
    assert.equal(byPhase['removed-fallback'].app.active, 'BODY');
  }

  return {
    profile,
    nvdaVersion: ready.version,
    synth: ready.synth,
    volume: ready.volume,
    steps: report.samples.map(row => {
      const currentFocus = focusAt(row.phase, row.ms);
      return {
        phase: row.phase,
        discoverable: !!row.copy,
        offscreen: row.copy?.offscreen ?? null,
        retainedProviderId: ['open-copy', 'clipped-exit', 'reversal'].includes(row.phase)
          ? sameId(open.copy.id, row.copy?.id) : undefined,
        providerFocus: safeName(row.focus?.name),
        nvdaFocus: safeFocus(currentFocus) ?? null,
        retainedReaderId: ['open-copy', 'clipped-exit', 'reversal'].includes(row.phase)
          ? sameId(openFocus.runtimeId, currentFocus?.runtimeId) : undefined,
        submissions: speech.filter(note => note.step === row.phase)
          .map(note => note.text.map(value => safeName(value.replaceAll('\uFFFC', '').trim())).filter(Boolean)),
        heldInvoke: row.heldAction,
        afterInvokeFocus: safeName(row.afterInvoke?.focus?.name),
        nvdaAfterInvoke: row.phase === 'late-action' ? safeFocus(focusAt(row.phase, row.afterInvoke.ms)) : undefined,
        staleInvoke: row.staleAction,
        appFocus: browser ? row.app.active : row.app.origin ? 'origin' : row.app.collection ? 'collection' : null,
        actionCount: row.afterInvoke?.app?.copies ?? row.app.copies,
      };
    }),
  };
}

console.log(JSON.stringify(profiles.map((profile, index) => compare(profile, directories[index])), null, 2));
