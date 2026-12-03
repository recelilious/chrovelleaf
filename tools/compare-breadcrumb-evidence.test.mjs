import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const {s2} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
const orientations = ['M-ltr', 'M-rtl', 'L-ltr', 'L-rtl'];

function widthReport(field) {
  const profiles = {};
  const interactions = {};
  for (const orientation of orientations) {
    for (const name of ['0', '1', '2', '4', '6', 'long']) {
      const widths = ['0', '1', '2'].includes(name) ? [600, 200, 80, 600]
        : [600, 420, 340, 300, 280, 260, 240, 220, 210, 200, 190, 180, 160, 120, 80, 200, 600];
      profiles[`${orientation}-${name}`] = {frames: widths.map(width => ({[field]: width}))};
    }
    interactions[orientation] = Object.fromEntries(['within', 'moves-to-inline', 'removes'].map(name =>
      [name, {activated: {events: []}, escaped: {focus: name === 'removes' ? 'body' : 'folder', menu: [], events: []}}]));
  }
  return {upstream: s2, profiles, interactions};
}

function mountCases() {
  return Object.fromEntries(['M', 'L'].flatMap(size => [200, 600].flatMap(width =>
    ['present-ready', 'present-held', 'assigned-before-ready', 'assigned-after-ready']
      .map(phase => [`${size}-${width}-${phase}`, {}]))));
}

function rejects(t, script, browser, native, message) {
  const scratch = mkdtempSync(join(tmpdir(), 'breadcrumb-evidence-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  const referencePath = join(scratch, 'browser.json');
  const nativePath = join(scratch, 'native.json');
  writeFileSync(referencePath, JSON.stringify(browser));
  writeFileSync(nativePath, JSON.stringify(native));
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)),
    referencePath, nativePath], {encoding: 'utf8'});
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1, result.stderr);
  assert(result.stderr.includes(message), result.stderr);
}

for (const missing of ['M-ltr-long', 'L-rtl-0']) {
  test(`rejects deleting ${missing} from both width reports`, t => {
    const browser = widthReport('hostWidth');
    const native = widthReport('width');
    delete browser.profiles[missing];
    delete native.profiles[missing];
    rejects(t, './compare-breadcrumb-intrinsic.mjs', browser, native, 'browser width profiles');
  });
}

test('rejects deleting the repeated 200 px sample from both reports', t => {
  const browser = widthReport('hostWidth');
  const native = widthReport('width');
  for (const report of [browser, native]) report.profiles['M-ltr-long'].frames.splice(-2, 1);
  rejects(t, './compare-breadcrumb-intrinsic.mjs', browser, native, 'browser M-ltr-long width sequence');
});

test('rejects an independently incomplete native width sequence', t => {
  const browser = widthReport('hostWidth');
  const native = widthReport('width');
  native.profiles['L-rtl-0'].frames[1].width = 80;
  rejects(t, './compare-breadcrumb-intrinsic.mjs', browser, native, 'native L-rtl-0 width sequence');
});

test('rejects a single wrong browser focus after Escape', t => {
  const browser = widthReport('hostWidth');
  browser.interactions['M-ltr'].within.escaped.focus = 'body';
  rejects(t, './compare-breadcrumb-intrinsic.mjs', browser, widthReport('width'), 'browser M-ltr/within Escape focus');
});

test('rejects deleting a ready-at-mount case from both reports', t => {
  const browser = {upstream: s2, cases: mountCases()};
  const native = mountCases();
  delete browser.cases['M-200-present-ready'];
  delete native['M-200-present-ready'];
  rejects(t, './compare-breadcrumb-mount.mjs', browser, native, 'browser mount cases');
});

test('rejects an independently incomplete native mount report', t => {
  const browser = {upstream: s2, cases: mountCases()};
  const native = mountCases();
  delete native['L-600-assigned-after-ready'];
  rejects(t, './compare-breadcrumb-mount.mjs', browser, native, 'native mount cases');
});
