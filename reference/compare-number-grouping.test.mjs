// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {groupingCheckpoints} from './number-grouping.mjs';

const comparator = fileURLToPath(new URL('./compare-number-grouping.mjs', import.meta.url));
const {s2, numericCurrency} = JSON.parse(readFileSync(new URL('../research/upstreams.json', import.meta.url), 'utf8'));
const reference = {version: s2.version, commit: s2.commit, chromium: numericCurrency.chromiumVersion,
  ambientLocale: numericCurrency.chromiumLocale};

function makeRows() {
  return groupingCheckpoints().map(({id, phase}) => ({id, phase, text: '1 000', model: 1000,
    events: phase === 'enter' ? [1000] : [], focused: phase === 'draft', slider: '1 000', range: '0–1 000 '}));
}

function tsvRows(rows) {
  return rows.map(({id, phase, text, model, events, focused, slider, range}) =>
    [id, phase, text, model, events.join(','), focused, slider, range]);
}

function compare(rows, native = tsvRows(rows), newline = '\n') {
  const directory = mkdtempSync(join(tmpdir(), 'numeric-grouping-'));
  const browserPath = join(directory, 'browser.json');
  const nativePath = join(directory, 'native.tsv');
  try {
    writeFileSync(browserPath, JSON.stringify({reference, rows}));
    writeFileSync(nativePath, native.map(row => row.join('\t')).join(newline) + newline);
    const result = spawnSync(process.execPath, [comparator, browserPath, nativePath], {encoding: 'utf8'});
    assert.ifError(result.error);
    return result;
  } finally {
    unlinkSync(browserPath);
    unlinkSync(nativePath);
    rmdirSync(directory);
  }
}

function rejects(result, message) {
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, message);
  assert.equal(result.stdout, '');
}

test('accepts all 1,072 checkpoints, including TSV text ending in whitespace', () => {
  const rows = makeRows();
  assert.equal(rows.filter(row => row.phase === 'initial').length, 814);
  assert.equal(rows.filter(row => row.phase === 'live').length, 2);
  const result = compare(rows, tsvRows(rows), '\r\n');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1072 exact grouping checkpoints/);
});

test('rejects identical one-live-row traces and a truncated native trace', () => {
  const rows = makeRows();
  const truncated = [rows.find(row => row.phase === 'live')];
  rejects(compare(truncated), /browser\.json: expected 1072 ordered checkpoints/);
  rejects(compare(rows, tsvRows(truncated)), /native\.tsv: expected 1072 ordered checkpoints/);
});

test('rejects duplicated cases and phases reordered identically in both traces', () => {
  const duplicate = makeRows();
  duplicate[1] = duplicate[0];
  rejects(compare(duplicate), /browser\.json: checkpoint 2 \(1\/initial\): unexpected case ID/);
  const reordered = makeRows();
  const draft = reordered.findIndex(row => row.phase === 'draft');
  [reordered[draft], reordered[draft + 1]] = [reordered[draft + 1], reordered[draft]];
  rejects(compare(reordered), /browser\.json: .*unexpected phase/);
  rejects(compare(makeRows(), tsvRows(reordered)), /native\.tsv: .*unexpected phase/);
});

test('rejects every missing required browser field and invalid data types', () => {
  const rows = makeRows();
  for (const [field, invalid] of Object.entries({text: 1000, model: '1000', events: [null],
    focused: 'false', slider: false, range: null})) {
    const missing = {...rows[0]};
    delete missing[field];
    const message = new RegExp(`browser\\.json: .*missing or invalid ${field}`);
    rejects(compare([missing, ...rows.slice(1)], tsvRows(rows)), message);
    rejects(compare([{...rows[0], [field]: invalid}, ...rows.slice(1)], tsvRows(rows)), message);
  }
});

test('rejects a missing native column and malformed native values', () => {
  const rows = makeRows();
  const missing = tsvRows(rows);
  missing[0].pop();
  rejects(compare(rows, missing), /native\.tsv:1: expected 8 TSV columns/);
  for (const [index, invalid, field] of [[0, ' ', 'case ID'], [3, '0x3e8', 'model token'],
    [4, '1000,,1001', 'events token'], [5, 'FALSE', 'focused token']]) {
    const native = tsvRows(rows);
    native[0][index] = invalid;
    rejects(compare(rows, native), new RegExp(`native\\.tsv:1: invalid ${field}`));
  }
});

test('compares every required field even when all evidence is complete and well typed', () => {
  const rows = makeRows();
  const native = tsvRows(rows);
  native[0].splice(2, 6, 'text', 999, '999', true, 'slider', 'range');
  const result = compare(rows, native);
  rejects(result, /6 differences/);
  for (const key of ['text', 'model', 'events', 'focused', 'slider', 'range']) {
    assert.match(result.stderr, new RegExp(`key: '${key}'`));
  }
});
