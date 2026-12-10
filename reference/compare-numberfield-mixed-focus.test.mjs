import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const comparator = fileURLToPath(new URL('./compare-numberfield-mixed-focus.mjs', import.meta.url));
const mixedCases = 'editor-entry stepper-entry editor-first outside-reset explicit-blur editor-draft stepper-draft'.split(' ');
const mixedActions = 'before-disable disabled focus-while-disabled reenabled outside-focus'.split(' ');
const lifecycleCases = {
  'retained-reentry': 'increase editor disable enable editor disable enable editor blur editor disable',
  'peer-reset': 'increase editor disable enable peer editor disable enable peer peer-increase peer disable-peer enable-peer editor',
  'pointer-transfer': 'pointer increase editor disable enable outside',
  'stepper-only': 'increase disable enable',
  'disable-after-editor-stepper': 'editor increase disable enable',
  'outside-signal': 'increase editor disable enable outside-unreported notify',
  'outside-and-clear': 'increase editor disable enable outside-and-clear notify'
};

function makeEvidence() {
  const browser = {paintLifecycle: {}};
  const native = {};
  for (const [theme, outline, focusedBorder, idleBorder] of [
    ['light', [75, 117, 255], [19, 19, 19], [218, 218, 218]],
    ['dark', [64, 105, 253], [242, 242, 242], [57, 57, 57]]
  ]) {
    const unpainted = [0, 0, 0];
    const pixels = retained => [unpainted, retained ? outline : unpainted, retained ? outline : unpainted,
      unpainted, unpainted, retained ? focusedBorder : idleBorder];
    const idle = {active: 'body', outline: null, pixels: pixels(false), border: `rgb(${idleBorder.join(', ')})`,
      changes: [], draft: '3'};
    browser[theme] = Object.fromEntries(mixedCases.map(scenario => [
      scenario, Object.fromEntries(mixedActions.map(action => [action, idle]))
    ]));
    native[`native-mixed-${theme}.tsv`] = mixedCases.flatMap(scenario => mixedActions.map(action =>
      [scenario, action, 'body', 0, idleBorder.join(), '3', 0]
    ));
    native[`native-mixed-${theme}.tsv`].push(
      ['slint-forward-focus', 'focus-while-disabled', 'other-editor', 0, idleBorder.join(), '3', 0]
    );
    const rows = [];
    browser.paintLifecycle[theme] = Object.fromEntries(Object.entries(lifecycleCases).map(([scenario, actions]) => [
      scenario, actions.split(' ').map(action => {
        const stepper = ['stepper-only', 'disable-after-editor-stepper'].includes(scenario)
          && ['disable', 'enable'].includes(action);
        const retained = scenario.startsWith('outside-') && action === 'enable';
        const sibling = scenario === 'outside-signal' && ['outside-unreported', 'notify'].includes(action);
        rows.push([scenario, action, stepper ? 'increase' : sibling ? 'after' : 'body', retained ? 2 : 0,
          (retained ? focusedBorder : idleBorder).join(), 0, idleBorder.join()]);
        return {
          action, active: stepper ? 'div' : sibling ? 'button' : 'body',
          amount: {focused: stepper, armed: retained, pixels: pixels(retained)},
          peer: {focused: false, armed: false, pixels: pixels(false)}
        };
      })
    ]));
    native[`native-paint-lifecycle-${theme}.tsv`] = rows;
  }
  return {browser, native};
}

function compare(t, {browser, native}, strict = true) {
  const directory = mkdtempSync(join(tmpdir(), 'numberfield-mixed-'));
  const files = Object.entries(native).map(([name, rows]) => [
    join(directory, name), rows.map(row => row.join('\t')).join('\n') + '\n'
  ]);
  files.push([join(directory, 'browser-mixed-focus.json'), JSON.stringify(browser)]);
  for (const [file, content] of files) writeFileSync(file, content);
  t.after(() => {
    for (const [file] of files) unlinkSync(file);
    rmdirSync(directory);
  });
  const args = [comparator, directory, directory];
  if (strict) args.push('--automatic-outside-focus');
  const result = spawnSync(process.execPath, args, {encoding: 'utf8'});
  assert.ifError(result.error);
  return result;
}

function rejects(result, message) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, message);
  assert.equal(result.stdout, '');
}

test('strict mode accepts a complete capture with both outside-focus paths', t => {
  const result = compare(t, makeEvidence());
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /100 matching frames, 0 standalone outside-focus witnesses, 0 native stepper focus differences/);
});

test('strict mode rejects cleared or changed native stepper focus with identical paint', t => {
  for (const [action, owner] of [['disable', 'body'], ['enable', 'peer-increase']]) {
    const evidence = makeEvidence();
    evidence.native['native-paint-lifecycle-light.tsv']
      .find(row => row[0] === 'stepper-only' && row[1] === action)[2] = owner;
    rejects(compare(t, evidence), /light stepper-only\/.*focus owner/);
  }
});

test('strict mode needs Chromium to witness focus retention independently of the native capture', t => {
  const evidence = makeEvidence();
  evidence.native['native-paint-lifecycle-dark.tsv']
    .find(row => row[0] === 'disable-after-editor-stepper' && row[1] === 'disable')[2] = 'body';
  const omitted = evidence.browser.paintLifecycle.dark['disable-after-editor-stepper']
    .find(frame => frame.action === 'disable');
  omitted.active = 'body';
  omitted.amount.focused = false;
  rejects(compare(t, evidence), /Chromium retained stepper focus/);
});

test('strict mode rejects missing lifecycle evidence and ordinary mode accepts the legacy capture', t => {
  const evidence = makeEvidence();
  delete evidence.browser.paintLifecycle;
  rejects(compare(t, evidence), /requires Chromium paintLifecycle evidence/);
  const ordinary = compare(t, evidence, false);
  assert.equal(ordinary.status, 0, ordinary.stderr);
  assert.doesNotMatch(ordinary.stdout, /paint lifecycle/);
});

test('strict mode rejects both outside scenarios omitted from both sources and themes', t => {
  const evidence = makeEvidence();
  for (const theme of ['light', 'dark']) {
    delete evidence.browser.paintLifecycle[theme]['outside-signal'];
    delete evidence.browser.paintLifecycle[theme]['outside-and-clear'];
    const file = `native-paint-lifecycle-${theme}.tsv`;
    evidence.native[file] = evidence.native[file].filter(([scenario]) => !scenario.startsWith('outside-'));
  }
  rejects(compare(t, evidence), /Chromium paint lifecycle scenarios/);
});

test('strict mode rejects the same out-of-order actions in both sources', t => {
  const evidence = makeEvidence();
  const browser = evidence.browser.paintLifecycle.light['outside-signal'];
  const native = evidence.native['native-paint-lifecycle-light.tsv'];
  const start = native.findIndex(([scenario]) => scenario === 'outside-signal');
  browser.splice(0, 2, browser[1], browser[0]);
  native.splice(start, 2, native[start + 1], native[start]);
  rejects(compare(t, evidence), /outside-signal Chromium paint lifecycle action order/);
});

test('strict mode rejects a truncated native theme', t => {
  const evidence = makeEvidence();
  evidence.native['native-paint-lifecycle-dark.tsv'].pop();
  rejects(compare(t, evidence), /dark native paint lifecycle must contain 50 frames/);
});

test('strict mode requires the pre-transfer retained paint witness', t => {
  const evidence = makeEvidence();
  const frames = evidence.browser.paintLifecycle.light['outside-signal'];
  frames[3].amount = frames[4].amount;
  const rows = evidence.native['native-paint-lifecycle-light.tsv'];
  const enable = rows.find(row => row[0] === 'outside-signal' && row[1] === 'enable');
  enable.splice(3, 2, 0, '218,218,218');
  rejects(compare(t, evidence), /outside-signal\/enable.*Chromium outside-focus witness/);
});
